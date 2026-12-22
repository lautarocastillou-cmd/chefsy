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
const cal = await import('../lib/calibracion-historial.ts')
const {
  ejecutarSimulacionLaboratorio,
  compararMotoresLaboratorio,
} = await import('../lib/laboratorio-gps.ts')

const T0 = Date.UTC(2026, 11, 20, 12, 0, 0)
const latBase = -28.4628
const lngBase = -65.7785
const punto = (norte) => ({ lat: latBase + norte / 111_320, lng: lngBase })
const muestra = (relMs, norte) => ({ t: T0 + relMs, ...punto(norte) })
const recorrido = (id, muestras, etiquetas) => ({
  id, observado: true, reconstruido: false, etiquetas, muestras,
})

function datasetSintetico() {
  const tramoBase = [
    muestra(0, 0), muestra(2500, 25), muestra(5000, 50), muestra(7500, 75),
  ]
  return {
    formato: hist.FORMATO_HISTORIAL,
    version: hist.VERSION_HISTORIAL,
    generadoEn: '2026-12-22T00:00:00.000Z',
    origen: 'fixture-sintetico',
    advertencias: [...hist.ADVERTENCIAS_HISTORIAL],
    recorridos: [
      recorrido('local-0001', tramoBase, ['corto', 'individual']),
      recorrido('local-0002', tramoBase.slice(0, 3), ['corto', 'individual']),
      recorrido('local-0003', [
        muestra(0, 200), muestra(2500, 225), muestra(5000, 250), muestra(7500, 275),
      ], ['corto', 'simultaneo']),
      recorrido('local-0004', [
        muestra(0, 400), muestra(2500, 425), muestra(5000, 450),
      ], ['largo', 'individual']),
    ],
  }
}

test('7D: perspectiva por pedido y por segmentos únicos, grupos compartidos y folds sin fuga', () => {
  const dataset = hist.validarDatasetHistorial(datasetSintetico())
  const p = cal.construirPerspectivaCalibracion(dataset)
  assert.equal(p.recorridosPedido.length, 4)
  assert.equal(p.totales.posicionesPedido, 4 + 3 + 4 + 3)
  assert.equal(p.totales.posicionesUnicas, 4 + 4 + 3)
  assert.equal(p.totales.posicionesDuplicadas, 3)
  assert.equal(p.totales.segmentosPedido, 3 + 2 + 3 + 2)
  assert.equal(p.totales.segmentosUnicos, 3 + 3 + 2)
  assert.equal(p.totales.segmentosDuplicados, 2)
  assert.equal(p.totales.segundosCompartidosDuplicadosMs, 5000)
  assert.equal(p.totales.segmentosDuplicadosEnSeleccionUnica, 0)

  assert.deepEqual(p.recorridosUnicos.map(r => r.id), ['local-0001', 'local-0003', 'local-0004'])
  assert.equal(p.grupos.length, 3)
  assert.deepEqual(p.grupos[0].rutas, ['local-0001', 'local-0002'])
  assert.deepEqual(p.grupos[0].representantes, ['local-0001'])
  assert.equal(p.grupos[0].segmentosTotales, 5)
  assert.equal(p.grupos[0].segmentosUnicos, 3)
  assert.deepEqual(p.grupos[1].rutas, ['local-0003'])
  assert.deepEqual(p.grupos[2].rutas, ['local-0004'])

  // Folds agrupados: ninguna ruta de un grupo compartido cruza ambos folds.
  const enCal = new Set(p.foldCalibracion)
  const enVal = new Set(p.foldValidacion)
  assert.deepEqual(p.foldCalibracion, ['local-0001', 'local-0002', 'local-0004'])
  assert.deepEqual(p.foldValidacion, ['local-0003'])
  assert.equal(p.foldCalibracion.length + p.foldValidacion.length, dataset.recorridos.length)
  for (const grupo of p.grupos) {
    const calientes = grupo.rutas.filter(id => enCal.has(id)).length
    const validacion = grupo.rutas.filter(id => enVal.has(id)).length
    assert.ok((calientes === grupo.rutas.length && validacion === 0) ||
      (validacion === grupo.rutas.length && calientes === 0), grupo.id + ' no cruza folds')
  }
})

