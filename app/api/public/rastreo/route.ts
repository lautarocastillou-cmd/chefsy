import { canalVivoVigente, canalesVivo, leerGps, recienteGps, registrarOyente } from '@/lib/gps-viaje'
import { unirConsultas } from '@/lib/consumo'
import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { compararParadas } from '@/lib/tramo-visible'
import { resolverDireccionHumana, esEnlaceOCoordenadas } from '@/lib/ubicacion'
import { obtenerIpCliente, verificarRateLimit } from '@/lib/rate-limit'
import { extraerIdPedido } from '@/lib/utils'
import { obtenerDeCache, guardarEnCache } from '@/lib/cache-servidor'

// Ventana mínima de caché por pedido: varios clientes siguiendo el mismo
// pedido (o el botón flotante + la página de seguimiento) comparten una sola
// tanda de consultas en lugar de una cada uno.
const TTL_RASTREO_SEG = 3
const compartir = unirConsultas<NextResponse>()

// Coordenadas del local Chefsy (San Fernando del Valle de Catamarca)
const LOCAL_LAT = -28.462809031658047
const LOCAL_LNG = -65.77850065400358

/**
 * POST /api/public/rastreo  { id }
 *
 * El navegador lo llama al suscribirse al canal en vivo y cada minuto mientras
 * sigue un pedido. Sin este aviso el servidor deja de publicar y sólo guarda la
 * posición: así nadie gasta mensajes de Realtime cuando no hay nadie mirando.
 * Es un aviso sin datos: no devuelve nada y no lee la base.
 */
export async function POST(request: Request) {
  const ip = obtenerIpCliente(request)
  if (!verificarRateLimit(`rastreo-oyente:${ip}`, 30, 60).permitido) {
    return NextResponse.json({ error: 'Demasiados avisos' }, { status: 429 })
  }
  const { id } = await request.json().catch(() => ({} as { id?: string }))
  const idReal = extraerIdPedido(String(id ?? '').trim())
  if (!idReal || idReal.length > 120 || !/^[a-zA-Z0-9_\-]+$/.test(idReal)) {
    return NextResponse.json({ error: 'ID de pedido inválido' }, { status: 400 })
  }
  registrarOyente(idReal)
  return new NextResponse(null, { status: 204 })
}

// El nombre del canal en vivo se manda en una cabecera y no en el cuerpo: el
// cuerpo se guarda en caché y firma el ETag, y el nombre cambia todos los días.
// En la cabecera siempre viaja el vigente y un 304 lo conserva igual.
const CABECERA_CANAL = 'X-Canal-Vivo'
const CABECERA_CANAL_VIGENTE = 'X-Canal-Vivo-Vigente'
function conCanal(respuesta: NextResponse, id: string) {
  respuesta.headers.set(CABECERA_CANAL, canalesVivo(id).join(','))
  const vigente = canalVivoVigente(id)
  if (vigente) respuesta.headers.set(CABECERA_CANAL_VIGENTE, vigente)
  return respuesta
}

