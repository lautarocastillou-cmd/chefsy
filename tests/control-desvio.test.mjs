import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

if (!globalThis.__chefsyResolverPruebas) {
  globalThis.__chefsyResolverPruebas = true
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context)
      } catch (error) {
        if (error?.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.')) {
          return nextResolve(specifier + '.ts', context)
        }
        throw error
      }
    },
  })
}

const { crearRecuperadorRuta } = await import('../lib/reintento-rutas.ts')
const { actualizarOrigenRuta, crearControlDesvio, CONFIG_CONTROL_DESVIO } = await import('../lib/control-desvio.ts')

const LAT = -28.4628
const LNG = -65.7785
const T0 = 1_700_000_000_000
const punto = (norte, este = 0) => [
  LAT + norte / 111_320,
  LNG + este / (111_320 * Math.cos(LAT * Math.PI / 180)),
]
const rutaRecta = [punto(0), punto(100), punto(200), punto(300), punto(500)]

const asentar = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

function crearReloj(inicio = 10_000) {
  let ahora = inicio
  let siguienteId = 1
  const tiempos = new Map()
  const api = {
    ahora: () => ahora,
    setTimeout(fn, ms) {
      const id = siguienteId++
      tiempos.set(id, { fn, at: ahora + Math.max(0, Number(ms) || 0) })
      return id
    },
    clearTimeout(id) { tiempos.delete(id) },
  }
  async function avanzarHasta(destino) {
    await asentar()
    let vueltas = 0
    while (true) {
      if (++vueltas > 100_000) throw new Error('bucle de temporizadores')
      let elegido = null
      for (const [id, t] of tiempos) {
        if (!elegido || t.at < elegido.at) elegido = { id, ...t }
      }
      if (!elegido || elegido.at > destino) break
      ahora = Math.max(ahora, elegido.at)
      tiempos.delete(elegido.id)
      elegido.fn()
      await asentar()
    }
    ahora = Math.max(ahora, destino)
    await asentar()
  }
  return {
    api,
    get ahora() { return ahora },
    avanzar: ms => avanzarHasta(ahora + ms),
    avanzarHasta,
    pendientes: () => tiempos.size,
  }
}

function crearEntorno(reloj, opciones = {}) {
  let visible = opciones.visibleInicial ?? true
  let online = opciones.onlineInicial ?? true
  let oyentes = null
  return {
    entorno: {
      ahora: reloj.api.ahora,
      esVisible: () => visible,
      estaEnLinea: () => online,
      setTimeout: reloj.api.setTimeout,
      clearTimeout: reloj.api.clearTimeout,
      rng: () => 0.5,
      suscribirEventos: (o) => {
        oyentes = o
        return () => { oyentes = null }
      },
    },
    setVisible(valor, notificar = true) {
      visible = valor
      if (notificar) oyentes?.alCambiarVisibilidad()
    },
    setOnline(valor, notificar = true) {
      online = valor
      if (notificar) oyentes?.alCambiarConexion()
    },
  }
}

function diferido() {
  let resolver
  let rechazar
  const promesa = new Promise((res, rej) => { resolver = res; rechazar = rej })
  return { promesa, resolver, rechazar }
}

function crearIntegracion({ reloj, entorno = crearEntorno(reloj), transport, parametrosControl, identidad = 'viaje-1' }) {
  const eventos = { exitos: [], fallos: [], descartes: 0, solicitudes: 0, senales: [] }
  const recuperador = crearRecuperadorRuta({
    entorno: entorno.entorno,
    solicitar: (signal, meta) => {
      eventos.solicitudes++
      eventos.senales.push(signal)
      return transport(signal, meta, eventos.solicitudes)
    },
    alExito: (valor) => { eventos.exitos.push(valor) },
    alFallar: (resultado, meta) => { eventos.fallos.push({ resultado, meta }) },
    alDescartar: () => { eventos.descartes++ },
  })
  const control = crearControlDesvio({
    recuperador,
    identidad,
    ahora: reloj.api.ahora,
    parametrosControl,
  })
  const muestra = (posicion, extra = {}) => control.procesarMuestra({
    posicion,
    timestamp: T0 + (reloj.ahora - 10_000),
    recibidoEn: reloj.ahora,
    precisionM: 5,
    rumboGrados: 0,
    velocidadMps: 8,
    intervaloEsperadoMs: 2500,
    geometria: rutaRecta,
    ...extra,
  })
  return { recuperador, control, entorno, eventos, muestra }
}

