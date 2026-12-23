import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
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

const { crearMedidorCuadros } = await import('../lib/metricas-cuadros.ts')
const { avanzarCuadroDemo, prepararInicioDemo, rutaDemoGps } = await import('../lib/circuito-demo-gps.ts')

const {
  calendariosLaboratorioIguales,
  compararMotoresLaboratorio,
  compararMotoresLaboratorioAsync,
  crearSimuladorLaboratorio,
  ejecutarSimulacionLaboratorio,
  generarRutaSintetica,
  intervaloEfectivoLaboratorio,
  normalizarConfiguracionLaboratorio,
  CONSTANTES_LABORATORIO,
} = await import('../lib/laboratorio-gps.ts')

test('demo de calles: primer movimiento, mismo recorrido al reiniciar y salida distinta por cadete', () => {
  const rutasDemo = Array.from({length:20}, (_, i) => rutaDemoGps(i))
  assert.equal(new Set(rutasDemo.map(r => r[0].join(','))).size, 20)
  const sim = crearSimuladorLaboratorio({ rutasDemo, intervaloGpsMs: 5000, velocidadKmh: 40 })
  const origen = sim.estado().cadetes[0].visible
  assert.deepEqual(origen, rutasDemo[0][0])
  prepararInicioDemo(sim)
  for(let i=0;i<12;i++) sim.avanzarSimulacion(250)
  const tiempo = sim.estado().metricas.tiempoSimuladoMs
  prepararInicioDemo(sim)
  assert.equal(sim.estado().metricas.tiempoSimuladoMs, tiempo)
  assert.equal(sim.estado().metricas.muestrasRecibidas, 1)
  assert.notDeepEqual(sim.estado().cadetes[0].visible, origen)
  sim.reiniciar()
  assert.deepEqual(sim.estado().cadetes[0].visible, origen)
  assert.deepEqual(sim.rutas()[0].puntos, rutasDemo[0])
})

test('demo: cuadros de un segundo conservan el reloj y los bloqueos largos tienen límite', () => {
  const sim = crearSimuladorLaboratorio({ rutasDemo: [rutaDemoGps(0)] })
  avanzarCuadroDemo(sim, 1000, 1)
  avanzarCuadroDemo(sim, 1000, 2)
  assert.ok(Math.abs(sim.estado().metricas.tiempoSimuladoMs - 3000) < 16)
  avanzarCuadroDemo(sim, 60_000, 1)
  assert.ok(Math.abs(sim.estado().metricas.tiempoSimuladoMs - 4250) < 16)
})

test('6C: rutas sintéticas deterministas y ubicadas en SFVC', () => {
  const r1 = generarRutaSintetica(1234, 0)
  const r2 = generarRutaSintetica(1234, 0)
  const r3 = generarRutaSintetica(1235, 0)
  assert.deepEqual(r1, r2)
  assert.notDeepEqual(r1, r3)
  assert.ok(r1.length >= 8)
  for (const [lat, lng] of r1) {
    assert.ok(Math.abs(lat - CONSTANTES_LABORATORIO.LAT_LOCAL) < 0.02)
    assert.ok(Math.abs(lng - CONSTANTES_LABORATORIO.LNG_LOCAL) < 0.02)
  }
  const rutas = [0, 1, 2].map(i => JSON.stringify(generarRutaSintetica(1234, i)))
  assert.equal(new Set(rutas).size, 3, 'cada cadete tiene su recorrido propio')
})

test('6C: una simulación normal mantiene movimiento continuo y métricas acotadas', () => {
  const r = ejecutarSimulacionLaboratorio({
    cadetes: 1,
    velocidadKmh: 40,
    intervaloGpsMs: 5000,
    semaforos: false,
    semilla: 99,
  }, 90_000)
  const m = r.metricas
  assert.ok(m.muestrasRecibidas >= 10, 'llegaron muestras: ' + m.muestrasRecibidas)
  assert.ok(m.mayorSaltoVisualM < 1.5, 'sin saltos visuales: ' + m.mayorSaltoVisualM)
  assert.ok(m.tiempoDetenidoIncorrectoMs < 3000, 'no se congela circulando: ' + m.tiempoDetenidoIncorrectoMs)
  assert.equal(m.movimientoFicticioMs, 0, 'no hay movimiento sin cola confirmada')
  assert.ok(m.desviacionTrayectoriaM < 12, 'sigue la trayectoria sintética: ' + m.desviacionTrayectoriaM)
  assert.ok(m.bufferPromedioMs < 1000, 'red estable sin demora excesiva: ' + m.bufferPromedioMs)
  assert.equal(m.cadetesActivos, 1)
  assert.ok(Number.isFinite(m.procesamientoMotorPromedioMs) && m.procesamientoMotorPromedioMs >= 0)
  assert.equal(r.cadetes.length, 1)
})

