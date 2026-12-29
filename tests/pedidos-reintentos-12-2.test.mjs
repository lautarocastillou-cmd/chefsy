import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as promoFlash from '../lib/promo-flash.ts'
import * as puntosPin from '../lib/puntos-pin.ts'
import * as pedidoCompra from '../lib/pedido-compra.ts'
import * as auditoriaNoche from '../lib/auditoria-noche.ts'

const requireReal = createRequire(import.meta.url)

test('12.2: recuperar con la carta reabierta no crea una venta ausente', async () => {
  const db = crearDbFake({ productos: productosComun })
  const ruta = await cargarRuta({ db })
  const pedido = pedidoBase({ extra: { origen: 'carta' } })
  const recuperar = { ...pedido, soloRecuperar: true }
  assert.equal((await postPedido(ruta, recuperar)).status, 404)
  assert.equal(db.estado.escrituras, 0)
  assert.equal((await postPedido(ruta, pedido)).status, 200)
  db.estado.cartaHabilitada = false
  assert.equal((await postPedido(ruta, recuperar)).body.yaProcesado, true)
  assert.equal(db.estado.escrituras, 1)
})

test('12.2: dos recargas consecutivas conservan el importe aceptado hasta completar', () => {
  const datos = new Map()
  const storage = { getItem: k => datos.get(k), setItem: (k, v) => datos.set(k, v), removeItem: k => datos.delete(k) }
  const precio = { token: 'rq1-aceptada', total: 7500, costoEnvio: 1500 }
  const nuevo = pedidoCompra.prepararIntentoCompra(null, 'firma', () => 'venta', null, precio)
  pedidoCompra.guardarIntentoPersistido(storage, 'test', nuevo)
  for (let i = 0; i < 2; i++) {
    const previo = pedidoCompra.leerIntentoPersistido(storage, 'test')
    const intento = pedidoCompra.prepararIntentoCompra(previo, 'firma', () => assert.fail('No generar otro ID'), null)
    assert.deepEqual(intento, nuevo)
    pedidoCompra.guardarIntentoPersistido(storage, 'test', intento)
  }
  const distinto = pedidoCompra.prepararIntentoCompra(nuevo, 'otro', () => 'nueva', null)
  assert.equal(distinto.id, 'nueva')
  assert.equal(distinto.aceptacion, undefined)
})

test('12.2: el teléfono predeterminado del mostrador admite repetición', async () => {
  const db = crearDbFake()
  const ruta = cargarRutaAdmin({ db })
  const pedido = pedidoAdmin({ extra: { telefono: 'Sin especificar' } })
  assert.equal((await postAdmin(ruta, pedido)).status, 200)
  assert.equal((await postAdmin(ruta, pedido)).body.idempotente, true)
  assert.equal(db.estado.inserts.length, 1)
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
      if (id in deps) return deps[id]
      if (id.startsWith('node:')) return requireReal(id)
      throw new Error('Dependencia no simulada: ' + id)
    },
    ...Object.values(entorno),
  )
  return modulo
}

