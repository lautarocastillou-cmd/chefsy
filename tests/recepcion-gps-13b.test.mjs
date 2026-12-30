import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'

const requireReal = createRequire(import.meta.url)
process.env.CANAL_VIVO_SECRETO = 'secreto-de-prueba-13b'

// Reloj simulado: Date.now y new Date() avanzan solo cuando el banco avanza.
const RealDate = Date
let ahoraSim = 1700000000000
class DateSim extends RealDate {
  constructor(...args) { super(...(args.length ? args : [ahoraSim])) }
  static now() { return ahoraSim }
}
globalThis.Date = DateSim
const avanzar = (ms) => { ahoraSim += ms }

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

function crearBanco({ instancia = null, estadoCompartido = null } = {}) {
  const estado = estadoCompartido || {
    cadetes: new Map(),
    pedidos: new Map(),
    conteos: { lecturasCadete: 0, lecturasPedido: 0, lecturasViajes: 0, updatesCadete: 0, insertsCadete: 0, rpcTramo: 0, reservas: 0, rpcOtros: 0, broadcastsGps: [], broadcastsCadete: 0, fallarLecturaCadete: false, fallarUpdateCadete: false, fallarRpc: false },
  };
  const db = crearDbFake(estado)
  const cacheServidor = instancia?.cacheServidor || cargar('lib/cache-servidor.ts')
  const contador = cargar('lib/monitor-consumo.ts').crearContadorRealtime()
  const monitor = instancia?.monitor || { emitirContado:contador.emitir, modoPresupuesto:contador.modo }
  const consumo = cargar('lib/consumo.ts')
  const canalesVivo = cargar('lib/canales-vivo.ts')
  const reservar = async (categoria, unidades) => {
    estado.conteos.reservas++
    await estado.duranteReserva?.()
    return unidades
  }
  const senalMock = {
    emitirSenal: async (canal, evento, payload, adicional, categoria, vigente) => {
      const temas = [canal, ...(Array.isArray(adicional) ? adicional : adicional ? [adicional] : [])]
      return monitor.emitirContado(async () => {
        if (evento === 'posicion') {
          estado.conteos.broadcastsGps.push({ canal, evento, temas: temas.length, cadete_id: payload?.cadete_id })
        } else {
          estado.conteos.broadcastsCadete++
        }
      }, temas.length, categoria, reservar, vigente)
    },
    emitirSenales: async () => ({ descontado: true, publicado: true }),
    crearClienteEscucha: () => null,
  }
  const gpsViaje = cargar('lib/gps-viaje.ts', {
    './cache-servidor': cacheServidor,
    './consumo': consumo,
    './monitor-consumo': monitor,
    './realtime-senal': senalMock,
    './canales-vivo': canalesVivo,
  })
  const tramo = cargar('lib/tramo-cadete.ts')
  const cadetesBroadcast = cargar('lib/cadetes-broadcast.ts', {
    './cache-servidor': cacheServidor,
    './realtime-senal': senalMock,
  })
  const pedidosBroadcast = cargar('lib/pedidos-broadcast.ts', {
    './cache-servidor': cacheServidor,
    './realtime-senal': senalMock,
    './aviso-pedidos': cargar('lib/aviso-pedidos.ts'),
  })
  const route = cargar('app/api/public/ubicacion/route.ts', {
    'next/server': {
      NextResponse: {
        json: (body, init = {}) => new Response(JSON.stringify(body), {
          status: init.status ?? 200,
          headers: { 'content-type': 'application/json', ...(init.headers || {}) },
        }),
      },
    },
    '@/lib/gps-viaje': gpsViaje,
    '@/lib/cache-servidor': cacheServidor,
    '@/lib/tramo-cadete': tramo,
    '@/lib/supabase-admin': { obtenerSupabaseAdmin: () => db },
    '@/lib/auth-flutter': { verificarTokenFlutter: () => ({ autorizado: true }) },
    '@/lib/auth-server': { obtenerSesion: async () => null },
    '@/lib/cadetes-broadcast': cadetesBroadcast,
  })
  return { estado, db, route, gpsViaje, cacheServidor, monitor, pedidosBroadcast }
}

