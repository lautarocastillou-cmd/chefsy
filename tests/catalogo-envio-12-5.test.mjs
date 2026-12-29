import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as promoFlash from '../lib/promo-flash.ts'
import * as puntosPin from '../lib/puntos-pin.ts'
import * as pedidoCompra from '../lib/pedido-compra.ts'
const { coordenadasEnvioValidas, resolverDistanciaEnvioPedido } = pedidoCompra

const requireReal = createRequire(import.meta.url)
const LOCAL = { latitud: -28.462809031658047, longitud: -65.77850065400358 }

function cargar(ruta, deps = {}) {
  const codigo = readFileSync(new URL('../' + ruta, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(codigo, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  })
  const modulo = {}
  new Function('exports', 'require', outputText)(
    modulo,
    id => {
      if (id in deps) return deps[id]
      if (id.startsWith('node:')) return requireReal(id)
      throw new Error('Dependencia no simulada: ' + id)
    },
  )
  return modulo
}

function crearDbFake({ productos = [], modificadores = [], blobProductos = null, blobModificadores = null, turno = { activo: true, tipo_turno: 'noche' }, pedidos = {} } = {}) {
  const estado = { pedidos: new Map(Object.entries(pedidos)), inserts: [], rpcs: [], lecturas: 0, escrituras: 0, lecturasPorTabla: {} }
  const contar = tabla => { estado.lecturas++; estado.lecturasPorTabla[tabla] = (estado.lecturasPorTabla[tabla] || 0) + 1 }
  const ejecutarLectura = ctx => {
    if (ctx.tabla === 'pedidos') {
      if (ctx.options?.count === 'exact' && ctx.options?.head) return { data: null, error: null, count: 0 }
      const f = ctx.filtros.find(f => f[0] === 'eq' && f[1] === 'id')
      return { data: (f ? estado.pedidos.get(f[2]) : null) ?? null, error: null }
    }
    if (ctx.tabla === 'turnos') return { data: turno, error: null }
    if (ctx.tabla === 'productos') {
      const f = ctx.filtros.find(f => f[0] === 'in' && f[1] === 'id')
      const ids = f ? f[2] : []
      return { data: productos.filter(p => ids.includes(p.id)), error: null }
    }
    if (ctx.tabla === 'modificadores') {
      const f = ctx.filtros.find(f => f[0] === 'in' && f[1] === 'id')
      const ids = f ? f[2] : []
      return { data: modificadores.filter(m => ids.includes(m.id)), error: null }
    }
    if (ctx.tabla === 'catalogo') {
      if (blobProductos === null && blobModificadores === null) return { data: null, error: null }
      const data = {}
      if (blobProductos !== null) data.productos = blobProductos
      if (blobModificadores !== null) data.modificadores = blobModificadores
      return { data, error: null }
    }
    if (ctx.tabla === 'configuracion_tienda') return { data: { promo_popup: { activo: true } }, error: null }
    return { data: null, error: null }
  }
  function builder(tabla) {
    const ctx = { tabla, accion: 'select', columnas: '', filtros: [], options: {}, payload: null }
    const api = {
      select(columnas, options = {}) { ctx.columnas = columnas; ctx.options = options; return api },
      insert(payload) {
        return Promise.resolve().then(() => {
          estado.escrituras++
          if (tabla === 'pedidos') { estado.inserts.push(payload); estado.pedidos.set(payload.id, { ...payload }) }
          return { data: null, error: null }
        })
      },
      eq(col, val) { ctx.filtros.push(['eq', col, val]); return api },
      in(col, vals) { ctx.filtros.push(['in', col, vals]); return api },
      not() { return api },
      maybeSingle() { return Promise.resolve().then(() => { contar(tabla); const r = ejecutarLectura(ctx); return { data: r.data ?? null, error: r.error ?? null } }) },
      single() { return Promise.resolve().then(() => { contar(tabla); return ejecutarLectura(ctx) }) },
      then(resolve, reject) { return Promise.resolve().then(() => { contar(tabla); return ejecutarLectura(ctx) }).then(resolve, reject) },
    }
    return api
  }
  const supabase = {
    from(tabla) { return builder(tabla) },
    async rpc(nombre, args) { estado.rpcs.push({ nombre, args }); return { data: null, error: null } },
    auth: { getUser: async () => ({ data: { user: null } }) },
  }
  return { supabase, estado }
}

const bandas = km => km <= 1 ? 1500 : km <= 2 ? 2000 : km <= 3 ? 2500 : km <= 4 ? 3500 : km <= 5 ? 4000 : km <= 6 ? 4500 : km <= 7 ? 5000 : km <= 8 ? 5500 : 6000
function haversine(a, b) {
  const R = 6371, rad = Math.PI / 180
  const dLat = (b.latitud - a.latitud) * rad, dLon = (b.longitud - a.longitud) * rad
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitud * rad) * Math.cos(b.latitud * rad) * Math.sin(dLon / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s))
}