// Fake determinista: simula la carrera entre la lectura previa y el INSERT.
// - cegarLecturas: las próximas N lecturas de pedido por ID devuelven null
//   (como si la otra solicitud todavía no hubiera confirmado el alta).
// - errorLecturas: las próximas N lecturas devuelven error.
// - insertErrorUnico: el próximo INSERT devuelve ese error tal cual.
// - El INSERT real respeta la PK: si el ID ya existe, devuelve 23505.
function crearDbFake({ productos = [], socio = null } = {}) {
  const estado = {
    pedidos: new Map(),
    inserts: [],
    rpcs: [],
    lecturas: 0,
    escrituras: 0,
    debitos: 0,
    avisos: 0,
    cartaHabilitada: true,
    cegarLecturas: 0,
    errorLecturas: 0,
    insertErrorUnico: null,
    rpcError23505Veces: 0,
  }

  function ejecutarLectura(ctx) {
    if (ctx.tabla === 'pedidos') {
      if (ctx.options?.count === 'exact' && ctx.options?.head) return { data: null, error: null, count: 0 }
      const filtroId = ctx.filtros.find(f => f[0] === 'eq' && f[1] === 'id')
      if (!filtroId) return { data: null, error: null }
      if (estado.errorLecturas > 0) {
        estado.errorLecturas--
        return { data: null, error: { message: 'fallo de lectura simulado', code: 'XX000' } }
      }
      if (estado.cegarLecturas > 0) {
        estado.cegarLecturas--
        return { data: null, error: null }
      }
      return { data: estado.pedidos.get(filtroId[2]) ?? null, error: null }
    }
    if (ctx.tabla === 'turnos') return { data: { activo: true, tipo_turno: 'noche' }, error: null }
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
        return Promise.resolve().then(() => {
          estado.escrituras++
          if (estado.insertErrorUnico) {
            const error = estado.insertErrorUnico
            estado.insertErrorUnico = null
            return { data: null, error }
          }
          if (tabla === 'pedidos' && estado.pedidos.has(payload.id)) {
            return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "pedidos_pkey"' } }
          }
          estado.inserts.push(payload)
          if (tabla === 'pedidos') estado.pedidos.set(payload.id, { ...payload })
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
          if (ctx.tabla === 'pedidos' && estado.barrera) return estado.barrera(r)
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
      assert.equal(nombre, 'club_pedido_carta')
      if (estado.rpcError23505Veces > 0) {
        estado.rpcError23505Veces--
        return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "pedidos_pkey"' } }
      }
      const datos = args.datos
      const existente = estado.pedidos.get(datos.id)
      if (!existente) {
        estado.debitos++
        const lineaExtra = {
          id: 'canje-extra-' + datos.id,
          nombre: 'Papas extra · para Burger Común (Chefsitos)',
          cantidad: 1,
          precio: 0,
          idCatalogo: args.premio,
          canjeClub: true,
          posicionPlato: args.indice,
        }
        estado.pedidos.set(datos.id, { ...datos, productos: [...datos.productos, lineaExtra], puntos_gastados: args.precio_pts })
        estado.inserts.push({ ...datos })
        return { data: { nombre: lineaExtra.nombre, puntos: args.precio_pts, repetido: false }, error: null }
      }
      return { data: { nombre: existente.productos.at(-1).nombre, puntos: existente.puntos_gastados, repetido: true }, error: null }
    },
  }
  return { supabase, estado }
}

async function cargarRuta({ db, socio = null } = {}) {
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
      obtenerEstadoPromoFlashServidor: async () => null,
      verificarYAutoDesactivarPromoFlashServidor: async () => null,
    },
    '@/lib/carta-pedidos-bloqueo': { obtenerCartaPedidosHabilitados: async () => db.estado.cartaHabilitada },
    '@/lib/auth-cliente-server': { obtenerSesionCliente: async () => null },
    '@/lib/puntos-combos-servidor': { marcarItemsSinChefsitos: async items => items },
    '@/lib/chefsitos-acceso': { nuevoNavegador: () => ({ huella: 'huella-test' }), socioActual: async () => socio },
    '@/lib/puntos-pin': puntosPin,
    '@/lib/puntos-servidor': { traducirErrorPuntos: error => ({ mensaje: error?.message || 'No pudimos confirmar el canje.' }) },
    '@/lib/pedido-compra': pedidoCompra,
    '@/lib/pedidos-broadcast': { notificarCambioPedido: async () => {} },
  }
  return cargar('app/api/tienda/pedido/route.ts', deps)
}

function pedidoBase({ extra = {} } = {}) {
  return {
    id: 'pedido-carrera-1',
    cliente: 'Cliente Prueba',
    telefono: '3834123456',
    tipoEntrega: 'retiro',
    direccion: 'Retiro por el local',
    costoEnvio: 0,
    productos: [{ id: 'fila-1', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 6000 }],
    total: 6000,
    metodoPago: 'efectivo',
    estado: 'nuevo',
    ...extra,
  }
}

