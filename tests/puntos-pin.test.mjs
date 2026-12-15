import test from 'node:test'
import assert from 'node:assert/strict'
import {
  nombreSocio,
  telefonoSocio,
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
// El cliente propone un PIN y el local confirma el código por WhatsApp.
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
  // Un PIN pegado con separadores tiene que quedar completo: el campo no
  // lleva maxLength para que el navegador no corte antes de filtrar.
  assert.equal(limpiarPin('12-34'), '1234')
  assert.equal(limpiarPin('12 34'), '1234')
  assert.equal(limpiarPin('1.234'), '1234')
})

test('sin PIN se ofrece crear cuenta con verificación por WhatsApp', () => {
  assert.equal(obtenerEstadoPin(false), 'crear')
  assert.equal(etiquetaAccionPin('crear'), 'Crear cuenta')
  assert.match(MENSAJE_PIN_PEDIDO_AL_LOCAL, /enlace de activación.*WhatsApp/i)
})

test('con PIN, el cliente puede cambiarlo', () => {
  assert.equal(obtenerEstadoPin(true), 'cambiar')
  assert.equal(etiquetaAccionPin('cambiar'), 'Cambiar PIN')
})

test('el mensaje de PIN activo recuerda que no se comparte', () => {
  assert.match(MENSAJE_PIN_ACTIVO, /nunca lo compartas/i)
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

test('el registro conserva nombres reales y descarta valores inválidos', () => {
  assert.equal(nombreSocio('  María   del Carmen  '), 'María del Carmen')
  for (const n of [null, {}, '  ', 'A', 'A'.repeat(61), '1234', 'Ana\u0000']) {
    assert.equal(nombreSocio(n), null)
  }
})

test('la cuenta usa el mismo número nacional que el libro al entregar', () => {
  for (const tel of ['3834567890', '0383 456-7890', '+54 9 383 4567890', '+54 (383) 4567890', '15 383 4567890']) {
    assert.equal(telefonoSocio(tel), '3834567890')
  }
  for (const tel of [null, [], '4567890', '38345678901', '3834567890abc', '+54']) {
    assert.equal(telefonoSocio(tel), null)
  }
})
