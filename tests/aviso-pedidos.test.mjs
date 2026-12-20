import test from 'node:test'
import assert from 'node:assert/strict'
import { esAvisoPedidosValido, mensajesCambioPedido } from '../lib/aviso-pedidos.ts'

test('un aviso general vacío cuenta como señal válida de refresco', () => {
  assert.equal(esAvisoPedidosValido({}), true)
  assert.equal(esAvisoPedidosValido({ id: 'p1', tipo: 'update' }), true)
  for (const malo of [null, undefined, 'texto', 42, []]) {
    assert.equal(esAvisoPedidosValido(malo), false)
  }
})

test('el mensaje general no expone el id y el propio sí, en una sola tanda', () => {
  const mensajes = mensajesCambioPedido('chefsy-pedidos', 'chefsy-rastreo-abc', 'abc', 'update')
  assert.equal(mensajes.length, 2)
  assert.deepEqual(mensajes[0], { topic: 'chefsy-pedidos', event: 'cambio', payload: {} })
  assert.equal('id' in mensajes[0].payload, false)
  assert.deepEqual(mensajes[1], { topic: 'chefsy-rastreo-abc', event: 'cambio', payload: { id: 'abc', tipo: 'update' } })
})