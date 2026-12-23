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

const pres = await import('../lib/presentador-eta.ts')

const estimacionBase = (extra = {}) => ({
  estado: 'en-camino', etaLlegadaMs: 420_000, distanciaRestanteM: 1200,
  confianza: 'alta', motivo: 'ok', llegada: { confirmada: false, dentroRadioEntrada: false, estado: 'fuera' },
  ...extra,
})
const entrada = (ahoraMs, extra = {}) => ({
  ahoraMs, ultimaMuestraMs: ahoraMs, intervaloEsperadoMs: 5000, estimacion: estimacionBase(), ...extra,
})

test('10A: solo muestras distintas y cercanas sostienen el aviso de llegada', () => {
  const leer = (t, d, previo, ahora = t) => pres.actualizarPresentadorEta(entrada(ahora, {
    ultimaMuestraMs: t,
    estimacion: estimacionBase({llegada: {estado: 'en-zona', distanciaM: d, tiempoEnZonaMs: t, muestrasEnZona: 3}}),
  }), previo)
  const semaforo = leer(0, 80)
  const cerca = leer(20000, 50, semaforo.estado)
  assert.equal(cerca.salida.estado, 'proximo-al-destino')
  assert.equal(leer(20000, 50, cerca.estado, 35000).salida.estado, 'proximo-al-destino')
  assert.equal(leer(35000, 45, cerca.estado).salida.estado, 'llegando')
})

test('10A: rangos de minutos enteros, sin segundos visibles y deterministas', () => {
  const rangoAlta = pres.calcularRangoMinutos(420_000, 'alta')
  assert.deepEqual(rangoAlta, { min: 6, max: 8 })
  const rangoMedia = pres.calcularRangoMinutos(180_000, 'media')
  assert.deepEqual(rangoMedia, { min: 2, max: 4 })
  for (const confianza of ['alta', 'media', 'baja']) {
    for (const eta of [0, 30_000, 60_000, 180_000, 420_000, 900_000]) {
      const r = pres.calcularRangoMinutos(eta, confianza)
      assert.ok(Number.isInteger(r.min) && Number.isInteger(r.max))
      assert.ok(r.min >= 1 && r.max >= r.min)
    }
  }
  const a = pres.actualizarPresentadorEta(entrada(1000))
  const b = pres.actualizarPresentadorEta(entrada(1000))
  assert.deepEqual(a, b)
  assert.equal(a.salida.estado, 'en-camino-confiable')
  assert.equal(a.salida.mensaje, 'Llega en 6–8 min')
  assert.doesNotMatch(a.salida.mensaje, /\d+\s*s\b|segundo/i)
  assert.equal(a.salida.mostrarEta, true)
  assert.equal(JSON.stringify(a.salida).includes('lat'), false)
})

test('10A: entrega administrativa y cercanía confirmada se separan y no se atribuyen al GPS', () => {
  const entrega = pres.actualizarPresentadorEta(entrada(1000, {
    entregadoAdministrativamente: true,
    estimacion: estimacionBase({ llegada: { confirmada: true, estado: 'confirmada' } }),
  }))
  assert.equal(entrega.salida.estado, 'entregado-administrativamente')
  assert.equal(entrega.salida.mensaje, '¡Pedido entregado!')
  assert.equal(entrega.salida.mostrarEta, false)
  assert.ok(entrega.salida.motivos.includes('entrega-administrativa'))

  const cerca = pres.actualizarPresentadorEta(entrada(1000, {
    estimacion: estimacionBase({ llegada: { confirmada: true, estado: 'confirmada' } }),
  }))
  assert.equal(cerca.salida.estado, 'cercania-confirmada')
  assert.match(cerca.salida.mensaje, /cerca de tu domicilio/i)
  assert.doesNotMatch(cerca.salida.mensaje, /entregado/i)
  assert.equal(cerca.salida.mostrarEta, false)
})

test('10A: señal atrasada y perdida ocultan la ETA y se recuperan al llegar una muestra', () => {
  const normal = pres.actualizarPresentadorEta(entrada(0))
  const atrasada = pres.actualizarPresentadorEta({ ...entrada(20_000), ultimaMuestraMs: 0 }, normal.estado)
  assert.equal(atrasada.salida.estado, 'senal-atrasada')
  assert.equal(atrasada.salida.mensaje, 'Actualizando ubicación…')
  assert.equal(atrasada.salida.mostrarEta, false)
  const perdida = pres.actualizarPresentadorEta({ ...entrada(70_000), ultimaMuestraMs: 0 }, atrasada.estado)
  assert.equal(perdida.salida.estado, 'senal-perdida')
  assert.equal(perdida.salida.mostrarEta, false)
  assert.match(perdida.salida.mensaje, /sin señal reciente/i)
  const recuperada = pres.actualizarPresentadorEta(entrada(80_000), perdida.estado)
  assert.equal(recuperada.salida.estado, 'en-camino-confiable')
  assert.equal(recuperada.salida.mostrarEta, true)
})

