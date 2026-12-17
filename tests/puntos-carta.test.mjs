import test from 'node:test'
import assert from 'node:assert/strict'
import { estimarCompra, extrasParaPedido } from '../lib/club-carta.ts'
import { tienePromociones, totalBaseChefsitos } from '../lib/puntos-combos.ts'

const regla = { activo:true, cadaPesos:20 }
const club = {
  pedidos:[], opciones:{niveles:true, exclusivos:true, limitados:true}, hoy:'2026-12-14',
  niveles:[{extra:0},{extra:10}], nivel:1, premios:{}, reglasPremios:true,
}
const socio = { saldo:280, club }
const papas = {id:'extra:papas', precioPuntos:120, disponible:true, compatibles:['burger']}
const platos = [{clave:'a',productoId:'burger',precio:8500},{clave:'b',productoId:'bebida',precio:1000},
  {clave:'c',productoId:'burger',precio:0}]

test('la estimación redondea la base y el adicional por nivel por separado',()=>{
  assert.equal(estimarCompra(8519,regla),425)
  assert.equal(estimarCompra(8519,regla,club),467)
  assert.equal(estimarCompra(8519,{...regla,activo:false},club),0)
  assert.equal(estimarCompra(8519,{...regla,cadaPesos:0}),0)
  assert.equal(estimarCompra(NaN,regla),0)
})

test('el canje requiere un socio, la opción de adjuntar y un plato pago compatible',()=>{
  const premios = [papas,{...papas,id:'burger'}, {...papas,disponible:false}, {...papas,compatibles:['pizza']}]
  for (const usuario of [null,{...socio,club:null},{...socio,club:{...club,pedidos:null}}]) {
    assert.deepEqual(extrasParaPedido(usuario,premios,platos,9500),[])
  }
  const disponibles = extrasParaPedido(socio,premios,platos,9500)
  assert.equal(disponibles.length,1)
  assert.equal(disponibles[0].habilitado,true)
  assert.deepEqual(disponibles[0].platos,[platos[0]])
})

test('el saldo excluye la compra en curso y se respetan los límites de campaña',()=>{
  const opciones = (r,saldo=280)=>extrasParaPedido({saldo,club:{...club,premios:{[papas.id]:r}}},[papas],platos,9500)
  assert.equal(opciones({},100)[0].faltan,20)
  assert.equal(opciones({},100)[0].habilitado,false)
  assert.equal(opciones({compraMinima:9501})[0].habilitado,false)
  assert.equal(opciones({compraMinima:9500},120)[0].habilitado,true)
  for (const r of [{minimo:2},{agotado:true},{hasta:'2026-12-13'}]) assert.deepEqual(opciones(r),[])
})

test('detecta promociones en el carrito y las excluye de la base de Chefsitos',()=>{
  const carrito = [{precio:5000,cantidad:1},{precio:8000,cantidad:1,esCombo:true}]
  assert.equal(tienePromociones(carrito),true)
  assert.equal(tienePromociones([{precio:5000,cantidad:1}]),false)
  assert.equal(tienePromociones([{precio:8000,cantidad:0,esCombo:true}]),false)
  assert.equal(totalBaseChefsitos(carrito),5000)
})
