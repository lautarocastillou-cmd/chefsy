// app/api/tienda/pedido/route.ts
// Endpoint seguro para que los clientes de la tienda creen pedidos.
// Usa el cliente admin (service_role) para bypassear RLS.
// Incluye blindaje de precios, recálculo en backend, validación de puntos,
// verificación de horario/turno, rate-limit y protección de idempotencia.

import { randomInt } from 'node:crypto'
import { nuevoNavegador, socioActual } from '@/lib/chefsitos-acceso'
import { esPinValido, generarCodigoActivacion, telefonoSocio } from '@/lib/puntos-pin'
import { traducirErrorPuntos } from '@/lib/puntos-servidor'
import { after, NextResponse } from 'next/server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerEstadoHorarioLocal } from '@/lib/tiempo'
import { calcularCostoEnvio, resolverDireccionHumana, esEnlaceOCoordenadas, calcularDistanciaKm, UBICACION_LOCAL } from '@/lib/ubicacion'
import { obtenerIpCliente, verificarRateLimit } from '@/lib/rate-limit'
import {
  contarUnidadesPromoFlashEnItems,
  esItemPromoFlash,
} from '@/lib/promo-flash'
import {
  obtenerEstadoPromoFlashServidor,
  verificarYAutoDesactivarPromoFlashServidor,
} from '@/lib/promo-flash-servidor'
import { obtenerCartaPedidosHabilitados } from '@/lib/carta-pedidos-bloqueo'
import { obtenerSesionCliente } from '@/lib/auth-cliente-server'
import { marcarItemsSinChefsitos } from '@/lib/puntos-combos-servidor'
import { notificarCambioPedido } from '@/lib/pedidos-broadcast'
import {
  aceptacionPrecioValida,
  cotizarPedido,
  crearRecotizacion,
  limpiarBebidaRegaloDeNombre,
  redondearPesos,
  validarRepeticionPedido,
  type ProductoPrecioCatalogo,
} from '@/lib/pedido-compra'

const MAX_PEDIDOS_POR_SESION = 3 // máximo 3 pedidos activos por teléfono
const RATE_LIMIT_CHECKOUT_MAX = 15 // máximo 15 intentos por cada 10 minutos
const RATE_LIMIT_CHECKOUT_SEG = 10 * 60

// ── Validación estricta de estructura del payload ───────────────────────────────
function validarEstructuraPedido(body: any): string | null {
  if (!body || typeof body !== 'object') return 'Payload inválido'
  if (!body.id || typeof body.id !== 'string' || !body.id.trim() || body.id.length > 64) {
    return 'ID de pedido requerido e inválido (máx 64 caracteres)'
  }
  if (!body.cliente || typeof body.cliente !== 'string' || !body.cliente.trim() || body.cliente.length > 120) {
    return 'Nombre de cliente requerido (máx 120 caracteres)'
  }
  if (!body.telefono || typeof body.telefono !== 'string' || !body.telefono.trim() || body.telefono.length > 40) {
    return 'Teléfono requerido (máx 40 caracteres)'
  }
  if (body.direccion !== undefined && body.direccion !== null) {
    if (typeof body.direccion !== 'string' || body.direccion.length > 300) {
      return 'Dirección inválida (máx 300 caracteres)'
    }
  }
  if (body.observaciones !== undefined && body.observaciones !== null) {
    if (typeof body.observaciones !== 'string' || body.observaciones.length > 500) {
      return 'Observaciones demasiado largas (máx 500 caracteres)'
    }
  }
  if (!Array.isArray(body.productos) || body.productos.length === 0) {
    return 'El pedido debe contener al menos un producto'
  }
  if (body.productos.length > 50) {
    return 'El pedido no puede superar 50 ítems de producto'
  }
  if (!['delivery', 'retiro'].includes(body.tipoEntrega)) return 'Tipo de entrega inválido'
  if (!['efectivo', 'tarjeta', 'transferencia', 'sin_especificar'].includes(body.metodoPago)) return 'Método de pago inválido'
  if (typeof body.total !== 'number' || !Number.isFinite(body.total) || body.total < 0 || body.total > 10000000) {
    return 'Total inválido (debe ser un número finito entre 0 y 10.000.000)'
  }
  return null
}

