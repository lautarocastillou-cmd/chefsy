import test from 'node:test'
import assert from 'node:assert/strict'
import { crearReproductorGps, prepararTrayecto, proyectarGps } from '../lib/trayecto-gps.ts'
import { actualizarDestinoResincronizacion, cancelarResincronizacion, moverMarcador, resincronizarMarcador, senalarResincronizacion } from '../lib/movimiento-mapa.ts'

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

  // Llega una muestra muy lejana tras la pérdida: primero debe confirmarse.
  const lejano = metro(2500, 0)
  assert.equal(gps.agregar(lejano, 60_000, 60_000, [], 0), false, 'salto imposible aislado retenido')
  assert.equal(gps.agregar(metro(2520, 0), 65_000, 65_000, [], 0), true, 'la segunda muestra cercana confirma')
  const salto = gps.avanzar(65_016)
  assert.equal(salto.resincronizado, true)
  assert.deepEqual(salto.punto, metro(2520, 0))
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
  assert.equal(estado.resincronizado, true, 'la recuperación enorme marca resincronización visual')
  assert.equal(gps.metricas().resincronizaciones, 1)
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
  assert.ok(ultimos.some(x => x.v < 2.5 || x.v < crucero[crucero.length - 1].v * 0.8),
    'frena progresivamente antes de detenerse: ' + ultimos.map(x => x.v.toFixed(2)).join(','))
})

test('6D.3: recuperaciones de cientos de metros se resincronizan sin animación ultrarrápida', () => {
  const gps = crearReproductorGps(a, 1000)
  assert.equal(gps.agregar(metro(20, 0), 3500, 0), true)
  for (let t = 16; t < 800; t += 16) gps.avanzar(t)
  const lejano = metro(350, 0)
  assert.equal(gps.agregar(lejano, 40_000, 40_000), true)
  const salto = gps.avanzar(40_016)
  assert.equal(salto.resincronizado, true)
  assert.deepEqual(salto.punto, lejano)
  assert.equal(salto.final, true)
  assert.equal(gps.avanzar(40_032), undefined, 'no anima cientos de metros en milisegundos')
})

test('6D.3: una recuperación moderada anima con velocidad visual acotada', () => {
  const gps = crearReproductorGps(a, 1000)
  assert.equal(gps.agregar(metro(10, 0), 3500, 0), true)
  for (let t = 16; t < 500; t += 16) gps.avanzar(t)
  const destino = metro(40, 0)
  assert.equal(gps.agregar(destino, 21_000, 20_000), true)
  let anterior = gps.avanzar(20_016).punto
  let maxPaso = 0
  let finalEn = null
  for (let t = 20_032; t < 25_000; t += 16) {
    const estado = gps.avanzar(t)
    if (!estado) break
    const paso = distanciaLocal(anterior, estado.punto)
    maxPaso = Math.max(maxPaso, paso)
    assert.equal(estado.resincronizado, false)
    anterior = estado.punto
    if (estado.final) { finalEn = t; break }
  }
  assert.ok(maxPaso < 0.6, 'velocidad visual acotada: ' + maxPaso)
  assert.ok(finalEn !== null && finalEn < 24_000, 'transición corta termina: ' + finalEn)
  assert.ok(distanciaLocal(anterior, destino) < 0.5)
})

test('6D.3: pérdida de un paquete agranda la reserva y evita el congelamiento siguiente', () => {
  const gps = crearReproductorGps(a, 1000)
  const p = (i) => metro((i + 1) * 25, 0)
  assert.equal(gps.agregar(p(0), 3500, 0, [], 0, { intervalo: 2500 }), true)
  assert.equal(gps.agregar(p(1), 6000, 2500, [], 0, { intervalo: 2500 }), true)
  // Se pierde la muestra de 8,5 s y llega la de 11 s.
  assert.equal(gps.agregar(p(3), 11_000, 5000, [], 0, { intervalo: 2500 }), true)
  assert.ok(gps.metricas().colchonObjetivoMs > 2000, 'la pérdida aumenta el colchón: ' + gps.metricas().colchonObjetivoMs)
  assert.ok(gps.metricas().perdidaRecienteMs > 0)
  // Siguiente muestra llega a los 13,5 s; simulamos frames durante todo el hueco.
  let t = 5016
  let anterior = gps.avanzar(t)?.punto ?? a
  let quietos = 0
  for (; t <= 13_500; t += 16) {
    const estado = gps.avanzar(t)
    if (!estado) break
    const paso = distanciaLocal(anterior, estado.punto)
    if (paso < 0.0005) quietos++
    anterior = estado.punto
  }
  assert.ok(quietos <= 2, 'no se congela durante el hueco de pérdida: ' + quietos)
  assert.equal(gps.agregar(p(5), 13_500, 13_500, [], 0, { intervalo: 2500 }), true)
})

test('6D.3: precisión GPS e intervalo esperado se propagan al reproductor', () => {
  const gps = crearReproductorGps(a, 1000, 0, { intervaloEsperadoMs: 15_000 })
  assert.equal(gps.metricas().intervaloEsperadoMs, 15_000)
  assert.equal(gps.agregar(metro(20, 0), 3500, 0, [], 0, { intervalo: 8000, precision: 8 }), true)
  assert.equal(gps.metricas().intervaloEsperadoMs, 8000)

  const buena = crearReproductorGps(a, 1000)
  const mala = crearReproductorGps(a, 1000)
  assert.equal(buena.agregar(metro(25, 0), 3500, 0, [], 0, { precision: 5 }), true)
  assert.equal(mala.agregar(metro(25, 0), 3500, 0, [], 0, { precision: 45 }), true)
  assert.ok(mala.metricas().colchonObjetivoMs > buena.metricas().colchonObjetivoMs,
    'peor precisión => mayor reserva visual')
})