async function postPedido(route, body) {
  const respuesta = await route.POST(new Request('http://localhost/api/tienda/pedido', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: respuesta.status, body: await respuesta.json() }
}

const productosComun = [{ id: 'prod-comun', nombre: 'Burger Común', precio: 6000, activo: true }]

test('12.2 reproducción: dos envíos concurrentes del mismo intento registran una sola venta y ambos reciben el comprobante', async () => {
  const db = crearDbFake({ productos: productosComun })
  const route = await cargarRuta({ db })
  const payload = pedidoBase()
  const primera = await postPedido(route, payload)
  assert.equal(primera.status, 200)
  assert.equal(db.estado.inserts.length, 1)

  // Carrera: la lectura previa de la segunda solicitud no ve la fila ganadora.
  db.estado.cegarLecturas = 1
  const segunda = await postPedido(route, payload)
  assert.equal(segunda.status, 200)
  assert.equal(segunda.body.ok, true)
  assert.equal(segunda.body.yaProcesado, true)
  assert.equal(segunda.body.total, 6000)
  assert.equal(segunda.body.costoEnvio, 0)
  assert.equal(db.estado.inserts.length, 1)
  assert.equal(db.estado.pedidos.size, 1)
})

test('12.2: misma ID con contenido distinto en carrera devuelve conflicto sin filtrar datos ni el error crudo', async () => {
  const db = crearDbFake({ productos: productosComun })
  const route = await cargarRuta({ db })
  const primera = await postPedido(route, pedidoBase())
  assert.equal(primera.status, 200)

  db.estado.cegarLecturas = 1
  const segunda = await postPedido(route, pedidoBase({
    extra: { cliente: 'Otra Persona', telefono: '3834999999' },
  }))
  assert.equal(segunda.status, 409)
  assert.equal(segunda.body.motivo, 'conflicto_pedido')
  assert.equal('total' in segunda.body, false)
  assert.equal('productos' in segunda.body, false)
  assert.doesNotMatch(segunda.body.error, /duplicate key/)
  assert.equal(db.estado.inserts.length, 1)
  assert.equal(db.estado.pedidos.size, 1)
})

test('12.2: un 23505 de otra restricción sin fila ganadora no se confunde con éxito idempotente', async () => {
  const db = crearDbFake({ productos: productosComun })
  const route = await cargarRuta({ db })
  db.estado.insertErrorUnico = { code: '23505', message: 'duplicate key value violates unique constraint "otra_restriccion_key"' }
  const res = await postPedido(route, pedidoBase())
  assert.equal(res.status, 500)
  assert.equal(res.body.ok ?? false, false)
  assert.doesNotMatch(res.body.error, /duplicate key/)
  assert.equal(db.estado.inserts.length, 0)
  assert.equal(db.estado.pedidos.size, 0)
})

test('12.2: una lectura fallida antes de insertar corta con 503 y cero altas', async () => {
  const db = crearDbFake({ productos: productosComun })
  const route = await cargarRuta({ db })
  db.estado.errorLecturas = 1
  const res = await postPedido(route, pedidoBase())
  assert.equal(res.status, 503)
  assert.equal(db.estado.inserts.length, 0)
  assert.equal(db.estado.pedidos.size, 0)
})

test('12.2: la repetición de un pedido de Carta ya registrado se recupera aunque la carta se deshabilite después', async () => {
  const db = crearDbFake({ productos: productosComun })
  const route = await cargarRuta({ db })
  const payload = pedidoBase({ extra: { origen: 'carta', id: 'carta-33333333-3333-4333-8333-333333333333' } })
  const primera = await postPedido(route, payload)
  assert.equal(primera.status, 200)
  assert.equal(db.estado.inserts.length, 1)

  db.estado.cartaHabilitada = false
  const repetida = await postPedido(route, payload)
  assert.equal(repetida.status, 200)
  assert.equal(repetida.body.yaProcesado, true)
  assert.equal(repetida.body.total, 6000)
  assert.equal(db.estado.inserts.length, 1)

  // Un pedido NUEVO con la carta deshabilitada sigue bloqueado.
  const nueva = await postPedido(route, pedidoBase({
    extra: { origen: 'carta', id: 'carta-44444444-4444-4444-8444-444444444444' },
  }))
  assert.equal(nueva.status, 403)
  assert.equal(db.estado.inserts.length, 1)
})

test('12.2: el extra de Chefsitos en carrera con 23505 de la RPC recupera el comprobante con un solo débito', async () => {
  const db = crearDbFake({ productos: productosComun })
  const socio = { telefono: '3834123456', version: 'v1' }
  const route = await cargarRuta({ db, socio })
  const payload = pedidoBase({
    extra: {
      origen: 'carta',
      id: 'carta-55555555-5555-4555-8555-555555555555',
      extraClub: { id: 'extra:papas', puntos: 120, indice: 0, pin: '1234' },
    },
  })
  const primera = await postPedido(route, payload)
  assert.equal(primera.status, 200)
  assert.equal(db.estado.debitos, 1)

  db.estado.cegarLecturas = 1
  db.estado.rpcError23505Veces = 1
  const segunda = await postPedido(route, payload)
  assert.equal(segunda.status, 200)
  assert.equal(segunda.body.yaProcesado, true)
  assert.equal(segunda.body.recompensa.repetido, true)
  assert.equal(db.estado.debitos, 1)
  assert.equal(db.estado.pedidos.size, 1)
})

test('12.2: la persistencia del intento guarda sólo id, huella y aceptación de precio (nunca PIN ni sesión)', () => {
  const datos = new Map()
  const almacenamiento = {
    getItem: k => datos.get(k) ?? null,
    setItem: (k, v) => datos.set(k, v),
    removeItem: k => datos.delete(k),
  }
  const huella = pedidoCompra.huellaIntentoPedido('firma-de-prueba')
  assert.equal(typeof huella, 'string')
  assert.equal(huella, pedidoCompra.huellaIntentoPedido('firma-de-prueba'))
  assert.notEqual(huella, pedidoCompra.huellaIntentoPedido('otra-firma'))

  pedidoCompra.guardarIntentoPersistido(almacenamiento, 'clave-intento', {
    id: 'pedido-x',
    huella,
    aceptacion: { token: 'rq1-token', total: 7500, costoEnvio: 1500 },
    pin: '9876',
    access_token: 'secreto-de-sesion',
  })
  const crudo = datos.get('clave-intento')
  assert.doesNotMatch(crudo, /9876/)
  assert.doesNotMatch(crudo, /secreto-de-sesion/)

  const leido = pedidoCompra.leerIntentoPersistido(almacenamiento, 'clave-intento')
  assert.deepEqual(leido, {
    id: 'pedido-x',
    huella,
    aceptacion: { token: 'rq1-token', total: 7500, costoEnvio: 1500 },
  })

  pedidoCompra.limpiarIntentoPersistido(almacenamiento, 'clave-intento')
  assert.equal(pedidoCompra.leerIntentoPersistido(almacenamiento, 'clave-intento'), null)

  datos.set('clave-rota', '{json inválido')
  assert.equal(pedidoCompra.leerIntentoPersistido(almacenamiento, 'clave-rota'), null)
  datos.set('clave-rota', JSON.stringify({ id: 42, huella }))
  assert.equal(pedidoCompra.leerIntentoPersistido(almacenamiento, 'clave-rota'), null)

  const almacenamientoRoto = {
    getItem: () => { throw new Error('bloqueado') },
    setItem: () => { throw new Error('bloqueado') },
    removeItem: () => { throw new Error('bloqueado') },
  }
  assert.equal(pedidoCompra.leerIntentoPersistido(almacenamientoRoto, 'k'), null)
  pedidoCompra.guardarIntentoPersistido(almacenamientoRoto, 'k', { id: 'p', huella })
  pedidoCompra.limpiarIntentoPersistido(almacenamientoRoto, 'k')
})

test('12.2: la equivalencia administrativa compara datos estables y excluye estado y marcas de tiempo', () => {
  const persistido = {
    id: 'admin-1',
    cliente: 'Cliente Mostrador',
    telefono: '3834123456',
    tipoEntrega: 'mostrador',
    metodoPago: 'efectivo',
    total: 6000,
    costoEnvio: 0,
    estado: 'listo',
    created_at: '2026-12-28T20:00:00.000Z',
    productos: [{ id: 'fila-efimera', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 6000 }],
  }
  const reintento = {
    id: 'admin-1',
    cliente: 'Cliente Mostrador',
    telefono: '+54 9 383 412-3456',
    tipoEntrega: 'mostrador',
    metodoPago: 'EFECTIVO',
    total: 6000,
    costoEnvio: 0,
    estado: 'nuevo',
    productos: [{ id: 'otra-fila-efimera', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 6000 }],
  }
  assert.equal(pedidoCompra.repeticionAdminEquivalente(persistido, reintento), true)
  assert.equal(pedidoCompra.repeticionAdminEquivalente(persistido, { ...reintento, total: 7000 }), false)
  assert.equal(pedidoCompra.repeticionAdminEquivalente(persistido, {
    ...reintento,
    productos: [{ ...reintento.productos[0], cantidad: 2 }],
  }), false)
  assert.equal(pedidoCompra.repeticionAdminEquivalente({ ...persistido, estado: 'cancelado' }, reintento), false)
})

function cargarRutaAdmin({ db }) {
  const deps = {
    'next/server': {
      NextResponse: Object.assign(
        class extends Response {},
        { json: (body, init = {}) => new Response(JSON.stringify(body), { status: init.status ?? 200, headers: { 'content-type': 'application/json', ...(init.headers || {}) } }) },
      ),
    },
    '@/lib/supabase-admin': { obtenerSupabaseAdmin: () => db.supabase },
    '@/lib/cache-servidor': { invalidarCache: () => {} },
    '@/lib/auth-server': { obtenerSesion: async () => ({ rol: 'admin', usuario: 'test' }) },
    '@/lib/pedidos-broadcast': { notificarCambioPedido: async () => { db.estado.avisos++ } },
    '@/lib/webpush': { enviarNotificacionCadete: async () => {} },
    '@/lib/stock-motor': { registrarVentaKardex: async () => {}, restituirVentaKardex: async () => {} },
    '@/lib/tiempo': { obtenerFechaNegocio: () => '2026-12-28' },
    '@/lib/promo-flash': { contarUnidadesPromoFlashEnItems: () => 0 },
    '@/lib/promo-flash-servidor': { verificarYAutoDesactivarPromoFlashServidor: async () => null },
    '@/lib/pagos-desglose': { desglosarPagoPedido: () => ({}), resolverMontosPago: auditoriaNoche.resolverMontosPago },
    '@/lib/http-etag': { coincideIfNoneMatch: () => false, crearEtag: () => 'etag-test' },
    '@/lib/puntos-combos-servidor': { marcarItemsSinChefsitos: async items => items },
    '@/lib/motor-clientes': { aplicarCorreccion: p => p, relacionAgenda: () => null },
    '@/lib/consumo': { unirConsultas: (...consultas) => consultas[0] },
    '@/lib/pedido-compra': pedidoCompra,
  }
  return cargar('app/api/admin/pedidos/route.ts', deps)
}

async function postAdmin(route, pedido) {
  const respuesta = await route.POST(new Request('http://localhost/api/admin/pedidos', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ accion: 'crear', pedido }),
  }))
  return { status: respuesta.status, body: await respuesta.json() }
}

