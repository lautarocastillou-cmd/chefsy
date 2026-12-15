'use client'
import {formatearSegundos, formatearMinutos} from '@/lib/tiempo'
import { useEffect,useState,useRef,useMemo } from 'react'
import { Bell,SlidersHorizontal,Maximize,ChevronUp,ChevronDown,X,MapPin,Truck,Check,Volume2 } from 'lucide-react'
import toast from 'react-hot-toast'
import type { Pedido } from '@/tipos'
import { alertasPedido,cobro,eta,flota,km,limites,minutos,sugerir,validarLimites,type Limites,type Repartidor } from '@/lib/despacho'
import { UBICACION_LOCAL as local } from '@/lib/ubicacion'
import { formatearPrecio } from '@/lib/utils'
import { usarAccionesTarjeta } from '@/contexto/PedidosContexto'

export async function operar(datos:Record<string,unknown>){
  const res=await fetch('/api/admin/despacho',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(datos),signal:AbortSignal.timeout(16000)})
  const json=await res.json()
  if(!res.ok)throw Error(json.error||'Revisá la conexión')
  return json
}
const etiquetas={asignar:'Sin asignar · min',salir:'Sin salir · min',senal:'Sin señal · s',detenido:'Detenido · min',bateria:'Batería · %',demora:'Demora extra · min',coordenadas:'Sin ubicación',pago:'Verificar pago',sonido:'Sonido de alertas'}
const boton='rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-2 font-bold text-sm disabled:opacity-50 hover:bg-slate-100 dark:hover:bg-slate-800'
const titulo={fontFamily:'var(--font-anton), sans-serif'}
function sonar(){
  if(!window.AudioContext)return
  const ctx=new AudioContext()
  const osc=ctx.createOscillator(),gain=ctx.createGain()
  gain.gain.value=0.055
  osc.frequency.value=740
  osc.connect(gain).connect(ctx.destination)
  osc.start()
  osc.stop(ctx.currentTime+0.16)
  osc.onended=()=>void ctx.close()
}
export function useOperaciones(cadetes:Repartidor[],pedidos:Pedido[]){
  const [ahora,reloj]=useState(Date.now)
  const [reglas,ajustar]=useState(limites)
  const [error,setError]=useState('')
  const [estados,corregir]=useState<Record<string,string>>({})
  const [quietos,setQuietos]=useState<Record<string,{t:number;latitud:number;longitud:number}>>({})
  useEffect(()=>{
    const timer=setInterval(()=>{if(!document.hidden)reloj(Date.now())},15000)
    fetch('/api/admin/despacho',{cache:'no-store'}).then(r=>r.json()).then(d=>{
      if(validarLimites(d))ajustar(d)
      else setError(d.error||'Ajustes no disponibles')
    }).catch(()=>setError('Sin conexión a los ajustes'))
    return ()=>clearInterval(timer)
  },[])
  const porCadete = useMemo(() => {
    const grupos = new Map<string, Pedido[]>()
    for (const pedido of pedidos) {
      const id = pedido.cadete_id?.toLowerCase()
      if (!id || pedido.archivado) continue
      const grupo = grupos.get(id)
      if (grupo) grupo.push(pedido)
      else grupos.set(id, [pedido])
    }
    return grupos
  }, [pedidos])
  useEffect(()=>{
    setQuietos(prev=>{
      const nuevos:typeof prev={}
      for(const c of cadetes){
        if(!c.gps_activo||c.lat==null||c.lng==null||!porCadete.get(c.id.toLowerCase())?.some(p=>p.estado==='en_camino'))continue
        const punto={t:Date.now(),latitud:c.lat,longitud:c.lng}
        nuevos[c.id]=km(prev[c.id],punto)<0.035?prev[c.id]:punto
      }
      const ids = Object.keys(nuevos)
      return ids.length === Object.keys(prev).length && ids.every(id => nuevos[id] === prev[id]) ? prev : nuevos
    })
  },[cadetes,porCadete])
  const equipo=useMemo(()=>cadetes.map(c=>flota(c,porCadete.get(c.id.toLowerCase()) ?? [],local,ahora,reglas,(ahora-(quietos[c.id]?.t??ahora))/60000,estados[c.id])),[cadetes,porCadete,ahora,reglas,quietos,estados])
  return {equipo,ahora,reglas,ajustar,error,corregir}
}
type Props=ReturnType<typeof useOperaciones>&{pedidos:Pedido[];foco:string|null;elegir:(id:string)=>void;actualizar:()=>void;sync:string;seleccion:string[];seleccionar:(ids:string[])=>void}
export default function Despacho({equipo,corregir,ahora,reglas,ajustar,error,pedidos,foco,elegir,actualizar,sync,seleccion,seleccionar}:Props){
  const {refrescarPedidos}=usarAccionesTarjeta()
  const [abierto,abrir]=useState(false)
  const [vista,ver]=useState<'cola'|'avisos'|'ajustes'>('cola')
  const [borrador,editar]=useState(reglas)
  const [omitidos,omitir]=useState<string[]>([])
  const [silencio,silenciar]=useState(false)
  const [ocupado,esperar]=useState(false)
  const [undo,guardarUndo]=useState<{op:string;t:number}|null>(null)
  const [manual,cambiar]=useState('')
  const [arrastre,arrastrar]=useState('')
  const listos=useMemo(()=>pedidos.filter(p=>p.estado==='listo').sort((a,b)=>minutos(b.listo_at,ahora)-minutos(a.listo_at,ahora)),[pedidos,ahora])
  const lote=useMemo(()=>{
    const porId = new Map(listos.map(p=>[p.id,p]))
    return seleccion.map(id=>porId.get(id)).filter((p):p is Pedido=>!!p)
  },[seleccion,listos])
  useEffect(()=>{
    if(lote.length!==seleccion.length)seleccionar(lote.map(p=>p.id))
  },[lote,seleccion,seleccionar])
  const primero=lote.at(0)??listos[0]
  const sugerido=primero?sugerir(equipo,primero):undefined
  const destino=manual||primero?.cadete_id||sugerido?.c.id||''
  const elegido=equipo.find(x=>x.c.id===destino)
  const avisos=useMemo(()=>{
    const avisos=pedidos.flatMap(p=>alertasPedido(p,reglas,ahora,local).map(texto=>({id:p.id+'-'+texto.split(' ·')[0],texto,nombre:p.cliente,cadete:p.cadete_id,pedido:p.id})))
    for(const x of equipo){
      const agregar=(texto:string)=>avisos.push({id:x.c.id+texto.split(' ·')[0],nombre:x.c.nombre,texto,cadete:x.c.id,pedido:''})
      if(reglas.senal&&x.estado==='Sin señal')agregar('Sin señal')
      if(x.detenido)agregar('Detenido')
      if(reglas.bateria&&x.online&&x.c.bateria!=null&&x.c.bateria<=reglas.bateria)agregar('Batería baja · '+x.c.bateria+'%')
    }
    return avisos
  },[pedidos,reglas,ahora,equipo])
  const activos=useMemo(()=>avisos.filter(a=>!omitidos.includes(a.id)),[avisos,omitidos])
  const vistos=useRef<string[]>([])
  useEffect(()=>{
    if(reglas.sonido&&!silencio&&activos.some(a=>!vistos.current.includes(a.id)&&/demorada|Sin señal|Sin salir/.test(a.texto)))sonar()
    vistos.current=activos.map(a=>a.id)
  },[activos,reglas.sonido,silencio])
  const proximos=primero?listos.filter(p=>!p.cadete_id&&!seleccion.includes(p.id)&&p.id!==primero.id&&km(p.coordenadas,primero.coordenadas)<=0.65):[]
  const enfocado=equipo.find(x=>x.c.id===foco)
  const siguiente=enfocado?.ruta.slice().sort((a,b)=>(a.orden_entrega??999)-(b.orden_entrega??999))[0]
  const tramos=lote.map((p,i)=>km(i?lote[i-1]?.coordenadas:local,p.coordenadas))
  const distancia=tramos.reduce((a,b)=>a+b,0)
  function mover(de:number,a:number){
    if(de<0||a<0||a>=lote.length)return
    const ids=lote.map(p=>p.id)
    ids.splice(a,0,ids.splice(de,1)[0])
    seleccionar(ids)
  }
  async function ejecutar(accion:string){
    if(ocupado)return
    if(accion==='ajustes'&&!validarLimites(borrador))return void toast.error('Revisá los valores. Usá números enteros positivos o cero.')
    if(accion==='salir'||accion==='asignar'){
      if(!elegido||!lote.length||lote.length!==seleccion.length)return void toast.error('Revisá los pedidos seleccionados.')
      const advertencias=[!elegido.online?'Sin GPS reciente':'',elegido.ruta.length?'Ya tiene entregas en curso':'',lote.some(p=>p.cadete_id&&p.cadete_id!==destino)?'Cambia el cadete asignado':'',lote.some(p=>cobro(p).revisar)?'Verificá los pagos pendientes':''].filter(Boolean)
      if(!window.confirm([accion==='salir'?'Iniciar reparto':'Asignar sin salir',elegido.c.nombre+' · '+lote.length+' pedido(s)',...advertencias].join('\n')))return
    }
    esperar(true)
    try{
      const r=await operar({accion,limites:borrador,cadete:destino,operacion:undo?.op,pedidos:lote.map(p=>({id:p.id,anterior:p.cadete_id??null}))})
      if(accion==='ajustes'){ajustar(borrador);ver('cola')}
      else{
        guardarUndo(accion==='asignar'?{op:r.operacion,t:Date.now()}:null)
        seleccionar([]);cambiar('');refrescarPedidos();actualizar()
        if(accion==='salir')elegir(destino)
      }
      toast.success(accion==='salir'?'Reparto iniciado':'Cambios guardados')
    }catch(e){toast.error(e instanceof Error?e.message:'Revisá el historial');refrescarPedidos()}
    finally{esperar(false)}
  }
  return <>
    <div className="pointer-events-auto absolute top-0 inset-x-0 flex h-[68px] items-center bg-[#101c26] text-white px-2 md:px-5 gap-2 z-20 shadow-md">
      <div className="hidden lg:block mr-5"><div style={titulo} className="text-xl uppercase tracking-wide">Despacho</div><div className="text-xs text-emerald-300">{sync}</div></div>
      <div className="grid grid-cols-5 flex-1 text-center divide-x divide-white/15">
        {[['Libres',equipo.filter(x=>x.estado==='Disponible').length,'text-emerald-300'],['En ruta',equipo.filter(x=>x.ruta.length).length,'text-sky-300'],['Listos',listos.length,'text-amber-300'],['Demoras',avisos.filter(a=>/demorada|Sin salir/.test(a.texto)).length,'text-rose-300'],['Entregas',pedidos.filter(p=>p.estado==='entregado').length,'text-white']].map(([k,n,color])=><div key={k}><div style={titulo} className={'text-2xl '+color}>{n}</div><div className="text-[10px] sm:text-xs">{k}</div></div>)}
      </div>
      <button aria-label="Alertas" onClick={()=>{ver('avisos');abrir(true)}} className="flex gap-1 p-2 items-center rounded-xl bg-white/10"><Bell size={17}/>{activos.length}</button>
      <button className="hidden md:block p-2" title="Pantalla completa" onClick={()=>{const el=document.getElementById('central-chefsy');if(document.fullscreenElement)void document.exitFullscreen();else void el?.requestFullscreen?.()}}><Maximize size={18}/></button>
    </div>
    <aside className={'pointer-events-auto absolute z-20 inset-x-2 bottom-2 md:left-auto md:w-[320px] xl:w-[min(26%,410px)] xl:top-[80px] xl:bottom-3 rounded-2xl flex flex-col overflow-hidden shadow-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 '+(abierto?'max-h-[72%] xl:max-h-none':'max-h-14 xl:max-h-none')}>
      <div className="flex items-center px-4 min-h-14 gap-2">
        <button className="flex items-center gap-2 text-left flex-1" onClick={()=>{if(vista!=='cola'){ver('cola');abrir(true)}else abrir(!abierto)}}><Truck size={19}/><span style={titulo} className="uppercase tracking-wide text-lg">{vista==='cola'?'Por despachar · '+listos.length:'Volver a la cola'}</span></button>
        <button className="p-2" title="Configurar alertas" onClick={()=>{editar(reglas);ver('ajustes');abrir(true)}}><SlidersHorizontal size={18}/></button>
        <button aria-label="Abrir o cerrar panel" className="xl:hidden" onClick={()=>abrir(!abierto)}>{abierto?<ChevronDown/>:<ChevronUp/>}</button>
      </div>
      <div className="overflow-auto px-3 pb-4 space-y-3 text-sm">
        <div className="lg:hidden text-xs">{sync}</div>
        {error&&<p className="rounded-lg p-2 bg-amber-100 text-amber-950">{error}</p>}
        {vista==='ajustes'?<>
          <h3 className="font-bold">Alertas del equipo</h3><p>Usá 0 para desactivar. Los cambios se leen al abrir la central.</p>
          {(Object.keys(reglas) as (keyof Limites)[]).map(k=><label key={k} className="flex justify-between items-center">{etiquetas[k]}{['pago','coordenadas','sonido'].includes(k)?
            <input type="checkbox" checked={!!borrador[k]} onChange={e=>{if(k==='sonido'&&e.target.checked)sonar();editar({...borrador,[k]:Number(e.target.checked)})}}/>:
            <input className="border rounded-lg p-2 w-20" type="number" min={0} value={borrador[k]} onChange={e=>editar({...borrador,[k]:Number(e.target.value)})}/>}</label>)}
          <button className={boton} onClick={()=>editar(limites)}>Restablecer</button> <button disabled={ocupado} className={boton} onClick={()=>ejecutar('ajustes')}>Guardar</button>
        </>:vista==='avisos'?<>
          <button className={boton} onClick={()=>silenciar(!silencio)}><Volume2 className="inline" size={16}/> {silencio?'Reanudar':'Silenciar'}</button> <button className={boton} onClick={()=>omitir([])}>Restaurar</button>
          {!activos.length&&<p>Todo al día. Sin alertas pendientes.</p>}
          {activos.map(a=><div key={a.id} className="flex items-center rounded-xl bg-amber-50 text-amber-950 p-3"><button className="flex-1 text-left" onClick={()=>{if(a.cadete)elegir(a.cadete);if(listos.some(p=>p.id===a.pedido)){seleccionar([a.pedido]);ver('cola')}}}><strong>{a.nombre}</strong><br/>{a.texto}</button><button aria-label="Descartar" onClick={()=>omitir([...omitidos,a.id])}><X size={16}/></button></div>)}
        </>:<>
          {enfocado&&<div className="bg-slate-100 dark:bg-slate-800 rounded-xl p-3"><strong>{enfocado.c.nombre} · {enfocado.estado}</strong><div>{enfocado.c.bateria??'—'}% batería · {Number.isFinite(enfocado.segundos)?formatearSegundos(enfocado.segundos):'sin GPS'}</div>{siguiente&&<div>Próxima · {siguiente.cliente} {enfocado.online&&siguiente.coordenadas?' · ~'+formatearMinutos(Math.ceil(3+4*km({latitud:enfocado.c.lat!,longitud:enfocado.c.lng!},siguiente.coordenadas))):''}</div>}</div>}
          {enfocado?.online&&!enfocado.ruta.length&&<label className="block text-xs">Disponibilidad en esta pantalla
            <select className="block w-full p-2 border rounded-xl dark:bg-slate-900 text-sm" value={enfocado.manual} onChange={e=>{const valor=e.target.value;corregir(prev=>({...prev,[enfocado.c.id]:valor}))}}>
              <option value="">Automática</option>
              {['Disponible','Regresando','En el local','Fuera de turno'].map(k=><option key={k}>{k}</option>)}
            </select>
          </label>}
          {undo&&ahora-undo.t<300000&&<button className={boton} disabled={ocupado} onClick={()=>ejecutar('deshacer')}>Deshacer última asignación</button>}
          {!listos.length&&<div className="py-6 text-center"><Check className="mx-auto text-emerald-500"/>Sin pedidos listos para salir</div>}
          {listos.map(p=><button key={p.id} aria-pressed={seleccion.includes(p.id)} onClick={()=>{seleccionar(seleccion.includes(p.id)?seleccion.filter(x=>x!==p.id):[...seleccion,p.id].slice(0,12));abrir(true)}} className={'block text-left w-full rounded-xl border p-3 '+(seleccion.includes(p.id)?'bg-emerald-50 border-emerald-500 text-emerald-950':'border-slate-200 dark:border-slate-700')}>
            <div className="flex gap-2"><strong className="flex-1 truncate">{p.cliente}</strong><b>{formatearSegundos((ahora-Date.parse(p.listo_at||''))/1000)}</b></div>
            <div className="truncate"><MapPin className="inline" size={13}/> {p.direccion||'Sin dirección'}</div>
            <div className="text-xs mt-1">{p.cadete_nombre||'Sin asignar'} · {cobro(p).titulo} {cobro(p).saldo>0&&!cobro(p).revisar?formatearPrecio(cobro(p).saldo):''}</div>
          </button>)}
          {proximos.length>0&&<button className={boton} onClick={()=>seleccionar([...new Set([...seleccion,primero.id,...proximos.map(p=>p.id)])].slice(0,12))}>Agrupar cercanos · hasta 650 m</button>}
          {lote.length>0&&<>
            <h3 className="font-extrabold">Orden de salida · {Number.isFinite(distancia)?distancia.toFixed(1)+' km en línea recta':'Faltan coordenadas'}</h3>
            {lote.map((p,i)=><div key={p.id} draggable onDragStart={()=>arrastrar(p.id)} onDragOver={e=>e.preventDefault()} onDrop={()=>mover(lote.findIndex(x=>x.id===arrastre),i)} className="flex items-center gap-1">
              <div className="flex-1 truncate">{i+1}. {p.cliente}<div className="text-xs">{Number.isFinite(tramos[i])?'+'+tramos[i].toFixed(2)+' km':'Sin ubicación'}</div></div>
              <button aria-label="Subir" className="p-2" onClick={()=>mover(i,i-1)}><ChevronUp size={16}/></button><button aria-label="Bajar" className="p-2" onClick={()=>mover(i,i+1)}><ChevronDown size={16}/></button>
            </div>)}
            {lote.some((p,i)=>i>0&&minutos(p.listo_at,ahora)+i*4+4*tramos.slice(0,i+1).reduce((s,d)=>s+d,0)>(eta(p,local)??0)+10)&&<p className="text-orange-600 font-bold">Posible demora por agrupación. Revisá el orden.</p>}
            {sugerido&&<button className="text-left text-emerald-700 dark:text-emerald-300" onClick={()=>cambiar(sugerido.c.id)}>Sugerido · <b>{sugerido.c.nombre}</b><br/>{sugerido.distancia.toFixed(1)} km del local · {sugerido.carga.length} asignados {sugerido.cerca<=0.6?'· entrega cercana':''}</button>}
            <select className="w-full border rounded-lg p-2 dark:bg-slate-900" aria-label="Cadete" value={destino} onChange={e=>cambiar(e.target.value)}><option value="">Elegir cadete</option>{equipo.map(x=><option key={x.c.id} value={x.c.id}>{x.c.nombre} · {x.estado}</option>)}</select>
            <div className="grid grid-cols-2 gap-2"><button className={boton} disabled={ocupado||!elegido} onClick={()=>ejecutar('asignar')}>Asignar</button><button disabled={ocupado||!elegido} className="rounded-xl py-3 bg-emerald-700 text-white font-bold disabled:opacity-50" onClick={()=>ejecutar('salir')}>Despachar</button></div>
            <button className="underline" onClick={()=>{seleccionar([]);cambiar('')}}>Limpiar selección</button>
          </>}
        </>}
      </div>
    </aside>
  </>
}
