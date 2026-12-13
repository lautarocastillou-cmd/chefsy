import test from 'node:test'
import assert from 'node:assert/strict'
import { inicial,validarClub,detallePremio,objetivoVisible,conceptoClub,fechaValida } from '../lib/club-chefsitos.ts'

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