function pedidoAdmin({ extra = {} } = {}) {
  return {
    id: 'admin-1',
    cliente: 'Cliente Mostrador',
    telefono: '3834123456',
    tipoEntrega: 'mostrador',
    metodoPago: 'efectivo',
    total: 6000,
    costoEnvio: 0,
    productos: [{ id: 'fila-1', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 6000 }],
    ...extra,
  }
}

// Ambas solicitudes leen la ausencia de la fila antes de permitir la primera escritura.
function sincronizarDosLecturas(db) {
  const esperas = []
  db.estado.barrera = resultado => new Promise(resolve => {
    esperas.push(() => resolve(resultado))
    if (esperas.length === 2) {
      db.estado.barrera = null
      esperas.forEach(liberar => liberar())
    }
  })
}

test('12.2: dos POST públicos en paralelo, un insert efectivo y un comprobante recuperado', async () => {
  const db = crearDbFake({ productos: productosComun })
  const ruta = await cargarRuta({ db })
  sincronizarDosLecturas(db)
  const respuestas = await Promise.all([postPedido(ruta, pedidoBase()), postPedido(ruta, pedidoBase())])
  assert.deepEqual(respuestas.map(r => r.status), [200, 200])
  assert.equal(respuestas.filter(r => r.body.yaProcesado).length, 1)
  assert.equal(db.estado.escrituras, 2)
  assert.equal(db.estado.inserts.length, 1)
})

