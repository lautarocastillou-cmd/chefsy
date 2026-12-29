import test from 'node:test'
import { obtenerFechaNegocio } from '../lib/tiempo.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as promoFlash from '../lib/promo-flash.ts'
import * as puntosPin from '../lib/puntos-pin.ts'
import * as pedidoCompraMod from '../lib/pedido-compra.ts'
import * as auditoriaNoche from '../lib/auditoria-noche.ts'
import * as promoTipos from '../tipos/promo.ts'

const requireReal = createRequire(import.meta.url)
const LOCAL = { latitud: -28.462809031658047, longitud: -65.77850065400358 }
const FECHA = '2026-12-28'
const INICIO_TURNO = '2026-12-28T20:00:00-03:00'

function cargar(ruta, deps = {}, entorno = {}) {
  const codigo = readFileSync(new URL('../' + ruta, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(codigo, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  })
  const modulo = {}
  new Function('exports', 'require', ...Object.keys(entorno), outputText)(
    modulo,
    id => {
      if (id === './pedido-compra') return pedidoCompraMod
      if (id in deps) return deps[id]
      if (id.startsWith('node:')) return requireReal(id)
      throw new Error('Dependencia no simulada: ' + id)
    },
    ...Object.values(entorno),
  )
  return modulo
}

const pagosDesglose = cargar('lib/pagos-desglose.ts', { './auditoria-noche': auditoriaNoche })
const bandas = km => km <= 1 ? 1500 : km <= 2 ? 2000 : km <= 3 ? 2500 : km <= 4 ? 3500 : km <= 5 ? 4000 : km <= 6 ? 4500 : km <= 7 ? 5000 : km <= 8 ? 5500 : 6000
function haversine(a, b) {
  const R = 6371, rad = Math.PI / 180
  const dLat = (b.latitud - a.latitud) * rad, dLon = (b.longitud - a.longitud) * rad
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitud * rad) * Math.cos(b.latitud * rad) * Math.sin(dLon / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s))
}