test('6C: la simulación es determinista con la misma semilla', () => {
  const cfg = { cadetes: 1, intervaloGpsMs: 2500, jitterRedMs: 700, perdidaPaquetesPct: 15, semilla: 777, semaforos: true }
  const r1 = ejecutarSimulacionLaboratorio(cfg, 30_000)
  const r2 = ejecutarSimulacionLaboratorio(cfg, 30_000)
  for (const clave of ['muestrasRecibidas', 'muestrasDescartadas', 'paquetesPerdidos', 'mayorSaltoVisualM', 'desviacionTrayectoriaM', 'bufferPromedioMs', 'consultasRespaldoSimuladas']) {
    assert.equal(r1.metricas[clave], r2.metricas[clave], clave)
  }
  const pos1 = r1.cadetes.map(c => c.visible)
  const pos2 = r2.cadetes.map(c => c.visible)
  assert.deepEqual(pos1, pos2)
})

test('6C: jitter, pérdida y fuera de orden aumentan el buffer y las descartadas sin romper el movimiento', () => {
  const estable = ejecutarSimulacionLaboratorio({
    cadetes: 1, intervaloGpsMs: 2500, semilla: 55, semaforos: false,
  }, 60_000)
  const adverso = ejecutarSimulacionLaboratorio({
    cadetes: 1, intervaloGpsMs: 2500, jitterRedMs: 900, perdidaPaquetesPct: 20,
    senalIrregular: true, fueraDeOrden: true, semilla: 55, semaforos: false,
  }, 60_000)
  assert.ok(adverso.metricas.paquetesPerdidos > 0, 'se simulan pérdidas')
  assert.ok(adverso.metricas.bufferPromedioMs > estable.metricas.bufferPromedioMs,
    'el buffer crece en red adversa')
  assert.ok(adverso.metricas.muestrasDescartadas > 0, 'se descartan muestras viejas o inválidas')
  assert.ok(adverso.metricas.mayorSaltoNoResyncM < 4, 'sin teletransportes fuera de resincronización: ' + adverso.metricas.mayorSaltoNoResyncM)
  assert.equal(adverso.metricas.movimientoFicticioMs, 0)
})

test('6C: los modos de presupuesto espacian la cadencia efectiva', () => {
  const normal = normalizarConfiguracionLaboratorio({ intervaloGpsMs: 2500, modoPresupuesto: 'normal' })
  const ahorro = normalizarConfiguracionLaboratorio({ intervaloGpsMs: 2500, modoPresupuesto: 'ahorro' })
  const emergencia = normalizarConfiguracionLaboratorio({ intervaloGpsMs: 2500, modoPresupuesto: 'emergencia' })
  assert.equal(intervaloEfectivoLaboratorio(normal), 2500)
  assert.equal(intervaloEfectivoLaboratorio(ahorro), 8000)
  assert.equal(intervaloEfectivoLaboratorio(emergencia), 15_000)
  const rNormal = ejecutarSimulacionLaboratorio({ ...normal, cadetes: 1, semilla: 11, semaforos: false }, 60_000)
  const rAhorro = ejecutarSimulacionLaboratorio({ ...ahorro, cadetes: 1, semilla: 11, semaforos: false }, 60_000)
  assert.ok(rNormal.metricas.muestrasRecibidas > rAhorro.metricas.muestrasRecibidas)
})

