import test from 'node:test'
import assert from 'node:assert/strict'
import { crearReproductorGps, prepararTrayecto, proyectarGps } from '../lib/trayecto-gps.ts'
import { moverMarcador } from '../lib/movimiento-mapa.ts'

test('con ritmo estable sigue en movimiento al llegar la próxima muestra y no acumula atraso', () => {
  for (const ms of [2000, 3000, 5000, 10000, 30000]) {
    const gps = crearReproductorGps(a, 1000)
    let anterior = a[0]
    for (let i = 0; i < 12; i++) {
      const lat = a[0] + (i + 1) * ms * 0.01 / 111320
      assert.ok(gps.agregar([lat, a[1]], 1000 + (i + 1) * ms, i * ms))
      for (let t = 20; t <= ms; t += 20) {
        const estado = gps.avanzar(i * ms + t)
        assert.ok(estado && !estado.final)
        assert.ok(estado.punto[0] > anterior)
        anterior = estado.punto[0]
      }
      assert.ok((lat - anterior) * 111320 < 10)
    }
  }
})

test('una ráfaga conserva la esquina real aunque no haya ruta y se frena al final', () => {
  const gps = crearReproductorGps(a, 1000)
  gps.agregar(esquina, 6000, 10)
  gps.agregar(b, 11000, 40)
  const puntos = []
  for (let t = 50; t < 15000; t += 16) {
    const dato = gps.avanzar(t)
    if (dato) puntos.push(dato.punto)
  }
  assert.ok(puntos.includes(esquina))
  assert.deepEqual(puntos.at(-1), b)
  assert.equal(gps.avanzar(20000), undefined)
})

test('no salta al recuperar la pantalla y descarta puntos viejos, duplicados o aislados', () => {
  const gps = crearReproductorGps(a, 1000)
  assert.equal(gps.agregar([-28.4, -65.8], 2000, 1000), false)
  assert.ok(gps.agregar(esquina, 6000, 5000))
  assert.equal(gps.agregar(a, 4000, 5200), false)
  assert.equal(gps.agregar(esquina, 7000, 6000), false)
  const antes = gps.avanzar(5020).punto
  const despues = gps.avanzar(14000).punto
  assert.ok((despues[0] - antes[0]) * 111320 < 1.41)
})

test('el marcador se mueve incluso dentro de un píxel y mantiene el anclaje de Leaflet', () => {
  const style = {}
  const mapa = { project: ([x, y]) => ({ x, y, round: () => ({ x: Math.round(x), y: Math.round(y) }) }), getZoom: () => 14 }
  const marcador = { getElement: () => ({ firstElementChild: { style } }), setLatLng: () => {} }
  moverMarcador(mapa, marcador, 1.12, 2, false, false, true)
  assert.equal(style.translate, '0.120px 0.000px')
  moverMarcador(mapa, marcador, 1.28, 2, false, false, true)
  assert.equal(style.translate, '0.280px 0.000px')
})

const a = [-28.46, -65.79], esquina = [-28.4596, -65.79], b = [-28.4596, -65.7894]
const ruta = [a, esquina, b]

test('un solo ciclo de dibujo para ráfagas, sin cuadros pendientes al ocultar o desmontar', () => {
  const eventos = new EventTarget()
  const cuadros = new Map()
  let secuencia = 0
  const previos = {}
  const entorno = {
    document: eventos,
    window: { matchMedia: () => ({ matches: false }) },
    requestAnimationFrame: fn => { cuadros.set(++secuencia, fn); return secuencia },
    cancelAnimationFrame: id => cuadros.delete(id),
  }
  for (const [clave, valor] of Object.entries(entorno)) {
    previos[clave] = globalThis[clave]
    globalThis[clave] = valor
  }
  try {
    const gps = crearReproductorGps(a, 1000)
    const posiciones = []
    const dibujar = (lat, lng) => posiciones.push([lat, lng])
    gps.agregar(esquina, 6000, 0)
    gps.reproducir(dibujar, false)
    gps.agregar(b, 11000, 20)
    gps.reproducir(dibujar, false)
    assert.equal(cuadros.size, 1)
    const paso = cuadros.get(1)
    cuadros.delete(1)
    paso(32)
    assert.equal(cuadros.size, 1)
    assert.ok(posiciones[0][0] > a[0] && posiciones[0][0] < esquina[0])
    eventos.hidden = true
    eventos.dispatchEvent(new Event('visibilitychange'))
    assert.deepEqual(posiciones.at(-1), b)
    assert.equal(cuadros.size, 0)
    eventos.hidden = false
    gps.agregar(a, 16000, 50)
    gps.reproducir(dibujar, true)
    gps.detener()
    assert.equal(cuadros.size, 0)
  } finally {
    for (const [clave, valor] of Object.entries(previos)) {
      if (valor === undefined) delete globalThis[clave]
      else globalThis[clave] = valor
    }
  }
})