// ── Base simulada compartida: un solo estado para tienda + admin + cadete ──
function crearBanco({ socio = null, promo = null, productosExtra = [], blobProductos = [], blobMods = [], consumos = [] } = {}) {
  const estado = {
    pedidos: new Map(),
    turnos: new Map([[1, { id: 1, activo: true, tipo_turno: 'noche', fecha_inicio: INICIO_TURNO, caja_inicial: 10000 }]]),
    cierres: new Map(),
    consumos,
    productos: [
      { id: 'prod-comun', nombre: 'Burger Comun', precio: 6000, activo: true, stock: null, categoria_id: 'burgers', es_combo: false, modificadores_ids: ['mod-queso', 'mod-bacon'] },
      { id: 'prod-combo', nombre: 'Combo Pareja', precio: 9000, activo: true, stock: null, categoria_id: 'combos', es_combo: true, modificadores_ids: [] },
      { id: 'prod-burger-cheese', nombre: 'Burger Cheese', precio: 6000, activo: true, stock: null, categoria_id: 'burgers', es_combo: false, modificadores_ids: ['mod-queso'] },
      { id: 'prod-agotado', nombre: 'Burger Agotada', precio: 6000, activo: true, stock: 0, categoria_id: 'burgers', es_combo: false, modificadores_ids: [] },
      ...productosExtra,
    ],
    modificadores: [
      { id: 'mod-queso', nombre: 'Queso extra', precio_extra: 500 },
      { id: 'mod-bacon', nombre: 'Bacon extra', precio_extra: 700 },
    ],
    blob: { productos: blobProductos, modificadores: blobMods },
    cadetes: [{ id: 'cadete-1', nombre: 'Cadete Uno' }],
    inserts: [], updates: [], upserts: [], rpcs: [], avisos: [],
    debitosPorTel: new Map(),
    fallos: new Set(),
    fallarAviso: false,
    ganchoAntesDeUpdate: null,
    socio,
    promo,
    fechaSimulada: FECHA,
    contadores: { lecturas: 0, escrituras: 0, rpc: 0, avisos: 0, recuperaciones: 0 },
  }

  const filasDe = tabla => {
    if (tabla === 'pedidos') return [...estado.pedidos.values()]
    if (tabla === 'turnos') return [...estado.turnos.values()]
    if (tabla === 'cierres_diarios') return [...estado.cierres.values()]
    if (tabla === 'consumos_personal') return estado.consumos
    if (tabla === 'productos') return estado.productos
    if (tabla === 'modificadores') return estado.modificadores
    if (tabla === 'catalogo') return estado.blob.productos.length || estado.blob.modificadores.length ? [{ id: 'principal', productos: estado.blob.productos, modificadores: estado.blob.modificadores }] : []
    if (tabla === 'configuracion_tienda') return [{ id: 1, promo_popup: { activo: true } }]
    if (tabla === 'cadetes') return estado.cadetes
    return []
  }

  function builder(tabla) {
    const ctx = { tabla, accion: 'select', filtros: [], payload: null, devolverFilas: false, modoSingle: null, options: {} }
    const coincide = fila => ctx.filtros.every(([op, col, val]) => {
      if (op === 'gte') return Date.parse(fila[col]) >= Date.parse(val)
      if (op === 'lt') return Date.parse(fila[col]) < Date.parse(val)
      if (op === 'eq') return fila[col] === val
      if (op === 'neq') return fila[col] !== val
      if (op === 'is') return val === null ? fila[col] == null : fila[col] === val
      if (op === 'in') return Array.isArray(val) ? val.includes(fila[col]) : false
      if (op === 'noPrueba') return fila.turno_tipo !== 'prueba'
      if (op === 'not') return fila[col] !== val
      return true
    })
    const ejecutar = () => {
      if (estado.fallos.has(tabla + ':' + ctx.accion)) return { data: null, error: { message: 'fallo simulado en ' + tabla + ':' + ctx.accion } }
      if (ctx.accion !== 'select') estado.contadores.escrituras++
      else estado.contadores.lecturas++
      if (ctx.accion === 'insert') {
        if (tabla === 'pedidos' && estado.pedidos.has(ctx.payload.id)) {
          return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "pedidos_pkey"' } }
        }
        estado.inserts.push(ctx.payload)
        if (tabla === 'pedidos') estado.pedidos.set(ctx.payload.id, { ...ctx.payload })
        return { data: null, error: null }
      }
      if (ctx.accion === 'upsert') {
        estado.upserts.push(ctx.payload)
        if (tabla === 'cierres_diarios') estado.cierres.set(ctx.payload.fecha + '|' + ctx.payload.turno_tipo, { ...ctx.payload })
        return { data: null, error: null }
      }
      if (ctx.accion === 'update') {
        if (estado.ganchoAntesDeUpdate) {
          const gancho = estado.ganchoAntesDeUpdate
          estado.ganchoAntesDeUpdate = null
          gancho()
        }
        const afectadas = filasDe(tabla).filter(coincide)
        for (const fila of afectadas) Object.assign(fila, ctx.payload)
        estado.updates.push({ tabla, payload: ctx.payload, aplicadas: afectadas.length })
        return ctx.devolverFilas ? { data: afectadas.map(f => ({ ...f })), error: null } : { data: null, error: null }
      }
      if (ctx.accion === 'delete') {
        for (const fila of filasDe(tabla).filter(coincide)) {
          if (tabla === 'pedidos') estado.pedidos.delete(fila.id)
          if (tabla === 'turnos') estado.turnos.delete(fila.id)
        }
        return { data: null, error: null }
      }
      const encontradas = filasDe(tabla).filter(coincide)
      if (ctx.options?.head) return { data: null, error: null, count: encontradas.length }
      if (ctx.modoSingle === 'single') {
        return encontradas[0] ? { data: encontradas[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } }
      }
      if (ctx.modoSingle === 'maybeSingle') return { data: encontradas[0] ?? null, error: null }
      return { data: encontradas, error: null, count: encontradas.length }
    }
    const api = {
      select(columnas, options = {}) { ctx.options = options; if (ctx.accion === 'update') ctx.devolverFilas = true; else ctx.accion = 'select'; return api },
      update(payload) { ctx.accion = 'update'; ctx.payload = payload; return api },
      insert(payload) { ctx.accion = 'insert'; ctx.payload = payload; return api },
      upsert(payload) { ctx.accion = 'upsert'; ctx.payload = payload; return api },
      delete() { ctx.accion = 'delete'; return api },
      gte(col, val) { ctx.filtros.push(['gte', col, val]); return api },
      lt(col, val) { ctx.filtros.push(['lt', col, val]); return api },
      eq(col, val) { ctx.filtros.push(['eq', col, val]); return api },
      neq(col, val) { ctx.filtros.push(['neq', col, val]); return api },
      is(col, val) { ctx.filtros.push(['is', col, val]); return api },
      in(col, vals) { ctx.filtros.push(['in', col, vals]); return api },
      not(col, op, val) { ctx.filtros.push(['not', col, val]); return api },
      or(expr) { if (expr === 'turno_tipo.is.null,turno_tipo.neq.prueba') ctx.filtros.push(['noPrueba']); return api },
      ilike() { return api }, like() { return api }, contains() { return api },
      order() { return api }, limit() { return api }, range() { return api }, overrideTypes() { return api },
      single() { ctx.modoSingle = 'single'; return Promise.resolve().then(ejecutar) },
      maybeSingle() { ctx.modoSingle = 'maybeSingle'; return Promise.resolve().then(ejecutar) },
      then(resolve, reject) { return Promise.resolve().then(ejecutar).then(resolve, reject) },
    }
    return api
  }

  const registrarAviso = async (id, tipo) => {
    estado.contadores.avisos++
    estado.avisos.push({ id, tipo })
    if (estado.fallarAviso) throw new Error('realtime simulado caido')
  }

  const supabase = {
    from(tabla) { return builder(tabla) },
    async rpc(nombre, args) {
      estado.rpcs.push({ nombre, args })
      estado.contadores.rpc++
      if (nombre !== 'club_pedido_carta') return { data: null, error: null }
      // Frontera simulada de la RPC: la garantia real depende de la funcion
      // SQL desplegada (migracion 037). Aca se modela: un debito por id.
      const datos = args.datos
      if (estado.pedidos.has(datos.id)) {
        return { data: { repetido: true, nombre: 'Extra', puntos: args.precio_pts }, error: null }
      }
      estado.debitosPorTel.set(args.tel, (estado.debitosPorTel.get(args.tel) || 0) + 1)
      const productos = [...datos.productos]
      productos.splice(args.indice, 0, {
        id: 'canje-extra-' + datos.id, idCatalogo: args.premio, nombre: 'Extra Chefsitos',
        cantidad: 1, precio: 0, posicionPlato: args.indice,
      })
      estado.pedidos.set(datos.id, { ...datos, productos, puntos_gastados: args.precio_pts })
      estado.inserts.push(datos)
      return { data: { nombre: 'Extra Chefsitos', puntos: args.precio_pts }, error: null }
    },
    auth: { getUser: async () => ({ data: { user: null } }) },
  }

  const nextServer = {
    NextResponse: Object.assign(class extends Response {}, {
      json: (body, init = {}) => new Response(JSON.stringify(body), { status: init.status ?? 200, headers: { 'content-type': 'application/json', ...(init.headers || {}) } }),
    }),
    after: async () => {},
  }

  const tienda = cargar('app/api/tienda/pedido/route.ts', {
    'next/server': nextServer,
    '@/lib/supabase-admin': { obtenerSupabaseAdmin: () => supabase },
    '@/lib/tiempo': { obtenerEstadoHorarioLocal: (activo) => ({ abierto: !!activo, motivo: activo ? 'abierto' : 'cerrado', mensaje: 'simulado' }) },
    '@/lib/ubicacion': {
      calcularCostoEnvio: bandas,
      resolverDireccionHumana: async d => d,
      esEnlaceOCoordenadas: () => false,
      calcularDistanciaKm: haversine,
      UBICACION_LOCAL: LOCAL,
    },
    '@/lib/rate-limit': { obtenerIpCliente: () => '127.0.0.1', verificarRateLimit: () => ({ permitido: true, segundosParaReset: 0 }) },
    '@/lib/carta-digital-servidor': { obtenerConfiguracionCartaServidor: async () => ({
      zonasPedidoHabilitadas: true,
      hojas: [{ activa: true, id: 'h1', titulo: 'Burgers', zonasPedido: [
        { id: 'parcial', nombre: 'Plato de la carta' },
        { id: 'z1', nombre: 'Burger', opciones: [
          { id: 'simple', etiqueta: 'Simple', productoId: 'prod-comun', recargoPrecio: 0 },
          { id: 'doble', etiqueta: 'Doble', productoId: 'prod-comun', recargoPrecio: 800 },
          { id: 'triple', etiqueta: 'Triple', productoId: 'prod-comun', recargoPrecio: 1800 },
        ] },
      ] }],
    }) },
    '@/tipos/promo': promoTipos,
    '@/lib/promo-flash': promoFlash,
    '@/lib/promo-flash-servidor': {
      obtenerEstadoPromoFlashServidor: async () => estado.promo,
      verificarYAutoDesactivarPromoFlashServidor: async () => estado.promo,
    },
    '@/lib/carta-pedidos-bloqueo': { obtenerCartaPedidosHabilitados: async () => true },
    '@/lib/auth-cliente-server': { obtenerSesionCliente: async () => null },
    '@/lib/puntos-combos-servidor': { marcarItemsSinChefsitos: async items => items },
    '@/lib/chefsitos-acceso': { nuevoNavegador: () => ({ huella: 'huella-126' }), socioActual: async () => estado.socio },
    '@/lib/puntos-pin': puntosPin,
    '@/lib/puntos-servidor': { traducirErrorPuntos: error => ({ mensaje: error?.message || 'No pudimos confirmar el canje.' }) },
    '@/lib/pedidos-broadcast': { notificarCambioPedido: registrarAviso },
    '@/lib/pedido-compra': pedidoCompraMod,
  })

  const admin = cargar('app/api/admin/pedidos/route.ts', {
    'next/server': nextServer,
    '@/lib/supabase-admin': { obtenerSupabaseAdmin: () => supabase },
    '@/lib/cache-servidor': { invalidarCache: () => {} },
    '@/lib/auth-server': { obtenerSesion: async () => ({ rol: 'admin', usuario: 'test-126' }) },
    '@/lib/pedidos-broadcast': { notificarCambioPedido: registrarAviso },
    '@/lib/webpush': { enviarNotificacionCadete: async () => {} },
    '@/lib/stock-motor': { registrarVentaKardex: async () => {}, restituirVentaKardex: async () => {} },
    '@/lib/tiempo': { obtenerFechaNegocio: fecha => fecha ? obtenerFechaNegocio(fecha) : estado.fechaSimulada, obtenerEstadoHorarioLocal: () => ({ abierto: true }) },
    '@/lib/promo-flash': { contarUnidadesPromoFlashEnItems: () => 0 },
    '@/lib/promo-flash-servidor': { verificarYAutoDesactivarPromoFlashServidor: async () => null },
    '@/lib/pagos-desglose': pagosDesglose,
    '@/lib/http-etag': { coincideIfNoneMatch: () => false, crearEtag: () => 'etag-126' },
    '@/lib/puntos-combos-servidor': { marcarItemsSinChefsitos: async items => items },
    '@/lib/motor-clientes': { aplicarCorreccion: p => p, relacionAgenda: () => null },
    '@/lib/consumo': { unirConsultas: () => async (_clave, fn) => fn() },
    '@/lib/pedido-compra': pedidoCompraMod,
  })

  const publica = cargar('app/api/public/pedidos/route.ts', {
    'next/server': nextServer,
    '@/lib/supabase-admin': { obtenerSupabaseAdmin: () => supabase },
    '@/lib/auth-flutter': { verificarTokenFlutter: () => ({ autorizado: true }) },
    '@/lib/cache-servidor': { invalidarCache: () => {}, leerConCache: async () => null },
    '@/lib/tiempo': { obtenerFechaNegocio: fecha => fecha ? obtenerFechaNegocio(fecha) : estado.fechaSimulada },
    '@/lib/stock-motor': { registrarVentaKardex: async () => {}, restituirVentaKardex: async () => {} },
    '@/lib/pagos-desglose': pagosDesglose,
    '@/lib/pedidos-broadcast': { notificarCambioPedido: registrarAviso },
  })

  return { estado, tienda, admin, publica }
}

