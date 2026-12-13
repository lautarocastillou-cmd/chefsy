import test from 'node:test'
import assert from 'node:assert/strict'
import {
  esCodigoValido,
  esPinValido,
  etiquetaAccionPin,
  generarCodigoActivacion,
  limpiarPin,
  LONGITUD_PIN,
  mensajeSolicitud,
  MENSAJE_PIN_ACTIVO,
  MENSAJE_PIN_PEDIDO_AL_LOCAL,
  normalizarCodigo,
  obtenerEstadoPin,
  solicitudVigente,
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

// ─────────────────────────────────────────────────────
// Opción D: código de activación
//
// El bug que estos tests fijan: la RPC truncaba el código con
// left(p_codigo, 6) cuando el código tiene 7 caracteres (AAAA-99). El
// recorte dejaba "ABCD-1" y el regex no matcheaba nunca: ninguna solicitud
// se podía crear.
// ─────────────────────────────────────────────────────

test('el código de activación tiene el formato AAAA-99', () => {
  assert.equal(esCodigoValido('AB12-34'), true)
  assert.equal(esCodigoValido('ABCD-12'), true)
  assert.equal(esCodigoValido('ab12-34'), false)
  assert.equal(esCodigoValido('AB1234'), false)
  assert.equal(esCodigoValido('AB-1234'), false)
  assert.equal(esCodigoValido(''), false)
})

test('el código normalizado SIEMPRE tiene 7 caracteres', () => {
  // El recorte a 6 de la base rompia los códigos de 7. Si normalizarCodigo
  // devolviera menos, el código no serviría para nada.
  for (const entrada of ['ab12-34', 'AB12-34', 'ab1234', 'AB12 34', 'ab-1234']) {
    const codigo = normalizarCodigo(entrada)
    if (codigo) {
      assert.equal(codigo.length, 7, entrada + ' -> ' + codigo + ' deberia tener 7 caracteres')
      assert.equal(esCodigoValido(codigo), true, entrada + ' -> ' + codigo + ' deberia ser valido')
    }
  }
})

test('normalizarCodigo acepta las formas que la gente escribe', () => {
  assert.equal(normalizarCodigo('ab12-34'), 'AB12-34')
  assert.equal(normalizarCodigo('AB1234'), 'AB12-34')
  assert.equal(normalizarCodigo(' ab12 34 '), 'AB12-34')
})

test('normalizarCodigo rechaza lo que no es un código', () => {
  assert.equal(normalizarCodigo('123'), '')
  assert.equal(normalizarCodigo('12345678'), '')
  assert.equal(normalizarCodigo(''), '')
  assert.equal(normalizarCodigo(null), '')
})

test('el código generado tiene el formato correcto y es determinista con la misma semilla', () => {
  const codigo = generarCodigoActivacion()
  assert.equal(esCodigoValido(codigo), true, codigo + ' deberia ser valido')
  assert.equal(codigo.length, 7)

  const a = generarCodigoActivacion(() => 0.5)
  const b = generarCodigoActivacion(() => 0.5)
  assert.equal(a, b)
})

test('el código generado no usa caracteres que se confunden al dictar', () => {
  // O/0 e I/1 son los que mas se confunden dictando por WhatsApp.
  for (let i = 0; i < 40; i++) {
    const codigo = generarCodigoActivacion()
    assert.equal(/[O0I1]/.test(codigo), false, codigo + ' tiene un caracter que se confunde')
  }
})

test('una solicitud vieja caduca, una reciente no', () => {
  const ahora = Date.now()
  const haceUnaHora = new Date(ahora - 60 * 60 * 1000).toISOString()
  const haceDosDias = new Date(ahora - 48 * 60 * 60 * 1000).toISOString()

  assert.equal(solicitudVigente(haceUnaHora, ahora), true)
  assert.equal(solicitudVigente(haceDosDias, ahora), false)
  assert.equal(solicitudVigente(null, ahora), false)
  assert.equal(solicitudVigente('no-es-fecha', ahora), false)
})

test('el mensaje de la solicitud pendiente le dice al cliente que hacer', () => {
  assert.match(mensajeSolicitud('pendiente'), /whatsapp/i)
  assert.match(mensajeSolicitud('aprobada'), /activ/i)
})