function crearDbFake(estado) {
  const filasDe = (tabla) => tabla === 'cadetes' ? [...estado.cadetes.values()] : tabla === 'pedidos' ? [...estado.pedidos.values()] : []
  function builder(tabla) {
    const ctx = { tabla, accion: 'select', filtros: [], payload: null, columnas: '' }
    const coincide = (fila) => ctx.filtros.every(([op, col, val]) => {
      if (op === 'eq') return fila[col] === val
      if (op === 'ilike') return String(fila[col] ?? '').toLowerCase() === String(val).toLowerCase()
      return true
    })
    const ejecutar = () => {
      if (tabla === 'cadetes' && ctx.accion === 'select' && estado.conteos.fallarLecturaCadete) return { data: null, error: { message: 'fallo simulado' } }
      if (tabla === 'cadetes' && ctx.accion === 'select') estado.conteos.lecturasCadete++
      if (tabla === 'pedidos' && ctx.accion === 'select') {
        estado.conteos.lecturasPedido++
        if (ctx.columnas.includes('coordenadas')) estado.conteos.lecturasViajes++
        if (estado.conteos.fallarViajes) return {data:null,error:{message:'viajes'}}
      }
      if (ctx.accion === 'update') {
        if (tabla === 'cadetes' && estado.conteos.fallarUpdateCadete) return { data: null, error: { message: 'fallo update' } }
        if (tabla === 'pedidos') estado.antesDeActualizarPedido?.()
        const afectadas = filasDe(tabla).filter(coincide)
        for (const f of afectadas) Object.assign(f, ctx.payload)
        if (tabla === 'cadetes') estado.conteos.updatesCadete += afectadas.length
        return { data: null, error: null }
      }
      if (ctx.accion === 'insert') {
        if (tabla === 'cadetes') { estado.cadetes.set(ctx.payload.id, { ...ctx.payload }); estado.conteos.insertsCadete++ }
        if (tabla === 'pedidos') estado.pedidos.set(ctx.payload.id, { ...ctx.payload })
        return { data: null, error: null }
      }
      const encontradas = structuredClone(filasDe(tabla).filter(coincide))
      return { data: encontradas, error: null }
    }
    const api = {
      select(columnas = '') { ctx.columnas = columnas; return api },
      update(payload) { ctx.accion = 'update'; ctx.payload = payload; return api },
      insert(payload) { ctx.accion = 'insert'; ctx.payload = payload; return api },
      eq(col, val) { ctx.filtros.push(['eq', col, val]); return api },
      neq(col, val) { ctx.filtros.push(['eq', col, val]); return api },
      ilike(col, val) { ctx.filtros.push(['ilike', col, val]); return api },
      in() { return api }, not() { return api }, is() { return api }, or() { return api },
      order() { return api }, limit() { return api },
      maybeSingle() { return Promise.resolve().then(() => { const r = ejecutar(); return { data: r.data?.[0] ?? null, error: r.error ?? null } }) },
      single() { return Promise.resolve().then(() => { const r = ejecutar(); return r.data?.[0] ? { data: r.data[0], error: null } : { data: null, error: { code: 'PGRST116' } } }) },
      then(resolve, reject) { return Promise.resolve().then(ejecutar).then(resolve, reject) },
    }
    return api
  }
  return {
    from(tabla) { return builder(tabla) },
    async rpc(nombre, args) {
      if (nombre === 'agregar_tramo_cadete') {
        estado.conteos.rpcTramo++
        if (estado.conteos.fallarRpc) return { data: null, error: { code: estado.conteos.fallarRpc, message: 'fallo rpc simulado' } }
        for (const p of estado.pedidos.values()) {
          if (String(p.cadete_id).toLowerCase() === args.p_cadete && p.estado === 'en_camino') {
            p.ruta_historial = [...(p.ruta_historial || []), ...args.p_puntos].slice(-500)
          }
        }
        return { data: null, error: null }
      }
      estado.conteos.rpcOtros++
      return { data: null, error: null }
    },
    auth: { getUser: async () => ({ data: { user: null } }) },
  }
}

const iso = (msAtras) => new RealDate(ahoraSim - msAtras).toISOString()
function sembrarCadete(banco, extra = {}) {
  const cadete = {
    id: 'cadete-1', nombre: 'Uno', lat: -28.46, lng: -65.77, gps_activo: true,
    apagado_por_admin: false, bateria: 80, accuracy: 5, heading: null, speed: 0,
    updated_at: iso(46000), ...extra,
  }
  banco.estado.cadetes.set(cadete.id, cadete)
  return cadete
}
function sembrarPedido(banco, extra = {}) {
  const pedido = {
    id: 'pedido-1', cadete_id: 'cadete-1', estado: 'en_camino', archivado: false,
    tipoEntrega: 'delivery', coordenadas: { latitud: -28.50, longitud: -65.77 }, ruta_historial: [], ...extra,
  }
  banco.estado.pedidos.set(pedido.id, pedido)
  return pedido
}
async function postPosicion(banco, body) {
  const respuesta = await banco.route.POST(new Request('http://localhost/api/public/ubicacion', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))
  return { status: respuesta.status, body: await respuesta.json() }
}
const resumen = (banco) => ({ ...banco.estado.conteos, broadcastsGps: banco.estado.conteos.broadcastsGps.length })

