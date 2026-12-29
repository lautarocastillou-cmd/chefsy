import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as promoFlash from '../lib/promo-flash.ts'
import * as puntosPin from '../lib/puntos-pin.ts'

const requireReal = createRequire(import.meta.url)

test('12.1: aceptar sólo envío exige token vigente aunque la UI ya envíe los importes nuevos', async () => {
  const db = crearDbFake({ productos: [{ id: 'prod-burger-cheese', nombre: 'Burger Cheese', precio: 6000, activo: true }] })
  const ruta = await cargarRuta({ db, promo: { ...promoVencida, disponible: true, restantes: 8 } })
  const original = pedidoPromo({ extra: { distanciaKm: 3 } })
  const { body: { recotizacion: r } } = await postPedido(ruta, original)
  const actualizado = { ...original, total: r.total, costoEnvio: r.costoEnvio }
  const respuesta = await postPedido(ruta, { ...actualizado, aceptacionPrecio: { token: 'anterior', total: r.total } })
  assert.equal(respuesta.status, 409)
  assert.equal(db.estado.escrituras, 0)
  assert.equal((await postPedido(ruta, { ...actualizado, aceptacionPrecio: { token: r.token, total: r.total } })).status, 200)
})

test('12.1: reintento con otro pin de entrega o total diferente no recupera comprobante', async () => {
  const db = crearDbFake({ productos: [{ id: 'prod-burger-cheese', nombre: 'Burger Cheese', precio: 6000, activo: true }] })
  const ruta = await cargarRuta({ db, promo: { ...promoVencida, disponible: true, restantes: 8 } })
  const pedido = pedidoPromo({ extra: { coordenadas: { latitud: -28.46, longitud: -65.77 } } })
  assert.equal((await postPedido(ruta, pedido)).status, 200)
  for (const cambio of [{ coordenadas: { latitud: -28.47, longitud: -65.77 } }, { total: 6501 }]) {
    const res = await postPedido(ruta, { ...pedido, ...cambio })
    assert.equal(res.status, 409)
    assert.equal(res.body.motivo, 'conflicto_pedido')
    assert.equal('total' in res.body, false)
  }
  assert.equal(db.estado.escrituras, 1)
})

test('12.1: una recotización incompleta o incoherente no abre el diálogo', () => {
  const { esRespuestaRecotizacion } = cargar('lib/confirmacion-compra.ts')
  const r = { token: 'abc', total: 7500, subtotal: 6000, costoEnvio: 1500, totalAnterior: 6500, cambios: [] }
  for (const cambio of [{ cambios: undefined }, { cambios: [null] }, { subtotal: 1 }, { total: null }]) {
    assert.equal(esRespuestaRecotizacion({ motivo: 'recotizacion', recotizacion: { ...r, ...cambio } }), false)
  }
})

test('12.1: un comprobante con otro plato de igual ID o importes nulos no confirma', () => {
  const { validarComprobantePedido } = cargar('lib/confirmacion-compra.ts')
  const p = pedidoPromo()
  const recibo = { ...p, ok: true, subtotal: 5000 }
  assert.equal(validarComprobantePedido({ ...recibo, productos: [{ ...p.productos[0], nombre: 'Otra preparación' }] }, p), false)
  assert.equal(validarComprobantePedido({ ...recibo, total: 5000, costoEnvio: null }, { id: p.id }), false)
})

test('12.1: una promo activa conserva el recargo del plato personalizado', async () => {
  const db = crearDbFake({ productos: [{ id: 'prod-burger-cheese', nombre: 'Burger Cheese', precio: 6000, activo: true }] })
  const ruta = await cargarRuta({ db, promo: { ...promoVencida, disponible: true, restantes: 8 } })
  const pedido = pedidoPromo({ total: 6900 })
  pedido.productos[0].precio = 5400
  pedido.productos[0].nombre += ' (+ extra queso)'
  const res = await postPedido(ruta, pedido)
  assert.equal(res.status, 200)
  assert.equal(res.body.total, 6900)
})