test('6D.3: la señal visual de resincronización se aplica al marcador', () => {
  const clases = new Set()
  const element = {
    style: { transition: '', opacity: '' },
    classList: {
      remove: (c) => clases.delete(c),
      add: (c) => clases.add(c),
    },
    getBoundingClientRect: () => ({}),
  }
  const marcador = { getElement: () => element }
  senalarResincronizacion(marcador)
  assert.ok(clases.has('chefsy-gps-resync'))
  clases.delete('chefsy-gps-resync')
  senalarResincronizacion(marcador)
  assert.ok(clases.has('chefsy-gps-resync'))
})

test('6E.2: sin geometría, un salto de 1 km en 25 s se retiene hasta confirmación', () => {
  const gps = crearReproductorGps(metro(0, 0), 1000)
  assert.equal(gps.agregar(metro(50, 0), 5000, 5000), true)
  assert.equal(gps.agregar(metro(100, 0), 10_000, 10_000), true)
  // 1.000 m en 25 s = 144 km/h: físicamente imposible para la moto.
  assert.equal(gps.agregar(metro(1100, 0), 35_000, 35_000), false, 'no acepta el salto aislado sin ruta')
  assert.equal(gps.pendiente(), true, 'la cola anterior sigue activa')
  // Segunda muestra consistente cerca del nuevo punto confirma la recuperación.
  assert.equal(gps.agregar(metro(1120, 0), 40_000, 40_000), true)
  const estado = gps.avanzar(40_016)
  assert.equal(estado.resincronizado, true)
  assert.deepEqual(estado.punto, metro(1120, 0))
})

test('6E.2: fronteras coherentes de resincronización', () => {
  // Reanudación tras silencio: 60 m todavía es transición; 61 m resincroniza.
  const crear = (metros) => {
    const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
    assert.equal(gps.agregar(metro(10, 0), 6000, 0, [], 0, { intervalo: 5000 }), true)
    for (let f = 16; f < 400; f += 16) gps.avanzar(f)
    assert.equal(gps.agregar(metro(10 + metros, 0), 26_000, 20_000, [], 0, { intervalo: 5000 }), true)
    return gps.avanzar(20_016)
  }
  assert.equal(crear(60).resincronizado, false)
  assert.equal(crear(61).resincronizado, true)

  // Salto absoluto >600 m resincroniza aunque no haya silencio local:
  // 60 s de reloj GPS para 605 m es físicamente plausible y no hay
  // reanudación local (sólo 10 s desde la última muestra recibida).
  const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
  assert.equal(gps.agregar(metro(10, 0), 6000, 0, [], 0, { intervalo: 5000 }), true)
  for (let f = 16; f < 400; f += 16) gps.avanzar(f)
  assert.equal(gps.agregar(metro(10 + 605, 0), 66_000, 10_000, [], 0, { intervalo: 5000 }), true)
  assert.equal(gps.avanzar(10_016).resincronizado, true)
})

test('6E.2: resincronización visual desvanece, mueve oculto y reaparece', () => {
  const timers = new Map()
  let id = 0
  const programar = (fn, ms) => { const n = ++id; timers.set(n, { fn, ms }); return n }
  const cancelar = (n) => timers.delete(n)
  const ejecutar = (ms) => {
    for (const [n, t] of [...timers]) if (t.ms === ms) { timers.delete(n); t.fn() }
  }
  const clases = new Set()
  const el = {
    style: { transition: '', opacity: '' },
    classList: { remove: c => clases.delete(c), add: c => clases.add(c) },
    getBoundingClientRect: () => ({}),
  }
  const marcador = { getElement: () => el }
  let movimientos = 0
  resincronizarMarcador(marcador, () => { movimientos++ }, { programar, cancelar, salidaMs: 150, entradaMs: 250 })
  assert.equal(el.style.opacity, '0')
  assert.equal(movimientos, 0, 'no actualiza la posición antes de desvanecer')
  ejecutar(150)
  assert.equal(movimientos, 1)
  assert.ok(clases.has('chefsy-gps-resync'))
  assert.equal(el.style.opacity, '1')
  ejecutar(274)
  assert.equal(el.style.opacity, '')
  assert.equal(el.style.transition, '')
})

test('6E.2: la transición se cancela y reduced-motion mueve sin espera', () => {
  const timers = new Map()
  let id = 0
  const programar = (fn, ms) => { const n = ++id; timers.set(n, { fn, ms }); return n }
  const cancelar = (n) => timers.delete(n)
  const clases = new Set()
  const el = {
    style: { transition: '', opacity: '' },
    classList: { remove: c => clases.delete(c), add: c => clases.add(c) },
    getBoundingClientRect: () => ({}),
  }
  const marcador = { getElement: () => el }
  let movimientos = 0
  resincronizarMarcador(marcador, () => { movimientos++ }, { programar, cancelar, salidaMs: 150 })
  cancelarResincronizacion(marcador)
  for (const [, timer] of timers) timer.fn()
  assert.equal(movimientos, 0, 'no aplica el movimiento viejo tras cancelar')
  assert.equal(el.style.opacity, '')

  resincronizarMarcador(marcador, () => { movimientos++ }, { reducido: true, programar, cancelar })
  assert.equal(movimientos, 1, 'reduced-motion actualiza de inmediato')
  assert.ok(clases.has('chefsy-gps-resync-quieto'))
  assert.ok(!clases.has('chefsy-gps-resync'), 'reduced-motion no activa la animación CSS')
})

