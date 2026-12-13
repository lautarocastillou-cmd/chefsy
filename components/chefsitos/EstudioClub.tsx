'use client'
import {useState} from 'react'
import {Copy, Plus, ChevronRight, Calculator} from 'lucide-react'
import {Button} from '@/components/ui/button'
import {retos,nuevoReto,condiciones,publicos,metales,completarClub,type Reto,type Club,type PanelClub} from '@/lib/club-chefsitos'
import css from './PanelClub.module.css'

const dias=['Todos los días','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo']
const periodo={unica:'Una vez',dia:'Diaria',semana:'Semanal',mes:'Mensual'}
const plantillas:Partial<Reto>[]=[
 {nombre:'El de siempre'},
 {nombre:'La hora del hambre',inicio:'20:00',fin:'21:00',meta:1,repeticion:'dia',puntos:150},
 {nombre:'Volvé a Chefsy',publico:'regreso',meta:1,multiplicador:2,repeticion:'unica'},
 {nombre:'Cuatro semanas',condicion:'racha',meta:4,repeticion:'unica',insignia:'Habitual',puntos:1000},
 {nombre:'Explorador',condicion:'variedad',meta:4,puntos:500},
 {nombre:'Noche de amigos',condicion:'monto',meta:45000,puntos:600},
 {nombre:'Retiro express',condicion:'retiro',meta:1,puntos:75,repeticion:'dia'},
]
const hoy=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'America/Argentina/Buenos_Aires'})
const fmt=(v:number)=>v.toLocaleString('es-AR')
type Props={tab:string;c:Club;d:PanelClub|null;cambiar:(fn:(c:Club)=>void)=>void;productos:{id:string;nombre:string;categoriaId?:string}[];categorias:{id:string;nombre:string}[];abrir:(s:string)=>void}
function Selector({titulo,valores,v,set}:{titulo:string;valores:Record<string,string>;v:string;set:(v:string)=>void}){
 return <label>{titulo}<select value={v} onChange={e=>set(e.target.value)}>{Object.entries(valores).map(([k,t])=><option key={k} value={k}>{t}</option>)}</select></label>
}
function Editor({r,set,productos,categorias}:{categorias:Props['categorias'];r:Reto;set:(v:Partial<Reto>)=>void;productos:Props['productos']}){
 const [paso,ir]=useState(0)
 const campo=(k:keyof Reto,label:string,t='number')=><label>{label}<input type={t} min={t==='number'?0:undefined} value={String(r[k]??'')} onChange={e=>set({[k]:t==='number'?Number(e.target.value):e.target.value})}/></label>
 return <>
 <div className={css.nav}>{['Objetivo','Recompensa','Público','Calendario'].map((n,i)=><button key={n} aria-current={paso===i?'step':undefined} onClick={()=>ir(i)}>{i+1}. {n}</button>)}</div>
 <div className={css.campos}>
 {paso===0&&<>
 {campo('nombre','Nombre visible','text')}
 {r.temporada!==''&&campo('temporada','Nombre de temporada','text')}
 <Selector titulo="Qué cuenta" valores={condiciones} v={r.condicion} set={v=>set({condicion:v as Reto['condicion'],repeticion:v==='racha'?'unica':r.repeticion})}/>
 {campo('meta',r.condicion==='monto'?'Meta en pesos':'Cantidad necesaria')}
 {r.condicion==='producto'&&<label>Producto<select value={r.producto} onChange={e=>set({producto:e.target.value,productoNombre:e.target.selectedOptions[0].text})}><option value="">Elegir</option>{productos.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>}
 {r.condicion==='categoria'&&<label>Categoría<select value={r.categoria??''} onChange={e=>set({categoria:e.target.value,productoNombre:e.target.selectedOptions[0].text,ids:productos.filter(p=>p.categoriaId===e.target.value).map(p=>p.id)})}><option value="">Elegir categoría</option>{categorias.map(cat=><option key={cat.id} value={cat.id}>{cat.nombre}</option>)}</select><small>{r.ids?.length??0} productos al seleccionar la categoría.</small></label>}
 {campo('minimo','Mínimo por pedido ($)')}
 </>}
 {paso===1&&<>
 <Selector titulo="Beneficio" valores={{1:'Puntos fijos',2:'Doble de base',3:'Triple de base',4:'Cuádruple de base',5:'Quíntuple de base'}} v={String(r.multiplicador)} set={v=>set({multiplicador:Number(v)})}/>
 {r.multiplicador===1&&campo('puntos','Chefsitos extra')}
 {campo('insignia','Insignia opcional','text')}
 {campo('presupuesto','Presupuesto total en puntos')}{campo('cupo','Máximo de entregas (0 libre)')}
 </>}
 {paso===2&&<Selector valores={publicos} titulo="Quién puede completar la misión" v={r.publico} set={v=>set({publico:v as Reto['publico']})}/>}
 {paso===3&&<>
 {campo('desde','Inicio','date')}{campo('hasta','Fin inclusivo','date')}
 <Selector titulo="Día" valores={{...Object.fromEntries(dias.map((n,i)=>[i,n]))}} v={String(r.dia)} set={v=>set({dia:Number(v)})}/>
 {campo('inicio','Desde','time')}{campo('fin','Hasta','time')}
 <Selector titulo="Reinicio de la meta" valores={r.condicion==='racha'?{unica:'Una vez'}:periodo} v={r.repeticion} set={v=>set({repeticion:v as Reto['repeticion']})}/>
 </>}
 </div>
 <div className={css.pase}>
 <small>{r.temporada||'Chefsy Club'} · {periodo[r.repeticion]}</small>
 <h2>{r.nombre}</h2>
 <span>{fmt(r.meta)} · {['categoria','producto'].includes(r.condicion)?r.productoNombre||'Seleccioná el producto':condiciones[r.condicion]}</span>
 <strong>{r.multiplicador>1?'×'+r.multiplicador+' base':'+'+fmt(r.puntos)+' pts'}</strong>
 <small>{publicos[r.publico]} · {dias[r.dia]} · {r.inicio} a {r.fin}</small>
 </div>
 <div className="flex flex-wrap items-center justify-between gap-3">
 <label><input type="checkbox" checked={r.activa} onChange={e=>set({activa:e.target.checked})}/> Habilitar al guardar</label>
 {paso<3?<Button onClick={()=>ir(paso+1)}>Continuar <ChevronRight/></Button>:<b>Revisá la vista previa y guardá el club.</b>}
 </div></>
}

export default function EstudioClub({tab,c,d,cambiar,productos,categorias,abrir}:Props){
 const [elegido,elegir]=useState('')
 const temporada=tab==='Temporadas'
 const modulo=temporada?'temporadas':'avanzados'
 const lista=c.retos.filter(r=>Boolean(r.temporada)===temporada)
 const actual=lista.find(r=>r.id===elegido)??lista[0]
 function crear(modelo:Partial<Reto>){
  const id=crypto.randomUUID()
  const nuevo={...nuevoReto(id),desde:hoy(),...modelo,id,activa:false}
  cambiar(x=>x.retos.push(nuevo))
  elegir(id)
 }
 if(tab==='Públicos')return <section className={css.caja}><h2>Públicos dinámicos</h2><p>Se actualizan con las compras entregadas. Un socio puede estar en varios grupos.</p>
 {Object.entries(publicos).map(([k,n])=><div className={css.linea} key={k}><b>{n} · {d?.publicos?.[k]??'—'}</b><Button variant="outline" onClick={()=>{crear({nombre:'Beneficio especial',publico:k as Reto['publico'],meta:1});abrir('Misiones')}}>Crear misión</Button></div>)}</section>
 if(tab==='Simulador')return <Simulador c={c} d={d}/>
 if(tab==='Versiones')return <section className={css.caja}><h2>Historial de configuración</h2><p>Restaurar carga un borrador. Solo se aplica al guardar. Los puntos y canjes anteriores se conservan.</p>
 <Button variant="outline" onClick={()=>cambiar(x=>Object.assign(x,completarClub(null)))}>Preparar valores iniciales</Button>
 {!d?.versiones?.length&&<p>Sin versiones disponibles.</p>}
 {d?.versiones?.map(v=><div key={v.fecha} className={css.linea}><span>{v.nota} · {v.actor}<small>{new Date(v.fecha).toLocaleString('es-AR')}</small></span><Button variant="outline" onClick={()=>cambiar(x=>Object.assign(x,completarClub(v.detalle)))}>Restaurar</Button></div>)}</section>
 if(tab!=='Misiones'&&!temporada)return null
 return <section className={css.caja}>
 <div className="flex flex-wrap items-center justify-between gap-3"><h2>{temporada?'Temporadas y etapas':'Tus misiones'}</h2>
 <Button onClick={()=>crear(temporada?{nombre:'Primera parada',temporada:'Nueva temporada',hasta:hoy(),meta:1,repeticion:'unica'}:{nombre:'Nueva misión'})}><Plus/> {temporada?'Crear temporada':'Nueva misión'}</Button></div>
 <label><input type="checkbox" checked={c[modulo]} onChange={e=>cambiar(x=>x[modulo]=e.target.checked)}/> Activar {temporada?'temporadas':'misiones personalizadas'}</label>
 {!c.activo&&<p>El club está en pausa. Podés diseñar y probar sin entregar puntos.</p>}
 {temporada?<p>Duplicá una etapa, conservá el nombre de temporada y aumentá su meta. Cada etapa tiene sus propias fechas, presupuesto y recompensa.</p>:<div className={css.nav}>{plantillas.map(p=><button key={p.nombre} onClick={()=>crear(p)}>+ {p.nombre}</button>)}</div>}
 {actual&&<>
 <Selector titulo="Editar" valores={Object.fromEntries(lista.map((r,i)=>[r.id,(i+1)+'. '+r.nombre+(r.activa?'':' · Pausada')]))} v={actual.id} set={elegir}/>
 <Editor key={actual.id} r={actual} productos={productos} categorias={categorias} set={v=>cambiar(x=>Object.assign(x.retos.find(r=>r.id===actual.id)!,v))}/>
 <div className={css.linea}><span>{fmt(d?.gastos.find(g=>g.tipo==='reto_'+actual.id)?.puntos??0)} / {fmt(actual.presupuesto)} pts usados</span>
 <Button variant="outline" onClick={()=>crear({...actual,nombre:actual.nombre+' (copia)'})}><Copy/> Duplicar</Button></div>
 <small>Editar conserva los ganadores y el gasto. Duplicar inicia un presupuesto independiente. Las campañas se acumulan entre sí.</small>
 <Button variant="ghost" onClick={()=>{if(window.confirm('¿Retirar esta misión al guardar? Se conservarán los puntos entregados.')) cambiar(x=>x.retos=x.retos.filter(r=>r.id!==actual.id))}}>Retirar misión</Button>
 </>}
 </section>
}

function Simulador({c,d}:{c:Club;d:PanelClub|null}){
 const [total,monto]=useState(25000),[cada,regla]=useState(d?.cadaPesos??20),[nivel,n]=useState(0),[extras,set]=useState<string[]>([])
 const base=Math.floor(total/Math.max(1,cada)),bono=Math.floor(base*c.niveles[nivel].extra/100)
 const opciones=[...Object.entries(c.misiones).map(([id,m])=>({id,nombre:retos[id as keyof typeof retos],puntos:id==='martes'?base:m.puntos,tope:m.tope})),...c.retos.map(r=>({id:'reto_'+r.id,nombre:r.nombre,puntos:r.multiplicador>1?base*(r.multiplicador-1):r.puntos,tope:r.presupuesto}))]
 const suma=base+bono+opciones.reduce((s,o)=>s+(extras.includes(o.id)?o.puntos:0),0)
 return <div className={css.dos}><section className={css.caja}><h2>Pedido de prueba</h2>
 <p>Simulación manual. Marcá los beneficios que querés combinar, incluso si están en pausa. No modifica saldos.</p>
 <div className={css.campos}><label>Importe ($)<input type="number" value={total} onChange={e=>monto(Math.max(0,Number(e.target.value)))}/></label><label>Pesos por punto<input type="number" value={cada} onChange={e=>regla(Math.max(1,Number(e.target.value)))}/></label></div>
 <Selector titulo="Nivel antes de comprar" valores={Object.fromEntries(metales.map((m,i)=>[i,m]))} v={String(nivel)} set={v=>n(Number(v))}/>
 {opciones.map(o=><label key={o.id}><input type="checkbox" checked={extras.includes(o.id)} onChange={e=>set(e.target.checked?[...extras,o.id]:extras.filter(k=>k!==o.id))}/> {o.nombre} · +{fmt(o.puntos)} {(d?.gastos.find(g=>g.tipo===o.id)?.puntos??0)+o.puntos>o.tope?' · Supera presupuesto':''}</label>)}
 </section><div className={css.pase}><Calculator/><small>Proyección sin aplicar límites</small><strong>{fmt(suma)} pts</strong><span>Base {base} · Nivel +{bono} · Misiones +{suma-base-bono}</span>
 {c.valor>0?<span>Costo estimado $ {fmt(suma*c.valor)}</span>:<small>Configurá el costo por punto para estimar el margen.</small>}
 {c.margen>0&&c.valor>0&&<b>Margen tras puntos $ {fmt(total*c.margen/100-suma*c.valor)}</b>}
 {extras.length>1&&<span>Revisá la acumulación de {extras.length} campañas.</span>}</div></div>
}