test('13B banco: cadete sin pedidos quieto (presencia cada 45 s durante 10 min)', async () => {
  const banco = crearBanco()
  sembrarCadete(banco)
  for (let i = 0; i < 13; i++) {
    avanzar(45000)
    const res = await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.46, lng: -65.77, batteryLevel: 80 })
    assert.equal(res.status, 200, JSON.stringify(res.body))
  }
  const r = resumen(banco)
  console.log('13B quieto-sin-pedidos:', JSON.stringify(r))
  assert.equal(r.lecturasViajes, 13)
  assert.equal(r.updatesCadete, 13)
  assert.equal(r.lecturasCadete, 13)
})

test('13B banco: cadete quieto en viaje (muestras cada 2 s junto al destino)', async () => {
  const banco = crearBanco()
  const cadete = sembrarCadete(banco)
  sembrarPedido(banco, { coordenadas: { latitud: -28.46, longitud: -65.77 } })
  cadete.updated_at = iso(0)
  const antes = resumen(banco)
  for (let i = 0; i < 20; i++) {
    avanzar(2000)
    const res = await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.46, lng: -65.77, batteryLevel: 80 })
    assert.equal(res.status, 200)
  }
  const despues = resumen(banco)
  assert.equal(despues.updatesCadete - antes.updatesCadete, 0, 'quieto no escribe la posicion')
  assert.equal(despues.rpcTramo - antes.rpcTramo, 0)
})

test('13B banco: movimiento 10 min publica en vivo y escribe cada ~8 s', async () => {
  const banco = crearBanco()
  sembrarCadete(banco, { updated_at: iso(60000) })
  sembrarPedido(banco)
  let intervalo = 5000
  for (let i = 0; i < 120; i++) {
    avanzar(intervalo)
    const res = await postPosicion(banco, {
      cadeteId: 'cadete-1', lat: -28.46 - i * 0.0002, lng: -65.77, batteryLevel: 80,
    })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    intervalo = res.body.intervaloMs || intervalo
  }
  const r = resumen(banco)
  console.log('13B movimiento:', JSON.stringify(r))
  assert.deepEqual([r.lecturasCadete,r.lecturasViajes,r.updatesCadete,r.rpcTramo,r.broadcastsGps,r.broadcastsCadete,r.reservas], [120,30,60,59,119,30,1])
  const pedido = banco.estado.pedidos.get('pedido-1')
  assert.ok(pedido.ruta_historial.length >= 40)
})

test('13B banco: 1, 2 y 3 pedidos simultaneos multiplican temas por muestra', async () => {
  for (const n of [1, 2, 3]) {
    const banco = crearBanco()
    sembrarCadete(banco, { updated_at: iso(60000) })
    for (let i = 0; i < n; i++) sembrarPedido(banco, { id: 'pedido-' + (i + 1) })
    const res = await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.47, lng: -65.77, batteryLevel: 80 })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    const temas = banco.estado.conteos.broadcastsGps.reduce((a, b) => a + b.temas, 0)
    assert.equal(temas, n + 1, 'flota + ' + n + ' pedidos')
  }
})

test('13B banco: GPS apagado por administrador y reanudacion manual', async () => {
  const banco = crearBanco()
  const cadete = sembrarCadete(banco, { apagado_por_admin: true })
  const apagado = await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.47, lng: -65.77 })
  assert.equal(apagado.body.comando, 'apagar_gps')
  assert.equal(cadete.gps_activo, false)
  assert.equal(cadete.apagado_por_admin, false)
  const residual = await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.48, lng: -65.77 })
  assert.equal(residual.body.comando, 'apagar_gps')
  cadete.updated_at = iso(60000)
  const manual = await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.49, lng: -65.77, iniciar_gps_manual: true, batteryLevel: 79 })
  assert.equal(manual.status, 200)
  assert.equal(cadete.gps_activo, true)
})

