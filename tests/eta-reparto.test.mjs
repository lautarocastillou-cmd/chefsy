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

const { crearEstimadorEtaReparto } = await import('../lib/eta-reparto.ts')

const LAT = -28.4628
const LNG = -65.7785
const p = (norte, este = 0) => [
  LAT + norte / 111_320,
  LNG + este / (111_320 * Math.cos(LAT * Math.PI / 180)),
]
const m = (t, norte, este = 0, extra = {}) => ({ lat: p(norte, este)[0], lng: p(norte, este)[1], t, ...extra })
const destino = { lat: p(1000)[0], lng: p(1000)[1] }
const ruta = [p(0), p(1000)]

test('9A ETA: sin destino o primera muestra inválida devuelve sin-datos', () => {
  const sinDestino = crearEstimadorEtaReparto({ destino: null })
  const r0 = sinDestino.actualizar(m(0, 0))
  assert.equal(r0.estado, 'sin-datos')
  assert.equal(r0.etaLlegadaMs, null)
  assert.equal(r0.etaConfirmacionMs, null)
  assert.equal(r0.motivo, 'sin-destino')

  const estimador = crearEstimadorEtaReparto({ destino, ruta })
  const invalida = estimador.actualizar({ lat: NaN, lng: p(0)[1], t: 0 })
  assert.equal(invalida.aceptada, false)
  assert.equal(invalida.estado, 'sin-datos')
})

test('9A ETA: usa ruta y velocidad derivada de posiciones de forma causal', () => {
  const estimador = crearEstimadorEtaReparto({ destino, ruta })
  const r0 = estimador.actualizar(m(0, 0))
  assert.equal(r0.aceptada, true)
  assert.equal(r0.fuenteDistancia, 'ruta')
  assert.equal(r0.fuenteVelocidad, 'referencia')
  assert.equal(r0.confianza, 'media')
  assert.equal(r0.estado, 'en-camino')
  assert.ok(r0.etaLlegadaMs > 0)
  assert.ok(Math.abs((r0.etaLlegadaMs ?? 0) - Math.round((1000 - 90) / 5.2 * 1000)) <= 1)
  assert.equal(r0.etaConfirmacionMs, Math.round(1000 / 5.2 * 1000) + 15_000)
  assert.ok(r0.rangoMinMs !== null && r0.rangoMaxMs !== null)
  assert.ok(r0.rangoMinMs <= r0.etaConfirmacionMs && r0.etaConfirmacionMs <= r0.rangoMaxMs)

  const r1 = estimador.actualizar(m(5000, 25))
  assert.equal(r1.fuenteVelocidad, 'reciente')
  assert.ok(Math.abs((r1.velocidadEstimadaMs ?? 0) - 5) < 1e-6)
  assert.equal(r1.confianza, 'alta')
  assert.ok(Math.abs((r1.distanciaRestanteM ?? 0) - 975) < 0.5)
  assert.ok(Math.abs((r1.etaLlegadaMs ?? 0) - 177_000) <= 1)
  assert.equal(r1.etaConfirmacionMs, 195_000 + 15_000)
  assert.ok(r1.rangoMinMs <= r1.etaConfirmacionMs && r1.etaConfirmacionMs <= r1.rangoMaxMs)

  // Un duplicado no altera la última estimación ni avanza el estado.
  const dup = estimador.actualizar(m(5000, 25))
  assert.equal(dup.aceptada, false)
  assert.deepEqual(estimador.estado(), r1)
  assert.equal(dup.etaConfirmacionMs, r1.etaConfirmacionMs)
  assert.equal(estimador.estado().etaConfirmacionMs, r1.etaConfirmacionMs)

  const r2 = estimador.actualizar(m(10000, 50))
  assert.ok(Math.abs((r2.distanciaRestanteM ?? 0) - 950) < 0.5)
  assert.ok((r2.etaLlegadaMs ?? 0) < (r1.etaLlegadaMs ?? 0))
})

