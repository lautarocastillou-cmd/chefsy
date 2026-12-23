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

const {
  ajustarMuestrasHistorial,
  analizarRecorridoHistorial,
  duracionReproduccionHistorial,
  metricasMotorPorModo,
  simularMotorHistorial,
  posicionObservadaEnTiempo,
  posicionMotorEnTiempo,
  indiceMuestraEnTiempo,
  indiceCuadroEnTiempo,
  hayResyncEnRango,
  siguienteTiempoReproductor,
  firmaCalendarioHistorial,
  MAX_DURACION_SIMULACION_HISTORIAL_MS,
  VELOCIDADES_HISTORIAL,
  PASO_SIMULACION_HISTORIAL_MS,
} = await import('../lib/reproductor-historial.ts')

const T0 = Date.UTC(2026, 11, 20, 12, 0, 0)
const latBase = -28.4628
const lngBase = -65.7785
const punto = (norte) => ({
  lat: latBase + norte / 111_320,
  lng: lngBase,
})
const muestra = (relMs, norte, extra = {}) => ({ t: T0 + relMs, ...punto(norte), ...extra })
const recorrido = (id, muestras, etiquetas = ['corto']) => ({
  id, observado: true, reconstruido: false, etiquetas, muestras,
})

test('7B: análisis observado y comparación de motores con calendario idéntico', () => {
  const muestras = Array.from({ length: 10 }, (_, i) => muestra(i * 2500, i * 25))
  const r = recorrido('local-0001', muestras)
  const a = analizarRecorridoHistorial(r)
  assert.equal(a.recorridoId, 'local-0001')
  assert.equal(a.duracionMs, 22_500)
  assert.equal(a.observadas.puntos, 10)
  assert.ok(Math.abs(a.observadas.distanciaM - 225) < 2)
  assert.equal(a.observadas.intervaloMedianoMs, 2500)
  assert.equal(a.observadas.intervaloP95Ms, 2500)
  assert.equal(a.observadas.huecosMas10s, 0)
  assert.equal(a.observadas.tienePrecision, false)
  assert.equal(a.marcasInterrupciones.length, 0)
  assert.equal(a.comparacion.calendarioIgual, true)
  assert.equal(a.comparacion.mismasMuestras, true)
  assert.equal(a.comparacion.eventosCalendario, 10)
  for (const motor of [a.actual, a.legado]) {
    assert.ok(motor.cuadros.length > 1)
    assert.equal(motor.cuadros[0].t, 0)
    assert.ok(Math.abs(motor.cuadros[0].lat - punto(0).lat) < 1e-12)
    assert.equal(motor.duracionObservadaMs, 22_500)
    assert.equal(motor.duracionTotalVisualMs, motor.duracionObservadaMs + motor.duracionVaciadoColaMs)
    assert.equal(motor.cuadros[motor.cuadros.length - 1].t, motor.duracionTotalVisualMs)
    assert.equal(motor.vaciado.duracionMs, motor.duracionVaciadoColaMs)
    for (const clave of [
      'resincronizaciones', 'resincronizacionesPorKm', 'mayorSaltoVisualM',
      'mayorSaltoSinResyncM', 'tiempoEsperandoDatosMs', 'tiempoDetenidoConColaMs',
      'latenciaEstimadaMs',
    ]) {
      assert.ok(Number.isFinite(motor[clave]), clave + ' finito')
      assert.ok(motor[clave] >= 0, clave + ' no negativo')
    }
    assert.equal(motor.eventosCalendario, 10)
    assert.equal(typeof motor.calendarioFirma, 'string')
    for (let i = 1; i < motor.cuadros.length; i++) {
      assert.ok(motor.cuadros[i].t > motor.cuadros[i - 1].t, 'cuadros ordenados')
    }
  }
  assert.equal(a.actual.calendarioFirma, a.legado.calendarioFirma)
  assert.equal(firmaCalendarioHistorial(muestras), a.actual.calendarioFirma)
})

test('7B: recuperación con hueco real marca interrupción y resync simulado', () => {
  const muestras = [
    muestra(0, 0), muestra(2500, 25), muestra(5000, 50),
    muestra(30_000, 300), muestra(35_000, 350),
  ]
  const a = analizarRecorridoHistorial(recorrido('rec-0001', muestras, ['corto', 'con-interrupciones']))
  assert.equal(a.observadas.huecosMas15s, 1)
  assert.equal(a.observadas.huecosMas10s, 1)
  assert.equal(a.marcasInterrupciones.length, 1)
  assert.equal(a.marcasInterrupciones[0].duracionMs, 25_000)
  assert.equal(a.marcasInterrupciones[0].inicioRelMs, 5_000)
  assert.equal(a.marcasInterrupciones[0].finRelMs, 30_000)
  assert.ok(a.actual.resincronizaciones >= 1, 'motor actual marca la recuperación')
  assert.ok(a.actual.marcasResync.length >= 1)
  assert.ok(a.actual.mayorSaltoVisualM > 100, 'el salto de recuperación es visible')
  assert.ok(a.actual.mayorSaltoSinResyncM < 5)
  assert.equal(a.legado.resincronizaciones, 0)
  assert.equal(a.clasificacionObservada.huecoObservacionMs, 25_000)
  assert.equal(a.actual.huecoObservacionMs, 25_000)
  assert.ok(a.actual.tiempoEsperandoDatosMs < 10_000, 'el hueco no se cuenta como espera de datos')
  assert.equal(a.actual.recuperaciones, a.actual.resincronizaciones)
  assert.ok(a.comparacion.calendarioIgual)
  assert.ok(a.comparacion.eventosCalendario === 5)
})

