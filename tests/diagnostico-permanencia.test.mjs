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
const diag = await import('../lib/diagnostico-permanencia.ts')
const { LAT, T0, puntoNorte, muestra, escenarioNormal, escenarioSemaforo, escenarioFalsoPositivo, datasetSintetico } = await import('./ayudas-terreno.mjs')

test('9D.1: diagnóstico de permanencia distingue compatible, evidencia física, insuficiente y ausencia', () => {
  const normal = escenarioNormal()
  const evNormal = val.evaluarRecorridoValidacion(normal)
  const dNormal = diag.diagnosticarPermanenciaRecorrido(normal, evNormal)
  assert.equal(dNormal.clasificacionEvidencia, 'permanencia-compatible')
  assert.equal(dNormal.categoriaValidacion, 'referencia-disponible')
  assert.ok((dNormal.distanciaMinimaM ?? 999) < 5)
  assert.ok(dNormal.rachaDentro90Ms >= 15_000)
  assert.ok(dNormal.mejorRachaQuieta?.compatibleConReferencia)
  assert.ok(dNormal.velocidadAproximacionMedianaMs !== null)

  const semaforo = escenarioSemaforo()
  const dSemaforo = diag.diagnosticarPermanenciaRecorrido(semaforo, val.evaluarRecorridoValidacion(semaforo))
  assert.equal(dSemaforo.clasificacionEvidencia, 'evidencia-fisica-sin-parada-compatible')
  assert.equal(dSemaforo.categoriaValidacion, 'sin-parada')
  assert.ok((dSemaforo.distanciaMinimaM ?? 999) <= 90)
  assert.ok(dSemaforo.muestrasDentro90M > 0)
  assert.ok(dSemaforo.huecosCercaDestinoMas15s >= 0)
  assert.ok((dSemaforo.velocidadAlejamientoMedianaMs ?? 0) > 0)

  const sinDestino = {
    id: 'local-sin-destino', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
    muestras: [muestra(0, 0), muestra(5000, 20), muestra(10_000, 40)],
  }
  const dSinDestino = diag.diagnosticarPermanenciaRecorrido(sinDestino)
  assert.equal(dSinDestino.clasificacionEvidencia, 'sin-destino')
  assert.equal(dSinDestino.destinoVerificable, false)
  assert.equal(dSinDestino.motivos.includes('sin-destino-verificable'), true)

  const corto = {
    id: 'local-corto', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
    muestras: [muestra(0, 590), muestra(5000, 600)], destino: puntoNorte(600),
  }
  const dCorto = diag.diagnosticarPermanenciaRecorrido(corto, val.evaluarRecorridoValidacion(corto))
  assert.equal(dCorto.clasificacionEvidencia, 'evidencia-insuficiente')

  // Evidencia física cerca del destino, con racha quieta corta que no alcanza para la referencia.
  const cerca = {
    id: 'local-cerca', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
    muestras: [
      muestra(0, 300), muestra(5000, 150), muestra(10_000, 10), muestra(15_000, 0),
      muestra(25_000, 0), muestra(35_000, 200), muestra(45_000, 400),
    ],
    destino: puntoNorte(0),
  }
  const dCerca = diag.diagnosticarPermanenciaRecorrido(cerca, val.evaluarRecorridoValidacion(cerca))
  assert.equal(dCerca.clasificacionEvidencia, 'evidencia-fisica-sin-parada-compatible')
  assert.ok(dCerca.mejorRachaQuieta)
  assert.equal(dCerca.mejorRachaQuieta.cumpleMuestras, false)
  assert.equal(dCerca.mejorRachaQuieta.cumpleDuracion, false)
  assert.equal(dCerca.motivos.includes('racha-quieta-con-menos-de-3-muestras'), true)
  assert.equal(dCerca.motivos.includes('racha-quieta-menor-a-15-s'), true)
})

test('9D.1: resumen del dataset informa casos de revisión y no imprime coordenadas', () => {
  const dataset = datasetSintetico()
  const resultado = val.evaluarDatasetValidacion(dataset)
  const resumen = diag.diagnosticarPermanenciaDataset(dataset, resultado)
  assert.equal(resumen.bloque, '9D.1 diagnostico retrospectivo de permanencia')
  assert.equal(resumen.totalRecorridos, dataset.recorridos.length)
  assert.equal(resumen.sinDestino, 1)
  assert.equal(resumen.permanenciaCompatible + resumen.evidenciaFisicaSinParadaCompatible +
    resumen.evidenciaInsuficiente + resumen.ausenciaDeParadaCompatible + resumen.sinDestino,
  resumen.totalRecorridos)
  assert.ok(resumen.casosRevisionManual >= 1)
  assert.ok(resumen.casosRevision.length === resumen.casosRevisionManual)
  assert.ok(resumen.minDistanciaMedianaM !== null)
  assert.equal(JSON.stringify(resumen).includes(String(LAT)), false, 'sin coordenadas')
  assert.equal(JSON.stringify(resumen).includes('"lat"'), false)
})