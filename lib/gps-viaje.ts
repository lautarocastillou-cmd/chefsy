import type { SupabaseClient } from '@supabase/supabase-js'
import { guardarEnCache, obtenerDeCache, leerConCache } from './cache-servidor'
import { intervaloViaje } from './consumo'
import { canalRastreo } from './pedidos-broadcast'
import { emitirSenal } from './realtime-senal'

type Viaje = { id:string; cadete_id:string; coordenadas:{latitud:number;longitud:number}|null }
type Muestra = { latitud:number; longitud:number; t:number }

export async function prepararGps(db:SupabaseClient,id:string,lat:number,lng:number) {
  const clave='gps:viajes:'+id
  const viajes = await leerConCache<Viaje[] | null>(clave, 15, async () => {
    const {data,error}=await db.from('pedidos').select('id,cadete_id,coordenadas')
      .eq('estado','en_camino').eq('archivado',false).eq('tipoEntrega','delivery')
      .ilike('cadete_id',id)
    if(error || !data) return null
    return data.filter(v=>v.cadete_id.toLowerCase()===id)
  }, valor => valor !== null)
  if (!viajes) return {intervaloMs:5000, viajes:[]}
  return { intervaloMs:intervaloViaje(lat,lng,viajes.map(v=>v.coordenadas)), viajes }
}

export function recienteGps(id:string) {
  return obtenerDeCache<Muestra>('gps:punto:'+id)
}

export async function avisarGps(id:string,lat:number,lng:number,plan:Awaited<ReturnType<typeof prepararGps>>) {
  if(!plan.viajes.length) return
  const t=Date.now()
  const anterior=recienteGps(id)
  if(anterior && t-anterior.t<plan.intervaloMs-150) return
  guardarEnCache('gps:punto:'+id,{latitud:lat,longitud:lng,t},7)
  const [canal,...otros]=plan.viajes.map(v=>canalRastreo(v.id))
  await emitirSenal(canal,'posicion',{},otros)
}

// La lista en memoria solo decide a quién avisar. Validar la asignación
// vigente antes de entregar un punto, incluso si el emisor sigue conectado.
export async function leerGps(db:SupabaseClient,pedido:string) {
  const {data}=await db.from('pedidos').select('cadete_id')
    .eq('id',pedido).eq('estado','en_camino').eq('archivado',false).eq('tipoEntrega','delivery').maybeSingle()
  if(!data?.cadete_id) return null
  const id=String(data.cadete_id).trim().toLowerCase()
  const punto=recienteGps(id)
  if(punto) return { ...punto, cadete_id:data.cadete_id }
  const {data:fila}=await db.from('cadetes').select('lat,lng,updated_at')
    .eq('id',id).eq('gps_activo',true).maybeSingle()
  if(fila?.lat==null||fila.lng==null) return null
  return {latitud:Number(fila.lat),longitud:Number(fila.lng),t:Date.parse(fila.updated_at),cadete_id:data.cadete_id}
}
