import { NextResponse } from 'next/server'
import { notificarCambioPedido } from '@/lib/pedidos-broadcast'
import { invalidarCache, leerConCache } from '@/lib/cache-servidor'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import { registrarVentaKardex } from '@/lib/stock-motor'
import { createHash } from 'node:crypto'
import { verificarTokenFlutter } from '@/lib/auth-flutter'
import { resolverMontosPago, filtrarPorPagoPrevio } from '@/lib/pagos-desglose'

function convertirPagoConfirmado(valor: unknown): boolean | null {
  if (typeof valor === 'boolean') return valor
  if (valor === 0 || valor === 1) return Boolean(valor)
  return null
}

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

    const avisos = searchParams.get('vista') === 'avisos'
    const clave = 'reparto:pedidos:' + cadeteIdNorm + (avisos ? ':avisos' : ':portal')
    const filtro = `cadete_id.ilike.${cadeteIdNorm},cadete_nombre.ilike.${cadeteIdNorm}`
    const leerPedidos = () => leerConCache(clave, 0, async () => {
      const estados = ['nuevo', 'en_cocina', 'listo', 'en_camino']
      if (!avisos) estados.push('entregado')
      const { data, error } = await supabase.from('pedidos')
        .select(avisos ? 'id,cliente,direccion,estado' : COLUMNAS_PEDIDOS_CADETE)
        .or(filtro).in('estado', estados).eq('archivado', false).order('hora', { ascending: true })
      if (error) throw error
      return data ?? []
    })

    // El historial de extras cambia por altas y bajas, independientemente del GPS.
    const leerExtras = () => leerConCache('reparto:extras:' + fechaHoy + ':' + cadeteIdNorm, 60, async () => {
      const { data: extras, error } = await supabase.from('cadetes_pagos_extras')
        .select('id, cadete_id, cadete_nombre, monto, motivo, created_at, fecha')
        .or(filtro)
        .eq('fecha', fechaHoy)
        .order('created_at', { ascending: false })
      if (error) throw error
      return extras ?? []
    }).catch(error => {
      console.error('[Pedidos] No se pudieron leer los extras', error?.code)
      return []
    })

    const leerTurno = () => leerConCache('cache_turno_y_config_cadetes', 30, async () => {
      const [turno, config] = await Promise.all([
        supabase.from('turnos').select('activo').eq('id', 1).maybeSingle(),
        supabase.from('configuracion_operativa').select('prioridades').eq('id', 1).maybeSingle(),
      ])
      return {
        completo: !turno.error && !config.error,
        turnoActivo: turno.data?.activo ?? false,
        montoBaseConfigurado: Number(config.data?.prioridades?.montoBaseCadete ?? 4000),
      }
    }, turno => turno.completo)
    const [data, extrasData, { turnoActivo, montoBaseConfigurado }] = await Promise.all([
      leerPedidos(), avisos ? [] : leerExtras(), leerTurno(),
    ])

    // La base aplica desde que se inicia el turno (activo) O si el cadete ya tiene actividad hoy
    const tieneActividad = (data && data.length > 0) || (extrasData && extrasData.length > 0)
    const montoBaseEfectivo = (turnoActivo || tieneActividad) ? montoBaseConfigurado : 0

    const cuerpo = JSON.stringify({
      pedidos: data, turno_activo: turnoActivo,
      ...(avisos ? {} : { pagos_extras: extrasData, monto_base: montoBaseEfectivo }),
    })
    const etag = '"' + createHash('sha256').update(cuerpo).digest('base64url') + '"'
    const headers = { 'Cache-Control': 'private, no-store', ETag: etag, 'Content-Type': 'application/json' }
    if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers })
    return new Response(cuerpo, { headers })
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
    const { accion, id, estado, metodo_pago, metodoPago, pago_confirmado, montoEfectivo, montoTransferencia, montoTarjeta, monto_efectivo, monto_transferencia, monto_tarjeta } = body

    if (!id || typeof id !== 'string' || !/^[a-zA-Z0-9_\-]+$/.test(id.trim())) {
      return NextResponse.json({ error: 'ID de pedido inválido o con formato incorrecto' }, { status: 400 })
    }

    const supabase = obtenerSupabaseAdmin()
    const METODOS_VALIDOS = ['efectivo', 'tarjeta', 'transferencia', 'mixto', 'sin_especificar']

    // 1. Caso: Cambio directo de método de pago o confirmación desde la puerta
    if (accion === 'cambiar_metodo_pago') {
      const metodoFinal = metodo_pago || metodoPago
      if (metodoFinal != null && !METODOS_VALIDOS.includes(metodoFinal)) {
        return NextResponse.json({ error: 'Método de pago no reconocido' }, { status: 400 })
      }
      let pagoBool: boolean | null = null
      if (pago_confirmado !== undefined) {
        pagoBool = convertirPagoConfirmado(pago_confirmado)
        if (pagoBool === null) {
          return NextResponse.json({ error: 'pago_confirmado inválido' }, { status: 400 })
        }
      }
      if (!metodoFinal && pagoBool === null) {
        return NextResponse.json({ error: 'Sin cambios de pago.' }, { status: 400 })
      }
      // El método de pago de un canje de Chefsitos está atado al débito de
      // puntos: si la app lo cambia, al cancelar ya no se devolverían.
      const { data: pedidoPrevioPago, error: errorLecturaPago } = await supabase
        .from('pedidos')
        .select('estado,archivado,metodoPago,total,pago_confirmado,montoEfectivo,montoTransferencia,montoTarjeta')
        .eq('id', id)
        .maybeSingle()
      if (errorLecturaPago) return NextResponse.json({ error: 'No se pudo verificar el pago.' }, { status: 503 })
      if (pedidoPrevioPago?.archivado || pedidoPrevioPago?.estado === 'cancelado') {
        return NextResponse.json({ error: 'El pedido está cancelado o archivado.' }, { status: 409 })
      }
      if (!pedidoPrevioPago) {
        return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 })
      }
      if (pedidoPrevioPago?.metodoPago === 'puntos' && metodoFinal) {
        return NextResponse.json(
          { error: 'El método de pago de un canje de Chefsitos no se puede cambiar.' },
          { status: 409 }
        )
      }

      const metodoEfectivo = metodoFinal ?? pedidoPrevioPago.metodoPago
      const montosResueltos = resolverMontosPago(metodoEfectivo, pedidoPrevioPago.total, {
        montoEfectivo: montoEfectivo ?? monto_efectivo ?? pedidoPrevioPago.montoEfectivo,
        montoTransferencia: montoTransferencia ?? monto_transferencia ?? pedidoPrevioPago.montoTransferencia,
        montoTarjeta: montoTarjeta ?? monto_tarjeta ?? pedidoPrevioPago.montoTarjeta,
      })
      if (!montosResueltos.ok) {
        return NextResponse.json({ error: montosResueltos.error }, { status: 400 })
      }

      const updatePayload: any = { metodoPago: metodoEfectivo, ...montosResueltos.montos }
      if (pagoBool !== null) updatePayload.pago_confirmado = pagoBool

      const { data: filasPago, error } = await filtrarPorPagoPrevio(
        supabase.from('pedidos').update(updatePayload).eq('id', id),
        pedidoPrevioPago
      ).select('id')

      if (error) throw error
      if (!filasPago?.length) {
        return NextResponse.json({ error: 'El método de pago cambió en otra pantalla.' }, { status: 409 })
      }
      try {
        await notificarCambioPedido(id,'update',{ gpsIrrelevante: true })
      } catch {
        // El cambio ya quedó guardado; el panel lo levanta por su respaldo.
      }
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
    if (metodoFinal && !METODOS_VALIDOS.includes(metodoFinal)) {
      return NextResponse.json({ error: 'Método de pago no reconocido' }, { status: 400 })
    }
    if (metodoFinal) {
      updatePayload.metodoPago = metodoFinal
    }
    if (pago_confirmado !== undefined) {
      const pagoBoolEstado = convertirPagoConfirmado(pago_confirmado)
      if (pagoBoolEstado === null) {
        return NextResponse.json({ error: 'pago_confirmado inválido' }, { status: 400 })
      }
      updatePayload.pago_confirmado = pagoBoolEstado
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

    const { data: pedidoPrevio, error: errorLecturaEstado } = await supabase
      .from('pedidos')
      .select('estado, archivado, pago_confirmado, cadete_id, created_at, cocina_at, listo_at, en_camino_at, entregado_at, metodoPago, total, montoEfectivo, montoTransferencia, montoTarjeta')
      .eq('id', id)
      .maybeSingle()
    if (errorLecturaEstado) return NextResponse.json({ error: 'No se pudo verificar el pedido.' }, { status: 503 })
    if (!pedidoPrevio) return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 })
    if (pedidoPrevio.archivado || pedidoPrevio.estado === 'cancelado') return NextResponse.json({ error: 'Pedido fuera de reparto.' }, { status: 409 })

    // Un canje conserva «puntos» pase lo que pase: es lo que permite
    // devolver los Chefsitos si el pedido se cancela después.
    if (pedidoPrevio?.metodoPago === 'puntos') delete updatePayload.metodoPago

    if (updatePayload.metodoPago) {
      const montosEstado = resolverMontosPago(updatePayload.metodoPago, pedidoPrevio?.total, {
        montoEfectivo: montoEfectivo ?? monto_efectivo ?? pedidoPrevio?.montoEfectivo,
        montoTransferencia: montoTransferencia ?? monto_transferencia ?? pedidoPrevio?.montoTransferencia,
        montoTarjeta: montoTarjeta ?? monto_tarjeta ?? pedidoPrevio?.montoTarjeta,
      })
      if (!montosEstado.ok) {
        return NextResponse.json({ error: montosEstado.error }, { status: 400 })
      }
      Object.assign(updatePayload, montosEstado.montos)
    }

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
    const base = supabase.from('pedidos').update(updatePayload).eq('id', id)
    let cambio = updatePayload.metodoPago || updatePayload.pago_confirmado !== undefined
      ? filtrarPorPagoPrevio(base, pedidoPrevio)
      : base.eq('archivado', false).eq('estado', pedidoPrevio.estado)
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
    try {
      await notificarCambioPedido(id,'update',{ cadetesGps: [pedidoPrevio.cadete_id] })
    } catch {
      // El cambio ya quedó guardado; el panel lo levanta por su respaldo.
    }
    return NextResponse.json({ ok: true, pedido: pedidoAct })
  } catch (error) {
    console.error('[API Pública Pedidos POST] Error:', error)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}