async function cargarRuta({ db, promo = null }) {
  const pedidoCompra = await import('../lib/pedido-compra.ts')
  const deps = {
    'next/server': {
      NextResponse: {
        json: (body, init = {}) => new Response(JSON.stringify(body), {
          status: init.status ?? 200,
          headers: { 'content-type': 'application/json', ...(init.headers || {}) },
        }),
      },
      after: async () => {},
    },
    '@/lib/supabase-admin': { obtenerSupabaseAdmin: () => db.supabase },
    '@/lib/tiempo': { obtenerEstadoHorarioLocal: () => ({ abierto: true, motivo: 'abierto', mensaje: '' }) },
    '@/lib/ubicacion': {
      calcularCostoEnvio: bandas,
      resolverDireccionHumana: async d => d,
      esEnlaceOCoordenadas: () => false,
      calcularDistanciaKm: haversine,
      UBICACION_LOCAL: LOCAL,
    },
    '@/lib/rate-limit': {
      obtenerIpCliente: () => '127.0.0.1',
      verificarRateLimit: () => ({ permitido: true, segundosParaReset: 0 }),
    },
    '@/lib/carta-digital-servidor': { obtenerConfiguracionCartaServidor: async () => ({
      zonasPedidoHabilitadas: true, hojas: [{ activa: true, id: 'h', zonasPedido: [
        { id: 'parcial', nombre: 'Plato de la carta' },
        { id: 'z', nombre: 'Burger', opciones: [{ id: 'doble', etiqueta: 'Doble', productoId: 'prod-comun', recargoPrecio: 800 }] },
      ] }],
    }) },
    '@/tipos/promo': await import('../tipos/promo.ts'),
    '@/lib/promo-flash': promoFlash,
    '@/lib/promo-flash-servidor': {
      obtenerEstadoPromoFlashServidor: async () => promo,
      verificarYAutoDesactivarPromoFlashServidor: async () => promo,
    },
    '@/lib/carta-pedidos-bloqueo': { obtenerCartaPedidosHabilitados: async () => true },
    '@/lib/auth-cliente-server': { obtenerSesionCliente: async () => null },
    '@/lib/puntos-combos-servidor': { marcarItemsSinChefsitos: async items => items },
    '@/lib/chefsitos-acceso': { nuevoNavegador: () => ({ huella: 'huella-test' }), socioActual: async () => null },
    '@/lib/puntos-pin': puntosPin,
    '@/lib/puntos-servidor': { traducirErrorPuntos: error => ({ mensaje: error?.message || 'No pudimos confirmar el canje.' }) },
    '@/lib/pedidos-broadcast': { notificarCambioPedido: async () => {} },
    '@/lib/pedido-compra': pedidoCompra,
  }
  return cargar('app/api/tienda/pedido/route.ts', deps)
}

