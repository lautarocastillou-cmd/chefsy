import test from 'node:test'
import assert from 'node:assert/strict'
import { endpoint, responder } from '../bot-chefsitos/respuesta.mjs'
import { construirMensajePinWhatsApp } from '../lib/whatsapp-pin.ts'

const telefono = '3834567890'
const referencia = 'ABCD-23'
const body = construirMensajePinWhatsApp({ telefono, codigo: referencia })
const mensaje = { from: '549' + telefono + '@c.us', type:'chat', body }

test('el bot responde solo al remitente de una solicitud válida', async () => {
  const respuestas = []
  const client = { sendMessage: (destino, texto) => respuestas.push([destino,texto]) }
  await responder(client, mensaje, async datos => {
    assert.deepEqual(datos, { telefono, referencia })
    return 'respuesta'
  })
  assert.deepEqual(respuestas, [[mensaje.from,'respuesta']])
})

test('el bot acepta el mensaje con el enlace de autorizacion del local', async () => {
  const conEnlace = construirMensajePinWhatsApp({
    telefono, codigo: referencia,
    enlaceAutorizacion: 'https://chefsy.xyz/chefsitos/autorizar?r=ABCD-23&tel=3834567890&t=abc123',
  })
  const respuestas = []
  const client = { sendMessage: (destino, texto) => respuestas.push([destino, texto]) }
  await responder(client, {...mensaje, body: conEnlace}, async datos => {
    assert.deepEqual(datos, { telefono, referencia })
    return 'respuesta'
  })
  assert.deepEqual(respuestas, [[mensaje.from, 'respuesta']])
  for (const body of [conEnlace + ' otro texto', conEnlace.replace('https://chefsy.xyz', 'https://chefsy .xyz')]) {
    await responder({}, {...mensaje, body}, assert.fail)
  }
})

test('el bot ignora grupos, reenvíos, texto ajeno y números que no coinciden', async () => {
  for (const cambio of [{from:'5493834567890@g.us'}, {from:'5493834567891@c.us'}, {fromMe:true},
    {body:'hola'}, {body:body + ' otro texto'}, {broadcast:true}, {isForwarded:true}, {hasMedia:true}]) {
    await responder({}, {...mensaje,...cambio}, assert.fail)
  }
  await responder({getContactLidAndPhone:async()=>[]}, {...mensaje,from:'12@lid'}, assert.fail)
  await responder({sendMessage:assert.fail}, mensaje, async()=>null)
})

test('un LID requiere la correspondencia exacta del teléfono proporcionada por WhatsApp', async () => {
  const lid = '123@lid'
  const client = {getContactLidAndPhone:async()=>[{lid,pn:mensaje.from}],sendMessage:destino=>assert.equal(destino,lid)}
  let emitido = false
  await responder(client,{...mensaje,from:lid}, async()=>{emitido=true;return 'respuesta'})
  assert.equal(emitido,true)
})

test('el bot exige HTTPS fuera de la PC', () => {
  assert.equal(endpoint('http://localhost:3000').pathname,'/api/puntos/bot')
  assert.equal(endpoint('https://chefsy.xyz').host,'chefsy.xyz')
  for (const valor of ['http://chefsy.xyz','https://example.org/otra','file:///tmp','https://user@example.org']) {
    assert.throws(()=>endpoint(valor))
  }
})

test('el alta al pie de una compra extensa solo se responde al remitente original', async () => {
  const compra = 'Pedido de prueba\n' + 'Hamburguesa x 1\n'.repeat(25) +
    '\n¡Hola! Quiero registrarme en Chefsitos.\nSolicitud Chefsitos: ABCD-23'
  const respuestas = []
  await responder({ sendMessage:(destino,texto)=>respuestas.push([destino,texto]) },
    {...mensaje,body:compra.replaceAll('\n','\r\n')}, async datos=>{
      assert.deepEqual(datos,{telefono,referencia})
      return 'Enlace único'
    })
  assert.deepEqual(respuestas,[[mensaje.from,'Enlace único']])
  for (const cambio of [{from:'5493834567890@g.us'}, {isForwarded:true}, {body:compra+' texto'}, {body:'Solo pedido'}]) {
    await responder({}, {...mensaje,body:compra,...cambio}, assert.fail)
  }
})
