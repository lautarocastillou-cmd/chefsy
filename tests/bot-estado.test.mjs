import test from 'node:test'
import assert from 'node:assert/strict'
import { endpoint, endpointEstado } from '../bot-chefsitos/respuesta.mjs'

test('el latido del bot usa /api/puntos/bot/estado en el mismo origen', () => {
  assert.equal(endpointEstado('https://chefsy.xyz').href, 'https://chefsy.xyz/api/puntos/bot/estado')
  assert.equal(endpointEstado('http://localhost:3000').pathname, '/api/puntos/bot/estado')
  assert.throws(() => endpointEstado('http://ejemplo.com'))
  assert.throws(() => endpointEstado('https://usuario:clave@chefsy.xyz'))
  assert.throws(() => endpointEstado('https://chefsy.xyz/ruta'))
  assert.throws(() => endpointEstado('https://chefsy.xyz?x=1'))
  assert.equal(endpoint('https://chefsy.xyz').pathname, '/api/puntos/bot')
})
