import test from 'node:test'
import assert from 'node:assert/strict'
import {
  construirIdPedidoCanje,
  decidirTrasFalloCanje,
  MAX_CLAVE_CANJE,
  normalizarClaveCanje,
} from '../lib/puntos-canje.ts'

// ─────────────────────────────────────────────────────
// Idempotencia del canje de Chefsitos
//
// El bug que estos tests fijan: el id del pedido se armaba con
// Date.now() + Math.random() POR REQUEST. La base deduplica por pedido_id,
// así que dos toques producían dos ids distintos, la deduplicación nunca
// se activaba y el cliente pagaba el premio DOS veces.
// ─────────────────────────────────────────────────────

test('la misma clave produce SIEMPRE el mismo id de pedido', () => {
  const clave = 'abc123def456'
  assert.equal(construirIdPedidoCanje(clave), construirIdPedidoCanje(clave))
})

test('claves distintas producen pedidos distintos', () => {
  assert.notEqual(construirIdPedidoCanje('aaa'), construirIdPedidoCanje('bbb'))
})

test('el id del pedido no puede colar caracteres que rompan el primary key', () => {
  const clave = normalizarClaveCanje('clave con espacios y / slash')
  assert.equal(clave, null)
  assert.equal(normalizarClaveCanje('clave; DROP TABLE pedidos'), null)
  assert.equal(normalizarClaveCanje("quote'"), null)
})

test('acepta la clave del cliente tal cual si es alfanumérica', () => {
  assert.equal(normalizarClaveCanje('abc123'), 'abc123')
  assert.equal(normalizarClaveCanje('ABC-123_x'), 'ABC-123_x')
  assert.equal(normalizarClaveCanje('  con_espacios_al_rededor  '), 'con_espacios_al_rededor')
})

test('rechaza la clave vacía o ausente', () => {
  // Sin clave NO hay idempotencia: el servidor no puede distinguir un
  // reintento de un canje nuevo. Por eso se rechaza en vez de generar una.
  assert.equal(normalizarClaveCanje(''), null)
  assert.equal(normalizarClaveCanje('   '), null)
  assert.equal(normalizarClaveCanje(undefined), null)
  assert.equal(normalizarClaveCanje(null), null)
  assert.equal(normalizarClaveCanje(123), null)
})

test('rechaza la clave demasiado larga', () => {
  assert.equal(normalizarClaveCanje('a'.repeat(MAX_CLAVE_CANJE + 1)), null)
  assert.equal(normalizarClaveCanje('a'.repeat(MAX_CLAVE_CANJE)).length, MAX_CLAVE_CANJE)
})

test('si el pedido ya existe, se reenvia el resultado en vez de revertir', () => {
  // El insert entró pero la respuesta se perdió: el canje está bien,
  // no hay que devolver los puntos ni cobrar de nuevo.
  assert.equal(
    decidirTrasFalloCanje({ existePedido: true, existeDebito: true }),
    'reenviar'
  )
  assert.equal(
    decidirTrasFalloCanje({ existePedido: true, existeDebito: false }),
    'reenviar'
  )
})

test('si se debitó sin pedido, se revierten los puntos', () => {
  assert.equal(
    decidirTrasFalloCanje({ existePedido: false, existeDebito: true }),
    'revertir'
  )
})

test('si no pasó nada, no se toca el libro', () => {
  assert.equal(
    decidirTrasFalloCanje({ existePedido: false, existeDebito: false }),
    'reenviar'
  )
})
