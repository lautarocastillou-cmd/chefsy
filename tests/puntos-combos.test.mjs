import test from 'node:test'
import assert from 'node:assert/strict'
import { sumaChefsitos, totalBaseChefsitos } from '../lib/puntos-combos.ts'

const combo = { precio: 10000, cantidad: 2, esCombo: true }
const suelto = { precio: 10000, cantidad: 1, esCombo: false }

test('los combos se cobran pero no suman Chefsitos', () => {
  assert.equal(sumaChefsitos(combo), false)
  assert.equal(sumaChefsitos(suelto), true)
  assert.equal(sumaChefsitos({}), true)
})

test('la base de Chefsitos descuenta solo los combos', () => {
  assert.equal(totalBaseChefsitos([combo, suelto]), 10000)
  assert.equal(totalBaseChefsitos([combo]), 0)
  assert.equal(totalBaseChefsitos([]), 0)
})

test('el envío sigue dentro de la base y los ítems sin precio no suman', () => {
  assert.equal(totalBaseChefsitos([combo], 1500), 1500)
  assert.equal(totalBaseChefsitos([{ cantidad: 2 }, { precio: 0, cantidad: 1 }], 800), 800)
  assert.equal(totalBaseChefsitos([{ precio: NaN, cantidad: 1 }], -50), 0)
})
