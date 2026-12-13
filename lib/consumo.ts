/** Milisegundos. Broadcast acelera los cambios de estado, el reloj recupera señales perdidas. */
export function esperaRastreo(estado:string, proxima:boolean, conectado:boolean, fallos=0) {
  if (estado==='entregado'||estado==='cancelado') return 0
  if (fallos) return Math.min(90_000, 5_000 * 2 ** Math.min(fallos,5))
  if (estado==='en_camino') return proxima?5_000:10_000
  if (!conectado) return 20_000
  return estado==='nuevo'?90_000:estado==='en_cocina'?60_000:30_000
}

export function enviarPosicion(prev:{lat:number;lng:number;cuando:number}|null,lat:number,lng:number,ahora:number, intervalo=8000) {
  if (!prev) return true
  const lapso=ahora-prev.cuando
  if (lapso>=45_000) return true
  if (lapso<intervalo) return false
  const distancia=111_320*Math.hypot(lat-prev.lat,(lng-prev.lng)*Math.cos(lat*Math.PI/180))
  return distancia >= (intervalo<=5000 ? 5 : 15)
}

/** Solo comparte trabajo en curso, nunca conserva resultados ni errores. */
export function unirConsultas<T>() {
  const pendientes=new Map<string,Promise<T>>()
  return (clave:string,cargar:()=>Promise<T>)=>{
    const previa=pendientes.get(clave)
    if (previa) return previa
    const tarea=Promise.resolve().then(cargar).finally(()=>pendientes.delete(clave))
    pendientes.set(clave,tarea)
    return tarea
  }
}
export function intervaloViaje(lat:number,lng:number,destinos:Array<{latitud:number;longitud:number}|null>) {
  if (!destinos.length) return 45000
  let metros=Infinity
  for(const destino of destinos) {
    if(!destino || !Number.isFinite(destino.latitud)||!Number.isFinite(destino.longitud)) continue
    metros=Math.min(metros,111320*Math.hypot(lat-destino.latitud,(lng-destino.longitud)*Math.cos(lat*Math.PI/180)))
  }
  return metros<=150?2000:metros<=500?3000:5000
}

