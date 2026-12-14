'use client'

import Image from 'next/image'
import { useState, type FormEvent } from 'react'
import { ArrowRight, CheckCircle2, Eye, EyeOff, Gift, MessageCircle, RefreshCw, ShoppingBag } from 'lucide-react'
import { usarConfiguracionTienda } from '@/contexto/ConfiguracionTiendaContexto'
import { construirEnlaceWhatsAppPin } from '@/lib/whatsapp-pin'
import { limpiarPin } from '@/lib/puntos-pin'

export type Solicitud = {
  estado: 'pendiente' | 'aprobada' | 'rechazada'
  codigo: string
  telefono: string
}
export type Regla = { activo: boolean; cadaPesos: number }
type Modo = 'ingresar' | 'registro' | 'recuperar' | 'codigo'

export function CampoPin({ etiqueta, nombre, nuevo = false }: { etiqueta: string; nombre: string; nuevo?: boolean }) {
  const [visible, mostrar] = useState(false)
  return <div>
    <label htmlFor={nombre} className="cf-label">{etiqueta}</label>
    <div className="relative">
      <input id={nombre} name={nombre} type={visible ? 'text' : 'password'} inputMode="numeric"
        pattern="[0-9]{4}" required placeholder="4 dígitos"
        autoComplete={nuevo ? 'new-password' : 'current-password'}
        onInput={e => { e.currentTarget.value = limpiarPin(e.currentTarget.value) }}
        className="cf-input pr-14 tracking-[.32em] placeholder:tracking-normal"/>
      <button type="button" className="absolute inset-y-0 right-1 grid w-12 place-items-center text-stone-300"
        aria-label={(visible ? 'Ocultar ' : 'Mostrar ') + etiqueta} aria-pressed={visible} onClick={()=>mostrar(!visible)}>
        {visible ? <EyeOff size={19}/> : <Eye size={19}/>}
      </button>
    </div>
  </div>
}

