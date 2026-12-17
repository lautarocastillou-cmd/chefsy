'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { elegirEnCarta, tienePedidoCarta } from '@/lib/club-carta'
import { ArrowLeft, CheckCircle2, Loader2, Store, Truck } from 'lucide-react'
import AccesoClub, { CampoPin, type Regla, type Solicitud } from './AccesoClub'
import BienvenidaClub from './BienvenidaClub'
import PantallaCuentaChefsitos, { type Cuenta, type Premio } from './PantallaCuentaChefsitos'

type Estado = { cuenta: Cuenta | null; regla: Regla; solicitud?: Solicitud | null }
type Recibo = { premio: string; puntosGastados: number; saldoNuevo: number; pedidoId: string; yaProcesado: boolean; bonusRetiro?: number }
type Entrega = 'retiro' | 'delivery' | 'pedido'
type Intento = { clave: string; premio: Premio; entrega: Entrega; destino: string }
const pendiente = 'chefsitos:canje'
const fmt = (n: number) => n.toLocaleString('es-AR')

class SesionVencida extends Error {}
class OperacionRechazada extends Error {}
async function solicitar<T>(datos?: object, ruta = 'cuenta'): Promise<T> {
  const res = await fetch('/api/puntos/' + ruta, {
    method: datos ? 'POST' : 'GET', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: datos ? JSON.stringify(datos) : undefined,
    signal: AbortSignal.timeout(20000),
  }).catch(() => { throw new Error('Revisá tu conexión y volvé a intentar.') })
  const data = await res.json().catch(() => null)
  if (!data) throw new Error('No pudimos confirmar la operación. Volvé a intentar.')
  if (res.status === 410) throw new SesionVencida(data.error)
  if (data.codigo === 'SESION') throw new SesionVencida(data.error)
  if (res.status >= 400 && res.status < 500) throw new OperacionRechazada(data.error || 'Revisá los datos.')
  if (!res.ok) throw new Error(data.error || 'No pudimos completar la operación.')
  return data
}

// Solo se conserva la elección y su clave, nunca el PIN.
function conservar(intento: Intento | null, telefono?: string) {
  try {
    if (intento) sessionStorage.setItem(pendiente, JSON.stringify({ intento, telefono }))
    else sessionStorage.removeItem(pendiente)
  } catch { /* el reintento en memoria sigue disponible */ }
}
function recuperar(telefono: string) {
  try {
    const guardado = JSON.parse(sessionStorage.getItem(pendiente) || 'null')
    if (guardado?.telefono === telefono && guardado.intento?.premio?.id && guardado.intento.clave) {
      return guardado.intento as Intento
    }
  } catch { /* almacenamiento no disponible */ }
  return null
}