test('6F.1: Astra A — duplicado con el mismo timestamp no confirma el salto', () => {
  const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
  assert.equal(gps.agregar(metro(1000, 0), 5000, 5000, [], 0, { intervalo: 5000, precision: 8 }), false)
  assert.equal(gps.agregar(metro(1000, 0), 5000, 5016, [], 0, { intervalo: 5000, precision: 8 }), false,
    'el mismo timestamp no es una confirmación independiente')
  assert.equal(gps.metricas().resincronizaciones, 0)
  assert.equal(gps.pendiente(), false)
})

test('6F.1: Astra B — timestamp anterior no confirma el salto', () => {
  const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
  assert.equal(gps.agregar(metro(1000, 0), 5000, 5000, [], 0, { intervalo: 5000, precision: 8 }), false)
  assert.equal(gps.agregar(metro(1001, 0), 4000, 6000, [], 0, { intervalo: 5000, precision: 8 }), false,
    'un timestamp atrasado no confirma la sospecha')
  assert.equal(gps.agregar(metro(1001, 0), 6000, 4000, [], 0, { intervalo: 5000, precision: 8 }), false,
    'una llegada local no monotónica tampoco confirma')
  assert.equal(gps.metricas().resincronizaciones, 0)
  assert.equal(gps.pendiente(), false)
})

test('6F.1: Astra C — un latido válido invalida la sospecha vieja', () => {
  const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
  assert.equal(gps.agregar(metro(1000, 0), 5000, 5000, [], 0, { intervalo: 5000, precision: 8 }), false)
  assert.equal(gps.agregar(metro(0, 0), 10_000, 10_000, [], 0, { intervalo: 5000, precision: 8 }), false,
    'el latido se procesa como lectura válida')
  assert.equal(gps.agregar(metro(1000, 0), 15_000, 15_000, [], 0, { intervalo: 5000, precision: 8 }), false,
    'la lectura posterior inicia una sospecha nueva y no reutiliza la anterior')
  assert.equal(gps.metricas().resincronizaciones, 0)
  assert.equal(gps.pendiente(), false)
})

test('6F.1: una recuperación legítima confirmada sigue resincronizando', () => {
  const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
  assert.equal(gps.agregar(metro(50, 0), 5000, 5000, [], 0, { intervalo: 5000 }), true)
  assert.equal(gps.agregar(metro(100, 0), 10_000, 10_000, [], 0, { intervalo: 5000 }), true)
  assert.equal(gps.agregar(metro(1100, 0), 35_000, 35_000, [], 0, { intervalo: 5000 }), false)
  assert.equal(gps.agregar(metro(1120, 0), 40_000, 40_000, [], 0, { intervalo: 5000 }), true)
  const estado = gps.avanzar(40_016)
  assert.equal(estado.resincronizado, true)
  assert.deepEqual(estado.punto, metro(1120, 0))
})

test('6F.1: la vigencia de la sospecha es adaptativa al intervalo esperado', () => {
  const crear = (intervaloEsperadoMs) => {
    const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs })
    assert.equal(gps.agregar(metro(300, 0), 5000, 5000, [], 0, { intervalo: intervaloEsperadoMs }), false)
    // Mismo punto 17 s después en reloj local, 5 s después en reloj servidor.
    const confirmada = gps.agregar(metro(300, 0), 7000, 22_000, [], 0, { intervalo: intervaloEsperadoMs })
    return { gps, confirmada }
  }
  const corta = crear(5000)
  assert.equal(corta.confirmada, false, 'cadencia corta: la sospecha de 17 s ya venció')
  const larga = crear(15_000)
  assert.equal(larga.confirmada, true, 'cadencia larga: la ventana acompaña al intervalo')
  assert.equal(larga.gps.avanzar(22_016).resincronizado, true)
})

test('6F.1: lecturas válidas contradictorias, incluidas filtradas, invalidan la sospecha', () => {
  // Lectura normal aceptada cerca del origen.
  const gpsNormal = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 15_000 })
  assert.equal(gpsNormal.agregar(metro(1000, 0), 5000, 5000, [], 0, { intervalo: 15_000 }), false)
  assert.equal(gpsNormal.agregar(metro(20, 0), 6000, 6000, [], 0, { intervalo: 15_000 }), true)
  assert.equal(gpsNormal.agregar(metro(1000, 0), 30_000, 30_000, [], 0, { intervalo: 15_000 }), false,
    'la sospecha antigua no reaparece tras una lectura válida')

  // Microdesplazamiento filtrado por precisión baja: también invalida.
  const gpsFiltrado = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 30_000 })
  assert.equal(gpsFiltrado.agregar(metro(1000, 0), 5000, 5000, [], 0, { intervalo: 30_000, precision: 45 }), false)
  assert.equal(gpsFiltrado.agregar(metro(20, 0), 6000, 6000, [], 0, { intervalo: 30_000, precision: 45 }), false)
  assert.equal(gpsFiltrado.agregar(metro(1000, 0), 30_000, 30_000, [], 0, { intervalo: 30_000, precision: 45 }), false,
    'el filtro de ruido invalida la sospecha pendiente')
})