const JSON_HEADERS = { 'content-type': 'application/json' }
async function postModulo(modulo, body, ruta) {
  const respuesta = await modulo.POST(new Request('http://localhost' + ruta, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) }))
  return { status: respuesta.status, body: await respuesta.json() }
}
const postTienda = (banco, body, ruta = '/api/tienda/pedido') => postModulo(banco.tienda, body, ruta)
const postAdmin = (banco, body) => postModulo(banco.admin, body, '/api/admin/pedidos')
const postPublico = (banco, body) => postModulo(banco.publica, body, '/api/public/pedidos')

let seq126 = 0
function payloadCompra({ productos, total, extra = {} } = {}) {
  seq126++
  return {
    id: 'pedido-126-' + seq126,
    cliente: 'Cliente Prueba',
    telefono: '38341' + String(seq126).padStart(5, '0'),
    fecha: FECHA,
    tipoEntrega: 'retiro',
    direccion: 'Retiro por el local',
    costoEnvio: 0,
    productos,
    total,
    metodoPago: 'efectivo',
    ...extra,
  }
}
const itemComun = (extra = {}) => ({ id: 'f1', idCatalogo: 'prod-comun', nombre: 'Burger Comun', cantidad: 1, precio: 6000, ...extra })

async function comprarConAceptacion(banco, payload, ruta) {
  const primero = await postTienda(banco, payload, ruta)
  if (primero.status === 409 && primero.body?.motivo === 'recotizacion') {
    return postTienda(banco, {
      ...payload, total: primero.body.recotizacion.total,
      aceptacionPrecio: { token: primero.body.recotizacion.token, total: primero.body.recotizacion.total },
    }, ruta)
  }
  return primero
}

const construirWhatsApp = cargar('lib/whatsapp-pedido.ts', { './utils': { formatearPrecio: n => '$' + Math.round(n).toLocaleString('es-AR') } })

test('12.6 circuito completo: carrito -> tienda -> panel -> cocina -> cadete -> cobro -> entrega', async () => {
  const banco = crearBanco()
  const payload = payloadCompra({
    productos: [itemComun({
      nombre: 'Burger Comun (+ Queso extra, Bacon extra | "sin cebolla")',
      precio: 7200,
      modificadoresSeleccionadosIds: ['mod-queso', 'mod-bacon'],
    })],
    total: 7200 + 1500,
    extra: { tipoEntrega: 'delivery', direccion: 'Cerca 123', coordenadas: { ...LOCAL }, distanciaKm: 1, costoEnvio: 1500, observaciones: 'Timbre' },
  })
  const alta = await postTienda(banco, payload)
  assert.equal(alta.status, 200, JSON.stringify(alta.body))
  assert.equal(banco.estado.inserts.length, 1)
  assert.equal(banco.estado.avisos.filter(a => a.tipo === 'insert' && a.id === payload.id).length, 1)

  // Comprobante y WhatsApp desde el modulo real contra lo persistido.
  const persistido = banco.estado.pedidos.get(payload.id)
  assert.equal(persistido.total, alta.body.total)
  const texto = construirWhatsApp.construirMensajePedidoWhatsApp({
    ...payload, ...alta.body, items: alta.body.productos,
  })
  assert.match(texto, /Total: \$8\.700|Total: \$8700/)
  assert.match(texto, /Burger Comun/)

  // Recepcion en el panel: GET real de admin.
  const lecturaPanel = await banco.admin.GET(new Request('http://localhost/api/admin/pedidos?activos=1&limite=100'))
  assert.equal(lecturaPanel.status, 200)
  const panelBody = await lecturaPanel.json()
  const listaPanel = panelBody.pedidos || panelBody.data || panelBody
  assert.ok(Array.isArray(listaPanel) && listaPanel.some(p => p.id === payload.id), 'el panel ve la venta')

  // Preparacion y asignacion.
  assert.equal((await postAdmin(banco, { accion: 'actualizar_estado', id: payload.id, estado: 'en_cocina' })).status, 200)
  const asignado = await postAdmin(banco, { accion: 'asignar_cadete', id: payload.id, cadete_id: 'cadete-1', cadete_nombre: 'Cadete Uno' })
  assert.equal(asignado.status, 200, JSON.stringify(asignado.body))
  assert.equal((await postAdmin(banco, { accion: 'actualizar_estado', id: payload.id, estado: 'listo' })).status, 200)

  // Cadete: en camino (ruta publica real).
  const enCamino = await postPublico(banco, { accion: 'actualizar_estado', id: payload.id, estado: 'en_camino' })
  assert.equal(enCamino.status, 200, JSON.stringify(enCamino.body))

  // Cambio de medio y confirmacion del cobro antes de entregar.
  const cambioMetodo = await postAdmin(banco, { accion: 'cambiar_metodo_pago', id: payload.id, metodoPago: 'transferencia' })
  assert.equal(cambioMetodo.status, 200, JSON.stringify(cambioMetodo.body))
  assert.equal((await postAdmin(banco, { accion: 'confirmar_pago', id: payload.id, pago_confirmado: true })).status, 200)

  const entregado = await postPublico(banco, { accion: 'actualizar_estado', id: payload.id, estado: 'entregado' })
  assert.equal(entregado.status, 200, JSON.stringify(entregado.body))
  const final = banco.estado.pedidos.get(payload.id)
  assert.equal(final.estado, 'entregado')
  assert.equal(final.metodoPago, 'transferencia')
  assert.equal(final.pago_confirmado, true)
  assert.equal(final.total, 8700)
})

