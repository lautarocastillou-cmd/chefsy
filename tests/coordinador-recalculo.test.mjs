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

const {
  claveRutaCoordinador,
  crearCoordinadorRecalculo,
  recortarGeometriaDesdePunto,
} = await import('../lib/coordinador-recalculo.ts')

const punto = (norte, este = 0) => [
  -28.4628 + norte / 111_320,
  -65.7785 + este / (111_320 * Math.cos(-28.4628 * Math.PI / 180)),
]
const rutaBase = [punto(0), punto(100), punto(200)]
const demora = ms => new Promise(resolve => setTimeout(resolve, ms))

test('8B.3: clave estable, recorte desde punto actual y geometría acotada', async () => {
  const clave1 = claveRutaCoordinador(punto(0), punto(200), [punto(100)])
  const clave2 = claveRutaCoordinador(punto(0), punto(200), [punto(100)])
  assert.equal(clave1, clave2)
  assert.notEqual(clave1, claveRutaCoordinador(punto(0), punto(200)))
  const recorte = recortarGeometriaDesdePunto(rutaBase, punto(50))
  assert.equal(recorte.length, 3)
  assert.ok(Math.abs(recorte[0][0] - punto(50)[0]) < 1e-6)
  assert.ok(Math.abs(recorte[2][0] - punto(200)[0]) < 1e-6)
  assert.deepEqual(recortarGeometriaDesdePunto([], punto(0)), [])
  assert.deepEqual(recortarGeometriaDesdePunto(rutaBase, [999, 999]), [])

  const llamadas = []
  const coordinador = crearCoordinadorRecalculo({
    maxPuntosGeometria: 4,
    solicitarRuta: async solicitud => {
      llamadas.push(solicitud.clave)
      return Array.from({ length: 10 }, (_, i) => punto(i * 10))
    },
  })
  const viaje = coordinador.crearViaje({ id: 'v-acotado', firmaItinerario: 'f1' })
  const inicial = await viaje.solicitarInicial({ origen: punto(0), destino: punto(200) })
  assert.equal(inicial.estado, 'ok')
  assert.equal(llamadas.length, 1)
  assert.ok(inicial.puntos.length <= 4)
  assert.deepEqual(inicial.puntos[0], punto(0))
  assert.deepEqual(inicial.puntos[inicial.puntos.length - 1], punto(90))
  assert.equal(viaje.geometriaRestanteDesde(punto(40)).length > 0, true)
})

test('8B.3: caché, dedupe en vuelo, límite de concurrencia y eviction acotada', async () => {
  let llamadas = 0
  let activas = 0
  let maxActivas = 0
  const pendientes = []
  const coordinador = crearCoordinadorRecalculo({
    limiteConcurrencia: 2,
    maxCache: 2,
    maxPuntosGeometria: 20,
    solicitarRuta: async solicitud => {
      llamadas++
      activas++
      maxActivas = Math.max(maxActivas, activas)
      await new Promise(resolve => pendientes.push(resolve))
      activas--
      return [[solicitud.origen[0], solicitud.origen[1]], [solicitud.destino[0], solicitud.destino[1]]]
    },
  })

  const v1 = coordinador.crearViaje({ id: 'v1', firmaItinerario: 'f' })
  const p1 = v1.solicitarInicial({ origen: punto(0), destino: punto(100) })
  const v2 = coordinador.crearViaje({ id: 'v2', firmaItinerario: 'f' })
  const p2 = v2.solicitarInicial({ origen: punto(0), destino: punto(100) })
  await demora(0)
  assert.equal(llamadas, 1, 'solicitud idéntica en vuelo se deduplica')
  pendientes.shift()()
  const [r1, r2] = await Promise.all([p1, p2])
  assert.equal(r1.estado, 'ok')
  assert.equal(r2.estado, 'compartida')
  assert.equal(llamadas, 1)
  assert.equal(coordinador.metricas().deduplicadas, 1)

  const cache = await v2.solicitarInicial({ origen: punto(0), destino: punto(100) })
  assert.equal(cache.estado, 'cache')
  assert.equal(llamadas, 1)
  assert.equal(coordinador.metricas().cacheHits, 1)

  const destinos = [punto(300), punto(400)]
  const promesas = destinos.map(destino => {
    const viaje = coordinador.crearViaje({ id: 'v-' + destino[0], firmaItinerario: 'f' })
    return viaje.solicitarInicial({ origen: punto(0), destino })
  })
  await demora(10)
  assert.equal(maxActivas, 2)
  while (pendientes.length) {
    pendientes.shift()()
    await demora(0)
  }
  const resultados = await Promise.all(promesas)
  assert.ok(resultados.every(r => r.estado === 'ok'))
  assert.equal(maxActivas, 2)
  assert.equal(llamadas, 3)
  assert.equal(coordinador.metricas().geometriasEnCache, 2)

  // La primera clave quedó desalojada de la caché acotada.
  const recargaPromesa = coordinador.crearViaje({ id: 'v-re', firmaItinerario: 'f' })
    .solicitarInicial({ origen: punto(0), destino: punto(100) })
  await demora(0)
  pendientes.shift()()
  const recarga = await recargaPromesa
  assert.equal(recarga.estado, 'ok')
  assert.equal(llamadas, 4)
})