test('6F.2: Astra — dos muestras antes de un cuadro no pierden la última tras el resync', () => {
  const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
  assert.equal(gps.agregar(metro(50, 0), 5000, 5000, [], 0, { intervalo: 5000 }), true)
  for (let t = 5016; t <= 10_000; t += 16) gps.avanzar(t)
  // Llegan 300 m (resync) y 350 m (normal) antes del siguiente cuadro.
  assert.equal(gps.agregar(metro(300, 0), 30_000, 30_000, [], 0, { intervalo: 5000 }), true)
  assert.equal(gps.agregar(metro(350, 0), 35_000, 30_001, [], 0, { intervalo: 5000 }), true)
  const estado = gps.avanzar(30_016)
  assert.equal(estado.resincronizado, true)
  assert.equal(estado.final, false, 'queda la muestra posterior en cola')
  assert.equal(estado.punto[0], metro(300, 0)[0])
  assert.equal(gps.pendiente(), true)
  let ultimo = estado.punto
  let final = estado
  for (let t = 30_032; t <= 45_000; t += 16) {
    const paso = gps.avanzar(t)
    if (!paso) break
    assert.ok(paso.punto[0] >= ultimo[0] - 1e-9, 'no retrocede durante el tramo normal posterior')
    ultimo = paso.punto
    final = paso
    if (paso.final) break
  }
  assert.equal(final.final, true)
  assert.ok(distanciaLocal(final.punto, metro(350, 0)) < 0.01, 'termina en la última muestra aceptada')
  assert.equal(gps.pendiente(), false)
})

test('6F.2: tres muestras antes de un cuadro y resync seguido de movimiento normal', () => {
  const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
  assert.equal(gps.agregar(metro(50, 0), 5000, 5000, [], 0, { intervalo: 5000 }), true)
  for (let t = 5016; t <= 10_000; t += 16) gps.avanzar(t)
  assert.equal(gps.agregar(metro(300, 0), 30_000, 30_000, [], 0, { intervalo: 5000 }), true)
  assert.equal(gps.agregar(metro(350, 0), 35_000, 30_001, [], 0, { intervalo: 5000 }), true)
  assert.equal(gps.agregar(metro(400, 0), 40_000, 30_002, [], 0, { intervalo: 5000 }), true)
  const resync = gps.avanzar(30_016)
  assert.equal(resync.resincronizado, true)
  assert.equal(resync.final, false)
  assert.equal(resync.punto[0], metro(300, 0)[0])
  let ultimo = resync.punto
  let final = resync
  for (let t = 30_032; t <= 55_000; t += 16) {
    const paso = gps.avanzar(t)
    if (!paso) break
    assert.ok(paso.punto[0] >= ultimo[0] - 1e-9, 'sin retrocesos')
    ultimo = paso.punto
    final = paso
    if (paso.final) break
  }
  assert.equal(final.final, true)
  assert.ok(distanciaLocal(final.punto, metro(400, 0)) < 0.01, 'conserva las tres muestras')
})

test('6F.2: resync consecutivos consolidan en la última posición confirmada', () => {
  const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
  assert.equal(gps.agregar(metro(50, 0), 5000, 5000, [], 0, { intervalo: 5000 }), true)
  for (let t = 5016; t <= 10_000; t += 16) gps.avanzar(t)
  assert.equal(gps.agregar(metro(300, 0), 30_000, 30_000, [], 0, { intervalo: 5000 }), true)
  // 200 m en 5 s es plausible para la validación de salto, pero demasiado
  // rápido para animarlo: dispara un segundo resync antes del cuadro.
  assert.equal(gps.agregar(metro(500, 0), 35_000, 30_001, [], 0, { intervalo: 5000 }), true)
  const estado = gps.avanzar(30_016)
  assert.equal(estado.resincronizado, true)
  assert.equal(estado.final, true)
  assert.ok(distanciaLocal(estado.punto, metro(500, 0)) < 0.01, 'gana la última posición confirmada')
  assert.equal(gps.pendiente(), false)
  assert.ok(gps.metricas().resincronizaciones >= 1)
})

test('6F.2: un latido no altera la cola y la pestaña oculta consolida sin perder la última muestra', () => {
  const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
  assert.equal(gps.agregar(metro(50, 0), 5000, 5000, [], 0, { intervalo: 5000 }), true)
  for (let t = 5016; t <= 10_000; t += 16) gps.avanzar(t)
  assert.equal(gps.agregar(metro(300, 0), 30_000, 30_000, [], 0, { intervalo: 5000 }), true)
  assert.equal(gps.agregar(metro(300, 0), 35_000, 30_001, [], 0, { intervalo: 5000 }), false, 'latido')
  assert.equal(gps.agregar(metro(350, 0), 40_000, 30_002, [], 0, { intervalo: 5000 }), true)
  const oculto = gps.avanzar(30_016, true)
  assert.equal(oculto.final, true)
  assert.equal(oculto.resincronizado, true, 'informa la resincronización pendiente al completar')
  assert.ok(distanciaLocal(oculto.punto, metro(350, 0)) < 0.01, 'consolida en la última posición')
  assert.equal(gps.pendiente(), false)
  assert.equal(gps.avanzar(30_032), undefined)
})