test('13B banco: pedido entregado no recibe publicaciones; buffer offline se recupera en lote', async () => {
  const banco = crearBanco()
  sembrarCadete(banco, { updated_at: iso(60000) })
  sembrarPedido(banco, { estado: 'entregado' })
  const sinViaje = await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.47, lng: -65.77, batteryLevel: 80 })
  assert.equal(sinViaje.status, 200)
  assert.equal(banco.estado.conteos.broadcastsGps.length, 0)

  sembrarPedido(banco, { id: 'pedido-2' })
  banco.estado.cadetes.get('cadete-1').updated_at = iso(60000)
  const bufferPuntos = []
  for (let i = 1; i <= 5; i++) bufferPuntos.push({ lat: -28.46 - i * 0.0003, lng: -65.77, t: iso(i * 4000) })
  const rpcAntes = banco.estado.conteos.rpcTramo
  const res = await postPosicion(banco, {
    cadeteId: 'cadete-1', lat: -28.47, lng: -65.77, batteryLevel: 80, bufferPuntos,
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.ok(banco.estado.conteos.rpcTramo > rpcAntes)
  assert.ok(banco.estado.pedidos.get('pedido-2').ruta_historial.length >= 5)
})

test('13B banco: fallos de lectura y escritura responden 503 sin publicar', async () => {
  const banco = crearBanco()
  sembrarCadete(banco, { updated_at: iso(60000) })
  sembrarPedido(banco)
  banco.estado.conteos.fallarLecturaCadete = true
  const lectura = await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.47, lng: -65.77 })
  assert.equal(lectura.status, 503)
  banco.estado.conteos.fallarLecturaCadete = false
  banco.estado.conteos.fallarUpdateCadete = true
  const escritura = await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.48, lng: -65.77 })
  assert.equal(escritura.status, 503)
  assert.equal(banco.estado.conteos.broadcastsGps.length, 0)
})

test('13B banco: sin pantallas escuchando no publica; al registrar oyente vuelve', async () => {
  const banco = crearBanco()
  sembrarCadete(banco, { updated_at: iso(60000) })
  sembrarPedido(banco)
  banco.gpsViaje.registrarOyente('x')
  avanzar(121000)
  banco.estado.cadetes.get('cadete-1').updated_at = iso(60000)
  const muda = await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.47, lng: -65.77, batteryLevel: 80 })
  assert.equal(muda.status, 200)
  assert.equal(banco.estado.conteos.broadcastsGps.length, 0)
  banco.gpsViaje.registrarOyente('x')
  banco.estado.cadetes.get('cadete-1').updated_at = iso(60000)
  avanzar(9000)
  await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.48, lng: -65.77, batteryLevel: 80 })
  assert.ok(banco.estado.conteos.broadcastsGps.length >= 1)
})

test('13B banco: cadete reasignado deja de publicar tras la invalidacion de viajes', async () => {
  const banco = crearBanco()
  sembrarCadete(banco, { updated_at: iso(60000) })
  sembrarCadete(banco, { id: 'cadete-2', updated_at: iso(60000) })
  const pedido = sembrarPedido(banco)
  await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.47, lng: -65.77, batteryLevel: 80 })
  assert.ok(banco.estado.conteos.broadcastsGps.length >= 1)
  pedido.cadete_id = 'cadete-2'
  await banco.pedidosBroadcast.notificarCambioPedido(pedido.id, 'update')
  banco.estado.conteos.broadcastsGps.length = 0
  banco.estado.cadetes.get('cadete-1').updated_at = iso(60000)
  avanzar(9000)
  await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.48, lng: -65.77, batteryLevel: 80 })
  assert.equal(banco.estado.conteos.broadcastsGps.length, 0, 'ya no publica al pedido reasignado')
})

test('13B banco: escala lineal por cadete y coste de una segunda instancia', async () => {
  for (const nCadetes of [1, 3, 5, 10]) {
    const banco = crearBanco()
    for (let c = 0; c < nCadetes; c++) {
      sembrarCadete(banco, { id: 'cadete-' + (c + 1), updated_at: iso(60000) })
      sembrarPedido(banco, { id: 'pedido-c' + c, cadete_id: 'cadete-' + (c + 1) })
    }
    for (let c = 0; c < nCadetes; c++) {
      avanzar(9000)
      const res = await postPosicion(banco, { cadeteId: 'cadete-' + (c + 1), lat: -28.47, lng: -65.77, batteryLevel: 80 })
      assert.equal(res.status, 200)
    }
    assert.equal(banco.estado.conteos.lecturasCadete, nCadetes)
    assert.equal(banco.estado.conteos.broadcastsGps.length, nCadetes)
  }
})

