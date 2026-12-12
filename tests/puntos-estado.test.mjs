import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calcularPuntosParaAjuste,
  decidirAjustePuntos,
} from '../lib/puntos-estado.ts'

// ─────────────────────────────────────────────────────
// Ajuste de puntos ante un cambio de estado del pedido
//
// El bug que estos tests fijan: reactivar un pedido NUNCA acreditado le
// daba puntos al cliente que nunca había recibido. Con el programa en pausa
// (candado de administrador), un pedido de cliente se guardaba con
// puntos_ganados: 0 y sin tocar el libro. Si se cancelaba y se reactivaba,
// el saldo del cliente subía con puntos inventados, y como la reversión solo
// revierte lo que se acreditó, el saldo quedaba inflado para siempre.
// ─────────────────────────────────────────────────────

test('reactivar un pedido que NUNCA fue acreditado no inventa puntos', () => {
  // Este es el caso del bug: último movimiento null.
  assert.equal(
    decidirAjustePuntos({
      estadoAnterior: 'cancelado',
      estadoNuevo: 'nuevo',
      ultimoMovimiento: null,
    }),
    'nada'
  )
})

test('reactivar un pedido que fue acreditado y revertido repone los puntos', () => {
  assert.equal(
    decidirAjustePuntos({
      estadoAnterior: 'cancelado',
      estadoNuevo: 'nuevo',
      ultimoMovimiento: 'cancelacion',
    }),
    'acreditar'
  )
})

test('cancelar un pedido acreditado revierte los puntos', () => {
  assert.equal(
    decidirAjustePuntos({
      estadoAnterior: 'en_cocina',
      estadoNuevo: 'cancelado',
      ultimoMovimiento: 'pedido',
    }),
    'revertir'
  )
})

test('cancelar un pedido que nunca fue acreditado no toca el libro', () => {
  assert.equal(
    decidirAjustePuntos({
      estadoAnterior: 'nuevo',
      estadoNuevo: 'cancelado',
      ultimoMovimiento: null,
    }),
    'nada'
  )
})

test('cancelar un pedido ya revertido no lo revierte dos veces', () => {
  // La reversión es idempotente en la base, pero no hace falta ni llamarla.
  assert.equal(
    decidirAjustePuntos({
      estadoAnterior: 'en_cocina',
      estadoNuevo: 'cancelado',
      ultimoMovimiento: 'cancelacion',
    }),
    'nada'
  )
})

test('un estado que no es ida y vuelta no toca el libro', () => {
  for (const [anterior, nuevo] of [
    ['nuevo', 'en_cocina'],
    ['en_cocina', 'listo'],
    ['listo', 'en_camino'],
    ['en_camino', 'entregado'],
  ]) {
    assert.equal(
      decidirAjustePuntos({
        estadoAnterior: anterior,
        estadoNuevo: nuevo,
        ultimoMovimiento: 'pedido',
      }),
      'nada',
      `${anterior} → ${nuevo} no debería tocar el libro`
    )
  }
})

test('si el estado anterior es undefined, no se rompe la decisión', () => {
  assert.equal(
    decidirAjustePuntos({
      estadoAnterior: undefined,
      estadoNuevo: 'cancelado',
      ultimoMovimiento: 'pedido',
    }),
    'revertir'
  )
  assert.equal(
    decidirAjustePuntos({
      estadoAnterior: null,
      estadoNuevo: 'nuevo',
      ultimoMovimiento: null,
    }),
    'nada'
  )
})

test('el ajuste siempre mueve al menos 1 punto', () => {
  // La base ignora el monto cuando ya hay un movimiento del pedido: usa el
  // original. El 1 es una cota para que la RPC tenga un número con qué
  // trabajar cuando la regla de acumulación hoy da 0.
  assert.equal(calcularPuntosParaAjuste({ puntosCalculados: 0, ajuste: 'acreditar' }), 1)
  assert.equal(calcularPuntosParaAjuste({ puntosCalculados: 0, ajuste: 'revertir' }), 1)
  assert.equal(calcularPuntosParaAjuste({ puntosCalculados: 250, ajuste: 'revertir' }), 250)
})

test('si no hay ajuste, no se pasa ningún punto', () => {
  assert.equal(calcularPuntosParaAjuste({ puntosCalculados: 500, ajuste: 'nada' }), 0)
})