test('11B.5/11B.9 30-32: una solicitud en vuelo, reincorporación cancela respuesta tardía', async () => {
  const reloj = crearReloj()
  const pendiente = diferido()
  const inst = crearIntegracion({
    reloj,
    transport: () => pendiente.promesa,
  })
  inst.muestra(punto(0))
  await reloj.avanzar(2500)
  const posible = inst.muestra(punto(20, 45))
  assert.equal(posible.estado, 'posible-desvio')
  assert.equal(posible.solicitudIniciada, false)
  await reloj.avanzar(2500)
  const confirmada = inst.muestra(punto(40, 45))
  assert.equal(confirmada.estado, 'desvio-confirmado')
  assert.equal(confirmada.solicitudIniciada, true)
  assert.equal(inst.eventos.solicitudes, 1)

  await reloj.avanzar(2500)
  const enVuelo = inst.muestra(punto(60, 45))
  assert.equal(enVuelo.solicitudIniciada, false)
  assert.equal(enVuelo.motivoBloqueo, 'solicitud-en-vuelo')
  assert.equal(inst.eventos.solicitudes, 1)

  await reloj.avanzar(2500)
  const vuelta = inst.muestra(punto(80, 0))
  assert.equal(vuelta.estado, 'reincorporado')
  assert.equal(vuelta.debeRecalcular, false)
  assert.equal(inst.recuperador.diagnostico().enVuelo, false)
  pendiente.resolver({ ok: true, valor: 'ruta-vieja' })
  await asentar()
  await reloj.avanzar(1000)
  assert.equal(inst.eventos.exitos.length, 0, 'la respuesta tardía no pisa la ruta reincorporada')
  assert.equal(reloj.pendientes(), 0)
})

test('11B.5: respuesta exitosa se aplica una vez y no duplica solicitudes por muestras nuevas', async () => {
  const reloj = crearReloj()
  let resolverRuta
  const inst = crearIntegracion({
    reloj,
    transport: () => new Promise(resolver => { resolverRuta = () => resolver({ ok: true, valor: 'ruta-nueva' }) }),
  })
  inst.muestra(punto(0))
  await reloj.avanzar(2500)
  inst.muestra(punto(20, 45))
  await reloj.avanzar(2500)
  const confirmada = inst.muestra(punto(40, 45))
  assert.equal(confirmada.solicitudIniciada, true)
  await reloj.avanzar(2500)
  const otra = inst.muestra(punto(60, 45))
  assert.equal(otra.solicitudIniciada, false)
  assert.equal(inst.eventos.solicitudes, 1)
  resolverRuta()
  await asentar()
  assert.deepEqual(inst.eventos.exitos, ['ruta-nueva'])
  inst.recuperador.detener()
  inst.control.detener()
})

test('11B.5 35-36: respeta Retry-After y backoff sin disparar solicitudes extra', async () => {
  const reloj = crearReloj()
  let llamada = 0
  const inst = crearIntegracion({
    reloj,
    transport: async () => {
      llamada++
      if (llamada === 1) return { ok: false, retryAfterMs: 60_000 }
      return { ok: true, valor: 'ok' }
    },
  })
  inst.muestra(punto(0))
  await reloj.avanzar(2500)
  inst.muestra(punto(20, 45))
  await reloj.avanzar(2500)
  const confirmada = inst.muestra(punto(40, 45))
  assert.equal(confirmada.solicitudIniciada, true)
  assert.equal(llamada, 1)

  await reloj.avanzar(2500)
  const s1 = inst.muestra(punto(60, 45))
  assert.equal(s1.solicitudIniciada, false)
  assert.equal(s1.motivoBloqueo, 'retry-after')
  assert.equal(llamada, 1)
  await reloj.avanzar(2500)
  const s2 = inst.muestra(punto(80, 45))
  assert.equal(s2.solicitudIniciada, false)
  assert.equal(s2.motivoBloqueo, 'retry-after')
  assert.equal(llamada, 1)
  await reloj.avanzar(55_000)
  assert.equal(llamada, 2, 'el reintento respeta Retry-After')
  await asentar()
  assert.deepEqual(inst.eventos.exitos, ['ok'])
  inst.recuperador.detener()
  inst.control.detener()

  const reloj2 = crearReloj()
  let llamadas2 = 0
  const inst2 = crearIntegracion({
    reloj: reloj2,
    transport: async () => {
      llamadas2++
      return { ok: false }
    },
  })
  inst2.muestra(punto(0))
  await reloj2.avanzar(2500)
  inst2.muestra(punto(20, 45))
  await reloj2.avanzar(2500)
  const c2 = inst2.muestra(punto(40, 45))
  assert.equal(c2.solicitudIniciada, true)
  await reloj2.avanzar(2500)
  const b2 = inst2.muestra(punto(60, 45))
  assert.equal(b2.solicitudIniciada, false)
  assert.equal(b2.motivoBloqueo, 'backoff-programado')
  assert.equal(llamadas2, 1)
  await reloj2.avanzar(500)
  assert.equal(llamadas2, 2, 'el backoff del recuperador sigue vigente')
  inst2.recuperador.detener()
  inst2.control.detener()
})