test('dobla por la esquina a velocidad uniforme incluso con vértices repetidos', () => {
  const t = prepararTrayecto(a, b, [a, esquina, esquina, b], 0)
  assert.equal(t.posicion(0.4)[1], a[1])
  assert.equal(t.posicion(0.6)[0], b[0])
  assert.deepEqual(t.posicion(1.2), b)
  assert.equal(Math.floor(proyectarGps(t.posicion(0.4), ruta, 0).avance), 0)
})

test('no fuerza la calle si retrocede, se desvía o hay una vuelta larga', () => {
  const directo = prepararTrayecto(a, b, [], 0)
  for (const r of [[b, esquina, a], [[-28.47, -65.8], esquina, b], [a, [-28.47, -65.78], b]]) {
    assert.deepEqual(prepararTrayecto(a, b, r, 0).posicion(0.5), directo.posicion(0.5))
  }
})

test('empalma desde el cuadro visible y termina exactamente en la coordenada recibida', () => {
  const visible = prepararTrayecto(a, esquina, ruta, 0).posicion(0.7)
  const fin = [b[0] + 0.00004, b[1]]
  const t = prepararTrayecto(visible, fin, ruta, 0)
  assert.deepEqual(t.posicion(0), visible)
  assert.deepEqual(t.posicion(1), fin)
})

// ── Bloque 6B: motor de movimiento continuo ───────────────────────────────────
const metro = (norte, este) => [
  a[0] + norte / 111320,
  a[1] + este / (111320 * Math.cos(a[0] * Math.PI / 180)),
]
const distanciaLocal = (p, q) =>
  111320 * Math.hypot(p[0] - q[0], (p[1] - q[1]) * Math.cos(a[0] * Math.PI / 180))

function simularFlujo({ patronJitter = [0], intervalo = 2500, velocidad = 10, duracionMs = 60_000 } = {}) {
  const gps = crearReproductorGps(a, 1000)
  const eventos = []
  for (let i = 0; i < Math.ceil(duracionMs / intervalo); i++) {
    const tServidor = 1000 + (i + 1) * intervalo
    const metros = (i + 1) * intervalo * velocidad / 1000
    const jitter = patronJitter[i % patronJitter.length] ?? 0
    eventos.push({
      arrival: i * intervalo + Math.max(0, jitter),
      tServidor,
      p: [a[0] + metros / 111320, a[1]],
    })
  }
  eventos.sort((x, y) => x.arrival - y.arrival)
  let siguiente = 0
  let ultimo = [...a]
  let maxPaso = 0
  let quietoDespuesCalentamiento = 0
  const estados = []
  for (let t = 0; t <= duracionMs + 20_000; t += 16) {
    while (siguiente < eventos.length && eventos[siguiente].arrival <= t) {
      const m = eventos[siguiente++]
      gps.agregar(m.p, m.tServidor, t, [], 0, { intervalo, precision: 8 })
    }
    const estado = gps.avanzar(t)
    if (estado) {
      const paso = distanciaLocal(ultimo, estado.punto)
      maxPaso = Math.max(maxPaso, paso)
      if (estado.punto[0] < ultimo[0] - 1e-9) throw new Error('retrocedió')
      ultimo = estado.punto
      estados.push({ t, ...estado })
    }
    if (t > 12_000 && siguiente < eventos.length && estado) {
      // Un cuadro sin cambio real durante el flujo activo.
      const anterior = estados.length > 1 ? estados[estados.length - 2].punto : estado.punto
      if (distanciaLocal(estado.punto, anterior) < 0.0005) quietoDespuesCalentamiento++
    }
  }
  return { gps, metricas: gps.metricas(), maxPaso, quietoDespuesCalentamiento, estados }
}