test('6C: escenarios de corrección, desvío, recuperación y cambio de cadete', () => {
  const r = ejecutarSimulacionLaboratorio({
    cadetes: 1, intervaloGpsMs: 2500, semaforos: false,
    correccionBrusca: true, desvio: true, recuperacionSenal: true, cambioCadete: true,
    fueraDeOrden: true, semilla: 42,
  }, 95_000)
  const m = r.metricas
  assert.ok(m.correccionesImportantes >= 2, 'corrección brusca y recuperación registradas')
  assert.equal(m.cambiosCadete, 1)
  assert.ok(m.muestrasDescartadas >= 1)
  assert.ok(m.mayorSaltoNoResyncM < 30, 'la animación ordinaria no produce saltos absurdos: ' + m.mayorSaltoNoResyncM)
  assert.ok(m.resincronizaciones >= 1, 'la recuperación grande se resincroniza de forma visible')
  assert.equal(m.movimientoFicticioMs, 0)
})

test('6C: detención prolongada y semáforos se reflejan en el estado simulado', () => {
  const sim = crearSimuladorLaboratorio({
    cadetes: 1, intervaloGpsMs: 2500, semaforos: true, detencionProlongada: true,
    velocidadKmh: 40, semilla: 8,
  })
  let huboSemaforo = false
  let huboProlongada = false
  let quietoVisualMientrasVerdadero = 0
  for (let t = 0; t < 120_000; t += 16) {
    sim.avanzarSimulacion(16)
    if (t % 160 === 0) {
      const c = sim.estado().cadetes[0]
      if (c.detenido) huboProlongada = huboProlongada || c.prolongada
      if (c.detenido && !c.prolongada) huboSemaforo = true
      if (c.velocidadVerdaderaMs > 1 && c.velocidadVisualMs < 0.5 && t > 3000) quietoVisualMientrasVerdadero++
    }
  }
  assert.ok(huboProlongada, 'se simula la detención prolongada')
  assert.ok(huboProlongada || huboSemaforo)
  const m = sim.estado().metricas
  assert.ok(m.muestrasDescartadas >= 0)
  assert.ok(quietoVisualMientrasVerdadero < 50)
})

test('6C: veinte cadetes simultáneos sin red externa ni consultas productivas', async () => {
  const fetchOriginal = globalThis.fetch
  let llamadasFetch = 0
  globalThis.fetch = async () => { llamadasFetch++; throw new Error('fetch prohibido en simulación') }
  try {
    const inicio = Date.now()
    const r = ejecutarSimulacionLaboratorio({
      cadetes: 20, intervaloGpsMs: 5000, velocidadKmh: 40, semilla: 314,
      semaforos: false, jitterRedMs: 300, perdidaPaquetesPct: 10,
    }, 25_000)
    const duracion = Date.now() - inicio
    assert.equal(llamadasFetch, 0, 'la simulación no usa la red')
    assert.equal(r.metricas.cadetesActivos, 20)
    assert.equal(r.cadetes.length, 20)
    assert.equal(new Set(r.cadetes.map(c => c.id)).size, 20)
    assert.ok(r.metricas.muestrasRecibidas >= 60)
    assert.ok(r.metricas.mayorSaltoNoResyncM < 5)
    assert.ok(duracion < 5000, 'procesamiento oportuno en Node: ' + duracion + ' ms')
  } finally {
    globalThis.fetch = fetchOriginal
  }
})

test('6D.1: el medidor registra duraciones reales de 16, 33, 100 y 250 ms sin recortar', () => {
  const medidor = crearMedidorCuadros({ ventanaMs: 1500 })
  const duraciones = [16.67, 33, 100, 250]
  let t = 0
  for (let i = 0; i < 25; i++) {
    for (const d of duraciones) {
      t += d
      medidor.registrar(d, t)
    }
  }
  const r = medidor.resumen()
  assert.equal(r.cuadros, 100)
  assert.equal(r.p95Ms, 250, 'P95 detecta los cuadros lentos reales')
  assert.equal(r.p99Ms, 250, 'P99 detecta los cuadros lentos reales')
  assert.equal(r.cuadrosSobre50Ms, 50, '100 y 250 superan 50 ms')
  assert.equal(r.cuadrosSobre100Ms, 25, 'solo 250 supera 100 ms')
  assert.ok(r.p99Ms > 50, 'ya no está limitado artificialmente a 50 ms')
})

