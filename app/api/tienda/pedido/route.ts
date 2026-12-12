// app/api/tienda/pedido/route.ts
// Endpoint seguro para que los clientes de la tienda creen pedidos.
// Usa el cliente admin (service_role) para bypassear RLS.
// Incluye blindaje de precios, recálculo en backend, validación de puntos,
// verificación de horario/turno, rate-limit y protección de idempotencia.

import { NextResponse } from 'next/server'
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
import { acreditarPuntosDePedido, calcularPuntosPedido, obtenerConfigPuntos } from '@/lib/puntos-servidor'
import { chefsitosHabilitadoParaSesion } from '@/lib/chefsitos-acceso'

const MAX_PEDIDOS_POR_SESION = 3 // máximo 3 pedidos activos por teléfono

// Bebida de regalo de la promo del día: llega como anexo en el nombre del ítem
// ("Producto (+ Bebida de regalo: Fanta 375cc)"). Si la promo está desactivada
// en la configuración, se retira del pedido antes de validar precios.
const NOMBRES_BEBIDA_REGALO = [
  'Bebida de regalo: Fanta 375cc',
  'Bebida de regalo: Sprite 375cc',
  'Bebida de regalo: Coca-Cola 375cc',
]

function limpiarBebidaRegaloDeNombre(nombre: string): string {
  let limpio = nombre
  for (const token of NOMBRES_BEBIDA_REGALO) {
    if (limpio.includes(token)) limpio = limpio.split(token).join('')
  }
  return limpio
    .replace(/\(\+\s*\|\s*/g, '(+ ')
    .replace(/\s*\|\s*\)/g, ')')
    .replace(/\(\+\s*,/g, '(+ ')
    .replace(/,\s*\)/g, ')')
    .replace(/,\s*,/g, ',')
    .replace(/\(\+\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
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

    const body = await request.json()

    // ── 2. Validar estructura del payload ─────────────────────────────────────
    const errorValidacion = validarEstructuraPedido(body)
    if (errorValidacion) {
      return NextResponse.json({ error: errorValidacion }, { status: 400 })
    }

    const supabaseAdmin = obtenerSupabaseAdmin()

    // ── 2B. CANDADO DE EMERGENCIA DE /carta: si el admin lo cerró, no entra
    // ningún pedido desde la carta aunque el turno esté abierto. La tienda y
    // el POS/mostrador siguen funcionando normalmente.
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

    // ── 3. IDEMPOTENCIA: Evitar duplicados por doble-clic o reintento de red ──
    const pedidoId = String(body.id).trim()
    const { data: pedidoExistente } = await supabaseAdmin
      .from('pedidos')
      .select('id, total, estado')
      .eq('id', pedidoId)
      .maybeSingle()

    if (pedidoExistente) {
      // El pedido ya fue insertado previamente con éxito: responder OK sin duplicar
      return NextResponse.json({ ok: true, id: pedidoExistente.id, yaProcesado: true })
    }

    // ── 4. BLINDAJE DE TURNOS: Verificar en tiempo real que el local esté ABIERTO
    const { data: turnoData, error: turnoError } = await supabaseAdmin
      .from('turnos')
      .select('activo, tipo_turno')
      .eq('id', 1)
      .single()

    const estaActivoDb = !turnoError && turnoData ? Boolean(turnoData.activo) : false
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
    // La tienda vieja paga con `clientes.puntos_actuales`; ese saldo solo
    // existe si hay sesión de cliente. El `cliente_id` del body no prueba
    // nada: cualquiera podría mandar el id de otro y gastarle los puntos.
    // Se valida el token de Supabase y el id sale de ahí. La carta no usa
    // este saldo: usa Chefsitos por teléfono.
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
    } else if ((count ?? 0) >= MAX_PEDIDOS_POR_SESION) {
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

    // El precio en Chefsitos vive en la tabla premios, no en productos.
    // Se leen solo los premios activos para que un producto pausado no se
    // pueda canjear por la tienda vieja.
    const { data: premiosDb } = await supabaseAdmin
      .from('premios')
      .select('producto_id, precio_puntos, activo')
      .in('producto_id', idsCatalogo)
    const mapPremiosDb = new Map(
      (premiosDb || [])
        .filter((p) => p.activo !== false)
        .map((p) => [p.producto_id, Number(p.precio_puntos) || 0])
    )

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
    let promoConvertidaARegular = false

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

    let subtotalCalculado = 0
    let puntosRequeridos = 0

    for (const item of body.productos) {
      const idProducto = item.idCatalogo || item.id
      const cantidad = Number(item.cantidad)

      if (!Number.isInteger(cantidad) || cantidad <= 0 || cantidad > 50) {
        return NextResponse.json({ error: `Cantidad inválida para el producto "${item.nombre || 'desconocido'}"` }, { status: 400 })
      }

      // Ítem de Promo Flash: validar precio exacto en servidor (nunca $0 ni canje por puntos)
      if (estadoPromoFlashActual && esItemPromoFlash(item, estadoPromoFlashActual.config.precioPromo)) {
        const precioItemCliente = Number(item.precio) || 0
        if (!estadoPromoFlashActual.disponible) {
          // Promo agotada/vencida/pausada: se vende a precio regular, no se bloquea.
          const prodDbPromo = mapProductosDb.get(item.idCatalogo || item.id)
          const precioCatalogo = prodDbPromo ? Number(prodDbPromo.precio) || 0 : 0
          const precioRegular =
            precioCatalogo > estadoPromoFlashActual.config.precioPromo
              ? precioCatalogo
              : estadoPromoFlashActual.config.precioRegular > estadoPromoFlashActual.config.precioPromo
                ? estadoPromoFlashActual.config.precioRegular
                : precioItemCliente
          item.precio = precioRegular
          subtotalCalculado += precioRegular * cantidad
          promoConvertidaARegular = true
          continue
        }
        if (Boolean(item.pago_con_puntos || item.nombre?.includes('[PAGADO CON PUNTOS]'))) {
          return NextResponse.json(
            { error: 'La Promo Burger Cheese $5.000 no se puede canjear con puntos.' },
            { status: 400 }
          )
        }
        if (precioItemCliente < estadoPromoFlashActual.config.precioPromo) {
          console.warn(
            `[API Pedido Security] Precio adulterado en Promo Flash: Cliente envió $${precioItemCliente}, Promo es $${estadoPromoFlashActual.config.precioPromo}`
          )
          return NextResponse.json(
            { error: 'El precio de la Promo Burger Cheese cambió. Por favor recargá la tienda.' },
            { status: 400 }
          )
        }
        subtotalCalculado += precioItemCliente * cantidad
        continue
      }

      const prodDb = mapProductosDb.get(idProducto)

      if (prodDb) {
        // Validar que el producto no esté pausado
        if (prodDb.activo === false) {
          return NextResponse.json(
            { error: `El producto "${prodDb.nombre}" no está disponible en este momento.` },
            { status: 400 }
          )
        }

        const precioItemCliente = Number(item.precio) || 0

        // Caso A: Pago con Puntos
        if (precioItemCliente === 0 && Boolean(item.pago_con_puntos || item.nombre?.includes('[PAGADO CON PUNTOS]'))) {
          if (!clienteId) {
            return NextResponse.json(
              { error: 'Para pagar con puntos iniciá sesión en la tienda. En la carta, canjeá tus Chefsitos desde el botón Chefsitos.' },
              { status: 401 }
            )
          }
          const precioPuntosPremio = mapPremiosDb.get(prodDb.id) || 0
          if (precioPuntosPremio <= 0) {
            return NextResponse.json(
              { error: `El producto "${prodDb.nombre}" no puede canjearse por puntos.` },
              { status: 400 }
            )
          }
          puntosRequeridos += precioPuntosPremio * cantidad
        } else {
          // Caso B: Pago normal en dinero
          const precioBaseDb = Number(prodDb.precio) || 0

          // El precio unitario no puede ser inferior al precio base registrado en la base de datos
          if (precioItemCliente < precioBaseDb) {
            console.warn(`[API Pedido Security] Intento de precio adulterado para ${prodDb.nombre}: Cliente envió $${precioItemCliente}, DB es $${precioBaseDb}`)
            return NextResponse.json(
              { error: `El precio de "${prodDb.nombre}" cambió. Por favor actualizá tu menú.` },
              { status: 400 }
            )
          }

          subtotalCalculado += precioItemCliente * cantidad
        }
      } else {
        // Si no está en la tabla productos (caso legacy/combo no registrado), validamos con el precio enviado
        const precioUnitario = Math.max(0, Number(item.precio) || 0)
        subtotalCalculado += precioUnitario * cantidad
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
      costoEnvioCalculado = Math.max(costoEnvioCalculado, 1500)
    } else {
      costoEnvioCalculado = 0
    }

    // ── 8. Validación de Saldo de Puntos del Cliente ─────────────────────────
    const totalPuntosAGastar = Math.max(Number(body.puntos_gastados) || 0, puntosRequeridos)

    if (clienteId && totalPuntosAGastar > 0) {
      // La columna se llama `puntos_actuales`, NO `puntos`. Con `puntos`,
      // Postgres devolvía 42703 y caía al 400 de abajo, así que pagar con
      // puntos desde la tienda no funcionaba para ningún cliente.
      // Los otros 19 lugares del proyecto que consultan `clientes` ya usan
      // el nombre correcto; este se había quedado atrás.
      const { data: clienteDb, error: errCliente } = await supabaseAdmin
        .from('clientes')
        .select('id, puntos_actuales')
        .eq('id', clienteId)
        .single()

      if (errCliente || !clienteDb) {
        console.error('[API Pedido] Error verificando saldo del cliente:', errCliente)
        return NextResponse.json({ error: 'No se pudo verificar la cuenta del cliente.' }, { status: 400 })
      }

      const saldoActual = Number(clienteDb.puntos_actuales) || 0
      if (saldoActual < totalPuntosAGastar) {
        return NextResponse.json(
          {
            error: `Puntos insuficientes. Tu saldo actual es de ${saldoActual} pts (se requieren ${totalPuntosAGastar} pts).`,
          },
          { status: 400 }
        )
      }
    }

    // ── 9. Comparación Final y Detección de Discrepancias ────────────────────
    const totalCalculado = subtotalCalculado + costoEnvioCalculado
    const totalCliente = Number(body.total) || 0

    // Tolerancia máxima de $10 por posibles diferencias mínimas de redondeo.
    // Si una Burger Cheese a precio promo se reconvirtió a regular (promo no
    // disponible), el total del servidor manda y no se rechaza por diferencia.
    if (!promoConvertidaARegular && Math.abs(totalCalculado - totalCliente) > 10) {
      console.warn(
        `[API Pedido Security Alert] Discrepancia de total detectada desde IP ${ip}: Cliente envió $${totalCliente}, Backend calculó $${totalCalculado} (Subtotal: $${subtotalCalculado}, Envío: $${costoEnvioCalculado})`
      )
      return NextResponse.json(
        {
          error: 'Hubo una diferencia en los precios o costo de envío del pedido. Por favor recargá la página para confirmar el total actualizado.',
          totalCalculado,
        },
        { status: 400 }
      )
    }

    // ── 10. Chefsitos que va a sumar este pedido ────────────────────────────
    // La regla (porcentaje) es configurable desde el panel. Los puntos solo se
    // acreditan después de que el pedido quedó insertado (más abajo).
    // Mientras Chefsitos está en desarrollo, solo se acredita con sesión ADMIN:
    // un pedido de un cliente común queda con 0 puntos y no ensucia el libro.
    const chefsitosHabilitados = await chefsitosHabilitadoParaSesion()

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

    const puntosGanadosCalculados = chefsitosHabilitados && !esPedidoPrueba
      ? calcularPuntosPedido(totalCalculado, await obtenerConfigPuntos())
      : 0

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
      puntos_gastados: totalPuntosAGastar,
      puntos_ganados: puntosGanadosCalculados,
      archivado: false,
    }
    delete payload.envioManual
    delete payload.access_token
    // `turno_tipo` es columna real de `pedidos`. Antes se borraba del body y
    // el pedido quedaba siempre como 'noche', aunque fuera un turno de
    // prueba: la auditoría no tenía forma de saber que ese pedido no era
    // real. Ahora se escribe el turno REAL de la base, no el que manda el
    // cliente.
    payload.turno_tipo = String(turnoData?.tipo_turno ?? 'noche')
    payload.es_prueba = esPedidoPrueba
    // El id de la cuenta no se acepta del cliente: o sale del token, o no hay.
    payload.cliente_id = clienteId,
    // `origen` es una marca de origen que viaja en el body (ej. "carta") para
    // el candado de arriba. No es columna de `pedidos`: insertarla daba
    // "Could not find the 'origen' column of 'pedidos' in the schema cache"
    // y ningún pedido de la carta entraba.
    delete payload.origen

    const { error: insertError } = await supabaseAdmin.from('pedidos').insert(payload)

    if (insertError) {
      console.error('[API Pedido] Error al insertar:', insertError.message)
      return NextResponse.json({ error: insertError.message }, { status: 500 })
    }

    // ── Pago con puntos de la tienda vieja ──────────────────────────────────
    // `clientes.puntos_actuales` es otro saldo, el de las cuentas de la
    // tienda. Se descuenta recién cuando el pedido ya existe. Si falla, el
    // pedido queda registrado y se ve en el log; no se pierden puntos.
    if (clienteId && totalPuntosAGastar > 0) {
      const { error: rpcPuntosViejos } = await supabaseAdmin.rpc('procesar_compra_puntos', {
        p_cliente_id: clienteId,
        p_puntos_a_gastar: totalPuntosAGastar,
        p_puntos_a_ganar: 0,
      })
      if (rpcPuntosViejos) {
        console.error('[API Pedido] No se descontaron los puntos de la tienda:', rpcPuntosViejos.message)
      }
    }

    // ── Chefsitos: se acreditan por teléfono, con o sin cuenta ──────────────
    // Después del insert a propósito: si esto falla el pedido ya existe y el
    // cliente no ve un error de compra. El pedido guarda cuánto debía sumar,
    // así que queda rastro para revisarlo.
    if (puntosGanadosCalculados > 0) {
      const resultadoPuntos = await acreditarPuntosDePedido({
        telefono: telefono,
        nombre: body.cliente,
        pedidoId,
        total: totalCalculado,
      })
      if (!resultadoPuntos.ok) {
        console.error(`[API Pedido] Chefsitos no acreditados para ${pedidoId}:`, resultadoPuntos.error)
      }
    }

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
      puntosGanados: puntosGanadosCalculados,
    })
  } catch (err: any) {
    console.error('[API Pedido] Error inesperado:', err)
    return NextResponse.json({ error: 'Error interno del servidor al procesar el pedido.' }, { status: 500 })
  }
}
