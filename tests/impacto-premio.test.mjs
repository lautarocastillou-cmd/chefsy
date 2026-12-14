import test from 'node:test'
import assert from 'node:assert/strict'
import { impactoPremio } from '../lib/impacto-premio.ts'

test('separa venta normal, compras previas y costo del regalo', () => {
  assert.deepEqual(impactoPremio(5000,2500,500,20,30), {
    ventas:10000,ventaNormal:2500,margenProducto:50,porcentajeCosto:25,
    antes:3000,despues:500,equilibrio:417
  })
})
test('redondea hacia arriba el mínimo para cubrir el costo', () => {
  assert.equal(impactoPremio(5000,2500,416,20,30).despues,-4)
  assert.equal(impactoPremio(5000,2500,417,20,30).despues,2)
  assert.equal(impactoPremio(5000,2500,250,40,25).despues,0)
})
test('distingue margen desconocido de margen cero y evita dividir por cero', () => {
  const r = impactoPremio(0,2500,0,20,null)
  assert.equal(r.margenProducto,null)
  assert.equal(r.porcentajeCosto,null)
  assert.equal(r.despues,null)
  assert.equal(r.equilibrio,null)
  assert.equal(impactoPremio(2000,2500,500,20,0).despues,-2500)
})
