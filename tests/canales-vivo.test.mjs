import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canalActualPedido,
  canalesPedido,
  canalActualFlota,
  canalesFlota,
} from '../lib/canales-vivo.ts'

const SECRETO = 'secreto-de-prueba'
const DIA = 86_400_000
const base = 20000 * DIA + 3_600_000

test('el dominio público jamás produce el canal de flota, ni pidiendo el id flota', () => {
  const flotaHoy = canalActualFlota(SECRETO, base)
  assert.ok(flotaHoy)
  for (const id of ['flota', 'flota-admin', 'v1', 'flota-admin:v1', 'pedido-123']) {
    assert.notEqual(canalActualPedido(id, SECRETO, base), flotaHoy, 'id: ' + id)
    assert.ok(!canalesPedido(id, SECRETO, base).includes(flotaHoy), 'id: ' + id)
  }
  assert.ok(!canalesFlota(SECRETO, base).includes(canalActualPedido('flota-admin', SECRETO, base)))
})

test('sin secreto no hay canal en vivo', () => {
  assert.deepEqual(canalesPedido('p1', '', base), [])
  assert.deepEqual(canalesFlota('', base), [])
  assert.equal(canalActualPedido('p1', '', base), null)
  assert.equal(canalActualFlota('', base), null)
})

test('la rotación diaria entrega hoy y mañana, y mañana es el hoy siguiente', () => {
  const hoyManana = canalesPedido('p1', SECRETO, base)
  assert.equal(hoyManana.length, 2)
  assert.notEqual(hoyManana[0], hoyManana[1])
  const siguienteDia = canalesPedido('p1', SECRETO, base + DIA)
  assert.equal(siguienteDia[0], hoyManana[1], 'la pantalla abierta al cruzar la medianoche sigue recibiendo')
  assert.equal(canalActualPedido('p1', SECRETO, base + DIA), hoyManana[1])
})

test('mismo día, mismo nombre; formato del demo público', () => {
  assert.equal(canalActualPedido('p1', SECRETO, base), canalActualPedido('p1', SECRETO, base + 3600000))
  assert.match(canalActualFlota(SECRETO, base), /^chefsy-vivo-[A-Za-z0-9_-]{22}$/)
})