function cargar(ruta, deps = {}, entorno = {}) {
  const codigo = readFileSync(new URL('../' + ruta, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(codigo, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  })
  const modulo = {}
  new Function('exports', 'require', ...Object.keys(entorno), outputText)(
    modulo,
    id => {
      if (id === './pedido-compra') return cargar('lib/pedido-compra.ts')
      if (id in deps) return deps[id]
      if (id.startsWith('node:')) return requireReal(id)
      throw new Error('Dependencia no simulada: ' + id)
    },
    ...Object.values(entorno),
  )
  return modulo
}

function crearDbFake({ productos = [], turno = { activo: true, tipo_turno: 'noche' }, pedidos = {}, insertHandler, rpcHandler } = {}) {
  const estado = {
    pedidos: new Map(Object.entries(pedidos)),
    inserts: [],
    rpcs: [],
    lecturas: 0,
    escrituras: 0,
  }

  const ejecutarLectura = ctx => {
    if (ctx.tabla === 'pedidos') {
      if (ctx.options?.count === 'exact' && ctx.options?.head) {
        return { data: null, error: null, count: 0 }
      }
      const filtroId = ctx.filtros.find(f => f[0] === 'eq' && f[1] === 'id')
      const fila = filtroId ? estado.pedidos.get(filtroId[2]) : null
      return { data: fila ?? null, error: null }
    }
    if (ctx.tabla === 'turnos') return { data: turno, error: null }
    if (ctx.tabla === 'productos') {
      const filtroIn = ctx.filtros.find(f => f[0] === 'in' && f[1] === 'id')
      const ids = filtroIn ? filtroIn[2] : []
      return { data: productos.filter(p => ids.includes(p.id)), error: null }
    }
    if (ctx.tabla === 'configuracion_tienda') return { data: { promo_popup: { activo: true } }, error: null }
    return { data: null, error: null }
  }

  function builder(tabla) {
    const ctx = { tabla, accion: 'select', columnas: '', filtros: [], options: {}, payload: null }
    const api = {
      select(columnas, options = {}) { ctx.accion = 'select'; ctx.columnas = columnas; ctx.options = options; return api },
      insert(payload) {
        ctx.accion = 'insert'
        ctx.payload = payload
        return Promise.resolve().then(async () => {
          estado.escrituras++
          if (insertHandler) return insertHandler(payload, estado, tabla)
          if (tabla === 'pedidos') {
            estado.inserts.push(payload)
            estado.pedidos.set(payload.id, { ...payload, productos: payload.productos })
          }
          return { data: null, error: null }
        })
      },
      eq(col, val) { ctx.filtros.push(['eq', col, val]); return api },
      in(col, vals) { ctx.filtros.push(['in', col, vals]); return api },
      not(col, op, val) { ctx.filtros.push(['not', col, op, val]); return api },
      maybeSingle() {
        return Promise.resolve().then(() => {
          estado.lecturas++
          const r = ejecutarLectura(ctx)
          return { data: r.data ?? null, error: r.error ?? null }
        })
      },
      single() {
        return Promise.resolve().then(() => {
          estado.lecturas++
          return ejecutarLectura(ctx)
        })
      },
      then(resolve, reject) {
        return Promise.resolve().then(() => {
          estado.lecturas++
          return ejecutarLectura(ctx)
        }).then(resolve, reject)
      },
    }
    return api
  }

  const supabase = {
    from(tabla) { return builder(tabla) },
    async rpc(nombre, args) {
      estado.rpcs.push({ nombre, args })
      if (rpcHandler) return rpcHandler(nombre, args, estado)
      return { data: null, error: null }
    },
  }
  return { supabase, estado }
}

async function cargarRuta({ db, promo = null, socio = null } = {}) {
  let pedidoCompra = null
  try { pedidoCompra = await import('../lib/pedido-compra.ts') } catch { /* aún sin módulo en la reproducción */ }
  const deps = {
    'next/server': {
      NextResponse: {
        json: (body, init = {}) => new Response(JSON.stringify(body), {
          status: init.status ?? 200,
          headers: { 'content-type': 'application/json', ...(init.headers || {}) },
        }),
      },
    },
    '@/lib/supabase-admin': { obtenerSupabaseAdmin: () => db.supabase },
    '@/lib/tiempo': { obtenerEstadoHorarioLocal: () => ({ abierto: true, motivo: 'abierto', mensaje: '' }) },
    '@/lib/ubicacion': {
      calcularCostoEnvio: km => (km <= 1 ? 1500 : km <= 3 ? 2500 : 6000),
      resolverDireccionHumana: async d => d,
      esEnlaceOCoordenadas: () => false,
      calcularDistanciaKm: () => 1,
      UBICACION_LOCAL: { latitud: -28.46, longitud: -65.77 },
    },
    '@/lib/rate-limit': {
      obtenerIpCliente: () => '127.0.0.1',
      verificarRateLimit: () => ({ permitido: true, segundosParaReset: 0 }),
    },
    '@/lib/promo-flash': promoFlash,
    '@/lib/promo-flash-servidor': {
      obtenerEstadoPromoFlashServidor: async () => promo,
      verificarYAutoDesactivarPromoFlashServidor: async () => promo,
    },
    '@/lib/carta-pedidos-bloqueo': { obtenerCartaPedidosHabilitados: async () => true },
    '@/lib/auth-cliente-server': { obtenerSesionCliente: async () => null },
    '@/lib/puntos-combos-servidor': { marcarItemsSinChefsitos: async items => items },
    '@/lib/chefsitos-acceso': { nuevoNavegador: () => ({ huella: 'huella-test' }), socioActual: async () => socio },
    '@/lib/puntos-pin': puntosPin,
    '@/lib/puntos-servidor': { traducirErrorPuntos: error => ({ mensaje: error?.message || 'No pudimos confirmar el canje.' }) },
  }
  if (pedidoCompra) deps['@/lib/pedido-compra'] = pedidoCompra
  deps['@/lib/pedidos-broadcast'] = { notificarCambioPedido: async () => {} }
  return cargar('app/api/tienda/pedido/route.ts', deps)
}

function pedidoPromo({ total = 6500, extra = {} } = {}) {
  return {
    id: 'carta-11111111-1111-4111-8111-111111111111',
    cliente: 'Cliente Prueba',
    telefono: '3834123456',
    tipoEntrega: 'delivery',
    direccion: 'Av. Belgrano 123',
    distanciaKm: 1,
    coordenadas: { latitud: -28.46, longitud: -65.77 },
    costoEnvio: 1500,
    productos: [{
      id: 'promo-fila-1',
      idCatalogo: 'prod-burger-cheese',
      nombre: 'Promo Burger Cheese ($5.000)',
      cantidad: 1,
      precio: 5000,
    }],
    total,
    metodoPago: 'efectivo',
    observaciones: 'Sin cebolla',
    origen: 'carta',
    estado: 'nuevo',
    ...extra,
  }
}

const promoVencida = {
  disponible: false,
  restantes: 0,
  config: { precioPromo: 5000, precioRegular: 8500, maxPorPedido: 3 },
}

async function postPedido(route, body) {
  const respuesta = await route.POST(new Request('http://localhost/api/tienda/pedido', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: respuesta.status, body: await respuesta.json() }
}

function cargarServicioPedidos(fetchImpl) {
  const compra = cargar('lib/confirmacion-compra.ts')
  const modulo = cargar('servicios/supabase/pedidos.ts', {
    '@/lib/confirmacion-compra': compra,
    '@/lib/pedidos-broadcast': { CANAL_PEDIDOS: 'chefsy-pedidos', crearClienteEscucha: () => null },
    '@/lib/aviso-pedidos': { esAvisoPedidosValido: () => true },
    '@supabase/supabase-js': {},
  }, { fetch: fetchImpl })
  return { modulo, compra }
}

test('12.1 reproducción: promo de $5.000 que pasa a $6.000 y envío $1.500 pide recotización antes de insertar', async () => {
  const db = crearDbFake({
    productos: [{ id: 'prod-burger-cheese', nombre: 'Burger Cheese', precio: 6000, activo: true }],
  })
  const route = await cargarRuta({ db, promo: promoVencida })
  const res = await postPedido(route, pedidoPromo())
  assert.equal(res.status, 409)
  assert.equal(res.body.motivo, 'recotizacion')
  assert.equal(res.body.recotizacion.total, 7500)
  assert.equal(res.body.recotizacion.subtotal, 6000)
  assert.equal(res.body.recotizacion.costoEnvio, 1500)
  assert.equal(res.body.recotizacion.totalAnterior, 6500)
  assert.equal(res.body.recotizacion.cambios[0].precioAnterior, 5000)
  assert.equal(res.body.recotizacion.cambios[0].precioNuevo, 6000)
  assert.equal(db.estado.inserts.length, 0)
  assert.equal(db.estado.escrituras, 0)
})

test('12.1: aceptar la recotización crea un solo pedido por $7.500 con detalle y envío coherentes', async () => {
  const db = crearDbFake({
    productos: [{ id: 'prod-burger-cheese', nombre: 'Burger Cheese', precio: 6000, activo: true }],
  })
  const route = await cargarRuta({ db, promo: promoVencida })
  const primera = await postPedido(route, pedidoPromo())
  const aceptado = {
    ...pedidoPromo(),
    total: primera.body.recotizacion.total,
    aceptacionPrecio: { token: primera.body.recotizacion.token, total: primera.body.recotizacion.total },
  }
  const res = await postPedido(route, aceptado)
  assert.equal(res.status, 200)
  assert.equal(res.body.ok, true)
  assert.equal(res.body.total, 7500)
  assert.equal(res.body.subtotal, 6000)
  assert.equal(res.body.costoEnvio, 1500)
  assert.equal(res.body.productos[0].precio, 6000)
  assert.equal(db.estado.inserts.length, 1)
  assert.equal(db.estado.inserts[0].total, 7500)
  assert.equal(db.estado.inserts[0].costoEnvio, 1500)
  assert.equal(db.estado.inserts[0].productos[0].precio, 6000)
  assert.equal('aceptacionPrecio' in db.estado.inserts[0], false)
  const { construirMensajePedidoWhatsApp } = cargar('lib/whatsapp-pedido.ts', {
    './utils': { formatearPrecio: n => '$' + n },
  })
  const texto = construirMensajePedidoWhatsApp({ ...aceptado, ...res.body, items: res.body.productos })
  assert.match(texto, /Subtotal: \$6000\nTotal: \$7500\n/)
  assert.match(texto, /Costo de envío - \$1500/)
})

test('12.1: rechazar una recotización deja cero altas y cero débitos', async () => {
  const db = crearDbFake({
    productos: [{ id: 'prod-burger-cheese', nombre: 'Burger Cheese', precio: 6000, activo: true }],
  })
  const route = await cargarRuta({ db, promo: promoVencida })
  const res = await postPedido(route, pedidoPromo())
  assert.equal(res.status, 409)
  assert.equal(res.body.motivo, 'recotizacion')
  assert.equal(db.estado.inserts.length, 0)
  assert.equal(db.estado.rpcs.length, 0)
  assert.equal(db.estado.escrituras, 0)
})

test('12.1: un segundo cambio de precio invalida la aceptación anterior y pide nueva confirmación', async () => {
  const productos = [{ id: 'prod-burger-cheese', nombre: 'Burger Cheese', precio: 6000, activo: true }]
  const db = crearDbFake({ productos })
  const route = await cargarRuta({ db, promo: promoVencida })
  const primera = await postPedido(route, pedidoPromo())
  const tokenViejo = primera.body.recotizacion.token
  productos[0].precio = 7000
  const segunda = await postPedido(route, {
    ...pedidoPromo(),
    total: 7500,
    aceptacionPrecio: { token: tokenViejo, total: 7500 },
  })
  assert.equal(segunda.status, 409)
  assert.equal(segunda.body.motivo, 'recotizacion')
  assert.equal(segunda.body.recotizacion.total, 8500)
  assert.notEqual(segunda.body.recotizacion.token, tokenViejo)
  assert.equal(db.estado.inserts.length, 0)
  const aceptada = await postPedido(route, {
    ...pedidoPromo(),
    total: segunda.body.recotizacion.total,
    aceptacionPrecio: { token: segunda.body.recotizacion.token, total: segunda.body.recotizacion.total },
  })
  assert.equal(aceptada.status, 200)
  assert.equal(aceptada.body.total, 8500)
  assert.equal(db.estado.inserts.length, 1)
})

test('12.1: se eliminó la tolerancia de $10 y se aplica redondeo entero único', async () => {
  const db = crearDbFake({
    productos: [{ id: 'prod-comun', nombre: 'Burger Común', precio: 6000, activo: true }],
  })
  const route = await cargarRuta({ db })
  const payload = {
    id: 'pedido-margen-1',
    cliente: 'Cliente Prueba',
    telefono: '3834123456',
    tipoEntrega: 'retiro',
    direccion: 'Retiro por el local',
    costoEnvio: 0,
    productos: [{ id: 'fila-1', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 6000 }],
    total: 5999,
    metodoPago: 'efectivo',
  }
  const res = await postPedido(route, payload)
  assert.equal(res.status, 409)
  assert.equal(res.body.recotizacion.total, 6000)
  assert.equal(db.estado.inserts.length, 0)
})

test('12.1: retiro y delivery conservan importes y aceptan cambio de envío', async () => {
  const db = crearDbFake({
    productos: [{ id: 'prod-comun', nombre: 'Burger Común', precio: 6000, activo: true }],
  })
  const route = await cargarRuta({ db })
  const retiro = {
    id: 'pedido-retiro-1',
    cliente: 'Cliente Prueba',
    telefono: '3834123456',
    tipoEntrega: 'retiro',
    direccion: 'Retiro por el local',
    costoEnvio: 0,
    productos: [{ id: 'fila-1', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 6000 }],
    total: 6000,
    metodoPago: 'efectivo',
  }
  const resRetiro = await postPedido(route, retiro)
  assert.equal(resRetiro.status, 200)
  assert.equal(resRetiro.body.total, 6000)
  assert.equal(resRetiro.body.costoEnvio, 0)
  assert.equal(db.estado.inserts.length, 1)

  const delivery = {
    ...pedidoPromo(),
    id: 'pedido-delivery-1',
    origen: undefined,
    productos: [{ id: 'fila-2', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 6000 }],
    distanciaKm: 3,
    costoEnvio: 1500,
    total: 7500,
  }
  const resDelivery = await postPedido(route, delivery)
  assert.equal(resDelivery.status, 409)
  assert.equal(resDelivery.body.recotizacion.total, 8500)
  assert.equal(resDelivery.body.recotizacion.costoEnvio, 2500)
  assert.equal(resDelivery.body.recotizacion.cambios.some(c => c.motivo === 'envio'), true)
  const aceptado = await postPedido(route, {
    ...delivery,
    total: 8500,
    aceptacionPrecio: { token: resDelivery.body.recotizacion.token, total: 8500 },
  })
  assert.equal(aceptado.status, 200)
  assert.equal(aceptado.body.total, 8500)
  assert.equal(aceptado.body.costoEnvio, 2500)
})

test('12.1: extra de Chefsitos registra un solo débito y su repetición recupera comprobante sin canjear de nuevo', async () => {
  let debitos = 0
  const db = crearDbFake({
    productos: [{ id: 'prod-comun', nombre: 'Burger Común', precio: 6000, activo: true }],
    rpcHandler: async (nombre, args, estado) => {
      assert.equal(nombre, 'club_pedido_carta')
      const datos = args.datos
      const existente = estado.pedidos.get(datos.id)
      if (!existente) {
        debitos++
        const lineaExtra = {
          id: 'canje-extra-' + datos.id,
          nombre: 'Papas extra · para Burger Común (Chefsitos)',
          cantidad: 1,
          precio: 0,
          idCatalogo: args.premio,
          canjeClub: true,
          posicionPlato: args.indice,
        }
        estado.pedidos.set(datos.id, {
          ...datos,
          productos: [...datos.productos, lineaExtra],
          puntos_gastados: args.precio_pts,
        })
        return { data: { nombre: lineaExtra.nombre, puntos: args.precio_pts, repetido: false }, error: null }
      }
      return { data: { nombre: existente.productos.at(-1).nombre, puntos: existente.puntos_gastados, repetido: true }, error: null }
    },
  })
  const route = await cargarRuta({
    db,
    socio: { telefono: '3834123456', version: 'v1' },
  })
  const payload = {
    id: 'carta-22222222-2222-4222-8222-222222222222',
    cliente: 'Cliente Prueba',
    telefono: '3834123456',
    tipoEntrega: 'retiro',
    direccion: 'Retiro por el local',
    costoEnvio: 0,
    productos: [{ id: 'fila-1', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 6000 }],
    total: 6000,
    metodoPago: 'efectivo',
    origen: 'carta',
    extraClub: { id: 'extra:papas', puntos: 120, indice: 0, pin: '1234' },
  }
  const res = await postPedido(route, payload)
  assert.equal(res.status, 200)
  assert.equal(res.body.total, 6000)
  assert.equal(res.body.productos.length, 1)
  assert.equal(res.body.recompensa.nombre, 'Papas extra · para Burger Común (Chefsitos)')
  assert.equal(debitos, 1)

  const repetida = await postPedido(route, {
    ...payload,
    productos: [{ ...payload.productos[0], id: 'otro-id-efimero' }],
  })
  assert.equal(repetida.status, 200)
  assert.equal(repetida.body.yaProcesado, true)
  assert.equal(repetida.body.total, 6000)
  assert.equal(repetida.body.recompensa.nombre, 'Papas extra · para Burger Común (Chefsitos)')
  assert.equal(repetida.body.recompensa.repetido, true)
  assert.equal(db.estado.rpcs.length, 1)
  assert.equal(debitos, 1)
})

test('12.1: la repetición válida recupera los importes persistidos sin otra alta ni revela datos con sólo el ID', async () => {
  const db = crearDbFake({
    productos: [{ id: 'prod-burger-cheese', nombre: 'Burger Cheese', precio: 6000, activo: true }],
  })
  const route = await cargarRuta({ db, promo: promoVencida })
  const primera = await postPedido(route, pedidoPromo())
  const aceptado = {
    ...pedidoPromo(),
    total: primera.body.recotizacion.total,
    aceptacionPrecio: { token: primera.body.recotizacion.token, total: primera.body.recotizacion.total },
  }
  const res = await postPedido(route, aceptado)
  assert.equal(res.status, 200)
  assert.equal(db.estado.inserts.length, 1)

  // Respuesta perdida: el reintento equivalente trae el comprobante persistido.
  const repetida = await postPedido(route, {
    ...aceptado,
    creado_en: 'otro-momento',
    hora: '23:59',
    productos: [{ ...aceptado.productos[0], id: 'fila-reintento' }],
  })
  assert.equal(repetida.status, 200)
  assert.equal(repetida.body.yaProcesado, true)
  assert.equal(repetida.body.total, 7500)
  assert.equal(repetida.body.subtotal, 6000)
  assert.equal(repetida.body.costoEnvio, 1500)
  assert.equal(repetida.body.productos[0].precio, 6000)
  assert.equal(db.estado.inserts.length, 1)

  // Conocer sólo el ID no debe devolver importes ni datos del pedido.
  const intruso = await postPedido(route, {
    ...aceptado,
    cliente: 'Otra Persona',
    telefono: '3834999999',
  })
  assert.equal(intruso.status, 409)
  assert.equal(intruso.body.motivo, 'conflicto_pedido')
  assert.equal('total' in intruso.body, false)
  assert.equal('productos' in intruso.body, false)
  assert.equal(db.estado.inserts.length, 1)
})

test('12.1: la confirmación de Tienda valida comprobante, expone recotización y conserva protecciones', async () => {
  let llamadas = 0
  let respuesta = Response.json({ ok: true, id: 'pedido-1', total: 7500, subtotal: 6000, costoEnvio: 1500,
    productos: [{ idCatalogo: 'prod-burger-cheese', nombre: 'Promo Burger Cheese ($5.000)', cantidad: 1, precio: 6000 }] })
  const { modulo: servicio, compra } = cargarServicioPedidos(async (url, opciones) => {
    llamadas++
    assert.equal(url, '/api/tienda/pedido')
    assert.equal(opciones.redirect, 'error')
    const body = JSON.parse(opciones.body)
    assert.equal(body.id, 'pedido-1')
    return respuesta
  })
  const payload = {
    id: 'pedido-1',
    total: 7500,
    costoEnvio: 1500,
    productos: [{ idCatalogo: 'prod-burger-cheese', nombre: 'Promo Burger Cheese ($5.000)', cantidad: 1, precio: 5000 }],
  }
  const comprobante = await servicio.insertarPedidoLocal(payload)
  assert.equal(comprobante.total, 7500)
  assert.equal(comprobante.productos[0].precio, 6000)
  const pedidoFinal = compra.construirPedidoConfirmado({ id: 'pedido-1', total: 6500, costoEnvio: 1500,
    productos: [{ id: 'fila-1', nombre: 'Promo Burger Cheese ($5.000)', cantidad: 1, precio: 5000 }] }, comprobante)
  assert.equal(pedidoFinal.total, 7500)
  assert.equal(pedidoFinal.productos[0].precio, 6000)

  // Una recotización se identifica para que la UI pida aceptación explícita.
  respuesta = Response.json({
    ok: false, motivo: 'recotizacion', error: 'El importe cambió',
    recotizacion: { token: 'rq1-token', total: 7500, subtotal: 6000, costoEnvio: 1500,
      totalAnterior: 6500, cambios: [{ nombre: 'Promo Burger Cheese ($5.000)', precioAnterior: 5000,
        precioNuevo: 6000, motivo: 'promo-no-disponible' }], mensaje: 'El importe cambió' },
  }, { status: 409 })
  await assert.rejects(
    servicio.insertarPedidoLocal(payload),
    error => error.codigo === 'RECOTIZACION' && error.recotizacion.token === 'rq1-token' && error.recotizacion.total === 7500
  )

  // Respuesta HTML, comprobante incompleto o detalle incoherente no confirman el pedido.
  for (const cuerpo of [
    '<html>Login</html>',
    { ok: true, id: 'pedido-1' },
    { ok: true, id: 'pedido-1', total: 7500, subtotal: 6000, costoEnvio: 1500,
      productos: [{ idCatalogo: 'prod-burger-cheese', nombre: 'Promo Burger Cheese ($5.000)', cantidad: 1, precio: 5500 }] },
    { ok: true, id: 'pedido-1', total: 7500, subtotal: 6000, costoEnvio: 1500,
      productos: [{ idCatalogo: 'otro-producto', nombre: 'Otro', cantidad: 1, precio: 6000 }] },
  ]) {
    respuesta = typeof cuerpo === 'string' ? new Response(cuerpo) : Response.json(cuerpo)
    await assert.rejects(servicio.insertarPedidoLocal(payload), /verificar el registro/)
  }
  assert.equal(llamadas, 6)

  // Aceptación y texto de WhatsApp coinciden con el comprobante guardado.
  const wa = cargar('lib/whatsapp-pedido.ts', { './utils': { formatearPrecio: valor => '$' + Math.round(valor).toLocaleString('es-AR') } })
  const mensaje = wa.construirMensajePedidoWhatsApp({
    cliente: 'Cliente Prueba',
    telefono: '3834123456',
    tipoEntrega: 'delivery',
    direccion: 'Av. Belgrano 123',
    items: comprobante.productos,
    costoEnvio: comprobante.costoEnvio,
    total: comprobante.total,
  })
  assert.match(mensaje, /Total: \$7\.500/)
  assert.match(mensaje, /\$6\.000/)
  assert.doesNotMatch(mensaje, /\$6\.500/)
  const enlace = wa.construirEnlaceWhatsAppPedido('5493834225445', mensaje)
  assert.equal(compra.alternativaWhatsApp(enlace).texto, mensaje)
})

test('12.1: una compra normal mantiene las mismas lecturas y una sola escritura', async () => {
  const db = crearDbFake({
    productos: [{ id: 'prod-comun', nombre: 'Burger Común', precio: 6000, activo: true }],
  })
  const route = await cargarRuta({ db })
  const res = await postPedido(route, {
    id: 'pedido-normal-1',
    cliente: 'Cliente Prueba',
    telefono: '3834123456',
    tipoEntrega: 'retiro',
    direccion: 'Retiro por el local',
    costoEnvio: 0,
    productos: [{ id: 'fila-1', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 6000 }],
    total: 6000,
    metodoPago: 'efectivo',
  })
  assert.equal(res.status, 200)
  assert.equal(db.estado.lecturas, 5)
  assert.equal(db.estado.escrituras, 1)
})

test('12.1: extra con recotización no canjea al rechazar y canjea una sola vez al aceptar', async () => {
  let debitos = 0
  const db = crearDbFake({
    productos: [{ id: 'prod-burger-cheese', nombre: 'Burger Cheese', precio: 6000, activo: true }],
    rpcHandler: async (nombre, args, estado) => {
      assert.equal(nombre, 'club_pedido_carta')
      debitos++
      const datos = args.datos
      const lineaExtra = {
        id: 'canje-extra-' + datos.id,
        nombre: 'Papas extra · para Promo Burger Cheese (Chefsitos)',
        cantidad: 1,
        precio: 0,
        idCatalogo: args.premio,
        canjeClub: true,
        posicionPlato: args.indice,
      }
      estado.pedidos.set(datos.id, {
        ...datos,
        productos: [...datos.productos, lineaExtra],
        puntos_gastados: args.precio_pts,
      })
      return { data: { nombre: lineaExtra.nombre, puntos: args.precio_pts, repetido: false }, error: null }
    },
  })
  const route = await cargarRuta({ db, promo: promoVencida, socio: { telefono: '3834123456', version: 'v1' } })
  const payload = {
    ...pedidoPromo(),
    extraClub: { id: 'extra:papas', puntos: 120, indice: 0, pin: '1234' },
  }
  const primera = await postPedido(route, payload)
  assert.equal(primera.status, 409)
  assert.equal(primera.body.motivo, 'recotizacion')
  assert.equal(debitos, 0)
  assert.equal(db.estado.rpcs.length, 0)
  assert.equal(db.estado.escrituras, 0)

  const aceptada = await postPedido(route, {
    ...payload,
    total: primera.body.recotizacion.total,
    aceptacionPrecio: { token: primera.body.recotizacion.token, total: primera.body.recotizacion.total },
  })
  assert.equal(aceptada.status, 200)
  assert.equal(aceptada.body.total, 7500)
  assert.equal(aceptada.body.productos[0].precio, 6000)
  assert.equal(debitos, 1)
  assert.equal(db.estado.rpcs.length, 1)
})

test('12.1: respuesta perdida tras insertar permite recuperar el comprobante sin repetir la venta', async () => {
  const db = crearDbFake({
    productos: [{ id: 'prod-comun', nombre: 'Burger Común', precio: 6000, activo: true }],
  })
  const route = await cargarRuta({ db })
  let llamadas = 0
  const { modulo: servicio, compra } = cargarServicioPedidos(async (url, opciones) => {
    llamadas++
    const { status, body } = await postPedido(route, JSON.parse(opciones.body))
    if (llamadas === 1) throw new Error('corte después de insertar')
    return Response.json(body, { status })
  })
  const payload = {
    id: 'pedido-perdido-1',
    cliente: 'Cliente Prueba',
    telefono: '3834123456',
    tipoEntrega: 'retiro',
    direccion: 'Retiro por el local',
    costoEnvio: 0,
    productos: [{ id: 'fila-1', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 6000 }],
    total: 6000,
    metodoPago: 'efectivo',
  }
  await assert.rejects(servicio.insertarPedidoLocal(payload), /corte después de insertar/)
  assert.equal(db.estado.inserts.length, 1)

  const comprobante = await servicio.insertarPedidoLocal(payload)
  assert.equal(comprobante.yaProcesado, true)
  assert.equal(comprobante.total, 6000)
  assert.equal(comprobante.costoEnvio, 0)
  assert.equal(db.estado.inserts.length, 1)
  assert.equal(llamadas, 2)

  // Un fallo al abrir/copiar WhatsApp no vuelve a vender: el mensaje se arma del comprobante guardado.
  const pedidoFinal = compra.construirPedidoConfirmado(payload, comprobante)
  assert.equal(pedidoFinal.total, 6000)
  assert.equal(pedidoFinal.productos[0].precio, 6000)
  assert.equal(llamadas, 2)
  assert.equal(db.estado.inserts.length, 1)
})

test('12.1: la repetición con teléfono corto de tienda recupera el comprobante persistido', async () => {
  const db = crearDbFake({
    productos: [{ id: 'prod-comun', nombre: 'Burger Común', precio: 6000, activo: true }],
  })
  const route = await cargarRuta({ db })
  const payload = {
    id: 'pedido-tel-corto-1',
    cliente: 'Cliente Prueba',
    telefono: '38341234',
    tipoEntrega: 'retiro',
    direccion: 'Retiro por el local',
    costoEnvio: 0,
    productos: [{ id: 'fila-1', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 6000 }],
    total: 6000,
    metodoPago: 'efectivo',
  }
  const res = await postPedido(route, payload)
  assert.equal(res.status, 200)
  const repetida = await postPedido(route, payload)
  assert.equal(repetida.status, 200)
  assert.equal(repetida.body.yaProcesado, true)
  assert.equal(repetida.body.total, 6000)
  assert.equal(db.estado.inserts.length, 1)
})

test('12.1: el pin estable admite dirección resuelta y teléfono local de Carta', async () => {
  const db = crearDbFake({ productos: [{ id: 'prod-burger-cheese', nombre: 'Burger Cheese', precio: 6000, activo: true }] })
  const ruta = await cargarRuta({ db, promo: { ...promoVencida, disponible: true, restantes: 8 } })
  const pedido = pedidoPromo({ extra: { telefono: '541234', coordenadas: { latitud: -28.46, longitud: -65.77 } } })
  assert.equal((await postPedido(ruta, pedido)).status, 200)
  const repetida = await postPedido(ruta, { ...pedido, direccion: 'Dirección resuelta' })
  assert.equal(repetida.status, 200)
  assert.equal(repetida.body.yaProcesado, true)
  assert.equal(db.estado.escrituras, 1)
})
