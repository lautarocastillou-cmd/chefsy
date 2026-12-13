import test from 'node:test'
import assert from 'node:assert/strict'
import { cambiosClub,simularClub,nuevoReto,completarClub,inicial,validarClub,detallePremio,objetivoVisible,conceptoClub,fechaValida } from '../lib/club-chefsitos.ts'

test('Premios, Configuración, Niveles y Misiones con reglas vacías o parciales',()=>{
  for (const reglas of [null, {}, {activo:false}, {premios:null,opciones:null,niveles:null,misiones:null}]) {
    const c=completarClub(reglas)
    assert.equal(c.premios['prod-1779846391047-631'],undefined)
    assert.equal(c.opciones.tarjeta,false)
    assert.deepEqual(c.niveles.map(n=>n.desde),[0,5,15,30,50])
    assert.equal(c.misiones.producto.activa,false)
    assert.deepEqual(completarClub(c),c)
  }
})

test('una configuración parcial permite abrir las pestañas sin perder los ajustes existentes',()=>{
  assert.deepEqual(completarClub({}),inicial())
  const c=completarClub({opciones:{tarjeta:true},misiones:{retiro:{puntos:85}},niveles:[{desde:0,extra:3}]})
  assert.equal(c.opciones.tarjeta,true)
  assert.equal(c.misiones.retiro.puntos,85)
  assert.equal(c.niveles[0].extra,3)
  assert.equal(c.niveles.length,5)
  assert.equal(validarClub(c),'')
})

test('el club y cada módulo empiezan apagados y las configuraciones son independientes',()=>{
  const c=inicial()
  assert.equal(validarClub(c),'')
  assert.equal(c.activo,false)
  assert.ok(Object.values(c.opciones).every(v=>!v))
  assert.ok(Object.values(c.misiones).every(v=>!v.activa))
  c.niveles[1].desde=7
  assert.equal(inicial().niveles[1].desde,5)
})

test('ninguna combinación permite un QR sin tarjeta o exclusivos sin niveles',()=>{
  for (const k of ['qr','exclusivos']) {
    const c=inicial()
    c.opciones[k]=true
    assert.ok(validarClub(c))
  }
})

test('rechaza niveles duplicados, porcentajes excesivos y presupuestos insuficientes',()=>{
  for (const modificar of [
    c=>c.niveles[2].desde=5,c=>c.niveles[1].extra=101,c=>c.misiones.primera.tope=99,
    c=>c.misiones.mes.meta=0,c=>c.misiones.producto.activa=true,c=>c.misiones.retiro.puntos=-1,
    c=>c.misiones.mes.desde='2026-02-29',c=>c.premios.x={minimo:8,hasta:'',costo:0},
    c=>c.margen=101,c=>c.valor=3.2,c=>c.opciones.qr='true',c=>c.misiones.mes={...c.misiones.mes,desde:'2026-06-01',hasta:'2026-05-01'},
  ]) {
    const c=inicial()
    modificar(c)
    assert.ok(validarClub(c))
  }
  assert.ok(fechaValida('2000-02-29'))
})

test('el límite incluye el último día y respeta el nivel exacto',()=>{
  const p={hoy:'2026-12-13',opciones:{exclusivos:true,limitados:true},nivel:2,premios:{a:{minimo:2,hasta:'2026-12-13'}}}
  assert.equal(detallePremio(p,'a').vencido,false)
  assert.equal(detallePremio(p,'a').bloqueado,false)
  p.nivel=1
  p.hoy='2026-12-14'
  assert.equal(detallePremio(p,'a').bloqueado,true)
  assert.equal(detallePremio(p,'a').vencido,true)
  p.opciones={}
  assert.deepEqual(detallePremio(p,'a'),{minimo:0,hasta:'',vencido:false,bloqueado:false})
})

test('objetivo personal usa puntos base, acota el porcentaje y respeta pausas',()=>{
  const perfil={opciones:{objetivos:true},objetivo:'a',cadaPesos:20}
  const premio={id:'a',disponible:true,precioPuntos:1500}
  assert.deepEqual(objetivoVisible(perfil,[premio],1250,true),{premio,faltan:250,pesos:5000,porcentaje:83})
  assert.equal(objetivoVisible(perfil,[premio],2000,true).porcentaje,100)
  assert.equal(objetivoVisible(perfil,[premio],-20,true).porcentaje,0)
  assert.equal(objetivoVisible(perfil,[premio],1250,false),null)
  assert.equal(objetivoVisible(perfil,[{...premio,disponible:false}],1250,true),null)
  assert.equal(objetivoVisible(null,[premio],1250,true),null)
})

test('el historial distingue la acreditación de su reversión',()=>{
  assert.equal(conceptoClub('club_nivel'),'Beneficio de nivel')
  assert.equal(conceptoClub('reversa_club_mes'),'Reversión · Compras este mes')
  assert.equal(conceptoClub('pedido'),'pedido')
})

test('las campañas arrancan pausadas y no pueden duplicar identidad ni exceder el presupuesto',()=>{
 const c=inicial()
 const r=nuevoReto('10000000-0000-4000-8000-000000000000')
 assert.equal(c.avanzados||c.temporadas||c.reglasPremios||r.activa,false)
 c.retos=[r]
 assert.equal(validarClub(c),'')
 for (const cambio of [{activa:true},{presupuesto:1},{dia:8},{inicio:'24:00'},{temporada:'Verano'},{condicion:'producto'},{publico:'otro'},{meta:-1},{multiplicador:6}]) {
   assert.ok(validarClub({...c,retos:[{...r,...cambio}]}))
 }
 assert.ok(validarClub({...c,retos:[r,r]}))
 assert.equal(validarClub({...c,retos:[{...r,activa:true,desde:'2026-12-01',hasta:'2027-01-01',temporada:'Verano'}]}),'')
})
test('los premios conservan sus límites y rechazan fechas invertidas',()=>{
 const c=inicial()
 const p={desde:'2026-12-01',hasta:'2026-12-20',espera:3,limite:1,minimo:1,costo:500}
 c.premios={p}
 assert.deepEqual(completarClub(c).premios.p,p)
 assert.equal(validarClub(c),'')
 for (const cambio of [{espera:-1},{limite:1.5},{desde:'2027-01-01'}]) assert.ok(validarClub({...c,premios:{p:{...p,...cambio}}}))
})

test('el simulador excluye bonos agotados y admite el último cupo exacto',()=>{
 const c=inicial()
 const r={...nuevoReto('ejemplo'),cupo:2,minimo:100,presupuesto:600}
 c.retos=[r]
 const sim=(total,cantidad,puntos)=>simularClub(c,total,20,1,['reto_ejemplo'],[{tipo:'reto_ejemplo',cantidad,puntos}])
 assert.equal(sim(200,1,300).suma,311)
 assert.equal(sim(200,1,301).suma,11)
 assert.equal(sim(200,2,200).suma,11)
 assert.equal(sim(80,0,0).suma,4)
 assert.equal(sim(19,0,0).suma,0)
 assert.equal(simularClub(c,200,20,1,['martes'],[]).suma,21)
})
test('los cambios se resumen por área y se limpian al deshacer',()=>{
 const c=inicial(),d=completarClub(c)
 assert.deepEqual(cambiosClub(c,d),[])
 d.niveles[1].extra++
 assert.deepEqual(cambiosClub(c,d),['Niveles'])
 d.niveles[1].extra--
 assert.deepEqual(cambiosClub(c,d),[])
})
