import test from 'node:test'
import assert from 'node:assert/strict'
import { prepararTrayecto, proyectarGps, ritmoGps } from '../lib/trayecto-gps.ts'

test('acompaña intervalos estables sin el frenazo a los 4,8 segundos', () => {
  for (const ms of [2000, 3000, 5000, 10000]) {
    assert.equal(ritmoGps(ms, ms, 60).duracion, ms)
  }
  assert.equal(ritmoGps(13000, 10000, 90).duracion, 10000)
})

test('amortigua ráfagas y olvida los intervalos tras un corte', () => {
  assert.equal(ritmoGps(250, 5000, 50).duracion, 5000)
  const pausa = ritmoGps(45000, 10000, 100)
  assert.deepEqual(pausa, { ritmo: 0, duracion: 4000 })
  assert.equal(ritmoGps(2000, pausa.ritmo, 20).duracion, 2000)
  assert.ok(ritmoGps(10000, 10000, 2).duracion < 1000)
})

const a = [-28.46, -65.79], esquina = [-28.4596, -65.79], b = [-28.4596, -65.7894]
const ruta = [a, esquina, b]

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
