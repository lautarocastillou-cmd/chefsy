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
const conf = await import('../lib/confianza-terreno.ts')
const { LAT, T0, muestra, puntoNorte, escenarioNormal, datasetSintetico } = await import('./ayudas-terreno.mjs')

const escenarioSenalDispersa = () => {
  const muestras = []
  for (let t = 0; t <= 170_000; t += 25_000) muestras.push(muestra(t, Math.min(600, (6 * t) / 1000)))
  return {
    id: 'local-senal', observado: true, reconstruido: false, etiquetas: ['mediano', 'individual'],
    muestras, destino: puntoNorte(600), enCaminoMs: T0, entregadoMs: T0 + 300_000,
    ordenEntrega: 1, grupoTrayectoria: 'grupo-senal',
  }
}

const escenarioDetencionProlongada = () => {
  const muestras = []
  for (let t = 0; t <= 70_000; t += 10_000) muestras.push(muestra(t, 500))
  for (let t = 80_000; t <= 320_000; t += 10_000) {
    muestras.push(muestra(t, 500 + (6 * (t - 70_000)) / 1000))
  }
  return {
    id: 'local-detencion', observado: true, reconstruido: false, etiquetas: ['mediano', 'individual'],
    muestras, destino: puntoNorte(2000), enCaminoMs: T0, entregadoMs: T0 + 400_000,
    ordenEntrega: 1, grupoTrayectoria: 'grupo-detencion',
  }
}

test('9D.3: políticas de confianza informan error y disponibilidad conjuntamente', () => {
  const normal = escenarioNormal()
  const ev = val.evaluarRecorridoValidacion(normal)
  const salida = conf.evaluarConfianzaRecorrido(normal, ev)
  assert.ok(salida.observaciones.length > 0)
  const result = conf.evaluarConfianzaDataset(datasetSintetico(), val.evaluarDatasetValidacion(datasetSintetico()))
  assert.equal(result.bloque, '9D.3 politicas de confianza y disponibilidad')
  assert.equal(result.politicas.length, 6)
  assert.equal(result.llegada.politicas.length, 6)
  assert.equal(result.confirmacion.politicas.length, 6)
  for (const p of result.llegada.politicas) {
    assert.ok(p.nBase > 0)
    assert.ok(p.disponibilidadPct !== null && p.disponibilidadPct <= 100 && p.disponibilidadPct >= 0)
    assert.ok(p.nDisponible <= p.nBase)
    assert.ok(p.nDisponible + p.ocultas === p.nBase)
    assert.ok(p.coberturaRangoUsadoPct !== null)
    assert.ok(p.amplitudRangoUsadaMedianaMs !== null)
    assert.ok(p.amplitudRangoUsadaP90Ms >= p.amplitudRangoUsadaMedianaMs)
  }
  const base = result.llegada.politicas.find(p => p.politica.id === 'base')
  const combinada = result.llegada.politicas.find(p => p.politica.id === 'nd_combinada')
  assert.equal(base.disponibilidadPct, 100)
  assert.ok(combinada.disponibilidadPct < 100, 'la política combinada oculta casos marcados')
  assert.ok(combinada.maeMs !== null && combinada.maeMs >= 0)
  assert.ok(combinada.nDisponible < base.nDisponible)
  const amplios = result.llegada.politicas.find(p => p.politica.id === 'rangos_amplios')
  assert.equal(amplios.disponibilidadPct, 100)
  assert.ok((amplios.coberturaRangoUsadoPct ?? 0) >= (base.coberturaRangoUsadoPct ?? 0))
  assert.equal(JSON.stringify(result).includes(String(LAT)), false, 'sin coordenadas')
})

test('9D.3: señal dispersa, detención prolongada y orden incierto activan sus políticas', () => {
  const evaluacion = val.evaluarDatasetValidacion({
    formato: 'chefsy.historial-recorridos', version: 1, generadoEn: '2026-12-23T12:00:00.000Z',
    origen: 'fixture-sintetico', advertencias: ['Privado'],
    recorridos: [escenarioSenalDispersa(), escenarioDetencionProlongada()],
  })
  const res = conf.evaluarConfianzaDataset({
    formato: 'chefsy.historial-recorridos', version: 1, generadoEn: '2026-12-23T12:00:00.000Z',
    origen: 'fixture-sintetico', advertencias: ['Privado'],
    recorridos: [escenarioSenalDispersa(), escenarioDetencionProlongada()],
  }, evaluacion)
  const obsSenal = res.recorridos.find(r => r.id === 'local-senal').observaciones
  const obsDetencion = res.recorridos.find(r => r.id === 'local-detencion').observaciones
  assert.ok(obsSenal.some(o => o.banderaSenal))
  assert.ok(obsDetencion.some(o => o.banderaDetencion))
  const pol = (id) => res.llegada.politicas.find(p => p.politica.id === id)
  assert.ok(pol('nd_senal').disponibilidadPct < 100)
  assert.ok(pol('nd_detencion').disponibilidadPct < 100)
  assert.ok(pol('nd_senal').ocultas > 0)

  const simultaneo = escenarioNormal()
  simultaneo.etiquetas = ['mediano', 'simultaneo']
  const soloSim = conf.evaluarConfianzaRecorrido(simultaneo, val.evaluarRecorridoValidacion(simultaneo))
  assert.ok(soloSim.observaciones.every(o => !o.banderaOrden))
  const segundo = { ...simultaneo, id: 'local-otro', enCaminoMs: T0 + 30_000, entregadoMs: T0 + 60_000 }
  const resSim = conf.evaluarConfianzaDataset({
    formato: 'chefsy.historial-recorridos', version: 2, generadoEn: '2026-12-23T12:00:00.000Z',
    origen: 'fixture-sintetico', advertencias: ['Privado'], recorridos: [simultaneo, segundo],
  })
  const observadas = resSim.recorridos[0].observaciones
  assert.ok(observadas.some(o => o.banderaOrden))
  for (const o of observadas) assert.equal(o.banderaOrden, o.tRelMs >= 30_000 && o.tRelMs < 60_000)
  const ndOrden = resSim.llegada.politicas.find(p => p.politica.id === 'nd_orden')
  assert.ok(ndOrden.disponibilidadPct > 0 && ndOrden.disponibilidadPct < 100)
})

test('9D.3: pasos cortos continuos no son una detención de 60 segundos', () => {
  const r = escenarioNormal()
  r.muestras = Array.from({ length: 65 }, (_, i) => muestra(i * 5000, Math.min(i * 10, 600)))
  const obs = conf.evaluarConfianzaRecorrido(r).observaciones
  assert.ok(obs.some(o => o.tRelMs > 120_000))
  assert.ok(obs.every(o => !o.banderaDetencion))
})
