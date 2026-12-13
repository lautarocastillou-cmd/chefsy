import {test} from 'node:test'
import assert from 'node:assert/strict'
import {cobro,alertasPedido,flota,sugerir,limites,liquidacion,validarLimites,km,eta} from '../lib/despacho.ts'
const local={latitud:-28.46,longitud:-65.77}
const ahora=Date.parse('2026-03-01T20:00:00Z')
const hace=n=>new Date(ahora-n*60000).toISOString()
const base={id:'1',total:8000,costoEnvio:500,metodoPago:'transferencia',estado:'listo',listo_at:hace(6),coordenadas:local}
const cadete={id:'a',gps_activo:true,lat:local.latitud,lng:local.longitud,updated_at:hace(1)}
test('las transferencias verificadas no se cobran dos veces',()=>{
 assert.equal(cobro(base).revisar,true)
 assert.equal(cobro({...base,pago_confirmado:true}).titulo,'Pagado · No cobrar')
 assert.equal(cobro({...base,metodoPago:'efectivo',pago_confirmado:true}).saldo,8000)
})
test('división de pago solo cobra la parte restante y detecta inconsistencias',()=>{
 const p={...base,metodoPago:'mixto',montoEfectivo:3000,montoTransferencia:5000,pago_confirmado:true}
 assert.equal(cobro(p).saldo,3000)
 assert.equal(cobro(p).revisar,false)
 assert.equal(cobro({...p,montoEfectivo:2000}).revisar,true)
 assert.equal(cobro({...p,montoTarjeta:-1}).revisar,true)
})
test('el cierre separa el efectivo de lo que se paga al repartidor',()=>{
 const r=liquidacion([{...base,pago_confirmado:true},{...base,metodoPago:'efectivo'}],4000,300,1200)
 assert.equal(r.total,5300)
 assert.equal(r.efectivo,8000)
 assert.equal(r.transferencias,8000)
 assert.equal(r.pendiente,4100)
 assert.equal(r.verificar,0)
})
test('estado operativo distingue señal, ruta, turno y disponibilidad',()=>{
 const ruta={...base,cadete_id:'A',estado:'en_camino'}
 assert.equal(flota(cadete,[],local,ahora,limites).estado,'Disponible')
 assert.equal(flota(cadete,[ruta],local,ahora,limites,6).estado,'Detenido')
 assert.equal(flota({...cadete,updated_at:hace(2)},[ruta],local,ahora,limites).estado,'Sin señal')
 assert.equal(flota({...cadete,gps_activo:false},[],local,ahora,limites).estado,'Fuera de turno')
 assert.equal(flota({...cadete,lat:-28.5},[{...ruta,estado:'entregado',entregado_at:hace(4)}],local,ahora,limites).estado,'Regresando')
})
test('recomendación excluye cadetes sin señal o en reparto y agrupa destinos cercanos',()=>{
 const equipo=[cadete,{...cadete,id:'b'},{...cadete,id:'c',gps_activo:false}].map(c=>flota(c,[{...base,id:'2',cadete_id:'b'}],local,ahora,limites))
 assert.equal(sugerir(equipo,base).c.id,'b')
 assert.equal(sugerir([equipo[2]],base),undefined)
 assert.equal(sugerir([flota(cadete,[{...base,estado:'en_camino',cadete_id:'a'}],local,ahora,limites)],base),undefined)
})
test('alertas configurables no inventan una demora sin coordenadas',()=>{
 assert.equal(validarLimites(limites),true)
 assert.equal(validarLimites({...limites,bateria:110}),false)
 assert.deepEqual(alertasPedido(base,limites,ahora,local),['Sin asignar · 6 min','Verificar pago'])
 assert.deepEqual(alertasPedido(base,{...limites,asignar:0,pago:0},ahora,local),[])
 const p={...base,estado:'en_camino',en_camino_at:hace(100),coordenadas:null}
 assert.equal(eta(p,local),null)
 assert.equal(km(local,null),Infinity)
 assert.deepEqual(alertasPedido(p,limites,ahora,local),['Sin ubicación'])
})
