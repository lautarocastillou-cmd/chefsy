'use client'

import Link from 'next/link'
import { Check, ChevronRight, Gift, RefreshCw } from 'lucide-react'
import { estimarCompra, type extrasParaPedido, type ReglaCompra, type SeleccionExtra, type SocioCompra } from '@/lib/club-carta'
import css from './ClubEnPedido.module.css'

type Opciones = ReturnType<typeof extrasParaPedido>
type Props = {
  total:number; parcial:boolean; regla?:ReglaCompra; socio:SocioCompra | null
  opciones:Opciones; extra?:Opciones[number]; seleccion:SeleccionExtra | null
  elegir:(s:SeleccionExtra | null)=>void; alta:boolean; cambiarAlta:(a:boolean)=>void
  error:boolean; recargar:()=>void; sugerido?:string; hayPromociones?:boolean
}
const n = (valor:number)=>valor.toLocaleString('es-AR')

export default function ClubEnPedido({total,parcial,regla,socio,opciones,extra,seleccion,elegir,alta,cambiarAlta,error,recargar,sugerido,hayPromociones}:Props) {
  const puntos = regla ? estimarCompra(total,regla,socio?.club) : 0
  if (!regla && !error) return <div className={css.cargando} role="status">Calculando Chefsitos…</div>
  if (!regla?.activo && !error && !seleccion) return null
  return <section className={css.club} aria-label="Chefsitos de tu compra">
    {regla?.activo && <>
      <div className={css.fila}>
        <span className={css.moneda} aria-hidden="true">C</span>
        <div className="min-w-0 flex-1">
          <strong aria-live="polite">{parcial && !total ? 'Sumás Chefsitos' : 'Sumás ' + n(puntos) + (puntos===1 ? ' Chefsito' : ' Chefsitos')}</strong>
          <p>{parcial ? 'Estimación parcial. ' : ''}{socio ? 'Saldo disponible · '+n(socio.saldo) : 'Se acreditan al entregar tu pedido.'}</p>
        </div>
        {socio && <Link href="/chefsitos" className={css.perfil} aria-label="Ver mi perfil de Chefsitos">Mi club <ChevronRight size={14}/></Link>}
      </div>
      {hayPromociones && <p className={css.promociones} role="note">Las promociones no suman Chefsitos.</p>}
      {!socio ? <>
        <button type="button" className={css.alta} aria-pressed={alta} onClick={()=>cambiarAlta(!alta)}>
          <span>{alta && <Check size={14} strokeWidth={3}/>}</span>Registrarme después de comprar
        </button>
        {alta ? <p>Al enviar tu pedido por WhatsApp también vas a pedir el enlace para completar tu cuenta.</p> :
          <p>¿Ya sos socio? <Link href="/chefsitos?volver=carta">Iniciá sesión</Link> para usar tu saldo.</p>}
      </> : <>
        {opciones.length>0 && <div className={css.extras}>
          <h4><Gift size={15}/> Elegí un extra con tu saldo</h4>
          {opciones.map(p=>{
            const marcado = p.id===extra?.id
            return <button key={p.id} type="button" aria-pressed={marcado} disabled={!p.habilitado}
              onClick={()=>elegir(marcado ? null : {id:p.id,clave:p.platos[0].clave,puntos:p.precioPuntos,telefono:socio.telefono})}>
              <span>{p.nombre}{!p.habilitado && <small>{p.faltan ? 'Te faltan '+n(p.faltan) : 'Compra mínima $'+n(p.minimo)}</small>}</span>
              <b>{n(p.precioPuntos)} pts</b>{marcado && <Check size={15}/>}
            </button>
          })}
          {extra && seleccion && <label className={css.plato}>Una unidad para
            <select value={seleccion.clave} onChange={e=>elegir({...seleccion,clave:e.target.value})}>
              {extra.platos.map(p=><option key={p.clave} value={p.clave}>{p.nombre}</option>)}
            </select>
            <p>Sin cargo en pesos. Al confirmar te quedan {n(socio.saldo-extra.precioPuntos)} Chefsitos.</p>
          </label>}
        </div>}
        {sugerido && !opciones.some(o=>o.id===sugerido) && <p>El extra elegido no está disponible para estos platos.</p>}
      </>}
    </>}
    {seleccion && !extra && <button type="button" className={css.reintentar} onClick={()=>elegir(null)}>El extra ya no está disponible. Quitar selección</button>}
    {error && <button type="button" className={css.reintentar} onClick={recargar}><RefreshCw size={14}/> Reintentar carga del club</button>}
  </section>
}