export default function FlujoChefsitos() {
  const router = useRouter()
  const [bandeja, mostrarBandeja] = useState(false)
  const [estado, actualizar] = useState<Estado | null>(null)
  const [premios, catalogo] = useState<Premio[] | null>(null)
  const [abierto, abrir] = useState(false)
  const [errorCatalogo, falloCatalogo] = useState(false)
  const [error, fallar] = useState('')
  const [mensaje, avisar] = useState('')
  const [ocupado, esperar] = useState(false)
  const [intento, elegir] = useState<Intento | null>(null)
  const [enviado, bloquear] = useState(false)
  const [recibo, confirmar] = useState<Recibo | null>(null)
  const [revision, refrescar] = useState(0)
  const [ultimoTelefono, recordarTelefono] = useState('')
  const [bienvenida, mostrarBienvenida] = useState(false)
  // La animación automática sale una sola vez, recién después del registro:
  // queda pendiente al completar el alta y se consume al mostrarla.
  const bienvenidaPendiente = useRef(false)
  const bienvenidaVista = useRef(false)
  function mostrarBienvenidaUnaVez() {
    if (bienvenidaVista.current) return
    bienvenidaVista.current = true
    bienvenidaPendiente.current = false
    mostrarBienvenida(true)
  }
  const enCurso = useRef(false)
  const canalSesion = useRef<BroadcastChannel | null>(null)
  const cuenta = estado?.cuenta
  const telefono = cuenta?.telefono
  const solicitud = estado?.solicitud
  const limpiar = () => { fallar(''); avisar('') }
  const volver = () => window.scrollTo({ top: 0, behavior: 'instant' })
  const olvidar = useCallback(() => {
    mostrarBienvenida(false)
    bienvenidaPendiente.current = false
    bienvenidaVista.current = false
    elegir(null); confirmar(null); bloquear(false); catalogo(null); conservar(null)
    try { sessionStorage.removeItem(elegirEnCarta) } catch { /* sin almacenamiento */ }
    actualizar(prev => prev ? { cuenta: null, regla: prev.regla } : null)
  }, [])

  useEffect(() => {
    let vigente = true
    async function iniciar() {
      const datos = await solicitar<Estado>({accion:'sesion'})
      if (!vigente) return
      mostrarBandeja(tienePedidoCarta())
      const recuperarPin = window.location.hash === '#recuperar-pin'
      if (recuperarPin && datos.cuenta) {
        recordarTelefono(datos.cuenta.telefono)
        await solicitar({ accion: 'salir' })
        datos.cuenta = null
        datos.solicitud = null
      }
      const enlace = /^#alta=([A-Z0-9]{4}-[0-9]{2})\.([a-f0-9]{64})$/.exec(window.location.hash)
      if (enlace && datos.cuenta) {
        window.history.replaceState(window.history.state,'',window.location.pathname)
        avisar('Ya tenés una sesión abierta. Si el enlace es para otro número, cerrá sesión y volvé a abrirlo desde WhatsApp.')
      }
      if (enlace && !datos.cuenta) {
        try {
          const alta = await solicitar<Solicitud | {estado:'ingresar';telefono:string}>({
            accion:'abrir-alta',referencia:enlace[1],token:enlace[2],
          }, 'solicitar-pin')
          if (alta.estado === 'ingresar') {
            datos.solicitud = null
            recordarTelefono(alta.telefono)
            avisar('Tu cuenta ya existe. Ingresá con tu PIN.')
          } else datos.solicitud = alta
        } catch (e) { fallar(e instanceof Error ? e.message : 'No pudimos abrir el enlace.') }
        window.history.replaceState(window.history.state,'',window.location.pathname)
      }
      return datos
    }
    iniciar().then(datos => {
      if (!datos) return
      if (!vigente) return
      actualizar(datos)
      const previo = datos.cuenta && recuperar(datos.cuenta.telefono)
      if (previo) { elegir(previo); bloquear(true) }
    }).catch(e => { if (vigente) fallar(e.message) })
    return () => { vigente = false }
  }, [])

  useEffect(() => {
    if (!telefono) return
    let vigente = true
    solicitar<{premios: Premio[]; abierto: boolean}>(undefined, 'premios').then(datos => {
      if (vigente) { catalogo(datos.premios); abrir(datos.abierto); falloCatalogo(false) }
    }).catch(e => {
      if (!vigente) return
      if (e instanceof SesionVencida) { olvidar(); fallar(e.message) }
      else falloCatalogo(true)
    })
    return () => { vigente = false }
  }, [telefono, revision, olvidar])

  // WhatsApp puede abrir el enlace en la misma pestaña.
  useEffect(() => {
    const abrir = () => { if (window.location.hash.startsWith('#alta=')) window.location.reload() }
    window.addEventListener('hashchange', abrir)
    return () => window.removeEventListener('hashchange', abrir)
  }, [])

  useEffect(() => {
    if (solicitud?.estado !== 'pendiente') return
    let vigente = true
    const id = setInterval(() => {
      if (document.visibilityState === 'hidden') return
      solicitar<Estado>({ accion: 'sesion' }).then(datos => {
        if (!vigente || enCurso.current) return
        if (datos.cuenta) { actualizar(datos); return }
        if (datos.solicitud?.estado === 'verificada') {
          actualizar(prev => prev ? { ...prev, solicitud: datos.solicitud } : prev)
          avisar('Tu WhatsApp está verificado. Elegí tu PIN para terminar.')
        } else if (datos.solicitud) {
          actualizar(prev => prev ? { ...prev, solicitud: datos.solicitud } : prev)
        } else {
          avisar('Si ya abriste el enlace, continuá en esa ventana. Si venció, pedí uno nuevo.')
          actualizar(prev => prev ? { ...prev, solicitud: null } : prev)
        }
      }).catch(() => { /* el próximo ciclo reintenta */ })
    }, 7000)
    return () => { vigente = false; clearInterval(id) }
  }, [solicitud?.codigo, solicitud?.estado])

  useEffect(() => {
    const canal = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('chefsitos') : null
    canalSesion.current = canal
    if (canal) canal.onmessage = () => window.location.reload()
    const restaurar = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload() }
    window.addEventListener('pageshow', restaurar)
    return () => { canalSesion.current = null; canal?.close(); window.removeEventListener('pageshow', restaurar) }
  }, [])

  function sincronizar() {
    canalSesion.current?.postMessage('sesion')
  }

  async function ejecutar(accion: () => Promise<void>) {
    if (enCurso.current) return
    enCurso.current = true
    esperar(true); limpiar()
    try { await accion() }
    catch (e) {
      if (e instanceof SesionVencida) olvidar()
      fallar(e instanceof Error ? e.message : 'No pudimos completar la operación.')
    } finally { esperar(false); enCurso.current = false }
  }

  function volverAPedido() {
    if (tienePedidoCarta() && new URLSearchParams(window.location.search).get('volver')==='carta') router.replace('/carta?pedido=1')
  }

  async function ingresar(datos: object) {
    await solicitar(datos)
    sincronizar()
    const nuevo = await solicitar<Estado>({ accion: 'sesion' })
    if (!nuevo.cuenta) throw new Error('No se pudo mantener la sesión. Habilitá las cookies e intentá nuevamente.')
    actualizar(nuevo)
    recordarTelefono('')
  }

  function acceso(datos: Record<string, unknown>) {
    void ejecutar(async () => {
      if (datos.accion === 'ingresar') {
        await ingresar(datos)
        if (bienvenidaPendiente.current) mostrarBienvenidaUnaVez()
        volverAPedido()
      } else if (datos.accion === 'completar' || datos.accion === 'cancelar') {
        if (datos.accion === 'completar') {
          if (!solicitud?.recuperacion && (typeof datos.nombre !== 'string' || datos.nombre.trim().length < 2)) {
            throw new Error('Ingresá tu nombre y apellido.')
          }
          if (!/^\d{4}$/.test(String(datos.pin ?? ''))) throw new Error('Ingresá un PIN de 4 dígitos.')
          if (!/^\d{4}$/.test(String(datos.repetir ?? ''))) throw new Error('Repetí el PIN de 4 dígitos.')
          if (datos.pin !== datos.repetir) throw new Error('Los PIN no coinciden. Revisalos e ingresalos de nuevo.')
        }
        await solicitar({ ...datos, referencia: solicitud?.codigo }, 'solicitar-pin')
        if (datos.accion === 'completar' && solicitud && !solicitud.recuperacion) {
          bienvenidaPendiente.current = true
          try {
            await ingresar({ accion: 'ingresar', telefono: solicitud.telefono, pin: datos.pin })
            mostrarBienvenidaUnaVez()
            volver()
            return
          } catch {
            // El alta ya se confirmó. Si falla la sesión, ofrecer el ingreso manual.
          }
        }
        recordarTelefono(solicitud?.telefono ?? '')
        actualizar(prev => prev && { ...prev, solicitud: null })
        if (datos.accion === 'completar') {
          avisar(solicitud?.recuperacion ? 'PIN actualizado. Iniciá sesión con tu PIN nuevo.' : 'Cuenta creada. Ya podés iniciar sesión.')
          sincronizar()
        }
      } else {
        if (datos.accion === 'reenviar') {
          await solicitar({ accion: 'reenviar', referencia: solicitud?.codigo }, 'solicitar-pin')
          actualizar(prev => prev?.solicitud ? { ...prev, solicitud: { ...prev.solicitud, enviado: false, reenviar: false } } : prev)
          avisar('Pediste un enlace nuevo. Usá el último que recibas.')
          return
        }
        const paso = await solicitar<Solicitud>({ ...datos, referencia: solicitud?.codigo }, 'solicitar-pin')
        if (window.location.hash === '#recuperar-pin') window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
        actualizar(prev => prev && { ...prev, solicitud: paso })
      }
      volver()
    })
  }

  async function gestionar(datos: Record<string, unknown>) {
    return ejecutar(async () => {
      if (datos.accion === 'salir' || datos.accion === 'pin') {
        if (datos.accion === 'pin' && datos.pin !== datos.repetir) throw new Error('Los PIN no coinciden.')
        await solicitar(datos)
        olvidar(); sincronizar(); volver()
        if (datos.accion === 'pin') avisar('PIN actualizado. Iniciá sesión con tu PIN nuevo.')
      } else if (datos.accion === 'perfil') {
        const { nombre } = await solicitar<{nombre:string}>(datos)
        actualizar(prev => prev?.cuenta ? { ...prev, cuenta: { ...prev.cuenta, nombre } } : prev)
        avisar('Nombre actualizado.')
      } else {
        const nuevo = await solicitar<Estado>(datos)
        actualizar(nuevo)
        if (datos.accion === 'objetivo') avisar(datos.premio ? 'Objetivo guardado.' : 'Objetivo quitado.')
        else { falloCatalogo(false); refrescar(n=>n+1) }
      }
    })
  }

  function canjear(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!intento || !cuenta) return
    const pin = new FormData(e.currentTarget).get('pin')
    void ejecutar(async () => {
      conservar(intento, telefono); bloquear(true)
      const resultado = await solicitar<Recibo>({
        pin, premioId: intento.premio.id, idempotencyKey: intento.clave,
        destino: intento.destino, tipoEntrega: intento.entrega,
      }, 'canje').catch(e => {
        if (e instanceof OperacionRechazada) { bloquear(false); conservar(null) }
        throw e
      })
      if (!Number.isSafeInteger(resultado.saldoNuevo)) throw new Error('No pudimos confirmar el saldo. Reintentá este canje.')
      conservar(null); confirmar(resultado); bloquear(false); volver()
      actualizar(prev => prev?.cuenta ? { ...prev, cuenta:{ ...prev.cuenta, saldo: resultado.saldoNuevo } } : prev)
      catalogo(null); refrescar(n=>n+1)
      const nuevo = await solicitar<Estado>({ accion: 'consultar' })
      actualizar(nuevo)
    })
  }

  const aviso = error ? <p className="cf-mensaje cf-error" role="alert">{error}</p> :
    mensaje ? <p className="cf-mensaje" role="status">{mensaje}</p> : null
  if (!estado) return <div className="cf-centro text-center">
    {error ? <>{aviso}<button className="cf-link" onClick={()=>window.location.reload()}>Reintentar</button></> :
      <p role="status" className="cf-accion"><Loader2 className="animate-spin" size={18}/> Cargando el club…</p>}
  </div>
  if (!cuenta) return <>
    {bienvenida && <BienvenidaClub nombre={null} terminar={() => mostrarBienvenida(false)}/>}
    <AccesoClub key={(solicitud?.codigo ?? '') + solicitud?.estado} regla={estado.regla}
    ultimoTelefono={ultimoTelefono} solicitud={solicitud ?? null} ocupado={ocupado} enviar={acceso} limpiar={limpiar} aviso={aviso}/>
  </>
  if (!intento) return <>
    {bienvenida && <BienvenidaClub nombre={cuenta.nombre} terminar={() => {
      mostrarBienvenida(false)
      volverAPedido()
    }}/>}
    {bandeja && <button className="cf-boton cf-boton-cheddar cf-accion mb-4" onClick={()=>router.push('/carta?pedido=1')}>Volver a mi pedido</button>}
    <PantallaCuentaChefsitos cuenta={cuenta} premios={premios ?? []} regla={estado.regla}
    cargandoPremios={premios === null} errorCatalogo={errorCatalogo} abierto={abierto} gestionar={gestionar} ocupado={ocupado}
    aviso={aviso} limpiar={limpiar} onElegirPremio={premio=>{
      if (premio.id.startsWith('extra:')) {
        try { sessionStorage.setItem(elegirEnCarta,JSON.stringify({id:premio.id,nombre:premio.nombre,compatibles:premio.compatibles,telefono:cuenta.telefono,vence:Date.now()+7200000})) } catch { /* selección en la carta */ }
        router.push('/carta?pedido=1')
        return
      }
      limpiar(); elegir({ premio, clave: crypto.randomUUID(), entrega: 'retiro', destino: '' }); volver()
    }}/></>

  const { premio, entrega, destino } = intento
  const minimo = cuenta.club?.reglasPremios ? cuenta.club.premios[premio.id]?.compraMinima ?? 0 : 0
  const pedidos = cuenta.club?.pedidos ?? []
  function cerrar() {
    elegir(null); confirmar(null); conservar(null); bloquear(false); limpiar(); volver()
  }
  return <section className="cf-centro cf-entra">
    {recibo ? <div className="cf-tarjeta space-y-5 p-6 text-center">
      <CheckCircle2 className="mx-auto text-emerald-400" size={54}/>
      <h1 className="cf-titulo text-4xl">{recibo.yaProcesado ? 'Canje ya confirmado' : '¡Premio confirmado!'}</h1>
      <p className="text-lg font-bold">{recibo.premio || premio.nombre}</p>
      <p className="cf-ayuda">{destino ? 'Lo sumamos a tu pedido.' : entrega === 'delivery' ? 'El local va a coordinar el envío con vos. El envío no está incluido en el canje: se cobra aparte.' : 'Retiralo en el local con este número.'}</p>
      <p className="break-all font-mono text-amber-300">#{recibo.pedidoId}</p>
      <p className="cf-ayuda">Usaste {fmt(recibo.puntosGastados)} Chefsitos.{recibo.bonusRetiro ? ' Sumaste +' + fmt(recibo.bonusRetiro) + ' por retirar en el local.' : ''} Tu saldo es {fmt(cuenta.saldo)}.</p>
      {aviso}
      <button disabled={ocupado} onClick={cerrar} className="cf-boton cf-boton-cheddar cf-accion">Volver a premios</button>
    </div> : <>
      <button disabled={ocupado} className="mb-4 inline-flex items-center gap-2 text-sm font-bold" onClick={cerrar}><ArrowLeft size={16}/> Volver a premios</button>
      <form onSubmit={canjear} noValidate className="cf-tarjeta space-y-5 p-5 sm:p-7">
        <p className="cf-kicker text-amber-300">Confirmá tu canje</p>
        <h1 className="cf-titulo break-words text-3xl">{premio.nombre}</h1>
        <div className="cf-resumen">
          <span>Saldo actual <b>{fmt(cuenta.saldo)}</b></span>
          <span>Premio <b>−{fmt(premio.precioPuntos)}</b></span>
          <span>Te quedan <b>{fmt(Math.max(0,cuenta.saldo-premio.precioPuntos))}</b></span>
        </div>
        <fieldset disabled={ocupado || enviado} className="space-y-2">
          <legend className="cf-label">¿Cómo lo recibís?</legend>
          {(['retiro','delivery'] as const).map(tipo=><button key={tipo} type="button" aria-pressed={entrega===tipo}
            className="cf-entrega" onClick={()=>elegir({...intento, entrega:tipo, destino:''})}>
            {tipo==='retiro' ? <><Store size={18}/> Retiro en el local <span className="font-bold text-emerald-300">+15 Chefsitos</span></> : <><Truck size={18}/> Envío a coordinar con el local <span className="font-normal opacity-80">(no incluido en el canje: se cobra aparte)</span></>}
          </button>)}
          {pedidos.map(p=><button key={p.id} type="button" className="cf-entrega" disabled={p.total<minimo} aria-pressed={destino===p.id}
            onClick={()=>elegir({...intento,entrega:'pedido',destino:p.id})}>
            Sumar al pedido de las {p.hora} · ${fmt(p.total)} {p.total<minimo && '(mínimo $'+fmt(minimo)+')'}
          </button>)}
        </fieldset>
        {entrega==='delivery' && !destino && <p className="cf-ayuda">El canje cubre el premio, no el envío: el local coordina la entrega y el envío se cobra igual.</p>}
        {entrega==='retiro' && !destino && <p className="cf-ayuda">Al retirar en el local sumás +15 Chefsitos extra al confirmar el canje.</p>}
        {enviado && <p className="cf-ayuda">Si se cortó la conexión, reintentá acá para evitar un segundo canje. Antes de iniciar otro, revisá tu actividad.</p>}
        <CampoPin nombre="pin" etiqueta="Confirmá con tu PIN"/>
        {aviso}
        <button disabled={ocupado} className="cf-boton cf-boton-cheddar cf-accion">
          {ocupado ? 'Confirmando…' : enviado ? 'Reintentar el mismo canje' : 'Canjear por ' + fmt(premio.precioPuntos) + ' Chefsitos'}
        </button>
      </form>
    </>}
  </section>
}