test('6D.1: FPS promedio en ventana móvil estable y reinicio tras recuperar visibilidad', () => {
  const medidor = crearMedidorCuadros({ ventanaMs: 1000 })
  let t = 0
  for (let i = 0; i < 120; i++) {
    t += 16.67
    medidor.registrar(16.67, t)
  }
  const estable = medidor.resumen()
  assert.ok(estable.fpsPromedio > 58 && estable.fpsPromedio < 62, 'FPS estable: ' + estable.fpsPromedio)
  for (let i = 0; i < 20; i++) {
    t += 250
    medidor.registrar(250, t)
  }
  const lento = medidor.resumen()
  assert.ok(lento.fpsPromedio < 8, 'la ventana móvil refleja los cuadros lentos: ' + lento.fpsPromedio)
  assert.equal(lento.cuadrosSobre100Ms, 20)
  medidor.reiniciarVentana()
  const ventana = medidor.resumen()
  assert.equal(ventana.fpsPromedio, 0, 'la ventana de FPS se reinicia')
  assert.equal(ventana.cuadrosSobre100Ms, 20, 'los contadores de cuadros lentos se conservan')
  medidor.reiniciar()
  const limpio = medidor.resumen()
  assert.equal(limpio.cuadros, 0)
  assert.equal(limpio.fpsPromedio, 0)
  assert.equal(limpio.p95Ms, 0)
  assert.equal(limpio.cuadrosSobre50Ms, 0)
  assert.equal(limpio.cuadrosSobre100Ms, 0)
})

test('6D.3: las métricas contabilizan silencios, cola agotada y resincronizaciones', () => {
  const r = ejecutarSimulacionLaboratorio({
    cadetes: 1, intervaloGpsMs: 2500, velocidadKmh: 40, semaforos: false,
    recuperacionSenal: true, semilla: 42,
  }, 70_000)
  const m = r.metricas
  assert.ok(m.tiempoDetenidoEsperandoDatosMs > 1000, 'contabiliza espera de datos: ' + m.tiempoDetenidoEsperandoDatosMs)
  assert.ok(m.tiempoDetenidoIncorrectoMs >= 0)
  assert.ok(m.tiempoDetenidoIncorrectoMs < m.tiempoDetenidoEsperandoDatosMs)
  assert.ok(m.latenciaVisualMs > 0)
  assert.ok(m.resincronizaciones >= 1, 'la vuelta tras el silencio queda resincronizada')
  assert.equal(m.movimientoFicticioMs, 0)
})

test('6D.4: comparación A/B entrega ambos motores las mismas muestras y métricas finitas', () => {
  const base = {
    cadetes: 1, velocidadKmh: 40, semaforos: false, semilla: 555,
    jitterRedMs: 3000, perdidaPaquetesPct: 30, recuperacionSenal: true,
    correccionBrusca: true, desvio: true, fueraDeOrden: true, cambioCadete: true,
  }
  for (const intervaloGpsMs of [2500, 5000, 8000, 15000]) {
    const comp = compararMotoresLaboratorio({ ...base, intervaloGpsMs }, 30_000)
    assert.equal(comp.mismasMuestras, true, 'mismas muestras para ' + intervaloGpsMs)
    assert.equal(comp.nuevo.muestrasRecibidas, comp.legado.muestrasRecibidas)
    assert.equal(comp.nuevo.paquetesPerdidos, comp.legado.paquetesPerdidos)
    assert.ok(comp.nuevo.bufferPromedioMs > 0)
    assert.equal(comp.legado.bufferPromedioMs, 0)
    for (const motor of [comp.nuevo, comp.legado]) {
      for (const clave of [
        'mayorSaltoVisualM', 'mayorSaltoNoResyncM', 'resincronizaciones',
        'tiempoDetenidoIncorrectoMs', 'movimientoFicticioMs', 'latenciaVisualMs',
        'desviacionTrayectoriaM', 'desviacionVelocidadKmh', 'variacionVelocidadKmh',
        'vibracionDetencionMs', 'desviacionTrayectoriaM', 'procesamientoMotorPromedioMs',
      ]) {
        assert.ok(Number.isFinite(motor[clave]), clave + ' finito')
      }
      assert.equal(motor.movimientoFicticioMs, 0)
    }
  }
  const comp20 = compararMotoresLaboratorio({ ...base, cadetes: 20, intervaloGpsMs: 5000 }, 15_000)
  assert.equal(comp20.mismasMuestras, true)
  assert.equal(comp20.nuevo.muestrasRecibidas, comp20.legado.muestrasRecibidas)
})

