type Parada = {estado:string; id:string; coordenadas?:{latitud:number;longitud:number}|null}
type Moto = {id:string; gps_activo:boolean; pedidosActivos?:Parada[]; pedidoActivo?:Parada|null}

type Ordenable = Parada & {orden_entrega?:number|null; created_at?:string|null}
export function compararParadas(a:Ordenable,b:Ordenable,local:{latitud:number;longitud:number}){
  const salida=Number(b.estado==='en_camino')-Number(a.estado==='en_camino')
  if(salida)return salida
  const orden=(a.orden_entrega??Infinity)-(b.orden_entrega??Infinity)
  if(orden)return orden
  const distancia=(p:Ordenable)=>p.coordenadas?Math.hypot(
    p.coordenadas.latitud-local.latitud,
    (p.coordenadas.longitud-local.longitud)*Math.cos(local.latitud*Math.PI/180)
  ):Infinity
  const diferencia=distancia(a)-distancia(b)
  if(Math.abs(diferencia)*111.32>0.05)return diferencia
  return Date.parse(a.created_at||'')-Date.parse(b.created_at||'')||a.id.localeCompare(b.id)
}

// La cola ya viene ordenada. Si falta la ubicación del primer destino,
// saltar al siguiente daría una indicación de viaje incorrecta.
export function proximaParada<T extends Parada>(pedidos:T[]){
  const primera=pedidos.find(p=>p.estado==='en_camino')
  const c=primera?.coordenadas
  return c&&Number.isFinite(c.latitud)&&Number.isFinite(c.longitud)?primera:null
}

export function motoEnFoco(cadetes:Moto[],foco?:string|null){
  if(foco)return foco
  const activas=cadetes.filter(c=>c.gps_activo&&proximaParada(c.pedidosActivos?.length?c.pedidosActivos:c.pedidoActivo?[c.pedidoActivo]:[]))
  return activas.length===1?activas[0].id:null
}

export function esTramoPropio(p:{estado:string;paradas_previas?:number;es_proxima_entrega?:boolean;cadete_gps_activo?:boolean}){
  return p.estado==='en_camino'&&p.cadete_gps_activo!==false&&p.es_proxima_entrega===true&&(p.paradas_previas??0)===0
}