test('11B.5 33-34/37: proveedor caído, presupuesto temporal y frecuencia sostenida', async () => {
  const reloj = crearReloj()
  let llamadas = 0
  const inst = crearIntegracion({
    reloj,
    transport: async () => {
      llamadas++
      return { ok: true, valor: 'r-' + llamadas }
    },
    parametrosControl: {
      ...CONFIG_CONTROL_DESVIO,
      cooldownConfiableMs: 9000,
      maxSolicitudesDesvioPorVentana: 5,
      ventanaPresupuestoMs: 60_000,
    },
  })
  inst.muestra(punto(0))
  await reloj.avanzar(2500)
  inst.muestra(punto(20, 45))
  await reloj.avanzar(2500)
  const primera = inst.muestra(punto(40, 45))
  const inicios = primera.solicitudIniciada ? [reloj.ahora] : []
  let bloqueoPresupuesto = false
  for (let i = 1; i <= 30; i++) {
    await reloj.avanzar(2500)
    const s = inst.muestra(punto(40 + i * 4, 45))
    if (s.solicitudIniciada) inicios.push(reloj.ahora)
    if (s.motivoBloqueo === 'presupuesto-temporal') bloqueoPresupuesto = true
  }
  assert.ok(bloqueoPresupuesto, 'debe existir tope de frecuencia sostenida')
  assert.ok(inicios.length >= 2)
  for (let i = 0; i < inicios.length; i++) {
    const enVentana = inicios.filter(t => t >= inicios[i] && t < inicios[i] + 60_000)
    assert.ok(enVentana.length <= 5, 'máximo 5 recálculos por ventana de 60 s')
  }
  assert.equal(llamadas, inicios.length)
  inst.recuperador.detener()
  inst.control.detener()
})

test('11B.5 38: pestaña oculta suspende y al reanudar el recuperador retoma', async () => {
  const reloj = crearReloj()
  let llamadas = 0
  const entorno = crearEntorno(reloj, { visibleInicial: true })
  const inst = crearIntegracion({
    reloj,
    entorno,
    transport: async () => {
      llamadas++
      return { ok: true, valor: 'ok' }
    },
  })
  inst.muestra(punto(0))
  await reloj.avanzar(2500)
  entorno.setVisible(false)
  inst.muestra(punto(20, 45))
  await reloj.avanzar(2500)
  inst.muestra(punto(40, 45))
  assert.equal(llamadas, 0)
  assert.equal(inst.recuperador.diagnostico().enVuelo, false)
  entorno.setVisible(true)
  await asentar()
  assert.equal(llamadas, 1, 'al volver, el recuperador retoma la ruta pendiente')
  inst.recuperador.detener()
  inst.control.detener()
})

test('11B.5: fallo de transporte repetido no multiplica solicitudes mientras la ruta está en recuperación', async () => {
  const reloj = crearReloj()
  let llamadas = 0
  const inst = crearIntegracion({
    reloj,
    transport: async () => {
      llamadas++
      return { ok: false }
    },
  })
  inst.muestra(punto(0))
  await reloj.avanzar(2500)
  inst.muestra(punto(20, 45))
  await reloj.avanzar(2500)
  const c = inst.muestra(punto(40, 45))
  assert.equal(c.solicitudIniciada, true)
  for (let i = 0; i < 4; i++) {
    await reloj.avanzar(500)
    const s = inst.muestra(punto(40 + i * 2, 45))
    assert.equal(s.solicitudIniciada, false)
  }
  assert.equal(llamadas, 1)
  await reloj.avanzar(1000)
  assert.equal(llamadas, 2)
  inst.recuperador.detener()
  inst.control.detener()
})

