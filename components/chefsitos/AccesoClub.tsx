'use client'

import Image from 'next/image'
import { useState, useSyncExternalStore, type FormEvent } from 'react'
import { ArrowRight, CheckCircle2, Eye, EyeOff, Gift, ShoppingBag } from 'lucide-react'
import { usarConfiguracionTienda } from '@/contexto/ConfiguracionTiendaContexto'
import { construirEnlaceWhatsAppPin, obtenerTelefonoNegocio } from '@/lib/whatsapp-pin'
import { limpiarPin } from '@/lib/puntos-pin'

export type Solicitud = {
  estado: 'pendiente' | 'verificada'
  recuperacion?: boolean
  nombre?: string | null
  codigo: string
  telefono: string
  /** Enlace de autorización para el local: viaja en el mensaje de WhatsApp. */
  enlaceAutorizacion?: string
}
export type Regla = { activo: boolean; cadaPesos: number }
type Modo = 'ingresar' | 'registro' | 'recuperar'
function suscribirHash(cambiar:()=>void) {
  window.addEventListener('hashchange', cambiar)
  return () => window.removeEventListener('hashchange', cambiar)
}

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

function Pasos({ paso, className = '' }: { paso: number; className?: string }) {
  return <div className={'cf-pasos ' + className} role="progressbar" aria-valuemin={1} aria-valuemax={3} aria-valuenow={paso} aria-label={'Paso ' + paso + ' de 3'}>
    {[1, 2, 3].map(n => <span key={n} className={'cf-paso' + (n < paso ? ' completa' : n === paso ? ' actual' : '')}><i/></span>)}
    <span className="sr-only">Paso {paso} de 3</span>
  </div>
}

