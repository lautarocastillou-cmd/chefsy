'use client'
import { useMemo,useRef,useState,useEffect } from 'react'
import type { Pedido } from '@/tipos'
import { CARTO_ATTRIBUTION,CARTO_VOYAGER_URL,UBICACION_LOCAL } from '@/lib/ubicacion'
import {BARRIOS_CATAMARCA} from '@/lib/geo/catamarca'
import { eta,km } from '@/lib/despacho'
import {formatearPrecio} from '@/lib/utils'
import 'leaflet/dist/leaflet.css'

type Zona={lat:number;lng:number;cantidad:number;minutos:number;medidos:number}
function intervalo(inicio?:string|null,fin?:string|null){
 const m=(Date.parse(fin||'')-Date.parse(inicio||''))/60000
 return m>=0&&m<1440?m:null
}
function media(a:number[]){
 return a.length?(a.reduce((s,v)=>s+v,0)/a.length).toFixed(1)+' min':'—'
}
function calcular(pedidos:Pedido[]){
 const zonas=new Map<string,Zona>()
 const barrios=new Map<string,number[]>()
 const horas=Array<number>(24).fill(0)
 const esperas:number[]=[],tiempos:number[]=[],puntuales:number[]=[]
 const salidas=new Set<string>()
 let viajes=0,envios=0,cantidad=0
 for(const p of pedidos){
   if(p.es_prueba||p.estado==='cancelado')continue
   const fecha=Date.parse(p.created_at||'')
   if(Number.isFinite(fecha))horas[new Date(fecha-10800000).getUTCHours()]++
   if(p.estado!=='entregado')continue
   cantidad++
   envios+=Number(p.costoEnvio||0)
   const espera=intervalo(p.listo_at,p.en_camino_at)
   if(espera!==null)esperas.push(espera)
   const t=intervalo(p.en_camino_at,p.entregado_at)
   if(t!==null){
     tiempos.push(t)
     const estimado=eta(p,UBICACION_LOCAL)
     if(estimado!==null)puntuales.push(Number(t<=estimado))
   }
   if(p.cadete_id&&p.en_camino_at){
     salidas.add(p.cadete_id+'-'+p.en_camino_at)
     viajes++
   }
   if(!p.coordenadas||eta(p,UBICACION_LOCAL)===null)continue
   if(t!==null){
     let mejor=0.85,nombre='Sin referencia cercana'
     for(const b of BARRIOS_CATAMARCA){
       const d=km(p.coordenadas,{latitud:b.centroide.lat,longitud:b.centroide.lng})
       if(d<mejor){mejor=d;nombre=b.nombre}
     }
     const lista=barrios.get(nombre)??[]
     lista.push(t)
     barrios.set(nombre,lista)
   }
   const lat=Math.round(p.coordenadas.latitud*200)/200,lng=Math.round(p.coordenadas.longitud*200)/200
   const key=lat+','+lng
   const zona=zonas.get(key)||{lat,lng,cantidad:0,minutos:0,medidos:0}
   zona.cantidad++
   if(t!==null){zona.medidos++;zona.minutos+=t}
   zonas.set(key,zona)
 }
 return {barrios,zonas:[...zonas.values()].sort((a,b)=>b.cantidad-a.cantidad),horas,
  indicadores:{'Listo a salida':media(esperas),'Salida a entrega':media(tiempos),
    'Dentro del estimado':puntuales.length?Math.round(puntuales.reduce((a,b)=>a+b,0)*100/puntuales.length)+'%':'—',
    'Envío medio':cantidad?formatearPrecio(envios/cantidad):'—',
    'Pedidos por salida':salidas.size?(viajes/salidas.size).toFixed(2):'—'}}
}
export default function Demanda({pedidos,km}:{pedidos:Pedido[];km:number}){
 const {barrios,zonas,horas,indicadores}=useMemo(()=>calcular(pedidos),[pedidos])
 const [visible,abrir]=useState(false)
 const contenedor=useRef<HTMLDivElement>(null)
 const pico=Math.max(...horas)
 const entregas=pedidos.filter(p=>p.estado==='entregado'&&!p.es_prueba).length
 useEffect(()=>{
   if(!visible||!contenedor.current||!zonas.length)return
   const L:typeof import('leaflet')=require('leaflet')
   const mapa=L.map(contenedor.current,{scrollWheelZoom:false})
   L.tileLayer(CARTO_VOYAGER_URL,{attribution:CARTO_ATTRIBUTION,maxZoom:18}).addTo(mapa)
   zonas.forEach((z,i)=>{
     const ratio=z.cantidad/zonas[0].cantidad
     const tiempo=z.medidos?' · '+(z.minutos/z.medidos).toFixed(1)+' min':''
     L.circle([z.lat,z.lng],{radius:280,stroke:false,fillColor:ratio>0.7?'#be123c':ratio>0.35?'#ea580c':'#0891b2',fillOpacity:0.32+ratio*0.45})
       .bindTooltip('Zona '+(i+1)+' · '+z.cantidad+' entregas'+tiempo).addTo(mapa)
   })
   mapa.fitBounds(zonas.map(z=>[z.lat,z.lng] as [number,number]),{padding:[30,30],maxZoom:14})
   return ()=>{mapa.remove()}
 },[zonas,visible])
 return <section className="rounded-2xl bg-[#101c26] text-white p-5 space-y-4">
   <h3 className="uppercase text-2xl" style={{fontFamily:'var(--font-anton)'}}>Ritmo del turno</h3>
   <div className="grid grid-cols-2 md:grid-cols-3 gap-3">{Object.entries({...indicadores,'Km GPS por entrega':km&&entregas?(km/entregas).toFixed(2):'—'}).map(([k,v])=><div key={k}><p className="text-xs text-slate-300">{k}</p><b className="text-xl">{v}</b></div>)}</div>
   <p className="text-xs text-slate-300">Estimación de referencia de 4 min más 4 min por km directo. Las salidas se agrupan por cadete e instante de despacho. El envío medio excluye base y extras.</p>
   {!!pico&&<><p className="font-bold">Hora pico · {horas.indexOf(pico)} h · {pico} pedidos</p>
   <div className="flex h-20 gap-1 items-end">{horas.map((_,i)=>{
     const h=(i+5)%24
     return <div key={h} className="flex-1 min-w-0 text-center" title={h+' h · '+horas[h]+' pedidos'}>
       <div className={'rounded-t '+(horas[h]===pico?'bg-amber-300':'bg-emerald-400')} style={{height:2+56*horas[h]/pico}}/>
       <div className="text-[10px] h-4">{h%3===0?h:''}</div></div>
   })}</div></>}
   {!!barrios.size&&<details className="text-sm"><summary className="cursor-pointer py-2 font-semibold">Tiempo por barrio aproximado</summary>
     <p className="text-xs text-slate-300">Referencia más cercana en un radio de 850 m. Desde la salida hasta la entrega.</p>
     {[...barrios].sort((a,b)=>b[1].length-a[1].length).map(([b,lista])=><div key={b} className="flex justify-between border-b border-white/10 py-2"><span>{b} · {lista.length}</span><b>{media(lista)}</b></div>)}
   </details>}
   {zonas.length>0&&<button className="rounded-lg px-4 py-2 bg-white/10 font-semibold" onClick={()=>abrir(!visible)}>{visible?'Ocultar':'Ver'} mapa de calor · {zonas.length} zonas</button>}
   {visible&&zonas.length>0&&<><div className="h-80 rounded-xl isolate" ref={contenedor}/><p className="text-xs">Zonas aproximadas de 500 m. Rojo indica mayor demanda. Tocá una zona para ver su demora media.</p></>}
 </section>
}