// GET /api/public/rastreo?id=[UUID]
export async function GET(request: Request) {
  try {
    // 1. Rate Limiting por IP (60 peticiones/minuto para evitar fuerza bruta de IDs)
    const ip = obtenerIpCliente(request)
    const rateCheck = verificarRateLimit(`rastreo:${ip}`, 60, 60)
    if (!rateCheck.permitido) {
      return NextResponse.json(
        { error: 'Demasiadas solicitudes de rastreo. Esperá unos segundos.' },
        {
          status: 429,
          headers: {
            'Retry-After': String(rateCheck.segundosParaReset),
            'Cache-Control': 'no-store'
          }
        }
      )
    }

    const { searchParams } = new URL(request.url)
    const pedidoIdParam = searchParams.get('id')

    if (!pedidoIdParam || typeof pedidoIdParam !== 'string') {
      return NextResponse.json({ error: 'ID de pedido requerido' }, { status: 400 })
    }

    const pedidoIdRaw = pedidoIdParam.trim()
    const idReal = extraerIdPedido(pedidoIdRaw)
    if (!idReal || idReal.length > 120 || !/^[a-zA-Z0-9_\-]+$/.test(idReal)) {
      return NextResponse.json({ error: 'Formato de ID de pedido inválido' }, { status: 400 })
    }


    const vista=searchParams.get('vista')
    if(vista==='gps'){
      const respuesta=await compartir('gps:'+idReal,async()=>{
        const punto=await leerGps(obtenerSupabaseAdmin(),idReal)
        const resp=NextResponse.json(punto,{headers:{'Cache-Control':'private, no-store'}})
        // leerGps ya validó pedido en camino y asignación vigente: sin punto no hay canal.
        return punto ? conCanal(resp,idReal) : resp
      })
      return respuesta.clone()
    }
    const modo=vista==='estado'||vista==='resumen'||vista==='seguimiento'?vista:'completo'
    const clave='rastreo:'+idReal+':'+modo+':'+pedidoIdRaw
    const respuesta = await compartir(clave, () => cargarRastreo(idReal, pedidoIdRaw, modo))
    const etag = respuesta.headers.get('ETag')
    if (etag && request.headers.get('if-none-match') === etag) {
      // El 304 reenvía el canal sólo si la respuesta cacheada ya lo traía validado:
      // nunca se genera un nombre nuevo para un id que esta respuesta no acreditó.
      const canalPrevio = respuesta.headers.get(CABECERA_CANAL)
      const vigentePrevio = respuesta.headers.get(CABECERA_CANAL_VIGENTE)
      return new NextResponse(null, { status: 304, headers: { ETag: etag, 'Cache-Control': 'private, no-store', ...(canalPrevio ? { [CABECERA_CANAL]: canalPrevio } : {}), ...(vigentePrevio ? { [CABECERA_CANAL_VIGENTE]: vigentePrevio } : {}) } })
    }
    return respuesta.clone()
  } catch {
    return NextResponse.json({error:'Error interno'},{status:500})
  }
}