export default function AccesoClub({ ultimoTelefono, regla, solicitud, enviar, ocupado, aviso, limpiar, onReproducirBienvenida }: {
  ultimoTelefono: string
  regla: Regla
  solicitud: Solicitud | null
  enviar: (datos: Record<string, unknown>) => void
  ocupado: boolean
  aviso: React.ReactNode
  limpiar: () => void
  onReproducirBienvenida?: () => void
}) {
  const { configuracion } = usarConfiguracionTienda()
  const enlaceRecuperacion = useSyncExternalStore(
    suscribirHash, () => window.location.hash === '#recuperar-pin', () => false,
  )
  const negocio = process.env.NEXT_PUBLIC_CHEFSITOS_WHATSAPP || (configuracion as {telefono_negocio?:string} | null)?.telefono_negocio || process.env.NEXT_PUBLIC_WHATSAPP_NEGOCIO
  const [modoBase, cambiar] = useState<Modo>('ingresar')
  const modo: Modo = enlaceRecuperacion ? 'recuperar' : modoBase
  const [tel, telefono] = useState(solicitud?.telefono ?? ultimoTelefono)
  const ingreso = modo === 'ingresar'
  const alta = modo === 'registro'
  // TEMPORAL (sacar): atajo de UI para previsualizar el paso 3. Saltea el paso 2 solo en pantalla;
  // el servidor sigue exigiendo la verificacion real (codigo o autorizacion del local).
  const [saltear, setSaltear] = useState(false)
  const paso3 = saltear || solicitud?.estado === 'verificada'
  function ir(m: Modo) {
    limpiar()
    if (enlaceRecuperacion) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    cambiar(m)
  }
  function presentar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const datos = Object.fromEntries(new FormData(e.currentTarget))
    enviar({ ...datos, accion: solicitud ? (paso3 ? 'completar' : 'verificar') : ingreso ? 'ingresar' : 'iniciar' })
  }

  return <div className="cf-acceso cf-entra">
    <div className="min-w-0">
      <section data-pase-club className="cf-pase cf-portada">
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
      {solicitud ? <form onSubmit={presentar} noValidate>
        <fieldset className="min-w-0 space-y-4" disabled={ocupado}>
          {!paso3 ? <>
            <Pasos paso={2}/>
            <h2 className="cf-titulo text-3xl">Verificá tu número</h2>
            <p className="cf-ayuda">Para confirmar que el número <b className="text-white">{solicitud.telefono}</b> es tuyo, abrí WhatsApp y enviá el mensaje preparado sin modificarlo. Después volvé a esta pantalla.</p>
            <a className="cf-boton cf-boton-verde cf-accion" target="_blank" rel="noopener noreferrer"
              href={construirEnlaceWhatsAppPin(negocio, solicitud)}>
              <Image src="/whatsapp-oficial.svg" alt="" width={24} height={24} aria-hidden="true" className="shrink-0"/>
              <span className="text-center leading-tight">Abrir WhatsApp y enviar mensaje de verificación</span>
            </a>
            <label className="block"><span className="cf-label">Código de verificación</span>
              <input className="cf-input text-center font-mono text-xl tracking-[.3em]" type="text" name="codigo"
                inputMode="numeric" autoComplete="one-time-code" placeholder="000000" required pattern="[0-9]{6}"
                onInput={e=>{e.currentTarget.value=e.currentTarget.value.replace(/\D/g,'').slice(0,6)}}/>
            </label>
            {aviso}
            <p className="cf-ayuda text-xs">El bot responde con un código de 6 dígitos. Ingresalo acá y tocá Verificar código. Vence en 10 minutos. Si no recibís respuesta, podés volver a abrir WhatsApp y reenviar el mensaje después de un minuto. También podés contactar al local para pedir ayuda.</p>
            <p className="cf-ayuda text-xs">Si el local autoriza la solicitud desde el chat, esta pantalla avanzará sola para que elijas tu PIN.</p>
          </> : <>
            <Pasos paso={3}/>
            <h2 className="cf-titulo text-3xl">{solicitud.recuperacion ? 'Restablecé tu PIN' : 'Completá tu cuenta'}</h2>
            <p className="cf-mensaje"><CheckCircle2 size={16}/> WhatsApp verificado · {solicitud.telefono}</p>
            <p className="cf-ayuda">Tenés 5 minutos para elegir tu PIN. {solicitud.recuperacion ? 'Se cerrarán tus sesiones anteriores.' : 'Lo vas a usar para ingresar y canjear.'}</p>
            {!solicitud.recuperacion && <label className="block"><span className="cf-label">Nombre y apellido</span>
              <input name="nombre" defaultValue={solicitud.nombre ?? ''} className="cf-input" autoComplete="off" required minLength={2} maxLength={60} placeholder="Tu nombre"/></label>}
            <CampoPin nombre="pin" etiqueta={solicitud.recuperacion ? 'Nuevo PIN' : 'Elegí tu PIN'} nuevo/>
            <CampoPin nombre="repetir" etiqueta="Repetí el PIN" nuevo/>
            {aviso}
          </>}
          <button className="cf-boton cf-boton-cheddar cf-accion">
            {ocupado ? 'Un momento…' : !paso3 ? 'Verificar código' : solicitud.recuperacion ? 'Guardar nuevo PIN' : 'Crear mi cuenta'} <ArrowRight size={18}/>
          </button>
          <button type="button" className="cf-link" onClick={()=>enviar({ accion:'cancelar' })}>Cancelar y volver al ingreso</button>
          {!paso3 && <a className="cf-boton cf-boton-fantasma cf-accion" target="_blank" rel="noopener noreferrer"
            href={'https://wa.me/' + obtenerTelefonoNegocio(negocio) + '?text=' + encodeURIComponent('Hola, necesito ayuda con el registro en Chefsitos Club.')}>
            Contactar al local
          </a>}
          {!paso3 && <button type="button" className="cf-link" onClick={()=>setSaltear(true)}>Saltear este paso (temporal)</button>}
        </fieldset>
      </form> : <>
        {modo !== 'recuperar' && <div className="cf-tabs mb-5">
          <button disabled={ocupado} aria-pressed={ingreso} onClick={()=>ir('ingresar')}>Iniciar sesión</button>
          <button disabled={ocupado} aria-pressed={alta} onClick={()=>ir('registro')}>Crear cuenta</button>
        </div>}
        {!ingreso && <Pasos paso={1} className="mb-3"/>}
        <h2 className="cf-titulo text-3xl">{ingreso ? 'Entrá al club' : alta ? 'Sumate al club' : 'Recuperá tu cuenta'}</h2>
        <p className="cf-ayuda mb-5 mt-2">{ingreso ? 'Usá tu número de WhatsApp y tu PIN de Chefsitos.' :
          alta ? 'Ingresá el WhatsApp que usás en tus pedidos. Vamos a verificarlo antes de crear tu cuenta.' :
          'Ingresá el WhatsApp de tu cuenta. En el próximo paso vas a pedir un código para confirmar que es tuyo.'}</p>
        <form key={modo} onSubmit={presentar} noValidate>
          <fieldset disabled={ocupado} className="min-w-0 space-y-4">
            <label className="block"><span className="cf-label">WhatsApp con código de área</span>
              <input name="telefono" type="tel" className="cf-input" required maxLength={25}
                autoComplete="tel-national" value={tel} onChange={e=>telefono(e.target.value)} placeholder="383 456 7890"/>
              <span className="mt-1 block text-xs text-stone-400">Sin 0 ni 15. También podés pegarlo con +54 9.</span>
            </label>
            {ingreso && <CampoPin nombre="pin" etiqueta="PIN de Chefsitos"/>}
            {aviso}
            <button className="cf-boton cf-boton-cheddar cf-accion">
              {ocupado ? 'Un momento…' : ingreso ? 'Iniciar sesión' : 'Continuar'} <ArrowRight size={18}/>
            </button>
          </fieldset>
        </form>
        <button className="cf-link mt-2" disabled={ocupado} onClick={()=>ir(ingreso ? 'recuperar' : 'ingresar')}>
          {ingreso ? 'Olvidé mi PIN' : 'Volver al inicio de sesión'}
        </button>
        {onReproducirBienvenida && <button type="button" className="cf-link mt-1" onClick={onReproducirBienvenida}>Reproducir bienvenida</button>}
      </>}
    </section>
  </div>
}