test('11B.5: revisarOrigen de 11A.1 se mantiene al procesar muestras', async () => {
  const reloj = crearReloj()
  let revisado = 0
  let solicitudes = 0
  const entorno = crearEntorno(reloj)
  const recuperador = crearRecuperadorRuta({
    entorno: entorno.entorno,
    solicitar: async () => {
      solicitudes++
      return { ok: false, permanente: true }
    },
    alExito: () => {},
  })
  const original = recuperador.revisarOrigen
  recuperador.revisarOrigen = () => {
    revisado++
    original()
  }
  const control = crearControlDesvio({ recuperador, identidad: 'x', ahora: reloj.api.ahora })
  control.procesarMuestra({
    posicion: punto(0),
    timestamp: T0,
    recibidoEn: reloj.ahora,
    precisionM: 5,
    geometria: rutaRecta,
  })
  assert.equal(revisado, 1)
  assert.equal(solicitudes, 0)
  control.detener()
  recuperador.detener()
})

test('11B.9 23/40: mil muestras sobre ruta no generan red ni trabajo de cuadro', async () => {
  const reloj = crearReloj()
  let llamadas = 0
  const inst = crearIntegracion({
    reloj,
    transport: async () => {
      llamadas++
      return { ok: true, valor: 'nunca' }
    },
  })
  for (let i = 0; i <= 1000; i++) {
    const t = i * 2500
    reloj.avanzarHasta(t)
    inst.muestra(punto(Math.min(t * 0.008, 499)))
  }
  assert.equal(llamadas, 0)
  assert.equal(inst.eventos.solicitudes, 0)
  assert.equal(inst.recuperador.diagnostico().enVuelo, false)
  assert.equal(inst.recuperador.diagnostico().programado, false)
  assert.equal(reloj.pendientes(), 0)
  inst.recuperador.detener()
  inst.control.detener()
})

test('11B.1: se recalcula desde Realtime aunque el listado vuelva atras', async () => {
  const reloj = crearReloj()
  const origenes = {}
  const pedidos = []
  const inst = crearIntegracion({ reloj, transport: async () => {
    pedidos.push(origenes.a)
    return { ok: true, valor: 'ok' }
  } })
  const gps = (id, pos, t) => actualizarOrigenRuta(origenes, id, ...pos, t)
  gps('a', punto(0), T0)
  inst.muestra(punto(0))
  await reloj.avanzar(2500)
  gps('a', punto(20,45), T0+2500)
  const sospecha = inst.muestra(punto(20,45))
  assert.equal(inst.muestra(punto(20,45)).estado, sospecha.estado)
  await reloj.avanzar(2500)
  const actual = gps('a', punto(40,45), T0+5000)
  inst.muestra(punto(40,45))
  gps('b', punto(500), T0+8000)
  gps('a', punto(0), T0)
  gps('a', punto(0), T0+5000)
  gps('a', punto(0), 0)
  assert.equal(origenes.a, actual)
  assert.deepEqual(pedidos,[actual])
  inst.recuperador.detener()
})

test('11B.1: volver a la ruta cancela el reintento sin perder Retry-After', async () => {
  const reloj = crearReloj()
  const inst = crearIntegracion({reloj, transport: async () => ({ok:false, retryAfterMs:60_000})})
  inst.muestra(punto(0))
  await reloj.avanzar(2500)
  inst.muestra(punto(20,45))
  await reloj.avanzar(2500)
  inst.muestra(punto(40,45))
  await asentar()
  const hasta = inst.recuperador.diagnostico().bloqueadoHasta
  assert.ok(hasta > reloj.ahora)
  await reloj.avanzar(2500)
  assert.equal(inst.muestra(punto(60)).estado, 'reincorporado')
  assert.equal(inst.recuperador.diagnostico().programado, false)
  assert.equal(inst.recuperador.diagnostico().bloqueadoHasta, hasta)
  await reloj.avanzar(5000)
  inst.muestra(punto(100,45))
  await reloj.avanzar(5000)
  assert.equal(inst.muestra(punto(140,45)).motivoBloqueo, 'retry-after')
  assert.equal(inst.eventos.solicitudes, 1)
  inst.recuperador.detener()
})
