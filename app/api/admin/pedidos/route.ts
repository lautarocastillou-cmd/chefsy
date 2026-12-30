import { invalidarCache } from '@/lib/cache-servidor'
import type { Pedido } from '@/tipos'
import { type ConCorreccion, aplicarCorreccion, relacionAgenda } from '@/lib/motor-clientes'
import { unirConsultas } from '@/lib/consumo'
// ─────────────────────────────────────────────────────
// app/api/admin/pedidos/route.ts
// Endpoint seguro para operaciones administrativas en pedidos.
// Valida sesión y ejecuta acciones usando service_role.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { notificarCambioPedido, type OpcionesAvisoPedido, type TipoCambioPedido } from '@/lib/pedidos-broadcast'
import { enviarNotificacionCadete } from '@/lib/webpush'
import { registrarVentaKardex, restituirVentaKardex } from '@/lib/stock-motor'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import { contarUnidadesPromoFlashEnItems } from '@/lib/promo-flash'
import { verificarYAutoDesactivarPromoFlashServidor } from '@/lib/promo-flash-servidor'
import { desglosarPagoPedido, resolverMontosPago, filtrarPorPagoPrevio } from '@/lib/pagos-desglose'
import { coincideIfNoneMatch, crearEtag } from '@/lib/http-etag'
import { marcarItemsSinChefsitos } from '@/lib/puntos-combos-servidor'
import { repeticionAdminEquivalente } from '@/lib/pedido-compra'

const TIPOS_ENTREGA_VALIDOS = ['delivery', 'retiro', 'mostrador', 'consumo_local']
const METODOS_PAGO_VALIDOS = ['efectivo', 'tarjeta', 'transferencia', 'mixto', 'sin_especificar', 'puntos']

// Columnas estables para comparar un reintento de alta con la fila ya guardada.
const COLUMNAS_COMPARACION_ADMIN =
  'id,total,costoEnvio,cliente,telefono,tipoEntrega,metodoPago,observaciones,productos,estado,puntos_gastados,direccion,coordenadas,montoEfectivo,montoTransferencia,montoTarjeta,es_prueba,turno_tipo'

function validarPedidoParaCrear(pedido: any): string | null {
  if (!pedido || typeof pedido !== 'object') return 'El pedido es requerido y debe ser un objeto.'
  if (!pedido.id || typeof pedido.id !== 'string' || !pedido.id.trim() || pedido.id.length > 64) {
    return 'ID de pedido inválido (máx 64 caracteres).'
  }
  if (!pedido.cliente || typeof pedido.cliente !== 'string' || !pedido.cliente.trim() || pedido.cliente.length > 200) {
    return 'Nombre del cliente requerido (máx 200 caracteres).'
  }
  if (pedido.telefono !== undefined && pedido.telefono !== null) {
    if (typeof pedido.telefono !== 'string' || pedido.telefono.length > 80) {
      return 'Teléfono inválido (máx 80 caracteres).'
    }
  }
  if (pedido.direccion !== undefined && pedido.direccion !== null) {
    if (typeof pedido.direccion !== 'string' || pedido.direccion.length > 1000) {
      return 'Dirección inválida (máx 1000 caracteres).'
    }
  }
  if (pedido.tipoEntrega && !TIPOS_ENTREGA_VALIDOS.includes(pedido.tipoEntrega)) {
    return `Tipo de entrega inválido. Permitidos: ${TIPOS_ENTREGA_VALIDOS.join(', ')}`
  }
  if (pedido.metodoPago !== undefined && !METODOS_PAGO_VALIDOS.includes(pedido.metodoPago)) {
    return `Método de pago inválido. Permitidos: ${METODOS_PAGO_VALIDOS.join(', ')}`
  }
  if (pedido.pago_confirmado !== undefined && typeof pedido.pago_confirmado !== 'boolean') return 'Confirmación de pago inválida.'
  const total = Number(pedido.total)
  if (isNaN(total) || !Number.isFinite(total) || total < 0 || total > 10000000) {
    return 'Total inválido (debe ser un número finito entre 0 y 10.000.000).'
  }
  if (pedido.costoEnvio !== undefined && pedido.costoEnvio !== null) {
    const envio = Number(pedido.costoEnvio)
    if (isNaN(envio) || !Number.isFinite(envio) || envio < 0 || envio > 500000) {
      return 'Costo de envío inválido (debe ser un número finito entre 0 y 500.000).'
    }
  }
  if (!Array.isArray(pedido.productos) || pedido.productos.length === 0) {
    return 'El pedido debe incluir al menos un producto.'
  }
  if (pedido.productos.length > 100) {
    return 'El pedido no puede exceder los 100 productos.'
  }
  for (let i = 0; i < pedido.productos.length; i++) {
    const p = pedido.productos[i]
    if (!p || typeof p !== 'object') return `Producto en posición ${i} inválido.`
    const cant = Number(p.cantidad)
    if (!Number.isInteger(cant) || cant < 1 || cant > 100) {
      return `Cantidad inválida para "${p.nombre || 'producto'}" (debe ser un entero entre 1 y 100).`
    }
    const precio = Number(p.precioUnitario ?? p.precio)
    if (isNaN(precio) || !Number.isFinite(precio) || precio < 0 || precio > 1000000) {
      return `Precio inválido para "${p.nombre || 'producto'}".`
    }
  }
  return null
}

function validarCoordenadas(coords: any): boolean {
  if (!coords || typeof coords !== 'object') return false
  const lat = Number(coords.latitud ?? coords.lat)
  const lng = Number(coords.longitud ?? coords.lng)
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
}

// Whitelist estricta contra Mass Assignment: solo columnas explícitas de la tabla pedidos
const CAMPOS_PERMITIDOS_PEDIDO = [
  'id',
  'cliente',
  'telefono',
  'tipoEntrega',
  'direccion',
  'coordenadas',
  'productos',
  'total',
  'costoEnvio',
  'distanciaKm',
  'estado',
  'metodoPago',
  'observaciones',
  'hora',
  'fecha',
  'created_at',
  'cocina_at',
  'listo_at',
  'en_camino_at',
  'entregado_at',
  'pago_confirmado',
  'cadete_id',
  'cadete_nombre',
  'cadete_coordenadas',
  'montoEfectivo',
  'montoTransferencia',
  'montoTarjeta',
  'notificacion_manual',
  'cliente_id',
  'puntos_ganados',
  'puntos_gastados',
  'orden_entrega',
  'es_prueba',
  'turno_tipo'
] as const

function filtrarCamposPermitidos(origen: Record<string, any>): Record<string, any> {
  const limpio: Record<string, any> = {}
  for (const campo of CAMPOS_PERMITIDOS_PEDIDO) {
    if (campo in origen && origen[campo] !== undefined) {
      limpio[campo] = origen[campo]
    }
  }
  return limpio
}

// Columnas de listado. Mismas que COLUMNAS_PEDIDO_LISTA en
// servicios/supabase/pedidos.ts, y por el mismo motivo: no bajar
// `ruta_historial` (puede tener cientos de puntos) ni `push_subscription`.
/**
 * ¿Es una fecha de calendario válida en formato YYYY-MM-DD?
 * Rechaza '2024-13-45' y '2023-02-29', que la forma sola dejaría pasar.
 */