test('12.2: dos altas POS en paralelo y otra repetición emiten un único aviso', async () => {
  const db = crearDbFake()
  const ruta = cargarRutaAdmin({ db })
  sincronizarDosLecturas(db)
  const respuestas = await Promise.all([postAdmin(ruta, pedidoAdmin()), postAdmin(ruta, pedidoAdmin())])
  assert.deepEqual(respuestas.map(r => r.status), [200, 200])
  assert.equal((await postAdmin(ruta, pedidoAdmin())).body.idempotente, true)
  assert.equal(db.estado.inserts.length, 1)
  assert.equal(db.estado.avisos, 1)
})

test('12.2: POS detecta cambios de notas, destino, importes por medio y precios compensados', async () => {
  const db = crearDbFake()
  const ruta = cargarRutaAdmin({ db })
  const item = pedidoAdmin().productos[0]
  const pedido = pedidoAdmin({ extra: { tipoEntrega: 'delivery', direccion: 'A', observaciones: 'Sin sal',
    metodoPago: 'mixto', montoEfectivo: 3000, montoTarjeta: 3000,
    productos: [{ ...item, precio: 4000 }, { ...item, nombre: 'Papas', precio: 2000 }] } })
  assert.equal((await postAdmin(ruta, pedido)).status, 200)
  for (const cambio of [{ observaciones: 'Con sal' }, { direccion: 'B' },
    { montoEfectivo: 1000, montoTarjeta: 5000 }, { productos: pedido.productos.map(p => ({ ...p, precio: 3000 })) }]) {
    assert.equal((await postAdmin(ruta, { ...pedido, ...cambio })).status, 409)
  }
})