test('6E.3: el calendario sintético es causal y conserva orden, coordenadas y precisión', () => {
  const sim = crearSimuladorLaboratorio({
    cadetes: 4, intervaloGpsMs: 2500, jitterRedMs: 1200, perdidaPaquetesPct: 15,
    fueraDeOrden: true, senalIrregular: true, precisionGpsM: 45, semilla: 20261221,
    semaforos: false,
  }, { duracionMaximaMs: 40_000 })
  for (let t = 0; t < 30_000; t += 16) sim.avanzarSimulacion(16)
  const cal = sim.calendario()
  assert.ok(cal.length > 0)
  let huboRetraso = false
  const ultimaLlegada = new Map()
  for (const ev of cal) {
    assert.ok(ev.llegadaMs >= ev.tiempoVerdaderoMs,
      'la muestra nunca llega antes de generarse: ' + ev.llegadaMs + ' < ' + ev.tiempoVerdaderoMs)
    if (ev.llegadaMs > ev.tiempoVerdaderoMs) huboRetraso = true
    assert.ok(Number.isFinite(ev.tServidor))
    assert.equal(ev.precision, 45)
    assert.ok(Number.isFinite(ev.punto[0]) && Number.isFinite(ev.punto[1]))
    const previa = ultimaLlegada.get(ev.cadeteId)
    if (previa !== undefined) assert.ok(ev.llegadaMs >= previa, 'orden por llegada')
    ultimaLlegada.set(ev.cadeteId, ev.llegadaMs)
  }
  assert.ok(huboRetraso, 'el jitter añade latencia causal')
  assert.ok(cal.some(ev => ev.banderas.fueraDeOrden), 'se conserva el caso fuera de orden')

  // Sin condiciones extra, todo retraso de jitter queda en [0, jitterRedMs].
  const limpio = crearSimuladorLaboratorio({
    cadetes: 1, intervaloGpsMs: 2500, jitterRedMs: 700, semilla: 5, semaforos: false,
  }, { duracionMaximaMs: 20_000 })
  for (const ev of limpio.calendario()) {
    const retraso = ev.llegadaMs - ev.tiempoVerdaderoMs
    assert.ok(retraso >= 0 && retraso <= 700, 'retraso causal acotado: ' + retraso)
  }
})

test('6E.3: A/B compara el calendario completo y no sólo los conteos', () => {
  const base = {
    cadetes: 5, velocidadKmh: 40, semaforos: false, semilla: 808,
    jitterRedMs: 900, perdidaPaquetesPct: 20, recuperacionSenal: true,
    correccionBrusca: true, desvio: true, fueraDeOrden: true, cambioCadete: true,
  }
  const comp = compararMotoresLaboratorio({ ...base, intervaloGpsMs: 2500 }, 30_000)
  assert.equal(comp.calendarioIgual, true)
  assert.equal(comp.mismasMuestras, true)
  assert.ok(comp.eventosCalendario > 0)
  assert.equal(comp.nuevo.muestrasRecibidas, comp.legado.muestrasRecibidas)
  const simA = crearSimuladorLaboratorio({ ...base, intervaloGpsMs: 2500, motor: 'nuevo' }, { duracionMaximaMs: 30_000 })
  const simB = crearSimuladorLaboratorio({ ...base, intervaloGpsMs: 2500, motor: 'legado' }, { duracionMaximaMs: 30_000 })
  const calA = simA.calendario()
  const calB = simB.calendario()
  assert.equal(calendariosLaboratorioIguales(calA, calB), true)
  const alterado = calA.map((ev, i) => i === 0 ? { ...ev, punto: [ev.punto[0] + 0.0001, ev.punto[1]] } : ev)
  assert.equal(calendariosLaboratorioIguales(calA, alterado), false, 'detecta cambios de coordenadas')
  const alteradoTs = calA.map((ev, i) => i === 1 ? { ...ev, tServidor: ev.tServidor + 1 } : ev)
  assert.equal(calendariosLaboratorioIguales(calA, alteradoTs), false, 'detecta cambios de timestamp')
})

