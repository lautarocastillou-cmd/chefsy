import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as promoFlash from '../lib/promo-flash.ts'
import * as puntosPin from '../lib/puntos-pin.ts'
import * as pedidoCompra from '../lib/pedido-compra.ts'
let campanaPedidos = null
try { campanaPedidos = await import('../lib/campana-pedidos.ts') } catch { /* aún sin módulo en la reproducción */ }
import * as avisoPedidos from '../lib/aviso-pedidos.ts'

const requireReal = createRequire(import.meta.url)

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

function crearDbFake({ productos = [], socio = null } = {}) {
  const estado = {
    pedidos: new Map(),
    inserts: [],
    rpcs: [],
    debitos: 0,
    avisos: [],
    avisosPublicados: 0,
    fallarAviso: false,
    presupuestoAgotado: false,
    cartaHabilitada: true,
    cegarLecturas: 0,
  }

  function ejecutarLectura(ctx) {
    if (ctx.tabla === 'pedidos') {
      if (ctx.options?.count === 'exact' && ctx.options?.head) return { data: null, error: null, count: 0 }
      const filtroId = ctx.filtros.find(f => f[0] === 'eq' && f[1] === 'id')
      if (!filtroId) return { data: null, error: null }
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
          const r = ejecutarLectura(ctx)
          return { data: r.data ?? null, error: r.error ?? null }
        })
      },
      single() {
        return Promise.resolve().then(() => ejecutarLectura(ctx))
      },
      then(resolve, reject) {
        return Promise.resolve().then(() => ejecutarLectura(ctx)).then(resolve, reject)
      },
    }
    return api
  }

  const supabase = {
    from(tabla) { return builder(tabla) },
    async rpc(nombre, args) {
      estado.rpcs.push({ nombre, args })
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

async function cargarRuta({ db, socio = null, after = tarea => { void tarea() } } = {}) {
  const deps = {
    'next/server': {
      after,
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
    '@/lib/pedidos-broadcast': {
      notificarCambioPedido: async (id, tipo) => {
        db.estado.avisos.push({ id, tipo, momento: Date.now() })
        if (db.estado.espera) await db.estado.espera
        if (db.estado.fallarAviso) throw new Error('realtime caído simulado')
        if (!db.estado.presupuestoAgotado) db.estado.avisosPublicados++
      },
    },
  }
  return cargar('app/api/tienda/pedido/route.ts', deps)
}

const productosComun = [{ id: 'prod-comun', nombre: 'Burger Común', precio: 6000, activo: true }]

test('12.3: un broadcast pendiente no demora la compra y after conserva el único intento', async () => {
  const db = crearDbFake({ productos: productosComun })
  let liberar
  db.estado.espera = new Promise(resolve => { liberar = resolve })
  const tareas = []
  const ruta = await cargarRuta({ db, after: tarea => tareas.push(tarea) })
  try {
    const respuesta = await postPedido(ruta, pedidoBase())
    assert.equal(respuesta.status, 200)
    assert.equal(tareas.length, 1)
    assert.equal(db.estado.avisos.length, 1)
    assert.equal(db.estado.avisosPublicados, 0)
  } finally { liberar() }
  await tareas[0]()
  assert.equal(db.estado.avisosPublicados, 1)
  assert.equal(db.estado.avisos.length, 1)
})

test('12.3: si after rechaza el registro se espera el mismo aviso', async () => {
  const db = crearDbFake({ productos: productosComun })
  const ruta = await cargarRuta({ db, after: () => { throw new Error('sin contexto') } })
  assert.equal((await postPedido(ruta, pedidoBase())).status, 200)
  assert.equal(db.estado.avisosPublicados, 1)
})

test('12.3: carga inicial silenciosa y primera venta tras panel vacío', () => {
  const { detectarAltasPanel } = campanaPedidos
  const pedidos = [{ id: 'a' }, { id: 'b' }]
  assert.deepEqual(detectarAltasPanel(null, pedidos), [])
  assert.deepEqual(detectarAltasPanel([], pedidos), pedidos)
  assert.deepEqual(detectarAltasPanel(pedidos, pedidos), [])
  assert.deepEqual(detectarAltasPanel([pedidos[0]], pedidos), [pedidos[1]])
})

test('12.3: dos pestañas serializan todo el registro de campanas y toleran candado rechazado', async () => {
  const datos = new Map()
  let dentro = false
  let cola = Promise.resolve()
  let reclamos = 0
  const locks = { request(nombre, fn) {
    assert.equal(nombre, 'chefsy_campanas_v1')
    cola = cola.then(() => {
      dentro = true
      try { reclamos++; fn() } finally { dentro = false }
    })
    return cola
  } }
  const storage = {
    getItem(k) { assert.ok(dentro); return datos.get(k) ?? null },
    setItem(k, v) { assert.ok(dentro); datos.set(k, v) },
  }
  let sonidos = 0
  const sonar = () => { sonidos++ }
  await Promise.all(['a', 'a', 'b', 'b'].map(id => campanaPedidos.sonarCampanaPedido(id, sonar, storage, locks)))
  assert.equal(reclamos, 4)
  assert.equal(sonidos, 2)
  await campanaPedidos.sonarCampanaPedido('c', sonar, null, { request: async () => { throw new Error('denegado') } })
  assert.equal(sonidos, 3)
})

function pedidoBase({ extra = {} } = {}) {
  return {
    id: 'pedido-123-1',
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

test('12.3 reproducción: el alta pública de Tienda avisa al panel una sola vez en la misma solicitud', async () => {
  const db = crearDbFake({ productos: productosComun })
  const route = await cargarRuta({ db })
  const antes = Date.now()
  const res = await postPedido(route, pedidoBase())
  assert.equal(res.status, 200)
  const despues = Date.now()
  assert.equal(db.estado.avisos.length, 1)
  assert.equal(db.estado.avisos[0].id, 'pedido-123-1')
  assert.equal(db.estado.avisos[0].tipo, 'insert')
  assert.ok(db.estado.avisos[0].momento >= antes && db.estado.avisos[0].momento <= despues)
})

test('12.3: el alta de Carta y el alta con extra avisan una vez; las repeticiones no avisan de nuevo', async () => {
  const db = crearDbFake({ productos: productosComun })
  const socio = { telefono: '3834123456', version: 'v1' }
  const route = await cargarRuta({ db, socio })

  const carta = pedidoBase({ extra: { origen: 'carta', id: 'carta-66666666-6666-4666-8666-666666666666' } })
  assert.equal((await postPedido(route, carta)).status, 200)
  assert.equal(db.estado.avisos.length, 1)

  const repetida = await postPedido(route, carta)
  assert.equal(repetida.status, 200)
  assert.equal(repetida.body.yaProcesado, true)
  assert.equal(db.estado.avisos.length, 1)

  const conExtra = pedidoBase({
    extra: {
      origen: 'carta',
      id: 'carta-77777777-7777-4777-8777-777777777777',
      extraClub: { id: 'extra:papas', puntos: 120, indice: 0, pin: '1234' },
    },
  })
  assert.equal((await postPedido(route, conExtra)).status, 200)
  assert.equal(db.estado.avisos.length, 2)
  assert.equal(db.estado.debitos, 1)

  // Repetición del canje: la RPC responde repetido y no hay aviso nuevo.
  const repetidaExtra = await postPedido(route, conExtra)
  assert.equal(repetidaExtra.status, 200)
  assert.equal(db.estado.avisos.length, 2)
  assert.equal(db.estado.debitos, 1)
})

test('12.3: una recuperación de carrera y una recotización no emiten avisos nuevos', async () => {
  const db = crearDbFake({ productos: productosComun })
  const route = await cargarRuta({ db })
  const payload = pedidoBase()
  assert.equal((await postPedido(route, payload)).status, 200)
  assert.equal(db.estado.avisos.length, 1)

  db.estado.cegarLecturas = 1
  const recuperada = await postPedido(route, payload)
  assert.equal(recuperada.status, 200)
  assert.equal(recuperada.body.yaProcesado, true)
  assert.equal(db.estado.avisos.length, 1)

  const recotizada = await postPedido(route, pedidoBase({ extra: { id: 'pedido-123-recot', total: 5999 } }))
  assert.equal(recotizada.status, 409)
  assert.equal(db.estado.avisos.length, 1)
})

test('12.3: diez pedidos simultáneos generan diez altas y diez avisos, uno por pedido', async () => {
  const db = crearDbFake({ productos: productosComun })
  const route = await cargarRuta({ db })
  const payloads = Array.from({ length: 10 }, (_, i) => pedidoBase({ extra: { id: `pedido-123-${i}` } }))
  const resultados = await Promise.all(payloads.map(p => postPedido(route, p)))
  assert.ok(resultados.every(r => r.status === 200))
  assert.equal(db.estado.inserts.length, 10)
  assert.equal(db.estado.pedidos.size, 10)
  assert.equal(db.estado.avisos.length, 10)
  assert.equal(new Set(db.estado.avisos.map(a => a.id)).size, 10)
})

test('12.3: si el emisor falla o el presupuesto está agotado, la compra igual queda registrada', async () => {
  const db = crearDbFake({ productos: productosComun })
  const route = await cargarRuta({ db })

  db.estado.fallarAviso = true
  const conFallo = await postPedido(route, pedidoBase())
  assert.equal(conFallo.status, 200)
  assert.equal(db.estado.avisos.length, 1)
  assert.equal(db.estado.pedidos.size, 1)

  db.estado.fallarAviso = false
  db.estado.presupuestoAgotado = true
  const sinPresupuesto = await postPedido(route, pedidoBase({ extra: { id: 'pedido-123-2' } }))
  assert.equal(sinPresupuesto.status, 200)
  assert.equal(db.estado.avisos.length, 2)
  assert.equal(db.estado.avisosPublicados, 0)
  assert.equal(db.estado.pedidos.size, 2)
})

test('12.3: el aviso general no expone datos personales y el propio sólo lleva id y tipo', () => {
  const mensajes = avisoPedidos.mensajesCambioPedido('chefsy-pedidos', 'chefsy-rastreo-x', 'pedido-123-1', 'insert')
  assert.deepEqual(mensajes[0].payload, {})
  assert.deepEqual(mensajes[1].payload, { id: 'pedido-123-1', tipo: 'insert' })
  const todo = JSON.stringify(mensajes)
  assert.doesNotMatch(todo, /Cliente Prueba|3834123456|total/i)
})

test('12.3: la campana suena una sola vez por pedido entre pestañas del mismo navegador', () => {
  const datos = new Map()
  const almacenamiento = {
    getItem: k => datos.get(k) ?? null,
    setItem: (k, v) => datos.set(k, v),
    removeItem: k => datos.delete(k),
  }
  assert.equal(campanaPedidos.reclamarCampanaPedido('pedido-1', almacenamiento), true)
  assert.equal(campanaPedidos.reclamarCampanaPedido('pedido-1', almacenamiento), false)
  assert.equal(campanaPedidos.reclamarCampanaPedido('pedido-2', almacenamiento), true)

  const roto = {
    getItem: () => { throw new Error('bloqueado') },
    setItem: () => { throw new Error('bloqueado') },
    removeItem: () => { throw new Error('bloqueado') },
  }
  assert.equal(campanaPedidos.reclamarCampanaPedido('pedido-3', roto), true)
  datos.set([...datos.keys()][0], '{json inválido')
  assert.equal(campanaPedidos.reclamarCampanaPedido('pedido-4', almacenamiento), true)
})

test('12.3: el receptor del panel conserva reconexión, primer plano, respaldo y una sola suscripción compartida', () => {
  const hook = readFileSync(new URL('../hooks/usePedidosRealtime.ts', import.meta.url), 'utf8')
  assert.match(hook, /revalidateOnReconnect: true/)
  assert.match(hook, /revalidateOnFocus: true/)
  assert.match(hook, /refreshWhenHidden:false/)
  assert.match(hook, /refreshInterval: \(datos\) => datos\?\.length \? 45_000 : 90_000/)
  assert.match(hook, /compartirSenal\('chefsy:pedidos:aviso'/)
  assert.match(hook, /setTimeout\(\(\)=>\{timer=undefined;void mutate\(\)\},250\)/)
})