test('6B: el buffer crece con la irregularidad y evita frenar en cada muestra', () => {
  const estable = simularFlujo({ patronJitter: [0], duracionMs: 45_000 })
  const irregular = simularFlujo({
    patronJitter: [0, 600, 0, 1200, 100, 800, 0, 900],
    duracionMs: 60_000,
  })
  const mEstable = estable.metricas
  const mIrregular = irregular.metricas
  assert.ok(mEstable.colchonObjetivoMs <= 1000, 'red estable: sin demora artificial: ' + mEstable.colchonObjetivoMs)
  assert.ok(mIrregular.jitterMs > 300, 'detecta la irregularidad: ' + mIrregular.jitterMs)
  assert.ok(mIrregular.colchonObjetivoMs > mEstable.colchonObjetivoMs * 3, 'el colchón crece con el jitter')
  assert.notEqual(mIrregular.calidad, 'excelente')
  assert.ok(irregular.maxPaso < 0.8, 'sin saltos entre cuadros: ' + irregular.maxPaso)
  assert.ok(estable.maxPaso < 0.5, 'paso parejo en red estable: ' + estable.maxPaso)
  // Pasado el primer tramo de aprendizaje, no hay cuadros quietos con tráfico activo.
  assert.ok(irregular.quietoDespuesCalentamiento <= 2, 'movimiento continuo: ' + irregular.quietoDespuesCalentamiento)
})

test('6B: pérdida breve consume la reserva y la recuperación no extrapola ni salta', () => {
  const gps = crearReproductorGps(a, 1000)
  // Construir colchón con llegadas irregulares.
  const llegadas = [0, 1500, 4200, 6000, 8800, 10500, 13200, 15000]
  for (let i = 0; i < llegadas.length; i++) {
    const tServidor = 1000 + (i + 1) * 2500
    const p = metro((i + 1) * 25, 0)
    assert.equal(gps.agregar(p, tServidor, llegadas[i], [], 0, { intervalo: 2500 }), true)
  }
  assert.ok(gps.metricas().pendienteNominalMs > 1500, 'hay reserva disponible')
  const ultimoPunto = metro(llegadas.length * 25, 0)
  let t = 16000
  let quietos = 0
  let finalEn = null
  let maxPaso = 0
  let anterior = a
  for (; t < 40_000; t += 16) {
    const estado = gps.avanzar(t)
    if (!estado) break
    const paso = distanciaLocal(anterior, estado.punto)
    maxPaso = Math.max(maxPaso, paso)
    if (paso < 0.0005 && t < 17000) quietos++
    anterior = estado.punto
    // Nunca avanza más allá del último punto confirmado.
    assert.ok(estado.punto[0] <= ultimoPunto[0] + 1e-6, 'no extrapola más allá del último punto')
    if (estado.final) { finalEn = t; break }
  }
  assert.equal(quietos, 0, 'la pérdida breve no detiene la moto de inmediato')
  assert.ok(finalEn !== null && finalEn > 20_000, 'consume la reserva antes de frenar: ' + finalEn)
  assert.ok(maxPaso < 0.6, 'frenado sin saltos: ' + maxPaso)
  assert.ok(distanciaLocal(anterior, ultimoPunto) < 0.5, 'termina en el último punto confirmado')
  // Después de agotar la reserva no hay movimiento ficticio.
  assert.equal(gps.avanzar(50_000), undefined)
  assert.equal(gps.metricas().velocidad, 0)
  assert.equal(gps.pendiente(), false)

  // Llega una nueva muestra tras la pérdida: se reanuda con transición, sin historial.
  const lejano = metro(2500, 0)
  assert.equal(gps.agregar(lejano, 60_000, 60_000, [], 0), true)
  const salto = gps.avanzar(60_016, true)
  assert.deepEqual(salto.punto, lejano)
  assert.equal(salto.final, true)
})

test('6B: ruido GPS en reposo no vibra y un GPS impreciso filtra desplazamientos erráticos', () => {
  const gps = crearReproductorGps(a, 1000)
  let t = 0
  for (let i = 1; i <= 20; i++) {
    t += 2500
    const signo = i % 2 ? 1 : -1
    const ruido = [
      a[0] + signo * 3 / 111320,
      a[1] + signo * 4 / (111320 * Math.cos(a[0] * Math.PI / 180)),
    ]
    assert.equal(gps.agregar(ruido, 1000 + t, t, [], 0, { precision: 12 }), false,
      'microdesplazamiento lento filtrado')
  }
  assert.equal(gps.pendiente(), false)
  assert.equal(gps.avanzar(t + 100), undefined)
  assert.equal(gps.metricas().velocidad, 0)

  // Con GPS de baja precisión también se descarta un salto pequeño errático.
  const impreciso = crearReproductorGps(a, 1000)
  const deriva = metro(12, 0)
  assert.equal(impreciso.agregar(deriva, 3500, 2500, [], 0, { precision: 40 }), false)
  const movimientoReal = metro(60, 0)
  assert.equal(impreciso.agregar(movimientoReal, 6000, 5000, [], 0, { precision: 40 }), true)
})

