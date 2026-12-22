import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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

const hist = await import('../lib/historial-recorridos.ts')
const {
  analizarDatasetHistorial,
  renderizarInformeMarkdown,
  UMBRAL_VELOCIDAD_EXTRAORDINARIA_KMH,
} = await import('../lib/analisis-historial.ts')

const T0 = Date.UTC(2026, 11, 20, 12, 0, 0)
const latBase = -28.4628
const lngBase = -65.7785
const punto = (norte) => ({ lat: latBase + norte / 111_320, lng: lngBase })
const muestra = (relMs, norte) => ({ t: T0 + relMs, ...punto(norte) })
const recorrido = (id, muestras, etiquetas) => ({
  id, observado: true, reconstruido: false, etiquetas, muestras,
})

function datasetSintetico() {
  const truncado = Array.from({ length: 500 }, (_, i) => muestra(i * 1000, i * 5))
  return {
    formato: hist.FORMATO_HISTORIAL,
    version: hist.VERSION_HISTORIAL,
    generadoEn: '2026-12-22T00:00:00.000Z',
    origen: 'fixture-sintetico',
    advertencias: [...hist.ADVERTENCIAS_HISTORIAL],
    recorridos: [
      recorrido('local-0001', [
        muestra(0, 0), muestra(2500, 25), muestra(5000, 50),
        muestra(7500, 75), muestra(10_000, 100),
      ], ['corto', 'individual']),
      recorrido('local-0002', [
        muestra(0, 0), muestra(5000, 50), muestra(30_000, 300), muestra(35_000, 5000),
      ], ['largo', 'simultaneo', 'con-interrupciones']),
      recorrido('local-0003', [
        muestra(0, 0), muestra(5000, 0), muestra(10_000, 0),
      ], ['corto', 'individual', 'detenido-prolongado']),
      recorrido('local-0004', truncado, ['largo', 'individual']),
    ],
  }
}

test('7C: análisis offline de observaciones, huecos, velocidades y truncados', () => {
  const dataset = hist.validarDatasetHistorial(datasetSintetico())
  const a = analizarDatasetHistorial(dataset)
  assert.equal(a.recorridosValidos, 4)
  assert.equal(a.recorridosDescartados, 0)
  assert.deepEqual(a.posiblesTruncados, ['local-0004'])
  assert.equal(a.comparacionGlobal.calendarioIgualTodos, true)
  assert.equal(a.comparacionGlobal.recorridosConCalendarioIgual, 4)
  assert.equal(a.grupos.individual.recorridos, 3)
  assert.equal(a.grupos.simultaneo.recorridos, 1)
  assert.equal(a.global.puntosTotal, 5 + 4 + 3 + 500)
  assert.ok(a.global.duracionTotalMs > 0)
  assert.ok(a.global.distanciaTotalM > 0)
  assert.equal(a.global.intervalos.p50, 1000)
  assert.ok(a.global.intervalos.p95 !== null && a.global.intervalos.p99 !== null)
  assert.equal(a.global.huecos.mas15s, 1)
  assert.equal(a.global.huecos.mas10s, 1)
  assert.equal(a.global.huecos.mas30s, 0)
  assert.equal(a.global.huecos.mayorMs, 25_000)
  assert.equal(a.global.tiempos.huecoObservacionMs, 25_000)
  assert.ok(a.global.tiempos.detencionObservadaMs >= 10_000)
  assert.ok(a.global.tiempos.movimientoObservadoMs > 0)
  assert.ok(a.global.velocidades.medianaKmh !== null && a.global.velocidades.medianaKmh > 0)
  assert.ok(a.global.velocidades.p95Kmh !== null && a.global.velocidades.p95Kmh > 0)
  assert.equal(a.global.velocidades.extraordinariasCantidad, 1)
  assert.ok(a.global.velocidades.extraordinariasMaxKmh > UMBRAL_VELOCIDAD_EXTRAORDINARIA_KMH)
  assert.equal(a.global.precision.recorridosConPrecision, 0)
  assert.equal(a.global.precision.recorridosSinPrecision, 4)
  assert.equal(a.global.precision.puntosConPrecision, 0)
  const estacionario = a.recorridos.find(r => r.id === 'local-0003')
  assert.equal(estacionario.observadas.detencionObservadaMs, 10_000)
  assert.equal(estacionario.observadas.movimientoObservadoMs, 0)
  assert.equal(estacionario.actual.latenciaSimuladaMs, null)
  assert.equal(estacionario.legado.latenciaSimuladaMs, null)
  const simultaneo = a.recorridos.find(r => r.id === 'local-0002')
  assert.equal(simultaneo.simultaneo, true)
  assert.equal(simultaneo.individual, false)
  assert.ok(simultaneo.velocidadesExtraordinarias.cantidad >= 1)
  assert.ok(simultaneo.observadas.huecosMas15s === 1)
})