// Un problema con el alta nunca debe obligar a volver a comprar.
async function prepararAlta(id: string, tel: string) {
  try {
    const db = obtenerSupabaseAdmin()
    for (let i = 0; i < 3; i++) {
      const referencia = generarCodigoActivacion(() => randomInt(65536) / 65536)
      const { data, error } = await db.rpc('club_alta_carta', {
        destino: id, tel, referencia, huella: nuevoNavegador().huella,
      })
      if (error?.code === '23505') continue
      return !error && typeof data === 'string' ? data : null
    }
  } catch { /* ofrecer el registro normal desde el comprobante */ }
  return null
}

const COLUMNAS_COMPROBANTE_PEDIDO =
  'id,total,costoEnvio,productos,cliente,telefono,tipoEntrega,coordenadas,direccion,metodoPago,observaciones,puntos_gastados,estado'

async function leerPedidoPorId(db: any, id: string) {
  return db.from('pedidos').select(COLUMNAS_COMPROBANTE_PEDIDO).eq('id', id).maybeSingle()
}

function solicitudRepeticionDesde(body: any, extra: any) {
  return {
    total: body.total,
    coordenadas: body.coordenadas,
    direccion: body.direccion,
    cliente: String(body.cliente),
    telefono: String(body.telefono),
    tipoEntrega: body.tipoEntrega,
    metodoPago: body.metodoPago,
    observaciones: body.observaciones ?? '',
    productos: body.productos,
    extra: extra ? { id: extra.id, indice: extra.indice, puntos: extra.puntos } : null,
  }
}