test('6E.3: comparación A/B asíncrona cede el hilo, reporta progreso y se cancela', async () => {
  const progreso = []
  let ticks = 0
  const timer = setInterval(() => { ticks++ }, 0)
  try {
    const comp = await compararMotoresLaboratorioAsync({
      cadetes: 20, intervaloGpsMs: 5000, velocidadKmh: 40, semilla: 314,
      semaforos: false, jitterRedMs: 300, perdidaPaquetesPct: 10,
    }, 30_000, { alProgreso: p => progreso.push(p) })
    assert.ok(comp)
    assert.equal(comp.mismasMuestras, true)
    assert.equal(comp.calendarioIgual, true)
    assert.ok(progreso.length > 1, 'avanza por lotes')
    assert.ok(progreso.every((p, i) => i === 0 || p >= progreso[i - 1]))
    assert.equal(progreso.at(-1), 1)
    assert.ok(ticks > 0, 'devolvió el hilo al navegador entre lotes')
  } finally {
    clearInterval(timer)
  }
  let consultas = 0
  const cancelada = await compararMotoresLaboratorioAsync({
    cadetes: 20, intervaloGpsMs: 5000, semilla: 314, semaforos: false,
  }, 30_000, { pasosPorLote: 8, cancelado: () => ++consultas > 2 })
  assert.equal(cancelada, null)
  assert.ok(consultas >= 2)
})

test('6E.3: tiempos normalizados por cadete muestran flota, porcentaje y latencia separada', () => {
  const r = ejecutarSimulacionLaboratorio({
    cadetes: 20, intervaloGpsMs: 2500, velocidadKmh: 40, semaforos: false,
    recuperacionSenal: true, correccionBrusca: true, semilla: 42,
  }, 70_000)
  const m = r.metricas
  const n = m.cadetesActivos
  assert.equal(n, 20)
  const cerca = (a, b, eps = 1e-6, msg = '') =>
    assert.ok(Math.abs(a - b) <= eps, (msg || 'valor') + ': ' + a + ' vs ' + b)
  cerca(m.tiempoDetenidoIncorrectoFlotaMs, m.tiempoDetenidoIncorrectoMs * n, 1e-6, 'detenido con cola')
  cerca(m.tiempoDetenidoEsperandoDatosFlotaMs, m.tiempoDetenidoEsperandoDatosMs * n, 1e-6, 'esperando datos')
  cerca(m.movimientoFicticioFlotaMs, m.movimientoFicticioMs * n, 1e-6, 'movimiento ficticio')
  cerca(m.vibracionDetencionFlotaMs, m.vibracionDetencionMs * n, 1e-6, 'vibración')
  const flotaTotal = m.tiempoSimuladoMs * n
  cerca(m.porcentajeTiempoDetenidoIncorrecto, m.tiempoDetenidoIncorrectoFlotaMs / flotaTotal * 100, 1e-4, '% con cola')
  cerca(m.porcentajeTiempoDetenidoEsperandoDatos, m.tiempoDetenidoEsperandoDatosFlotaMs / flotaTotal * 100, 1e-4, '% esperando')
  cerca(m.porcentajeVibracionDetencion, m.vibracionDetencionFlotaMs / flotaTotal * 100, 1e-4, '% vibración')
  cerca(m.latenciaVisualMs, m.latenciaColaMs + m.latenciaEsperaDatosMs, 1e-6, 'latencia separada')
  assert.ok(m.tiempoDetenidoEsperandoDatosMs > 0)
  assert.ok(m.porcentajeTiempoDetenidoEsperandoDatos > 0)
  assert.ok(m.tiempoDetenidoIncorrectoMs >= 0)
  assert.ok(m.tiempoDetenidoIncorrectoMs < m.tiempoDetenidoEsperandoDatosMs)
  assert.equal(m.correccionesAplicadas + m.correccionesRetenidas, m.correccionesImportantes)
  cerca(m.resincronizacionesPorCadete, m.resincronizaciones / n, 1e-9, 'resync/cadete')
  cerca(m.correccionesImportantesPorCadete, m.correccionesImportantes / n, 1e-9, 'correcciones/cadete')
})

