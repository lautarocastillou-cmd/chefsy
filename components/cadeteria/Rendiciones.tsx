'use client'
import {useState,useEffect,useCallback} from 'react'
import {obtenerFechaNegocio} from '@/lib/tiempo'
import {formatearPrecio as precio} from '@/lib/utils'
import type {liquidacion} from '@/lib/despacho'
import {operar} from './Despacho'
type Saldo=ReturnType<typeof liquidacion>
type Fila={id:string;nombre:string;actual:Saldo;version:string;pendientes:number;cierre:null|{operador:string;instante:string;resumen:Saldo&{version:string}}}
type Evento={id:number;operador:string;instante:string;accion:string;detalle:{cadete?:string;motivo?:string;pedidos?:{id:string;anterior?:string}[];fecha?:string;turno?:string;anterior?:Saldo}}
const control='border rounded-xl px-3 py-2 bg-white dark:bg-slate-900'
export default function Rendiciones(){
 const [fecha,fechaDe]=useState(()=>obtenerFechaNegocio())
 const [turno,cambiar]=useState('noche')
 const [historial,ver]=useState(false)
 const [filas,mostrar]=useState<Fila[]>([])
 const [eventos,registrar]=useState<Evento[]>([])
 const [error,avisar]=useState('')
 const [cargando,cargar]=useState(true)
 const [ocupado,ocupar]=useState(false)
 const [revision,actualizar]=useState(0)
 const [adelantos,ajustar]=useState<Record<string,number>>({})
 const refrescar=useCallback(()=>actualizar(x=>x+1),[])
 useEffect(()=>{
   const ac=new AbortController()
   cargar(true);mostrar([]);registrar([]);avisar('');ajustar({})
   fetch('/api/admin/despacho?'+(historial?'historial=1':new URLSearchParams({fecha,turno})),{cache:'no-store',signal:ac.signal})
   .then(async r=>{
     const data=await r.json()
     if(!r.ok)throw Error(data.error)
     if(!ac.signal.aborted){if(historial)registrar(data);else mostrar(data)}
   }).catch(e=>{if(!ac.signal.aborted)avisar(e.message)}).finally(()=>{if(!ac.signal.aborted)cargar(false)})
   return ()=>ac.abort()
 },[fecha,turno,historial,revision])
 async function guardar(f:Fila){
   const motivo=f.cierre?prompt('Motivo de la reapertura'):''
   if(f.cierre&&!motivo?.trim())return
   const adelanto=adelantos[f.id]||0
   if(!f.cierre&&!confirm('Confirmar rendición de '+f.nombre+' · efectivo a rendir '+precio(f.actual.efectivo)+' · pago pendiente '+precio(f.actual.total-adelanto)+' · No genera movimientos de caja.'))return
   ocupar(true)
   try{await operar({accion:f.cierre?'reabrir':'cerrar',fecha,turno,version:f.version,cadete:f.id,adelanto,motivo});refrescar()}
   catch(e){avisar(e instanceof Error?e.message:'Revisá el historial.')}
   finally{ocupar(false)}
 }
 return <section className="flex-1 overflow-y-auto p-4 sm:p-7">
  <div className="max-w-6xl mx-auto space-y-4">
    <h2 style={{fontFamily:'var(--font-anton)'}} className="text-3xl uppercase">Rendiciones de reparto</h2>
    <p className="text-sm">Control interno por cadete y turno. Los adelantos se informan manualmente. El cierre de caja y los pagos se gestionan en <a className="underline" href="/cierre">Cierre</a>.</p>
    <fieldset disabled={ocupado} className="flex flex-wrap gap-2">
      {!historial&&<><input className={control} aria-label="Fecha" type="date" value={fecha} onChange={e=>fechaDe(e.target.value)}/>
      <select className={control} aria-label="Turno" value={turno} onChange={e=>cambiar(e.target.value)}><option value="noche">Noche</option><option value="mediodia">Mediodía</option></select></>}
      <button className={control} onClick={()=>ver(!historial)}>{historial?'Volver al turno':'Historial · últimas 50 acciones'}</button>
      <button className={control} onClick={refrescar}>Actualizar</button>
    </fieldset>
    {error?<p role="alert" className="text-orange-600">{error}</p>:cargando?<p>Calculando…</p>:!(historial?eventos:filas).length?<p>Sin movimientos.</p>:null}
    {historial?eventos.map(e=><div key={e.id} className={control}>
      <b>{e.operador} · {e.accion}</b> {e.detalle.cadete} · {new Date(e.instante).toLocaleString('es-AR')}
      <div className="text-sm">{e.detalle.fecha} {e.detalle.turno} {e.detalle.motivo} {e.detalle.anterior&&' · Anterior '+precio(e.detalle.anterior.pendiente)} {e.detalle.pedidos?.map(p=>p.id+' ('+(p.anterior||'libre')+')').join(', ')}</div>
    </div>):<div className="grid md:grid-cols-2 gap-4">{filas.map(f=>{
      const s=f.cierre?.resumen??f.actual
      const adelanto=f.cierre?s.adelanto:adelantos[f.id]||0
      return <article key={f.id} className="rounded-2xl bg-white dark:bg-slate-900 shadow-sm p-5 space-y-3">
        <h3 className="font-extrabold text-xl">{f.nombre} · {s.cantidad} entregas</h3>
        {Object.entries({'Efectivo a rendir':s.efectivo,'Transferencias confirmadas':s.transferencias,'Base':s.base,'Envíos':s.viajes,'Extras':s.extras,'Total ganado':s.total}).map(([k,v])=><div key={k} className="flex justify-between">{k}<b>{precio(v)}</b></div>)}
        <label className="flex justify-between items-center">Adelantos ya pagados<input type="number" min={0} max={s.total} className={control+' w-32'} disabled={!!f.cierre} value={adelanto} onChange={e=>ajustar({...adelantos,[f.id]:Number(e.target.value)})}/></label>
        <div className="bg-emerald-100 text-emerald-950 rounded-xl p-3 font-black">A pagar al cadete · {precio(s.total-adelanto)}</div>
        {f.cierre?<p>Cerró {f.cierre.operador} · {new Date(f.cierre.instante).toLocaleString('es-AR')} {s!==f.actual&&f.cierre.resumen.version!==f.version?'· Los pedidos cambiaron. Revisá la rendición.':''}</p>:<p>{f.pendientes} pendientes · {s.verificar} pagos a verificar</p>}
        <button disabled={ocupado||cargando||!!error||(!f.cierre&&!!(f.pendientes||s.verificar||adelanto<0||adelanto>s.total))} className="rounded-xl px-4 py-3 bg-slate-800 text-white disabled:opacity-40" onClick={()=>guardar(f)}>{f.cierre?'Reabrir con motivo':'Cerrar rendición'}</button>
      </article>
    })}</div>}
  </div>
 </section>
}
