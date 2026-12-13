'use client'

import { conceptoClub } from '@/lib/club-chefsitos'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  Check,
  ArrowRight,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  Store,
  Truck,
} from 'lucide-react'
import Image from 'next/image'
import PantallaCuentaChefsitos from '@/components/chefsitos/PantallaCuentaChefsitos'
import {
  MENSAJE_PIN_PEDIDO_AL_LOCAL,
  esPinValido,
} from '@/lib/puntos-pin'
import { construirEnlaceWhatsAppPin } from '@/lib/whatsapp-pin'

interface Premio {
  id: string
  productoId: string
  nombre: string
  precioPuntos: number
  imagen: string | null
  disponible: boolean
}

interface Movimiento {
  tipo: string
  concepto: string
  puntos: number
  fecha: string | null
}

interface SolicitudPin {
  codigo: string
  estado: 'pendiente' | 'aprobada' | 'rechazada'
  creadaEn: string
  activadaEn: string | null
}

interface Cuenta {
  club: import('@/lib/club-chefsitos').PerfilClub | null
  saldo: number
  tienePin: boolean
  nombre: string | null
  movimientos: Movimiento[]
  solicitud: SolicitudPin | null
}

interface ResultadoCanje {
  premio: string
  puntosGastados: number
  saldoNuevo: number
  pedidoId: string
}

type Paso = 'telefono' | 'cuenta' | 'movimientos' | 'pin' | 'proponer' | 'codigo' | 'canje' | 'listo'
// El cliente solo puede CAMBIAR un PIN que ya existe: el inicial lo fija
// el local (migracion 014). Queda un solo modo.
type ModoPin = 'cambiar'

const ETIQUETAS_MOVIMIENTO: Record<string, string> = {
  pedido: 'Pedido',
  cancelacion: 'Pedido cancelado',
  canje: 'Canje de premio',
  canje_revertido: 'Canje devuelto',
  ajuste: 'Ajuste',
  ajuste_admin: 'Ajuste de Chefsitos',
}

const numero = new Intl.NumberFormat('es-AR')

function formatearChefsitos(valor: number): string {
  return numero.format(Math.round(Number(valor) || 0))
}

/**
 * Normaliza la solicitud de PIN que devuelve la API.
 *
 * La respuesta puede no traer solicitud (el cliente nunca propuso un PIN),
 * y su estado es siempre uno de los tres conocidos.
 */
function normalizarSolicitud(valor: unknown): SolicitudPin | null {
  if (!valor || typeof valor !== 'object') return null
  const datos = valor as Record<string, unknown>
  const codigo = typeof datos.codigo === 'string' ? datos.codigo : ''
  if (!codigo) return null
  const estado = datos.estado
  const estadoValido =
    estado === 'pendiente' || estado === 'aprobada' || estado === 'rechazada'
      ? estado
      : 'pendiente'
  return {
    codigo,
    estado: estadoValido,
    creadaEn: typeof datos.creadaEn === 'string' ? datos.creadaEn : '',
    activadaEn: typeof datos.activadaEn === 'string' ? datos.activadaEn : null,
  }
}

function formatearFecha(valor: string | null): string {
  if (!valor) return ''
  const fecha = new Date(valor)
  if (Number.isNaN(fecha.getTime())) return ''
  return fecha.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })
}

/**
 * Genera la clave de idempotencia del canje.
 *
 * Se genera UNA vez por premio elegido, no en cada intento: si el cliente
 * toca dos veces, o reintenta porque se le cortó la red, la clave se
 * mantiene y el servidor reconoce que es el mismo canje. Así no se cobra
 * dos veces.
 */
function generarClaveCanje(): string {
  const aleatorio =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 12) + Date.now().toString(36)
  return Date.now().toString(36) + aleatorio
}

function solicitarSaldo(telefono: string) {
  return fetch('/api/puntos/cuenta', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accion: 'consultar', telefono }),
    cache: 'no-store',
  })
}