const crearRelojFalso = () => {
  let ahora = 0
  let id = 0
  const timers = new Map()
  return {
    programar: (fn, ms) => {
      const n = ++id
      timers.set(n, { fn, en: ahora + Math.max(0, ms) })
      return n
    },
    cancelar: (n) => { timers.delete(n) },
    ahora: () => ahora,
    avanzar: (ms) => {
      const destino = ahora + ms
      for (;;) {
        let siguiente = null
        for (const [n, timer] of timers) {
          if (timer.en <= destino && (!siguiente || timer.en < siguiente[1].en)) {
            siguiente = [n, timer]
          }
        }
        if (!siguiente) break
        timers.delete(siguiente[0])
        ahora = Math.max(ahora, siguiente[1].en)
        siguiente[1].fn()
      }
      ahora = destino
    },
    pendientes: () => timers.size,
  }
}

const crearMarcadorDomFalso = () => {
  const clases = new Set()
  const el = {
    style: { transition: '', opacity: '' },
    classList: {
      remove: (...cs) => cs.forEach(c => clases.delete(c)),
      add: (c) => clases.add(c),
    },
    getBoundingClientRect: () => ({}),
  }
  return { marcador: { getElement: () => el }, el, clases }
}

const crearCircleFalso = () => {
  return {
    options: { opacity: 1, fillOpacity: 1, color: '#ffffff', weight: 2, fillColor: '#10b981', radius: 6 },
    _radius: 6,
    _latlng: [0, 0],
    getElement: () => undefined,
    getRadius() { return this._radius },
    setRadius(r) { this._radius = r; this.options.radius = r },
    setStyle(estilo) { Object.assign(this.options, estilo) },
    setLatLng(p) { this._latlng = p },
  }
}

test('6F.3: puntos nuevos a los 30, 80 y 150 ms de salida cancelan sin saltos', () => {
  for (const corte of [30, 80, 150]) {
    const reloj = crearRelojFalso()
    const { marcador, el, clases } = crearMarcadorDomFalso()
    let posicion = 'inicial'
    resincronizarMarcador(marcador, () => { posicion = 'resync-viejo' }, {
      programar: reloj.programar, cancelar: reloj.cancelar, salidaMs: 160, entradaMs: 280,
    })
    assert.equal(el.style.opacity, '0')
    reloj.avanzar(corte)
    assert.equal(posicion, 'inicial', 'el movimiento viejo espera la salida a los ' + corte + ' ms')
    cancelarResincronizacion(marcador)
    posicion = 'nuevo-' + corte
    assert.equal(el.style.opacity, '', 'al cancelar no queda opacidad a medias')
    assert.equal(el.style.transition, '')
    assert.equal(clases.size, 0)
    assert.equal(reloj.pendientes(), 0, 'no quedan temporizadores al cancelar')
    reloj.avanzar(1000)
    assert.equal(posicion, 'nuevo-' + corte, 'prevalece la última posición válida')
  }
})

test('6F.3: una nueva resincronización durante la salida descarta el destino viejo', () => {
  const reloj = crearRelojFalso()
  const { marcador, el } = crearMarcadorDomFalso()
  let posicion = 'inicial'
  resincronizarMarcador(marcador, () => { posicion = 'viejo' }, {
    programar: reloj.programar, cancelar: reloj.cancelar, salidaMs: 160, entradaMs: 280,
  })
  reloj.avanzar(80)
  resincronizarMarcador(marcador, () => { posicion = 'ultimo' }, {
    programar: reloj.programar, cancelar: reloj.cancelar, salidaMs: 160, entradaMs: 280,
  })
  reloj.avanzar(1000)
  assert.equal(posicion, 'ultimo')
  assert.equal(el.style.opacity, '')
  assert.equal(el.style.transition, '')
  assert.equal(reloj.pendientes(), 0)
})

test('6F.3: CircleMarker comparte desvanecer, mover oculto, señal y restaurar', () => {
  const reloj = crearRelojFalso()
  const circle = crearCircleFalso()
  let movimientos = 0
  resincronizarMarcador(circle, () => {
    movimientos++
    circle.setLatLng([-28.46, -65.79])
  }, { programar: reloj.programar, cancelar: reloj.cancelar, salidaMs: 160, entradaMs: 280 })
  assert.equal(circle.options.opacity, 0)
  assert.equal(circle.options.fillOpacity, 0)
  assert.equal(movimientos, 0)
  reloj.avanzar(159)
  assert.equal(movimientos, 0)
  reloj.avanzar(1)
  assert.equal(movimientos, 1)
  assert.deepEqual(circle._latlng, [-28.46, -65.79])
  assert.equal(circle.options.opacity, 1)
  assert.equal(circle.options.color, '#fbbf24')
  assert.ok(circle._radius > 6)
  reloj.avanzar(304)
  assert.equal(circle.options.color, '#ffffff')
  assert.equal(circle.options.weight, 2)
  assert.equal(circle.options.opacity, 1)
  assert.equal(circle.options.fillOpacity, 1)
  assert.equal(circle._radius, 6)
  assert.equal(reloj.pendientes(), 0)
})

test('6F.3: CircleMarker cancela a mitad de salida y restaura su estilo base', () => {
  const reloj = crearRelojFalso()
  const circle = crearCircleFalso()
  let posicion = 'inicial'
  resincronizarMarcador(circle, () => { posicion = 'viejo' }, {
    programar: reloj.programar, cancelar: reloj.cancelar, salidaMs: 160, entradaMs: 280,
  })
  reloj.avanzar(80)
  cancelarResincronizacion(circle)
  posicion = 'nuevo'
  assert.equal(circle.options.opacity, 1)
  assert.equal(circle.options.fillOpacity, 1)
  assert.equal(circle.options.color, '#ffffff')
  assert.equal(circle._radius, 6)
  assert.equal(reloj.pendientes(), 0)
  reloj.avanzar(1000)
  assert.equal(posicion, 'nuevo')
})