test('7C: comparación de motores con métricas separadas, distancias de corrección y N/D', () => {
  const a = analizarDatasetHistorial(hist.validarDatasetHistorial(datasetSintetico()))
  const g = a.global
  for (const motor of [g.actual, g.legado]) {
    assert.ok(Number.isFinite(motor.resincronizacionesTotal))
    assert.ok(Number.isFinite(motor.resincronizacionesPorKmTotal))
    assert.ok(motor.correcciones.cantidad >= motor.resincronizacionesTotal)
    assert.ok(motor.tiempoEsperaInicialTotalMs >= 0)
    assert.ok(motor.tiempoEsperandoDatosTotalMs >= 0)
    assert.ok(motor.tiempoDetenidoConColaTotalMs >= 0)
    assert.ok(motor.tiempoVaciadoTotalMs > 0)
    assert.ok(motor.distanciaPendienteCierreObservadoTotalM >= 0)
    assert.ok(motor.distanciaPendienteFinalTotalM >= 0)
    assert.ok(motor.muestrasRechazadasTotal >= 0)
    assert.ok(motor.vaciadosTruncados >= 0)
    assert.ok(motor.recorridosConLatenciaEstimada + motor.recorridosSinLatenciaEstimada === 4)
    assert.ok(motor.latenciaMedianaPorRecorridoMs === null || Number.isFinite(motor.latenciaMedianaPorRecorridoMs))
    assert.ok(motor.latenciaPonderadaPorDuracionMs === null || Number.isFinite(motor.latenciaPonderadaPorDuracionMs))
  }
  assert.ok(g.actual.recorridosSinLatenciaEstimada >= 1, 'el recorrido detenido queda N/D')
  assert.ok(g.actual.resincronizacionesTotal >= 1)
  assert.ok(g.actual.correcciones.cantidad >= 1)
  assert.ok(g.actual.correcciones.distanciaMaximaM > 100)
  const r2 = a.recorridos.find(r => r.id === 'local-0002')
  assert.ok(r2.actual.mayorSaltoConResyncMps > r2.actual.mayorSaltoSinResyncMps)
  assert.ok(r2.actual.distanciasCorreccionM.length >= 1)
  assert.ok(r2.actual.distanciaPendienteCierreObservadoM > 0)
})

test('7C: análisis y reporte sin red, sin coordenadas y con secciones de campo', async () => {
  const fetchOriginal = globalThis.fetch
  let llamadas = 0
  globalThis.fetch = async () => { llamadas++; throw new Error('fetch prohibido') }
  try {
    const dataset = hist.validarDatasetHistorial(datasetSintetico())
    const a = analizarDatasetHistorial(dataset)
    const md = renderizarInformeMarkdown(a, { bytesArchivo: 12345, duracionAnalisisMs: 42 })
    assert.match(md, /## Qué observamos realmente/)
    assert.match(md, /## Qué resulta de la reconstrucción simulada/)
    assert.match(md, /## Qué todavía no podemos concluir/)
    assert.match(md, /## Qué parámetros convendría evaluar en 7D/)
    assert.match(md, /N\/D/)
    assert.match(md, /insuficiente/)
    assert.match(md, /huecos de observación/i)
    assert.match(md, /local-0001/)
    assert.equal(md.includes(String(latBase)), false, 'sin latitud')
    assert.equal(md.includes(String(lngBase)), false, 'sin longitud')
    assert.equal(llamadas, 0)
  } finally {
    globalThis.fetch = fetchOriginal
  }
})

test('7C: script CLI analiza exclusivamente JSON local, JSON/markdown y salida privada', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'chefsy-analisis-'))
  try {
    const archivo = path.join(dir, 'dataset.json')
    const texto = hist.serializarDatasetHistorial(hist.validarDatasetHistorial(datasetSintetico()))
    await writeFile(archivo, texto, 'utf8')
    const script = fileURLToPath(new URL('../scripts/analizar-recorridos-historicos.mjs', import.meta.url))

    const jsonTexto = execFileSync(process.execPath, [script, '--archivo=' + archivo, '--json'], {
      encoding: 'utf8', env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' },
    })
    const json = JSON.parse(jsonTexto)
    assert.equal(json.recorridosValidos, 4)
    assert.equal(json.meta.bytesArchivo, Buffer.byteLength(texto))
    assert.equal('actual' in json.global, true)
    assert.equal(/"lat"\s*:/.test(jsonTexto), false)
    assert.equal(/"lng"\s*:/.test(jsonTexto), false)
    assert.equal(jsonTexto.includes(String(latBase)), false)
    assert.equal(jsonTexto.includes('telefono'), false)

    const md = execFileSync(process.execPath, [script, '--archivo=' + archivo], {
      encoding: 'utf8', env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' },
    })
    assert.match(md, /# Informe de campo/)
    assert.match(md, /local-0002/)
    assert.equal(md.includes(String(latBase)), false)
    assert.equal(md.includes(String(lngBase)), false)

    const salida = path.join(dir, 'informe.md')
    const consola = execFileSync(process.execPath, [script, '--archivo=' + archivo, '--salida=' + salida], { encoding: 'utf8' })
    assert.match(consola, /Informe local escrito/)
    assert.match(await readFile(salida, 'utf8'), /## Qué observamos realmente/)

    const dentroRepo = spawnSync(process.execPath, [
      script, '--archivo=' + archivo, '--salida=' + path.resolve(fileURLToPath(new URL('../', import.meta.url)), 'public', 'informe.md'),
    ], { encoding: 'utf8' })
    assert.notEqual(dentroRepo.status, 0)
    assert.match(dentroRepo.stderr, /repositorio|public/i)

    const fuente = await readFile(script, 'utf8')
    assert.doesNotMatch(fuente, /@supabase\/|createClient|XMLHttpRequest|\bfetch\s*\(/)
    assert.doesNotMatch(fuente, /router\.project-osrm|tileLayer|\.from\(/)
    assert.match(fuente, /\.\.\/lib\/historial-recorridos\.ts/)
    assert.match(fuente, /lib\/reproductor-historial\.ts/)
    const fuenteAnalisis = await readFile(new URL('../lib/analisis-historial.ts', import.meta.url), 'utf8')
    assert.match(fuenteAnalisis, /from '\.\/historial-recorridos'/)
    assert.match(fuenteAnalisis, /from '\.\/reproductor-historial'/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