test('13B banco: cadencias del cliente 2,5 a 15 s acotan escrituras sin perder publicaciones', async () => {
  for (const intervaloCliente of [2500, 3000, 4000, 5000, 8000, 15000]) {
    const banco = crearBanco()
    sembrarCadete(banco, { updated_at: iso(60000) })
    sembrarPedido(banco)
    let posts = 0
    for (let t = 0; t < 120000; t += intervaloCliente) {
      avanzar(intervaloCliente)
      const res = await postPosicion(banco, {
        cadeteId: 'cadete-1', lat: -28.46 - posts * 0.0002, lng: -65.77, batteryLevel: 80,
      })
      assert.equal(res.status, 200)
      posts++
    }
    const r = resumen(banco)
    console.log('13B cadencia ' + intervaloCliente + 'ms posts=' + posts + ' updates=' + r.updatesCadete + ' rpc=' + r.rpcTramo + ' pub=' + r.broadcastsGps)
    assert.ok(r.broadcastsGps >= posts * 0.5, 'publica la mayoria de las muestras')
    assert.ok(r.updatesCadete <= Math.ceil(120000 / 8000) + 3, 'la DB escribe cada ~8 s como maximo: ' + r.updatesCadete)
    assert.ok(banco.estado.pedidos.get('pedido-1').ruta_historial.length >= 5)
  }
})

test('13B banco: presupuesto GPS agotado alarga el intervalo a 15 s sin dejar de guardar', async () => {
  const banco = crearBanco()
  sembrarCadete(banco, { updated_at: iso(60000) })
  sembrarPedido(banco)
  const reservarAgotado = async () => ({ otorgado: 0, reservadoGlobal: 800000, presupuesto: 800000 })
  await banco.monitor.emitirContado(async () => {}, 1, 'gps', reservarAgotado)
  assert.equal(banco.monitor.modoPresupuesto('gps'), 'limite')
  const res = await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.47, lng: -65.77, batteryLevel: 80 })
  assert.equal(res.status, 200)
  assert.equal(res.body.intervaloMs, 15000)
  assert.equal(resumen(banco).broadcastsGps,0)
  assert.equal(resumen(banco).broadcastsCadete,0)
  assert.equal(resumen(banco).updatesCadete,1)
  assert.equal(resumen(banco).rpcTramo,1)
})

test('13B banco: dos instancias comparten la DB pero no la cache de viajes', async () => {
  const banco1 = crearBanco()
  sembrarCadete(banco1, { updated_at: iso(60000) })
  sembrarPedido(banco1)
  const banco2 = crearBanco({ estadoCompartido: banco1.estado })
  await postPosicion(banco1, { cadeteId: 'cadete-1', lat: -28.47, lng: -65.77, batteryLevel: 80 })
  const trasUna = banco1.estado.conteos.lecturasViajes
  banco1.estado.cadetes.get('cadete-1').updated_at = iso(60000)
  avanzar(9000)
  await postPosicion(banco2, { cadeteId: 'cadete-1', lat: -28.48, lng: -65.77, batteryLevel: 80 })
  assert.ok(banco1.estado.conteos.lecturasViajes > trasUna, 'la segunda instancia vuelve a leer viajes (cache por instancia)')
})

// ── 13B.2: invalidación selectiva de viajes ────────────────────────────────
test('13B.2: un cambio de pago ajeno no invalida los viajes del cadete en movimiento', async () => {
  const banco = crearBanco()
  sembrarCadete(banco, { updated_at: iso(60000) })
  sembrarPedido(banco)
  await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.47, lng: -65.77, batteryLevel: 80 })
  const viajesTrasPrimero = banco.estado.conteos.lecturasViajes
  for (let i = 0; i < 5; i++) {
    await banco.pedidosBroadcast.notificarCambioPedido('pedido-1', 'update', { gpsIrrelevante: true })
    avanzar(4000)
    banco.estado.cadetes.get('cadete-1').updated_at = iso(9000)
    const res = await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.48 - i * 0.001, lng: -65.77, batteryLevel: 80 })
    assert.equal(res.status, 200)
  }
  const nuevas = banco.estado.conteos.lecturasViajes - viajesTrasPrimero
  console.log('13B.2 lecturas de viajes tras 5 pagos ajenos:', nuevas)
  assert.ok(nuevas === 1, 'sin invalidación global, la caché de 15 s sigue sirviendo: ' + nuevas)
})