test('7B: simulación determinista, búsqueda temporal y posiciones', () => {
  const muestras = Array.from({ length: 32 }, (_, i) => muestra(i * 2500, i * 30))
  const r = recorrido('local-0002', muestras)
  const a1 = analizarRecorridoHistorial(r)
  const a2 = analizarRecorridoHistorial(r)
  assert.equal(a1.actual.latenciaEstimadaMs, a2.actual.latenciaEstimadaMs)
  assert.equal(a1.actual.mayorSaltoVisualM, a2.actual.mayorSaltoVisualM)
  assert.equal(a1.actual.tiempoDetenidoConColaMs, a2.actual.tiempoDetenidoConColaMs)
  assert.equal(a1.legado.latenciaEstimadaMs, a2.legado.latenciaEstimadaMs)

  // Observado: no interpola posiciones entre muestras.
  const obs0 = posicionObservadaEnTiempo(muestras, 0)
  assert.equal(obs0.indice, 0)
  assert.equal(obs0.lat, muestras[0].lat)
  const obsAntes = posicionObservadaEnTiempo(muestras, 2499)
  assert.equal(obsAntes.indice, 0)
  const obs2500 = posicionObservadaEnTiempo(muestras, 2500)
  assert.equal(obs2500.indice, 1)
  assert.equal(obs2500.lat, muestras[1].lat)
  const obsFinal = posicionObservadaEnTiempo(muestras, 9_999_999)
  assert.equal(obsFinal.indice, muestras.length - 1)
  assert.equal(indiceMuestraEnTiempo(muestras, T0, 2501), 1)
  assert.equal(indiceMuestraEnTiempo(muestras, T0, -50), 0)

  // Motor simulado: cuadros acotados y búsqueda interpolada.
  const cuadros = a1.actual.cuadros
  assert.ok(cuadros.length <= 50_000)
  const idx = indiceCuadroEnTiempo(cuadros, 10_000)
  assert.ok(cuadros[idx].t <= 10_000)
  assert.ok(!cuadros[idx + 1] || cuadros[idx + 1].t > 10_000)
  const p0 = posicionMotorEnTiempo(cuadros, 0)
  assert.ok(Math.abs(p0.lat - muestras[0].lat) < 1e-9)
  const pFin = posicionMotorEnTiempo(cuadros, 99_999_999)
  assert.equal(pFin.lat, cuadros[cuadros.length - 1].lat)
  const pMuestra = posicionMotorEnTiempo(cuadros, cuadros[10].t)
  assert.ok(Math.abs(pMuestra.lat - cuadros[10].lat) < 1e-9)
  const pMedioTiempo = posicionMotorEnTiempo(cuadros, cuadros[10].t + PASO_SIMULACION_HISTORIAL_MS / 2)
  assert.ok(pMedioTiempo.lat >= Math.min(cuadros[10].lat, cuadros[11].lat) - 1e-9)
  assert.ok(pMedioTiempo.lat <= Math.max(cuadros[10].lat, cuadros[11].lat) + 1e-9)

  // Velocidades permitidas y límites del reproductor.
  assert.deepEqual([...VELOCIDADES_HISTORIAL], [0.5, 1, 2, 4, 8])
  for (const v of VELOCIDADES_HISTORIAL) {
    assert.equal(siguienteTiempoReproductor(1000, 1000, v, 100_000), 1000 + 1000 * v)
  }
  assert.equal(siguienteTiempoReproductor(1000, 1000, 8, 5000), 5000)
  assert.equal(siguienteTiempoReproductor(1500, -500, 1, 5000), 1500)
  assert.equal(siguienteTiempoReproductor(0, 0, 4, 5000), 0)
})

