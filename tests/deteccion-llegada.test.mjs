import test from 'node:test'
import assert from 'node:assert/strict'

const { crearDetectorLlegada, distanciaEntrePuntosM } = await import('../lib/deteccion-llegada.ts')

const LAT = -28.4628
const LNG = -65.7785
const p = (norte, este = 0) => [
  LAT + norte / 111_320,
  LNG + este / (111_320 * Math.cos(LAT * Math.PI / 180)),
]
const m = (t, norte, este = 0, extra = {}) => ({ lat: p(norte, este)[0], lng: p(norte, este)[1], t, ...extra })
const destino = { lat: p(1000)[0], lng: p(1000)[1] }

test('9A llegada: sin destino, muestras inválidas y tiempos repetidos no cambian el estado', () => {
  const sinDestino = crearDetectorLlegada(null)
  const r0 = sinDestino.procesar(m(1000, 0))
  assert.equal(r0.estado, 'sin-datos')
  assert.equal(r0.motivo, 'sin-destino')
  assert.equal(r0.confirmada, false)

  const detector = crearDetectorLlegada(destino)
  assert.equal(detector.procesar(m(1000, 950)).aceptada, true)
  const dup = detector.procesar(m(1000, 950))
  assert.equal(dup.aceptada, false)
  assert.equal(dup.motivo, 'tiempo-repetido')
  const viejo = detector.procesar(m(500, 950))
  assert.equal(viejo.aceptada, false)
  const invalido = detector.procesar({ lat: NaN, lng: p(0)[1], t: 2000 })
  assert.equal(invalido.aceptada, false)
  assert.equal(invalido.motivo, 'muestra-invalida')
})

test('9A llegada: pasar cerca sin quedarse no confirma llegada', () => {
  const detector = crearDetectorLlegada(destino)
  let ultimo
  for (let norte = 700; norte <= 1300; norte += 25) {
    ultimo = detector.procesar(m((norte - 700) / 10 * 1000, norte, 80))
    assert.equal(ultimo.confirmada, false)
  }
  assert.notEqual(ultimo.estado, 'confirmada')
  assert.equal(detector.estado().confirmada, false)
})

test('9A llegada: confirma tras permanecer en la zona con muestras suficientes y dispersión acotada', () => {
  const detector = crearDetectorLlegada(destino)
  // Llega caminando y queda estacionado con microvariación GPS.
  let rel = 0
  for (let norte = 900; norte < 1000; norte += 100) {
    detector.procesar(m(rel, norte))
    rel += 5000
  }
  const entrada = detector.procesar(m(rel, 1000, 0))
  assert.equal(entrada.aceptada, true)
  assert.equal(entrada.estado, 'en-zona')
  assert.equal(entrada.dentroRadioEntrada, true)
  const tEntrada = rel
  rel += 5000
  detector.procesar(m(rel, 1000, 4))
  rel += 5000
  detector.procesar(m(rel, 1000, -3))
  rel += 5000
  const confirmada = detector.procesar(m(rel, 1000, 2))
  assert.equal(confirmada.confirmada, true)
  assert.equal(confirmada.estado, 'confirmada')
  assert.equal(confirmada.motivo, 'confirmada')
  assert.equal(confirmada.confirmadaEnMs, tEntrada + 15_000)
  assert.ok(confirmada.tiempoEnZonaMs >= 15_000)
  assert.ok(confirmada.muestrasEnZona >= 3)
  assert.ok(confirmada.centroZona && distanciaEntrePuntosM(confirmada.centroZona, destino) < 5)
  // Llegada confirmada queda fijada aunque después se mueva dentro de la zona.
  const posterior = detector.procesar(m(rel + 5000, 990, 0))
  assert.equal(posterior.confirmada, true)
  assert.equal(posterior.estado, 'confirmada')
})