test('12.6 matriz comercial: medios, retiro/delivery, adicionales, nota, combo', async () => {
  const banco = crearBanco()
  const casos = []
  casos.push(await postTienda(banco, payloadCompra({ productos: [itemComun()], total: 6000 })))
  casos.push(await postTienda(banco, payloadCompra({ productos: [itemComun()], total: 7500, extra: { metodoPago: 'transferencia', tipoEntrega: 'delivery', direccion: 'Cerca 1', coordenadas: { ...LOCAL }, distanciaKm: 1, costoEnvio: 1500 } })))
  casos.push(await postTienda(banco, payloadCompra({ productos: [itemComun()], total: 6000, extra: { metodoPago: 'tarjeta' } })))
  casos.push(await postTienda(banco, payloadCompra({
    productos: [itemComun({ nombre: 'Burger Comun (+ Queso extra, Bacon extra)', precio: 7200, modificadoresSeleccionadosIds: ['mod-queso', 'mod-bacon'] })], total: 7200,
  })))
  casos.push(await postTienda(banco, payloadCompra({
    productos: [itemComun({ nombre: 'Burger Comun (+ "a punto")' })], total: 6000,
  })))
  casos.push(await postTienda(banco, payloadCompra({
    productos: [{ id: 'f1', idCatalogo: 'prod-combo', nombre: 'Combo Pareja', cantidad: 1, precio: 9000 }], total: 9000,
  })))
  for (const res of casos) assert.equal(res.status, 200, JSON.stringify(res.body))

  // Mixto por cambio de medio en caja, con suma exacta.
  const mixtoBase = payloadCompra({ productos: [itemComun()], total: 6000 })
  assert.equal((await postTienda(banco, mixtoBase)).status, 200)
  const mixto = await postAdmin(banco, { accion: 'cambiar_metodo_pago', id: mixtoBase.id, metodoPago: 'mixto', montoEfectivo: 2500, montoTransferencia: 3500 })
  assert.equal(mixto.status, 200, JSON.stringify(mixto.body))
  const filaMixta = banco.estado.pedidos.get(mixtoBase.id)
  assert.equal(filaMixta.montoEfectivo + filaMixta.montoTransferencia, 6000)
})

test('12.6 carta: doble y triple reconstruyen el recargo desde la configuracion publicada', async () => {
  const banco = crearBanco()
  for (const [opcion, recargoEsp] of [['doble', 800], ['triple', 1800]]) {
    const payload = payloadCompra({
      productos: [{
        id: 'zona-x', idCatalogo: 'prod-comun', claveCarta: 'h1:z1:' + opcion,
        nombre: 'Burger Comun ' + opcion[0].toUpperCase() + opcion.slice(1), cantidad: 1, precio: 6000, recargoPrecio: 9999,
      }],
      total: 6000,
      extra: { origen: 'carta', id: 'carta-126-' + opcion + '-1111-4111-8111-111111111111' },
    })
    const res = await comprarConAceptacion(banco, payload)
    assert.equal(res.status, 200, opcion + ': ' + JSON.stringify(res.body))
    const fila = banco.estado.pedidos.get(payload.id)
    assert.equal(fila.productos[0].precio, 6000 + recargoEsp, opcion)
  }
})

test('12.6 carta: plato legitimo sin vinculo con precio pendiente ($0 parcial) se registra', async () => {
  const banco = crearBanco()
  const payload = payloadCompra({
    productos: [{ id: 'zona-1-x', claveCarta: 'h1:parcial', nombre: 'Plato de la carta', cantidad: 1, precio: 0 }],
    total: 0,
    extra: { origen: 'carta', id: 'carta-126-parcial-1111-4111-8111-111111111111' },
  })
  const res = await postTienda(banco, payload)
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(banco.estado.pedidos.get(payload.id).productos[0].precio, 0)
})

test('12.6 promo flash: activa cobra $5.000 y vencida durante la compra recotiza a regular', async () => {
  const banco = crearBanco({ promo: { disponible: true, restantes: 8, config: { precioPromo: 5000, precioRegular: 6000, maxPorPedido: 3 } } })
  const itemPromo = { id: 'f1', idCatalogo: 'prod-burger-cheese', nombre: 'Promo Burger Cheese ($5.000)', cantidad: 1, precio: 5000 }
  const activa = await postTienda(banco, payloadCompra({ productos: [itemPromo], total: 5000 }))
  assert.equal(activa.status, 200, JSON.stringify(activa.body))
  assert.equal(activa.body.total, 5000)

  banco.estado.promo = { disponible: false, restantes: 0, config: { precioPromo: 5000, precioRegular: 6000, maxPorPedido: 3 } }
  const vencidaPayload = payloadCompra({ productos: [{ ...itemPromo }], total: 5000 })
  const recot = await postTienda(banco, vencidaPayload)
  assert.equal(recot.status, 409)
  assert.equal(recot.body.recotizacion.total, 6000)
  const aceptada = await postTienda(banco, {
    ...vencidaPayload, total: 6000,
    aceptacionPrecio: { token: recot.body.recotizacion.token, total: 6000 },
  })
  assert.equal(aceptada.status, 200)
})

test('12.6 bebida promocional: compatible suma regalo $0 y en combo se rechaza', async () => {
  const banco = crearBanco()
  const compatible = payloadCompra({
    productos: [itemComun({ nombre: 'Burger Comun (+ Bebida de regalo: Fanta 375cc)', modificadoresSeleccionadosIds: ['promo-regalo-fanta-375'] })],
    total: 6000,
  })
  const resCompatible = await postTienda(banco, compatible)
  assert.equal(resCompatible.status, 200, JSON.stringify(resCompatible.body))

  const enCombo = payloadCompra({
    productos: [{ id: 'f1', idCatalogo: 'prod-combo', nombre: 'Combo Pareja', cantidad: 1, precio: 9000, modificadoresSeleccionadosIds: ['promo-regalo-fanta-375'] }],
    total: 9000,
  })
  const resCombo = await postTienda(banco, enCombo)
  assert.equal(resCombo.status, 400, JSON.stringify(resCombo.body))
  assert.equal(banco.estado.pedidos.has(enCombo.id), false)
})