test('6E.3: las resincronizaciones no contaminan la velocidad del laboratorio', () => {
  const r = ejecutarSimulacionLaboratorio({
    cadetes: 1, intervaloGpsMs: 2500, velocidadKmh: 40, semaforos: false,
    recuperacionSenal: true, correccionBrusca: true, semilla: 42,
  }, 70_000)
  const m = r.metricas
  assert.ok(m.resincronizaciones >= 1)
  assert.ok(Number.isFinite(m.desviacionVelocidadKmh) && m.desviacionVelocidadKmh < 50,
    'desviación de velocidad acotada: ' + m.desviacionVelocidadKmh)
  assert.ok(Number.isFinite(m.variacionVelocidadKmh) && m.variacionVelocidadKmh < 30,
    'variación de velocidad acotada: ' + m.variacionVelocidadKmh)
})

test('6E.3: la UI del laboratorio usa A/B asíncrono, duración 90/120 s y señal de resincronización', async () => {
  const ui = await fs.readFile(new URL('../components/maptest/LaboratorioSimulacion.tsx', import.meta.url), 'utf8')
  assert.match(ui, /DURACIONES_AB = \[90_000, 120_000\]/)
  assert.match(ui, /compararMotoresLaboratorioAsync/)
  assert.doesNotMatch(ui, /compararMotoresLaboratorio\(/)
  assert.match(ui, /duracionAB/)
  assert.match(ui, /Calculando comparación A\/B/)
  assert.match(ui, /resincronizarMarcador/)
  assert.match(ui, /actualizarDestinoResincronizacion/)
  assert.match(ui, /cancelarResincronizacion/)
  assert.doesNotMatch(ui, /capaSenalesRef/)
  assert.match(ui, /Resincronización/)
  assert.match(ui, /Resync lógico/)
  assert.match(ui, /transición visual efectiva/)
  assert.match(ui, /textoFlota/)
  const css = await fs.readFile(new URL('../app/globals.css', import.meta.url), 'utf8')
  assert.match(css, /\.chefsy-gps-resync-quieto/)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.chefsy-gps-resync/)
})

test('6E.4: baseline Astra reproduce latencia y salto con cero resincronizaciones', () => {
  const esperados = [
    { intervaloGpsMs: 2500, salto: 0.22, latenciaS: 2.74 },
    { intervaloGpsMs: 5000, salto: 0.26, latenciaS: 5.13 },
    { intervaloGpsMs: 8000, salto: 0.26, latenciaS: 7.91 },
    { intervaloGpsMs: 15000, salto: 0.26, latenciaS: 14.13 },
  ]
  for (const caso of esperados) {
    const comp = compararMotoresLaboratorio({
      cadetes: 1, velocidadKmh: 40, intervaloGpsMs: caso.intervaloGpsMs,
      semaforos: false, jitterRedMs: 0, perdidaPaquetesPct: 0,
      semilla: 20261220, detencionProlongada: false, recuperacionSenal: false,
      correccionBrusca: false, desvio: false, fueraDeOrden: false, cambioCadete: false,
    }, 90_000)
    const m = comp.nuevo
    assert.ok(Math.abs(m.mayorSaltoVisualM - caso.salto) < 0.02,
      'salto ' + caso.intervaloGpsMs + ': ' + m.mayorSaltoVisualM)
    assert.ok(Math.abs(m.latenciaVisualMs / 1000 - caso.latenciaS) < 0.02,
      'latencia ' + caso.intervaloGpsMs + ': ' + m.latenciaVisualMs / 1000)
    assert.equal(m.resincronizaciones, 0)
    assert.ok(m.mayorSaltoNoResyncM < 1)
    assert.equal(m.tiempoDetenidoEsperandoDatosMs, 0)
    assert.equal(m.tiempoDetenidoIncorrectoMs, 0)
    assert.equal(m.movimientoFicticioMs, 0)
    assert.equal(comp.calendarioIgual, true)
    assert.equal(comp.mismasMuestras, true)
  }
})