test('6F.3: reduced-motion no activa la animación CSS de senalarResincronizacion', () => {
  const original = globalThis.window
  globalThis.window = { matchMedia: () => ({ matches: true }) }
  try {
    const reloj = crearRelojFalso()
    const { marcador, clases } = crearMarcadorDomFalso()
    senalarResincronizacion(marcador, {
      programar: reloj.programar, cancelar: reloj.cancelar,
    })
    assert.ok(!clases.has('chefsy-gps-resync'), 'no agrega la clase animada')
    assert.ok(clases.has('chefsy-gps-resync-quieto'), 'usa señal estática')
    reloj.avanzar(600)
    assert.equal(clases.size, 0, 'limpia la clase al terminar')
    assert.equal(reloj.pendientes(), 0)
  } finally {
    if (original === undefined) delete globalThis.window
    else globalThis.window = original
  }
})

test('6F.4: escenario de ráfaga conserva todas las muestras y termina en la última', () => {
  const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
  for (let i = 1; i <= 6; i++) {
    assert.equal(gps.agregar(metro(i * 50, 0), 1000 + i * 5000, 5000 + i, [], 0, { intervalo: 5000 }), true,
      'muestra ' + i + ' aceptada')
  }
  let anterior = metro(0, 0)
  let final = null
  for (let t = 5016; t <= 45_000; t += 16) {
    const paso = gps.avanzar(t)
    if (!paso) break
    assert.ok(paso.punto[0] >= anterior[0] - 1e-9, 'la ráfaga no retrocede')
    anterior = paso.punto
    final = paso
    if (paso.final) break
  }
  assert.ok(final)
  assert.equal(final.final, true)
  assert.ok(distanciaLocal(final.punto, metro(300, 0)) < 0.01)
  assert.equal(gps.pendiente(), false)
})

test('6F.4: duplicados exactos y latidos no confirman saltos ni duplican la cola', () => {
  const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
  assert.equal(gps.agregar(metro(50, 0), 6000, 6000, [], 0, { intervalo: 5000 }), true)
  assert.equal(gps.agregar(metro(50, 0), 6000, 6001, [], 0, { intervalo: 5000 }), false,
    'duplicado con el mismo timestamp')
  assert.equal(gps.agregar(metro(50, 0), 11_000, 11_000, [], 0, { intervalo: 5000 }), false,
    'latido: misma posición, timestamp posterior')
  assert.equal(gps.agregar(metro(100, 0), 16_000, 16_000, [], 0, { intervalo: 5000 }), true)
  assert.equal(gps.agregar(metro(100, 0), 16_000, 16_001, [], 0, { intervalo: 5000 }), false)
  let final = null
  for (let t = 6016; t <= 30_000; t += 16) {
    const paso = gps.avanzar(t)
    if (!paso) break
    final = paso
    if (paso.final) break
  }
  assert.ok(final && final.final)
  assert.ok(distanciaLocal(final.punto, metro(100, 0)) < 0.01)
})

test('6F.4: timestamps atrasados no pisan la última muestra ni entran en la cola', () => {
  const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
  assert.equal(gps.agregar(metro(50, 0), 6000, 6000, [], 0, { intervalo: 5000 }), true)
  assert.equal(gps.agregar(metro(40, 0), 5000, 7000, [], 0, { intervalo: 5000 }), false,
    'timestamp anterior al último aceptado')
  assert.equal(gps.agregar(metro(80, 0), 8000, 8000, [], 0, { intervalo: 5000 }), true)
  let final = null
  for (let t = 6016; t <= 25_000; t += 16) {
    const paso = gps.avanzar(t)
    if (!paso) break
    final = paso
    if (paso.final) break
  }
  assert.ok(final && final.final)
  assert.ok(distanciaLocal(final.punto, metro(80, 0)) < 0.01)
})

test('6F.4: recuperación con cola simultánea, duplicados y atrasos mezclados preserva la última', () => {
  const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
  assert.equal(gps.agregar(metro(50, 0), 5000, 5000, [], 0, { intervalo: 5000 }), true)
  for (let t = 5016; t <= 10_000; t += 16) gps.avanzar(t)
  assert.equal(gps.agregar(metro(300, 0), 30_000, 30_000, [], 0, { intervalo: 5000 }), true)
  assert.equal(gps.agregar(metro(350, 0), 35_000, 30_001, [], 0, { intervalo: 5000 }), true)
  assert.equal(gps.agregar(metro(350, 0), 35_000, 30_002, [], 0, { intervalo: 5000 }), false, 'duplicado')
  assert.equal(gps.agregar(metro(400, 0), 40_000, 30_003, [], 0, { intervalo: 5000 }), true)
  assert.equal(gps.agregar(metro(380, 0), 39_000, 30_004, [], 0, { intervalo: 5000 }), false, 'atrasado')
  const resync = gps.avanzar(30_016)
  assert.equal(resync.resincronizado, true)
  assert.equal(resync.final, false)
  let ultimo = resync.punto
  let final = resync
  for (let t = 30_032; t <= 60_000; t += 16) {
    const paso = gps.avanzar(t)
    if (!paso) break
    assert.ok(paso.punto[0] >= ultimo[0] - 1e-9, 'nunca retrocede')
    ultimo = paso.punto
    final = paso
    if (paso.final) break
  }
  assert.ok(final.final)
  assert.ok(distanciaLocal(final.punto, metro(400, 0)) < 0.01, 'prevalece 400 m, no 380 ni 350')
})

