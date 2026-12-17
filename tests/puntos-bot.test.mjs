import test from 'node:test'
import assert from 'node:assert/strict'
import { endpoint, enviarSiguiente } from '../bot-chefsitos/respuesta.mjs'

const pedido = { telefono:'3834567890', referencia:'ABCD-23', token:'a'.repeat(64), mensaje:'Activá tu cuenta' }
test('un aviso reintenta la confirmación sin repetir el WhatsApp', async () => {
  const aviso = { ...pedido, referencia:'aviso-12345678-1234-1234-1234-123456789abc',
    mensaje:'¡Sumaste *50 Chefsitos* en Chefsy!\n\n• Compensación por demora (+50)' }
  const envios = []
  let confirmaciones = 0
  await enviarSiguiente({
    getNumberId: async n => ({ _serialized: n + '@c.us' }),
    sendMessage: async (id, texto) => envios.push([id,texto]),
  }, async datos => {
    if (datos.accion === 'siguiente') return aviso
    assert.deepEqual(datos,{accion:'confirmar',referencia:aviso.referencia,token:aviso.token})
    if (++confirmaciones === 1) throw new Error('Sin respuesta')
  })
  assert.equal(confirmaciones,2)
  assert.deepEqual(envios,[['5493834567890@c.us',aviso.mensaje]])
})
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
test('solo envía al LID que WhatsApp vincula con el teléfono solicitado', async () => {
  const lid = '123456789012345@lid'
  const pn = '549' + pedido.telefono + '@c.us'
  for (const par of [{lid, pn}, {lid, pn:'5493834567891@c.us'}, {lid:'987@lid', pn}, null]) {
    const enviados = []
    const acciones = []
    const resultado = enviarSiguiente({
      getNumberId: async () => ({ _serialized: lid }),
      getContactLidAndPhone: async ids => {
        assert.deepEqual(ids, [lid])
        return [par]
      },
      sendMessage: async id => enviados.push(id),
    }, async datos => { acciones.push(datos.accion); return pedido })
    if (par?.lid === lid && par.pn === pn) {
      assert.equal(await resultado, true)
      assert.deepEqual(enviados, [lid])
      assert.deepEqual(acciones, ['siguiente', 'confirmar'])
    } else {
      await assert.rejects(resultado, /Número sin WhatsApp/)
      assert.deepEqual(enviados, [])
      assert.deepEqual(acciones, ['siguiente'])
    }
  }
})

test('el token del bot solo viaja al origen configurado', () => {
  assert.throws(()=>endpoint('http://ejemplo.com'))
  assert.throws(()=>endpoint('https://ejemplo.com/ruta'))
  assert.equal(endpoint('https://chefsy.xyz').pathname,'/api/puntos/bot')
})