test('7D: evaluador por pedido, segmentos únicos, folds y robustez por grupos compartidos', () => {
  const dataset = hist.validarDatasetHistorial(datasetSintetico())
  const p = cal.construirPerspectivaCalibracion(dataset)
  const ev = cal.evaluarCandidatoCalibracion(p, {}, 'base', 'actual')
  assert.equal(ev.porRuta.length, 4)
  assert.equal(ev.porPedido.recorridos, 4)
  assert.equal(ev.porPedido.duracionObservadaMs, 25_000)
  assert.ok(Math.abs(ev.porPedido.distanciaM - 250) < 2)
  assert.equal(ev.segmentosUnicos.recorridos, 3)
  assert.equal(ev.segmentosUnicos.duracionObservadaMs, 20_000)
  assert.ok(Math.abs(ev.segmentosUnicos.distanciaM - 200) < 2)
  assert.ok(ev.porPedido.latenciaPonderadaMs !== null)
  assert.equal(ev.folds.calibracion.porPedido.recorridos, 3)
  assert.equal(ev.folds.validacion.porPedido.recorridos, 1)
  assert.equal(ev.folds.calibracion.segmentosUnicos.recorridos, 2)
  assert.equal(ev.folds.validacion.segmentosUnicos.recorridos, 1)
  assert.equal(ev.folds.calibracion.porPedido.duracionObservadaMs, 17_500)
  assert.equal(ev.folds.validacion.porPedido.duracionObservadaMs, 7_500)

  assert.equal(ev.robustezGruposCompartidos.length, 1)
  assert.equal(ev.robustezGruposCompartidos[0].grupoId, 'grupo-1')
  assert.deepEqual(ev.robustezGruposCompartidos[0].rutas, ['local-0001', 'local-0002'])
  assert.equal(ev.robustezGruposCompartidos[0].porPedido.recorridos, 2)
  assert.equal(ev.robustezGruposCompartidos[0].segmentosUnicos.recorridos, 2)

  const objetivos = cal.evaluarObjetivosHistoricos(ev, ev)
  assert.equal(objetivos.length, 6)
  assert.ok(objetivos.every(o => o.ok), 'la referencia cumple sus propios objetivos')

  const conOpciones = cal.evaluarCandidatoCalibracion(p, {
    transicionMaxMs: 30_000, velocidadTransicionMaximaMs: 3,
    toleranciaReanudacionMs: 1000, factorVelocidadMin: 0.95,
  }, 'candidato', 'actual')
  assert.equal(conOpciones.opciones.toleranciaReanudacionMs, 1000)
  assert.equal(conOpciones.porPedido.recorridos, 4)
  assert.equal(cal.evaluarObjetivosHistoricos(conOpciones, ev).length, 6)
})

test('7D: integridad sintética 6F/6F.5 y baseline sin ruido en opciones candidatas', () => {
  const candidata = {
    transicionMaxMs: 30_000, velocidadTransicionMaximaMs: 3,
    toleranciaReanudacionMs: 1000, factorVelocidadMin: 0.95,
  }
  for (const opciones of [{}, candidata]) {
    const integridad = cal.verificarIntegridadSintetica(opciones)
    const nombres = integridad.map(i => i.nombre)
    assert.ok(integridad.every(i => i.ok), 'integridad con ' + JSON.stringify(opciones))
    for (const nombre of [
      'duplicado-mismo-timestamp', 'timestamp-anterior', 'latido-invalida-sospecha',
      'cola-preservada-resync', 'pestana-oculta-ultima-posicion',
      'rafaga-conserva-ultima-sin-retroceder', 'duplicados-y-atrasos-no-duplican-cola',
    ]) {
      assert.ok(nombres.includes(nombre), 'incluye ' + nombre)
    }
    const baseline = cal.evaluarBaselineSintetico(opciones)
    assert.equal(baseline.cumpleReferencia, true)
    assert.ok(baseline.maxDeltaLatenciaMs <= 20)
    assert.ok(baseline.maxDeltaSaltoM <= 0.02)
    assert.deepEqual(baseline.intervalos.map(i => i.intervaloGpsMs), [2500, 5000, 8000, 15_000])
    assert.ok(baseline.intervalos.every(i => i.resincronizaciones === 0 && i.movimientoFicticioMs === 0))
  }
})

