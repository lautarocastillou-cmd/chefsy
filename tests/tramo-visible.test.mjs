import test from 'node:test'
import assert from 'node:assert/strict'
import {compararParadas,esTramoPropio,motoEnFoco,proximaParada} from '../lib/tramo-visible.ts'

const local={latitud:-28.46,longitud:-65.78}
const viaje=[1,2,3].map(n=>({estado:'en_camino',id:'P'+n,orden_entrega:n,coordenadas:{...local,latitud:local.latitud+n/100}}))
const flota=['a','b'].map(id=>({id,gps_activo:true,pedidosActivos:viaje}))
const ordenar=(pedidos)=>[...pedidos].sort((a,b)=>compararParadas(a,b,local))

test('una moto muestra una sola ruta y la flota espera la selección',()=>{
  assert.equal(motoEnFoco([]),null)
  assert.equal(motoEnFoco(flota),null)
  assert.equal(motoEnFoco(flota,'b'),'b')
  assert.equal(motoEnFoco([flota[0]]),'a')
  assert.equal(motoEnFoco([flota[0],{...flota[1],gps_activo:false}]),'a')
})
test('al reordenar tres entregas solo cambia el tramo actual',()=>{
  const [a,b,c]=viaje
  assert.equal(proximaParada(ordenar([b,c,a])).id,a.id)
  assert.equal(proximaParada(ordenar([a,b,{...c,orden_entrega:0}])).id,c.id)
  assert.equal(proximaParada(ordenar([{...a,estado:'entregado'},c,b])).id,b.id)
  assert.equal(proximaParada(ordenar([{...a,estado:'listo'},c,b])).id,b.id)
  assert.equal(proximaParada([{...a,estado:'cancelado'}]),null)
})
test('una primera parada incompleta no salta a la siguiente',()=>{
  assert.equal(proximaParada([{...viaje[0],coordenadas:null},viaje[1]]),null)
  assert.equal(proximaParada([{...viaje[0],coordenadas:{latitud:NaN,longitud:0}}]),null)
})
test('el cliente solo obtiene una ruta al ser el próximo con GPS activo',()=>{
  const p={estado:'en_camino',es_proxima_entrega:true,paradas_previas:0}
  assert.equal(esTramoPropio(p),true)
  for(const cambio of [{estado:'entregado'},{estado:'cancelado'},{estado:'listo'},{paradas_previas:2},{es_proxima_entrega:false},{cadete_gps_activo:false}]){
    assert.equal(esTramoPropio({...p,...cambio}),false)
  }
})
