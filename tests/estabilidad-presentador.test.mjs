import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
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

const esc = await import('../lib/escenarios-llegada.ts')
const estab = await import('../lib/estabilidad-presentador.ts')
const seq = await import('../lib/presentador-secuencia.ts')
const pres = await import('../lib/presentador-eta.ts')
const helpers = await import('./ayudas-terreno.mjs')

const estimacion = (extra = {}) => ({
  estado: 'en-camino', etaLlegadaMs: 420_000, distanciaRestanteM: 1200,
  confianza: 'alta', motivo: 'ok',
  llegada: { confirmada: false, dentroRadioEntrada: false, estado: 'fuera' },
  ...extra,
})
const evento = (tRelMs, extra = {}) => ({
  tRelMs, tMs: tRelMs, intervaloEsperadoMs: 5000,
  estimacion: estimacion(), banderas: { senal: false, detencion: false, otroPedidoActivo: false },
  entregadoAdministrativamente: false, ...extra,
})

test('10C: cadencias 2,5/5/8/15 s no generan falsas entregas ni ETA vencida vigente', () => {
  for (const intervaloMs of esc.CADENCIAS_LLEGADA_MS) {
    const escenario = esc.generarEscenarioLlegada('normal', { intervaloMs })
    const resultado = estab.evaluarEstabilidadEscenarioLlegada(escenario)
    assert.equal(resultado.bloque, '10C estabilidad y experiencia del presentador')
    for (const variante of seq.VARIANTES_PRESENTADOR) {
      const m = resultado.variantes[variante]
      assert.ok(m.duracionMs > 0)
      assert.ok(m.cambiosEta >= 0 && m.cambiosEstado >= 0)
      assert.ok(m.cambiosEtaPorMinuto !== null && Number.isFinite(m.cambiosEtaPorMinuto))
      assert.ok(m.cambiosEstadoPorMinuto !== null && Number.isFinite(m.cambiosEstadoPorMinuto))
      assert.equal(m.falsasConfirmacionesEntrega, 0)
      assert.ok(m.tiempoEtaVisiblePct !== null && m.tiempoEtaVisiblePct >= 0 && m.tiempoEtaVisiblePct <= 100)
      assert.doesNotMatch(m.mensajeFinal, /\d+\s*s\b|segundo/i)
    }
  }
  const latidos = estab.evaluarEstabilidadEscenarioLlegada(esc.generarEscenarioLlegada('latidos_45s'))
  assert.ok(latidos.eventos >= 3)
  for (const variante of seq.VARIANTES_PRESENTADOR) {
    assert.equal(latidos.variantes[variante].falsasConfirmacionesEntrega, 0)
  }
  assert.equal(JSON.stringify(latidos).includes(String(helpers.LAT)), false)
})

test('10C: recuperación después de perder señal se mide y no hay falsa entrega', () => {
  const secuencia = {
    destinoVerificable: true, inicioMs: 0, duracionMs: 105_000, intervaloEsperadoMs: 5000,
    eventos: [
      evento(0, { estimacion: estimacion({ etaLlegadaMs: 60_000 }) }),
      evento(5000, { estimacion: estimacion({ etaLlegadaMs: 60_000 }) }),
      evento(100_000, { estimacion: estimacion({ etaLlegadaMs: 180_000 }) }),
    ],
  }
  const resultado = estab.evaluarEstabilidadSecuencia(secuencia, { pasoMs: 1000 })
  const actual = resultado.variantes.actual
  assert.equal(actual.eventosSenalPerdida, 1)
  assert.equal(actual.recuperacionesSenal, 1)
  assert.ok((actual.tiempoRecuperacionSenalMedianaMs ?? 0) >= 30_000 && actual.tiempoRecuperacionSenalMedianaMs <= 40_000)
  assert.equal(actual.falsasConfirmacionesEntrega, 0)
  assert.ok(actual.tiempoEtaVencidaMs > 0, 'la ETA vencida se contabiliza sin mostrarse como vigente')
  assert.equal(actual.tiempoEtaVencidaVisibleMs, 0)
  // Salto de pestaña oculta: una sola actualización al volver, sin ráfaga de cambios.
  const antes = pres.actualizarPresentadorEta({ ahoraMs: 0, ultimaMuestraMs: 0, intervaloEsperadoMs: 5000, estimacion: estimacion() })
  const despues = pres.actualizarPresentadorEta({ ahoraMs: 120_000, ultimaMuestraMs: 0, intervaloEsperadoMs: 5000, estimacion: estimacion() }, antes.estado)
  assert.equal(despues.salida.estado, 'senal-perdida')
  assert.equal(despues.salida.mostrarEta, false)
})