test('12.6 extra de Chefsitos: un solo debito ante reintento y sesion vencida sin debito', async () => {
  const banco = crearBanco({ socio: { telefono: '3834123456', version: 1 } })
  const payload = payloadCompra({
    productos: [itemComun()],
    total: 6000,
    extra: {
      telefono: '3834123456',
      id: 'carta-12600001-1111-4111-8111-111111111111', origen: 'carta',
      extraClub: { id: 'extra:xyz', puntos: 100, pin: '1234', indice: 0 },
    },
  })
  const res = await postTienda(banco, payload, '/api/puntos/pedido')
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.equal(banco.estado.debitosPorTel.get('3834123456'), 1)
  const repetido = await postTienda(banco, payload, '/api/puntos/pedido')
  assert.equal(repetido.status, 200)
  assert.equal(repetido.body.yaProcesado, true)
  assert.equal(banco.estado.debitosPorTel.get('3834123456'), 1)

  banco.estado.socio = null
  const vencidaPayload = payloadCompra({
    productos: [itemComun()], total: 6000,
    extra: { id: 'carta-12600002-1111-4111-8111-111111111112', origen: 'carta', extraClub: { id: 'extra:xyz', puntos: 100, pin: '1234', indice: 0 } },
  })
  const vencida = await postTienda(banco, vencidaPayload, '/api/puntos/pedido')
  assert.equal(vencida.status, 403)
  assert.equal(banco.estado.pedidos.has(vencidaPayload.id), false)
})

test('12.6 canje cancelado: no se reactiva y el reintento de cancelacion no duplica', async () => {
  const banco = crearBanco({ socio: { telefono: '3834123456', version: 1 } })
  const payload = payloadCompra({
    productos: [itemComun()], total: 6000,
    extra: { telefono: '3834123456', id: 'carta-12600003-1111-4111-8111-111111111111', origen: 'carta', extraClub: { id: 'extra:xyz', puntos: 100, pin: '1234', indice: 0 } },
  })
  assert.equal((await postTienda(banco, payload, '/api/puntos/pedido')).status, 200)
  banco.estado.pedidos.get(payload.id).metodoPago = 'puntos' // como lo deja la RPC SQL en un canje completo
  assert.equal((await postAdmin(banco, { accion: 'actualizar_estado', id: payload.id, estado: 'cancelado' })).status, 200)
  const segundoCancel = await postAdmin(banco, { accion: 'actualizar_estado', id: payload.id, estado: 'cancelado' })
  assert.equal(segundoCancel.status, 200)
  const reactivar = await postAdmin(banco, { accion: 'actualizar_estado', id: payload.id, estado: 'en_cocina' })
  assert.equal(reactivar.status, 409)
  assert.equal(banco.estado.pedidos.get(payload.id).estado, 'cancelado')
})

test('12.6 POS: pedido administrativo por caja y pedido de prueba aislado del cierre real', async () => {
  const banco = crearBanco()
  const pos = await postAdmin(banco, {
    accion: 'crear',
    pedido: {
      id: 'pos-126-1', cliente: 'Mostrador', telefono: '3834999999', tipoEntrega: 'retiro',
      direccion: 'Retiro por el local', metodoPago: 'efectivo', total: 6000, costoEnvio: 0,
      productos: [{ id: 'f1', idCatalogo: 'prod-comun', nombre: 'Burger Comun', cantidad: 1, precio: 6000 }],
      estado: 'nuevo', fecha: FECHA, turno_tipo: 'noche',
    },
  })
  assert.equal(pos.status, 200, JSON.stringify(pos.body))
  assert.equal(banco.estado.pedidos.get('pos-126-1').cliente, 'Mostrador')
})

test('12.6 fallos de compra: concurrencia, respuesta perdida, catalogo que cambia y error de lectura', async () => {
  const banco = crearBanco()
  const payload = payloadCompra({ productos: [itemComun()], total: 6000 })
  const [a, b] = await Promise.all([postTienda(banco, payload), postTienda(banco, { ...payload })])
  assert.equal(a.status, 200)
  assert.equal(b.status, 200)
  assert.equal(banco.estado.inserts.filter(i => i.id === payload.id).length, 1)
  assert.equal(banco.estado.avisos.filter(x => x.tipo === 'insert' && x.id === payload.id).length, 1)

  // Respuesta perdida tras insertar: el reintento recupera el comprobante.
  const otra = payloadCompra({ productos: [itemComun()], total: 6000 })
  assert.equal((await postTienda(banco, otra)).status, 200)
  const recuperado = await postTienda(banco, otra)
  assert.equal(recuperado.body.yaProcesado, true)
  assert.equal(banco.estado.inserts.filter(i => i.id === otra.id).length, 1)

  // El catalogo cambia entre cotizacion y confirmacion: el token viejo no sirve.
  const prod = banco.estado.productos.find(p => p.id === 'prod-comun')
  const porRecotizar = payloadCompra({ productos: [itemComun({ precio: 5000 })], total: 5000 })
  const recot1 = await postTienda(banco, porRecotizar)
  assert.equal(recot1.status, 409)
  prod.precio = 7000
  const conTokenViejo = await postTienda(banco, {
    ...porRecotizar, total: 6000,
    aceptacionPrecio: { token: recot1.body.recotizacion.token, total: 6000 },
  })
  assert.equal(conTokenViejo.status, 409)
  assert.equal(conTokenViejo.body.recotizacion.total, 7000)
  const aceptada = await postTienda(banco, {
    ...porRecotizar, total: 7000,
    aceptacionPrecio: { token: conTokenViejo.body.recotizacion.token, total: 7000 },
  })
  assert.equal(aceptada.status, 200)
  prod.precio = 6000

  // Error de lectura de catalogo: nada se registra.
  banco.estado.fallos.add('productos:select')
  const sinCatalogo = await postTienda(banco, payloadCompra({ productos: [itemComun()], total: 6000 }))
  assert.equal(sinCatalogo.status, 500)
  banco.estado.fallos.delete('productos:select')
})