test('6F.5: otra resincronización durante la salida actualiza el destino sin reiniciar el temporizador', () => {
  const reloj = crearRelojFalso()
  const { marcador, el } = crearMarcadorDomFalso()
  let posicion = 'inicial'
  resincronizarMarcador(marcador, () => { posicion = 'primera' }, {
    programar: reloj.programar, cancelar: reloj.cancelar, salidaMs: 160, entradaMs: 280,
  })
  reloj.avanzar(80)
  resincronizarMarcador(marcador, () => { posicion = 'segunda' }, {
    programar: reloj.programar, cancelar: reloj.cancelar, salidaMs: 160, entradaMs: 280,
  })
  assert.equal(posicion, 'inicial')
  reloj.avanzar(79)
  assert.equal(posicion, 'inicial', 'aún no se cumplió la salida original')
  reloj.avanzar(1)
  assert.equal(posicion, 'segunda', 'la salida vence a los 160 ms originales, sin reiniciar el temporizador')
  assert.equal(el.style.opacity, '1')
})

test('6F.5: integración motor real + transición con cuadros de 16 y 33 ms no salta visible', () => {
  for (const cuadroMs of [16, 33]) {
    const reloj = crearRelojFalso()
    const { marcador, el, clases } = crearMarcadorDomFalso()
    const inicial = metro(50, 0)
    let aplicado = metro(0, 0)
    let movimientos = 0
    let movioOculto = false
    let aplicadoAlOcultarse = null
    let elapsedTransicion = null
    let clockTransicion = null
    let clockAplicado = null
    let ultimoEstadoRecibido = null
    const ahoraBase = performance.now()
    const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000 })
    // Primera muestra normal y asentamiento en 50 m.
    assert.equal(gps.agregar(inicial, 5000, ahoraBase + 5000, [], 0, { intervalo: 5000 }), true)
    for (let t = 5000 + 16; t <= 12_000; t += 16) gps.avanzar(ahoraBase + t)
    aplicado = inicial
    // Recuperación 300 m + muestra normal 350 m, ambas antes del siguiente cuadro.
    assert.equal(gps.agregar(metro(300, 0), 30_000, ahoraBase + 30_000, [], 0, { intervalo: 5000 }), true)
    assert.equal(gps.agregar(metro(350, 0), 35_000, ahoraBase + 30_001, [], 0, { intervalo: 5000 }), true)

    const manejarEstado = (paso, elapsed) => {
      ultimoEstadoRecibido = paso
      const mover = () => {
        movimientos++
        if (el.style.opacity === '0') {
          movioOculto = true
          aplicadoAlOcultarse = paso.punto
          clockAplicado = reloj.ahora()
        }
        aplicado = paso.punto
      }
      if (paso.resincronizado) {
        elapsedTransicion = elapsed
        clockTransicion = reloj.ahora()
        resincronizarMarcador(marcador, mover, {
          programar: reloj.programar, cancelar: reloj.cancelar, salidaMs: 160, entradaMs: 280,
        })
      } else if (!actualizarDestinoResincronizacion(marcador, mover)) {
        mover()
      }
    }

    let final = null
    let verificadoOculto = false
    for (let elapsed = cuadroMs; elapsed <= 12_000; elapsed += cuadroMs) {
      const pendienteEsperado = ultimoEstadoRecibido
      reloj.avanzar(cuadroMs)
      if (movioOculto && !verificadoOculto) {
        verificadoOculto = true
        assert.ok(aplicadoAlOcultarse && pendienteEsperado, 'había un destino pendiente')
        assert.ok(distanciaLocal(aplicadoAlOcultarse, pendienteEsperado.punto) < 1e-9,
          'al ocultarse aplica el último destino actualizado, no el primero')
      }
      const paso = gps.avanzar(ahoraBase + 30_000 + elapsed)
      if (!paso) break
      if (elapsedTransicion !== null && elapsed < elapsedTransicion + 160) {
        assert.ok(distanciaLocal(aplicado, inicial) < 1e-9,
          'sin desplazamiento mientras sigue en salida a ' + cuadroMs + ' ms')
        assert.equal(el.style.opacity, '0')
      }
      manejarEstado(paso, elapsed)
      final = paso
      if (paso.final) break
    }
    assert.ok(final && final.final, 'el motor termina el tramo normal')
    assert.ok(distanciaLocal(aplicado, metro(350, 0)) < 0.01,
      'termina en la última posición confirmada (350 m) a ' + cuadroMs + ' ms')
    assert.equal(movioOculto, true, 'el movimiento de la recuperación ocurre con el marcador oculto')
    const demoraSalida = clockAplicado - clockTransicion
    assert.ok(demoraSalida >= 160 && demoraSalida <= 160 + cuadroMs,
      'la salida no se reinicia ni sufre starvation: ' + demoraSalida)
    reloj.avanzar(2000)
    assert.equal(reloj.pendientes(), 0, 'temporizadores limpios')
    assert.equal(el.style.opacity, '')
    assert.equal(el.style.transition, '')
    assert.equal(clases.size, 0)
    assert.ok(movimientos > 1, 'continúa el movimiento normal tras reaparecer')
  }
})