test('9A ETA: sin ruta usable cae a distancia directa con factor y menor confianza', () => {
  const rutaLejana = [p(0, 500), p(1000, 500)]
  const estimador = crearEstimadorEtaReparto({ destino, ruta: rutaLejana })
  estimador.actualizar(m(0, 0))
  const r = estimador.actualizar(m(5000, 25))
  assert.equal(r.fuenteDistancia, 'directa')
  assert.equal(r.confianza, 'media')
  assert.equal(r.motivo, 'sin-ruta')
  const directa = 975
  assert.ok(Math.abs((r.distanciaRestanteM ?? 0) - directa * 1.4) <= 1)
  assert.ok(r.etaConfirmacionMs !== null && r.etaConfirmacionMs > 0)
})

test('9A ETA: GPS impreciso reduce confianza y no confirma llegada', () => {
  const estimador = crearEstimadorEtaReparto({ destino, ruta })
  let r
  for (let t = 0; t <= 45_000; t += 5000) {
    r = estimador.actualizar(m(t, 1000, 0, { precision: 90 }))
  }
  assert.equal(r.confianza, 'baja')
  assert.equal(r.motivo, 'precision-baja')
  assert.equal(r.estado, 'llegando')
  assert.equal(r.llegada.confirmada, false)
  assert.equal(r.etaLlegadaMs, 0)
  assert.equal(r.etaConfirmacionMs, 15_000)
})

test('9A ETA: al confirmar llegada el tiempo restante y la confirmación quedan en cero', () => {
  const estimador = crearEstimadorEtaReparto({ destino, ruta })
  let r
  let t = 0
  for (let norte = 880; norte <= 1000; norte += 40) {
    r = estimador.actualizar(m(t, norte))
    t += 5000
  }
  // Permanece en destino el tiempo requerido por el detector.
  for (let i = 0; i < 8; i++) {
    r = estimador.actualizar(m(t, 1000, 0))
    t += 5000
  }
  assert.equal(r.llegada.confirmada, true)
  assert.equal(r.estado, 'llegada-confirmada')
  assert.equal(r.etaLlegadaMs, 0)
  assert.equal(r.etaConfirmacionMs, 0)
  assert.equal(r.rangoMinMs, 0)
  assert.equal(r.rangoMaxMs, 0)
  assert.equal(r.distanciaRestanteM, 0)
  assert.equal(r.fuenteDistancia, 'llegada')
})

test('9A ETA: un hueco o un punto impreciso no arrastran velocidad ni confianza', () => {
  const e = crearEstimadorEtaReparto({ destino, ruta })
  e.actualizar(m(0, 0))
  assert.equal(e.actualizar(m(5000, 50)).velocidadEstimadaMs, 10)
  assert.equal(e.actualizar(m(80000, 100)).fuenteVelocidad, 'referencia')
  assert.equal(e.actualizar(m(85000, 500, 0, { precision: 65 })).confianza, 'baja')
  assert.equal(e.actualizar(m(90000, 150)).fuenteVelocidad, 'referencia')
})

test('9A ETA: ruta truncada no anticipa llegada y dos latidos no confirman', () => {
  const e = crearEstimadorEtaReparto({ destino, ruta: [p(0), p(100)] })
  const inicial = e.actualizar(m(0, 100))
  assert.equal(inicial.fuenteDistancia, 'directa')
  assert.ok(inicial.etaLlegadaMs > 0)
  e.actualizar(m(100000, 1000))
  const pendiente = e.actualizar(m(145000, 1000))
  assert.equal(pendiente.etaConfirmacionMs, null)
  assert.equal(pendiente.rangoMaxMs, null)
  assert.equal(e.actualizar(m(190000, 1000)).estado, 'llegada-confirmada')
})

test('9A ETA: reinicio limpio y estado actual accesible', () => {
  const estimador = crearEstimadorEtaReparto({ destino, ruta })
  const r1 = estimador.actualizar(m(0, 0))
  assert.deepEqual(estimador.estado(), r1)
  estimador.reiniciar()
  assert.equal(estimador.estado(), null)
  const r2 = estimador.actualizar(m(0, 0))
  assert.equal(r2.aceptada, true)
  assert.equal(r2.fuenteVelocidad, 'referencia')
})