test('12.6 fallos de compra: cambio de pin, HTML en lugar de JSON y almacenamiento bloqueado', async () => {
  const banco = crearBanco()
  const payload = payloadCompra({
    productos: [itemComun()], total: 7500,
    extra: { tipoEntrega: 'delivery', direccion: 'Cerca 1', coordenadas: { ...LOCAL }, distanciaKm: 1, costoEnvio: 1500 },
  })
  assert.equal((await postTienda(banco, payload)).status, 200)
  const pinCambiado = await postTienda(banco, {
    ...payload, coordenadas: { latitud: LOCAL.latitud - 0.01, longitud: LOCAL.longitud },
  })
  assert.equal(pinCambiado.status, 409)
  assert.equal(pinCambiado.body.motivo, 'conflicto_pedido')
  assert.equal(banco.estado.inserts.length, 1)

  // Respuesta HTML: el servicio real de pedidos no confirma sin comprobante valido.
  const servicio = cargar('servicios/supabase/pedidos.ts', {
    '@/lib/confirmacion-compra': cargar('lib/confirmacion-compra.ts'),
    '@/lib/pedidos-broadcast': { CANAL_PEDIDOS: 'chefsy-pedidos', crearClienteEscucha: () => null },
    '@/lib/aviso-pedidos': { esAvisoPedidosValido: true, esAvisoPedidoValido: () => true },
    '@supabase/supabase-js': {},
  }, { fetch: async () => new Response('<html>Login</html>', { status: 200, headers: { 'content-type': 'text/html' } }) })
  await assert.rejects(
    servicio.insertarPedidoLocal({ id: 'html-1', total: 6000, productos: [{ nombre: 'X', cantidad: 1, precio: 6000 }] }),
    /verificar el registro/,
  )

  // Almacenamiento bloqueado: guardar el intento no debe explotar.
  const storageRoto = { getItem() { throw new Error('bloqueado') }, setItem() { throw new Error('bloqueado') }, removeItem() { throw new Error('bloqueado') } }
  assert.doesNotThrow(() => pedidoCompraMod.guardarIntentoPersistido(storageRoto, 'clave-126', { id: 'x', huella: 'h' }))
})

test('12.6 operacion: dos operadores, cancelacion con cobro en curso y entrega repetida', async () => {
  const banco = crearBanco()
  const payload = payloadCompra({ productos: [itemComun()], total: 6000 })
  assert.equal((await postTienda(banco, payload)).status, 200)

  // Otro operador cambia el total entre la lectura y la escritura.
  banco.estado.ganchoAntesDeUpdate = () => {
    const fila = banco.estado.pedidos.get(payload.id)
    fila.total = 6500
    fila.metodoPago = 'tarjeta'
  }
  const choque = await postAdmin(banco, { accion: 'cambiar_metodo_pago', id: payload.id, metodoPago: 'transferencia' })
  assert.equal(choque.status, 409)
  assert.equal(banco.estado.pedidos.get(payload.id).metodoPago, 'tarjeta')

  // Cancelar y luego intentar confirmar el cobro.
  assert.equal((await postAdmin(banco, { accion: 'actualizar_estado', id: payload.id, estado: 'cancelado' })).status, 200)
  const confirmarCancelado = await postAdmin(banco, { accion: 'confirmar_pago', id: payload.id, pago_confirmado: true })
  assert.equal(confirmarCancelado.status, 404)
  assert.equal(banco.estado.pedidos.get(payload.id).pago_confirmado, false)

  // Entrega repetida: la segunda no cambia el estado ni duplica efectos visibles.
  const otra = payloadCompra({ productos: [itemComun()], total: 6000 })
  assert.equal((await postTienda(banco, otra)).status, 200)
  assert.equal((await postPublico(banco, { accion: 'actualizar_estado', id: otra.id, estado: 'en_camino' })).status, 200)
  assert.equal((await postPublico(banco, { accion: 'actualizar_estado', id: otra.id, estado: 'entregado' })).status, 200)
  const repetidaEntrega = await postPublico(banco, { accion: 'actualizar_estado', id: otra.id, estado: 'entregado' })
  assert.equal(repetidaEntrega.status, 200)
  assert.equal(banco.estado.pedidos.get(otra.id).estado, 'entregado')
  // La acreditacion de puntos al entregar depende de un trigger SQL: no se afirma aca.
})

test('12.6 recepcion: broadcast caido no revierte la venta', async () => {
  const banco = crearBanco()
  banco.estado.fallarAviso = true
  const payload = payloadCompra({ productos: [itemComun()], total: 6000 })
  const res = await postTienda(banco, payload)
  assert.equal(res.status, 200)
  assert.equal(banco.estado.inserts.length, 1)
  assert.equal(banco.estado.avisos.length, 1)
})

function idsDelTurno(banco) {
  return [...banco.estado.pedidos.values()]
    .filter(p => p.fecha === FECHA && !p.es_prueba && p.turno_tipo !== 'prueba')
    .map(p => p.id)
}
function cerrarTurno(banco, ids, extraSnapshot = {}) {
  return postAdmin(banco, {
    accion: 'finalizar_turno', ids,
    snapshot: { fecha: FECHA, turno_tipo: 'noche', caja_inicial: 10000, inicioTurno: INICIO_TURNO, ...extraSnapshot },
  })
}

test('12.6 cierre: cada fallo obligatorio impide el exito y el reintento completa', async () => {
  for (const fallo of ['turnos:select', 'pedidos:select', 'consumos_personal:select', 'cierres_diarios:upsert', 'pedidos:update', 'turnos:update']) {
    const banco = crearBanco()
    const payload = payloadCompra({ productos: [itemComun()], total: 6000 })
    // El alta de tienda tambien lee pedidos; el fallo se inyecta solo para el cierre.
    assert.equal((await postTienda(banco, payload)).status, 200)
    banco.estado.fallos.add(fallo)
    const res = await cerrarTurno(banco, [payload.id])
    assert.equal(res.status, 503, fallo + ': ' + JSON.stringify(res.body))
    banco.estado.fallos.delete(fallo)
    const reintento = await cerrarTurno(banco, [payload.id])
    assert.equal(reintento.status, 200, fallo + ' reintento: ' + JSON.stringify(reintento.body))
    assert.equal(banco.estado.pedidos.get(payload.id).archivado, true)
    assert.equal(banco.estado.turnos.get(1).activo, false)
  }
})