test('7B: el análisis histórico no usa red y rechaza recorridos excesivos', () => {
  const fetchOriginal = globalThis.fetch
  let llamadas = 0
  globalThis.fetch = async () => { llamadas++; throw new Error('fetch prohibido en historial') }
  try {
    const muestras = [muestra(0, 0), muestra(2500, 25), muestra(5000, 50)]
    analizarRecorridoHistorial(recorrido('local-0003', muestras))
    posicionObservadaEnTiempo(muestras, 3000)
    const cuadros = simularMotorHistorial(muestras, 'actual').cuadros
    posicionMotorEnTiempo(cuadros, 3000)
    assert.equal(llamadas, 0, 'procesamiento histórico sin llamadas de red')
  } finally {
    globalThis.fetch = fetchOriginal
  }
  const largas = [muestra(0, 0), muestra(MAX_DURACION_SIMULACION_HISTORIAL_MS + 1000, 10)]
  assert.throws(() => simularMotorHistorial(largas, 'actual'), /duración máxima/i)
})

test('7B: la vista histórica está protegida por admin, importa localmente y no usa red por defecto', async () => {
  const ui = await fs.readFile(new URL('../components/maptest/ReproductorHistorial.tsx', import.meta.url), 'utf8')
  const page = await fs.readFile(new URL('../app/maptest/page.tsx', import.meta.url), 'utf8')
  const layout = await fs.readFile(new URL('../app/maptest/layout.tsx', import.meta.url), 'utf8')

  assert.match(page, /modo === 'historial'/)
  assert.match(page, /ReproductorHistorial/)
  assert.match(layout, /obtenerSesion/)
  assert.match(layout, /sesion\.rol !== 'admin'/)
  assert.match(layout, /redirect\(/)

  assert.match(ui, /type="file"/)
  assert.match(ui, /accept="\.json,application\/json"/)
  assert.match(ui, /archivo\.text\(\)/)
  assert.match(ui, /parsearDatasetHistorial\(/)
  assert.match(ui, /useState<ModoReproductorHistorial>\('observado'\)/)
  assert.match(ui, /const \[mapaExterno, setMapaExterno\] = useState\(false\)/)
  assert.match(ui, /if \(mapaExterno\) \{[\s\S]{0,500}?tileLayer/)
  assert.doesNotMatch(ui, /XMLHttpRequest|createClient|@supabase\/|\bfetch\s*\(/)
  assert.doesNotMatch(ui, /supabase\.from|createClient|@supabase\//)
  assert.match(ui, /setTimeout\([\s\S]{0,800}?analizarRecorridoHistorial/)
  assert.match(ui, /requestAnimationFrame/)
  assert.match(ui, /actualizarVistaTiempo\(nuevo, true\)/)
  assert.match(ui, /resincronizarMarcador\(marcador, mover\)/)
  assert.match(ui, /actualizarDestinoResincronizacion\(marcador, mover\)/)
  assert.match(ui, /cancelarTransicionesHistorial/)
  assert.match(ui, /hayResyncEnRango/)
  assert.match(ui, /siguienteTiempoReproductor/)
  assert.match(ui, /duracionReproduccionHistorial/)
  assert.match(ui, /duracionVaciadoColaMs/)
  assert.match(ui, /distanciaPendienteM/)
  assert.match(ui, /vaciadoTruncado/)
  assert.match(ui, /VELOCIDADES_HISTORIAL/)
  assert.match(ui, /movimientoObservadoMs/)
  assert.match(ui, /detencionObservadaMs/)
  assert.match(ui, /huecoObservacionMs/)
  assert.match(ui, /tiempoEsperaInicialMs/)
  assert.match(ui, /tiempoEsperandoDatosMs/)
  assert.match(ui, /tiempoDetenidoConColaMs/)
  assert.match(ui, /mayorSaltoVisualMps/)
  assert.match(ui, /N\/D/)
  assert.match(ui, /moverTiempo\(-5000\)/)
  assert.match(ui, /moverTiempo\(5000\)/)
  assert.match(ui, /type="range"/)
  assert.match(ui, /Seguir moto/)
  assert.match(ui, /Ajustar recorrido/)
  assert.match(ui, /Ocultar paneles/)
  assert.match(ui, /Capas de diagnóstico/)
  assert.match(ui, /subida de archivos/)
  assert.match(ui, /Reconstrucción simulada/)
  assert.match(ui, /md:hidden/)
  assert.match(ui, /md:block/)
  const bloqueImportacion = ui.slice(ui.indexOf('const alElegirArchivo'), ui.indexOf('const fijarTiempo'))
  const indiceReset = bloqueImportacion.indexOf('setMapaExterno(false)')
  assert.ok(indiceReset >= 0, 'la importación desactiva el mapa externo')
  assert.ok(indiceReset < bloqueImportacion.indexOf('setDataset('), 'desactiva mosaicos antes de encuadrar')
  assert.ok(indiceReset < bloqueImportacion.indexOf('setRecorridoId('), 'desactiva mosaicos antes de cambiar recorrido')
  assert.match(bloqueImportacion, /removeLayer\(capaTilesRef\.current\)/)
  assert.match(bloqueImportacion, /capaTilesRef\.current = null/)
})

test('7B: las etiquetas del historial cubren las categorías de selección 7A', async () => {
  const modulo7a = await import('../lib/historial-recorridos.ts')
  for (const etiqueta of ['corto', 'mediano', 'largo', 'individual', 'simultaneo', 'con-interrupciones', 'detenido-prolongado']) {
    assert.ok(modulo7a.ETIQUETAS_PERMITIDAS.includes(etiqueta))
  }
  // Un recorrido importado con precisión ausente se mantiene sin inventarla.
  const datos = {
    formato: modulo7a.FORMATO_HISTORIAL,
    version: modulo7a.VERSION_HISTORIAL,
    generadoEn: '2026-12-22T00:00:00.000Z',
    origen: 'fixture-sintetico',
    advertencias: modulo7a.ADVERTENCIAS_HISTORIAL,
    recorridos: [{
      id: 'local-0001', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
      muestras: [{ t: T0, ...punto(0) }, { t: T0 + 2500, ...punto(25) }],
    }],
  }
  const ds = modulo7a.parsearDatasetHistorial(JSON.stringify(datos))
  assert.equal('precision' in ds.recorridos[0].muestras[0], false)
  const analisis = analizarRecorridoHistorial(ds.recorridos[0])
  assert.equal(analisis.observadas.tienePrecision, false)
})

test('7B.1A: Astra — nunca anticipa la posición futura antes de un resync', () => {
  const muestras = [
    muestra(0, 0), muestra(5000, 50), muestra(30_000, 300), muestra(35_000, 350),
  ]
  const a = analizarRecorridoHistorial(recorrido('local-0004', muestras))
  const cuadros = a.actual.cuadros
  const resync = cuadros.find(c => c.resincronizado)
  assert.ok(resync, 'hay un cuadro marcado como resincronización')
  assert.ok(Math.abs(resync.t - 30_000) < 1e-6, 'tiempo efectivo del evento: ' + resync.t)
  assert.equal(resync.tEventoRelMs, 30_000)
  assert.ok(Math.abs(resync.lat - muestra(30_000, 300).lat) < 1e-9)
  assert.equal(hayResyncEnRango(cuadros, 0, 29_999), false)
  assert.equal(hayResyncEnRango(cuadros, 0, 30_000), true)
  assert.equal(hayResyncEnRango(cuadros, 30_000, 35_000), false)

  // Antes del instante de la recuperación: exactamente 50 m, sin interpolar 234 m.
  for (const tRel of [29_960, 29_999]) {
    const p = posicionMotorEnTiempo(cuadros, tRel)
    assert.ok(Math.abs(p.lat - muestra(5000, 50).lat) < 1e-9, 'antes del resync: ' + p.lat)
    assert.equal(p.resincronizado, false)
  }
  // En el instante efectivo se aplica la discontinuidad.
  const enResync = posicionMotorEnTiempo(cuadros, 30_000)
  assert.ok(Math.abs(enResync.lat - muestra(30_000, 300).lat) < 1e-9)
  assert.equal(enResync.resincronizado, true)
  // Después del resync sigue el movimiento normal determinista.
  const despues = posicionMotorEnTiempo(cuadros, 35_000)
  assert.ok(despues.lat >= enResync.lat - 1e-9)
  assert.equal(despues.resincronizado, false)

  // Consultas repetidas y en orden inverso (seek/retroceso) son deterministas.
  const consultas = [35_000, 30_000, 29_999, 5000, 30_000, 29_999]
  const r1 = consultas.map(tRel => posicionMotorEnTiempo(cuadros, tRel))
  const r2 = [...consultas].reverse().map(tRel => posicionMotorEnTiempo(cuadros, tRel)).reverse()
  assert.deepEqual(r1, r2)
  assert.deepEqual(r1[1], r1[4])
})

test('7B.1A: el remuestreo visual conserva el cuadro de resincronización', () => {
  const muestras = [
    muestra(0, 0), muestra(5000, 50), muestra(30_000, 300), muestra(35_000, 350),
  ]
  // Fuerza un remuestreo agresivo de cuadros sobre 35 s.
  const m = simularMotorHistorial(muestras, 'actual', { maxCuadros: 4 })
  const resyncs = m.cuadros.filter(c => c.resincronizado)
  assert.equal(resyncs.length, 1)
  assert.ok(Math.abs(resyncs[0].t - 30_000) < 1e-6)
  assert.ok(m.cuadros.length <= 8, 'cuadros acotados por el remuestreo: ' + m.cuadros.length)
  assert.ok(Math.abs(posicionMotorEnTiempo(m.cuadros, 29_999).lat - muestra(5000, 50).lat) < 1e-9)
  assert.ok(Math.abs(posicionMotorEnTiempo(m.cuadros, 30_000).lat - muestra(30_000, 300).lat) < 1e-9)
  for (let i = 1; i < m.cuadros.length; i++) {
    assert.ok(m.cuadros[i].t > m.cuadros[i - 1].t, 'cuadros estrictamente ordenados')
  }
})

test('7B.1B: recorrido mínimo consume la cola y termina en la última muestra', () => {
  const muestras = [muestra(0, 0), muestra(5000, 50)]
  const a = analizarRecorridoHistorial(recorrido('local-0005', muestras))
  const m = a.actual
  assert.equal(a.duracionObservadaMs, 5000)
  assert.ok(m.duracionVaciadoColaMs > 0, 'hay vaciado de cola tras la última muestra')
  assert.equal(m.duracionTotalVisualMs, 5000 + m.duracionVaciadoColaMs)
  assert.equal(a.duracionTotalVisualMs, m.duracionTotalVisualMs)
  const final = posicionMotorEnTiempo(m.cuadros, m.duracionTotalVisualMs)
  assert.ok(Math.abs(final.lat - muestra(5000, 50).lat) < 0.01, 'termina en 50 m, no en 0 m')
  assert.ok(m.distanciaPendienteM < 0.01)
  assert.ok(m.distanciaPendienteAlCierreObservadoM > 0.01, 'al cierre observado aún había cola pendiente')
  assert.ok(m.latenciaEstimadaMs !== null && m.latenciaEstimadaMs > 1000,
    'la latencia simulada no puede ser de 8 ms: ' + m.latenciaEstimadaMs)
  assert.equal(m.vaciado.distanciaRecorridaM, undefined)
})

test('7B.1B: la recuperación 300→350 m termina en 350 m tras vaciar la cola', () => {
  const muestras = [
    muestra(0, 0), muestra(5000, 50), muestra(30_000, 300), muestra(35_000, 350),
  ]
  const a = analizarRecorridoHistorial(recorrido('local-0006', muestras))
  const m = a.actual
  assert.equal(a.duracionObservadaMs, 35_000)
  assert.ok(m.duracionVaciadoColaMs > 0)
  assert.ok(m.duracionTotalVisualMs > 35_000)
  const final = posicionMotorEnTiempo(m.cuadros, m.duracionTotalVisualMs)
  assert.ok(Math.abs(final.lat - muestra(35_000, 350).lat) < 0.01, 'termina en 350 m, no en 300 m')
  assert.ok(m.distanciaPendienteM < 0.01)
  assert.ok(m.cuadros[m.cuadros.length - 1].t === m.duracionTotalVisualMs)
})

test('7B.1B: un último punto rechazado no se fuerza y se informa la distancia pendiente', () => {
  const muestras = [muestra(0, 0), muestra(5000, 50), muestra(60_000, 5000)]
  const a = analizarRecorridoHistorial(recorrido('local-0007', muestras))
  const m = a.actual
  assert.ok(m.eventosRechazados >= 1)
  assert.ok(m.ultimaMuestraRechazada)
  assert.equal(m.ultimaMuestraRechazada.tRelMs, 60_000)
  assert.ok(m.distanciaPendienteM > 1000, 'no forzó el punto rechazado: ' + m.distanciaPendienteM)
  const final = posicionMotorEnTiempo(m.cuadros, m.duracionTotalVisualMs)
  assert.ok(Math.abs(final.lat - muestra(5000, 50).lat) < 0.01, 'permanece en la última posición aceptada')
})

test('7B.1B: el vaciado de cola respeta el límite de seguridad y lo informa', () => {
  const muestras = [muestra(0, 0), muestra(5000, 50)]
  const m = simularMotorHistorial(muestras, 'actual', { maxVaciadoMs: 100 })
  assert.equal(m.duracionVaciadoColaMs, 100)
  assert.equal(m.vaciadoTruncado, true)
  assert.equal(m.duracionTotalVisualMs, 5100)
  assert.ok(m.distanciaPendienteM > 0)
  assert.equal(m.cuadros[m.cuadros.length - 1].t, 5100)
})

test('7B.1C: Astra — moto detenida con GPS válido es detención observada, no espera de datos', () => {
  const muestras = [muestra(0, 0), muestra(5000, 0), muestra(10_000, 0)]
  const a = analizarRecorridoHistorial(recorrido('local-0008', muestras, ['corto', 'detenido-prolongado']))
  assert.equal(a.observadas.duracionMs, 10_000)
  assert.equal(a.observadas.movimientoObservadoMs, 0)
  assert.equal(a.observadas.detencionObservadaMs, 10_000)
  assert.equal(a.observadas.huecoObservacionMs, 0)
  assert.deepEqual(a.clasificacionObservada, {
    duracionMs: 10_000, movimientoObservadoMs: 0, detencionObservadaMs: 10_000, huecoObservacionMs: 0,
  })
  for (const motor of [a.actual, a.legado]) {
    assert.equal(motor.movimientoObservadoMs, 0)
    assert.equal(motor.detencionObservadaMs, 10_000)
    assert.equal(motor.huecoObservacionMs, 0)
    assert.equal(motor.tiempoEsperaInicialMs, 0)
    assert.equal(motor.tiempoEsperandoDatosMs, 0, 'no clasifica la detención como espera de datos')
    assert.equal(motor.tiempoDetenidoConColaMs, 0)
    assert.equal(motor.eventosRechazados, 0, 'latidos válidos no son puntos rechazados')
    assert.equal(motor.ultimaMuestraRechazada, null)
    assert.equal(motor.distanciaPendienteM, 0)
    assert.ok(motor.antiguedadPromedioDatoMs !== null && motor.antiguedadPromedioDatoMs > 2000)
  }
  // Sin movimiento aceptado no hay llegada visual que medir: null => N/D en la UI.
  assert.equal(a.actual.latenciaEstimadaMs, null)
  assert.equal(a.legado.latenciaEstimadaMs, null)
})

test('7B.1C: movimiento continuo normaliza saltos por tiempo y distingue latencia de antigüedad', () => {
  const muestras = Array.from({ length: 10 }, (_, i) => muestra(i * 2500, i * 25))
  const a = analizarRecorridoHistorial(recorrido('local-0009', muestras))
  assert.equal(a.observadas.movimientoObservadoMs, 22_500)
  assert.equal(a.observadas.detencionObservadaMs, 0)
  assert.equal(a.observadas.huecoObservacionMs, 0)
  const m = a.actual
  assert.ok(m.tiempoEsperaInicialMs > 1000 && m.tiempoEsperaInicialMs <= 2600,
    'espera inicial acotada: ' + m.tiempoEsperaInicialMs)
  assert.ok(m.latenciaEstimadaMs !== null && m.latenciaEstimadaMs > 0)
  assert.ok(m.atrasoPromedioUltimaObservadaM !== null && m.atrasoPromedioUltimaObservadaM > 0)
  assert.ok(m.antiguedadPromedioDatoMs !== null && m.antiguedadPromedioDatoMs > 500)
  assert.ok(m.mayorSaltoVisualMps > 0)
  assert.ok(m.mayorSaltoSinResyncMps > 0)
  // El salto bruto por cuadro y el normalizado por tiempo son coherentes con paso de 64 ms.
  assert.ok(Math.abs(m.mayorSaltoSinResyncM - m.mayorSaltoSinResyncMps * PASO_SIMULACION_HISTORIAL_MS / 1000) < 1e-6)
  assert.ok(Math.abs(m.vaciado.mayorSaltoSinResyncM - m.vaciado.mayorSaltoSinResyncMps * PASO_SIMULACION_HISTORIAL_MS / 1000) < 1e-6)
  assert.equal(m.eventosRechazados, 0)
})

test('7B.1C: silencio/hueco de observación no se confunde con pérdida de señal ni con espera del motor', () => {
  const muestras = [
    muestra(0, 0), muestra(5000, 50), muestra(30_000, 300), muestra(35_000, 350),
  ]
  const a = analizarRecorridoHistorial(recorrido('local-0010', muestras))
  assert.equal(a.observadas.movimientoObservadoMs, 10_000)
  assert.equal(a.observadas.detencionObservadaMs, 0)
  assert.equal(a.observadas.huecoObservacionMs, 25_000)
  assert.equal(a.observadas.movimientoObservadoMs + a.observadas.detencionObservadaMs + a.observadas.huecoObservacionMs,
    a.observadas.duracionMs)
  const m = a.actual
  assert.equal(m.huecoObservacionMs, 25_000)
  assert.ok(m.tiempoEsperandoDatosMs < 10_000, 'la espera del motor no absorbe el hueco')
  assert.ok(m.tiempoEsperaInicialMs > 1000)
  assert.ok(m.antiguedadPromedioDatoMs !== null && m.antiguedadPromedioDatoMs > 5000,
    'la antigüedad del dato refleja el hueco')
  assert.ok(m.atrasoPromedioUltimaObservadaM !== null && Number.isFinite(m.atrasoPromedioUltimaObservadaM))
  assert.ok(m.latenciaEstimadaMs !== null && m.latenciaEstimadaMs > 0)
  assert.ok(m.mayorSaltoVisualMps > m.mayorSaltoSinResyncMps * 100, 'el salto de resync queda normalizado aparte')
  assert.equal(m.recuperaciones, 1)
})

test('7B.1C: un último punto rechazado deja latencia N/D si no hubo llegada visual', () => {
  const muestras = [muestra(0, 0), muestra(5000, 1000)]
  const a = analizarRecorridoHistorial(recorrido('local-0011', muestras))
  const m = a.actual
  assert.ok(m.eventosRechazados >= 1)
  assert.ok(m.ultimaMuestraRechazada)
  assert.equal(m.ultimaMuestraRechazada.tRelMs, 5000)
  assert.ok(m.distanciaPendienteM > 900)
  assert.equal(m.latenciaEstimadaMs, null, 'sin muestra aceptada alcanzada no se inventa latencia cero')
  assert.equal(m.tiempoEsperaInicialMs, 5000)
})


test('7D: las opciones experimentales del motor se propagan al simulador y análisis actuales', () => {
  const muestras = [
    muestra(0, 0), muestra(2500, 25), muestra(5000, 50),
    muestra(30_000, 300), muestra(35_000, 350),
  ]
  const opciones = { factorVelocidadMin: 0.95 }
  const base = simularMotorHistorial(muestras, 'actual')
  const conOpciones = simularMotorHistorial(muestras, 'actual', { motor: opciones })
  assert.ok(conOpciones.latenciaEstimadaMs !== null && base.latenciaEstimadaMs !== null)
  assert.notEqual(conOpciones.latenciaEstimadaMs, base.latenciaEstimadaMs)
  assert.ok(conOpciones.latenciaEstimadaMs < base.latenciaEstimadaMs)
  assert.notEqual(conOpciones.duracionVaciadoColaMs, base.duracionVaciadoColaMs)

  const legadoBase = simularMotorHistorial(muestras, 'legado')
  const legadoOpciones = simularMotorHistorial(muestras, 'legado', { motor: opciones })
  for (const clave of [
    'resincronizaciones', 'latenciaEstimadaMs', 'duracionVaciadoColaMs',
    'mayorSaltoVisualM', 'tiempoEsperandoDatosMs',
  ]) {
    assert.equal(legadoOpciones[clave], legadoBase[clave], 'legado ignora opciones: ' + clave)
  }

  const r = recorrido('local-0001', muestras, ['corto', 'con-interrupciones'])
  const analisisBase = analizarRecorridoHistorial(r)
  const analisisOpciones = analizarRecorridoHistorial(r, { motor: opciones })
  assert.equal(analisisOpciones.actual.latenciaEstimadaMs, conOpciones.latenciaEstimadaMs)
  assert.notEqual(analisisOpciones.actual.latenciaEstimadaMs, analisisBase.actual.latenciaEstimadaMs)
  assert.equal(analisisOpciones.legado.latenciaEstimadaMs, analisisBase.legado.latenciaEstimadaMs)
  assert.equal(analisisOpciones.comparacion.calendarioIgual, true)
})


test('8B.2: ajuste a calles causal conserva tiempos, imprecisos y original/ajustado', () => {
  const lngOffset = 4 / (111_320 * Math.cos(latBase * Math.PI / 180))
  const muestras = [0, 25, 50, 75, 100].map((norte, i) => ({
    ...muestra(i * 2500, norte),
    lng: lngBase + lngOffset,
    ...(i === 2 ? { precision: 45 } : {}),
  }))
  const ruta = [
    [latBase, lngBase],
    [latBase + 200 / 111_320, lngBase],
  ]
  const ajuste = ajustarMuestrasHistorial(muestras, ruta)
  assert.equal(ajuste.resumen.disponible, true)
  assert.equal(ajuste.resumen.total, muestras.length)
  assert.equal(ajuste.resumen.motivos.impreciso, 1)
  assert.ok(ajuste.resumen.ajustados >= 4)
  assert.ok((ajuste.resumen.desplazamientoMaximoM ?? 0) > 3)
  const imprecisa = ajuste.resumen.puntos[2]
  assert.equal(imprecisa.motivo, 'impreciso')
  assert.deepEqual(imprecisa.ajustado, imprecisa.original)
  const ajustada = ajuste.resumen.puntos[0]
  assert.equal(ajustada.motivo, 'ajustado')
  assert.ok(Math.abs(ajustada.ajustado[1] - lngBase) < 1e-8)
  assert.ok(Math.abs(ajustada.original[1] - lngBase) > 1e-5)
  assert.deepEqual(ajuste.muestrasAjustadas.map(m => m.t), muestras.map(m => m.t))
  // Causalidad: el prefijo no cambia por conocer muestras futuras.
  const prefijo = ajustarMuestrasHistorial(muestras.slice(0, 3), ruta)
  assert.deepEqual(prefijo.resumen.puntos, ajuste.resumen.puntos.slice(0, 3))

  const sinGeometria = ajustarMuestrasHistorial(muestras, null)
  assert.equal(sinGeometria.resumen.disponible, false)
  assert.equal(sinGeometria.resumen.motivos['sin-geometria'], muestras.length)
  assert.deepEqual(sinGeometria.resumen.puntos[0].ajustado, sinGeometria.resumen.puntos[0].original)
})

test('8B.2: análisis histórico incorpora motor calibrado y geometría validada sin perder huecos', () => {
  const lngOffset = 4 / (111_320 * Math.cos(latBase * Math.PI / 180))
  const muestras = [
    muestra(0, 0), muestra(2500, 25), muestra(5000, 50),
    muestra(30_000, 300), muestra(35_000, 350),
  ].map(m => ({ ...m, lng: lngBase + lngOffset }))
  const ruta = [
    [latBase, lngBase],
    [latBase + 400 / 111_320, lngBase],
  ]
  const r = recorrido('local-0008', muestras, ['corto', 'con-interrupciones'])
  const sinRuta = analizarRecorridoHistorial(r)
  assert.equal(sinRuta.ajusteCalles.disponible, false)
  assert.equal(sinRuta.calibradoCalles, null)
  assert.ok(sinRuta.calibrado.cuadros.length > 1)
  assert.equal(metricasMotorPorModo(sinRuta, 'calibrado'), sinRuta.calibrado)
  assert.equal(metricasMotorPorModo(sinRuta, 'calibrado-calles'), null)

  const conRuta = analizarRecorridoHistorial(r, { geometria: ruta })
  assert.equal(conRuta.ajusteCalles.disponible, true)
  assert.equal(conRuta.ajusteCalles.total, muestras.length)
  assert.ok(conRuta.calibradoCalles)
  assert.equal(conRuta.marcasInterrupciones.length, 1)
  assert.equal(conRuta.calibradoCalles.resincronizaciones, conRuta.calibrado.resincronizaciones)
  assert.equal(conRuta.calibradoCalles.calendarioFirma === conRuta.actual.calendarioFirma, false)
  assert.equal(metricasMotorPorModo(conRuta, 'calibrado-calles'), conRuta.calibradoCalles)
  assert.equal(
    duracionReproduccionHistorial(conRuta, 'calibrado-calles', conRuta.duracionObservadaMs),
    Math.max(conRuta.duracionObservadaMs, conRuta.calibradoCalles.duracionTotalVisualMs),
  )
})

test('8B.2: la UI histórica permite modos calibrados, geometrías privadas y capas de comparación', async () => {
  const ui = await fs.readFile(new URL('../components/maptest/ReproductorHistorial.tsx', import.meta.url), 'utf8')
  assert.match(ui, /GPS observado \(por defecto\)/)
  assert.match(ui, /Motor actual · simulado/)
  assert.match(ui, /Motor calibrado · simulado/)
  assert.match(ui, /Motor calibrado con geometría validada/)
  assert.match(ui, /parsearGeometriasHistorial/)
  assert.match(ui, /indexarGeometriasHistorial/)
  assert.match(ui, /alElegirGeometrias/)
  assert.match(ui, /capaGeometriaRef/)
  assert.match(ui, /capaAjustesRef/)
  assert.match(ui, /metricasMotorPorModo/)
  assert.match(ui, /Ajustes a calle \(aceptados \/ descartados\)/)
  assert.match(ui, /Sugerencias de recálculo/)
  assert.doesNotMatch(ui, /\bfetch\s*\(/)
  assert.doesNotMatch(ui, /\/route\/v1\/|\/match\/v1\/|127\.0\.0\.1:5000/)
})


test('8B cierre: el historial permite importar estrategias de recálculo y compararlas causalmente', async () => {
  const ui = await fs.readFile(new URL('../components/maptest/ReproductorHistorial.tsx', import.meta.url), 'utf8')
  for (const patron of [
    /parsearGeometriasRecalculo/,
    /indexarEstrategiasRecalculo/,
    /reproducirEstrategiaHistorial/,
    /posicionEstrategiaEnTiempo/,
    /geometriaVigenteEnTiempo/,
    /Importar estrategias/,
    /Estrategia de recálculo/,
    /Motor calibrado con geometría vigente/,
    /Ruta inicial fija \(0 recálculos\)/,
    /Hasta 1 recálculo/,
    /Hasta 3 recálculos/,
    /Hasta 5 recálculos/,
    /Ruta vigente/,
    /Puntos ajustados/,
    /GPS original conservado/,
    /Eventos recálculo/,
    /Solicitudes acumuladas/,
    /Presupuesto restante/,
    /Estado fallback/,
    /Tiempo cálculo/,
    /Validación visual del perfil actual vs calibrado 0.80/,
    /setEstrategiasDataset\(null\)/,
    /lecturaEstrategias/,
  ]) {
    assert.match(ui, patron)
  }
  assert.doesNotMatch(ui, /\bfetch\s*\(/)
  assert.doesNotMatch(ui, /\/route\/v1\/|\/match\/v1\/|127\.0\.0\.1:5000/)
  assert.match(ui, /md:/, 'layout responsive con panel lateral/móvil')
})