test('7D: variaciones de cadencia sintéticas y propagación de opciones al laboratorio', () => {
  const cadencias = cal.evaluarCadenciasSinteticas({})
  assert.deepEqual(cadencias.intervalos.map(i => i.intervaloGpsMs), [3000, 10_000, 12_000])
  for (const c of cadencias.intervalos) {
    assert.ok(Number.isFinite(c.esperaDatosMs) && c.esperaDatosMs >= 0)
    assert.ok(Number.isFinite(c.latenciaMs) && c.latenciaMs >= 0)
    assert.ok(Number.isFinite(c.saltoNoResyncM) && c.saltoNoResyncM >= 0)
    assert.ok(Number.isFinite(c.procesamientoMsPaso) && c.procesamientoMsPaso > 0)
  }

  const config = {
    cadetes: 1, velocidadKmh: 40, intervaloGpsMs: 5000,
    jitterRedMs: 0, perdidaPaquetesPct: 0, semilla: 20261220,
    semaforos: false, detencionProlongada: false, recuperacionSenal: false,
    correccionBrusca: false, desvio: false, fueraDeOrden: false, cambioCadete: false,
  }
  const opcionesMotor = { bufferMinimoMs: 1000, factorVelocidadMin: 0.95 }
  const base = ejecutarSimulacionLaboratorio(config, 90_000)
  const conOpciones = ejecutarSimulacionLaboratorio(config, 90_000, { opcionesMotor })
  assert.notEqual(conOpciones.metricas.latenciaVisualMs, base.metricas.latenciaVisualMs)
  assert.ok(conOpciones.metricas.bufferPromedioMs > base.metricas.bufferPromedioMs)

  const comp = compararMotoresLaboratorio(config, 30_000, { opcionesMotor })
  const compBase = compararMotoresLaboratorio(config, 30_000)
  assert.notEqual(comp.nuevo.latenciaVisualMs, compBase.nuevo.latenciaVisualMs)
  for (const clave of ['latenciaVisualMs', 'mayorSaltoVisualM', 'resincronizaciones', 'bufferPromedioMs']) {
    assert.equal(comp.legado[clave], compBase.legado[clave], 'legado no cambia: ' + clave)
  }
})

test('7D: banco CLI offline, JSON/markdown, privacidad y salida fuera del repositorio', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'chefsy-calibracion-'))
  try {
    const archivo = path.join(dir, 'dataset.json')
    const texto = hist.serializarDatasetHistorial(hist.validarDatasetHistorial(datasetSintetico()))
    await writeFile(archivo, texto, 'utf8')
    const script = fileURLToPath(new URL('../scripts/calibrar-motor-historico.mjs', import.meta.url))
    const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' }

    const jsonTexto = execFileSync(process.execPath, [script, '--archivo=' + archivo, '--rapido', '--json'], {
      encoding: 'utf8', env,
    })
    const json = JSON.parse(jsonTexto)
    assert.equal(json.ejecucionRapida, true)
    assert.equal(json.dataset.recorridos, 4)
    assert.equal(json.recomendacionExperimental, 'equilibrada')
    assert.equal(json.perspectiva.totales.posicionesUnicas, 11)
    assert.equal(json.perspectiva.totales.segmentosUnicos, 8)
    assert.equal(json.perspectiva.foldCalibracion.length + json.perspectiva.foldValidacion.length, 4)
    assert.equal(json.finalistas.length, 5)
    for (const f of json.finalistas) {
      assert.equal(f.objetivos.length, 6)
      assert.equal(f.integridad.every(i => i.ok), true)
      assert.equal(f.baselineSintetico.cumpleReferencia, true)
      assert.equal(f.cadencias.intervalos.length, 3)
      assert.equal(f.matriz, null)
    }
    assert.equal(/"lat"\s*:|"lng"\s*:/.test(jsonTexto), false)
    assert.equal(jsonTexto.includes(String(latBase)), false)
    assert.equal(jsonTexto.includes(String(lngBase)), false)
    assert.equal(jsonTexto.includes('telefono'), false)

    const md = execFileSync(process.execPath, [script, '--archivo=' + archivo, '--rapido'], {
      encoding: 'utf8', env,
    })
    assert.match(md, /# Calibración experimental/)
    assert.match(md, /Recomendación experimental \(NO activada en producción\)/)
    assert.match(md, /### Validación en laboratorio sintético/)
    assert.match(md, /### Variaciones de cadencia/)
    assert.match(md, /### Pliegues agrupados y robustez/)
    assert.match(md, /## Límites del banco/)
    assert.equal(md.includes(String(latBase)), false)
    assert.equal(md.includes(String(lngBase)), false)
    assert.equal(md.includes(dir), false, 'no expone rutas privadas')

    const salida = path.join(dir, 'informe.md')
    const consola = execFileSync(process.execPath, [
      script, '--archivo=' + archivo, '--rapido', '--salida=' + salida,
    ], { encoding: 'utf8', env })
    assert.match(consola, /Informe de calibración escrito/)
    assert.match(await readFile(salida, 'utf8'), /# Calibración experimental/)

    const dentroRepo = spawnSync(process.execPath, [
      script, '--archivo=' + archivo, '--rapido', '--salida=' +
        path.resolve(fileURLToPath(new URL('../', import.meta.url)), 'public', 'calibracion.md'),
    ], { encoding: 'utf8', env })
    assert.notEqual(dentroRepo.status, 0)
    assert.match(dentroRepo.stderr, /repositorio|public/i)

    const fuente = await readFile(script, 'utf8')
    assert.doesNotMatch(fuente, /@supabase\/|createClient|XMLHttpRequest|\bfetch\s*\(/)
    assert.doesNotMatch(fuente, /\.insert\(|\.select\(|osrm|valhalla/i)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})