test('13B.2: la entrega de otro cadete no invalida los viajes de este', async () => {
  const banco = crearBanco()
  sembrarCadete(banco, { updated_at: iso(60000) })
  sembrarCadete(banco, { id: 'cadete-2', updated_at: iso(60000) })
  sembrarPedido(banco)
  sembrarPedido(banco, { id: 'pedido-2', cadete_id: 'cadete-2' })
  await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.47, lng: -65.77, batteryLevel: 80 })
  const viajesAntes = banco.estado.conteos.lecturasViajes
  await banco.pedidosBroadcast.notificarCambioPedido('pedido-2', 'update', { cadetesGps: ['cadete-2'] })
  avanzar(4000)
  banco.estado.cadetes.get('cadete-1').updated_at = iso(9000)
  await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.475, lng: -65.77, batteryLevel: 80 })
  assert.equal(banco.estado.conteos.lecturasViajes, viajesAntes, 'cadete-1 conserva su caché')
  // cadete-2 sí debe releer en su próxima muestra.
  const res2 = await postPosicion(banco, { cadeteId: 'cadete-2', lat: -28.47, lng: -65.77, batteryLevel: 80 })
  assert.equal(res2.status, 200)
  assert.ok(banco.estado.conteos.lecturasViajes > viajesAntes)
})

test('13B.2: invalidar cadete-1 no borra la caché de cadete-10 (sin colisión de prefijo)', async () => {
  const banco = crearBanco()
  sembrarCadete(banco, { id: 'cadete-1', updated_at: iso(60000) })
  sembrarCadete(banco, { id: 'cadete-10', updated_at: iso(60000) })
  sembrarPedido(banco, { id: 'pedido-a', cadete_id: 'cadete-1' })
  sembrarPedido(banco, { id: 'pedido-b', cadete_id: 'cadete-10' })
  await postPosicion(banco, { cadeteId: 'cadete-10', lat: -28.47, lng: -65.77, batteryLevel: 80 })
  const viajesTras10 = banco.estado.conteos.lecturasViajes
  await banco.pedidosBroadcast.notificarCambioPedido('pedido-a', 'update', { cadetesGps: ['cadete-1'] })
  avanzar(4000)
  banco.estado.cadetes.get('cadete-10').updated_at = iso(9000)
  await postPosicion(banco, { cadeteId: 'cadete-10', lat: -28.475, lng: -65.77, batteryLevel: 80 })
  assert.equal(banco.estado.conteos.lecturasViajes, viajesTras10, 'cadete-10 conserva su caché')
})

test('13B.2: reasignación selectiva invalida a ambos cadetes y no publica al anterior', async () => {
  const banco = crearBanco()
  sembrarCadete(banco, { updated_at: iso(60000) })
  sembrarCadete(banco, { id: 'cadete-2', updated_at: iso(60000) })
  const pedido = sembrarPedido(banco)
  await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.47, lng: -65.77, batteryLevel: 80 })
  assert.ok(banco.estado.conteos.broadcastsGps.length >= 1)
  pedido.cadete_id = 'cadete-2'
  await banco.pedidosBroadcast.notificarCambioPedido(pedido.id, 'update', { cadetesGps: ['cadete-1', 'cadete-2'] })
  banco.estado.conteos.broadcastsGps.length = 0
  banco.estado.cadetes.get('cadete-1').updated_at = iso(60000)
  avanzar(9000)
  await postPosicion(banco, { cadeteId: 'cadete-1', lat: -28.48, lng: -65.77, batteryLevel: 80 })
  assert.equal(banco.estado.conteos.broadcastsGps.length, 0)
})

test('13B.2: una lectura de viajes en vuelo invalidada no repuebla la caché', async () => {
  const banco = crearBanco()
  let resolverCarga
  const carga = new Promise(resolve => { resolverCarga = resolve })
  const enVuelo = banco.cacheServidor.leerConCache('gps:viajes:cadete-1', 15, () => carga)
  banco.cacheServidor.invalidarCacheExacta('gps:viajes:cadete-1')
  resolverCarga([{ id: 'pedido-viejo' }])
  await enVuelo
  assert.equal(banco.cacheServidor.obtenerDeCache('gps:viajes:cadete-1'), null)
})
const quieto = { cadeteId: 'cadete-1', lat: -28.46, lng: -65.77, batteryLevel: 80 }