test('9A llegada: GPS impreciso no confirma, reinicia recolección y conserva GPS', () => {
  const detector = crearDetectorLlegada(destino)
  const impreciso = detector.procesar(m(0, 1000, 0, { precision: 80 }))
  assert.equal(impreciso.aceptada, true)
  assert.equal(impreciso.motivo, 'precision-insuficiente')
  assert.equal(impreciso.estado, 'aproximando')
  for (let t = 5000; t <= 40000; t += 5000) {
    const r = detector.procesar(m(t, 1000, 0, { precision: 80 }))
    assert.equal(r.confirmada, false)
  }
  assert.equal(detector.estado().confirmada, false)
  // Luego de precisiones buenas, el tiempo de permanencia empieza de cero.
  const bueno = detector.procesar(m(45000, 1000, 0, { precision: 10 }))
  assert.equal(bueno.estado, 'en-zona')
  assert.equal(bueno.entradaEnMs, 45000)
})

test('9A llegada: huecos largos y dispersión excesiva reinician la permanencia', () => {
  const detector = crearDetectorLlegada(destino)
  detector.procesar(m(0, 1000))
  detector.procesar(m(5000, 1000, 2))
  detector.procesar(m(10000, 1000, -2))
  // Hueco de 61 s: no confirma con una muestra posterior sin nueva permanencia.
  const trasHueco = detector.procesar(m(71000, 1000))
  assert.equal(trasHueco.confirmada, false)
  assert.equal(trasHueco.entradaEnMs, 71000)
  for (let t = 76000; t <= 81000; t += 5000) {
    assert.equal(detector.procesar(m(t, 1000)).confirmada, false)
  }
  assert.equal(detector.procesar(m(86000, 1000)).confirmada, true)

  const disperso = crearDetectorLlegada(destino)
  let r
  for (let t = 0; t <= 30_000; t += 2500) {
    // Cruza la zona entrando a 90 m y saliendo por el otro lado a 10 m/s.
    const norte = 910 + (t / 1000) * 10
    r = disperso.procesar(m(t, norte))
  }
  assert.equal(r.confirmada, false)
})

test('9A llegada: paso lento, ida y vuelta y semáforo a 80 m no confirman', () => {
  for (const posiciones of [
    [920, 940, 960, 980, 1000, 1020, 1040, 1060, 1080, 1100, 1120],
    [930, 1080, 930, 930],
    Array(16).fill(920),
  ]) {
    const d = crearDetectorLlegada(destino)
    posiciones.forEach((norte, i) => assert.equal(d.procesar(m(i * 5000, norte)).confirmada, false))
  }
})

test('9A llegada: acepta tres latidos cada 45 s y congela la permanencia al confirmar', () => {
  const d = crearDetectorLlegada(destino)
  d.procesar(m(0, 1000))
  assert.equal(d.procesar(m(45000, 1000)).confirmada, false)
  assert.equal(d.procesar(m(90000, 1000)).confirmada, true)
  assert.equal(d.procesar(m(120000, 1400)).tiempoEnZonaMs, 90000)
  const previo = d.estado()
  d.procesar(m(1000, 990))
  assert.deepEqual(d.estado(), previo)
})

test('9A llegada: procesamiento estrictamente causal y reinicio limpio', () => {
  const muestras = []
  let t = 0
  for (let norte = 880; norte <= 1000; norte += 20) {
    muestras.push(m(t, norte, 0, { precision: 12 }))
    t += 5000
  }
  for (let i = 0; i < 5; i++) muestras.push(m(t + i * 5000, 1000, 3))
  const completo = crearDetectorLlegada(destino)
  const resultados = muestras.map(s => completo.procesar(s))
  const prefijo = crearDetectorLlegada(destino)
  const resultadosPrefijo = muestras.slice(0, 5).map(s => prefijo.procesar(s))
  assert.deepEqual(resultadosPrefijo, resultados.slice(0, 5))
  completo.reiniciar()
  assert.equal(completo.estado().estado, 'sin-datos')
  assert.equal(completo.estado().confirmada, false)
})