async function cargarRastreo(idReal:string,pedidoIdRaw:string,modo:string) {
  try {
    const claveRastreo='rastreo:'+idReal+':'+modo
    const reciente=(modo==='estado'||modo==='resumen')?null:obtenerDeCache<{ cuerpo: string; headers: Record<string, string> }>(claveRastreo)
    if (reciente) return new NextResponse(reciente.cuerpo, { headers: reciente.headers })
    if(modo==='estado'||modo==='resumen') {
      let fila=obtenerDeCache<{id:string;estado:string;productos?:unknown}>(claveRastreo)
      if(!fila){
        const db=obtenerSupabaseAdmin()
        const buscar=(id:string)=>modo==='estado'
          ? db.from('pedidos').select('id, estado').eq('id',id).maybeSingle()
          : db.from('pedidos').select('id, estado, productos').eq('id',id).maybeSingle()
        let resultado=await buscar(idReal)
        if(!resultado.error&&!resultado.data&&idReal!==pedidoIdRaw&&/^[a-zA-Z0-9_-]+$/.test(pedidoIdRaw)) resultado=await buscar(pedidoIdRaw)
        if(resultado.error) throw resultado.error
        if(!resultado.data) return NextResponse.json({error:'Pedido no encontrado'},{status:404})
        fila=resultado.data
        guardarEnCache('rastreo:'+fila.id+':'+modo,fila,TTL_RASTREO_SEG)
      }
      return NextResponse.json({id:fila.id,estado:fila.estado,...(modo==='resumen'?{productos:fila.productos}: {})},{headers:{'Cache-Control':'private, no-store'}})
    }
    const supabase = obtenerSupabaseAdmin()

    let { data, error } = await supabase
      .from('pedidos')
      .select('id, cliente, telefono, estado, coordenadas, cadete_id, cadete_nombre, cadete_coordenadas, productos, tipoEntrega, total, metodoPago, direccion, observaciones, hora, created_at, orden_entrega, costoEnvio, archivado')
      .eq('id', idReal)
      .maybeSingle()

    // Respaldo retrocompatible: si idReal no encontró nada y el param original es diferente
    if (!data && idReal !== pedidoIdRaw && /^[a-zA-Z0-9_\-]+$/.test(pedidoIdRaw)) {
      const reintento = await supabase
        .from('pedidos')
        .select('id, cliente, telefono, estado, coordenadas, cadete_id, cadete_nombre, cadete_coordenadas, productos, tipoEntrega, total, metodoPago, direccion, observaciones, hora, created_at, orden_entrega, costoEnvio, archivado')
        .eq('id', pedidoIdRaw)
        .maybeSingle()
      if (reintento.data) {
        data = reintento.data
        error = null
      }
    }

    if (error) {
      if (error.code === 'PGRST116') {
        return NextResponse.json({ error: 'Pedido no encontrado' }, { status: 404 })
      }
      console.error('[API Rastreo] Error de Supabase:', error)
      return NextResponse.json({ error: 'Error al consultar el pedido' }, { status: 500 })
    }

    if (!data) {
      return NextResponse.json({ error: 'Pedido no encontrado' }, { status: 404 })
    }

    const pedidoId = data.id

    let gpsT=0
    let gpsActivo = true
    let cadeteCoordsFallback: { latitud: number; longitud: number } | null = null
    let cadeteNombreFallback: string | null = null

    const esPedidoFinalizado = data.estado === 'entregado' || data.estado === 'cancelado'

    // Una vez identificado el pedido, la posición y la cola del cadete
    // son independientes. La vista de seguimiento no consulta pedidos por teléfono.
    const conViaje = Boolean(data.cadete_id && !esPedidoFinalizado)
    const [gps, viaje, relacionados] = await Promise.all([
      conViaje ? supabase
        .from('cadetes')
        .select('gps_activo, lat, lng, nombre, updated_at, accuracy')
        .or(`id.ilike.${data.cadete_id},nombre.ilike.${data.cadete_id}`)
        .maybeSingle() : null,
      conViaje ? supabase
        .from('pedidos')
        .select('id, estado, hora, created_at, coordenadas, orden_entrega')
        .eq('tipoEntrega', 'delivery')
        .eq('archivado', false)
        .in('estado', ['en_cocina', 'listo', 'en_camino'])
        .ilike('cadete_id', data.cadete_id) : null,
      modo === 'completo' && data.telefono ? supabase
        .from('pedidos')
        .select('id, estado, productos, tipoEntrega, hora')
        .eq('telefono', data.telefono)
        .in('estado', ['nuevo', 'en_cocina', 'listo', 'en_camino'])
        .eq('archivado', false)
        .neq('id', pedidoId)
        .order('created_at', { ascending: true })
        .limit(2) : null,
    ])

    if (conViaje) {
      const cadeteData = gps?.data
      if (cadeteData) {
        if (cadeteData.gps_activo !== undefined) {
          gpsActivo = cadeteData.gps_activo
        }
        if (cadeteData.lat != null && cadeteData.lng != null) {
          const latNum = Number(cadeteData.lat)
          const lngNum = Number(cadeteData.lng)
          if (Number.isFinite(latNum) && Number.isFinite(lngNum)) {
            cadeteCoordsFallback = { latitud: latNum, longitud: lngNum }
          }
        }
        gpsT=Date.parse(cadeteData.updated_at)||0
        const vivo = gpsActivo && data.estado==='en_camino' && modo==='seguimiento'
          ? recienteGps(String(data.cadete_id).trim().toLowerCase()) : null
        if(vivo && vivo.t>gpsT){
          gpsT=vivo.t
          cadeteCoordsFallback={latitud:vivo.latitud,longitud:vivo.longitud}
        }
        if (cadeteData.nombre) {
          cadeteNombreFallback = cadeteData.nombre
        }
      }
    } else if (data.cadete_id && esPedidoFinalizado && !data.cadete_nombre) {
      // Si el pedido ya finalizó y no tiene guardado el nombre del cadete, solo traemos el nombre sin coordenadas
      const { data: cadeteData } = await supabase
        .from('cadetes')
        .select('nombre')
        .or(`id.ilike.${data.cadete_id},nombre.ilike.${data.cadete_id}`)
        .maybeSingle()
      if (cadeteData?.nombre) {
        cadeteNombreFallback = cadeteData.nombre
      }
    }

    const estadosActivos = ['en_cocina', 'listo', 'en_camino']
    const mostrarCadete = !esPedidoFinalizado && estadosActivos.includes(data.estado)
    const coordsRaw = mostrarCadete
      ? (cadeteCoordsFallback ?? data.cadete_coordenadas ?? null)
      : null
    let coordsFinalesCadete: { latitud: number; longitud: number } | null = null
    if (
      coordsRaw &&
      Number.isFinite(Number(coordsRaw.latitud)) &&
      Number.isFinite(Number(coordsRaw.longitud))
    ) {
      coordsFinalesCadete = {
        latitud: Number(coordsRaw.latitud),
        longitud: Number(coordsRaw.longitud),
      }
    }

    const pedidosRelacionados = relacionados?.data ?? []

    // Detección inteligente de paradas múltiples y orden de entrega del cadete
    let paradasPrevias = 0
    let totalParadas = 1
    let paradaActual = 1
    let totalPrevios = 0
    let previosEntregados = 0
    let cadeteOcupadoEnOtroViaje = false
    // No afirmar que va directo hasta confirmar la cola real del cadete.
    // Si la consulta de pedidos del viaje falla o no devuelve datos, ocultamos
    // el mensaje antes que mostrar una promesa incorrecta al cliente.
    let esProximaEntrega = false

    // Las paradas ajenas solo se cuentan en el servidor.

    if (conViaje) {
      const pedidosCadete = viaje?.data
      if (pedidosCadete && pedidosCadete.length > 0) {

        // Pedidos activos del cadete
        // Solo los pedidos pendientes forman el recorrido actual. Una entrega
        // ya finalizada no debe conservar un número de parada ni hacer que el
        // único domicilio pendiente parezca la tercera parada del viaje.
        const pedidosPendientes = pedidosCadete.filter(
          (p) => ['en_cocina', 'listo', 'en_camino'].includes(p.estado)
        )

        const mapaPendientes = new Map<string, any>()
        pedidosPendientes.forEach((p) => mapaPendientes.set(p.id, p))
        mapaPendientes.set(data.id, {
          ...data,
          coordenadas: data.coordenadas,
          orden_entrega: data.orden_entrega,
        })

        const todosDelViaje = Array.from(mapaPendientes.values())
        totalParadas = todosDelViaje.length

        const colaOrdenada=todosDelViaje.sort((a,b)=>compararParadas(a,b,{latitud:LOCAL_LAT,longitud:LOCAL_LNG}))

        // Localizar la posición de ESTE pedido en la cola de entregas del cadete
        const indiceMiPedido = colaOrdenada.findIndex((p) => p.id === pedidoId)

        if (indiceMiPedido >= 0) {
          paradaActual = indiceMiPedido + 1
          const pedidosAntes = colaOrdenada.slice(0, indiceMiPedido)
          totalPrevios = pedidosAntes.length
          previosEntregados = pedidosAntes.filter((p) => p.estado === 'entregado').length
          paradasPrevias = pedidosAntes.filter((p) => p.estado !== 'entregado').length
          esProximaEntrega = paradasPrevias === 0
          cadeteOcupadoEnOtroViaje = paradasPrevias > 0
        } else {
          totalParadas = 1
          paradaActual = 1
          totalPrevios = 0
          previosEntregados = 0
          paradasPrevias = 0
          esProximaEntrega = false
          cadeteOcupadoEnOtroViaje = false
        }

      }
    }

    let direccionLimpia = data.direccion ?? ''
    // Seguimiento resuelve la calle después de pintar el mapa, en el cliente.
    const resolverCalle = data.tipoEntrega === 'delivery' && (esEnlaceOCoordenadas(direccionLimpia) || !direccionLimpia)
    if (resolverCalle && modo === 'seguimiento') {
      direccionLimpia = ''
    } else if (resolverCalle) {
      try {
        const resuelta = await resolverDireccionHumana(direccionLimpia, data.coordenadas)
        if (resuelta && resuelta !== direccionLimpia) {
          direccionLimpia = resuelta
          // Auto-sanar el registro en la base de datos en background
          if (!esEnlaceOCoordenadas(resuelta)) {
            supabase
              .from('pedidos')
              .update({ direccion: resuelta })
              .eq('id', data.id)
              .then(() => {}, () => {})
          }
        }
      } catch (_) {}
    }

    const headers: Record<string, string> = {
      'Cache-Control': esPedidoFinalizado
        ? 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400'
        : 'no-cache, no-store, must-revalidate',
    }

    // El canal en vivo sólo sale con pedido válido, en camino y con cadete asignado.
    // cargarRastreo ya acreditó la existencia del pedido antes de llegar acá.
    if (data.estado === 'en_camino' && data.cadete_id && data.tipoEntrega === 'delivery' && data.archivado === false) {
      headers[CABECERA_CANAL] = canalesVivo(data.id).join(',')
      const vigente = canalVivoVigente(data.id)
      if (vigente) headers[CABECERA_CANAL_VIGENTE] = vigente
    }

    // Enmascarar teléfono del cliente para no exponer PII en enlaces compartidos (ej: "******1234")
    const telRaw = String(data.telefono || '').trim()
    const telEnmascarado = telRaw.length > 4
      ? `${'*'.repeat(Math.max(0, telRaw.length - 4))}${telRaw.slice(-4)}`
      : (telRaw ? '****' : '')

    const respuestaRastreo = {
      id: data.id,
      cliente: data.cliente,
      telefono: telEnmascarado,
      estado: data.estado,
      cadete_id: data.cadete_id ?? null,
      cadete_nombre: data.cadete_nombre ?? cadeteNombreFallback ?? null,
      cadete_coordenadas: coordsFinalesCadete,
      cadete_volviendo_al_local: false,
      destino_coordenadas: data.coordenadas ?? null,
      cadete_gps_activo: gpsActivo,
      gps_t:gpsT,
      cadete_ocupado_en_otro_viaje: cadeteOcupadoEnOtroViaje,
      paradas_previas: paradasPrevias,
      total_paradas: totalParadas,
      parada_actual: paradaActual,
      total_previos: totalPrevios,
      previos_entregados: previosEntregados,
      es_proxima_entrega: esProximaEntrega,
      itinerario_paradas: [],
      local_coordenadas: { latitud: LOCAL_LAT, longitud: LOCAL_LNG },
      productos: data.productos ?? [],
      tipoEntrega: data.tipoEntrega ?? 'delivery',
      total: data.total ?? 0,
      metodoPago: data.metodoPago ?? 'efectivo',
      direccion: direccionLimpia,
      observaciones: data.observaciones ?? '',
      costoEnvio: data.costoEnvio ?? 0,
      hora: data.hora ?? '',
      pedidos_relacionados: pedidosRelacionados,
    }
    const cuerpo = JSON.stringify(respuestaRastreo)
    headers['Content-Type'] = 'application/json'
    if (!esPedidoFinalizado) {
      // La misma representación sirve a varios lectores. La marca incluye el
      // GPS y los productos para detectar también cambios sin transición de estado.
      if (modo === 'seguimiento') {
        headers.ETag = '"' + createHash('sha256').update(cuerpo).digest('base64url') + '"'
      }
      guardarEnCache('rastreo:'+data.id+':estado',{id:data.id,estado:data.estado},TTL_RASTREO_SEG)
      guardarEnCache('rastreo:'+data.id+':resumen',{id:data.id,estado:data.estado,productos:data.productos},TTL_RASTREO_SEG)
      guardarEnCache('rastreo:'+data.id+':'+modo, { cuerpo, headers }, TTL_RASTREO_SEG)
    }
    return new NextResponse(cuerpo, { headers })
  } catch (error) {
    console.error('[API Pública Rastreo GET] Error:', error)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}