export async function POST(request: Request) {
  try {
    const ip = obtenerIpCliente(request)
    const rateCheck = verificarRateLimit(`checkout-tienda:${ip}`, RATE_LIMIT_CHECKOUT_MAX, RATE_LIMIT_CHECKOUT_SEG)

    // ── 1. Rate limit por IP ──────────────────────────────────────────────────
    if (!rateCheck.permitido) {
      console.warn(`[API Pedido] Rate limit excedido para IP: ${ip}`)
      return NextResponse.json(
        { error: 'Demasiadas solicitudes. Intentá de nuevo en unos minutos.' },
        {
          status: 429,
          headers: {
            'Retry-After': String(rateCheck.segundosParaReset),
            'Cache-Control': 'no-store'
          }
        }
      )
    }

    if (!request.headers.get('content-type')?.startsWith('application/json')) {
      return NextResponse.json({ error: 'Formato de pedido inválido.' }, { status:415 })
    }
    const body = await request.json()
    const soloRecuperar = body?.soloRecuperar === true
    const extra = body?.extraClub
    const alta = body?.altaClub === true
    // Ningún dato del canje, en particular el PIN, forma parte de pedidos.
    if (body && typeof body === 'object') {
      delete body.extraClub
      delete body.altaClub
      delete body.soloRecuperar
    }

    // ── 2. Validar estructura del payload ─────────────────────────────────────
    const errorValidacion = validarEstructuraPedido(body)
    if (errorValidacion) {
      return NextResponse.json({ error: errorValidacion }, { status: 400 })
    }

    const telClub = telefonoSocio(body.telefono)
    if (telClub && (extra || alta)) body.telefono = telClub
    if ((extra || alta) && (!telClub || body.origen !== 'carta' || !/^carta-[a-f0-9-]{36}$/.test(body.id))) {
      return NextResponse.json({ error: 'Revisá el número de WhatsApp con código de área.' }, { status: 400 })
    }
    if (body.productos.some((p: Record<string,unknown>) => !p || typeof p !== 'object' || 'canjeClub' in p || String(p.idCatalogo).startsWith('extra:'))) {
      return NextResponse.json({ error: 'Elegí el extra desde Chefsitos.' }, { status: 400 })
    }
    const socio = extra ? await socioActual() : null
    if (extra) {
      if (!socio || socio.telefono !== telClub || alta) {
        return NextResponse.json({ error:'Usá la sesión y el WhatsApp del mismo socio para canjear.' }, { status:403 })
      }
      if (!esPinValido(extra.pin) || typeof extra.id !== 'string' || !extra.id.startsWith('extra:') ||
          !Number.isSafeInteger(extra.puntos) || !Number.isInteger(extra.indice) || !body.productos[extra.indice]?.idCatalogo) {
        return NextResponse.json({ error:'Revisá el extra, el plato y el PIN.' }, { status:400 })
      }
      if (!verificarRateLimit('puntos-canje-tel:' + telClub,8,600).permitido) {
        return NextResponse.json({ error:'Esperá unos minutos para volver a canjear.' }, { status:429 })
      }
    }
    const supabaseAdmin = obtenerSupabaseAdmin()

    // ── 3. IDEMPOTENCIA: Evitar duplicados por doble-clic o reintento de red ──
    // La misma consulta existente trae los importes persistidos para devolver un
    // comprobante verificable, sin revelar datos a quien sólo conoce el ID.
    const pedidoId = String(body.id).trim()
    const { data: pedidoExistente, error: errorPedidoExistente } =
      await leerPedidoPorId(supabaseAdmin, pedidoId)

    if (errorPedidoExistente) {
      console.error('[API Pedido] Error al verificar pedido existente:', errorPedidoExistente.message)
      return NextResponse.json(
        { error: 'No pudimos verificar si el pedido ya fue registrado. Reintentá sin cambiar el pedido.' },
        { status: 503 }
      )
    }

    if (pedidoExistente) {
      const repeticion = validarRepeticionPedido(pedidoExistente, solicitudRepeticionDesde(body, extra))
      if (!repeticion) {
        return NextResponse.json(
          {
            error: 'No pudimos verificar el registro. Revisá los datos del pedido e intentá de nuevo.',
            motivo: 'conflicto_pedido',
          },
          { status: 409 }
        )
      }
      // El pedido ya fue insertado previamente con éxito: responder el mismo
      // comprobante persistido sin duplicar ni volver a debitar.
      const referencia = alta && telClub ? await prepararAlta(pedidoId, telClub) : null
      return NextResponse.json({
        ok: true,
        id: pedidoExistente.id,
        yaProcesado: true,
        total: repeticion.total,
        subtotal: repeticion.subtotal,
        costoEnvio: repeticion.costoEnvio,
        productos: repeticion.productos,
        recompensa: repeticion.recompensa,
        referencia,
      })
    }

    // ── 3B. CANDADO DE EMERGENCIA DE /carta: si el admin lo cerró, no entra
    // ningún pedido NUEVO desde la carta aunque el turno esté abierto. La
    // tienda y el POS/mostrador siguen funcionando. Una repetición ya
    // registrada arriba sí devuelve su comprobante: deshabilitar la carta
    // después del alta no debe dejar al cliente sin poder recuperarlo.
    if (soloRecuperar) {
      return NextResponse.json({ error: 'No encontramos ese pedido registrado. Consultá al local antes de volver a pedir.' }, { status: 404 })
    }
    const vieneDeCarta =
      body.origen === 'carta' ||
      String(body.id || '').startsWith('carta-') ||
      String(body.observaciones || '').includes('[carta]')
    if (vieneDeCarta && !(await obtenerCartaPedidosHabilitados())) {
      console.warn('[API Pedido] Intento desde /carta con pedidos bloqueados desde IP:', ip)
      return NextResponse.json(
        {
          error: 'Los pedidos desde la carta están pausados en este momento. Pedilos por WhatsApp o en el local.',
          motivo: 'carta_bloqueada',
        },
        { status: 403 }
      )
    }

    // ── 4. BLINDAJE DE TURNOS: Verificar en tiempo real que el local esté ABIERTO
    const { data: turnoData, error: turnoError } = await supabaseAdmin
      .from('turnos')
      .select('activo, tipo_turno')
      .eq('id', 1)
      .single()

    const estaActivoDb = !turnoError && turnoData ? Boolean(turnoData.activo) : false
    const esTurnoPrueba = turnoData?.tipo_turno === 'prueba'

    // Un turno de PRUEBA deja la tienda online cerrada para los clientes
    // externos (misma regla que /api/tienda/turno). Antes este endpoint solo
    // miraba `activo`, asi que un POST directo entraba igual durante un turno
    // de prueba, aunque la tienda se mostrara cerrada.
    if (esTurnoPrueba) {
      console.warn(`[API Pedido] Intento de compra con turno de prueba desde IP: ${ip}`)
      return NextResponse.json(
        {
          error: 'El local se encuentra cerrado temporalmente.',
          motivo: 'turno_prueba',
          esDomingo: false,
        },
        { status: 400 }
      )
    }

    const estadoLocal = obtenerEstadoHorarioLocal(estaActivoDb)

    if (!estadoLocal.abierto) {
      console.warn(`[API Pedido] Intento de compra con local cerrado (${estadoLocal.motivo}) desde IP: ${ip}`)
      return NextResponse.json(
        {
          error: estadoLocal.mensaje,
          motivo: estadoLocal.motivo,
          esDomingo: estadoLocal.esDomingo,
        },
        { status: 400 }
      )
    }

    const telefono = String(body.telefono).trim()
    // El id de la cuenta sale del token del cliente o de un token de Google.
    //
    // El `cliente_id` del body no prueba nada: cualquiera podria mandar el id
    // de otro. Se valida el token y el id sale de ahi.
    let clienteId: string | null = null
    // Primero la cuenta propia (teléfono + clave): es la que el contexto del
    // cliente resuelve con prioridad, así que si existe, manda su cookie.
    try {
      const sesionCliente = await obtenerSesionCliente()
      clienteId = sesionCliente?.clienteId ?? null
    } catch {
      clienteId = null
    }
    // Si no hay cookie propia, se acepta una sesión de Google validando el
    // token contra Supabase. Un `cliente_id` del body nunca es prueba.
    const accessToken = typeof body.access_token === 'string' ? body.access_token.trim() : ''
    if (!clienteId && accessToken) {
      try {
        const { data: authData } = await supabaseAdmin.auth.getUser(accessToken)
        clienteId = authData?.user?.id ?? null
      } catch {
        clienteId = null
      }
    }

    // ── 5. Límite de pedidos activos por teléfono ─────────────────────────────
    const { count, error: countError } = await supabaseAdmin
      .from('pedidos')
      .select('id', { count: 'exact', head: true })
      .eq('telefono', telefono)
      .eq('archivado', false)
      .not('estado', 'in', '("entregado","cancelado")')

    if (countError) {
      console.error('[API Pedido] Error al verificar pedidos activos:', countError.message)
    } else if (!pedidoExistente && (count ?? 0) >= MAX_PEDIDOS_POR_SESION) {
      console.warn(`[API Pedido] Límite de pedidos activos alcanzado para tel: ${telefono}`)
      return NextResponse.json(
        { error: `Tenés ${count} pedidos activos. Esperá que sean entregados antes de hacer uno nuevo.` },
        { status: 429 }
      )
    }

    // ── 6. BLINDAJE DE PRECIOS: Recálculo Forzoso en Backend ─────────────────
    // Extraer todos los IDs de producto del catálogo
    const idsCatalogo = Array.from(
      new Set(
        body.productos
          .map((p: any) => p.idCatalogo || p.id)
          .filter((id: any) => typeof id === 'string' && id.trim().length > 0)
      )
    ) as string[]

    // Consultar precios reales en la base de datos oficial
    const { data: productosDb, error: errProdDb } = await supabaseAdmin
      .from('productos')
      .select('id, nombre, precio, precio_puntos, activo')
      .in('id', idsCatalogo)

    if (errProdDb) {
      console.error('[API Pedido] Error consultando productos en DB:', errProdDb.message)
      return NextResponse.json({ error: 'Error al verificar el catálogo de productos.' }, { status: 500 })
    }

    const mapProductosDb = new Map((productosDb || []).map((p) => [p.id, p]))


    // ── 6A. BLINDAJE PROMO BEBIDA GRATIS: si está desactivada, retirar el regalo ──
    try {
      const { data: cfgTienda } = await supabaseAdmin
        .from('configuracion_tienda')
        .select('promo_popup')
        .eq('id', 1)
        .maybeSingle()
      if (cfgTienda?.promo_popup?.activo === false) {
        body.productos = body.productos.map((item: any) =>
          typeof item?.nombre === 'string'
            ? { ...item, nombre: limpiarBebidaRegaloDeNombre(item.nombre) }
            : item
        )
      }
    } catch {
      // Si no se puede leer la config, no se bloquea el pedido (default histórico: promo activa)
    }

    // ── 6B. BLINDAJE PROMO FLASH (Burger Cheese $5.000 — límite y vigencia) ──
    const tienePosibleItemPromo = contarUnidadesPromoFlashEnItems(body.productos) > 0
    let estadoPromoFlashActual: Awaited<ReturnType<typeof obtenerEstadoPromoFlashServidor>> | null = null
    let cantidadPromoFlashPedido = 0

    if (tienePosibleItemPromo) {
      estadoPromoFlashActual = await obtenerEstadoPromoFlashServidor()
      cantidadPromoFlashPedido = contarUnidadesPromoFlashEnItems(
        body.productos,
        estadoPromoFlashActual.config.precioPromo
      )
    }

    // Los límites de la promo solo aplican a unidades vendidas a precio promo.
    // Si la promo no está disponible (agotada/vencida/pausada), la Burger Cheese
    // se sigue pudiendo pedir a precio regular: se reconvierte en el loop de abajo
    // en vez de rechazar el pedido completo.
    if (cantidadPromoFlashPedido > 0 && estadoPromoFlashActual && estadoPromoFlashActual.disponible) {

      if (cantidadPromoFlashPedido > estadoPromoFlashActual.config.maxPorPedido) {
        return NextResponse.json(
          {
            error: `Podés pedir hasta ${estadoPromoFlashActual.config.maxPorPedido} Burger Cheese de la promo por pedido.`,
          },
          { status: 400 }
        )
      }

      if (cantidadPromoFlashPedido > estadoPromoFlashActual.restantes) {
        return NextResponse.json(
          {
            error:
              estadoPromoFlashActual.restantes === 1
                ? '¡Uy! Solo queda 1 Burger Cheese de la promo de hoy. Ajustá la cantidad en tu carrito.'
                : `¡Uy! Solo quedan ${estadoPromoFlashActual.restantes} Burger Cheese de la promo de hoy. Ajustá la cantidad en tu carrito.`,
            restantesPromo: estadoPromoFlashActual.restantes,
          },
          { status: 409 }
        )
      }
    }

    // ── 7. Validación del Costo de Envío ─────────────────────────────────────
    let costoEnvioCalculado = 0
    if (body.tipoEntrega === 'delivery') {
      if (body.distanciaKm && typeof body.distanciaKm === 'number' && body.distanciaKm > 0) {
        costoEnvioCalculado = calcularCostoEnvio(body.distanciaKm)
      } else if (body.coordenadas && typeof body.coordenadas.latitud === 'number' && typeof body.coordenadas.longitud === 'number') {
        const dist = calcularDistanciaKm(UBICACION_LOCAL, body.coordenadas) * 1.25
        costoEnvioCalculado = calcularCostoEnvio(dist)
      } else {
        return NextResponse.json(
          { error: 'Para pedidos con delivery es obligatorio contar con la ubicación exacta en el mapa para calcular el costo de envío.' },
          { status: 400 }
        )
      }
      // Garantizar que ningún delivery cobre menos del piso operativo ($1.500)
      costoEnvioCalculado = Math.max(redondearPesos(costoEnvioCalculado), 1500)
    } else {
      costoEnvioCalculado = 0
    }

    // ── 8. Cotización única: redondeo entero y reglas de precio del servidor ──
    const cotizacion = cotizarPedido({
      productos: body.productos,
      mapaProductos: mapProductosDb as Map<string, ProductoPrecioCatalogo>,
      promoFlash: estadoPromoFlashActual,
      esItemPromoFlash,
      tipoEntrega: body.tipoEntrega,
      costoEnvio: costoEnvioCalculado,
      costoEnvioDeclarado: body.costoEnvio,
    })
    if (!cotizacion.ok) {
      return NextResponse.json({ error: cotizacion.error }, { status: cotizacion.status })
    }

    const subtotalCalculado = cotizacion.subtotal
    costoEnvioCalculado = cotizacion.costoEnvio
    const totalCalculado = cotizacion.total
    const totalCliente = redondearPesos(body.total)
    // La UI reenvía los importes nuevos. Aun si coinciden, validar la aceptación.
    const requiereRecotizacion = body.aceptacionPrecio !== undefined ||
      totalCalculado !== totalCliente || cotizacion.cambios.length > 0

    // ── 9. Confirmación explícita del importe antes de insertar o canjear ────
    if (requiereRecotizacion) {
      const recotizacion = crearRecotizacion({
        id: pedidoId,
        totalAnterior: totalCliente,
        subtotal: subtotalCalculado,
        costoEnvio: costoEnvioCalculado,
        total: totalCalculado,
        cambios: cotizacion.cambios,
        productos: cotizacion.comprobanteProductos,
      })
      if (!aceptacionPrecioValida(body, recotizacion)) {
        console.warn(
          `[API Pedido] Recotización requerida desde IP ${ip}: Cliente envió $${totalCliente}, Backend calculó $${totalCalculado}`
        )
        return NextResponse.json(
          {
            ok: false,
            motivo: 'recotizacion',
            requiereConfirmacion: true,
            error: recotizacion.mensaje,
            totalCalculado,
            recotizacion,
          },
          { status: 409 }
        )
      }
    }

    // Solo club_pedido_carta puede descontar puntos al adjuntar un extra.
    const totalPuntosAGastar = 0

    // Carrera entre envíos concurrentes: si el INSERT (o la RPC de canje)
    // choca contra la PK, otra solicitud ya registró este mismo intento.
    // Se relee la fila ganadora y, sólo si el contenido coincide, se
    // devuelve el mismo comprobante sin insertar ni canjear de nuevo. Si
    // no hay fila, el 23505 era de otra restricción y no cuenta como éxito.
    const recuperarComprobanteTrasChoque = async (): Promise<NextResponse | null> => {
      const { data: ganador, error: errorLectura } = await leerPedidoPorId(supabaseAdmin, pedidoId)
      if (errorLectura) {
        console.error('[API Pedido] Error al releer tras conflicto de unicidad:', errorLectura.message)
        return NextResponse.json(
          { error: 'No pudimos verificar si el pedido ya fue registrado. Reintentá sin cambiar el pedido.' },
          { status: 503 }
        )
      }
      if (!ganador) return null
      const repeticion = validarRepeticionPedido(ganador, solicitudRepeticionDesde(body, extra))
      if (!repeticion) {
        return NextResponse.json(
          {
            error: 'No pudimos verificar el registro. Revisá los datos del pedido e intentá de nuevo.',
            motivo: 'conflicto_pedido',
          },
          { status: 409 }
        )
      }
      const referencia = alta && telClub ? await prepararAlta(pedidoId, telClub) : null
      return NextResponse.json({
        ok: true,
        id: pedidoId,
        yaProcesado: true,
        total: repeticion.total,
        subtotal: repeticion.subtotal,
        costoEnvio: repeticion.costoEnvio,
        productos: repeticion.productos,
        recompensa: repeticion.recompensa,
        referencia,
      })
    }

    // Un pedido de PRUEBA no acredita puntos reales: el turno de prueba está
    // para probar el sistema, no para regalar Chefsitos. El turno se lee de
    // la tabla turnos (el mismo dato que usa el POS) y el body puede marcar
    // el pedido como prueba por su cuenta.
    //
    // Antes esto no se tenía en cuenta: un pedido hecho desde la tienda
    // durante un turno de prueba acreditaba puntos de verdad.
    const esPedidoPrueba =
      Boolean(body?.es_prueba) ||
      String(body?.turno_tipo ?? '') === 'prueba' ||
      String(turnoData?.tipo_turno ?? '') === 'prueba'

    // ── 11. Inserción Autorizada del Pedido con Valores Auditados ────────────
    let direccionAuditada = body.direccion || ''
    if (body.tipoEntrega === 'delivery') {
      try {
        direccionAuditada = await resolverDireccionHumana(direccionAuditada, body.coordenadas)
      } catch (_) {}
    }

    const payload = {
      ...body,
      id: pedidoId,
      direccion: direccionAuditada,
      total: totalCalculado, // Total verificado por el servidor
      costoEnvio: costoEnvioCalculado, // Costo de envío verificado
      productos: cotizacion.productos,
      puntos_gastados: totalPuntosAGastar,
      estado: 'nuevo',
      puntos_ganados: 0, // La base acredita al entregar, nunca al enviar el carrito.
      archivado: false,
    }
    delete payload.envioManual
    delete payload.access_token
    delete payload.aceptacionPrecio
    // `turno_tipo` es columna real de `pedidos`. Antes se borraba del body y
    // el pedido quedaba siempre como 'noche', aunque fuera un turno de
    // prueba: la auditoría no tenía forma de saber que ese pedido no era
    // real. Ahora se escribe el turno REAL de la base, no el que manda el
    // cliente.
    payload.turno_tipo = String(turnoData?.tipo_turno ?? 'noche')
    payload.es_prueba = esPedidoPrueba
    // El id de la cuenta no se acepta del cliente: o sale del token, o no hay.
    payload.cliente_id = clienteId
    // `origen` es una marca de origen que viaja en el body (ej. "carta") para
    // el candado de arriba. No es columna de `pedidos`: insertarla daba
    // "Could not find the 'origen' column of 'pedidos' in the schema cache"
    // y ningún pedido de la carta entraba.
    delete payload.origen
    // Los combos/promos se cobran, pero no generan Chefsitos: la base mira
    // esta marca al entregar (migración 035).
    payload.productos = await marcarItemsSinChefsitos(payload.productos)

    let recompensa = null
    if (extra && socio) {
      const { data, error } = await supabaseAdmin.rpc('club_pedido_carta', {
        datos: payload, tel: socio.telefono, version_socio: socio.version, pin: extra.pin,
        premio: extra.id, precio_pts: extra.puntos, indice: extra.indice,
      })
      if (error || !data) {
        if (error?.code === '23505') {
          const recuperado = await recuperarComprobanteTrasChoque()
          if (recuperado) return recuperado
        }
        const mensaje = error?.message === 'EXTRA_INCOMPATIBLE' ? 'Este extra no está disponible para ese plato.'
          : error?.message === 'SESION' ? 'Volvé a iniciar sesión para canjear.'
          : error?.message === 'PEDIDO_INVALIDO' ? 'Este pedido no admite el extra. Revisá el carrito.'
          : error?.message === 'PREMIO_NO_DISPONIBLE' ? 'El premio cambió. Actualizá el carrito.'
          : error ? traducirErrorPuntos(error).mensaje : 'No pudimos confirmar el canje.'
        return NextResponse.json({ error: mensaje }, { status: error?.code==='P0001' ? 409 : 503 })
      }
      // La RPC 037 serializa por ticket. Una carrera puede resolverse con
      // éxito y repetido=true sin pasar por el manejo de errores 23505.
      if (data.repetido === true) {
        return await recuperarComprobanteTrasChoque() ?? NextResponse.json(
          { error: 'No pudimos verificar el canje. Reintentá sin cambiar el pedido.' },
          { status: 503 }
        )
      }
      recompensa = data
    } else {
      const { error: insertError } = await supabaseAdmin.from('pedidos').insert(payload)

      if (insertError) {
        if (insertError.code === '23505') {
          const recuperado = await recuperarComprobanteTrasChoque()
          if (recuperado) return recuperado
        }
        console.error('[API Pedido] Error al insertar:', insertError.message)
        return NextResponse.json(
          { error: 'No pudimos registrar el pedido. Reintentá sin cambiar el pedido.' },
          { status: 500 }
        )
      }
    }
    // Recepción en el local (12.3): el alta efectiva avisa una sola vez por
    // el canal de operaciones, con el mismo presupuesto global de Realtime.
    // Las repeticiones, recuperaciones de carrera y recotizaciones ya
    // volvieron arriba sin pasar por acá. Si el aviso falla, la venta ya
    // quedó registrada y el panel la levanta por su respaldo de SWR.
    // Iniciar ahora y mantener viva la tarea después de responder, sin
    // trasladar los tiempos de reserva y broadcast a la compra.
    const aviso = Promise.resolve().then(() => notificarCambioPedido(pedidoId, 'insert'))
      .catch(() => console.warn('[API Pedido] No se pudo avisar el alta al panel.'))
    try {
      after(() => aviso)
    } catch {
      // Sin contexto de Next se espera el mismo envío, nunca se repite.
      await aviso
    }

    const referencia = alta && telClub && !esPedidoPrueba ? await prepararAlta(pedidoId, telClub) : null

    // Si este pedido incluyó Burger Cheese de la Promo Flash, verificamos si se alcanzó
    // el tope configurado para desactivarla automáticamente en la base de datos.
    if (cantidadPromoFlashPedido > 0) {
      try {
        await verificarYAutoDesactivarPromoFlashServidor()
      } catch (promoErr) {
        console.warn('[API Pedido] Error actualizando estado auto-límite de Promo Flash:', promoErr)
      }
    }

    return NextResponse.json({
      ok: true,
      id: pedidoId,
      total: totalCalculado,
      subtotal: subtotalCalculado,
      costoEnvio: costoEnvioCalculado,
      productos: cotizacion.comprobanteProductos,
      puntosGanados: 0,
      referencia, recompensa,
    })
  } catch (err: any) {
    console.error('[API Pedido] Error inesperado:', err)
    return NextResponse.json({ error: 'Error interno del servidor al procesar el pedido.' }, { status: 500 })
  }
}
