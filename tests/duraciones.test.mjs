import test from 'node:test'
import assert from 'node:assert/strict'
import {formatearSegundos,formatearMinutos} from '../lib/tiempo.ts'

test('duraciones compactas sin unidades vacías ni saltos prematuros',()=>{
  for (const [valor,esperado] of [
    [-3,'0s'],[0,'0s'],[59.99,'59s'],[60,'1m'],[61,'1m 1s'],[450,'7m 30s'],
    [3599,'59m 59s'],[3600,'1h'],[3659,'1h'],[6000,'1h 40m'],[45175,'12h 32m'],[90000,'25h']
  ]) assert.equal(formatearSegundos(valor),esperado)
})
test('los valores ausentes se distinguen de un tiempo real de cero',()=>{
  for(const v of [undefined,null,Infinity,NaN])assert.equal(formatearSegundos(v),'—')
  assert.equal(formatearMinutos(7.5),'7m 30s')
  assert.equal(formatearMinutos(100),'1h 40m')
})
