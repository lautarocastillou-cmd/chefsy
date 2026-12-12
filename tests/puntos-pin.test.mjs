import test from 'node:test'
import assert from 'node:assert/strict'
import {
  esPinValido,
  etiquetaAccionPin,
  limpiarPin,
  LONGITUD_PIN,
  MENSAJE_PIN_ACTIVO,
  MENSAJE_PIN_PEDIDO_AL_LOCAL,
  obtenerEstadoPin,
} from '../lib/puntos-pin.ts'

// ─────────────────────────────────────────────────────
// Reglas del PIN de Chefsitos
//
// El PIN cambió de dueño: antes lo creaba el cliente con solo su teléfono
// (el "primer claimant wins"). Ahora lo inicializa el local.
// ─────────────────────────────────────────────────────

test('el PIN son exactamente 4 digitos', () => {
  assert.equal(LONGITUD_PIN, 4)
  assert.equal(esPinValido('1234'), true)
  assert.equal(esPinValido('0000'), true)
  assert.equal(esPinValido('123'), false)
  assert.equal(esPinValido('12345'), false)
  assert.equal(esPinValido('12a4'), false)
  assert.equal(esPinValido(''), false)
  assert.equal(esPinValido(null), false)
  assert.equal(esPinValido(1234), false)
})

test('el input del PIN deja solo digitos y recorta a 4', () => {
  assert.equal(limpiarPin('12a34'), '1234')
  assert.equal(limpiarPin('123456789'), '1234')
  assert.equal(limpiarPin('  12 34 '), '1234')
  assert.equal(limpiarPin(''), '')
})

test('sin PIN, el cliente no puede crear uno: se lo fija el local', () => {
  assert.equal(obtenerEstadoPin(false), 'crear')
  assert.equal(etiquetaAccionPin('crear'), 'Pedir PIN al local')
  assert.match(MENSAJE_PIN_PEDIDO_AL_LOCAL, /local/i)
})

test('con PIN, el cliente puede cambiarlo', () => {
  assert.equal(obtenerEstadoPin(true), 'cambiar')
  assert.equal(etiquetaAccionPin('cambiar'), 'Cambiar PIN')
})

test('el mensaje de PIN activo no promete que el local lo entregue', () => {
  assert.match(MENSAJE_PIN_ACTIVO, /local/i)
})

test('el mensaje de pedir PIN aclara que el saldo sigue acumulandose', () => {
  // Si el cliente cree que pierde sus Chefsitos por no tener PIN, no vuelve.
  assert.match(MENSAJE_PIN_PEDIDO_AL_LOCAL, /acumulando/i)
})