test('8B.3: invalidación por viaje/cadete/pedido/itinerario descarta respuestas tardías', async () => {
  let resolver = null
  let llamadas = 0
  let primera = true
  const coordinador = crearCoordinadorRecalculo({
    solicitarRuta: async () => {
      llamadas++
      if (!primera) return rutaBase
      primera = false
      return new Promise(resolve => { resolver = () => resolve(rutaBase) })
    },
  })
  const viaje = coordinador.crearViaje({
    id: 'v-inv', cadeteId: 'cad-1', pedidoId: 'ped-1', firmaItinerario: 'f1',
  })
  const pendiente = viaje.solicitarInicial({ origen: punto(0), destino: punto(200) })
  await demora(0)
  assert.equal(llamadas, 1)
  viaje.cambiarItinerario('f2')
  resolver()
  const resultado = await pendiente
  assert.equal(resultado.estado, 'descartada')
  assert.equal(resultado.motivoFallo, 'invalida')
  assert.equal(viaje.rutaActual, null)
  assert.equal(viaje.generacion, 1)
  assert.equal(coordinador.metricas().respuestasDescartadas, 1)

  const exitosa = await viaje.solicitarInicial({ origen: punto(0), destino: punto(210) })
  assert.equal(exitosa.estado, 'ok')
  assert.equal(viaje.rutaActual.length, 3)

  const otro = coordinador.crearViaje({ id: 'v-cad', cadeteId: 'cad-2', pedidoId: 'ped-2', firmaItinerario: 'fx' })
  await otro.solicitarInicial({ origen: punto(10), destino: punto(150) })
  const antes = otro.generacion
  coordinador.invalidarCadete('cad-2')
  assert.equal(otro.generacion, antes + 1)
  assert.equal(otro.rutaActual, null)
  const genPedido = viaje.generacion
  coordinador.invalidarPedido('ped-1')
  assert.equal(viaje.generacion, genPedido + 1)
  assert.equal(viaje.rutaActual, null)
  assert.equal(coordinador.metricas().geometriasEnCache, 0)
})

test('8B: una ráfaga reserva el presupuesto antes de esperar y comparte la misma clave', async () => {
  let llamadas = 0
  const coord = crearCoordinadorRecalculo({
    solicitarRuta: async () => { llamadas++; return rutaBase },
  })
  const viaje = coord.crearViaje({ id: 'rafaga', presupuestoRecalculos: 1 })
  const pedir = x => viaje.solicitarRecalculo({ origen: punto(x), destino: punto(200) })
  const estados = await Promise.all([pedir(0), pedir(0), pedir(50)])
  assert.deepEqual(estados.map(r => r.estado), ['ok', 'compartida', 'fallback'])
  assert.equal(estados[2].motivoFallo, 'presupuesto')
  assert.equal(viaje.recalculados, 1)
  assert.equal(llamadas, 1)
})

