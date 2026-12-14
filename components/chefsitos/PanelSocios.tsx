'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Search, UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { conceptoClub, type Socio } from '@/lib/club-chefsitos'
import AjusteManualPuntos from './AjusteManualPuntos'
import css from './PanelClub.module.css'

type Cuenta = Pick<Socio,'numero'|'nombre'|'telefono'|'saldo'|'verificado'> & {
  nombrePendiente?:string; desde?:string; altaPor?:string; tienePin?:boolean; pendiente?:boolean
}
type Detalle = Cuenta & Socio & {
  pinFecha?:string; pinActor?:string
  solicitud?:{nombre?:string;fecha:string;estado:string;recuperacion:boolean}
  actividad?:{fecha:string;concepto:string;puntos:number}[]
}
type Lista = {socios:Cuenta[]; total:number; anterior?:boolean}
type Props = {
  solicitar:{
    (datos:{accion:'altaSocio';nombre:FormDataEntryValue|null;telefono:FormDataEntryValue|null}):Promise<{existente:true;telefono:string}|{existente?:false;numero:string}>
    (datos:{accion:'detalleSocio';numero:string},signal:AbortSignal):Promise<Detalle>
    (datos:{accion:'buscarSocios';buscar:string;pagina:number;filtro:string},signal:AbortSignal):Promise<Lista>
  }
  recarga:number
  actualizar:()=>void
  solicitudes:()=>void
  ficha:(s:Socio,recargar:()=>void)=>ReactNode
}

const filtros = {todos:'Todos',manual:'Alta manual',pendiente:'Código pendiente',sinPin:'Sin PIN'}
const inicial = {buscar:'',pagina:0,filtro:'todos',demora:0}
const formato = new Intl.DateTimeFormat('es-AR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Argentina/Buenos_Aires'})
const fecha = (s:string)=>formato.format(new Date(s))
const acceso = (s:Cuenta)=>s.pendiente?'Código pendiente':s.tienePin?'PIN activo':s.tienePin===false?'Sin PIN':''
const puntos = (n:number)=>n.toLocaleString('es-AR')+' pts'

