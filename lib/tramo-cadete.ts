import type { SupabaseClient } from '@supabase/supabase-js'

type Punto={lat:number;lng:number;t:string;speed?:number|null}
let reintentarDesde=0

export async function registrarTramo(db:SupabaseClient,cadete:string,puntos:Punto[]){
  if(Date.now()>=reintentarDesde){
    const {error}=await db.rpc('agregar_tramo_cadete',{p_cadete:cadete,p_puntos:puntos})
    if(!error) return
    // Los errores de red podrían corresponder a operaciones ya confirmadas.
    if(!['PGRST202','42883'].includes(error.code)) throw error
    reintentarDesde=Date.now()+600_000
  }
  const {data,error}=await db.from('pedidos').select('id,cadete_id,ruta_historial')
    .ilike('cadete_id',cadete).eq('estado','en_camino').eq('archivado',false)
  if(error) throw error
  for(const pedido of data??[]){
    // Igualdad exacta tras ilike y misma asignación al escribir el respaldo.
    if (pedido.cadete_id?.toLowerCase() !== cadete.toLowerCase()) continue
    const ruta:Punto[]=Array.isArray(pedido.ruta_historial)?[...pedido.ruta_historial]:[]
    const previo=ruta.length
    for(const punto of puntos){
      const ultimo=ruta.at(-1)
      if(!ultimo||Math.abs(ultimo.lat-punto.lat)>0.00003||Math.abs(ultimo.lng-punto.lng)>0.00003) ruta.push(punto)
    }
    if(ruta.length!==previo){
      const cambio=await db.from('pedidos').update({ruta_historial:ruta.slice(-500)})
        .eq('id',pedido.id).eq('cadete_id',pedido.cadete_id).eq('estado','en_camino').eq('archivado',false)
      if(cambio.error) throw cambio.error
    }
  }
}