function esFechaValida(valor: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor)
  if (!m) return false
  const [, anio, mes, dia] = m
  const d = new Date(Number(anio), Number(mes) - 1, Number(dia))
  // El constructor de Date desborda (2024-02-31 -> marzo 2), así que se
  // comparan las partes de vuelta.
  return (
    d.getFullYear() === Number(anio) &&
    d.getMonth() === Number(mes) - 1 &&
    d.getDate() === Number(dia)
  )
}

const COLUMNAS_LISTA =
  'id, cliente, telefono, tipoEntrega, direccion, coordenadas, productos, total, costoEnvio, distanciaKm, estado, metodoPago, observaciones, hora, fecha, created_at, cocina_at, listo_at, entregado_at, ubicacion_cadete, cadete_coordenadas, pago_confirmado, archivado, cadete_id, cadete_nombre, reparto_at, montoEfectivo, montoTransferencia, montoTarjeta, notificacion_manual, cliente_id, puntos_ganados, puntos_gastados, en_camino_at, orden_entrega, es_prueba, turno_tipo'

/**
 * GET — Lecturas de `pedidos` desde el servidor.
 *
 * Existe porque `pedidos` se cierra a `anon` por RLS: contiene nombre,
 * teléfono, dirección y detalle de compra de cada cliente. Antes de esta
 * migración el navegador la leía directo con la anon key y cualquiera con
 * `curl` se bajaba las 2.072 filas.
 *
 * Este handler corre con service_role (que saltea RLS) y solo responde a
 * usuarios autenticados. Por eso devuelve los datos crudos del pedido sin
 * enmascarar: quien llega acá ya pasó el control de sesión.
 *
 * Parámetros:
 *   ?activos=1&limite=100   → pedidos no archivados, para el kanban en vivo
 *   ?fecha=YYYY-MM-DD      → pedidos de una fecha, para el histórico
 *   (sin params)            → histórico completo, para la agenda de clientes
 */
const consultasLista=unirConsultas<{pedidos:unknown[];etag:string}>()

export async function GET(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion) {
      return NextResponse.json({ error: 'Acceso denegado. No autenticado.' }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const soloActivos = searchParams.get('activos') === '1'
    const fecha = searchParams.get('fecha')
    const agenda = searchParams.get('agenda') === '1' && ['admin','cajero'].includes(sesion.rol)
    const limiteParam = parseInt(searchParams.get('limite') || '', 10)

    // Valida que sea una fecha real, no solo que tenga 4-2-2 dígitos:
    // con una regex sola, '2024-13-45' pasaba y devolvía un listado vacío
    // en vez de un error, que es más difícil de debuggear que un 400.
    if (fecha !== null && !esFechaValida(fecha)) {
      return NextResponse.json(
        { error: 'Parámetro fecha inválido. Se espera YYYY-MM-DD.' },
        { status: 400 }
      )
    }

    // Tope duro: sin esto, ?limite=999999 dripa la tabla entera.
    const limite = soloActivos
      ? Math.min(Number.isFinite(limiteParam) && limiteParam > 0 ? limiteParam : 100, 200)
      : 2000

    const propio=sesion.rol==='cadete'?sesion.usuario.trim().toLowerCase():null
    const clave=JSON.stringify([soloActivos,fecha,limite,propio,agenda])
    const {pedidos,etag}=await consultasLista(clave,async()=>{
      const supabase = obtenerSupabaseAdmin()

      function consultar(conCorrecciones: boolean) {
        let query = supabase
          .from('pedidos')
          .select(COLUMNAS_LISTA + (conCorrecciones ? relacionAgenda : ''))
          .not('es_prueba', 'is', true)
          .or('turno_tipo.is.null,turno_tipo.neq.prueba')

        if(propio!==null)query=query.ilike('cadete_id',propio.replace(/[\\%_]/g,'\\$&')).eq('tipoEntrega','delivery').eq('archivado',false)
        if (soloActivos) {
          query = query.eq('archivado', false)
        }
        if (fecha) {
          query = query.eq('fecha', fecha)
        }

        return query
          .order('created_at', { ascending: false })
          .limit(limite)
          .overrideTypes<ConCorreccion<Pedido>[], {merge:false}>()
      }
      let resultado = await consultar(agenda)
      if (agenda && resultado.error?.code === "PGRST200") resultado = await consultar(false)
      const { data, error } = resultado

      if (error) throw error

      const pedidos = agenda ? (data || []).map(aplicarCorreccion) : data || []
      const etag = crearEtag(pedidos)
      return {pedidos,etag}
    })
    const headersEtag = {
      ETag: etag,
      'Cache-Control': 'private, no-cache, max-age=0',
      'Vary': 'Cookie',
    }
    if (coincideIfNoneMatch(request, etag)) {
      return new NextResponse(null, { status: 304, headers: headersEtag })
    }
    return NextResponse.json(
      { pedidos },
      {
        headers: {
          ...headersEtag,
          'Pragma': 'no-cache',
          'Expires': '0',
        },
      }
    )
  } catch (error) {
    console.error('[API Pedidos GET] Error:', error)
    // No se filtra error.message al cliente: puede traer nombres de tabla,
    // columnas o fragmentos de consulta.
    return NextResponse.json({ error: 'Error interno al obtener los pedidos.' }, { status: 500 })
  }
}

/**
 * Envuelve al manejador real para emitir la señal de "cambio en pedidos".
 *
 * Se hace acá y no dentro de cada `case` del switch a propósito: hay más de
 * diez acciones que escriben en la tabla (crear, editar, cambiar_estado,
 * confirmar_pago, archivar, archivar_lote, asignar_cadete, cobrar, ...), y
 * emitir en cada return es un lugar fácil de olvidar. Acá hay un solo punto
 * de salida y es imposible saltearlo.
 *
 * El payload va mínimo a propósito: ver lib/pedidos-broadcast.ts.
 */
export async function POST(request: Request) {
  // Se clona porque el manejador interno consume el body con request.json().
  let idPedido: string | null = null
  let tipo: TipoCambioPedido = 'update'
  try {
    const previo: any = await request.clone().json()
    idPedido = typeof previo?.pedido?.id === 'string' ? previo.pedido.id
      : typeof previo?.id === 'string' ? previo.id
      : null
    if (previo?.accion === 'crear') tipo = 'insert'
    if (previo?.accion === 'archivar' || previo?.accion === 'archivar_lote') tipo = 'archive'
  } catch {
    // Body ilegible: lo va a rechazar el manejador interno con un 400 claro.
  }

  // Metadatos privados de esta solicitud. Sin evidencia se invalida toda la flota.
  const opcionesGps: OpcionesAvisoPedido = {}
  const respuesta = await procesarPOST(request, opcionesGps)

  // Solo se avisa si la operación salió bien. Un 4xx/5xx no cambió nada
  // y avisar haría refetchear al panel para nada.
  if (respuesta.ok && idPedido) {
    if (tipo === 'insert' && (await respuesta.clone().json()).idempotente === true) return respuesta
    try { await notificarCambioPedido(idPedido, tipo, opcionesGps) }
    catch { console.warn('[Pedidos] Cambio guardado, aviso no disponible.') }
  }

  return respuesta
}

