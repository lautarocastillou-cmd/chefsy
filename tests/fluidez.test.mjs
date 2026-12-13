import { test } from 'node:test'
import assert from 'node:assert/strict'
import { perfilGrafico, resumirCuadros } from '../lib/fluidez.ts'

test('la calidad automática respeta dispositivos modestos y movimiento reducido',()=>{
  assert.equal(perfilGrafico(null,false,false),'normal')
  assert.equal(perfilGrafico(null,true,false),'ligera')
  assert.equal(perfilGrafico('normal',true,false),'normal')
  assert.equal(perfilGrafico('normal',false,true),'ligera')
  assert.equal(perfilGrafico('ligero',false,false),'ligera')
  assert.equal(perfilGrafico('extremo',false,false),'extrema')
})
test('los FPS usan el tiempo real e incluyen los cuadros lentos',()=>{
  assert.deepEqual(resumirCuadros(Array(120).fill(1000/60)),{fps:60,media:16.7,p95:16.7,lentos:0})
  assert.deepEqual(resumirCuadros([...Array(18).fill(10),60,160]),{fps:50,media:20,p95:60,lentos:2})
  assert.equal(resumirCuadros([0,NaN,Infinity]),null)
})
