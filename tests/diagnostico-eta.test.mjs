import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

if (!globalThis.__chefsyResolverPruebas) {
  globalThis.__chefsyResolverPruebas = true
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try { return nextResolve(specifier, context) } catch (error) {
        if (error?.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.')) return nextResolve(specifier + '.ts', context)
        throw error
      }
    },
  })
}

const val = await import('../lib/validacion-terreno.ts')
const diag = await import('../lib/diagnostico-eta.ts')
const { LAT, T0, muestra, puntoNorte, escenarioNormal, datasetSintetico } = await import('./ayudas-terreno.mjs')

test('9D.2: último movimiento expira aunque cada intervalo sea menor a 20 s', () => {
  const puntos = [muestra(0, 0), muestra(5000, 50), muestra(10000, 50), muestra(20000, 50), muestra(20001, 50)]
  assert.ok(diag.velocidadUltimoMovimiento20s(puntos, 3) > 9)
  assert.equal(diag.velocidadUltimoMovimiento20s(puntos, 4), diag.VELOCIDAD_REFERENCIA_ALTERNATIVA_MS)
})

test('9D.2: alternativas causales comparan contra el estimador actual sin cambiar la línea base', () => {
  const normal = escenarioNormal()
  const ev = val.evaluarRecorridoValidacion(normal)
  const res = diag.evaluarAlternativasEtaRecorrido(normal, { evaluacion: ev })
  assert.equal(res.destinoVerificable, true)
  assert.equal(res.categoria, 'referencia-disponible')
  assert.ok(res.metricas.actual.n > 0)
  const confirmacion = val.resumirObservacionesEta(ev.observaciones.filter(o => o.tipo === 'llegada' && o.horizonteMs === null))
  assert.ok(Math.abs((res.metricas.actual.maeMs ?? -1) - (confirmacion.maeMs ?? -2)) < 1e-6)
  assert.equal(res.metricas.actual.n, confirmacion.n)
  for (const alternativa of diag.ALTERNATIVAS_ETA) {
    const m = res.metricas[alternativa.id]
    assert.ok(m.n > 0, alternativa.id + ' con observaciones')
    assert.ok(m.maeMs !== null && Number.isFinite(m.maeMs), alternativa.id + ' MAE finito')
    assert.ok(m.medianaMs !== null && m.p90Ms !== null && m.p95Ms !== null)
  }
  for (const horizonte of res.metricasPorHorizonte) {
    assert.equal(horizonte.metricas.actual.n, ev.observaciones.filter(o =>
      o.tipo === 'llegada' && o.horizonteMs === horizonte.horizonteMs).length,
    horizonte.etiqueta + ' mantiene el conteo de la validación')
  }
  assert.ok(res.contexto.huecosMayores15sAntesDeEntrada >= 0)
  assert.equal(JSON.stringify(res).includes(String(LAT)), false)
})

test('9D.2: las predicciones no cambian al modificar muestras futuras después de la entrada', () => {
  const normal = escenarioNormal()
  const full = diag.evaluarAlternativasEtaRecorrido(normal)
  const corte = normal.muestras.findIndex(m => m.t >= T0 + 110_000)
  assert.ok(corte > 0)
  const truncado = { ...normal, muestras: normal.muestras.slice(0, corte) }
  const recorte = diag.evaluarAlternativasEtaRecorrido(truncado)
  const h1Full = full.muestrasHorizonte.find(m => m.horizonteMs === 60_000)
  const h1Recorte = recorte.muestrasHorizonte.find(m => m.horizonteMs === 60_000)
  assert.ok(h1Full && h1Recorte)
  assert.equal(h1Full.tRelMs, h1Recorte.tRelMs)
  for (const alternativa of diag.ALTERNATIVAS_ETA) {
    assert.deepEqual(h1Full.predicciones[alternativa.id], h1Recorte.predicciones[alternativa.id])
  }
})

test('9D.2: resumen del dataset reporta alternativas, horizontes y casos críticos sin coordenadas', () => {
  const dataset = datasetSintetico()
  const evaluacion = val.evaluarDatasetValidacion(dataset)
  const resumen = diag.diagnosticarEtaDataset(dataset, evaluacion)
  assert.equal(resumen.bloque, '9D.2 diagnostico causal de ETA y simultaneos')
  assert.equal(resumen.totalRecorridos, dataset.recorridos.length)
  assert.equal(resumen.metricasGlobales.actual.n, evaluacion.metricas.llegada.n)
  assert.ok(Math.abs((resumen.metricasGlobales.actual.maeMs ?? -1) - (evaluacion.metricas.llegada.maeMs ?? -2)) < 1e-6)
  assert.equal(resumen.metricasPorHorizonte.length, 5)
  for (const alternativa of diag.ALTERNATIVAS_ETA) {
    assert.ok(resumen.metricasGlobales[alternativa.id].n > 0)
  }
  assert.ok(Array.isArray(resumen.casosCriticos))
  assert.ok(resumen.recorridos.some(r => r.categoria === 'sin-destino'))
  assert.equal(JSON.stringify(resumen).includes(String(LAT)), false, 'sin coordenadas')
  assert.equal(/"lat"|"lng"/.test(JSON.stringify(resumen)), false)
})