test('10C: un semáforo, un cruce lento o GPS impreciso no anuncian llegada', () => {
  for (const caso of ['semaforo_cercano', 'paso_lento', 'gps_impreciso']) {
    for (const intervaloMs of [2500, 5000, 8000, 15000]) {
      const r = estab.evaluarEstabilidadEscenarioLlegada(esc.generarEscenarioLlegada(caso, { intervaloMs }))
      for (const m of Object.values(r.variantes)) {
        assert.equal(m.transicionesIncorrectasLlegada, 0, caso + ' ' + intervaloMs)
        assert.equal(m.tiempoEtaVencidaVisibleMs, 0)
      }
    }
  }
})

test('10C: detención prolongada, señal y otro pedido activo afectan la política combinada', () => {
  const muestras = []
  for (let t = 0; t <= 70_000; t += 10_000) muestras.push(helpers.muestra(t, 500))
  for (let t = 80_000; t <= 320_000; t += 10_000) {
    muestras.push(helpers.muestra(t, 500 + (6 * (t - 70_000)) / 1000))
  }
  const detencion = {
    id: 'local-detencion', observado: true, reconstruido: false, etiquetas: ['mediano', 'individual'],
    muestras, destino: helpers.puntoNorte(2000), enCaminoMs: helpers.T0, entregadoMs: helpers.T0 + 400_000,
    ordenEntrega: 1, grupoTrayectoria: 'grupo-detencion',
  }
  const eventos = seq.construirEventosRecorrido(detencion)
  assert.ok(eventos.eventos.some(e => e.banderas.detencion))
  const resultado = estab.evaluarEstabilidadRecorrido(detencion)
  assert.ok(resultado.variantes.combinada.tiempoEtaVisibleMs <= resultado.variantes.actual.tiempoEtaVisibleMs)

  const dataset = helpers.datasetSintetico()
  const estabDataset = estab.evaluarEstabilidadDataset(dataset, { pasoMs: 2000 })
  assert.equal(estabDataset.evaluables, 9)
  assert.ok(estabDataset.agregado.actual.duracionMs > 0)
  assert.ok(estabDataset.agregado.combinada.tiempoEtaVisibleMs <= estabDataset.agregado.actual.tiempoEtaVisibleMs)
  assert.equal(estabDataset.agregado.actual.falsasConfirmacionesEntrega, 0)
  assert.equal(JSON.stringify(estabDataset).includes(String(helpers.LAT)), false)
})

test('10C: cambio de destino se mantiene estable y la pestaña oculta está prevista en el laboratorio', async () => {
  const cambio = estab.evaluarEstabilidadEscenarioLlegada(esc.generarEscenarioLlegada('cambio_destino', { intervaloMs: 5000 }))
  assert.ok(cambio.eventos > 0)
  for (const variante of seq.VARIANTES_PRESENTADOR) {
    assert.equal(cambio.variantes[variante].falsasConfirmacionesEntrega, 0)
    assert.ok(cambio.variantes[variante].cambiosEstado >= 0)
  }
  const ui = await readFile(new URL('../components/maptest/EscenarioLlegadaEta.tsx', import.meta.url), 'utf8')
  assert.match(ui, /visibilitychange/)
  assert.match(ui, /document\.hidden/)
  assert.match(ui, /requestAnimationFrame/)
})
