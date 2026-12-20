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