export default function AccesoClub({ regla, solicitud, enviar, ocupado, aviso, limpiar }: {
  regla: Regla
  solicitud: Solicitud | null
  enviar: (datos: Record<string, unknown>) => void
  ocupado: boolean
  aviso: React.ReactNode
  limpiar: () => void
}) {
  const { configuracion } = usarConfiguracionTienda()
  const negocio = (configuracion as {telefono_negocio?:string} | null)?.telefono_negocio || process.env.NEXT_PUBLIC_WHATSAPP_NEGOCIO
  const [modo, cambiar] = useState<Modo>(solicitud?.estado === 'pendiente' ? 'codigo' : 'ingresar')
  const [tel, telefono] = useState(solicitud?.telefono ?? '')
  const ingreso = modo === 'ingresar'
  const alta = modo === 'registro'
  function ir(m: Modo) { limpiar(); cambiar(m) }
  function presentar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const datos = Object.fromEntries(new FormData(e.currentTarget))
    enviar({ ...datos, accion: modo })
  }

  return <div className="cf-acceso cf-entra">
    <div className="min-w-0">
      <section className="cf-pase cf-portada">
        <p className="cf-kicker">Club de beneficios</p>
        <h1 className="cf-display">Mis<br/>Chefsitos</h1>
        <Image src="/burger-loca.webp" alt="" width={320} height={320} priority/>
        <p className="cf-bajada">{regla.activo ? <>Sumá 1 Chefsito por cada <b>${regla.cadaPesos.toLocaleString('es-AR')}</b> en pedidos entregados.</> : 'Los canjes están en pausa. Tu saldo sigue guardado.'}</p>
      </section>
      <div className="cf-guia">
        <p><ShoppingBag/>Usá el mismo número en cada pedido, también en el local.</p>
        <p><Gift/>Elegí tu premio y confirmá el canje con tu PIN.</p>
      </div>
    </div>
    <section className="cf-tarjeta min-w-0 p-5 sm:p-7">
      {modo === 'codigo' && solicitud ? <div className="space-y-4">
        <p className="cf-kicker text-amber-300">Último paso</p>
        <h2 className="cf-titulo text-3xl">Confirmá tu WhatsApp</h2>
        <p className="cf-ayuda">Mandá este código desde el <b className="text-white">{solicitud.telefono}</b>. El local va a verificar tu número y activar tu PIN.</p>
        <div className="rounded-2xl border border-dashed border-amber-400/40 bg-amber-400/5 p-4 text-center">
          <strong className="block font-mono text-3xl tracking-widest text-amber-300">{solicitud.codigo}</strong>
          <small>Válido por 24 horas. Nunca compartas tu PIN.</small>
        </div>
        {aviso}
        <a className="cf-boton cf-boton-verde cf-accion" target="_blank" rel="noopener noreferrer"
          href={construirEnlaceWhatsAppPin(negocio, solicitud)}>
          <MessageCircle size={19}/> Enviar por WhatsApp
        </a>
        <button className="cf-boton cf-boton-fantasma cf-accion" disabled={ocupado} onClick={()=>enviar({ accion:'comprobar' })}>
          <RefreshCw size={16}/> Comprobar activación
        </button>
        <button className="cf-link" disabled={ocupado} onClick={()=>ir('ingresar')}>Volver al ingreso</button>
      </div> : <>
        {modo !== 'recuperar' && <div className="cf-tabs mb-5">
          <button disabled={ocupado} aria-pressed={ingreso} onClick={()=>ir('ingresar')}>Iniciar sesión</button>
          <button disabled={ocupado} aria-pressed={alta} onClick={()=>ir('registro')}>Crear cuenta</button>
        </div>}
        <h2 className="cf-titulo text-3xl">{ingreso ? 'Entrá al club' : alta ? 'Sumate al club' : 'Recuperá tu cuenta'}</h2>
        <p className="cf-ayuda mb-5 mt-2">{ingreso ? 'Usá tu número de WhatsApp y tu PIN de Chefsitos.' :
          'Elegí un PIN de 4 dígitos. Después vas a confirmar tu número por WhatsApp con el local.'}</p>
        {solicitud?.estado === 'aprobada' && ingreso && <p className="cf-mensaje mb-4"><CheckCircle2 size={16}/> PIN activado. Ya podés entrar.</p>}
        {solicitud?.estado === 'rechazada' && ingreso && <p className="cf-ayuda mb-4">No se aprobó la solicitud. Revisá tu número y pedí otro código.</p>}
        <form key={modo} onSubmit={presentar}>
          <fieldset disabled={ocupado} className="min-w-0 space-y-4">
            {alta && <label className="block"><span className="cf-label">Nombre y apellido</span>
              <input name="nombre" className="cf-input" autoComplete="name" required minLength={2} maxLength={60} placeholder="Tu nombre"/></label>}
            <label className="block"><span className="cf-label">WhatsApp con código de área</span>
              <input name="telefono" type="tel" className="cf-input" required maxLength={25}
                autoComplete="tel-national" value={tel} onChange={e=>telefono(e.target.value)} placeholder="383 456 7890"/>
              <span className="mt-1 block text-xs text-stone-400">Sin 0 ni 15. También podés pegarlo con +54 9.</span>
            </label>
            <CampoPin nombre="pin" etiqueta={ingreso ? 'PIN de Chefsitos' : 'Nuevo PIN'} nuevo={!ingreso}/>
            {!ingreso && <CampoPin nombre="repetir" etiqueta="Repetí el PIN" nuevo/>}
            {aviso}
            <button className="cf-boton cf-boton-cheddar cf-accion">
              {ocupado ? 'Un momento…' : ingreso ? 'Iniciar sesión' : 'Obtener código'} <ArrowRight size={18}/>
            </button>
          </fieldset>
        </form>
        <button className="cf-link mt-2" disabled={ocupado} onClick={()=>ir(ingreso ? 'recuperar' : 'ingresar')}>
          {ingreso ? 'Olvidé mi PIN' : 'Ya tengo PIN. Iniciar sesión'}
        </button>
        {solicitud?.estado === 'pendiente' && <button className="cf-link" disabled={ocupado} onClick={()=>ir('codigo')}>Ver código pendiente</button>}
      </>}
    </section>
  </div>
}