test('6B: el rumbo cruza 0/360 por el camino corto y los giros son progresivos', () => {
  const gps = crearReproductorGps(a, 1000, 359)
  const p1 = metro(20, -0.35)
  const p2 = metro(40, 0.35)
  assert.equal(gps.agregar(p1, 3500, 0), true)
  let rumbos = []
  for (let t = 16; t <= 2500; t += 16) {
    const estado = gps.avanzar(t)
    if (estado) rumbos.push(estado.rumbo)
  }
  assert.equal(gps.agregar(p2, 6000, 2500), true)
  for (let t = 2516; t <= 6000; t += 16) {
    const estado = gps.avanzar(t)
    if (estado) rumbos.push(estado.rumbo)
  }
  assert.ok(rumbos.length > 20)
  for (let i = 1; i < rumbos.length; i++) {
    const delta = Math.abs(((rumbos[i] - rumbos[i - 1] + 540) % 360) - 180)
    assert.ok(delta < 8, 'giro suave por cuadro, sin saltar de 359 a 1 por el camino largo: ' + delta)
  }
  const final = rumbos.at(-1)
  assert.ok(final !== undefined && (final < 10 || final > 350), 'rumbo cerca de 0/360')
})

test('6B: una recuperación enorme usa transición corta y no reproduce historial', () => {
  const gps = crearReproductorGps(a, 1000)
  const p1 = metro(20, 0)
  gps.agregar(p1, 3500, 0)
  for (let t = 16; t < 1000; t += 16) gps.avanzar(t)
  const lejano = metro(4200, 900)
  // Llegó tras cinco minutos: no debe animar kilómetros durante 30 s.
  assert.equal(gps.agregar(lejano, 305_000, 300_000), true)
  assert.equal(gps.pendiente(), true)
  const estado = gps.avanzar(300_016)
  assert.deepEqual(estado.punto, lejano)
  assert.equal(estado.final, true)
  assert.equal(gps.avanzar(310_000), undefined)
})

test('6B: aceleración, crucero sostenido y frenado progresivo', () => {
  const gps = crearReproductorGps(a, 1000)
  const arribos = [0, 2500, 5000, 7500, 10000].map((llegada, i) => ({
    llegada,
    tServidor: 1000 + (i + 1) * 2500,
    p: metro((i + 1) * 25, 0),
  }))
  let siguiente = 0
  const velocidades = []
  let finalEn = null
  for (let t = 0; t <= 35_000; t += 16) {
    while (siguiente < arribos.length && arribos[siguiente].llegada <= t) {
      const m = arribos[siguiente++]
      assert.equal(gps.agregar(m.p, m.tServidor, t, [], 0, { intervalo: 2500 }), true)
    }
    const estado = gps.avanzar(t)
    if (estado) {
      velocidades.push({ t, v: gps.metricas().velocidad, final: estado.final })
      if (estado.final && finalEn === null) finalEn = t
    }
  }
  assert.ok(finalEn !== null && finalEn > 11_000)
  const inicio = velocidades.find(v => v.t >= 500)
  const crucero = velocidades.filter(v => v.t >= 3000 && v.t <= 12_000)
  assert.ok(inicio && crucero.length > 100)
  assert.ok(crucero[0].v > 2, 'aceleración gradual al arrancar')
  assert.ok(crucero.every(x => x.v > 4), 'no reinicia la velocidad en cada muestra')
  assert.ok(Math.max(...velocidades.slice(0, 100).map(x => x.v)) > velocidades[0].v + 1)
  const ultimos = velocidades.filter(x => x.t > finalEn - 500 && x.t < finalEn)
  assert.ok(ultimos.some(x => x.v < 2.5 || x.v < crucero[crucero.length - 1].v * 0.5),
    'frena progresivamente antes de detenerse: ' + ultimos.map(x => x.v.toFixed(2)).join(','))
})
