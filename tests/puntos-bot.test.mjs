import test from 'node:test'
import assert from 'node:assert/strict'
import { endpoint, enviarSiguiente } from '../bot-chefsitos/respuesta.mjs'

const pedido = { telefono:'3834567890', referencia:'ABCD-23', token:'a'.repeat(64), mensaje:'Activá tu cuenta' }
test('el bot envía al WhatsApp solicitado sin esperar un chat y confirma después', async () => {
  const eventos = []
  const cliente = {
    getNumberId: async n => ({ _serialized: n + '@c.us' }),
    sendMessage: async (id, texto, opciones) => eventos.push([id, texto, opciones.linkPreview]),
  }
  await enviarSiguiente(cliente, async datos => {
    eventos.push(datos)
    if (datos.accion === 'siguiente') return pedido
  })
  assert.deepEqual(eventos, [{accion:'siguiente'}, ['5493834567890@c.us',pedido.mensaje,false],
    {accion:'confirmar',referencia:pedido.referencia,token:pedido.token}])
})

test('sin solicitud no envía y si falla el destino no confirma', async () => {
  assert.equal(await enviarSiguiente({},async()=>null),false)
  for (const destino of [null, {_serialized:'5493834567891@c.us'}, {_serialized:'543834567890@c.us'}]) {
    const acciones = []
    let enviado = false
    await assert.rejects(enviarSiguiente({
      getNumberId: async()=>destino,
      sendMessage: async()=>{ enviado = true; throw new Error('sin conexión') },
    },async datos=>{ acciones.push(datos.accion); return pedido }))
    assert.equal(enviado, destino?._serialized === '543834567890@c.us')
    assert.deepEqual(acciones,['siguiente'])
  }
})
test('el token del bot solo viaja al origen configurado', () => {
  assert.throws(()=>endpoint('http://ejemplo.com'))
  assert.throws(()=>endpoint('https://ejemplo.com/ruta'))
  assert.equal(endpoint('https://chefsy.xyz').pathname,'/api/puntos/bot')
})