test('8B: una respuesta anterior no pisa una ruta nueva del mismo viaje', async () => {
  const pendientes = []
  const coord = crearCoordinadorRecalculo({
    solicitarRuta: ({ origen, destino }) => new Promise(resolve => {
      pendientes.push(() => resolve([origen, destino]))
    }),
  })
  const viaje = coord.crearViaje({ id: 'orden' })
  const inicial = viaje.solicitarInicial({ origen: punto(0), destino: punto(200) })
  const nueva = viaje.solicitarRecalculo({ origen: punto(50), destino: punto(200) })
  await demora(0)
  pendientes[1]()
  const vigente = await nueva
  pendientes[0]()
  assert.equal((await inicial).estado, 'descartada')
  assert.deepEqual(viaje.rutaActual, vigente.puntos)
  assert.equal(coord.metricas().geometriasEnCache, 1)
})

test('8B: una solicitud fallida no permite reintentos ilimitados', async () => {
  const coord = crearCoordinadorRecalculo({ solicitarRuta: async () => { throw new Error('fallo') } })
  const viaje = coord.crearViaje({ id: 'fallo', presupuestoRecalculos: 1 })
  const datos = { origen: punto(0), destino: punto(200) }
  assert.equal((await viaje.solicitarRecalculo(datos)).motivoFallo, 'error')
  assert.equal((await viaje.solicitarRecalculo(datos)).motivoFallo, 'presupuesto')
  assert.equal(coord.metricas().solicitudesRed, 1)
})

test('8B.3: presupuesto por viaje, timeout, circuito, fallback y recuperación', async () => {
  let llamadas = 0
  let reloj = 1000
  let colgar = false
  let fallar = false
  const coordinador = crearCoordinadorRecalculo({
    timeoutMs: 5,
    umbralCircuitoFallos: 2,
    cooldownCircuitoMs: 100,
    ahora: () => reloj,
    solicitarRuta: async solicitud => {
      llamadas++
      if (colgar) await new Promise(() => {})
      if (fallar) throw new Error('falla local')
      return [[solicitud.origen[0], solicitud.origen[1]], [solicitud.destino[0], solicitud.destino[1]]]
    },
  })
  const viaje = coordinador.crearViaje({
    id: 'v-presupuesto', firmaItinerario: 'f', presupuestoRecalculos: 2,
  })
  const inicial = await viaje.solicitarInicial({ origen: punto(0), destino: punto(100) })
  assert.equal(inicial.estado, 'ok')
  assert.equal(viaje.recalculados, 0)
  assert.equal((await viaje.solicitarRecalculo({ origen: punto(10), destino: punto(100) })).estado, 'ok')
  assert.equal((await viaje.solicitarRecalculo({ origen: punto(20), destino: punto(100) })).estado, 'ok')
  const agotado = await viaje.solicitarRecalculo({ origen: punto(30), destino: punto(100) })
  assert.equal(agotado.estado, 'fallback')
  assert.equal(agotado.motivoFallo, 'presupuesto')
  assert.equal(viaje.recalculados, 2)
  assert.equal(llamadas, 3)

  const viajeCircuito = coordinador.crearViaje({ id: 'v-circuito', firmaItinerario: 'f' })
  colgar = true
  const t1 = await viajeCircuito.solicitarInicial({ origen: punto(500), destino: punto(600) })
  assert.equal(t1.estado, 'fallback')
  assert.equal(t1.motivoFallo, 'timeout')
  assert.equal(coordinador.metricas().timeouts, 1)
  const t2 = await viajeCircuito.solicitarInicial({ origen: punto(520), destino: punto(620) })
  assert.equal(t2.motivoFallo, 'timeout')
  const abierto = await viajeCircuito.solicitarInicial({ origen: punto(540), destino: punto(640) })
  assert.equal(abierto.motivoFallo, 'circuito')
  assert.equal(coordinador.metricas().circuitoAbierto, 1)
  const llamadasAntes = llamadas
  reloj += 101
  colgar = false
  const recuperado = await viajeCircuito.solicitarInicial({ origen: punto(560), destino: punto(660) })
  assert.equal(recuperado.estado, 'ok')
  assert.ok(llamadas > llamadasAntes)

  fallar = true
  const error = await viajeCircuito.solicitarRecalculo({ origen: punto(580), destino: punto(680) })
  assert.equal(error.estado, 'fallback')
  assert.equal(error.motivoFallo, 'error')
  assert.equal(coordinador.metricas().errores, 1)
})