test('6E.4: recuperación de 45 a 65 s presenta resincronización controlada', () => {
  for (const intervaloGpsMs of [2500, 5000, 15000]) {
    const comp = compararMotoresLaboratorio({
      cadetes: 1, velocidadKmh: 40, intervaloGpsMs,
      semaforos: false, jitterRedMs: 0, perdidaPaquetesPct: 0, semilla: 20261220,
      detencionProlongada: false, recuperacionSenal: true, correccionBrusca: false,
      desvio: false, fueraDeOrden: false, cambioCadete: false,
    }, 90_000)
    const m = comp.nuevo
    assert.equal(comp.calendarioIgual, true)
    assert.equal(comp.mismasMuestras, true)
    assert.ok(m.resincronizaciones >= 1, 'marca la recuperación como resincronización')
    assert.ok(m.correccionesImportantes >= 1)
    assert.ok(m.correccionesAplicadas >= 1)
    assert.ok(m.mayorSaltoVisualM > 100, 'el salto de recuperación es visible: ' + m.mayorSaltoVisualM)
    assert.ok(m.mayorSaltoNoResyncM < 5, 'sin teletransportes no señalados: ' + m.mayorSaltoNoResyncM)
    assert.ok(m.variacionVelocidadKmh < 30, 'velocidad acotada: ' + m.variacionVelocidadKmh)
    assert.ok(m.tiempoDetenidoEsperandoDatosMs > 10_000)
    assert.equal(comp.legado.resincronizaciones, 0)
  }
})

test('6E.4: el script reproducible soporta baseline y escenarios limpio/estrés', async () => {
  const script = await fs.readFile(new URL('../scripts/comparar-motores-gps.mjs', import.meta.url), 'utf8')
  assert.match(script, /args\.has\('baseline'\)/)
  assert.match(script, /FLAGS_LIMPIO/)
  assert.match(script, /FLAGS_ESTRES/)
  assert.match(script, /escenarioPedido/)
  assert.match(script, /Recuperación de señal 45–65 s/)
})

test('6F.4: A/B conserva calendario causal en ráfagas, atrasos y recuperación con cola', () => {
  const cfg = {
    cadetes: 5, velocidadKmh: 40, intervaloGpsMs: 2500, jitterRedMs: 2000,
    perdidaPaquetesPct: 20, fueraDeOrden: true, recuperacionSenal: true,
    correccionBrusca: true, desvio: true, semaforos: true, detencionProlongada: true,
    cambioCadete: true, semilla: 909,
  }
  const comp = compararMotoresLaboratorio(cfg, 90_000)
  assert.equal(comp.calendarioIgual, true)
  assert.equal(comp.mismasMuestras, true)
  for (const motor of [comp.nuevo, comp.legado]) {
    assert.equal(motor.movimientoFicticioMs, 0)
    assert.ok(Number.isFinite(motor.mayorSaltoNoResyncM) && motor.mayorSaltoNoResyncM < 20,
      'sin teletransportes no señalados: ' + motor.mayorSaltoNoResyncM)
  }
  assert.ok(comp.nuevo.resincronizaciones >= 1, 'la recuperación se resincroniza')
  assert.equal(comp.legado.resincronizaciones, 0)
  const sim = crearSimuladorLaboratorio(cfg, { duracionMaximaMs: 90_000 })
  for (let t = 0; t < 90_000; t += 16) sim.avanzarSimulacion(16)
  const cal = sim.calendario()
  assert.ok(cal.some(ev => ev.banderas.fueraDeOrden), 'hay timestamps atrasados')
  assert.ok(cal.some(ev => ev.banderas.recuperacion), 'hay recuperación')
  for (const ev of cal) {
    assert.ok(ev.llegadaMs >= ev.tiempoVerdaderoMs, 'nunca llega antes de generarse')
  }
})