for (const remota of [false,true]) {
  test('13B: asignación y entrega en reposo, aviso ' + (remota ? 'en otra instancia' : 'local'), async () => {
    const b = crearBanco()
    sembrarCadete(b)
    const emisor = remota ? crearBanco({ estadoCompartido:b.estado }) : b
    assert.equal((await postPosicion(b,quieto)).body.intervaloMs,45000)
    const p = sembrarPedido(b)
    await emisor.pedidosBroadcast.notificarCambioPedido(p.id,'update')
    avanzar(45000)
    assert.equal((await postPosicion(b,quieto)).body.intervaloMs,5000)
    p.estado='entregado'
    await emisor.pedidosBroadcast.notificarCambioPedido(p.id,'update')
    avanzar(45000)
    assert.equal((await postPosicion(b,quieto)).body.intervaloMs,45000)
  })
}

test('13B: una presencia quieta respeta el modo de presupuesto vigente', async () => {
  const b=crearBanco()
  sembrarCadete(b)
  sembrarPedido(b)
  assert.equal((await postPosicion(b,quieto)).body.intervaloMs,5000)
  await b.monitor.emitirContado(async()=>{},1,'gps',async()=>({otorgado:0,reservadoGlobal:800000,presupuesto:800000}))
  avanzar(45000)
  assert.equal((await postPosicion(b,quieto)).body.intervaloMs,15000)
})

test('13B: el intervalo de respaldo por error de viajes no queda en caché',async()=>{
  const b=crearBanco()
  sembrarCadete(b)
  b.estado.conteos.fallarViajes=true
  assert.equal((await postPosicion(b,quieto)).body.intervaloMs,5000)
  b.estado.conteos.fallarViajes=false
  avanzar(45000)
  assert.equal((await postPosicion(b,quieto)).body.intervaloMs,45000)
})

test('13B: dos puntos inválidos no fuerzan una escritura ni mueven al cadete',async()=>{
  const b=crearBanco()
  sembrarCadete(b,{updated_at:iso(1000)})
  sembrarPedido(b)
  const r=await postPosicion(b,{...quieto,lat:quieto.lat+0.00005,bufferPuntos:[null,{lat:999,lng:0}]})
  assert.equal(r.status,200)
  assert.equal(resumen(b).updatesCadete,0)
  assert.equal(resumen(b).broadcastsGps,0)
  assert.equal(resumen(b).rpcTramo,0)
})

test('13B: RPC ausente usa respaldo por diez minutos y vuelve a intentar',async()=>{
  const b=crearBanco()
  sembrarCadete(b)
  const p=sembrarPedido(b)
  b.estado.conteos.fallarRpc='PGRST202'
  for(const lat of [-28.47,-28.48]){
    avanzar(9000)
    assert.equal((await postPosicion(b,{...quieto,lat})).status,200)
  }
  assert.equal(resumen(b).rpcTramo,1)
  assert.equal(resumen(b).lecturasPedido-resumen(b).lecturasViajes,2)
  assert.equal(p.ruta_historial.length,2)
  avanzar(600001)
  b.estado.conteos.fallarRpc=false
  await postPosicion(b,{...quieto,lat:-28.49})
  assert.equal(resumen(b).rpcTramo,2)
  assert.equal(resumen(b).lecturasPedido-resumen(b).lecturasViajes,2)
  assert.equal(p.ruta_historial.length,3)
})

test('13B: fallo ambiguo de RPC no reescribe el historial desde el cliente',async()=>{
  const b=crearBanco()
  sembrarCadete(b)
  sembrarPedido(b)
  b.estado.conteos.fallarRpc='XX000'
  const r=await postPosicion(b,{...quieto,lat:-28.47})
  assert.equal(r.status,200)
  assert.equal(resumen(b).updatesCadete,1)
  assert.equal(resumen(b).rpcTramo,1)
  assert.equal(resumen(b).lecturasPedido,resumen(b).lecturasViajes)
})

test('13B: el respaldo no anexa la ubicación del cadete anterior tras una reasignación',async()=>{
  const b=crearBanco()
  sembrarCadete(b)
  const p=sembrarPedido(b)
  b.estado.conteos.fallarRpc='42883'
  b.estado.antesDeActualizarPedido=()=>{p.cadete_id='cadete-2'}
  await postPosicion(b,{...quieto,lat:-28.47})
  assert.equal(p.cadete_id,'cadete-2')
  assert.deepEqual(p.ruta_historial,[])
})