export default function PanelSocios({solicitar,recarga,actualizar,solicitudes,ficha}:Props) {
  const [consulta,consultar] = useState(inicial)
  const [numero,seleccionar] = useState('')
  const [alta,crear] = useState(false)
  const [ocupado,esperar] = useState(false)
  const [aviso,avisar] = useState('')
  const [errorAlta,fallo] = useState('')
  const [duplicado,existente] = useState('')
  const [lista,listar] = useState<Lista>()
  const [detalle,mostrar] = useState<Detalle>()
  const [respuesta,recibir] = useState<{consulta:typeof inicial;recarga:number;numero:string;error?:string}>()
  const vigente = respuesta?.consulta===consulta && respuesta.recarga===recarga && respuesta.numero===numero
  const error = vigente && respuesta.error
  const socio = detalle?.numero===numero ? detalle : undefined

  useEffect(()=>{
    const ctrl = new AbortController()
    const {buscar,pagina,filtro,demora}=consulta
    const timer=setTimeout(async()=>{
      const estado={consulta,numero,recarga}
      try {
        if(numero) {
          const resultado=await solicitar({accion:'detalleSocio',numero},ctrl.signal)
          if(ctrl.signal.aborted) return
          mostrar(resultado)
        } else {
          const resultado=await solicitar({accion:'buscarSocios',buscar,pagina,filtro},ctrl.signal)
          if(ctrl.signal.aborted) return
          listar(resultado)
        }
        recibir(estado)
      } catch(err) {
        if(!ctrl.signal.aborted) recibir({...estado,error:err instanceof Error?err.message:'No pudimos consultar los socios.'})
      }
    },numero?0:demora)
    return ()=>{clearTimeout(timer);ctrl.abort()}
  },[consulta,numero,recarga,solicitar])

  function abrirAlta(valor:boolean) {
    crear(valor)
    fallo('')
    existente('')
    avisar('')
  }
  const buscar = (texto:string,demora=0)=>{
    seleccionar('')
    consultar({...consulta,buscar:texto,pagina:0,demora})
    avisar('')
  }
  return <>
    <section className={css.caja}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>{alta?'Crear socio':numero?'Ficha del socio':'Buscar socio'}</h2>
        {alta || numero ? <Button variant="outline" disabled={ocupado} onClick={()=>{abrirAlta(false);seleccionar('')}}><ChevronLeft size={16}/> Volver a la lista</Button> :
          <Button className="gap-2 rounded-xl bg-[#ffbf32] text-black hover:bg-[#efae22]" disabled={lista?.anterior} onClick={()=>abrirAlta(true)}><UserPlus size={16}/> Crear socio</Button>}
      </div>
      {alta ? <form className={css.form} onSubmit={async e=>{
        e.preventDefault()
        const form=new FormData(e.currentTarget)
        esperar(true)
        fallo('')
        existente('')
        try {
          const res=await solicitar({accion:'altaSocio',nombre:form.get('nombre'),telefono:form.get('telefono')})
          if(res.existente) {existente(res.telefono);return}
          abrirAlta(false)
          consultar(inicial)
          seleccionar(res.numero)
          avisar('Socio creado. Ya puede sumar puntos. Para canjear, tiene que activar su PIN en Chefsitos.')
          actualizar()
        } catch(err){fallo(err instanceof Error?err.message:'No se pudo crear el socio.')}
        finally {esperar(false)}
      }}>
        <p>Se va a registrar tu usuario y la fecha del alta. No se genera un código ni se marca al titular como verificado.</p>
        <div className={css.campos}>
          <label>Nombre y apellido<input name="nombre" required minLength={2} maxLength={60} disabled={ocupado} autoComplete="off"/></label>
          <label>WhatsApp con código de área<input name="telefono" type="tel" required maxLength={30} disabled={ocupado} placeholder="Ej. 11 2345 6789" autoComplete="off" onChange={()=>existente('')}/></label>
        </div>
        {duplicado && <div role="alert">Ese WhatsApp ya tiene cuenta. <Button type="button" variant="outline" onClick={()=>{abrirAlta(false);consultar({...inicial,buscar:duplicado})}}>Ver cuenta existente</Button></div>}
        {errorAlta && <p role="alert">{errorAlta}</p>}
        <Button disabled={ocupado || !!duplicado}>{ocupado?'Creando…':'Confirmar alta manual'}</Button>
      </form> : <>
        {aviso && <p role="status" className={css.info}>{aviso}</p>}
        {!numero && <>
          <form className={css.buscar} onSubmit={e=>{e.preventDefault();buscar(consulta.buscar)}}>
            <input type="search" aria-label="Buscar socio" maxLength={80} placeholder="Nombre, WhatsApp, número o QR" value={consulta.buscar} onChange={e=>buscar(e.target.value,280)}/>
            <Button variant="outline" className="gap-2"><Search size={16}/> Buscar</Button>
          </form>
          {lista?.anterior ? <p>Vista anterior. Para habilitar las altas y los filtros falta aplicar la migración 026.</p> :
            <div className={css.nav}>{Object.entries(filtros).map(([clave,nombre])=>
              <button key={clave} aria-current={consulta.filtro===clave?'true':undefined} onClick={()=>consultar({...consulta,filtro:clave,pagina:0,demora:0})}>{nombre}</button>)}</div>}
        </>}
        {!vigente && <p role="status">{numero?'Abriendo ficha…':'Buscando socios…'}</p>}
        {error && <div className={css.error} role="alert">{error} <Button variant="outline" onClick={()=>consultar({...consulta,demora:0})}>Reintentar</Button></div>}
        {!numero && lista && !error && <div aria-busy={!vigente}>
          <small>{lista.total.toLocaleString('es-AR')} {lista.total===1?'socio':'socios'}{!lista.anterior && ' · Más recientes primero'}</small>
          {!lista.total && vigente && <p>No hay coincidencias. Probá con otro nombre o con los últimos números del WhatsApp.</p>}
          {lista.socios.map(s=><button key={s.numero} className={css.filaSocio} disabled={!vigente} onClick={()=>{mostrar(undefined);seleccionar(s.numero)}}>
            <span><b>{s.nombre||(s.nombrePendiente?s.nombrePendiente+' (sin confirmar)':'Sin nombre')}</b> · {s.telefono}<small>{s.numero}{s.desde && ' · '+(s.altaPor?'Alta manual':'Alta')+' '+fecha(s.desde)}</small></span>
            <span><b>{puntos(s.saldo)}</b><small>{[acceso(s),s.verificado?'Titular verificado':'Titular sin verificar'].filter(Boolean).join(' · ')}</small></span>
          </button>)}
          {lista.total>40 && <div className="flex items-center justify-between">
            <Button variant="outline" aria-label="Página anterior" disabled={!vigente||!consulta.pagina} onClick={()=>consultar({...consulta,pagina:consulta.pagina-1,demora:0})}><ChevronLeft/></Button>
            {consulta.pagina+1} / {Math.ceil(lista.total/40)}
            <Button variant="outline" aria-label="Siguiente página" disabled={!vigente||(consulta.pagina+1)*40>=lista.total} onClick={()=>consultar({...consulta,pagina:consulta.pagina+1,demora:0})}><ChevronRight/></Button>
          </div>}
        </div>}
        {socio && !error && <>
          <div><b>{socio.nombre||(socio.solicitud?.estado==='pendiente' && socio.solicitud.nombre?socio.solicitud.nombre+' (sin confirmar)':'Sin nombre')} · {socio.telefono}</b><small>N.º {socio.numero} · {socio.verificado?'Titular verificado en el local':'Titular sin verificar en el local'}</small></div>
          {socio.desde && <div className={css.campos}>
            <div className={css.info}><b>{socio.altaPor?'Alta manual por '+socio.altaPor:'Cuenta creada'}</b><small>{fecha(socio.desde)} · Hora argentina</small></div>
            <div className={css.info}><b>{acceso(socio)}</b><small>{socio.pinFecha ? 'Última asignación en el local '+fecha(socio.pinFecha)+(socio.pinActor?' · '+socio.pinActor:'') : 'El canje requiere PIN.'}</small></div>
          </div>}
          {socio.altaPor && <p>El alta manual no generó código de verificación.</p>}
          {socio.solicitud ? <div>Última solicitud de {socio.solicitud.recuperacion?'recuperación':'activación'} · <b>{socio.solicitud.estado}</b> · {fecha(socio.solicitud.fecha)}
            {socio.solicitud.estado==='pendiente' && <Button variant="outline" onClick={solicitudes}>Ir a Solicitudes</Button>}</div> :
            socio.desde && !socio.altaPor && <p>No hay solicitudes de código registradas. El origen del alta no está confirmado.</p>}
          {socio.actividad && <details><summary className="cursor-pointer font-bold">Últimos movimientos ({socio.actividad.length})</summary>
            {!socio.actividad.length && <p>Todavía no hay movimientos.</p>}
            {socio.actividad.map((m,i)=><div className={css.linea} key={i}><span>{conceptoClub(m.concepto).replaceAll('_',' ')}<small>{fecha(m.fecha)}</small></span><b>{m.puntos>0?'+':''}{puntos(m.puntos)}</b></div>)}
          </details>}
        </>}
      </>}
    </section>
    {!alta && (socio && !error ? <fieldset disabled={!vigente}>{ficha(socio,actualizar)}</fieldset> :
      !numero && <details className={css.caja}><summary className="cursor-pointer font-bold">Ajuste manual por teléfono</summary><AjusteManualPuntos onCambio={actualizar}/></details>)}
  </>
}
