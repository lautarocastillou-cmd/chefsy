'use client'

import { useEffect, useState, useRef, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowUpRight, ChevronRight, ClipboardCopy, LockKeyhole, MessageCircle, RefreshCw, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { usarCatalogo } from '@/contexto/CatalogoContexto'
import { cambiosClub, completarClub, conceptoClub, claves, funciones, metales, tipos, retos, inicial, reglaBase, validarClub, type Club, type Socio, type PanelClub as Datos, type Fila } from '@/lib/club-chefsitos'
import PanelChefsitosConfig from '@/components/configuracion/PanelChefsitosConfig'
import PanelSocios from './PanelSocios'
import PanelPremios from './PanelPremios'
import PanelSolicitudesPin from './PanelSolicitudesPin'
import PanelMensajesBot from './PanelMensajesBot'
import PanelBot from './PanelBot'
import { useSearchParams } from 'next/navigation'
import AjusteManualPuntos from './AjusteManualPuntos'
import { TarjetaClub } from './TarjetaClub'
import EstudioClub from './EstudioClub'
import css from './PanelClub.module.css'

const gruposPanel = {
  Inicio:['Resumen','Socios','Públicos','Solicitudes','Mensajes','Bot'],
  Beneficios:['Premios','Misiones','Temporadas','Niveles','Simulador'],
  Gestión:['Movimientos','Auditoría','Versiones','Configuración'],
}
const fmt = (v:number) => v.toLocaleString('es-AR',{maximumFractionDigits:2})
const pesos = (v:number) => '$'+fmt(v)
const fecha = (s:string) => new Date(s).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Argentina/Buenos_Aires'})
async function solicitar(datos:object, signal?: AbortSignal) {
  const r = await fetch('/api/admin/puntos/club',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',signal,body:JSON.stringify(datos)})
  if (r.status===401 || r.status===403 || r.redirected) throw new Error('Volvé a iniciar sesión como administrador.')
  const data = await r.json().catch(()=>null)
  if (!data) throw new Error('Respuesta inválida del servidor ('+r.status+').')
  if (r.status===409 && data.existente) return data
  if (!r.ok) throw new Error(data.error || 'No pudimos actualizar el club.')
  return data
}

function Switch({nombre,valor,cambiar}:{nombre:string;valor:boolean;cambiar:(v:boolean)=>void}) {
  return <button type="button" className={css.toggle} role="switch" aria-checked={valor} onClick={()=>cambiar(!valor)}>
    {nombre}<span aria-hidden="true"/>
  </button>
}
function Campo({nombre,valor,cambiar,min=0,max=100000000}:{nombre:string;valor:number;cambiar:(v:number)=>void;min?:number;max?:number}) {
  return <label>{nombre}<input type="number" min={min} max={max} value={valor} onChange={e=>cambiar(Number(e.target.value))}/></label>
}
function Caja({titulo,children}:{titulo:string;children:ReactNode}) {
  return <section className={css.caja}><h2>{titulo}</h2>{children}</section>
}

function Registros({filas}:{filas:Fila[]}) {
  return <div>{!filas.length && <p>Sin registros todavía.</p>}
    {filas.map((f,i)=><div className={css.linea} key={i}>
      <div><b>{f.nombre || f.actor}</b> · {conceptoClub(f.concepto).replaceAll('_',' ')}
        <small>{fecha(f.fecha)} {f.nombre && f.actor} {f.nota && ' · '+f.nota}</small></div>
      {f.puntos!=null && <b>{f.puntos>0?'+':''}{fmt(f.puntos)}</b>}
    </div>)}</div>
}

function Ficha({socio,recargar}:{socio:Socio;recargar:()=>void}) {
  const [mensaje,informar] = useState('')
  const [ocupado,bloquear] = useState(false)
  async function copiarEnlaceRecuperacion() {
    const enlace = window.location.origin + '/chefsitos#recuperar-pin'
    try {
      await navigator.clipboard.writeText(enlace)
      informar('Enlace copiado. El cliente deberá verificar su WhatsApp para elegir un PIN nuevo.')
    } catch {
      informar('No pudimos copiar el enlace. Compartí esta dirección: ' + enlace)
    }
  }
  return <Caja titulo={socio.nombre||'Socio '+socio.numero}>
    {socio.consumo!=null && <div className={css.campos}><b>Consumo {pesos(socio.consumo)}</b><b>Ticket medio {pesos(socio.ticket??0)}</b><b>{socio.invitados} invitados</b><b>{fmt(socio.ganados??0)} pts acreditados</b><b>{fmt(socio.canjeados??0)} pts canjeados</b><b>{socio.logros} misiones completadas</b><b>Favorito · {socio.favorito||'Sin datos'}</b></div>}
    <p>{metales[socio.nivel]} · {socio.compras} compras · {fmt(socio.saldo)} Chefsitos{socio.ultima && ' · Última compra '+socio.ultima.split('-').reverse().join('/')}</p>
    <form className={css.form} onSubmit={async e=>{
      e.preventDefault()
      const f = new FormData(e.currentTarget)
      bloquear(true)
      try {
        await solicitar({accion:'ficha',numero:socio.numero,cumple:f.get('cumple'),invita:String(f.get('invita')??'').trim().toUpperCase(),
          verificado:socio.verificado,motivo:f.get('motivo')})
        informar('Ficha guardada.')
        recargar()
      } catch(err){informar(err instanceof Error ? err.message : 'No se guardó la ficha.')}
      finally {bloquear(false)}
    }}>
      <div className={css.campos}>
        <label>Cumpleaños (mes-día)<input name="cumple" defaultValue={socio.cumple??''} placeholder="12-31" maxLength={5}/></label>
        <label>Número del socio que lo invitó<input name="invita" defaultValue={socio.invitadoPor??''} readOnly={!!socio.invitadoPor || socio.compras>0} maxLength={12}/></label>
        <label>Motivo del cambio<input name="motivo" required minLength={3} maxLength={180}/></label>
      </div>
      <Button disabled={ocupado} variant="outline">Guardar ficha</Button>
      <p role="status">{mensaje}</p>
    </form>
    <div className="mt-3 space-y-2 rounded-lg border p-3">
      <b>PIN del cliente</b>
      <p className="text-xs text-muted-foreground">Por seguridad no se puede ver el PIN actual. Compartile este enlace para que verifique su WhatsApp y elija uno nuevo.</p>
      <Button type="button" variant="outline" onClick={()=>void copiarEnlaceRecuperacion()}>
        <ClipboardCopy size={16}/> Copiar enlace para restablecer el PIN
      </Button>
      <Button type="button" variant="outline" className="ml-2"
        onClick={()=>{
          const texto='Hola'+(socio.nombre?' '+socio.nombre:'')+', te compartimos el enlace para restablecer tu PIN de Chefsitos. Verificá tu WhatsApp y elegí uno nuevo: '+window.location.origin+'/chefsitos#recuperar-pin'
          window.open('https://wa.me/549'+socio.telefono+'?text='+encodeURIComponent(texto),'_blank','noopener,noreferrer')
        }}>
        <MessageCircle size={16}/> Preparar mensaje de WhatsApp
      </Button>
    </div>
    <AjusteManualPuntos onCambio={recargar} inicial={socio.telefono}/>
  </Caja>
}

function Resumen({datos:d}:{datos:Datos}) {
  const r=d.resumen
  const valor=d.config.valor
  const comercial=d.config.activo && d.config.opciones.analitica
  return <>
    <div className={css.metricas}>{[
      ['Saldo en circulación',r.saldo],['Puntos emitidos',r.emitidos],['Canjeados netos',r.canjeados],['Compradores recurrentes',r.recurrentes],
    ].map(([label,v])=><div key={label}><small>{label}</small><strong>{fmt(Number(v))}</strong></div>)}</div>
    <div className={css.dos}>
      <Caja titulo="Premios más elegidos">
        {!d.premios.length && <p>Sumá el primer premio en la pestaña Premios.</p>}
        {d.premios.slice(0,6).map(p=><div key={p.id} className={css.linea}><div><b>{p.nombre}</b><small>{p.objetivos} objetivos guardados</small></div><b>{p.canjes} canjes</b></div>)}
      </Caja>
      <Caja titulo="Control del día">
        <p>{r.alertas} diferencias a revisar en Auditoría.</p>
        <p>{r.duplicados} teléfonos repetidos en clientes.</p>
        <Link href="/clientes">Revisar duplicados en Clientes →</Link>
        <p>{r.inactivos} socios llevan más de 30 días sin comprar.</p>
      </Caja>
    </div>
    {comercial ? <>
      <Caja titulo="Costo y saldo pendiente">
        <p>{pesos(r.costo)} en premios entregados con costo registrado. Faltan costos para {r.sinCosto} entregas.</p>
        <p>{valor ? pesos(r.saldo*valor)+' de costo estimado del saldo neto.' : 'Definí el costo estimado por punto en Configuración.'}</p>
        {d.tickets.map(t=><div className={css.linea} key={t.nivel}><b>{metales[t.nivel]}</b><span>Ticket medio {pesos(t.promedio)} · Ventas {pesos(t.ventas)}</span></div>)}
        <small>Compras de socios agrupadas por nivel actual.</small>
      </Caja>
      <Caja titulo="Resultados por campaña">
        {d.gastos.length===0 && <p>Aún no hay beneficios acreditados.</p>}
        {d.gastos.map(g=><div key={g.tipo} className={css.linea}><div><b>{retos[g.tipo as keyof typeof retos]||d.config.retos.find(t=>'reto_'+t.id===g.tipo)?.nombre||(g.tipo==='nivel'?'Bonos por nivel':'Misión retirada')}</b><small>{g.cantidad} bonos · {fmt(g.puntos)} pts</small></div>
          <div>Ventas {pesos(g.ventas)}<small>{valor ? 'Costo estimado '+pesos(g.puntos*valor) : 'Sin costo estimado'}</small>{valor>0 && d.config.margen>0 && <small>Margen estimado tras el bono {pesos(g.ventas*d.config.margen/100-g.puntos*valor)}</small>}</div></div>)}
        <small>Un pedido puede participar en más de una campaña. Las ventas asociadas no miden ganancia incremental.</small>
      </Caja>
    </> : <p className={css.info}>Para ver costos y tickets por nivel, activá el club y la analítica comercial en Configuración.</p>}
  </>
}

export default function PanelClub() {
  const {productos,categorias} = usarCatalogo()
  const parametros = useSearchParams()
  const origen = parametros.toString()
  const seccion = parametros.get('seccion') ?? ''
  const [manual, elegir] = useState<{origen:string, tab:string} | null>(null)
  const tab = manual?.origen === origen ? manual.tab
    : Object.values(gruposPanel).flat().includes(seccion) ? seccion : 'Resumen'
  const abrir = (tab:string) => elegir({origen, tab})
  const [datos,recibir] = useState<Datos|null>(null)
  const [config,editar] = useState<Club>(inicial)
  const [cambios,modificar] = useState(false)
  const [conflicto,marcarConflicto]=useState(false)
  const [avisoBorrador,advertir]=useState('')
  const [resumenCambios,resumir]=useState<string[]>([])
  const [error,fallo] = useState('')
  const [aviso,avisar] = useState('')
  const [metal,ver] = useState(3)
  const revision=useRef(0)
  const [recarga,refrescar] = useState(0)
  const [cargando,cargar] = useState(true)
  const [errorCarga,registrarError] = useState('')
  const [guardando,grabar] = useState(false)
  const [cargandoDetalle,esperarDetalle]=useState(false)
  const [errorDetalle,falloDetalle]=useState('')
  const liviano=!!datos?.liviano
  useEffect(()=>{
    if(!liviano || tab!=='Versiones')return
    const ctrl=new AbortController()
    async function cargarParte(){
      esperarDetalle(true)
      falloDetalle('')
      try{
        const parcial=await solicitar({accion:'panel',seccion:'versiones'},ctrl.signal)
        if(!ctrl.signal.aborted) recibir(actual=>actual?{...actual,...parcial}:actual)
      } catch(e){
        if(!ctrl.signal.aborted) falloDetalle(e instanceof Error?e.message:'Reintentá la consulta.')
      } finally {if(!ctrl.signal.aborted) esperarDetalle(false)}
    }
    void cargarParte()
    return ()=>ctrl.abort()
  },[tab,liviano,recarga])
  const actualizar=()=>{cargar(true);refrescar(x=>x+1)}
  const borrador = useRef(false)
  const [pendiente,recuperar]=useState<Club|null>(null)
  const claveBorrador=(v:number)=>'chefsy:club:borrador:'+v
  function limpiarBorrador(){
    try {sessionStorage.removeItem(claveBorrador(revision.current))} catch {}
    recuperar(null)
  }
  useEffect(()=>{
    const ctrl = new AbortController()
    if(!cargando) return
    solicitar({accion:'panel'},ctrl.signal).then((respuesta:Datos)=>{
      if(ctrl.signal.aborted) return
      const d = {...respuesta,config:completarClub(respuesta.config)}
      registrarError('')
      recibir(actual=>d.liviano && actual ? {...d,socios:actual.socios,total:actual.total,versiones:actual.versiones}:d)
      if (borrador.current) marcarConflicto(revision.current!==d.version)
      else {
        marcarConflicto(false)
        editar(d.config)
        revision.current=d.version
        try {
          const texto=sessionStorage.getItem(claveBorrador(d.version))
          recuperar(texto?completarClub(JSON.parse(texto)):null)
        } catch {recuperar(null)}
      }
    }).catch(err=>{if(!ctrl.signal.aborted) registrarError(err.message)})
      .finally(()=>{if(!ctrl.signal.aborted)cargar(false)})
    return ()=>ctrl.abort()
  },[recarga,cargando])

  function cambiar(fn:(c:Club)=>void) {
    const copia=structuredClone(config)
    fn(copia)
    const distintas=cambiosClub(datos?.config??inicial(),copia)
    editar(copia)
    resumir(distintas)
    fallo('')
    advertir('')
    if(!distintas.length){
      limpiarBorrador()
      if(datos) revision.current=datos.version
      marcarConflicto(false)
      modificar(false)
      borrador.current=false
      return
    }
    recuperar(null)
    if(datos) {
      try {sessionStorage.setItem(claveBorrador(revision.current),JSON.stringify(copia))}
      catch {advertir('El borrador solo estará disponible mientras no salgas del panel.')}
    }
    borrador.current=true
    modificar(true)
    avisar('')
  }
  async function guardar(){
    if (guardando || cargando || conflicto || !datos) return
    const problema=validarClub(config)
    if(problema) {fallo(problema);return}
    grabar(true)
    fallo('')
    try{
      await solicitar({accion:'guardar',config,version:revision.current})
      limpiarBorrador()
      revision.current+=1
      recibir({...datos,config,version:revision.current})
      modificar(false)
      borrador.current=false
      avisar('Configuración guardada. El acceso sigue limitado a administradores.')
      actualizar()
    } catch(err){
      if (err instanceof Error && err.message.includes('Otro administrador')) actualizar()
      fallo(err instanceof Error?err.message:'No se pudo guardar.')
    }
    finally{grabar(false)}
  }
  function descartar(){
    limpiarBorrador()
    editar(datos?.config??inicial())
    revision.current=datos?.version??0
    modificar(false)
    borrador.current=false
    marcarConflicto(false)
    fallo('')
    advertir('')
  }
  const opciones = config.opciones
  return <div className={css.panel}>
    <header className={css.portada}>
      <div><span className={css.privado}><LockKeyhole size={13}/> Solo administradores</span>
        <h1>Chefsitos</h1>
        <p>{!datos?(cargando?'Consultando estado…':'Estado sin confirmar'):datos.config.activo?'Beneficios del club activos':'Beneficios adicionales en pausa'}</p>
      </div>
      <Link href="/chefsitos">Ver Chefsitos <ArrowUpRight size={16}/></Link>
    </header>
    <nav aria-label="Administrar Chefsitos" className={css.menu}>
      <select aria-label="Sección del club" value={tab} onChange={e=>{abrir(e.target.value);avisar('')}}>
        {Object.entries(gruposPanel).map(([titulo,items])=><optgroup key={titulo} label={titulo}>
          {items.map(t=><option key={t}>{t}</option>)}
        </optgroup>)}
      </select>
      {Object.entries(gruposPanel).map(([titulo,items])=><div key={titulo} className={css.nav}>
        <small>{titulo}</small>
        {items.map(t=><button key={t} aria-current={tab===t?'page':undefined} onClick={()=>{abrir(t);avisar('')}}>{t}</button>)}
      </div>)}
      <button onClick={actualizar} aria-label="Actualizar datos" disabled={cargando||guardando}><RefreshCw size={16} className={cargando?'animate-spin':''}/></button>
    </nav>
    {pendiente && <div className={css.linea}>Borrador de esta pestaña<Button onClick={()=>cambiar(x=>Object.assign(x,pendiente))}>Recuperar</Button><Button variant="ghost" onClick={limpiarBorrador}>Eliminar borrador</Button></div>}
    {tab==='Versiones' && errorDetalle && <div role="alert" className={css.error}>{errorDetalle} <Button onClick={actualizar}>Reintentar</Button></div>}
    {errorCarga && tab!=='Socios' && tab!=='Solicitudes' && <div role="alert" className={css.error}>
      {errorCarga} {datos && 'Se muestran los últimos datos disponibles.'}
      <Button variant="outline" disabled={cargando} onClick={actualizar}>Reintentar</Button>
    </div>}
    {error && !cambios && <div role="alert" className={css.error}>{error}</div>}
    {aviso && <p role="status" className={css.info}>{aviso}</p>}
    {tab!=='Socios' && cargando && !datos && <p role="status">Cargando el club…</p>}
    {tab==='Resumen' && datos && <>
      <div className={css.atajos}>{[['Misiones','Crear una campaña'],['Simulador','Probar un pedido'],['Públicos','Elegir clientes']].map(([t,label])=><button key={t} onClick={()=>abrir(t)}>{label}<ChevronRight size={16}/></button>)}</div>
      <Resumen datos={datos}/>
      {!!datos.stockBajo && <button className={css.info} onClick={()=>abrir('Premios')}>{datos.stockBajo} premios activos con 3 unidades o menos · Revisar stock</button>}
      {datos.publicos && <button className={css.info} onClick={()=>abrir('Públicos')}>{datos.publicos.cumple} cumpleaños hoy · {datos.publicos.regreso} socios llevan 30 días sin comprar</button>}
      {datos.config.retos.filter(r=>r.activa && (datos.gastos.find(g=>g.tipo==='reto_'+r.id)?.puntos??0)>=r.presupuesto*.8).map(r=><button key={r.id} onClick={()=>abrir(r.temporada?'Temporadas':'Misiones')}>{r.nombre} · Queda 20% del presupuesto o menos</button>)}
    </>}
    {tab==='Resumen' && !datos && !cargando && <Caja titulo="Prepará tu club"><p>Podés probar las tarjetas y diseñar las reglas sin afectar los saldos. Para guardarlas necesitás la base del club disponible.</p><Button onClick={()=>abrir('Niveles')}>Ver tarjetas</Button></Caja>}
    {tab==='Solicitudes' && <PanelSolicitudesPin key={origen}/>}
    {tab==='Mensajes' && <PanelMensajesBot key={origen}/>}
    {tab==='Bot' && <PanelBot key={origen}/>}
    {tab==='Socios' && <PanelSocios solicitar={solicitar} recarga={recarga} actualizar={actualizar}
      solicitudes={()=>abrir('Solicitudes')} ficha={(s,recargar)=><Ficha key={s.numero} socio={s} recargar={recargar}/>}/>}
    {tab==='Movimientos' && datos && <Caja titulo="Últimos 100 movimientos"><Registros filas={datos.movimientos}/></Caja>}
    {tab==='Auditoría' && datos && <>
      <Caja titulo="Conciliación diaria">
        <p>Se contrastan los saldos negativos y los movimientos de pedidos y canjes con el libro.</p>
        {datos.conciliaciones.map(c=><div className={css.linea} key={c.dia}><b>{c.dia}</b><span>{fmt(c.saldo)} pts · {c.incidencias} diferencias</span></div>)}
      </Caja>
      <Caja titulo="Cambios del club"><Registros filas={datos.eventos}/></Caja>
    </>}

    <fieldset disabled={guardando || !!pendiente || (cargando && !datos)} className={css.editor}>
      {datos && !datos.motor && ['Públicos','Temporadas','Versiones','Premios','Misiones','Configuración'].includes(tab) && <p className={css.info}>Modo diseño · Para activar campañas nuevas, consultar públicos y recuperar versiones hace falta la migración 019.</p>}
      {tab==='Versiones' && (cargandoDetalle||errorDetalle)?<p role="status">{cargandoDetalle?'Cargando versiones…':''}</p>:<EstudioClub tab={tab} c={config} d={datos} cambiar={cambiar} productos={productos} categorias={categorias} abrir={abrir}/>}
      {tab==='Configuración' && <>
        <Caja titulo="Funciones del club">
          <Switch nombre="Activar beneficios del club" valor={config.activo} cambiar={v=>cambiar(c=>c.activo=v)}/>
          <p>El interruptor general pausa las funciones nuevas. La regla base y los saldos se administran aparte. El registro de operaciones siempre queda activo.</p>
          <div className={css.dos}>{claves.map(k=><Switch key={k} nombre={funciones[k]} valor={opciones[k]} cambiar={v=>cambiar(c=>{
            c.opciones[k]=v
            if (k==='qr' && v) c.opciones.tarjeta=true
            if (k==='tarjeta' && !v) c.opciones.qr=false
            if (k==='exclusivos' && v) c.opciones.niveles=true
            if (k==='niveles' && !v) c.opciones.exclusivos=false
          })}/>)}</div>
          <div className={css.dos}>{([['adjuntar','Sumar un premio a un pedido nuevo'],['avanzados','Misiones personalizadas'],['temporadas','Temporadas'],['reglasPremios','Condiciones avanzadas de canje']] as const).map(([k,n])=><Switch key={k} nombre={n} valor={config[k]} cambiar={v=>cambiar(c=>c[k]=v)}/>)}</div>
          <small>El QR requiere tarjeta. Los exclusivos requieren niveles. Al apagar una restricción de premios, esos premios vuelven al catálogo general.</small>
          <Campo nombre="Margen bruto estimado % (0 sin estimar)" valor={config.margen} max={100} cambiar={v=>cambiar(c=>c.margen=v)}/>
          <Campo nombre="Costo estimado por Chefsito en pesos (0 sin estimar)" valor={config.valor} max={100000} cambiar={v=>cambiar(c=>c.valor=v)}/>
        </Caja>
        <PanelChefsitosConfig soloRegla/>
      </>}
      {tab==='Niveles' && <div className={css.dos}>
        <Caja titulo="Escala de socios">
          <p>Compras entregadas con puntos. El porcentaje se aplica a partir de la compra siguiente. Canjear no baja el nivel.</p>
          {config.niveles.map((n,i)=><div className={css.nivel} key={i}>
            <button type="button" aria-pressed={metal===i} onClick={()=>ver(i)}>{metales[i]}</button>
            {i===0 ? <span>Desde 0</span> : <Campo nombre="Compras" valor={n.desde} cambiar={v=>cambiar(c=>c.niveles[i].desde=v)}/>}
            <Campo nombre="Extra %" valor={n.extra} max={100} cambiar={v=>cambiar(c=>c.niveles[i].extra=v)}/>
          </div>)}
        </Caja>
        <div className={css.muestra}>
          <span className={css.privado}>Vista previa · Datos de ejemplo</span>
          <TarjetaClub perfil={{opciones:{...opciones,niveles:true},niveles:config.niveles,nivel:metal,
            compras:config.niveles[metal].desde,numero:'000000000001',codigo:null,desde:'2026-10-01T12:00:00Z'}}
            nombre="Alex · Demo" saldo={3250}/>
          <div className="flex flex-wrap gap-2">{metales.map((m,i)=><button key={m} aria-pressed={i===metal} onClick={()=>ver(i)}>{m}</button>)}</div>
        </div>
      </div>}
      {tab==='Misiones' && <>
        <p className={css.info}>Elegí una campaña y activá también su función en Configuración. El presupuesto es acumulado por campaña y se mide en puntos. Las fechas son inclusivas y opcionales.</p>
        <div className={css.dos}>{tipos.map(k=>{
          const m=config.misiones[k]
          const gasto=datos?.gastos.find(g=>g.tipo===k)?.puntos??0
          const habilitada=config.activo && m.activa && opciones[k==='cumple'||k==='referido'?k:'misiones']
          return <Caja key={k} titulo={retos[k]}>
            <Switch nombre={habilitada?'Habilitada según fechas':'Participar en el club'} valor={m.activa} cambiar={v=>cambiar(c=>c.misiones[k].activa=v)}/>
            <div className={css.campos}>
              {k==='martes' ? <p>Doble de puntos base los martes.</p> :
              <Campo nombre="Puntos por premio" valor={m.puntos} min={1} cambiar={v=>cambiar(c=>c.misiones[k].puntos=v)}/>}
              <Campo nombre="Presupuesto en puntos" valor={m.tope} min={1} cambiar={v=>cambiar(c=>c.misiones[k].tope=v)}/>
              {k==='mes' && <Campo nombre="Compras al mes" valor={m.meta} min={1} max={100} cambiar={v=>cambiar(c=>c.misiones[k].meta=v)}/>}
              {k==='producto' && <label>Producto<select value={m.producto} onChange={e=>cambiar(c=>{c.misiones[k].producto=e.target.value;c.misiones[k].nombreProducto=e.target.selectedOptions[0]?.textContent??''})}>
                <option value="">Elegir producto</option>{productos.map(p=><option value={p.id} key={p.id}>{p.nombre}</option>)}
              </select></label>}
              <label>Desde<input type="date" value={m.desde} onChange={e=>cambiar(c=>c.misiones[k].desde=e.target.value)}/></label>
              <label>Hasta<input type="date" value={m.hasta} onChange={e=>cambiar(c=>c.misiones[k].hasta=e.target.value)}/></label>
            </div>
            <progress max={Math.max(1,m.tope)} value={gasto} aria-label="Presupuesto usado"/>
            <small>{fmt(gasto)} de {fmt(m.tope)} pts usados · {k==='cumple'?'Una vez al año, con WhatsApp verificado.':k==='referido'?'Primera entrega de cada invitado con WhatsApp verificado.':k==='producto'?'Una vez por socio y producto.':k==='mes'?'Una vez por mes.':k==='primera'?'Una vez por socio.':'Por cada pedido que cumpla la condición.'}</small>
          </Caja>
        })}</div>
      </>}
      {tab==='Premios' && <>
        {datos && <PanelPremios club={datos} bloqueado={cambios || cargando} onCambio={actualizar}/>}
        {datos && datos.premios.length>0 && <details><summary className="cursor-pointer py-3 font-bold">Condiciones avanzadas por premio</summary><Caja titulo="Fechas, niveles y límites">
          <Switch nombre="Aplicar condiciones avanzadas" valor={config.reglasPremios} cambiar={v=>cambiar(c=>c.reglasPremios=v)}/>
          <small>El inicio, los límites, el orden y los textos requieren condiciones avanzadas. El vencimiento usa Ediciones limitadas. El nivel mínimo usa Premios exclusivos.</small>
          <p>Usá Bronce para todos los niveles. Una fecha vacía deja el premio sin vencimiento. Con los beneficios del club activos, cada nuevo canje registra el costo vigente.</p>
          {datos.premios.map(p=>{
            const r=config.premios[p.id]??reglaBase
            return <div key={p.id} className={css.condicion}>
              <b>{p.nombre}</b>
              <div className={css.campos}>
                <label>Nivel mínimo<select value={r.minimo} onChange={e=>cambiar(c=>c.premios[p.id]={...r,minimo:Number(e.target.value)})}>{metales.map((n,i)=><option value={i} key={n}>{n}</option>)}</select></label>
                <label>Último día<input type="date" value={r.hasta} onChange={e=>cambiar(c=>c.premios[p.id]={...r,hasta:e.target.value})}/></label>
                <label>Disponible desde<input type="date" value={r.desde??''} onChange={e=>cambiar(c=>c.premios[p.id]={...r,desde:e.target.value})}/></label>
                <label>Etiqueta<input value={r.etiqueta??''} maxLength={50} onChange={e=>cambiar(c=>c.premios[p.id]={...r,etiqueta:e.target.value})}/></label>
                <label>Descripción<input value={r.descripcion??''} maxLength={200} onChange={e=>cambiar(c=>c.premios[p.id]={...r,descripcion:e.target.value})}/></label>
                {([['compraMinima','Mínimo solo para adjuntar ($)'],['limite','Canjes por socio (0 libre)'],['espera','Días entre canjes'],['orden','Posición (0 al final)']] as const).map(([k,n])=><Campo key={k} nombre={n} valor={r[k]??0} cambiar={v=>cambiar(c=>c.premios[p.id]={...r,[k]:v})}/>)}
              </div>
            </div>
          })}
        </Caja></details>}
      </>}
    </fieldset>
    {cambios && <div className={css.guardar}>
      <span>{conflicto?'Otra caja guardó una versión más reciente. Descartá el borrador para cargarla.':datos?'Sin guardar · '+resumenCambios.join(', '):'Vista previa sin conexión'}</span>
      <Button variant="ghost" disabled={guardando||cargando} onClick={descartar}>Descartar</Button>
      {avisoBorrador && <small role="status">{avisoBorrador}</small>}
      <Button className="bg-amber-400 text-black hover:bg-amber-300" disabled={guardando||!datos||cargando||conflicto} onClick={guardar}><Save size={15}/> {guardando?'Guardando…':'Guardar club'}</Button>
      {error && !conflicto && <small role="alert">{error}</small>}
    </div>}
  </div>
}