test('10A: nunca muestra una ETA vencida como vigente', () => {
  const inicial = pres.actualizarPresentadorEta(entrada(0, { estimacion: estimacionBase({ etaLlegadaMs: 60_000 }) }))
  assert.equal(inicial.salida.mostrarEta, true)
  const vencida = pres.actualizarPresentadorEta({
    ahoraMs: 100_000, ultimaMuestraMs: 0, intervaloEsperadoMs: 60_000,
    estimacion: estimacionBase({ etaLlegadaMs: 60_000 }),
  }, inicial.estado)
  assert.equal(vencida.salida.etaVencida, true)
  assert.equal(vencida.salida.mostrarEta, false)
  assert.equal(vencida.salida.estado, 'en-camino-sin-confianza')
  assert.equal(vencida.salida.mensaje, 'Tu pedido sigue en camino.')
})

test('10A: histéresis de rango evita saltos bruscos sin evidencia sostenida', () => {
  const primero = pres.actualizarPresentadorEta(entrada(0, {
    estimacion: estimacionBase({ etaLlegadaMs: 420_000 }),
  }))
  assert.deepEqual(primero.salida.rangoMinutos, { min: 6, max: 8 })
  // Cambio brusco a 2-4 min: espera evidencia sostenida de 30 s.
  const cambio = pres.actualizarPresentadorEta(entrada(5000, {
    estimacion: estimacionBase({ etaLlegadaMs: 180_000, distanciaRestanteM: 400 }),
  }), primero.estado)
  assert.deepEqual(cambio.salida.rangoMinutos, { min: 6, max: 8 })
  const sostenido = pres.actualizarPresentadorEta(entrada(20_000, {
    estimacion: estimacionBase({ etaLlegadaMs: 180_000, distanciaRestanteM: 400 }),
  }), cambio.estado)
  assert.deepEqual(sostenido.salida.rangoMinutos, { min: 6, max: 8 }, 'aún no pasaron 30 s')
  const aceptado = pres.actualizarPresentadorEta(entrada(35_000, {
    estimacion: estimacionBase({ etaLlegadaMs: 180_000, distanciaRestanteM: 400 }),
  }), sostenido.estado)
  assert.deepEqual(aceptado.salida.rangoMinutos, { min: 2, max: 4 })
  assert.equal(aceptado.salida.estado, 'proximo-al-destino')
})

test('10A: política forzada y presentación conservadora ocultan ETA cuando corresponde', () => {
  const forzada = pres.actualizarPresentadorEta(entrada(0, { forzarSinEta: true }))
  assert.equal(forzada.salida.mostrarEta, false)
  assert.equal(forzada.salida.estado, 'en-camino-sin-confianza')
  assert.equal(forzada.salida.mensaje, 'Tu pedido sigue en camino.')
  const forzadaCerca = pres.actualizarPresentadorEta(entrada(0, {
    forzarSinEta: true,
    estimacion: estimacionBase({ distanciaRestanteM: 250 }),
  }))
  assert.equal(forzadaCerca.salida.mostrarEta, false)
  assert.equal(forzadaCerca.salida.estado, 'en-camino-sin-confianza')

  const conservadoraMedia = pres.actualizarPresentadorEta(entrada(0, {
    exigirConfianzaAlta: true,
    estimacion: estimacionBase({ confianza: 'media' }),
  }))
  assert.equal(conservadoraMedia.salida.mostrarEta, false)
  assert.ok(conservadoraMedia.salida.motivos.includes('confianza-no-alta'))
  const conservadoraAlta = pres.actualizarPresentadorEta(entrada(0, {
    exigirConfianzaAlta: true,
    estimacion: estimacionBase({ confianza: 'alta' }),
  }))
  assert.equal(conservadoraAlta.salida.mostrarEta, true)
})

test('10A: muy cerca y sin información usan mensajes sin segundos ni datos ajenos', () => {
  const cerca = pres.actualizarPresentadorEta(entrada(0, {
    estimacion: estimacionBase({ distanciaRestanteM: 80 }),
  }))
  assert.equal(cerca.salida.estado, 'proximo-al-destino')
  assert.equal(cerca.salida.mensaje, 'Tu pedido está cerca.')
  assert.equal(cerca.salida.mostrarEta, false)
  const sinInfo = pres.actualizarPresentadorEta({ ahoraMs: 1000, ultimaMuestraMs: null, estimacion: null })
  assert.equal(sinInfo.salida.estado, 'sin-informacion')
  assert.equal(sinInfo.salida.mensaje, 'Estamos esperando información del cadete.')
  assert.equal(sinInfo.salida.confianza, 'sin-datos')
})