test('12.2: RPC que devuelve repetido en paralelo sólo confirma el detalle realmente guardado', async () => {
  for (const diferente of [true, false]) {
    const db = crearDbFake({ productos: productosComun })
    const ruta = await cargarRuta({ db, socio: { telefono: '3834123456', version: 'v1' } })
    const pedido = pedidoBase({ extra: { origen: 'carta', id: 'carta-55555555-5555-4555-8555-555555555555',
      extraClub: { id: 'extra:papas', puntos: 120, indice: 0, pin: '1234' } } })
    sincronizarDosLecturas(db)
    const respuestas = await Promise.all([postPedido(ruta, pedido),
      postPedido(ruta, diferente ? { ...pedido, observaciones: 'Otro pedido' } : pedido)])
    assert.equal(db.estado.debitos, 1)
    assert.deepEqual(respuestas.map(r => r.status).sort(), diferente ? [200, 409] : [200, 200])
    assert.equal(respuestas.filter(r => r.body.yaProcesado).length, diferente ? 0 : 1)
  }
})

test('12.2: el alta administrativa repetida equivalente es idempotente y la distinta devuelve conflicto', async () => {
  const db = crearDbFake({ productos: productosComun })
  const route = cargarRutaAdmin({ db })
  const primera = await postAdmin(route, pedidoAdmin())
  assert.equal(primera.status, 200)
  assert.equal(db.estado.inserts.length, 1)

  const repetida = await postAdmin(route, pedidoAdmin())
  assert.equal(repetida.status, 200)
  assert.equal(repetida.body.idempotente, true)
  assert.equal(db.estado.inserts.length, 1)

  const distinta = await postAdmin(route, pedidoAdmin({ extra: { total: 7000 } }))
  assert.equal(distinta.status, 409)
  assert.equal(distinta.body.motivo, 'conflicto_pedido')
  assert.equal(db.estado.inserts.length, 1)
  assert.equal(db.estado.pedidos.size, 1)
})

test('12.2: el alta administrativa en carrera con otro 23505 no se declara éxito si no hay fila equivalente', async () => {
  const db = crearDbFake({ productos: productosComun })
  const route = cargarRutaAdmin({ db })
  db.estado.insertErrorUnico = { code: '23505', message: 'duplicate key value violates unique constraint "otra_restriccion_key"' }
  const res = await postAdmin(route, pedidoAdmin())
  assert.notEqual(res.body.idempotente, true)
  assert.equal(db.estado.inserts.length, 0)
})