async function postPedido(route, body) {
  const respuesta = await route.POST(new Request('http://localhost/api/tienda/pedido', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: respuesta.status, body: await respuesta.json() }
}

let seq = 0
function pedido({ productos, total, extra = {} } = {}) {
  seq++
  return {
    id: 'pedido-125-' + seq,
    cliente: 'Cliente Prueba',
    telefono: '3834123456',
    tipoEntrega: 'retiro',
    direccion: 'Retiro por el local',
    costoEnvio: 0,
    productos,
    total,
    metodoPago: 'efectivo',
    ...extra,
  }
}
const item = (extra = {}) => ({ id: 'fila-x', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 6000, ...extra })
const prodComun = (extra = {}) => ({ id: 'prod-comun', nombre: 'Burger Común', precio: 6000, activo: true, ...extra })

test('12.5 reproducción: tienda sin idCatalogo a $1 no se registra con precio del cliente', async () => {
  const db = crearDbFake({ productos: [prodComun()] })
  const route = await cargarRuta({ db })
  const res = await postPedido(route, pedido({
    productos: [{ id: 'fila-1', nombre: 'Burger Común', cantidad: 1, precio: 1 }],
    total: 1,
  }))
  assert.equal(res.status, 400)
  assert.equal(db.estado.inserts.length, 0)
})

test('12.5 reproducción: idCatalogo inexistente no se registra con precio recibido', async () => {
  const db = crearDbFake({ productos: [prodComun()] })
  const route = await cargarRuta({ db })
  const res = await postPedido(route, pedido({
    productos: [item({ idCatalogo: 'prod-fantasma', precio: 100 })],
    total: 100,
  }))
  assert.equal(res.status, 400)
  assert.match(res.body.error, /no está disponible|ya no está/i)
  assert.equal(db.estado.inserts.length, 0)
})

test('12.5: producto que sólo está en el blob legacy se cotiza desde el blob, no desde el cliente', async () => {
  const db = crearDbFake({
    productos: [],
    blobProductos: [{ id: 'prod-comun', nombre: 'Burger Común', precio: 6000, activo: true, stock: null, modificadores_ids: [] }],
  })
  const route = await cargarRuta({ db })
  const base = pedido({ productos: [item({ precio: 100 })], total: 100 })
  const recot = await postPedido(route, base)
  assert.equal(recot.status, 409)
  assert.equal(recot.body.recotizacion.total, 6000)
  const aceptada = await postPedido(route, {
    ...base, total: 6000,
    aceptacionPrecio: { token: recot.body.recotizacion.token, total: 6000 },
  })
  assert.equal(aceptada.status, 200)
  assert.equal(db.estado.inserts[0].productos[0].precio, 6000)
})

test('12.5: producto deshabilitado se rechaza (regresión)', async () => {
  const db = crearDbFake({ productos: [prodComun({ activo: false })] })
  const route = await cargarRuta({ db })
  const res = await postPedido(route, pedido({ productos: [item()], total: 6000 }))
  assert.equal(res.status, 400)
  assert.equal(db.estado.inserts.length, 0)
})

test('12.5 reproducción: producto con stock 0 se rechaza como agotado', async () => {
  const db = crearDbFake({ productos: [prodComun({ stock: 0 })] })
  const route = await cargarRuta({ db })
  const res = await postPedido(route, pedido({ productos: [item()], total: 6000 }))
  assert.equal(res.status, 400)
  assert.match(res.body.error, /agotado|sin stock|no está disponible/i)
  assert.equal(db.estado.inserts.length, 0)
})

test('12.5: precio cero del cliente se recotiza al precio de catálogo (regresión 12.1)', async () => {
  const db = crearDbFake({ productos: [prodComun()] })
  const route = await cargarRuta({ db })
  const res = await postPedido(route, pedido({ productos: [item({ precio: 0 })], total: 0 }))
  assert.equal(res.status, 409)
  assert.equal(res.body.motivo, 'recotizacion')
  assert.equal(res.body.recotizacion.total, 6000)
  assert.equal(db.estado.inserts.length, 0)
})

const modQueso = { id: 'mod-queso', nombre: 'Queso extra', precio_extra: 500 }
test('12.5 reproducción: adicional pagado declarado pero no cobrado se recotiza', async () => {
  const db = crearDbFake({
    productos: [prodComun({ modificadores_ids: ['mod-queso'] })],
    modificadores: [modQueso],
  })
  const route = await cargarRuta({ db })
  const res = await postPedido(route, pedido({
    productos: [item({ nombre: 'Burger Común (+ Queso extra)', modificadoresSeleccionadosIds: ['mod-queso'] })],
    total: 6000,
  }))
  assert.equal(res.status, 409)
  assert.equal(res.body.recotizacion.subtotal, 6500)
  assert.equal(db.estado.inserts.length, 0)
})

test('12.5 reproducción: precio inflado con adicionales falsos se recotiza al importe reconstruido', async () => {
  const db = crearDbFake({
    productos: [prodComun({ modificadores_ids: ['mod-queso'] })],
    modificadores: [modQueso],
  })
  const route = await cargarRuta({ db })
  const res = await postPedido(route, pedido({
    productos: [item({ precio: 9999, modificadoresSeleccionadosIds: ['mod-queso'] })],
    total: 9999,
  }))
  assert.equal(res.status, 409)
  assert.equal(res.body.recotizacion.total, 6500)
  assert.equal(db.estado.inserts.length, 0)
})

test('12.5 reproducción: modificador incompatible o inexistente se rechaza', async () => {
  const db = crearDbFake({
    productos: [prodComun({ modificadores_ids: ['mod-queso'] })],
    modificadores: [modQueso, { id: 'mod-ajeno', nombre: 'Ajeno', precio_extra: 300 }],
  })
  const route = await cargarRuta({ db })
  for (const ids of [['mod-ajeno'], ['mod-fantasma']]) {
    const res = await postPedido(route, pedido({
      productos: [item({ modificadoresSeleccionadosIds: ids })],
      total: 6300,
    }))
    assert.equal(res.status, 400, JSON.stringify(ids))
    assert.equal(db.estado.inserts.length, 0)
  }
})

test('12.5: origen carta por sí solo no autoriza precio libre', async () => {
  const db = crearDbFake({ productos: [prodComun()] })
  const route = await cargarRuta({ db })
  const res = await postPedido(route, pedido({
    productos: [{ id: 'zona-1-x', nombre: 'Plato de la carta', cantidad: 1, precio: 3000 }],
    total: 3000,
    extra: { origen: 'carta' },
  }))
  assert.equal(res.status, 400)
  assert.equal(db.estado.escrituras, 0)
})

test('12.5 reproducción: recargo de variante de carta no se pierde ni se inventa', async () => {
  const db = crearDbFake({ productos: [prodComun()] })
  const route = await cargarRuta({ db })
  const base = pedido({
    productos: [item({ nombre: 'Burger Común Doble', claveCarta: 'h:z:doble', precio: 6000, recargoPrecio: 800 })],
    total: 6000,
    extra: { origen: 'carta' },
  })
  const recot = await postPedido(route, base)
  assert.equal(recot.status, 409)
  assert.equal(recot.body.recotizacion.total, 6800)
  const aceptada = await postPedido(route, {
    ...base, total: 6800,
    aceptacionPrecio: { token: recot.body.recotizacion.token, total: 6800 },
  })
  assert.equal(aceptada.status, 200)
  assert.equal(db.estado.inserts[0].productos[0].precio, 6800)
})

test('12.5: cantidades fraccionarias o negativas se rechazan (regresión)', async () => {
  const db = crearDbFake({ productos: [prodComun()] })
  const route = await cargarRuta({ db })
  for (const cantidad of [1.5, -1, 0, 999]) {
    const res = await postPedido(route, pedido({
      productos: [item({ cantidad })],
      total: 6000,
    }))
    assert.equal(res.status, 400, String(cantidad))
  }
  assert.equal(db.estado.inserts.length, 0)
})

test('12.5 reproducción: delivery no prioriza una distanciaKm artificialmente baja sobre las coordenadas', async () => {
  const db = crearDbFake({ productos: [prodComun()] })
  const route = await cargarRuta({ db })
  const lejos = { latitud: LOCAL.latitud - 0.0372, longitud: LOCAL.longitud }
  const recta = haversine(LOCAL, lejos)
  assert.ok(recta > 4 && recta <= 5, String(recta))
  const res = await postPedido(route, pedido({
    productos: [item()],
    total: 6000 + 1500,
    extra: { tipoEntrega: 'delivery', direccion: 'Lejos 123', coordenadas: lejos, distanciaKm: 0.1, costoEnvio: 1500 },
  }))
  assert.equal(res.status, 409)
  assert.equal(res.body.recotizacion.costoEnvio, bandas(recta))
  assert.equal(db.estado.inserts.length, 0)
})

test('12.5 reproducción: delivery sin coordenadas no se registra sólo con distancia declarada', async () => {
  const db = crearDbFake({ productos: [prodComun()] })
  const route = await cargarRuta({ db })
  const res = await postPedido(route, pedido({
    productos: [item()],
    total: 7500,
    extra: { tipoEntrega: 'delivery', direccion: 'Sin pin 123', distanciaKm: 1, costoEnvio: 1500 },
  }))
  assert.equal(res.status, 400)
  assert.equal(db.estado.inserts.length, 0)
})

test('12.5 reproducción: coordenadas (0,0) o fuera de rango se rechazan en delivery', async () => {
  const db = crearDbFake({ productos: [prodComun()] })
  const route = await cargarRuta({ db })
  for (const coordenadas of [{ latitud: 0, longitud: 0 }, { latitud: 999, longitud: 0 }, { latitud: 'x', longitud: 0 }]) {
    const res = await postPedido(route, pedido({
      productos: [item()],
      total: 7500,
      extra: { tipoEntrega: 'delivery', direccion: 'X 123', coordenadas, costoEnvio: 1500 },
    }))
    assert.equal(res.status, 400, JSON.stringify(coordenadas))
  }
  assert.equal(db.estado.inserts.length, 0)
})

test('12.5: retiro con costo de envío declarado se recotiza a $0 (regresión)', async () => {
  const db = crearDbFake({ productos: [prodComun()] })
  const route = await cargarRuta({ db })
  const res = await postPedido(route, pedido({
    productos: [item()],
    total: 7500,
    extra: { costoEnvio: 1500 },
  }))
  assert.equal(res.status, 409)
  assert.equal(res.body.recotizacion.costoEnvio, 0)
  assert.equal(res.body.recotizacion.total, 6000)
})

test('12.5: el consumo no crece con la cantidad de productos (1, 5 y 20)', async () => {
  const lecturasPorCantidad = []
  for (const n of [1, 5, 20]) {
    const productosDb = Array.from({ length: n }, (_, i) => ({ id: 'prod-' + i, nombre: 'Prod ' + i, precio: 6000, activo: true }))
    const db = crearDbFake({ productos: productosDb })
    const route = await cargarRuta({ db })
    const res = await postPedido(route, pedido({
      productos: productosDb.map(p => ({ id: 'f-' + p.id, idCatalogo: p.id, nombre: p.nombre, cantidad: 1, precio: 6000 })),
      total: 6000 * n,
    }))
    assert.equal(res.status, 200, 'n=' + n)
    lecturasPorCantidad.push(db.estado.lecturas)
    assert.equal(db.estado.escrituras, 1)
  }
  assert.equal(new Set(lecturasPorCantidad).size, 1, JSON.stringify(lecturasPorCantidad))
})

test('12.5: promo flash activa conserva el recargo ya incluido en el precio (regresión 12.1)', async () => {
  const promo = { disponible: true, restantes: 8, config: { precioPromo: 5000, precioRegular: 8500, maxPorPedido: 3 } }
  const db = crearDbFake({
    productos: [{ id: 'prod-burger-cheese', nombre: 'Burger Cheese', precio: 6000, activo: true }],
  })
  const route = await cargarRuta({ db, promo })
  const res = await postPedido(route, pedido({
    productos: [{ id: 'f1', idCatalogo: 'prod-burger-cheese', nombre: 'Promo Burger Cheese ($5.000) (+ extra queso)', cantidad: 1, precio: 5400 }],
    total: 6900,
    extra: { origen: 'carta', tipoEntrega: 'delivery', direccion: 'Cerca 123', coordenadas: { ...LOCAL }, distanciaKm: 1, costoEnvio: 1500 },
  }))
  assert.equal(res.status, 200)
  assert.equal(res.body.total, 6900)
})

test('12.5: la repetición idempotente recupera el comprobante aunque el catálogo cambie después (regresión 12.2)', async () => {
  const productosDb = [prodComun()]
  const db = crearDbFake({ productos: productosDb })
  const route = await cargarRuta({ db })
  const envio = pedido({ productos: [item()], total: 6000 })
  const primero = await postPedido(route, envio)
  assert.equal(primero.status, 200)
  productosDb[0].precio = 9000
  productosDb[0].activo = false
  const repetido = await postPedido(route, envio)
  assert.equal(repetido.status, 200)
  assert.equal(repetido.body.yaProcesado, true)
  assert.equal(repetido.body.total, 6000)
  assert.equal(db.estado.inserts.length, 1)
})

test('12.5: helpers puros de envío validan coordenadas y acotan la distancia declarada', () => {
  assert.equal(typeof resolverDistanciaEnvioPedido, 'function')
  assert.equal(typeof coordenadasEnvioValidas, 'function')
  assert.equal(coordenadasEnvioValidas({ latitud: 0, longitud: 0 }), false)
  assert.equal(coordenadasEnvioValidas({ latitud: -28.46, longitud: -65.77 }), true)
  const lejos = { latitud: LOCAL.latitud - 0.0372, longitud: LOCAL.longitud }
  const res = resolverDistanciaEnvioPedido({
    tipoEntrega: 'delivery',
    coordenadas: lejos,
    distanciaKm: 0.1,
    ubicacionLocal: LOCAL,
  })
  assert.equal(res.ok, true)
  assert.ok(res.distanciaKm > 4)
  const sinPin = resolverDistanciaEnvioPedido({ tipoEntrega: 'delivery', distanciaKm: 1, ubicacionLocal: LOCAL })
  assert.equal(sinPin.ok, false)
  const retiro = resolverDistanciaEnvioPedido({ tipoEntrega: 'retiro', ubicacionLocal: LOCAL })
  assert.deepEqual(retiro, { ok: true, distanciaKm: 0 })
})

const flash = { disponible: true, restantes: 8, config: { precioPromo: 5000, precioRegular: 8500, maxPorPedido: 3, nombreProducto: 'Promo Burger Cheese' } }
for (const [caso, producto, linea] of [
  ['cantidad booleana', {}, { cantidad: true }],
  ['cantidad supera stock entre dos filas', { stock: 1 }, { id: 'otra' }],
  ['precio de catálogo ausente', { precio: null }, { precio: 0 }],
  ['adicional sin vínculo autorizado', {}, { precio: 6500, modificadoresSeleccionadosIds: ['mod-queso'] }],
  ['recargo libre sin variante', {}, { precio: 6123, recargoPrecio: 123 }],
  ['nombre de promo sobre otra hamburguesa', {}, { precio: 5000, nombre: 'Promo Burger Cheese' }],
  ['adicionales con formato inválido', {}, { modificadoresSeleccionadosIds: 'mod-queso' }],
]) {
  test('12.5 auditoría: no inserta ' + caso, async () => {
    const db = crearDbFake({ productos: [prodComun(producto)], modificadores: [modQueso] })
    const productos = [item(linea)]
    if (producto.stock) productos.push(item())
    const r = await postPedido(await cargarRuta({ db, promo: flash }), pedido({ productos, total: productos.reduce((a,p)=>a+p.precio,0) }))
    assert.ok([400,409].includes(r.status), String(r.status))
    assert.equal(db.estado.escrituras,0)
  })
}
test('12.5 auditoría: producto virtual legítimo de Promo Flash sin fila propia', async () => {
  const db = crearDbFake()
  const r = await postPedido(await cargarRuta({ db, promo: flash }), pedido({ productos: [item({idCatalogo: promoFlash.PROMO_FLASH_PRODUCTO_ID, nombre: flash.config.nombreProducto, precio: 5000})], total: 5000 }))
  assert.equal(r.status,200)
})
test('12.5 auditoría: ignorar recargo adulterado y recuperar la tarifa de la variante', async () => {
  const db = crearDbFake({ productos: [prodComun()] })
  const r = await postPedido(await cargarRuta({db}), pedido({ productos: [item({ nombre: 'Burger Común Doble', claveCarta:'h:z:doble', recargoPrecio: 1, precio:6001 })], total:6001, extra:{ origen:'carta' } }))
  assert.equal(r.status,409)
  assert.equal(r.body.recotizacion.total,6800)
})
test('12.5 auditoría: un pin distinto en la misma banda invalida la aceptación y se guarda la distancia corregida', async () => {
  const db = crearDbFake({ productos: [prodComun()] })
  const route = await cargarRuta({db})
  const base = pedido({ productos:[item()], total:6000, extra:{ tipoEntrega:'delivery', direccion:'Prueba', coordenadas:{...LOCAL,latitud:LOCAL.latitud+0.015}, distanciaKm:0.1 } })
  const r = await postPedido(route,base)
  const {total,token} = r.body.recotizacion
  const aceptado = {...base,total,aceptacionPrecio:{total,token}}
  assert.equal((await postPedido(route,{...aceptado,coordenadas:{...LOCAL,latitud:LOCAL.latitud+0.016}})).status,409)
  assert.equal((await postPedido(route,aceptado)).status,200)
  assert.ok(db.estado.inserts[0].distanciaKm>1.6)
})

test('12.5: un plato parcial sólo es válido con zona publicada, nombre exacto y precio pendiente', async () => {
  const db = crearDbFake({ productos: [prodComun()] })
  const route = await cargarRuta({ db })
  const parcial = {id:'p', nombre:'Plato de la carta', cantidad:1, claveCarta:'h:parcial', precio:0}
  for (const cambios of [{nombre:'Otro plato'}, {precio:1}, {claveCarta:'h:otra'}, {}]) {
    const linea = {...parcial,...cambios}
    const res = await postPedido(route,pedido({productos:[linea],total:linea.precio,extra:{origen:'carta'}}))
    assert.equal(res.status,Object.keys(cambios).length ? 400 : 200)
  }
  assert.equal(db.estado.escrituras,1)
})
test('12.5: una lectura compartida del respaldo para producto y adicional', async () => {
  const db = crearDbFake({blobProductos:[prodComun({modificadoresIds:['mod-queso']})],blobModificadores:[modQueso]})
  const r = await postPedido(await cargarRuta({db}), pedido({productos:[item({precio:6500,nombre:'Burger Común (+ Queso extra)',modificadoresSeleccionadosIds:['mod-queso']})],total:6500}))
  assert.equal(r.status,200)
  assert.equal(db.estado.lecturasPorTabla.catalogo,1)
})

test('12.5: pedido público no establece cobro, cadete ni turno de prueba', async () => {
  const db = crearDbFake({ productos:[prodComun()] })
  const r = await postPedido(await cargarRuta({db}),pedido({productos:[item()],total:6000,extra:{
    pago_confirmado:true, montoTransferencia:999, turno_tipo:'prueba', es_prueba:true, cadete_id:'ajeno',
  }}))
  assert.equal(r.status,200)
  const alta = db.estado.inserts[0]
  assert.equal(alta.pago_confirmado,false)
  assert.equal(alta.es_prueba,false)
  assert.equal(alta.turno_tipo,'noche')
  assert.equal(alta.cadete_id,undefined)
  assert.equal(alta.montoTransferencia,undefined)
})
test('12.5: bebida promocional sólo para producto elegible, sin duplicados ni regalo inventado', async () => {
  for (const [combo,ids,esperado] of [[false,['fanta'],200],[true,['fanta'],400],[false,['otra'],400],[false,['fanta','sprite'],400]]) {
    const db = crearDbFake({ productos:[prodComun({categoria_id:'patys',es_combo:combo})] })
    const linea = item({nombre:'Burger Común (+ Bebida de regalo: Fanta 375cc)',modificadoresSeleccionadosIds:ids.map(id=>'promo-regalo-'+id+'-375')})
    const r = await postPedido(await cargarRuta({db}),pedido({productos:[linea],total:6000}))
    assert.equal(r.status,esperado)
    assert.equal(db.estado.escrituras,esperado===200 ? 1 : 0)
  }
})
test('12.5: adicional escrito en la comanda sin selección cobrada no se inserta', async () => {
  const db = crearDbFake({ productos:[prodComun()] })
  const r = await postPedido(await cargarRuta({db}),pedido({productos:[item({nombre:'Burger Común (+ Queso extra)',modificadoresSeleccionadosIds:[]})],total:6000}))
  assert.equal(r.status,400)
  assert.equal(db.estado.escrituras,0)
})
test('12.5: 1, 5 o 20 productos con adicionales usan una única consulta de modificadores', async () => {
  for (const n of [1,5,20]) {
    const productos = Array.from({length:n},(_,i)=>prodComun({id:'prod-'+i,modificadores_ids:['mod-queso']}))
    const db = crearDbFake({ productos, modificadores:[modQueso] })
    const lineas = productos.map(p=>item({id:p.id,idCatalogo:p.id,nombre:'Burger Común (+ Queso extra)',modificadoresSeleccionadosIds:['mod-queso'],precio:6500}))
    const r = await postPedido(await cargarRuta({db}),pedido({productos:lineas,total:6500*n}))
    assert.equal(r.status,200)
    assert.equal(db.estado.lecturasPorTabla.modificadores,1)
    assert.equal(db.estado.lecturas,6)
    assert.equal(db.estado.escrituras,1)
  }
})
