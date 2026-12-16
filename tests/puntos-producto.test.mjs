import test from 'node:test'
import assert from 'node:assert/strict'
import { motivoPorMonto, motivoPorProducto, puntosPorMonto, puntosPorProducto } from '../lib/puntos-producto.ts'

test('un producto suma 1 Chefsito cada cadaPesos', () => {
  assert.equal(puntosPorProducto({ precio: 8000, cantidad: 1, cadaPesos: 100 }), 80)
  assert.equal(puntosPorProducto({ precio: 8000, cantidad: 2, cadaPesos: 100 }), 160)
  assert.equal(puntosPorProducto({ precio: 1500, cantidad: 1, cadaPesos: 100 }), 15)
  assert.equal(puntosPorProducto({ precio: 199, cantidad: 1, cadaPesos: 100 }), 1)
})

test('los combos/promos no suman Chefsitos aunque se cobren', () => {
  assert.equal(puntosPorProducto({ precio: 20000, cantidad: 1, cadaPesos: 100, esCombo: true }), 0)
})

test('precios, cantidades o reglas inválidas no inventan puntos', () => {
  assert.equal(puntosPorProducto({ precio: 0, cantidad: 1, cadaPesos: 100 }), 0)
  assert.equal(puntosPorProducto({ precio: NaN, cantidad: 1, cadaPesos: 100 }), 0)
  assert.equal(puntosPorProducto({ precio: 5000, cantidad: 0, cadaPesos: 100 }), 0)
  assert.equal(puntosPorProducto({ precio: 5000, cantidad: -2, cadaPesos: 100 }), 0)
  // Sin regla válida se usa 1 cada 20, igual que el respaldo del servidor.
  assert.equal(puntosPorProducto({ precio: 4000, cantidad: 1, cadaPesos: 0 }), 200)
})

test('el motivo deja registrado qué producto se acreditó', () => {
  assert.equal(motivoPorProducto('Hamburguesa', 1), 'Pedido: Hamburguesa')
  assert.equal(motivoPorProducto('Hamburguesa', 2), 'Pedido: Hamburguesa x2')
  assert.equal(motivoPorProducto('  Hamburguesa  ', 0), 'Pedido: Hamburguesa')
  assert.equal(motivoPorProducto('', 2), '')
})

test('un monto gastado se traduce con la misma regla que la base', () => {
  assert.equal(puntosPorMonto({ monto: 15000, cadaPesos: 100 }), 150)
  assert.equal(puntosPorMonto({ monto: 199, cadaPesos: 100 }), 1)
  assert.equal(puntosPorMonto({ monto: 15050, cadaPesos: 100 }), 150)
  assert.equal(puntosPorMonto({ monto: 4000, cadaPesos: 0 }), 200)
})

test('un monto inválido no inventa puntos', () => {
  assert.equal(puntosPorMonto({ monto: 0, cadaPesos: 100 }), 0)
  assert.equal(puntosPorMonto({ monto: -500, cadaPesos: 100 }), 0)
  assert.equal(puntosPorMonto({ monto: NaN, cadaPesos: 100 }), 0)
})

test('el motivo por monto deja registrado cuánto se gastó', () => {
  assert.equal(motivoPorMonto(15000), 'Pedido: $15.000')
  assert.equal(motivoPorMonto(0), '')
})
