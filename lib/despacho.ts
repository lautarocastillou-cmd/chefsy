import type { Pedido } from '../tipos/index'
type Punto={latitud:number;longitud:number}
export type Repartidor={id:string;nombre:string;gps_activo:boolean;gps_activo_db?:boolean;lat:number|null;lng:number|null;updated_at:string|null;speed?:number|null;bateria?:number|null}
export const limites={asignar:5,salir:10,senal:90,detenido:5,bateria:15,demora:10,coordenadas:1,pago:1,sonido:0}
export type Limites=typeof limites
export function validarLimites(l:Limites){
  return !!l && Object.entries(limites).every(([k])=>{
    const n=l[k as keyof Limites]
    return Number.isInteger(n)&&n>=0&&n<=(['pago','sonido','coordenadas'].includes(k)?1:k==='bateria'?100:1440)
  })
}
export function cobro(p:Pedido){
  const mixto=p.metodoPago==='mixto'
  const efectivo=mixto?Number(p.montoEfectivo||0):p.metodoPago==='efectivo'?p.total:0
  const transferencia=mixto?Number(p.montoTransferencia||0):p.metodoPago==='transferencia'?p.total:0
  const tarjeta=mixto?Number(p.montoTarjeta||0):p.metodoPago==='tarjeta'?p.total:0
  const revisar=[efectivo,transferencia,tarjeta].some(x=>!Number.isFinite(x)||x<0) ||
    (mixto && Math.abs(efectivo+transferencia+tarjeta-p.total)>0.01) ||
    (transferencia>0&&!p.pago_confirmado) || p.metodoPago==='sin_especificar' || (p.metodoPago==='puntos'&&p.total>0)
  const saldo=efectivo+tarjeta
  return {efectivo,transferencia,tarjeta,revisar,saldo,
    titulo:revisar?'Verificar pago':!saldo?'Pagado · No cobrar':transferencia?'Saldo pendiente':'Cobrar'}
}
export function km(a?:Punto|null,b?:Punto|null){
  if(!a||!b||![a.latitud,a.longitud,b.latitud,b.longitud].every(Number.isFinite))return Infinity
  return 111.32*Math.hypot(a.latitud-b.latitud,(a.longitud-b.longitud)*Math.cos(a.latitud*Math.PI/180))
}
export function minutos(t:string|undefined|null,ahora:number){
  return Math.max(0,Math.floor((ahora-Date.parse(t||''))/60000)||0)
}
export function eta(p:Pedido,local:Punto){
  const d=km(local,p.coordenadas)
  return Number.isFinite(d)?Math.ceil(4+d*4):null
}
export function colorFlota(id:string){
  return ['#047857','#2563eb','#9333ea','#c2410c','#be185d','#0e7490','#4f46e5'][Array.from(id).reduce((a,b)=>(a*31+b.charCodeAt(0))%7,0)]
}
export function flota(c:Repartidor,pedidos:Pedido[],local:Punto,ahora:number,l:Limites,quieto=0,manual=''){
  const propios=pedidos.filter(p=>p.cadete_id?.toLowerCase()===c.id.toLowerCase()&&!p.archivado)
  const ruta=propios.filter(p=>p.estado==='en_camino')
  const carga=propios.filter(p=>['listo','en_cocina'].includes(p.estado))
  const entregas=propios.filter(p=>p.estado==='entregado')
  const distancia=km(local,c.lat!=null&&c.lng!=null?{latitud:c.lat,longitud:c.lng}:null)
  const segundos=Math.max(0,(ahora-Date.parse(c.updated_at||''))/1000)
  const online=c.gps_activo && segundos<=(l.senal||180) && Number.isFinite(distancia)
  const detenido=online&&ruta.length>0&&!!l.detenido&&quieto>=l.detenido
  const regreso=entregas.some(p=>p.entregado_at&&minutos(p.entregado_at,ahora)<20)&&distancia>0.15
  const inferido=!online?(ruta.length||c.gps_activo_db||c.gps_activo?'Sin señal':'Fuera de turno'):detenido?'Detenido':ruta.length?'Repartiendo':regreso?'Regresando':carga.length&&distancia<0.15?'En el local':carga.length?'Asignado':'Disponible'
  const estado=manual&&!ruta.length&&online?manual:inferido
  return {c,ruta,carga,entregas,distancia,segundos,online,estado,detenido,manual}
}
export function sugerir(f:ReturnType<typeof flota>[],p:Pedido){
  return f.filter(x=>x.online&&!x.ruta.length&&x.estado!=='Regresando'&&x.estado!=='Fuera de turno').map(x=>{
    const cerca=Math.min(...x.carga.filter(q=>q.id!==p.id).map(q=>km(q.coordenadas,p.coordenadas)))
    return {...x,cerca,peso:x.distancia+x.carga.length*0.65+x.entregas.length*0.12-(cerca<=0.6?1:0)}
  }).sort((a,b)=>a.peso-b.peso)[0]
}
export function alertasPedido(p:Pedido,l:Limites,ahora:number,local:Punto){
  const avisos:string[]=[]
  const espera=minutos(p.listo_at,ahora)
  if(p.estado==='listo'){
    if(l.salir&&espera>=l.salir)avisos.push('Sin salir · '+espera+' min')
    else if(!p.cadete_id&&l.asignar&&espera>=l.asignar)avisos.push('Sin asignar · '+espera+' min')
    if(l.pago&&cobro(p).revisar)avisos.push('Verificar pago')
  }
  const estimado=eta(p,local)
  if(l.coordenadas&&estimado===null)avisos.push('Sin ubicación')
  if(p.estado==='en_camino'&&estimado&&l.demora&&minutos(p.en_camino_at,ahora)>=estimado+l.demora)avisos.push('Entrega demorada')
  return avisos
}
export function liquidacion(pedidos:Pedido[],base:number,extras:number,adelanto:number){
  const viajes=pedidos.reduce((s,p)=>s+Number(p.costoEnvio||0),0)
  const efectivo=pedidos.reduce((s,p)=>s+cobro(p).efectivo,0)
  const transferencias=pedidos.reduce((s,p)=>s+(p.pago_confirmado?cobro(p).transferencia:0),0)
  const total=base+viajes+extras
  return {viajes,efectivo,transferencias,total,base,extras,adelanto,pendiente:total-adelanto,cantidad:pedidos.length,verificar:pedidos.filter(p=>cobro(p).revisar).length}
}