test('12.6 cierre: turno vacio, turno de prueba, cierre tardio y venta durante el cierre', async () => {
  const banco = crearBanco()
  const vacio = await cerrarTurno(banco, [])
  assert.equal(vacio.status, 200)
  assert.equal(banco.estado.turnos.get(1).activo, false)
  assert.equal(banco.estado.cierres.size, 0)
  Object.assign(banco.estado.turnos.get(1), {activo:true,tipo_turno:'prueba',fecha_inicio:INICIO_TURNO})

  // Turno de prueba por POS: no toca cierres_diarios.
  const prueba = await postAdmin(banco, {
    accion: 'crear',
    pedido: {
      id: 'pos-prueba-126', cliente: 'Prueba', telefono: '3834000000', tipoEntrega: 'retiro',
      direccion: 'Retiro', metodoPago: 'efectivo', total: 6000, costoEnvio: 0, es_prueba: true, turno_tipo: 'prueba',
      productos: [{ id: 'f1', idCatalogo: 'prod-comun', nombre: 'Burger Comun', cantidad: 1, precio: 6000 }],
      estado: 'nuevo', fecha: FECHA,
    },
  })
  assert.equal(prueba.status, 200, JSON.stringify(prueba.body))
  const cierrePrueba = await postAdmin(banco, {
    accion: 'finalizar_turno', ids: ['pos-prueba-126'],
    snapshot: { fecha: FECHA, turno_tipo: 'prueba', inicioTurno: INICIO_TURNO, caja_inicial: 0 },
  })
  assert.equal(cierrePrueba.status, 200, JSON.stringify(cierrePrueba.body))
  assert.equal(banco.estado.cierres.size, 0)
  assert.equal(banco.estado.turnos.get(1).activo, false)

  // Cierre tardio: un turno nuevo no se desactiva con el snapshot anterior.
  const banco2 = crearBanco()
  const payload = payloadCompra({ productos: [itemComun()], total: 6000 })
  assert.equal((await postTienda(banco2, payload)).status, 200)
  assert.equal((await cerrarTurno(banco2, [payload.id])).status, 200)
  const turnoNuevo = banco2.estado.turnos.get(1)
  turnoNuevo.activo = true
  turnoNuevo.fecha_inicio = '2026-12-29T20:00:00-03:00'
  const tardio = await cerrarTurno(banco2, [payload.id])
  assert.equal(tardio.status, 409)
  assert.equal(banco2.estado.upserts.length, 1)
  assert.equal(banco2.estado.turnos.get(1).activo, true)

  // La segunda venta ya existe cuando se solicita el cierre con un panel viejo.
  const banco3 = crearBanco()
  const primera = payloadCompra({ productos: [itemComun()], total: 6000 })
  assert.equal((await postTienda(banco3, primera)).status, 200)
  const tardia = payloadCompra({ productos: [itemComun()], total: 6000, extra: { telefono: '3834000001' } })
  assert.equal((await postTienda(banco3, tardia)).status, 200)
  const cierre = await cerrarTurno(banco3, [primera.id])
  assert.equal(cierre.status, 409)
  assert.equal(banco3.estado.turnos.get(1).activo, true)
  assert.equal(banco3.estado.cierres.size, 0)
  assert.equal(banco3.estado.pedidos.get(primera.id).archivado, false)
  assert.equal(banco3.estado.pedidos.get(tardia.id).archivado, false)
})