async function procesarPOST(request: Request, opcionesGps: OpcionesAvisoPedido) {
  // 1. Validar sesión en el servidor
  const sesion = await obtenerSesion()
  if (!sesion) {
    return NextResponse.json(
      { error: 'Acceso denegado. No autenticado.' },
      { status: 401 }
    )
  }

  const { rol } = sesion

  let body: any = null
  try {
    body = await request.json()
    const { accion } = body

    if (!accion) {
      return NextResponse.json(
        { error: 'Acción no especificada.' },
        { status: 400 }
      )
    }

    // 2. Obtener el cliente de Supabase administrativo (singleton — se reutiliza entre requests)
    const supabaseAdmin = obtenerSupabaseAdmin()

    // 3. Procesar acciones con validación de roles
    switch (accion) {
      case 'crear': {
        if (rol !== 'admin' && rol !== 'cajero') {
          return NextResponse.json({ error: 'Operación reservada para personal autorizado.' }, { status: 403 })
        }

        const { pedido } = body
        const errorVal = validarPedidoParaCrear(pedido)
        if (errorVal) {
          console.warn('[API Pedidos] Validación rechazada al crear pedido:', {
            error: errorVal,
            id: pedido?.id,
            clienteLen: typeof pedido?.cliente === 'string' ? pedido.cliente.length : null,
            telefonoLen: typeof pedido?.telefono === 'string' ? pedido.telefono.length : null,
            direccionLen: typeof pedido?.direccion === 'string' ? pedido.direccion.length : null,
            productosCount: Array.isArray(pedido?.productos) ? pedido.productos.length : null,
          })
          return NextResponse.json({ error: errorVal }, { status: 400 })
        }

        // «puntos» es exclusivo del canje de Chefsitos, que crea su pedido
        // con el débito ya hecho. Un pedido manual con ese método sería un
        // premio gratis y rompería la devolución al cancelar.
        if (pedido?.metodoPago === 'puntos') {
          return NextResponse.json(
            { error: 'El método «puntos» solo lo usa un canje de Chefsitos desde la carta.' },
            { status: 400 }
          )
        }

        // Sanitización estricta por whitelist contra Mass Assignment
        const payload: any = {
          ...filtrarCamposPermitidos(pedido),
          archivado: false,
          es_prueba: Boolean(pedido.es_prueba),
          turno_tipo: pedido.turno_tipo || 'noche',
        }

        // Un mixto debe sumar el total; un método único no guarda montos.
        const montosCrear = resolverMontosPago(payload.metodoPago ?? 'sin_especificar', payload.total, {
          montoEfectivo: payload.montoEfectivo,
          montoTransferencia: payload.montoTransferencia,
          montoTarjeta: payload.montoTarjeta,
        })
        if (!montosCrear.ok) {
          return NextResponse.json({ error: montosCrear.error }, { status: 400 })
        }
        payload.montoEfectivo = montosCrear.montos.montoEfectivo
        payload.montoTransferencia = montosCrear.montos.montoTransferencia
        payload.montoTarjeta = montosCrear.montos.montoTarjeta

        // Idempotencia previa: si el cliente reintentó tras un corte de red cuando el
        // insert anterior ya había impactado, devolvemos ok sin duplicar puntos ni fallar.
        const { data: pedidoExistente, error: errorLecturaPrevia } = await supabaseAdmin
          .from('pedidos')
          .select(COLUMNAS_COMPARACION_ADMIN)
          .eq('id', payload.id)
          .maybeSingle()

        if (errorLecturaPrevia) {
          console.error('[API Pedidos] Error al verificar pedido existente:', errorLecturaPrevia.message)
          return NextResponse.json(
            { error: 'No pudimos verificar si el pedido ya fue registrado. Reintentá sin cambiar el pedido.' },
            { status: 503 }
          )
        }

        if (pedidoExistente) {
          if (!repeticionAdminEquivalente(pedidoExistente, payload)) {
            return NextResponse.json(
              {
                error: 'Ya existe un pedido con ese ID y datos diferentes. Revisá el pedido antes de continuar.',
                motivo: 'conflicto_pedido',
              },
              { status: 409 }
            )
          }
          console.info(`[API Pedidos] Creación idempotente: el pedido ${payload.id} ya existía en BD.`)
          return NextResponse.json({ ok: true, idempotente: true })
        }

        // Persistir las marcas de tiempo del ciclo de vida desde el momento
        // de creación. Antes se descartaban y, al recargar, los timers de la
        // tarjeta arrancaban desde cero. Si el cliente ya las envía (por
        // ejemplo, un pedido creado offline), se respetan.
        const ahora = new Date().toISOString()
        if (!payload.created_at) payload.created_at = ahora

        if (payload.estado === 'en_cocina' && !payload.cocina_at) {
          payload.cocina_at = ahora
        } else if (payload.estado === 'listo' || payload.estado === 'en_camino' || payload.estado === 'entregado') {
          if (!payload.cocina_at) payload.cocina_at = ahora
          if (!payload.listo_at) payload.listo_at = ahora
          if (payload.estado === 'en_camino' && !payload.en_camino_at) payload.en_camino_at = ahora
          if (payload.estado === 'entregado') {
            if (payload.tipoEntrega === 'delivery' && !payload.en_camino_at) payload.en_camino_at = ahora
            if (!payload.entregado_at) payload.entregado_at = ahora
          }
        }

        const esPedidoPrueba = Boolean(payload.es_prueba) || payload.turno_tipo === 'prueba'
        // La base acredita al entregar, también si entrega un cadete.
        payload.es_prueba = esPedidoPrueba
        payload.puntos_ganados = 0
        // Los combos/promos se cobran, pero no generan Chefsitos (migración 035).
        if (Array.isArray(payload.productos)) {
          payload.productos = await marcarItemsSinChefsitos(payload.productos)
        }

        const { error } = await supabaseAdmin
          .from('pedidos')
          .insert(payload)

        if (error) {
          // Carrera de doble envío: otra solicitud pudo registrar el mismo
          // ID primero. Sólo es idempotente si la fila ganadora coincide en
          // los datos estables; un 23505 de otra restricción no es éxito.
          if ((error as any)?.code === '23505') {
            const { data: ganador, error: errorLectura } = await supabaseAdmin
              .from('pedidos')
              .select(COLUMNAS_COMPARACION_ADMIN)
              .eq('id', payload.id)
              .maybeSingle()
            if (errorLectura) {
              console.error('[API Pedidos] Error al releer tras conflicto 23505:', errorLectura.message)
              return NextResponse.json(
                { error: 'No pudimos verificar si el pedido ya fue registrado. Reintentá sin cambiar el pedido.' },
                { status: 503 }
              )
            }
            if (ganador && repeticionAdminEquivalente(ganador, payload)) {
              console.info(`[API Pedidos] Creación idempotente tras conflicto 23505 para pedido ${payload.id}.`)
              return NextResponse.json({ ok: true, idempotente: true })
            }
            if (ganador) {
              return NextResponse.json(
                {
                  error: 'Ya existe un pedido con ese ID y datos diferentes. Revisá el pedido antes de continuar.',
                  motivo: 'conflicto_pedido',
                },
                { status: 409 }
              )
            }
            return NextResponse.json(
              { error: 'No se pudo registrar el pedido por un conflicto de datos. Revisá el pedido e intentá de nuevo.' },
              { status: 500 }
            )
          }
          console.error('[API Pedidos] Error al insertar pedido:', error)
          throw error
        }

        // Si el pedido POS incluyó unidades de la Promo Flash y no es de prueba,
        // verificamos si alcanzó el límite para auto-desactivarla en la tienda.
        if (!esPedidoPrueba && contarUnidadesPromoFlashEnItems(payload.productos || []) > 0) {
          verificarYAutoDesactivarPromoFlashServidor().catch((e) =>
            console.warn('[API Pedidos] Error verificando auto-límite de Promo Flash:', e)
          )
        }

        if (payload.estado === 'en_camino') opcionesGps.cadetesGps = [payload.cadete_id]
        else opcionesGps.gpsIrrelevante = true
        return NextResponse.json({ ok: true })
      }

      case 'editar': {
        if (rol !== 'admin' && rol !== 'cajero') {
          return NextResponse.json({ error: 'Operación reservada para personal autorizado.' }, { status: 403 })
        }

        const { id, pedido } = body
        if (!id || typeof id !== 'string' || !id.trim() || id.length > 64 || !pedido || typeof pedido !== 'object') {
          return NextResponse.json({ error: 'Datos incompletos para editar.' }, { status: 400 })
        }

        // Un canje de Chefsitos no se edita: sus productos, su total y su
        // método de pago están atados al débito de puntos y al stock del
        // premio. Si hay un error, se cancela y el cliente hace otro canje.
        const { data: pedidoEditar, error: errorLecturaPago } = await supabaseAdmin
          .from('pedidos')
          .select('estado,archivado,cadete_id,metodoPago,total,pago_confirmado,montoEfectivo,montoTransferencia,montoTarjeta')
          .eq('id', id)
          .maybeSingle()
        if (errorLecturaPago) return NextResponse.json({ error: 'No se pudo verificar el pago.' }, { status: 503 })
        if (pedidoEditar?.archivado || pedidoEditar?.estado === 'cancelado') {
          return NextResponse.json({ error: 'El pedido está cancelado o archivado.' }, { status: 409 })
        }
        if (!pedidoEditar) {
          return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 })
        }
        if (pedidoEditar?.metodoPago === 'puntos') {
          return NextResponse.json(
            { error: 'Los pedidos de canje de Chefsitos no se editan. Si hace falta, cancelalo y hacé un canje nuevo.' },
            { status: 409 }
          )
        }

        if (pedido.total !== undefined) {
          const t = Number(pedido.total)
          if (isNaN(t) || !Number.isFinite(t) || t < 0 || t > 10000000) {
            return NextResponse.json({ error: 'Total inválido.' }, { status: 400 })
          }
        }
        if (pedido.costoEnvio !== undefined && pedido.costoEnvio !== null) {
          const e = Number(pedido.costoEnvio)
          if (isNaN(e) || !Number.isFinite(e) || e < 0 || e > 500000) {
            return NextResponse.json({ error: 'Costo de envío inválido.' }, { status: 400 })
          }
        }
        if (pedido.tipoEntrega && !TIPOS_ENTREGA_VALIDOS.includes(pedido.tipoEntrega)) {
          return NextResponse.json({ error: 'Tipo de entrega inválido.' }, { status: 400 })
        }
        if (pedido.metodoPago !== undefined && !METODOS_PAGO_VALIDOS.includes(pedido.metodoPago)) {
          return NextResponse.json({ error: 'Método de pago inválido.' }, { status: 400 })
        }
        if (pedido.metodoPago === 'puntos') {
          return NextResponse.json(
            { error: 'El método «puntos» solo lo asigna un canje de Chefsitos.' },
            { status: 400 }
          )
        }

        // Sanitización estricta por whitelist contra Mass Assignment
        const payload = filtrarCamposPermitidos(pedido)
        delete payload.id
        // El ciclo de vida y el archivado tienen acciones específicas.
        delete payload.estado
        delete payload.archivado
        delete payload.pago_confirmado
        if (Object.keys(payload).length === 0) {
          return NextResponse.json({ error: 'No se enviaron campos válidos para actualizar.' }, { status: 400 })
        }

        // La edición no puede descuadrar un mixto (totales efectivos) ni
        // dejar montos viejos al pasar a un único medio.
        const tocaPago = ['total', 'metodoPago', 'montoEfectivo', 'montoTransferencia', 'montoTarjeta']
          .some(campo => campo in payload)
        if (tocaPago) {
          const metodoFinalEditar = (payload.metodoPago ?? pedidoEditar.metodoPago) as string
          const totalFinalEditar = payload.total === undefined ? pedidoEditar.total : payload.total
          const montosEditar = resolverMontosPago(metodoFinalEditar, totalFinalEditar, {
            montoEfectivo: payload.montoEfectivo === undefined ? pedidoEditar.montoEfectivo : payload.montoEfectivo,
            montoTransferencia: payload.montoTransferencia === undefined ? pedidoEditar.montoTransferencia : payload.montoTransferencia,
            montoTarjeta: payload.montoTarjeta === undefined ? pedidoEditar.montoTarjeta : payload.montoTarjeta,
          })
          if (!montosEditar.ok) {
            return NextResponse.json({ error: montosEditar.error }, { status: 400 })
          }
          payload.montoEfectivo = montosEditar.montos.montoEfectivo
          payload.montoTransferencia = montosEditar.montos.montoTransferencia
          payload.montoTarjeta = montosEditar.montos.montoTarjeta
        }

        // Si la edición cambia los productos, se vuelven a marcar los combos.
        if (Array.isArray(payload.productos)) {
          payload.productos = await marcarItemsSinChefsitos(payload.productos)
        }

        const tocaViaje = ['cadete_id', 'coordenadas', 'tipoEntrega'].some(campo => campo in payload)
        let edicion = supabaseAdmin.from('pedidos').update(payload).eq('id', id)
        if (tocaViaje) {
          edicion = pedidoEditar.cadete_id == null
            ? edicion.is('cadete_id', null)
            : edicion.eq('cadete_id', pedidoEditar.cadete_id)
        }
        const { data: filasEditadas, error } = await filtrarPorPagoPrevio(edicion, pedidoEditar).select('id')

        if (error) throw error
        if (!filasEditadas?.length) {
          return NextResponse.json({ error: 'El pedido cambió en otra pantalla. Revisá los importes y la asignación.' }, { status: 409 })
        }
        if (tocaViaje) {
          opcionesGps.cadetesGps = [pedidoEditar.cadete_id]
          if ('cadete_id' in payload) opcionesGps.cadetesGps.push(payload.cadete_id)
        } else opcionesGps.gpsIrrelevante = true
        return NextResponse.json({ ok: true })
      }

      case 'actualizar_estado': {
        const { id, estado, cocina_at, listo_at, entregado_at, en_camino_at } = body
        if (!id || !estado) {
          return NextResponse.json({ error: 'Datos incompletos para actualizar_estado.' }, { status: 400 })
        }

        const ESTADOS_VALIDOS = ['nuevo', 'en_cocina', 'listo', 'en_camino', 'entregado', 'cancelado']
        if (!ESTADOS_VALIDOS.includes(estado)) {
          return NextResponse.json({ error: 'Estado inválido.' }, { status: 400 })
        }

        // Un cadete puede cambiar a "listo", "en_camino" o "entregado"
        if (rol === 'cadete' && !['listo', 'en_camino', 'entregado'].includes(estado)) {
          return NextResponse.json({ error: 'Operación no permitida para el rol de cadete.' }, { status: 403 })
        }

        const updatePayload: any = { estado }
        if (cocina_at !== undefined) updatePayload.cocina_at = cocina_at
        if (listo_at !== undefined) updatePayload.listo_at = listo_at
        if (entregado_at !== undefined) updatePayload.entregado_at = entregado_at
        if (en_camino_at !== undefined) updatePayload.en_camino_at = en_camino_at
        if (estado === 'en_camino' && en_camino_at === undefined) updatePayload.en_camino_at = new Date().toISOString()

        // Limpiar coordenadas del cadete automáticamente al finalizar la entrega
        if (estado === 'entregado') {
          updatePayload.cadete_coordenadas = null
        }

        // Obtener estado anterior para evitar doble descuento y obtener cadete_id
        const { data: pedidoPrevio } = await supabaseAdmin
          .from('pedidos')
          .select('estado, cadete_id, created_at, cocina_at, listo_at, en_camino_at, entregado_at, telefono, total, metodoPago, es_prueba')
          .eq('id', id)
          .single()

        if(!pedidoPrevio)return NextResponse.json({error:'Pedido no disponible.'},{status:404})
        if(rol==='cadete' && pedidoPrevio.cadete_id?.toLowerCase()!==sesion.usuario.toLowerCase())
          return NextResponse.json({error:'Pedido no asignado.'},{status:403})
        if(pedidoPrevio.estado===estado)return NextResponse.json({ok:true})
        if((body.previo && body.previo!==pedidoPrevio.estado) ||
          ('asignado' in body && body.asignado!==pedidoPrevio.cadete_id))
          return NextResponse.json({error:'Cambió el pedido. Revisá su estado actual.'},{status:409})

        // Un canje pagado con Chefsitos no se puede reactivar: al cancelarlo
        // se devuelven los puntos y el stock del premio, así que volver atrás
        // sería regalar el premio. Si se canceló por error, se hace un canje
        // nuevo desde la carta.
        if (
          pedidoPrevio?.metodoPago === 'puntos' &&
          pedidoPrevio?.estado === 'cancelado' &&
          estado !== 'cancelado'
        ) {
          return NextResponse.json(
            { error: 'Un canje cancelado no se puede reactivar. El cliente ya recuperó sus Chefsitos; hacé un canje nuevo.' },
            { status: 409 }
          )
        }

        // Si el cliente no envía las marcas de tiempo (o la app reintenta el
        // mismo estado), preservarlas/completarlas en vez de reiniciar los
        // cronómetros de la tarjeta a 00:00.
        if (estado === 'en_camino') {
          if (
            en_camino_at === undefined &&
            pedidoPrevio?.estado === 'en_camino' &&
            pedidoPrevio.en_camino_at
          ) {
            updatePayload.en_camino_at = pedidoPrevio.en_camino_at
          }
          if (updatePayload.cocina_at == null && !pedidoPrevio?.cocina_at) {
            updatePayload.cocina_at = pedidoPrevio?.created_at || new Date().toISOString()
          }
          if (updatePayload.listo_at == null && !pedidoPrevio?.listo_at) {
            updatePayload.listo_at = new Date().toISOString()
          }
        }

        if (estado === 'en_camino' && pedidoPrevio?.cadete_id) {
          const { data: cadeteInfo } = await supabaseAdmin
            .from('cadetes')
            .select('lat, lng')
            .ilike('id', pedidoPrevio.cadete_id)
            .maybeSingle()

          if (cadeteInfo && cadeteInfo.lat != null && cadeteInfo.lng != null) {
            updatePayload.cadete_coordenadas = { latitud: cadeteInfo.lat, longitud: cadeteInfo.lng }
          }
        }

        // C4: Una sola query — update + select en la misma operación
        let cambio=supabaseAdmin.from('pedidos').update(updatePayload).eq('id',id).eq('estado',pedidoPrevio.estado)
        cambio=pedidoPrevio.cadete_id==null?cambio.is('cadete_id',null):cambio.eq('cadete_id',pedidoPrevio.cadete_id)
        const {data:updateData,error}=await cambio.select('id, cadete_id, tipoEntrega, cliente, productos')
        if(!error&&!updateData?.length)return NextResponse.json({error:'El pedido cambió en otra pantalla.'},{status:409})

        if (error) throw error
        
        const pedidoAct = updateData && updateData.length > 0 ? updateData[0] : null
        
        if (!pedidoAct) {
          console.warn(`[API Pedidos] El update no devolvió filas para el pedido ${id}. Fila inexistente.`)
          return NextResponse.json(
            { error: 'El pedido no existe en la base de datos (quizás fue eliminado o nunca se sincronizó).' },
            { status: 404 }
          )
        }

        // Chefsitos: cancelar un canje devuelve los puntos y el stock del
        // premio. La función es idempotente: cancelar dos veces no duplica
        // la devolución.
        if (
          pedidoPrevio?.metodoPago === 'puntos' &&
          estado === 'cancelado' &&
          pedidoPrevio?.estado !== 'cancelado'
        ) {
          const { error: errorPuntos } = await supabaseAdmin.rpc('revertir_canje_fallido', {
            p_telefono: pedidoPrevio.telefono ?? '',
            p_pedido_id: id,
          })
          if (errorPuntos) {
            // Sin devolución el pedido no puede quedar cancelado: el cliente
            // perdería los Chefsitos. Se restaura el estado anterior.
            console.error(`[API Pedidos] No se pudieron devolver los Chefsitos del canje ${id}:`, errorPuntos.message)
            await supabaseAdmin.from('pedidos').update({ estado: pedidoPrevio.estado }).eq('id', id)
            return NextResponse.json(
              { error: 'No se pudieron devolver los Chefsitos del canje. El pedido sigue activo.' },
              { status: 500 }
            )
          }
        }

        // Descontar stock y asentar en Kardex cuando pasa a "entregado" (y antes no lo era)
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

        // Restituir stock y asentar en Kardex cuando deja de ser "entregado" (ej. pasa a cancelado o nuevo)
        if (pedidoPrevio?.estado === 'entregado' && estado !== 'entregado' && pedidoAct?.productos) {
          const productosDevueltos = pedidoAct.productos.map((p: any) => ({
            idCatalogo: p.idCatalogo,
            id: p.id,
            cantidad: p.cantidad,
            nombre: p.nombre
          })).filter((p: any) => p.idCatalogo || p.id)

          if (productosDevueltos.length > 0) {
            await restituirVentaKardex(productosDevueltos, id, pedidoAct.cliente)
          }
        }

        // Notificar al cadete si el pedido es delivery y está listo
        // Usamos pedidoAct directamente — sin segunda query a la base de datos
        if (estado === 'listo' && pedidoAct?.cadete_id && pedidoAct?.tipoEntrega === 'delivery') {
          await enviarNotificacionCadete(
            pedidoAct.cadete_id,
            '¡Pedido Listo para Retirar!',
            `Tu pedido #${(pedidoAct?.id || id || '').slice(-4).toUpperCase()} ya está listo en el local para que pases a buscarlo. ¡Te esperamos!`
          )
        }

        opcionesGps.cadetesGps = [pedidoPrevio.cadete_id]
        return NextResponse.json({ ok: true })
      }

      case 'confirmar_pago': {
        if (rol !== 'admin' && rol !== 'cajero') {
          return NextResponse.json({ error: 'Operación reservada para personal autorizado.' }, { status: 403 })
        }

        const { id, pago_confirmado } = body
        if (!id || typeof id !== 'string' || !id.trim() || id.length > 64 || typeof pago_confirmado !== 'boolean') {
          return NextResponse.json({ error: 'Datos incompletos para confirmar_pago.' }, { status: 400 })
        }

        const { data: filasPago, error } = await supabaseAdmin
          .from('pedidos')
          .update({ pago_confirmado })
          .eq('id', id).eq('archivado', false).neq('estado', 'cancelado')
          .select('id')

        if (error) throw error
        if (!filasPago?.length) {
          return NextResponse.json({ error: 'Pedido no encontrado, cancelado o archivado.' }, { status: 404 })
        }
        opcionesGps.gpsIrrelevante = true
        return NextResponse.json({ ok: true })
      }

      case 'eliminar': {
        if (rol !== 'admin') {
          return NextResponse.json({ error: 'Operación reservada para administradores.' }, { status: 403 })
        }

        const { id } = body
        if (!id) {
          return NextResponse.json({ error: 'ID de pedido no provisto.' }, { status: 400 })
        }

        console.warn(`[API Pedidos] Eliminación definitiva ejecutada por usuario=${sesion.usuario} (${rol}) sobre pedido=${id}`)

        // Obtener pedido antes de eliminar para restituir stock si aplica
        const { data: pedidoEliminar } = await supabaseAdmin
          .from('pedidos')
          .select('estado, productos, metodoPago, telefono')
          .eq('id', id)
          .single()

        // Borrar un canje sin devolver los Chefsitos sería cobrarle al
        // cliente un premio que desaparece. Se devuelven antes de borrar;
        // si la devolución falla, no se borra nada.
        if (pedidoEliminar?.metodoPago === 'puntos' && pedidoEliminar.estado !== 'cancelado') {
          const { error: errorPuntos } = await supabaseAdmin.rpc('revertir_canje_fallido', {
            p_telefono: pedidoEliminar.telefono ?? '',
            p_pedido_id: id,
          })
          if (errorPuntos) {
            console.error(`[API Pedidos] No se pudieron devolver los Chefsitos del canje ${id}:`, errorPuntos.message)
            return NextResponse.json(
              { error: 'No se pudieron devolver los Chefsitos del canje. El pedido no se eliminó.' },
              { status: 500 }
            )
          }
        }

        const { error } = await supabaseAdmin
          .from('pedidos')
          .delete()
          .eq('id', id)

        if (error) throw error

        // Restituir stock si el pedido eliminado estaba en estado "entregado"
        if (pedidoEliminar?.estado === 'entregado' && pedidoEliminar?.productos) {
          const productosDevueltos = pedidoEliminar.productos.map((p: any) => ({
            idCatalogo: p.idCatalogo,
            id: p.id,
            cantidad: p.cantidad,
            nombre: p.nombre
          })).filter((p: any) => p.idCatalogo || p.id)

          if (productosDevueltos.length > 0) {
            await restituirVentaKardex(productosDevueltos, id)
          }
        }

        return NextResponse.json({ ok: true })
      }

      case 'finalizar_turno': {
        if (rol !== 'admin') {
          return NextResponse.json({ error: 'Operación reservada para administradores.' }, { status: 403 })
        }

        const { ids, snapshot } = body
        if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !id.trim()) || !snapshot?.fecha) {
          return NextResponse.json({ error: 'Faltan los datos del cierre.' }, { status: 400 })
        }
        const conflicto = () => NextResponse.json({
          error: 'El turno o los pedidos cambiaron. Actualizá el panel y revisá el cierre.',
        }, { status: 409 })
        try {
          // Verificar ANTES del resumen. Un cierre viejo tampoco puede sobrescribir caja.
          const { data: turno, error: errorLecturaTurno } = await supabaseAdmin.from('turnos')
            .select('activo,fecha_inicio,tipo_turno,caja_inicial').eq('id', 1).maybeSingle()
          if (errorLecturaTurno) throw errorLecturaTurno
          const turnoTipo = turno?.tipo_turno ?? 'noche'
          if (!turno?.activo || turnoTipo !== snapshot.turno_tipo ||
              (turno.fecha_inicio ? Date.parse(turno.fecha_inicio) !== Date.parse(snapshot.inicioTurno)
                : !!snapshot.inicioTurno)) return conflicto()
          const fechaStr = turno.fecha_inicio ? obtenerFechaNegocio(new Date(turno.fecha_inicio)) : obtenerFechaNegocio()
          if (snapshot.fecha !== fechaStr) return conflicto()
          const caja_inicial = Number(turno.caja_inicial ?? 0)
          if (!Number.isSafeInteger(caja_inicial) || caja_inicial < 0 || caja_inicial > 10000000) {
            return NextResponse.json({ error: 'Revisá la caja inicial del turno.' }, { status: 409 })
          }
          const prueba = turnoTipo === 'prueba'
          const completarCierre = async (aArchivar: string[]) => {
            if (aArchivar.length) {
              let archivo = supabaseAdmin.from('pedidos')
                .update({ archivado: true }).in('id', aArchivar).eq('fecha', fechaStr)
              archivo = prueba ? archivo.eq('es_prueba', true)
                : archivo.not('es_prueba', 'is', true).or('turno_tipo.is.null,turno_tipo.neq.prueba')
              const { data: archivados, error } = await archivo.select('id')
              // El cierre masivo no pasa por el aviso individual y puede quedar parcial.
              invalidarCache('gps:viajes:')
              if (error || archivados?.length !== aArchivar.length) throw error || new Error('Archivo incompleto')
            }
            // Detectar ventas posteriores a la lectura inicial sin volver a descargar la jornada.
            // Sigue existiendo una ventana hasta el UPDATE, sin transacción SQL.
            let pendientes = supabaseAdmin.from('pedidos').select('id').eq('fecha', fechaStr).eq('archivado', false)
            pendientes = prueba ? pendientes.eq('es_prueba', true)
              : pendientes.not('es_prueba', 'is', true).or('turno_tipo.is.null,turno_tipo.neq.prueba')
            const { data: restantes, error: errorPendientes } = await pendientes.limit(1)
            if (errorPendientes) throw errorPendientes
            if (restantes?.length) return conflicto()
            let cierre = supabaseAdmin.from('turnos')
              .update({ activo: false, tipo_turno: 'noche', caja_inicial: 0, fecha_inicio: null })
              .eq('id', 1).eq('activo', true)
            cierre = turno.fecha_inicio ? cierre.eq('fecha_inicio', turno.fecha_inicio) : cierre.is('fecha_inicio', null)
            const { data: turnos, error: errorTurno } = await cierre.select('id')
            if (errorTurno) throw errorTurno
            if (!turnos?.length) return conflicto()
            invalidarCache('turno')
            invalidarCache('cache_turno_y_config_cadetes')
            return NextResponse.json({ ok: true, es_prueba: prueba })
          }
          if (prueba) {
            // El panel de ventas reales no lista los pedidos de prueba.
            const { data, error } = await supabaseAdmin.from('pedidos').select('id')
              .eq('fecha', fechaStr).eq('es_prueba', true).eq('archivado', false)
            if (error) throw error
            const pruebas = (data ?? []).map(p => p.id)
            if (ids.some(id => !pruebas.includes(id))) return conflicto()
            return await completarCierre(pruebas)
          }
          const { data: pedidosDelDia, error: errorPedidos, count } = await supabaseAdmin
            .from('pedidos')
            .select('id, archivado, estado, total, costoEnvio, metodoPago, montoEfectivo, montoTransferencia, montoTarjeta, tipoEntrega, es_prueba, turno_tipo', { count: 'exact' })
            .eq('fecha', fechaStr)
            .not('es_prueba', 'is', true)
            .or('turno_tipo.is.null,turno_tipo.neq.prueba')
            .order('created_at', { ascending: false })

          if (errorPedidos) throw errorPedidos
          if (!pedidosDelDia || (count != null && count !== pedidosDelDia.length)) return conflicto()
          const disponibles = new Set(pedidosDelDia.map(p => p.id))
          const recibidos = new Set(ids)
          const activos = pedidosDelDia.filter(p => !p.archivado)
          // El panel sólo trae los 100 más recientes. Únicamente se admiten
          // omisiones anteriores a esa ventana si ya son ventas terminales.
          if (ids.some(id => !disponibles.has(id)) || activos.some((p,i) =>
            !recibidos.has(p.id) && (i < 100 || !['entregado','cancelado'].includes(p.estado)))) return conflicto()
          if (pedidosDelDia.length && !ids.length && !activos.length) return await completarCierre([])
          {
            // En servicio exclusivamente nocturno, todos los pedidos de la fecha corresponden a este turno
            const pedidosDelTurno = pedidosDelDia

            const validos = pedidosDelTurno.filter((p: any) => p.estado !== 'cancelado')
            let facturacion_neta = validos.reduce((acc: number, p: any) => acc + (p.total - (p.costoEnvio || 0)), 0)
            let efectivo_ventas = validos.reduce((acc: number, p: any) => acc + desglosarPagoPedido(p).efectivo, 0)
            const tarjeta_total = validos.reduce((acc: number, p: any) => acc + desglosarPagoPedido(p).tarjeta, 0)
            const transferencia_total = validos.reduce((acc: number, p: any) => acc + desglosarPagoPedido(p).transferencia, 0)

            // Sumar consumos del personal pagados en el acto
            {
              const desde = new Date(fechaStr + 'T05:00:00-03:00')
              const hasta = new Date(desde.getTime() + 86400000)
              const { data: consumosDb, error: errorConsumos, count: cantidadConsumos } = await supabaseAdmin
                .from('consumos_personal')
                .select('total, precio, cantidad, tipo_pago, fecha', { count: 'exact' })
                .eq('tipo_pago', 'pagado')
                .gte('fecha', desde.toISOString()).lt('fecha', hasta.toISOString())

              if (errorConsumos) throw errorConsumos
              if (cantidadConsumos != null && cantidadConsumos !== consumosDb?.length) return conflicto()
              if (consumosDb && consumosDb.length > 0) {
                const totalConsumosPagados = consumosDb
                  .filter((c: any) => {
                    return obtenerFechaNegocio(new Date(c.fecha)) === fechaStr
                  })
                  .reduce((acc: number, c: any) => acc + (c.total || c.precio * c.cantidad || 0), 0)

                facturacion_neta += totalConsumosPagados
                efectivo_ventas += totalConsumosPagados
              }
            }
            if (!pedidosDelDia.length && !efectivo_ventas) return await completarCierre([])
            const efectivo_rendir = caja_inicial + efectivo_ventas
            const total_pedidos = validos.length
            const ticket_promedio = total_pedidos > 0 ? facturacion_neta / total_pedidos : 0

            const total_envios_delivery = validos.filter((p: any) => p.tipoEntrega === 'delivery').length
            const costo_envios_cadetes = validos
              .filter((p: any) => p.tipoEntrega === 'delivery')
              .reduce((acc: number, p: any) => acc + (p.costoEnvio || 0), 0)
            const total_retiros = validos.filter((p: any) => p.tipoEntrega === 'retiro').length
            const total_consumo_local = validos.filter((p: any) => p.tipoEntrega === 'consumo_local').length

            const cancelados = pedidosDelTurno.filter((p: any) => p.estado === 'cancelado')
            const pedidos_cancelados = cancelados.length
            const monto_cancelados = cancelados.reduce((acc: number, p: any) => acc + p.total, 0)

            const snapshotConsolidado = {
              fecha: fechaStr,
              turno_tipo: turnoTipo,
              facturacion_neta,
              efectivo_ventas,
              caja_inicial,
              efectivo_rendir,
              tarjeta_total,
              transferencia_total,
              total_pedidos,
              total_envios_delivery,
              costo_envios_cadetes,
              total_retiros,
              total_consumo_local,
              ticket_promedio,
              pedidos_cancelados,
              monto_cancelados,
            }

            // Guardar o actualizar registro de cierre para esta fecha y turno atómicamente
            const { error: errorResumen } = await supabaseAdmin
              .from('cierres_diarios')
              .upsert(snapshotConsolidado, { onConflict: 'fecha,turno_tipo' })

            if (errorResumen) throw errorResumen
            return await completarCierre(activos.map(p => p.id))
          }
        } catch (errCierre) {
          console.error('[API Cierre Diario] Cierre incompleto:', errCierre)
          return NextResponse.json({ error: 'No se pudo completar el cierre. Revisá el turno antes de reintentar.' }, { status: 503 })
        }

      }

      case 'actualizar_gps': {
        // Permitido para cadetes y administradores
        const { ids, cadete_coordenadas } = body
        if (!ids || !Array.isArray(ids) || ids.length === 0 || ids.length > 50 || !validarCoordenadas(cadete_coordenadas)) {
          return NextResponse.json({ error: 'Datos de coordenadas o lista de IDs inválida.' }, { status: 400 })
        }

        let query = supabaseAdmin
          .from('pedidos')
          .update({ cadete_coordenadas })
          .in('id', ids)

        // Seguridad estricta: si es cadete, solo puede inyectar GPS en sus propios pedidos
        if (rol === 'cadete') {
          query = query.eq('cadete_id', sesion.usuario)
        }

        const { error } = await query

        if (error) throw error
        opcionesGps.gpsIrrelevante = true
        return NextResponse.json({ ok: true })
      }

      case 'asignar_cadete': {
        if (rol !== 'admin' && rol !== 'cajero') {
          return NextResponse.json({ error: 'Operación reservada para personal autorizado.' }, { status: 403 })
        }

        const { id, cadete_id, cadete_nombre } = body
        if (!id || typeof id !== 'string' || !id.trim() || id.length > 64) {
          return NextResponse.json({ error: 'ID de pedido no provisto o inválido.' }, { status: 400 })
        }
        if (cadete_id && (typeof cadete_id !== 'string' || cadete_id.length > 64)) {
          return NextResponse.json({ error: 'ID de cadete inválido.' }, { status: 400 })
        }
        if (cadete_nombre && (typeof cadete_nombre !== 'string' || cadete_nombre.length > 100)) {
          return NextResponse.json({ error: 'Nombre de cadete inválido.' }, { status: 400 })
        }

        let asignacion=supabaseAdmin.from('pedidos').update({cadete_id:cadete_id||null,cadete_nombre:cadete_nombre||null})
          .eq('id',id).eq('archivado',false).in('estado',['nuevo','en_cocina','listo','en_camino'])
        if('anterior' in body)asignacion=body.anterior==null?asignacion.is('cadete_id',null):asignacion.eq('cadete_id',body.anterior)
        const {data:updateData,error}=await asignacion.select('cliente')
        if(!error&&!updateData?.length)return NextResponse.json({error:'Cambió la asignación. Actualizá el pedido.'},{status:409})

        if (error) throw error

        const pedidoAct = updateData && updateData.length > 0 ? updateData[0] : null

        if (cadete_id && pedidoAct) {
          enviarNotificacionCadete(
            cadete_id,
            'Nuevo Pedido Asignado',
            `Se te ha asignado el pedido de ${pedidoAct.cliente || 'un cliente'}.`
          ).catch((err) => console.error('[Push Cadete] Error enviando notificación:', err))
        }

        if ('anterior' in body) opcionesGps.cadetesGps = [body.anterior, cadete_id || null]
        return NextResponse.json({ ok: true })
      }

      case 'cambiar_metodo_pago': {
        if (rol !== 'admin' && rol !== 'cajero') {
          return NextResponse.json({ error: 'Operación reservada para personal autorizado.' }, { status: 403 })
        }

        const { id, metodoPago, montoEfectivo, montoTransferencia, montoTarjeta } = body
        if (!id || typeof id !== 'string' || !id.trim() || id.length > 64) {
          return NextResponse.json({ error: 'ID de pedido inválido.' }, { status: 400 })
        }
        if (!metodoPago || !METODOS_PAGO_VALIDOS.includes(metodoPago)) {
          return NextResponse.json({ error: `Método de pago inválido. Permitidos: ${METODOS_PAGO_VALIDOS.join(', ')}` }, { status: 400 })
        }

        // «puntos» solo lo asigna el canje al crear el pedido. Cambiarlo
        // rompería la devolución de Chefsitos si el pedido se cancela.
        const { data: pedidoMetodo, error: errorLecturaPago } = await supabaseAdmin
          .from('pedidos')
          .select('estado,archivado,metodoPago,total,pago_confirmado,montoEfectivo,montoTransferencia,montoTarjeta')
          .eq('id', id)
          .maybeSingle()
        if (errorLecturaPago) return NextResponse.json({ error: 'No se pudo verificar el pago.' }, { status: 503 })
        if (pedidoMetodo?.archivado || pedidoMetodo?.estado === 'cancelado') {
          return NextResponse.json({ error: 'El pedido está cancelado o archivado.' }, { status: 409 })
        }
        if (!pedidoMetodo) {
          return NextResponse.json({ error: 'Pedido no encontrado.' }, { status: 404 })
        }
        if (pedidoMetodo?.metodoPago === 'puntos' || metodoPago === 'puntos') {
          return NextResponse.json(
            { error: 'El método de pago de un canje de Chefsitos no se puede cambiar.' },
            { status: 409 }
          )
        }

        const montosResueltos = resolverMontosPago(metodoPago, pedidoMetodo.total, {
          montoEfectivo,
          montoTransferencia,
          montoTarjeta,
        })
        if (!montosResueltos.ok) {
          return NextResponse.json({ error: montosResueltos.error }, { status: 400 })
        }

        const updateData: Record<string, any> = { metodoPago, ...montosResueltos.montos }

        const { data: filasActualizadas, error } = await filtrarPorPagoPrevio(
          supabaseAdmin.from('pedidos').update(updateData).eq('id', id),
          pedidoMetodo
        ).select('id')

        if (error) throw error
        if (!filasActualizadas?.length) {
          return NextResponse.json(
            { error: 'El método de pago cambió en otra pantalla. Revisá el pedido.' },
            { status: 409 }
          )
        }
        opcionesGps.gpsIrrelevante = true
        return NextResponse.json({ ok: true })
      }

      case 'actualizar_orden_entrega': {
        if (rol !== 'admin' && rol !== 'cajero' && rol !== 'cadete') {
          return NextResponse.json({ error: 'Operación no autorizada.' }, { status: 403 })
        }
        const { id, orden_entrega } = body
        if (!id) {
          return NextResponse.json({ error: 'ID de pedido requerido.' }, { status: 400 })
        }
        let query = supabaseAdmin
          .from('pedidos')
          .update({ orden_entrega: orden_entrega ?? null })
          .eq('id', id)

        // Seguridad estricta: un cadete solo puede reordenar sus propios pedidos asignados
        if (rol === 'cadete') {
          query = query.eq('cadete_id', sesion.usuario)
        }

        const { error } = await query
        if (error) throw error
        opcionesGps.gpsIrrelevante = true
        return NextResponse.json({ ok: true })
      }

      case 'actualizar_ordenes_cadete': {
        if (rol !== 'admin' && rol !== 'cajero' && rol !== 'cadete') {
          return NextResponse.json({ error: 'Operación no autorizada.' }, { status: 403 })
        }
        const { pedidosOrdenados } = body
        if (!Array.isArray(pedidosOrdenados)) {
          return NextResponse.json({ error: 'pedidosOrdenados inválido.' }, { status: 400 })
        }
        await Promise.all(
          pedidosOrdenados
            .filter((item: any) => !!item?.id)
            .map((item: any) => {
              let query = supabaseAdmin
                .from('pedidos')
                .update({ orden_entrega: item.orden_entrega ?? null })
                .eq('id', item.id)
              if (rol === 'cadete') {
                query = query.eq('cadete_id', sesion.usuario)
              }
              return query
            })
        )
        opcionesGps.gpsIrrelevante = true
        return NextResponse.json({ ok: true })
      }

      default:
        return NextResponse.json(
          { error: `Acción '${accion}' no válida.` },
          { status: 400 }
        )
    }
  } catch (error: any) {
    console.error(`[API Pedidos] Error al procesar acción '${body?.accion}':`, error)
    return NextResponse.json(
      { error: `Error interno: ${error?.message || 'Error desconocido'}` },
      { status: 500 }
    )
  }
}