test('7D: sin opciones nuevas o con sus defaults explícitos el motor es idéntico', () => {
  const defaults = {
    factorConsumoDivisorMs: 1400,
    factorVelocidadMin: 0.65,
    factorVelocidadMax: 1.45,
    multiplicadorJitterBuffer: 2,
    multiplicadorPerdidaBuffer: 1,
    margenVencimientoMinMs: 250,
    margenVencimientoJitter: 1.25,
    margenVencimientoPerdida: 1.1,
    frenadoMps2: 6,
    velocidadFrenadoMinimaMs: 0.18,
    tauAceleracionMs: 220,
    tauFrenadoMs: 140,
    transicionMinMs: 300,
    transicionMaxMs: 2500,
    velocidadTransicionMaximaMs: 22.5,
    toleranciaReanudacionMs: 0,
    margenReanudacionAdaptativoMs: 0,
  }
  const traza = (opciones) => {
    const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000, ...opciones })
    gps.agregar(metro(50, 0), 5000, 5000, [], 0, { intervalo: 5000 })
    for (let t = 5016; t <= 10_000; t += 16) gps.avanzar(t)
    gps.agregar(metro(300, 0), 30_000, 30_000, [], 0, { intervalo: 5000 })
    gps.agregar(metro(350, 0), 35_000, 30_001, [], 0, { intervalo: 5000 })
    const puntos = []
    for (let t = 30_016; t <= 60_000; t += 16) {
      const paso = gps.avanzar(t)
      if (!paso) break
      puntos.push(paso.punto)
      if (paso.final) break
    }
    const m = gps.metricas()
    return {
      puntos,
      resincronizaciones: m.resincronizaciones,
      cola: m.cola,
      colchonObjetivoMs: m.colchonObjetivoMs,
      pendienteNominalMs: m.pendienteNominalMs,
      intervaloEsperadoMs: m.intervaloEsperadoMs,
      velocidad: m.velocidad,
      rumbo: m.rumbo,
      calidad: m.calidad,
    }
  }
  assert.deepEqual(traza({}), traza(defaults))
})

test('7D: toleranciaReanudacionMs evita resincronizaciones justo sobre el umbral', () => {
  const escenario = (opciones) => {
    const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000, ...opciones })
    gps.agregar(metro(50, 0), 5000, 5000, [], 0, { intervalo: 5000 })
    for (let t = 5016; t <= 10_000; t += 16) gps.avanzar(t)
    gps.agregar(metro(150, 0), 20_100, 20_100, [], 0, { intervalo: 5000 })
    for (let t = 20_116; t <= 30_000; t += 16) {
      const paso = gps.avanzar(t)
      if (paso?.resincronizado) break
    }
    return gps.metricas().resincronizaciones
  }
  assert.equal(escenario({}), 1)
  assert.equal(escenario({ toleranciaReanudacionMs: 250 }), 0)
  assert.equal(escenario({ toleranciaReanudacionMs: 500 }), 0)
  assert.equal(escenario({ toleranciaReanudacionMs: 1000 }), 0)
  assert.equal(escenario({ toleranciaReanudacionMs: 2000 }), 0)
})

test('7D: velocidadTransicionMaximaMs y transicionMaxMs alargan la transición acotada', () => {
  const recorrido = (opciones) => {
    const gps = crearReproductorGps(metro(0, 0), 1000, 0, { intervaloEsperadoMs: 5000, ...opciones })
    gps.agregar(metro(50, 0), 5000, 5000, [], 0, { intervalo: 5000 })
    for (let t = 5016; t <= 10_000; t += 16) gps.avanzar(t)
    gps.agregar(metro(100, 0), 20_100, 20_100, [], 0, { intervalo: 5000 })
    let final = null
    for (let t = 20_116; t <= 70_000; t += 16) {
      const paso = gps.avanzar(t)
      if (!paso) break
      if (paso.final) { final = t; break }
    }
    return { final, resyncs: gps.metricas().resincronizaciones }
  }
  const base = recorrido({})
  const acotada = recorrido({ velocidadTransicionMaximaMs: 2, transicionMaxMs: 30_000 })
  assert.equal(base.resyncs, 0)
  assert.equal(acotada.resyncs, 0)
  assert.ok(base.final !== null && base.final < 25_000)
  assert.ok(acotada.final !== null && acotada.final > 40_000)
  assert.ok(acotada.final - base.final > 15_000)
})

test('7D: factorVelocidadMin eleva el piso de consumo de cola sin alterar el resto', () => {
  const posicion = (opciones) => {
    const gps = crearReproductorGps(metro(0, 0), 1000, 0, {
      intervaloEsperadoMs: 5000, bufferMinimoMs: 1000, ...opciones,
    })
    gps.agregar(metro(100, 0), 5000, 5000, [], 0, { intervalo: 5000 })
    let paso = null
    for (let t = 5016; t <= 6000; t += 16) paso = gps.avanzar(t)
    return paso.punto
  }
  const lenta = posicion({})
  const acotada = posicion({ factorVelocidadMin: 0.95 })
  assert.ok(distanciaLocal(lenta, acotada) > 2, 'el piso mayor avanza más en el mismo tiempo')
  assert.ok(acotada[0] < metro(100, 0)[0] + 1e-9, 'no sobrepasa el destino')
})
