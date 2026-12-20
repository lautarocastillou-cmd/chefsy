import test from 'node:test'
import assert from 'node:assert/strict'
import {esperaRastreo,esperaSeguimiento,enviarPosicion,unirConsultas,intervaloViaje,umbralesSaludGps,saludGps,intervaloEsperadoGps,detectarMovimiento,vencimientoRespaldo} from '../lib/consumo.ts'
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

test('5.1: vencimiento del respaldo medido con reloj monotónico', () => {
 const ahora = 500_000
 assert.equal(vencimientoRespaldo(ahora - 5_000, ahora, 5000), 10_000)
 assert.equal(vencimientoRespaldo(ahora - 15_000, ahora, 5000), 0)
 assert.equal(vencimientoRespaldo(ahora - 20_000, ahora, 5000, true), 30_000)
 assert.equal(vencimientoRespaldo(NaN, ahora, 5000), 0)
 // El cambio de hora del dispositivo no participa: sólo cuenta la distancia local.
 const base = 1000
 assert.equal(vencimientoRespaldo(base, base + 10_000, 2500), 0)
})

test('bloque 5: los umbrales de salud siguen la cadencia esperada del GPS',()=>{
 assert.deepEqual(umbralesSaludGps(2500),{advertenciaMs:7000,respaldoMs:10000})
 assert.deepEqual(umbralesSaludGps(5000),{advertenciaMs:11000,respaldoMs:15000})
 assert.deepEqual(umbralesSaludGps(8000),{advertenciaMs:17000,respaldoMs:24000})
 assert.deepEqual(umbralesSaludGps(15000),{advertenciaMs:30000,respaldoMs:40000})
 // Detenido: el emisor espacía los envíos, el silencio no es pérdida.
 const detenido5=umbralesSaludGps(5000,true)
 assert.ok(detenido5.advertenciaMs>11000 && detenido5.respaldoMs>=50000, JSON.stringify(detenido5))
 const detenidoRapido=umbralesSaludGps(2500,true)
 assert.ok(detenidoRapido.respaldoMs>=45000, JSON.stringify(detenidoRapido))
})

test('bloque 5: salud por edad contra umbrales adaptativos',()=>{
 const ahora=200000
 assert.equal(saludGps(0,ahora,5000),'sin-datos')
 assert.equal(saludGps(ahora-11000,ahora,5000),'reciente')
 assert.equal(saludGps(ahora-11001,ahora,5000),'atrasado')
 assert.equal(saludGps(ahora-15000,ahora,5000),'atrasado')
 assert.equal(saludGps(ahora-15001,ahora,5000),'perdido')
 // Con cadencia de emergencia de 15 s, 20 s de edad todavía es reciente.
 assert.equal(saludGps(ahora-20000,ahora,15000),'reciente')
 assert.equal(saludGps(ahora-35000,ahora,15000),'atrasado')
 // Detenido a cadencia 5 s: 20 s de silencio no degrada.
 assert.equal(saludGps(ahora-20000,ahora,5000,true),'reciente')
 assert.equal(saludGps(ahora-90000,ahora,5000,true),'perdido')
})

test('bloque 5: el canal GPS caído baja el respaldo aunque el canal del pedido viva',()=>{
 const ahora=200000
 const fresco=ahora-1000
 // Canal de cambios conectado, canal GPS caído: respaldo rápido, no 30 s.
 assert.equal(esperaSeguimiento('en_camino',true,true,0,fresco,ahora,{canalGpsConectado:false}),5000)
 assert.equal(esperaSeguimiento('en_camino',false,true,0,fresco,ahora,{canalGpsConectado:false}),10000)
 // Cadencia de emergencia: a los 20 s la señal sigue reciente.
 assert.equal(esperaSeguimiento('en_camino',true,true,0,ahora-20000,ahora,{intervaloEsperadoMs:15000,canalGpsConectado:true}),30000)
 assert.equal(esperaSeguimiento('en_camino',false,true,0,ahora-45000,ahora,{intervaloEsperadoMs:15000,canalGpsConectado:true}),10000)
 // Detenido: 20 s de silencio a cadencia 5 s no dispara el respaldo de 10 s.
 assert.equal(esperaSeguimiento('en_camino',true,true,0,ahora-20000,ahora,{intervaloEsperadoMs:5000,canalGpsConectado:true,detenido:true}),30000)
 assert.equal(esperaSeguimiento('en_camino',true,true,0,ahora-30000,ahora,{intervaloEsperadoMs:5000,canalGpsConectado:true,detenido:true}),10000)
})

test('bloque 5: la cadencia esperada se toma del punto o se infiere de las muestras',()=>{
 assert.equal(intervaloEsperadoGps(15000,[2500,2500]),15000,'manda lo declarado por el servidor')
 assert.equal(intervaloEsperadoGps(null,[2500,5000,2500]),2500,'mediana de las diferencias')
 assert.equal(intervaloEsperadoGps(undefined,[500,999999]),5000,'sin muestra válida vuelve al defecto')
 assert.equal(intervaloEsperadoGps(50,[8000]),8000,'declarado fuera de rango no manda')
 assert.equal(intervaloEsperadoGps(null,[]),5000)
})

test('bloque 5: movimiento confirmado, detenido y desconocido se distinguen',()=>{
 const en=(metrosExtra,velocidad)=>({latitud:-28+metrosExtra/111320,longitud:-65,velocidad})
 assert.equal(detectarMovimiento(null,en(0,5)),true)
 assert.equal(detectarMovimiento(null,en(0,0)),false)
 assert.equal(detectarMovimiento(null,en(0,null)),null)
 assert.equal(detectarMovimiento(en(0,null),en(100,null)),true,'un desplazamiento claro manda sin velocidad')
 assert.equal(detectarMovimiento(en(0,null),en(5,null)),false,'jitter de reposo es detención')
 assert.equal(detectarMovimiento(en(0,null),en(18,null)),null,'zona gris sin velocidad')
 assert.equal(detectarMovimiento(en(0,0),en(3,0)),false,'semáforo: quieto y sin velocidad')
 assert.equal(detectarMovimiento(en(0,3),en(20,3)),true)
})