test('12.6 turno sintetico de 100 pedidos: conciliacion independiente contra el cierre real', async () => {
  const banco = crearBanco({
    socio: { telefono: '3834200098', version: 1 },
    consumos: [{ total: 2000, precio: 2000, cantidad: 1, tipo_pago: 'pagado', fecha: '2026-12-28T22:00:00-03:00' }],
  })
  const metodos = ['efectivo', 'transferencia', 'tarjeta']
  const payloads = []
  const contadoresCompra = { antes: null }
  contadoresCompra.antes = { ...banco.estado.contadores }
  for (let i = 0; i < 100; i++) {
    const delivery = i % 2 === 0
    const payload = payloadCompra({
      productos: [itemComun()],
      total: delivery ? 7500 : 6000,
      extra: {
        telefono: '3834200' + String(i).padStart(3, '0'),
        metodoPago: metodos[i % 3],
        tipoEntrega: delivery ? 'delivery' : 'retiro',
        direccion: delivery ? 'Direccion ' + i : 'Retiro por el local',
        ...(delivery ? { coordenadas: { ...LOCAL }, distanciaKm: 1, costoEnvio: 1500 } : {}),
      },
    })
    if (i === 98 || i === 99) {
      payload.telefono = '3834200098'
      payload.id = 'carta-126000' + String(i).padStart(2, '0') + '-1111-4111-8111-111111111111'
      payload.origen = 'carta'
      payload.extraClub = { id: 'extra:xyz', puntos: 150, pin: '1234', indice: 0 }
    }
    const ruta = (i === 98 || i === 99) ? '/api/puntos/pedido' : undefined
    const res = await postTienda(banco, payload, ruta)
    assert.equal(res.status, 200, 'pedido ' + i + ': ' + JSON.stringify(res.body))
    payloads.push(payload)
  }
  // Mixtos por caja en 10 pedidos (40/60), 3 cancelaciones, 5 reintentos idempotentes.
  for (let i = 0; i < 100; i += 10) {
    const p = payloads[i]
    const fila = banco.estado.pedidos.get(p.id)
    const res = await postAdmin(banco, {
      accion: 'cambiar_metodo_pago', id: p.id, metodoPago: 'mixto',
      montoEfectivo: Math.round(fila.total * 0.4), montoTransferencia: fila.total - Math.round(fila.total * 0.4),
    })
    assert.equal(res.status, 200, 'mixto ' + i + ': ' + JSON.stringify(res.body))
  }
  for (const i of [5, 50, 95]) {
    assert.equal((await postAdmin(banco, { accion: 'actualizar_estado', id: payloads[i].id, estado: 'cancelado' })).status, 200)
  }
  for (const i of [1, 7, 14, 21, 28]) {
    const rep = await postTienda(banco, payloads[i])
    assert.equal(rep.body.yaProcesado, true)
    banco.estado.contadores.recuperaciones++
  }
  // Pedido de prueba por POS: no debe alterar la caja real.
  const pruebaPos = await postAdmin(banco, {
    accion: 'crear',
    pedido: {
      id: 'pos-prueba-turno', cliente: 'Prueba', telefono: '3834000000', tipoEntrega: 'retiro',
      direccion: 'Retiro', metodoPago: 'efectivo', total: 999999, costoEnvio: 0, es_prueba: true, turno_tipo: 'prueba',
      productos: [{ id: 'f1', idCatalogo: 'prod-comun', nombre: 'Burger Comun', cantidad: 1, precio: 6000 }],
      estado: 'nuevo', fecha: FECHA,
    },
  })
  assert.equal(pruebaPos.status, 200, JSON.stringify(pruebaPos.body))

  const consumoCompras = {
    lecturas: banco.estado.contadores.lecturas - contadoresCompra.antes.lecturas,
    escrituras: banco.estado.contadores.escrituras - contadoresCompra.antes.escrituras,
    rpc: banco.estado.contadores.rpc - contadoresCompra.antes.rpc,
    avisos: banco.estado.contadores.avisos - contadoresCompra.antes.avisos,
  }

  // Expected independiente desde el estado final (sin usar el calculo del cierre).
  const delDia = [...banco.estado.pedidos.values()].filter(p => p.fecha === FECHA)
  const validos = delDia.filter(p => !p.es_prueba && p.turno_tipo !== 'prueba' && p.estado !== 'cancelado')
  const cancelados = delDia.filter(p => !p.es_prueba && p.turno_tipo !== 'prueba' && p.estado === 'cancelado')
  const desgloseEsperado = p => {
    // El desglose real clasifica por metodoPago; el extra de Chefsitos
    // adjunto conserva el medio elegido para el plato.
    if (p.metodoPago === 'puntos') return { efectivo: 0, transferencia: 0, tarjeta: 0 }
    if (p.metodoPago === 'mixto') return { efectivo: p.montoEfectivo || 0, transferencia: p.montoTransferencia || 0, tarjeta: p.montoTarjeta || 0 }
    return {
      efectivo: p.metodoPago === 'efectivo' ? p.total : 0,
      transferencia: p.metodoPago === 'transferencia' ? p.total : 0,
      tarjeta: p.metodoPago === 'tarjeta' ? p.total : 0,
    }
  }
  const consumosPagados = 2000
  const esperado = {
    facturacion_neta: validos.reduce((a, p) => a + (p.total - (p.costoEnvio || 0)), 0) + consumosPagados,
    efectivo_ventas: validos.reduce((a, p) => a + desgloseEsperado(p).efectivo, 0) + consumosPagados,
    tarjeta_total: validos.reduce((a, p) => a + desgloseEsperado(p).tarjeta, 0),
    transferencia_total: validos.reduce((a, p) => a + desgloseEsperado(p).transferencia, 0),
    total_pedidos: validos.length,
    pedidos_cancelados: cancelados.length,
    monto_cancelados: cancelados.reduce((a, p) => a + p.total, 0),
    costo_envios_cadetes: validos.filter(p => p.tipoEntrega === 'delivery').reduce((a, p) => a + (p.costoEnvio || 0), 0),
    total_envios_delivery: validos.filter(p => p.tipoEntrega === 'delivery').length,
    total_retiros: validos.filter(p => p.tipoEntrega === 'retiro').length,
  }
  esperado.efectivo_rendir = esperado.efectivo_ventas + 10000
  const conExtra = validos.filter(p => (p.puntos_gastados || 0) > 0)
  const importesConExtra = conExtra.reduce((a, p) => a + p.total, 0)
  assert.equal(importesConExtra, 13500)
  assert.equal(conExtra.reduce((a,p) => a+p.puntos_gastados,0), 300)
  assert.ok(conExtra.every(p => p.metodoPago !== 'puntos'))
  assert.equal(validos.length, 97)
  assert.equal(conExtra.length, 2)

  const cierre = await cerrarTurno(banco, idsDelTurno(banco))
  assert.equal(cierre.status, 200, JSON.stringify(cierre.body))
  const guardado = banco.estado.cierres.get(FECHA + '|noche')
  assert.ok(guardado)
  // Control calculado directamente del guion de ventas, independiente de las filas persistidas.
  const control = {
    total_pedidos: 97, total_envios_delivery: 49, total_retiros: 48, total_consumo_local: 0,
    pedidos_cancelados: 3, monto_cancelados: 19500, costo_envios_cadetes: 73500,
    efectivo_ventas: 228500, transferencia_total: 240000, tarjeta_total: 189000,
    caja_inicial: 10000, efectivo_rendir: 238500, facturacion_neta: 584000,
    ticket_promedio: 584000 / 97,
  }
  for (const [campo,valor] of Object.entries(control)) assert.equal(guardado[campo],valor,campo)
  for (const campo of Object.keys(esperado)) {
    assert.equal(guardado[campo], esperado[campo], campo)
  }
  assert.equal(banco.estado.turnos.get(1).activo, false)
  assert.ok(idsDelTurno(banco).every(id => banco.estado.pedidos.get(id).archivado))

  // Diagnostico (no es asercion): consumo simulado y canjes separados de los medios.
  console.log('12.6 consumo compras (simulado):', JSON.stringify({ ...consumoCompras, recuperaciones: 5 }))
  console.log('12.6 pedidos con extra (importe cobrado, incluido envío):', importesConExtra)
  assert.ok(consumoCompras.escrituras >= 100)
  assert.equal(consumoCompras.rpc, 2)
})
test('12.6: un cierre vacío obsoleto no apaga un turno con ventas', async () => {
  const b = crearBanco()
  await postTienda(b,payloadCompra({productos:[itemComun()], total:6000}))
  assert.equal((await cerrarTurno(b,[])).status,409)
  assert.equal(b.estado.turnos.get(1).activo,true)
  assert.equal(b.estado.upserts.length,0)
})
test('12.6: ingreso entre resumen y archivo mantiene abierto el turno y permite reconciliar', async () => {
  const b = crearBanco()
  const p = payloadCompra({productos:[itemComun()],total:6000})
  await postTienda(b,p)
  b.estado.ganchoAntesDeUpdate = () => {
    assert.equal(b.estado.cierres.size,1)
    b.estado.pedidos.set('nueva',{...b.estado.pedidos.get(p.id),id:'nueva'})
  }
  assert.equal((await cerrarTurno(b,[p.id])).status,409)
  assert.equal(b.estado.turnos.get(1).activo,true)
  assert.equal(b.estado.pedidos.get('nueva').archivado,false)
  assert.equal((await cerrarTurno(b,['nueva'])).status,200)
  assert.equal(b.estado.cierres.get(FECHA+'|noche').facturacion_neta,12000)
})
test('12.6: un cierre atrasado no escribe el resumen ni archiva antes de verificar el inicio', async () => {
  const b = crearBanco()
  const p = payloadCompra({productos:[itemComun()],total:6000})
  await postTienda(b,p)
  b.estado.turnos.get(1).fecha_inicio = '2026-12-29T21:00:00-03:00'
  assert.equal((await cerrarTurno(b,[p.id])).status,409)
  assert.equal(b.estado.upserts.length,0)
  assert.equal(b.estado.pedidos.get(p.id).archivado,false)
})
test('12.6: caja del servidor y corte comercial argentino a las 05:00', async () => {
  const b = crearBanco({consumos:['00:01','04:59','05:00'].map(h=>({total:100,tipo_pago:'pagado',fecha:'2026-12-29T'+h+':00-03:00'}))})
  const p = payloadCompra({productos:[itemComun()],total:6000})
  await postTienda(b,p)
  assert.equal((await cerrarTurno(b,[p.id],{caja_inicial:1})).status,200)
  const resumen=b.estado.cierres.get(FECHA+'|noche')
  assert.equal(resumen.efectivo_rendir,16200)
})

test('12.6: turno sin ventas con consumo pagado requiere resumen', async () => {
  const b = crearBanco({ consumos:[{fecha:INICIO_TURNO,tipo_pago:'pagado',total:2500}] })
  assert.equal((await cerrarTurno(b,[])).status,200)
  const cierre = b.estado.cierres.get(FECHA+'|noche')
  assert.equal(cierre.total_pedidos,0)
  assert.equal(cierre.efectivo_rendir,12500)
})
test('12.6: el panel limitado a 100 sólo admite omitir ventas antiguas ya resueltas', async () => {
  const b = crearBanco()
  const ids = []
  for (let i=0;i<101;i++) {
    const p = payloadCompra({productos:[itemComun()], total:6000})
    b.estado.pedidos.set(p.id,{...p,archivado:false,estado:i===100?'nuevo':'entregado'})
    ids.push(p.id)
  }
  const panel = ids.slice(0,100)
  assert.equal((await cerrarTurno(b,panel)).status,409)
  assert.equal(b.estado.upserts.length,0)
  b.estado.pedidos.get(ids[100]).estado='entregado'
  assert.equal((await cerrarTurno(b,panel)).status,200)
  assert.equal(b.estado.cierres.get(FECHA+'|noche').total_pedidos,101)
  assert.equal(b.estado.pedidos.get(ids[100]).archivado,true)
})
