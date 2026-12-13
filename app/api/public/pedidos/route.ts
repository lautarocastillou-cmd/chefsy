import { NextResponse } from 'next/server'
import { notificarCambioPedido } from '@/lib/pedidos-broadcast'
import { invalidarCache } from '@/lib/cache-servidor'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import { registrarVentaKardex } from '@/lib/stock-motor'
import { obtenerDeCache, guardarEnCache } from '@/lib/cache-servidor'
import { verificarTokenFlutter } from '@/lib/auth-flutter'

// Columnas esenciales para el portal de cadete (excluye ruta_historial para ahorrar 90% de egress)
const COLUMNAS_PEDIDOS_CADETE = 'id, cliente, direccion, telefono, total, costoEnvio, distanciaKm, metodoPago, pago_confirmado, estado, hora, fecha, productos, observaciones, coordenadas, orden_entrega, en_camino_at, entregado_at, cadete_id, cadete_nombre, tipoEntrega'

// GET /api/public/pedidos?cadeteId=paulo
// Devuelve todos los datos del pedido asignado al cadete (en_cocina, listo, en_camino, entregado)
export async function GET(request: Request) {
  try {
    const auth = verificarTokenFlutter(request)
    if (!auth.autorizado) {
      return auth.errorResponse!
    }

    const { searchParams } = new URL(request.url)
    const cadeteId = searchParams.get('cadeteId')

    if (!cadeteId) {
      return NextResponse.json({ error: 'cadeteId requerido' }, { status: 400 })
    }

    const cadeteIdNorm = cadeteId.trim().toLowerCase()

    // Sanitización estricta anti-inyección PostgREST: solo letras, números, guiones y puntos
    if (!/^[a-z0-9_\-\.]+$/.test(cadeteIdNorm)) {
      return NextResponse.json({ error: 'cadeteId con formato inválido' }, { status: 400 })
    }

    const supabase = obtenerSupabaseAdmin()
    const fechaHoy = obtenerFechaNegocio()

    const { data, error } = await supabase
      .from('pedidos')
      .select(COLUMNAS_PEDIDOS_CADETE)
      .or(`cadete_id.ilike.${cadeteIdNorm},cadete_nombre.ilike.${cadeteIdNorm}`)
      .in('estado', ['nuevo', 'en_cocina', 'listo', 'en_camino', 'entregado'])
      .eq('archivado', false)
      .order('hora', { ascending: true })

    if (error) throw error

    // Consultar viajes y pagos extras asignados al cadete en el turno/fecha de negocio actual
    //
    // OJO: `viaje_numero` se pedía acá pero esa columna NO existe (ni en la
    // tabla, ni en el INSERT de /api/admin/cadetes/pagos-extras, ni en el
    // tipo CadetePagoExtra). Postgres rechazaba la consulta entera con
    // 42703 y, como el error se ignoraba, `extrasData` llegaba siempre null:
    // el cadete no veía sus pagos extras y, peor, `tieneActividad` de abajo
    // daba false, así que el monto base le podía aparecer en 0.
    const { data: extrasData, error: extrasError } = await supabase
      .from('cadetes_pagos_extras')
      .select('id, cadete_id, cadete_nombre, monto, motivo, created_at, fecha')
      .or(`cadete_id.ilike.${cadeteIdNorm},cadete_nombre.ilike.${cadeteIdNorm}`)
      .eq('fecha', fechaHoy)
      .order('created_at', { ascending: false })

    // Antes esto se tragaba el error en silencio. Si la consulta vuelve a
    // fallar (columna que no existe, tabla renombrada) hay que enterarse en
    // el log, no descubrirlo semanas después porque al cadete le sale 0.
    if (extrasError) {
      console.error('[API Publica Pedidos] Error consultando pagos extras:', extrasError)
    }

    // Consultar estado del turno y monto base configurado (Cacheado 30s en memoria para eliminar ~33k queries diarias)
    const CACHE_TURNO_CONFIG = 'cache_turno_y_config_cadetes'
    let turnoConfig = obtenerDeCache<{ turnoActivo: boolean; montoBaseConfigurado: number }>(CACHE_TURNO_CONFIG)

    if (!turnoConfig) {
      const [turnoRes, configRes] = await Promise.all([
        supabase.from('turnos').select('activo, tipo_turno').eq('id', 1).maybeSingle(),
        supabase.from('configuracion_operativa').select('prioridades').eq('id', 1).maybeSingle()
      ])

      const turnoActivo = turnoRes.data?.activo ?? false
      const prioridades = configRes.data?.prioridades || {}
      const montoBaseConfigurado = Number(prioridades.montoBaseCadete ?? 4000)

      turnoConfig = { turnoActivo, montoBaseConfigurado }
      guardarEnCache(CACHE_TURNO_CONFIG, turnoConfig, 30) // 30 segundos TTL
    }

    const { turnoActivo, montoBaseConfigurado } = turnoConfig

    // La base aplica desde que se inicia el turno (activo) O si el cadete ya tiene actividad hoy
    const tieneActividad = (data && data.length > 0) || (extrasData && extrasData.length > 0)
    const montoBaseEfectivo = (turnoActivo || tieneActividad) ? montoBaseConfigurado : 0

    return NextResponse.json(
      {
        pedidos: data || [],
        pagos_extras: extrasData || [],
        monto_base: montoBaseEfectivo,
        turno_activo: turnoActivo,
      },
      { headers: { 'Cache-Control': 'private, no-store, max-age=0' } }
    )
  } catch (error) {
    console.error('[API Pública Pedidos GET] Error:', error)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}

// POST /api/public/pedidos
// Permite a la app Flutter cambiar el estado de un pedido (ej. listo o entregado)
export async function POST(request: Request) {
  try {
    const auth = verificarTokenFlutter(request)
    if (!auth.autorizado) {
      return auth.errorResponse!
    }

    const body = await request.json()
    const { accion, id, estado, metodo_pago, metodoPago, pago_confirmado } = body

    if (!id || typeof id !== 'string' || !/^[a-zA-Z0-9_\-]+$/.test(id.trim())) {
      return NextResponse.json({ error: 'ID de pedido inválido o con formato incorrecto' }, { status: 400 })
    }

    const supabase = obtenerSupabaseAdmin()
    const METODOS_VALIDOS = ['efectivo', 'tarjeta', 'transferencia', 'mixto', 'sin_especificar']

    // 1. Caso: Cambio directo de método de pago o confirmación desde la puerta
    if (accion === 'cambiar_metodo_pago') {
      const metodoFinal = metodo_pago || metodoPago
      if (metodoFinal && !METODOS_VALIDOS.includes(metodoFinal)) {
        return NextResponse.json({ error: 'Método de pago no reconocido' }, { status: 400 })
      }
      // El método de pago de un canje de Chefsitos está atado al débito de
      // puntos: si la app lo cambia, al cancelar ya no se devolverían.
      const { data: pedidoMetodo } = await supabase
        .from('pedidos')
        .select('metodoPago')
        .eq('id', id)
        .maybeSingle()
      if (pedidoMetodo?.metodoPago === 'puntos' && metodoFinal) {
        return NextResponse.json(
          { error: 'El método de pago de un canje de Chefsitos no se puede cambiar.' },
          { status: 409 }
        )
      }

      const updatePayload: any = {}
      if (metodoFinal) updatePayload.metodoPago = metodoFinal
      if (pago_confirmado !== undefined) updatePayload.pago_confirmado = Boolean(pago_confirmado)

      const { error } = await supabase
        .from('pedidos')
        .update(updatePayload)
        .eq('id', id)

      if (error) throw error
      await notificarCambioPedido(id,'update')
      return NextResponse.json({ ok: true })
    }

    // 2. Caso: Actualización de estado del pedido
    if (accion !== 'actualizar_estado' || !estado) {
      return NextResponse.json({ error: 'Petición inválida' }, { status: 400 })
    }

    const ESTADOS_PERMITIDOS_CADETE = ['listo', 'en_camino', 'entregado']
    if (!ESTADOS_PERMITIDOS_CADETE.includes(estado)) {
      return NextResponse.json({ error: 'Estado no permitido para actualización desde app móvil' }, { status: 403 })
    }

    const updatePayload: any = { estado }
    const metodoFinal = metodo_pago || metodoPago
    if (metodoFinal && METODOS_VALIDOS.includes(metodoFinal)) {
      updatePayload.metodoPago = metodoFinal
    }
    if (pago_confirmado !== undefined) {
      updatePayload.pago_confirmado = Boolean(pago_confirmado)
    } else if (estado === 'entregado') {
      // Si se marca como entregado y no se especificó lo contrario, se asume cobrado
      updatePayload.pago_confirmado = true
    }

    if (estado === 'entregado') {
      updatePayload.cadete_coordenadas = null
      updatePayload.entregado_at = new Date().toISOString()
    } else if (estado === 'listo') {
      updatePayload.listo_at = new Date().toISOString()
    } else if (estado === 'en_camino') {
      updatePayload.en_camino_at = new Date().toISOString()
    }

    const { data: pedidoPrevio } = await supabase
      .from('pedidos')
      .select('estado, cadete_id, created_at, cocina_at, listo_at, en_camino_at, entregado_at, metodoPago')
      .eq('id', id)
      .single()

    // Un canje conserva «puntos» pase lo que pase: es lo que permite
    // devolver los Chefsitos si el pedido se cancela después.
    if (pedidoPrevio?.metodoPago === 'puntos') delete updatePayload.metodoPago

    // No pisar marcas de tiempo ya guardadas si la app reenvía el mismo
    // estado (por ejemplo, un reintento de red). Sin esto, el cronómetro
    // del viaje volvía a 00:00 en cada reenvío.
    if (estado === 'en_camino') {
      if (pedidoPrevio?.estado === 'en_camino' && pedidoPrevio.en_camino_at) {
        updatePayload.en_camino_at = pedidoPrevio.en_camino_at
      }
      // Completar etapas anteriores para que los timers N/C no desaparezcan.
      if (!pedidoPrevio?.cocina_at) {
        updatePayload.cocina_at = pedidoPrevio?.created_at || new Date().toISOString()
      }
      if (!pedidoPrevio?.listo_at) {
        updatePayload.listo_at = new Date().toISOString()
      }
    } else if (estado === 'listo' && pedidoPrevio?.estado === 'listo' && pedidoPrevio.listo_at) {
      updatePayload.listo_at = pedidoPrevio.listo_at
    } else if (estado === 'entregado' && pedidoPrevio?.estado === 'entregado' && pedidoPrevio.entregado_at) {
      updatePayload.entregado_at = pedidoPrevio.entregado_at
    }

    if (estado === 'en_camino' && pedidoPrevio?.cadete_id) {
      const { data: cadeteInfo } = await supabase
        .from('cadetes')
        .select('lat, lng')
        .ilike('id', pedidoPrevio.cadete_id)
        .maybeSingle()

      if (cadeteInfo && cadeteInfo.lat != null && cadeteInfo.lng != null) {
        updatePayload.cadete_coordenadas = { latitud: cadeteInfo.lat, longitud: cadeteInfo.lng }
      }
    }

    if(!pedidoPrevio||pedidoPrevio.estado==='cancelado'||(pedidoPrevio.estado==='entregado'&&estado!=='entregado'))
      return NextResponse.json({error:'Este pedido ya no está en reparto.'},{status:409})
    let cambio=supabase.from('pedidos').update(updatePayload).eq('id',id)
      .eq('archivado',false).eq('estado',pedidoPrevio.estado)
    cambio=pedidoPrevio.cadete_id==null?cambio.is('cadete_id',null):cambio.eq('cadete_id',pedidoPrevio.cadete_id)
    const {data:updateData,error}=await cambio.select(COLUMNAS_PEDIDOS_CADETE)
    if(!error&&!updateData?.length)return NextResponse.json({error:'Pedido actualizado en otra pantalla.'},{status:409})

    if (error) throw error

    const pedidoAct = updateData && updateData.length > 0 ? updateData[0] : null

    if (pedidoPrevio?.estado !== 'entregado' && estado === 'entregado' && pedidoAct?.productos) {
      const productosVendidos = pedidoAct.productos.map((p: any) => ({
        idCatalogo: p.idCatalogo,
        id: p.id,
        cantidad: p.cantidad,
        nombre: p.nombre
      })).filter((p: any) => p.idCatalogo || p.id)

      if (productosVendidos.length > 0) {
        await registrarVentaKardex(productosVendidos, id, pedidoAct.cliente)
      }
    }

    invalidarCache('torre_control')
    await notificarCambioPedido(id,'update')
    return NextResponse.json({ ok: true, pedido: pedidoAct })
  } catch (error) {
    console.error('[API Pública Pedidos POST] Error:', error)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}
