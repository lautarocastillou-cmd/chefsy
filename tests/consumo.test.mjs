import test from 'node:test'
import assert from 'node:assert/strict'
import {esperaRastreo,esperaSeguimiento,enviarPosicion,unirConsultas,intervaloViaje} from '../lib/consumo.ts'
import {registrarTramo} from '../lib/tramo-cadete.ts'
import {guardarEnCache,obtenerDeCache,invalidarCache} from '../lib/cache-servidor.ts'

test('respaldo de rastreo adaptativo, desconexión y estados terminales',()=>{
  assert.deepEqual(['nuevo','en_cocina','listo','en_camino','entregado','cancelado'].map(s=>esperaRastreo(s,false,true)),[90000,60000,30000,10000,0,0])
  assert.equal(esperaRastreo('en_camino',true,true),5000)
  assert.equal(esperaRastreo('nuevo',false,false),20000)
  assert.equal(esperaRastreo('nuevo',false,false,20),90000)
  assert.equal(esperaRastreo('cancelado',true,false,2),0)
})
test('GPS filtra ruido y mantiene presencia',()=>{
 const p={lat:-28,lng:-65,cuando:0}
 assert.ok(enviarPosicion(null,-28,-65,0))
 assert.equal(enviarPosicion(p,-28.00001,-65,20000),false)
 assert.equal(enviarPosicion(p,-28.002,-65,3000),false)
 assert.equal(enviarPosicion(p,-28.002,-65,8000),true)
 assert.equal(enviarPosicion(p,-28,-65,45000),true)
})
test('cien lecturas simultáneas idénticas comparten un trabajo y se aíslan las demás',async()=>{
 const leer=unirConsultas()
 let n=0
 const cargar=async()=>++n
 const lote=await Promise.all([...Array.from({length:100},()=>leer('a',cargar)),leer('b',cargar)])
 assert.equal(n,2)
 assert.equal(lote[99],1)
 assert.equal(lote[100],2)
 await assert.rejects(leer('a',async()=>{throw Error('corte')}))
 assert.equal(await leer('a',cargar),3)
})
test('el cambio de un pedido descarta sólo sus vistas',()=>{
 for(const k of ['1:estado','1:seguimiento','11:estado']) guardarEnCache('rastreo:'+k,k,10)
 invalidarCache('rastreo:1:')
 assert.equal(obtenerDeCache('rastreo:1:estado'),null)
 assert.equal(obtenerDeCache('rastreo:1:seguimiento'),null)
 assert.equal(obtenerDeCache('rastreo:11:estado'),'11:estado')
})
test('GPS usa una operación por lote, sin releer rutas ni repetir un error ambiguo',async()=>{
 const puntos=[{lat:-28,lng:-65,t:'2026-12-12'}]
 let llamadas=0
 await registrarTramo({rpc:async(nombre,args)=>{
  llamadas++
  assert.equal(nombre,'agregar_tramo_cadete')
  assert.deepEqual(args,{p_cadete:'a',p_puntos:puntos})
  return {error:null}
 }},'a',puntos)
 assert.equal(llamadas,1)
 await assert.rejects(registrarTramo({rpc:async()=>({error:new Error('timeout')})},'a',puntos),/timeout/)
})
test('GPS conserva compatibilidad antes de instalar la migración',async()=>{
 let consultas=0
 const q={select(){return q},ilike(){return q},eq(){return q},data:[]}
 const db={rpc:async()=>{consultas++;return {error:{code:'PGRST202'}}},from:()=>q}
 await registrarTramo(db,'a',[])
 await registrarTramo(db,'a',[])
 assert.equal(consultas,1)
})
test('la entrega más cercana acelera el GPS sin enviar ruido ni repetir puntos quietos',()=>{
  const destino=m=>({latitud:-28+m/111320,longitud:-65})
  const espera=(...metros)=>intervaloViaje(-28,-65,metros.map(destino))
  assert.deepEqual([espera(),espera(501),espera(499),espera(151),espera(600,149)],[45000,5000,3000,3000,2000])
  assert.equal(intervaloViaje(-28,-65,[null]),5000)
  const p={lat:-28,lng:-65,cuando:0}
  for(const ms of [2000,3000,5000]){
    assert.equal(enviarPosicion(p,destino(8).latitud,-65,ms-1,ms),false)
    assert.equal(enviarPosicion(p,destino(8).latitud,-65,ms,ms),true)
    assert.equal(enviarPosicion(p,destino(2).latitud,-65,44000,ms),false)
    assert.equal(enviarPosicion(p,p.lat,p.lng,45000,ms),true)
  }
  assert.equal(enviarPosicion(p,destino(300).latitud,-65,30000,espera()),false)
})

test('seguimiento con canal saludable baja el respaldo a 30 o 45 segundos',()=>{
 const ahora=100000
 assert.equal(esperaSeguimiento('en_camino',true,true,0,ahora-5000,ahora),30000)
 assert.equal(esperaSeguimiento('en_camino',false,true,0,ahora-5000,ahora),45000)
 assert.equal(esperaSeguimiento('en_camino',true,true,0,ahora-30000,ahora),10000)
 assert.equal(esperaSeguimiento('en_camino',true,true,0,0,ahora),10000)
 assert.equal(esperaSeguimiento('en_camino',true,false,0,ahora-1000,ahora),5000)
 assert.equal(esperaSeguimiento('en_camino',false,false,0,ahora-1000,ahora),10000)
 assert.equal(esperaSeguimiento('entregado',true,true,0,ahora,ahora),0)
 assert.equal(esperaSeguimiento('en_camino',true,true,2,ahora,ahora),20000)
})