test('13B.2: invalidación incompleta vuelve a global',async()=>{
  const b=crearBanco()
  for(const cadetesGps of [[],['cadete-1',undefined],[' ']]){
    b.cacheServidor.guardarEnCache('gps:viajes:otro',[],15)
    await b.pedidosBroadcast.notificarCambioPedido('p','update',{cadetesGps})
    assert.equal(b.cacheServidor.obtenerDeCache('gps:viajes:otro'),null)
  }
})

test('13B.2: un plan invalidado antes o durante la reserva ya no emite',async()=>{
  for(const durante of [false,true]){
    const b=crearBanco()
    const p=sembrarPedido(b)
    const plan=await b.gpsViaje.prepararGps(b.db,'cadete-1',0,0)
    const reasignar=async()=>{
      p.cadete_id='cadete-2'
      await b.pedidosBroadcast.notificarCambioPedido(p.id,'update',{cadetesGps:['cadete-1','cadete-2']})
    }
    if(durante) b.estado.duranteReserva=reasignar
    else await reasignar()
    assert.equal(await b.gpsViaje.avisarGps('cadete-1',0,0,plan),false)
    assert.equal(resumen(b).reservas,Number(durante))
    assert.equal(resumen(b).broadcastsGps,0)
    assert.equal(resumen(b).lecturasViajes,1)
  }
})

test('13B.2: deshacer despacho invalida destino del evento y cadete restituido',async()=>{
  const b=crearBanco()
  const detalle={cadete:'nuevo',pedidos:[{id:'p',anterior:'anterior'}]}
  const consulta={select:()=>consulta,eq:()=>consulta,maybeSingle:async()=>({data:{detalle}})}
  const ruta=cargar('app/api/admin/despacho/route.ts',{
    '@/lib/auth-server':{obtenerSesion:async()=>({rol:'admin',usuario:'test'})},
    '@/lib/supabase-admin':{obtenerSupabaseAdmin:()=>({from:()=>consulta,rpc:async()=>({error:null})})},
    '@/lib/despacho':{},'@/lib/webpush':{},
    '@/lib/pedidos-broadcast':b.pedidosBroadcast,'@/lib/cache-servidor':b.cacheServidor,
  })
  for(const id of ['anterior','nuevo','otro']) b.cacheServidor.guardarEnCache('gps:viajes:'+id,[],15)
  const r=await ruta.POST({json:async()=>({accion:'deshacer',operacion:'op'})})
  assert.equal(r.status,200)
  for(const id of ['anterior','nuevo']) assert.equal(b.cacheServidor.obtenerDeCache('gps:viajes:'+id),null)
  assert.deepEqual(b.cacheServidor.obtenerDeCache('gps:viajes:otro'),[])
})

test('13B.2: comparación pareada por volumen de pagos y flota sin cambiar las posiciones',async()=>{
  async function medir(n,viajes,pagos,selectiva){
    const b=crearBanco()
    for(let c=0;c<n;c++) for(let j=0;j<viajes;j++){
      sembrarPedido(b,{id:c+'-'+j,cadete_id:'c'+c})
    }
    // Una hora de actividad continua, un aviso de pago por pedido ajeno.
    for(let i=0;i<720;i++){
      avanzar(5000)
      if(Math.floor((i+1)*pagos/720)!==Math.floor(i*pagos/720)){
        await b.pedidosBroadcast.notificarCambioPedido('ajeno-'+i,'update',selectiva?{gpsIrrelevante:true}:undefined)
      }
      for(let c=0;c<n;c++){
        const id='c'+c
        const plan=await b.gpsViaje.prepararGps(b.db,id,-28.46,-65.77)
        assert.equal(plan.viajes.length,viajes)
        await b.gpsViaje.avisarGps(id,-28.46,-65.77,plan)
      }
    }
    return resumen(b)
  }
  for(const [n,viajes,pagos] of [[1,1,30],[3,2,100],[5,3,200],[10,2,400]]){
    const base=await medir(n,viajes,pagos,false)
    const nuevo=await medir(n,viajes,pagos,true)
    assert.equal(nuevo.broadcastsGps,720*n)
    assert.equal(nuevo.broadcastsGps,base.broadcastsGps)
    assert.ok(nuevo.lecturasViajes<=base.lecturasViajes)
    console.log('13B.2 A/B',n,viajes,pagos,base.lecturasViajes,nuevo.lecturasViajes)
  }
})
