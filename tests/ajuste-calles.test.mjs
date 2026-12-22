import test from 'node:test'
import assert from 'node:assert/strict'
import { crearAjusteCalles } from '../lib/ajuste-calles.ts'

const p = (x, y) => [y / 111320, x / 111320]
const gps = (x, y, t, precision) => ({ lat: p(x, y)[0], lng: p(x, y)[1], t, precision })
const recta = [p(0, 0), p(200, 0)]

test('ajusta cerca de una esquina y conserva la lectura original', () => {
  const ajustar = crearAjusteCalles([...recta, p(200, 100)])
  const m = Object.freeze(gps(180, 4, 0))
  assert.deepEqual(ajustar(m).punto, p(180, 0))
  assert.deepEqual(ajustar(gps(196, 20, 5000)).punto, p(200, 20))
})

test('sin ruta, con ruta degenerada o con GPS de mala calidad conserva el GPS', () => {
  for (const ruta of [[], [p(0, 0), p(0, 0)], [[NaN, 0], p(0, 0)]]) {
    assert.equal(crearAjusteCalles(ruta)(gps(10, 1, 1)).motivo, 'sin-ruta')
  }
  assert.deepEqual(crearAjusteCalles(recta)(gps(10, 7, 1, 45)).punto, p(10, 7))
})

test('un cruce o dos calles paralelas no fuerzan una elección ambigua', () => {
  const cruce = [p(-100, 0), p(100, 0), p(0, 100), p(0, -100)]
  assert.equal(crearAjusteCalles(cruce)(gps(2, 1, 0)).motivo, 'ambiguo')
  const paralelas = [...recta, p(200, 12), p(0, 12)]
  assert.equal(crearAjusteCalles(paralelas)(gps(50, 5, 0)).motivo, 'ambiguo')
})

test('descarta tiempos repetidos e inválidos sin contaminar el avance', () => {
  const ajustar = crearAjusteCalles(recta)
  ajustar(gps(40, 0, 100))
  assert.equal(ajustar(gps(50, 0, 100)), null)
  assert.equal(ajustar(gps(50, 0, 10)), null)
  assert.equal(ajustar(gps(NaN, 0, 9999)), null)
  assert.equal(ajustar(gps(170, 1, 200)).motivo, 'salto')
  assert.equal(ajustar(gps(10, 1, 300)).motivo, 'retroceso')
  assert.equal(ajustar(gps(50, 1, 400)).motivo, 'ajustado')
})

test('un solo aviso por desvío, con dos lecturas, retorno y enfriamiento', () => {
  const ajustar = crearAjusteCalles(recta)
  const aviso = (t, y = 70, precision) => ajustar(gps(20, y, t, precision)).sugerirRecalculo
  assert.equal(aviso(0), false)
  assert.equal(aviso(1000, 70, 60), false)
  assert.equal(aviso(2000), false)
  assert.equal(aviso(35000), false)
  assert.equal(aviso(36000), true)
  assert.equal(aviso(50000), false)
  assert.equal(aviso(51000, 0), false)
  assert.equal(aviso(52000), false)
  assert.equal(aviso(53000), true)
  assert.equal(aviso(54000, 0), false)
  assert.equal(aviso(55000), false)
  assert.equal(aviso(56000), false)
  assert.equal(aviso(63000), true)
})