export default function FlujoChefsitos() {
  const revisionCuenta = useRef(0)
  const [paso, setPaso] = useState<Paso>('telefono')
  const [telefono, setTelefono] = useState('')
  const [cuenta, setCuenta] = useState<Cuenta | null>(null)
  const [premios, setPremios] = useState<Premio[]>([])
  const [premiosActivos, setPremiosActivos] = useState(true)
  const [cargandoPremios, setCargandoPremios] = useState(true)
  const [consultando, setConsultando] = useState(false)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [modoPin, setModoPin] = useState<ModoPin>('cambiar')
  const [pinNuevo, setPinNuevo] = useState('')
  const [pinRepetir, setPinRepetir] = useState('')
  const [pinActual, setPinActual] = useState('')
  const [guardandoPin, setGuardandoPin] = useState(false)
  const [premioElegido, setPremioElegido] = useState<Premio | null>(null)
  const [pinCanje, setPinCanje] = useState('')
  const [destino, setDestino] = useState('')
  const [tipoEntrega, setTipoEntrega] = useState<'retiro' | 'delivery'>('retiro')
  const [canjeando, setCanjeando] = useState(false)
  const [resultado, setResultado] = useState<ResultadoCanje | null>(null)
  // Clave de idempotencia del canje en curso. Se genera al ELEGIR el premio
  // y se mantiene en todos los intentos hasta que el canje termina.
  const [claveCanje, setClaveCanje] = useState<string>('')
  // Opción D: el cliente propone su PIN y recibe un código de activación.
  const [pinPropuesto, setPinPropuesto] = useState('')
  const [codigoActivacion, setCodigoActivacion] = useState('')
  const [enviandoSolicitud, setEnviandoSolicitud] = useState(false)

  // Actualizar existencias después de cada canje.
  const [revisionPremios, actualizarPremios] = useState(0)
  useEffect(() => {
    let vigente = true
    fetch('/api/puntos/premios', { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data?.error || 'No pudimos cargar los premios.')
        if (!vigente) return
        setPremios(Array.isArray(data?.premios) ? data.premios : [])
        setPremiosActivos(data?.activo !== false)
      })
      .catch((err) => {
        if (vigente) setError(err?.message || 'No pudimos cargar los premios.')
      })
      .finally(() => {
        if (vigente) setCargandoPremios(false)
      })
    return () => {
      vigente = false
    }
  }, [revisionPremios])

  const limpiarMensajes = () => {
    setError('')
    setAviso('')
  }

  const irACuenta = (datos: Cuenta) => {
    revisionCuenta.current++
    setCuenta(datos)
    setPaso('cuenta')
  }

  const consultarCuenta = async (evento?: FormEvent) => {
    evento?.preventDefault()
    limpiarMensajes()
    const tel = telefono.trim()
    if (tel.replace(/\D/g, '').length < 8) {
      setError('Ingresá tu número de teléfono.')
      return
    }
    setConsultando(true)
    try {
      const res = await solicitarSaldo(tel)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos consultar tus Chefsitos.')
      irACuenta({
        club: data?.club ?? null,
        saldo: Number(data?.saldo) || 0,
        tienePin: Boolean(data?.tienePin),
        nombre: typeof data?.nombre === 'string' ? data.nombre : null,
        movimientos: Array.isArray(data?.movimientos) ? data.movimientos : [],
        solicitud: normalizarSolicitud(data?.solicitud),
      })
    } catch (err: any) {
      setError(err?.message || 'No pudimos consultar tus Chefsitos.')
    } finally {
      setConsultando(false)
    }
  }

  const abrirCanje = (premio: Premio) => {
    limpiarMensajes()
    setDestino('')
    setPremioElegido(premio)
    // La clave se genera al abrir el canje, no al confirmar: así un doble
    // toque o un reintento por timeout reutilizan la misma clave y el
    // servidor no cobra dos veces.
    setClaveCanje(generarClaveCanje())
    if (!cuenta?.tienePin) {
      // El PIN inicial lo propone el cliente y lo activa el local.
      // Antes el cliente lo creaba solo con su telefono, y eso permitia que
      // alguien que conociera el numero se quedara con la cuenta.
      setPinPropuesto('')
      setPinRepetir('')
      setPaso('proponer')
      return
    }
    setPinCanje('')
    setPaso('canje')
  }

  // Opción D: el cliente propone su PIN y la app le da un código para
  // mandarle al local por WhatsApp. El local lo activa desde el panel.
  const proponerPin = async (evento: FormEvent) => {
    evento.preventDefault()
    limpiarMensajes()

    if (!esPinValido(pinPropuesto)) {
      setError('El PIN tiene que tener 4 dígitos.')
      return
    }
    if (pinPropuesto !== pinRepetir) {
      setError('Los dos PIN no coinciden.')
      return
    }

    setEnviandoSolicitud(true)
    try {
      const res = await fetch('/api/puntos/solicitar-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telefono, pin: pinPropuesto }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos registrar tu PIN.')

      setCodigoActivacion(String(data?.codigo ?? ''))
      setPinPropuesto('')
      setPinRepetir('')
      setPaso('codigo')
    } catch (err: any) {
      setError(err?.message || 'No pudimos registrar tu PIN.')
    } finally {
      setEnviandoSolicitud(false)
    }
  }

  const guardarPin = async (evento: FormEvent) => {
    evento.preventDefault()
    limpiarMensajes()
    if (!/^\d{4}$/.test(pinNuevo)) {
      setError('El PIN tiene que ser de 4 dígitos.')
      return
    }
    if (pinNuevo !== pinRepetir) {
      setError('Los dos PIN no coinciden.')
      return
    }
    if (!/^\d{4}$/.test(pinActual)) {
      setError('Ingresá tu PIN actual.')
      return
    }

    setGuardandoPin(true)
    try {
      const res = await fetch('/api/puntos/cuenta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telefono,
          pin: pinNuevo,
          pinActual,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos guardar tu PIN.')
      setCuenta((actual) => (actual ? { ...actual, tienePin: true } : actual))
      setPinNuevo('')
      setPinRepetir('')
      setPinActual('')
            setAviso('PIN actualizado. Ya podés canjear.')
      setPaso(premioElegido ? 'canje' : 'cuenta')
    } catch (err: any) {
      setError(err?.message || 'No pudimos guardar tu PIN.')
    } finally {
      setGuardandoPin(false)
    }
  }

  const canjear = async (evento: FormEvent) => {
    evento.preventDefault()
    if (!premioElegido) return
    limpiarMensajes()
    if (!/^\d{4}$/.test(pinCanje)) {
      setError('Ingresá tu PIN de 4 dígitos.')
      return
    }

    setCanjeando(true)
    try {
      const res = await fetch('/api/puntos/canje', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telefono,
          premioId: premioElegido.id,
          pin: pinCanje,
          tipoEntrega, destino,
          idempotencyKey: claveCanje,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (data?.codigo === 'SIN_PIN') {
          // No tiene PIN: lo tiene que fijar el local.
          setAviso(MENSAJE_PIN_PEDIDO_AL_LOCAL)
          setPaso('cuenta')
        }
        // El canje ya se había cobrado antes (reintento): no es un error
        // para el cliente, ya tiene su premio.
        if (data?.codigo === 'CANJE_CANCELADO') {
          setError('Este canje se canceló. Volvé a consultar tu saldo.')
          setPaso('cuenta')
          return
        }
        if (data?.codigo === 'CANJE_YA_PROCESADO') {
          setError('Este canje ya estaba registrado. Revisá tus Chefsitos.')
          setPaso('cuenta')
          return
        }
        throw new Error(data?.error || 'No pudimos procesar el canje.')
      }
      if (!Number.isSafeInteger(data?.saldoNuevo)) {
        throw new Error('No pudimos confirmar el saldo. Reintentá sin salir de esta pantalla.')
      }
      setResultado({
        premio: String(data?.premio ?? premioElegido.nombre),
        puntosGastados: Number(data?.puntosGastados) || premioElegido.precioPuntos,
        saldoNuevo: data.saldoNuevo,
        pedidoId: String(data?.pedidoId ?? ''),
      })
      setPinCanje('')
      setPaso('listo')
      setCargandoPremios(true)
      setPremios([])
      actualizarPremios(n => n + 1)
      const revision = ++revisionCuenta.current
      setCuenta(actual => actual ? { ...actual, saldo: data.saldoNuevo } : actual)
      // Refresco silencioso del saldo y los movimientos.
      solicitarSaldo(telefono)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!d || revision !== revisionCuenta.current) return
          setCuenta({
            club: d?.club ?? null,
            saldo: Number(d?.saldo) || 0,
            tienePin: Boolean(d?.tienePin),
            nombre: typeof d?.nombre === 'string' ? d.nombre : null,
            movimientos: Array.isArray(d?.movimientos) ? d.movimientos : [],
            solicitud: normalizarSolicitud(d?.solicitud),
          })
        })
        .catch(() => undefined)
    } catch (err: any) {
      setError(err?.message || 'No pudimos procesar el canje.')
    } finally {
      setCanjeando(false)
    }
  }

  const volverATelefono = () => {
    limpiarMensajes()
    revisionCuenta.current++
    setTelefono('')
    setPinActual('')
    setPinNuevo('')
    setPinPropuesto('')
    setPinRepetir('')
    setPinCanje('')
    setCodigoActivacion('')
    setClaveCanje('')
    setCuenta(null)
    setPremioElegido(null)
    setResultado(null)
    setPaso('telefono')
  }

  return (
    <section aria-labelledby="chefsitos-titulo" className="cf-cuerpo w-full">
      {paso !== 'telefono' && paso !== 'listo' && (
        <button
          type="button"
          onClick={() => {
            limpiarMensajes()
            if (paso === 'cuenta') volverATelefono()
            else if (paso === 'canje') setPaso('cuenta')
            else if (paso === 'pin' && premioElegido && cuenta?.tienePin) setPaso('canje')
            else if (paso === 'pin' && premioElegido) { setPremioElegido(null); setPaso('cuenta') }
            else setPaso('cuenta')
          }}
          disabled={canjeando || enviandoSolicitud || guardandoPin}
          className="cf-boton cf-boton-fantasma mb-4 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
        >
          <ArrowLeft size={13} /> Volver
        </button>
      )}

      {paso === 'telefono' && (
        <div className="cf-entra">
          <div className="cf-pase cf-portada">
            <p className="cf-kicker">Programa de fidelidad</p>
            <h1 id="chefsitos-titulo" className="cf-display">Mis<br />Chefsitos</h1>
            <Image src="/burger-loca.webp" alt="" width={280} height={280} priority />
            <p className="cf-bajada">Sumá con cada pedido.<br />Canjeá por tus favoritos.</p>
          </div>

          <form onSubmit={consultarCuenta} className="cf-tarjeta mt-4 space-y-4 p-5">
            <div>
              <label
                htmlFor="chefsitos-telefono"
                className="cf-etiqueta-seccion mb-2 !text-[var(--cf-texto-2)]"
              >
                Tu teléfono
              </label>
              <input
                id="chefsitos-telefono"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                disabled={consultando}
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                placeholder="383 555 4444"
                className="cf-input"
              />
              <p className="cf-cuerpo mt-2 text-[11px] text-[var(--cf-texto-3)]">
                Usá el número con el que hiciste tus pedidos.
              </p>
            </div>

            {error && (
              <div role="alert" className="rounded-xl border border-red-500/30 bg-[var(--cf-rojo-tenue)] px-3 py-2.5 text-xs font-semibold text-[var(--cf-rojo)]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={consultando}
              className="cf-boton cf-boton-cheddar w-full px-4 py-3 text-sm"
            >
              {consultando ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 size={15} className="animate-spin" /> Buscando...
                </span>
              ) : (
                <span className="inline-flex items-center gap-2">Ver mis Chefsitos <ArrowRight size={18} /></span>
              )}
            </button>

            <p className="cf-cuerpo flex items-start gap-1.5 text-[11px] leading-relaxed text-[var(--cf-texto-3)]">
              <Lock size={12} className="mt-0.5 shrink-0" />
              Para canjear premios necesitás un PIN de 4 dígitos.
            </p>
          </form>
        </div>
      )}

      {paso === 'cuenta' && cuenta && (
        <>
          {aviso && (
            <div className="cf-brillo mb-4 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs font-semibold text-emerald-300">
              <Check size={14} /> {aviso}
            </div>
          )}
          {error && (
            <div className="mb-4 rounded-xl border border-red-500/30 bg-[var(--cf-rojo-tenue)] px-3 py-2.5 text-xs font-semibold text-[var(--cf-rojo)]">
              {error}
            </div>
          )}

          <PantallaCuentaChefsitos
            cuenta={cuenta}
            onObjetivo={async premio => {
              const revision = revisionCuenta.current
              const r = await fetch('/api/admin/puntos/club', {
                method:'POST', headers:{'Content-Type':'application/json'},
                body:JSON.stringify({accion:'objetivo',telefono,premio}),
              })
              const club = await r.json()
              if (!r.ok) throw new Error(club.error)
              if (revisionCuenta.current === revision) setCuenta(prev => prev ? {...prev,club} : prev)
            }}
            premios={premios}
            cargandoPremios={cargandoPremios}
            premiosActivos={premiosActivos}
            onElegirPremio={abrirCanje}
            onGestionarPin={() => {
              limpiarMensajes()
              if (!cuenta.tienePin) {
                // El PIN inicial lo propone el cliente y lo activa el local
                // (opción D). El cliente elige el PIN y manda el código por
                // WhatsApp; el local lo aprueba desde el panel.
                setPinPropuesto('')
                setPinRepetir('')
                setPaso('proponer')
                return
              }
              setModoPin('cambiar')
              setPinNuevo('')
              setPinRepetir('')
              setPinActual('')
              setPaso('pin')
            }}
            onConsultarOtro={volverATelefono}
            onVerMovimientos={() => setPaso('movimientos')}
          />
        </>
      )}

      {paso === 'movimientos' && cuenta && (
        <div className="cf-entra">
          <h2 id="chefsitos-titulo" className="cf-titulo mb-3 text-2xl">Actividad reciente</h2>
          <ul className="cf-tarjeta divide-y divide-[var(--cf-borde)] overflow-hidden">
            {cuenta.movimientos.map((mov, indice) => (
              <li
                key={(mov.fecha ?? '') + '-' + indice}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="cf-cuerpo truncate text-[13px] font-semibold text-white">
                    {ETIQUETAS_MOVIMIENTO[mov.concepto] ?? conceptoClub(mov.concepto)}
                  </p>
                  <p className="cf-cuerpo text-[11px] text-[var(--cf-texto-3)]">
                    {formatearFecha(mov.fecha)}
                  </p>
                </div>
                <span
                  className={
                    'cf-display shrink-0 text-lg leading-none tabular-nums ' +
                    (mov.puntos >= 0 ? 'text-[var(--cf-verde)]' : 'text-[var(--cf-texto-3)]')
                  }
                >
                  {mov.puntos >= 0 ? '+' : '−'}
                  {formatearChefsitos(Math.abs(mov.puntos))}
                </span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setPaso('cuenta')}
            className="cf-boton cf-boton-fantasma mt-4 w-full px-3 py-2.5 text-xs"
          >
            Volver a mis Chefsitos
          </button>
        </div>
      )}

      {paso === 'proponer' && (
        <div className="cf-entra">
          <div className="text-center">
            <span
              aria-hidden="true"
              className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[var(--cf-cheddar-tenue)] text-[var(--cf-cheddar)]"
            >
              <KeyRound size={24} />
            </span>
            <h2 id="chefsitos-titulo" className="cf-display mt-4 text-4xl leading-none text-white">
              Elegí tu PIN
            </h2>
            <p className="cf-cuerpo mx-auto mt-2 max-w-xs text-sm leading-relaxed text-[var(--cf-texto-2)]">
              Son 4 dígitos. Después te damos un código para mandarle al local por WhatsApp
              y que lo active.
            </p>
          </div>

          <form onSubmit={proponerPin} className="cf-tarjeta mt-6 space-y-4 p-5">
            <div>
              <label htmlFor="pin-propuesto" className="cf-etiqueta-seccion mb-2 !text-[var(--cf-texto-2)]">
                Tu PIN de 4 dígitos
              </label>
              <input
                id="pin-propuesto"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pinPropuesto}
                onChange={(e) => setPinPropuesto(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="0000"
                className="cf-input text-center font-plus-jakarta text-2xl tracking-[0.5em]"
              />
            </div>

            <div>
              <label htmlFor="pin-propuesto-repetir" className="cf-etiqueta-seccion mb-2 !text-[var(--cf-texto-2)]">
                Repetí el PIN
              </label>
              <input
                id="pin-propuesto-repetir"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pinRepetir}
                onChange={(e) => setPinRepetir(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="0000"
                className="cf-input text-center font-plus-jakarta text-2xl tracking-[0.5em]"
              />
            </div>

            {error && (
              <div role="alert" className="rounded-xl border border-red-500/30 bg-[var(--cf-rojo-tenue)] px-3 py-2.5 text-xs font-semibold text-[var(--cf-rojo)]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={enviandoSolicitud}
              className="cf-boton cf-boton-cheddar w-full px-4 py-3 text-sm"
            >
              {enviandoSolicitud ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 size={15} className="animate-spin" /> Enviando...
                </span>
              ) : (
                'Pedir mi código'
              )}
            </button>

            <p className="cf-cuerpo text-[11px] leading-relaxed text-[var(--cf-texto-3)]">
              Tu PIN queda guardado hasheado. Nadie más lo ve.
            </p>
          </form>
        </div>
      )}

      {paso === 'codigo' && (
        <div className="cf-entra">
          <div className="text-center">
            <span
              aria-hidden="true"
              className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[var(--cf-verde-tenue)] text-[var(--cf-verde)]"
            >
              <Check size={24} />
            </span>
            <h2 id="chefsitos-titulo" className="cf-display mt-4 text-4xl leading-none text-white">
              Mandá tu código
            </h2>
            <p className="cf-cuerpo mx-auto mt-2 max-w-xs text-sm leading-relaxed text-[var(--cf-texto-2)]">
              Tocá el botón, mandá el mensaje al local y te activan el PIN.
            </p>
          </div>

          <div className="cf-tarjeta mt-6 p-5 text-center">
            <p className="cf-etiqueta-seccion">Tu código de activación</p>
            <p className="cf-display mt-1 text-5xl leading-none tracking-widest text-white tabular-nums">
              {codigoActivacion}
            </p>
          </div>

          <a
            href={construirEnlaceWhatsAppPin(process.env.NEXT_PUBLIC_WHATSAPP_NEGOCIO, {
              codigo: codigoActivacion,
              telefono,
              nombre: cuenta?.nombre,
            })}
            target="_blank"
            rel="noopener noreferrer"
            className="cf-boton cf-boton-cheddar mt-4 flex w-full items-center justify-center gap-2 px-4 py-3 text-sm"
          >
            <MessageCircle size={16} /> Mandar por WhatsApp
          </a>

          <button
            type="button"
            onClick={() => setPaso('cuenta')}
            className="cf-boton cf-boton-fantasma mt-3 w-full px-3 py-2.5 text-xs"
          >
            Volver a mis Chefsitos
          </button>

          <p className="cf-cuerpo mt-4 text-[11px] leading-relaxed text-[var(--cf-texto-3)]">
            Mientras el local no lo active, tu PIN no sirve para canjear. Tus Chefsitos se siguen
            acumulando.
          </p>
        </div>
      )}

      {paso === 'pin' && (
        <div className="cf-entra">
          <div className="text-center">
            <span
              aria-hidden="true"
              className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[var(--cf-cheddar-tenue)] text-[var(--cf-cheddar)]"
            >
              <Lock size={24} />
            </span>
            <h2 id="chefsitos-titulo" className="cf-display mt-4 text-4xl leading-none text-white">
              Cambiar tu PIN
            </h2>
            <p className="cf-cuerpo mx-auto mt-2 max-w-xs text-sm leading-relaxed text-[var(--cf-texto-2)]">
              Ingresá tu PIN actual y elegí uno nuevo.
            </p>
          </div>

          <form onSubmit={guardarPin} className="cf-tarjeta mt-6 space-y-4 p-5">
            <div>
              <label htmlFor="pin-actual" className="cf-etiqueta-seccion mb-2 !text-[var(--cf-texto-2)]">
                PIN actual
              </label>
              <input
                id="pin-actual"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pinActual}
                onChange={(e) => setPinActual(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="0000"
                className="cf-input text-center font-plus-jakarta text-2xl tracking-[0.5em]"
              />
            </div>

            <div>
              <label htmlFor="pin-nuevo" className="cf-etiqueta-seccion mb-2 !text-[var(--cf-texto-2)]">
                PIN nuevo
              </label>
              <input
                id="pin-nuevo"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pinNuevo}
                onChange={(e) => setPinNuevo(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                className="cf-input text-center font-plus-jakarta text-2xl tracking-[0.5em]"
              />
            </div>

            <div>
              <label htmlFor="pin-repetir" className="cf-etiqueta-seccion mb-2 !text-[var(--cf-texto-2)]">
                Repetí el PIN
              </label>
              <input
                id="pin-repetir"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pinRepetir}
                onChange={(e) => setPinRepetir(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                className="cf-input text-center font-plus-jakarta text-2xl tracking-[0.5em]"
              />
            </div>

            {error && (
              <div role="alert" className="rounded-xl border border-red-500/30 bg-[var(--cf-rojo-tenue)] px-3 py-2.5 text-xs font-semibold text-[var(--cf-rojo)]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={guardandoPin}
              className="cf-boton cf-boton-cheddar w-full px-4 py-3 text-sm"
            >
              {guardandoPin ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 size={15} className="animate-spin" /> Guardando...
                </span>
              ) : (
                'Guardar PIN nuevo'
              )}
            </button>

            <p className="cf-cuerpo text-[11px] leading-relaxed text-[var(--cf-texto-3)]">
              Si no te acordás de tu PIN actual, pedile al local que te fije uno nuevo.
            </p>
          </form>
        </div>
      )}

      {paso === 'canje' && premioElegido && cuenta && (
        <div className="cf-entra">
          <p className="cf-etiqueta-seccion">Canjeando</p>
          <h2 id="chefsitos-titulo" className="cf-titulo mt-2 text-3xl text-white">
            {premioElegido.nombre}
          </h2>

          <div className="cf-tarjeta-brillante mt-4 flex items-center gap-4 p-4">
            {premioElegido.imagen && (
              <Image src={premioElegido.imagen} width={84} height={84} alt=""
                className="h-20 w-20 shrink-0 rounded-xl object-cover" />
            )}
            <dl className="min-w-0 flex-1 space-y-2 text-xs">
              <div className="flex flex-wrap justify-between gap-1">
                <dt>Saldo actual</dt><dd>{formatearChefsitos(cuenta.saldo)}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-1 text-[var(--cf-cheddar)]">
                <dt>Canje</dt><dd>−{formatearChefsitos(premioElegido.precioPuntos)}</dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1 border-t border-white/15 pt-2">
                <dt>Te quedan</dt>
                <dd className="cf-display text-xl">{formatearChefsitos(cuenta.saldo - premioElegido.precioPuntos)}</dd>
              </div>
            </dl>
          </div>

          <form onSubmit={canjear} className="cf-tarjeta mt-4 space-y-5 p-5">
            <div>
              <span className="cf-etiqueta-seccion mb-2 !text-[var(--cf-texto-2)]">
                ¿Cómo lo querés recibir?
              </span>
              {!!cuenta.club?.pedidos?.length && <label className="block py-3">Sumar a un pedido reciente
                <select className="block w-full rounded-xl bg-neutral-900 p-3" value={destino} disabled={canjeando} onChange={e=>setDestino(e.target.value)}>
                  <option value="">Crear un canje separado</option>
                  {cuenta.club.pedidos.map(p=>{
                    const min=cuenta.club?.reglasPremios?cuenta.club.premios[premioElegido.id]?.compraMinima??0:0
                    return <option key={p.id} disabled={p.total<min} value={p.id}>{p.hora} · ${p.total} · {p.id.slice(-6)}{p.total<min?' · Mínimo $'+min:''}</option>
                  })}
                </select>
              </label>}
              {!destino && <><div className="mt-3 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={canjeando}
                  aria-pressed={tipoEntrega === 'retiro'}
                  onClick={() => setTipoEntrega('retiro')}
                  className={
                    'cf-boton flex items-center justify-center gap-1.5 px-3 py-3 text-xs ' +
                    (tipoEntrega === 'retiro'
                      ? 'cf-boton-cheddar'
                      : 'cf-boton-fantasma')
                  }
                >
                  <Store size={14} /> Retiro
                </button>
                <button
                  type="button"
                  disabled={canjeando}
                  aria-pressed={tipoEntrega === 'delivery'}
                  onClick={() => setTipoEntrega('delivery')}
                  className={
                    'cf-boton flex items-center justify-center gap-1.5 px-3 py-3 text-xs ' +
                    (tipoEntrega === 'delivery'
                      ? 'cf-boton-cheddar'
                      : 'cf-boton-fantasma')
                  }
                >
                  <Truck size={14} /> Delivery
                </button>
              </div>
              {tipoEntrega === 'delivery' && (
                <p className="cf-cuerpo mt-2 text-[11px] text-[var(--cf-texto-3)]">
                  El local coordina la entrega del premio con vos.
                </p>
              )}</>}
            </div>

            <div>
              <label htmlFor="pin-canje" className="cf-etiqueta-seccion mb-2 !text-[var(--cf-texto-2)]">
                Tu PIN de 4 dígitos
              </label>
              <input
                id="pin-canje"
                type="password"
                inputMode="numeric"
                maxLength={4}
                autoFocus
                value={pinCanje}
                onChange={(e) => setPinCanje(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                className="cf-input text-center font-plus-jakarta text-2xl tracking-[0.5em]"
              />
            </div>

            {error && (
              <div role="alert" className="rounded-xl border border-red-500/30 bg-[var(--cf-rojo-tenue)] px-3 py-2.5 text-xs font-semibold text-[var(--cf-rojo)]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={canjeando}
              className="cf-boton cf-boton-cheddar w-full px-4 py-3 text-sm"
            >
              {canjeando ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 size={15} className="animate-spin" /> Canjeando...
                </span>
              ) : (
                'Canjear por ' + formatearChefsitos(premioElegido.precioPuntos) + ' Chefsitos'
              )}
            </button>

            <p className="cf-cuerpo text-[11px] leading-relaxed text-[var(--cf-texto-3)]">
              Al confirmar, el premio entra al panel de pedidos. Si el pedido se cancela, los Chefsitos vuelven a tu cuenta.
            </p>
          </form>
        </div>
      )}

      {paso === 'listo' && resultado && (
        <div className="cf-entra text-center">
          <span
            aria-hidden="true"
            className="cf-brillo mx-auto grid h-20 w-20 place-items-center rounded-full bg-[var(--cf-verde-tenue)] text-[var(--cf-verde)]"
          >
            <Check size={36} strokeWidth={3} />
          </span>
          <h2 id="chefsitos-titulo" className="cf-display mt-5 text-5xl leading-none text-white">
            ¡Canjeado!
          </h2>
          <p className="cf-cuerpo mt-3 text-sm text-[var(--cf-texto-2)]">
            Preparate para tu{' '}
            <span className="font-bold text-white">{resultado.premio}</span>.
          </p>

          <dl className="cf-tarjeta mt-6 space-y-2.5 p-4 text-left">
            <div className="flex items-center justify-between gap-3">
              <dt className="cf-cuerpo text-xs text-[var(--cf-texto-2)]">Chefsitos gastados</dt>
              <dd className="cf-display text-lg leading-none text-[var(--cf-cheddar)] tabular-nums">
                −{formatearChefsitos(resultado.puntosGastados)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="cf-cuerpo text-xs text-[var(--cf-texto-2)]">Saldo nuevo</dt>
              <dd className="cf-display text-lg leading-none text-[var(--cf-verde)] tabular-nums">
                {formatearChefsitos(resultado.saldoNuevo)}
              </dd>
            </div>
            {resultado.pedidoId && (
              <div className="border-t border-[var(--cf-borde)] pt-2.5">
                <dt className="cf-cuerpo text-[10px] uppercase tracking-wider text-[var(--cf-texto-3)]">
                  Pedido
                </dt>
                <dd className="cf-cuerpo mt-0.5 truncate font-mono text-[11px] text-[var(--cf-texto-2)]">
                  {resultado.pedidoId}
                </dd>
              </div>
            )}
          </dl>

          <p className="cf-cuerpo mt-4 text-[11px] text-[var(--cf-texto-3)]">
            Ya está en el panel del local para prepararlo.
          </p>

          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={() => {
                setResultado(null)
                setPremioElegido(null)
                setPaso('cuenta')
                setAviso('')
              }}
              className="cf-boton cf-boton-fantasma flex-1 px-3 py-3 text-xs"
            >
              Ver mis Chefsitos
            </button>
            <button
              type="button"
              onClick={volverATelefono}
              className="cf-boton cf-boton-cheddar flex-1 px-3 py-3 text-xs"
            >
              Listo
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
