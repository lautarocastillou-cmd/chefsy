import test from 'node:test'
import assert from 'node:assert/strict'
import {
  construirEnlaceWhatsAppPin,
  construirMensajePinWhatsApp,
  obtenerTelefonoNegocio,
  TELEFONO_NEGOCIO_POR_DEFECTO,
} from '../lib/whatsapp-pin.ts'

// ─────────────────────────────────────────────────────
// Mensaje de WhatsApp para activar el PIN
//
// El local recibe pedidos por WhatsApp con el mismo mecanismo (wa.me con el
// mensaje escrito). Esto lo usa para que el cliente le mande el codigo de
// activacion sin instalar nada.
// ─────────────────────────────────────────────────────

test('el mensaje lleva el codigo y el telefono del cliente', () => {
  const mensaje = construirMensajePinWhatsApp({
    codigo: 'AB12-34',
    telefono: '3815554444',
    nombre: 'Bian',
  })

  assert.match(mensaje, /AB12-34/)
  assert.match(mensaje, /3815554444/)
  assert.match(mensaje, /Bian/)
})

test('con enlace de autorizacion, el mensaje lo incluye para el local', () => {
  const mensaje = construirMensajePinWhatsApp({
    codigo: 'AB12-34',
    telefono: '3815554444',
    enlaceAutorizacion: 'https://chefsy.xyz/chefsitos/autorizar?r=AB12-34&tel=3815554444&t=abc',
  })
  assert.match(mensaje, /Autorización del local: https:\/\/chefsy\.xyz\/chefsitos\/autorizar\?r=AB12-34/)
  assert.match(mensaje, /Solicitud Chefsitos: AB12-34/)
})

test('sin enlace, el formato clasico queda intacto para el bot', () => {
  const mensaje = construirMensajePinWhatsApp({ codigo: 'AB12-34', telefono: '3815554444' })
  assert.equal(mensaje.includes('Autorización'), false)
  assert.equal(mensaje.endsWith('Gracias!'), true)
})

test('el mensaje NO lleva el PIN', () => {
  // El PIN no tiene que viajar por el chat: el local lo activa y se lo dice
  // al cliente. Si el PIN viajara, cualquiera que viera el chat lo tendria.
  const mensaje = construirMensajePinWhatsApp({
    codigo: 'AB12-34',
    telefono: '3815554444',
    nombre: 'Bian',
  })
  assert.equal(mensaje.includes('1234'), false)
})

test('sin nombre, el saludo es generico', () => {
  const mensaje = construirMensajePinWhatsApp({ codigo: 'AB12-34', telefono: '3815554444' })
  assert.match(mensaje, /^Hola,/)
})

test('el numero del negocio se normaliza para wa.me', () => {
  // wa.me necesita el numero con prefijo de pais y sin el 0 de disco.
  assert.equal(obtenerTelefonoNegocio('5493834225445'), '5493834225445')
  // El celular con 9 si lleva el 9: 54 9 3834... -> 5493834225445
  assert.equal(obtenerTelefonoNegocio('93834225445'), '5493834225445')
  // Un numero local de 10 digitos necesita el 9 del movil: sin el, el
  // enlace de WhatsApp queda apuntando a un numero que no existe.
  assert.equal(obtenerTelefonoNegocio('3834225445'), '5493834225445')
  assert.equal(obtenerTelefonoNegocio('03834225445'), '5493834225445')
  assert.equal(obtenerTelefonoNegocio('+54 9 3834 225445'), '5493834225445')
})

test('sin numero configurado usa el del negocio', () => {
  assert.equal(obtenerTelefonoNegocio(null), TELEFONO_NEGOCIO_POR_DEFECTO)
  assert.equal(obtenerTelefonoNegocio(''), TELEFONO_NEGOCIO_POR_DEFECTO)
  assert.equal(obtenerTelefonoNegocio('   '), TELEFONO_NEGOCIO_POR_DEFECTO)
})

test('el enlace abre el chat con el mensaje ya escrito', () => {
  const enlace = construirEnlaceWhatsAppPin('5493834225445', {
    codigo: 'AB12-34',
    telefono: '3815554444',
  })

  assert.equal(enlace.startsWith('https://wa.me/5493834225445?text='), true)
  // El mensaje va url-encoded: por eso no aparece el codigo en claro.
  assert.equal(enlace.includes('AB12-34'), true)
  // El mensaje va url-encoded: los espacios y saltos son %20 y %0A.
  assert.equal(enlace.includes('%20'), true)
  assert.equal(decodeURIComponent(enlace.split('?text=')[1]).includes('AB12-34'), true)
})
