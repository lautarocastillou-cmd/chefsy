'use client'

import { useEffect, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  Check,
  Gift,
  Loader2,
  Lock,
  Store,
  Truck,
} from 'lucide-react'

interface Premio {
  id: string
  productoId: string
  nombre: string
  precioPuntos: number
  disponible: boolean
}

interface Movimiento {
  tipo: string
  concepto: string
  puntos: number
  fecha: string | null
}

interface Cuenta {
  saldo: number
  tienePin: boolean
  nombre: string | null
  movimientos: Movimiento[]
}

interface ResultadoCanje {
  premio: string
  puntosGastados: number
  saldoNuevo: number
  pedidoId: string
}

type Paso = 'telefono' | 'cuenta' | 'pin' | 'canje' | 'listo'
type ModoPin = 'crear' | 'cambiar'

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

export default function FlujoChefsitos() {
  const [paso, setPaso] = useState<Paso>('telefono')
  const [telefono, setTelefono] = useState('')
  const [cuenta, setCuenta] = useState<Cuenta | null>(null)
  const [premios, setPremios] = useState<Premio[]>([])
  const [premiosActivos, setPremiosActivos] = useState(true)
  const [cargandoPremios, setCargandoPremios] = useState(true)
  const [consultando, setConsultando] = useState(false)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [modoPin, setModoPin] = useState<ModoPin>('crear')
  const [pinNuevo, setPinNuevo] = useState('')
  const [pinRepetir, setPinRepetir] = useState('')
  const [pinActual, setPinActual] = useState('')
  const [guardandoPin, setGuardandoPin] = useState(false)
  const [premioElegido, setPremioElegido] = useState<Premio | null>(null)
  const [pinCanje, setPinCanje] = useState('')
  const [tipoEntrega, setTipoEntrega] = useState<'retiro' | 'delivery'>('retiro')
  const [canjeando, setCanjeando] = useState(false)
  const [resultado, setResultado] = useState<ResultadoCanje | null>(null)
  // Clave de idempotencia del canje en curso. Se genera al ELEGIR el premio
  // y se mantiene en todos los intentos hasta que el canje termina.
  const [claveCanje, setClaveCanje] = useState<string>('')

  // Los premios se cargan al entrar a la página: si el local los cambia,
  // la próxima visita ya los muestra actualizados.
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
  }, [])

  const limpiarMensajes = () => {
    setError('')
    setAviso('')
  }

  const irACuenta = (datos: Cuenta) => {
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
      const res = await fetch(`/api/puntos/cuenta?telefono=${encodeURIComponent(tel)}`, { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos consultar tus Chefsitos.')
      irACuenta({
        saldo: Number(data?.saldo) || 0,
        tienePin: Boolean(data?.tienePin),
        nombre: typeof data?.nombre === 'string' ? data.nombre : null,
        movimientos: Array.isArray(data?.movimientos) ? data.movimientos : [],
      })
    } catch (err: any) {
      setError(err?.message || 'No pudimos consultar tus Chefsitos.')
    } finally {
      setConsultando(false)
    }
  }

  const abrirCanje = (premio: Premio) => {
    limpiarMensajes()
    setPremioElegido(premio)
    // La clave se genera al abrir el canje, no al confirmar: así un doble
    // toque o un reintento por timeout reutilizan la misma clave y el
    // servidor no cobra dos veces.
    setClaveCanje(generarClaveCanje())
    if (!cuenta?.tienePin) {
      setModoPin('crear')
      setError('Primero creá tu PIN de 4 dígitos para poder canjear.')
      setPaso('pin')
      return
    }
    setPinCanje('')
    setPaso('canje')
  }

  const guardarPin = async (evento: FormEvent) => {
    evento.preventDefault()
    limpiarMensajes()
    if (!/^\d{4}$/.test(pinNuevo)) {
      setError('El PIN tiene que ser de 4 dígitos.')
      return
    }
    if (modoPin === 'crear' && pinNuevo !== pinRepetir) {
      setError('Los dos PIN no coinciden.')
      return
    }
    if (modoPin === 'cambiar' && !/^\d{4}$/.test(pinActual)) {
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
          ...(modoPin === 'cambiar' ? { pinActual } : {}),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos guardar tu PIN.')
      setCuenta((actual) => (actual ? { ...actual, tienePin: true } : actual))
      setPinNuevo('')
      setPinRepetir('')
      setPinActual('')
      setAviso(modoPin === 'cambiar' ? 'PIN actualizado.' : 'PIN creado. Ya podés canjear.')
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
          nombre: cuenta?.nombre ?? '',
          tipoEntrega,
          idempotencyKey: claveCanje,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (data?.codigo === 'SIN_PIN') {
          setModoPin('crear')
          setPaso('pin')
        }
        // El canje ya se había cobrado antes (reintento): no es un error
        // para el cliente, ya tiene su premio.
        if (data?.codigo === 'CANJE_YA_PROCESADO') {
          setError('Este canje ya estaba registrado. Revisá tus Chefsitos.')
          setPaso('cuenta')
          return
        }
        throw new Error(data?.error || 'No pudimos procesar el canje.')
      }
      setResultado({
        premio: String(data?.premio ?? premioElegido.nombre),
        puntosGastados: Number(data?.puntosGastados) || premioElegido.precioPuntos,
        saldoNuevo: Number(data?.saldoNuevo) || 0,
        pedidoId: String(data?.pedidoId ?? ''),
      })
      setPinCanje('')
      setPaso('listo')
      // Refresco silencioso del saldo y los movimientos.
      fetch(`/api/puntos/cuenta?telefono=${encodeURIComponent(telefono)}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!d) return
          setCuenta({
            saldo: Number(d?.saldo) || 0,
            tienePin: Boolean(d?.tienePin),
            nombre: typeof d?.nombre === 'string' ? d.nombre : null,
            movimientos: Array.isArray(d?.movimientos) ? d.movimientos : [],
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
    setCuenta(null)
    setPremioElegido(null)
    setResultado(null)
    setPaso('telefono')
  }

  return (
    <section aria-labelledby="chefsitos-titulo" className="w-full">
      <div className="w-full rounded-3xl border border-stone-200 bg-white p-5 shadow-xl sm:p-6">
        {paso !== 'telefono' && paso !== 'listo' && (
          <button
            type="button"
            onClick={() => {
              limpiarMensajes()
              if (paso === 'canje') setPaso('cuenta')
              else if (paso === 'pin' && premioElegido && cuenta?.tienePin) setPaso('canje')
              else if (paso === 'pin' && premioElegido) { setPremioElegido(null); setPaso('cuenta') }
              else setPaso('cuenta')
            }}
            className="mb-2 inline-flex items-center gap-1 text-[11px] font-bold text-stone-500 hover:text-stone-800 cursor-pointer"
          >
            <ArrowLeft size={13} /> Volver
          </button>
        )}

        {paso === 'telefono' && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-[#2A6348]">Chefsy</p>
                <h2 id="chefsitos-titulo" className="mt-0.5 flex items-center gap-2 text-lg font-black leading-tight text-stone-900">
                  <Gift size={20} className="text-[#2A6348]" /> Mis Chefsitos
                </h2>
              </div>
              
            </div>
            <p className="mt-2 text-sm text-stone-500 leading-relaxed">
              Sumá Chefsitos con cada compra y canjealos por premios. Ingresá el teléfono con el que pediste.
            </p>
            <form onSubmit={consultarCuenta} className="mt-4 space-y-3">
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Teléfono</span>
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  placeholder="381 555 4444"
                  className="mt-1 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2.5 text-base text-stone-800 outline-none focus:border-[#2A6348] focus:bg-white"
                />
              </label>
              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</div>
              )}
              <button
                type="submit"
                disabled={consultando}
                className="w-full rounded-xl bg-[#2A6348] px-4 py-2.5 text-sm font-bold text-white transition-all hover:bg-[#22523b] disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {consultando && <Loader2 size={15} className="animate-spin" />}
                {consultando ? 'Buscando...' : 'Ver mis Chefsitos'}
              </button>
            </form>
            <p className="mt-3 flex items-center gap-1.5 text-[10px] text-stone-400">
              <Lock size={12} /> Para gastar Chefsitos vas a necesitar un PIN de 4 dígitos.
            </p>
          </>
        )}

        {paso === 'cuenta' && cuenta && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-[#2A6348]">Tus Chefsitos</p>
                <h2 id="chefsitos-titulo" className="mt-0.5 text-lg font-black leading-tight text-stone-900">
                  {cuenta.nombre ? `Hola, ${cuenta.nombre}` : 'Tu cuenta'}
                </h2>
                <p className="text-[11px] text-stone-400">{telefono}</p>
              </div>
              
            </div>

            <div className="mt-3 rounded-2xl bg-[#2A6348] px-4 py-3 text-white">
              <p className="text-[10px] font-bold uppercase tracking-widest text-white/70">Saldo disponible</p>
              <p className="mt-0.5 text-3xl font-black tabular-nums leading-none">
                {formatearChefsitos(cuenta.saldo)}
                <span className="ml-1.5 text-sm font-bold text-white/80">Chefsitos</span>
              </p>
            </div>

            {aviso && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                <Check size={14} /> {aviso}
              </div>
            )}
            {error && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</div>
            )}

            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50 px-3 py-2">
              <div className="flex items-center gap-2 text-xs text-stone-600">
                <Lock size={14} className={cuenta.tienePin ? 'text-[#2A6348]' : 'text-amber-600'} />
                {cuenta.tienePin ? 'PIN activo' : 'Todavía no tenés PIN'}
              </div>
              <button
                type="button"
                onClick={() => {
                  limpiarMensajes()
                  setModoPin(cuenta.tienePin ? 'cambiar' : 'crear')
                  setPinNuevo('')
                  setPinRepetir('')
                  setPinActual('')
                  setPaso('pin')
                }}
                className="text-[11px] font-bold text-[#2A6348] hover:underline cursor-pointer"
              >
                {cuenta.tienePin ? 'Cambiar PIN' : 'Crear PIN'}
              </button>
            </div>

            <div className="mt-5">
              <h3 className="text-[10px] font-black uppercase tracking-widest text-stone-400">Premios para canjear</h3>
              {cargandoPremios ? (
                <div className="flex items-center gap-2 py-4 text-xs font-semibold text-stone-400">
                  <Loader2 size={14} className="animate-spin" /> Cargando premios...
                </div>
              ) : !premiosActivos ? (
                <p className="mt-2 rounded-xl bg-stone-50 px-3 py-3 text-xs text-stone-500">
                  Los Chefsitos están en pausa por ahora. Tu saldo queda guardado.
                </p>
              ) : premios.length === 0 ? (
                <p className="mt-2 rounded-xl bg-stone-50 px-3 py-3 text-xs text-stone-500">
                  Todavía no hay premios publicados.
                </p>
              ) : (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {premios.map((premio) => {
                    const faltan = premio.precioPuntos - cuenta.saldo
                    const puede = premio.disponible && faltan <= 0
                    return (
                      <div key={premio.id} className="flex flex-col rounded-2xl border border-stone-200 bg-white p-3">
                        <Gift size={17} className="text-[#2A6348]" />
                        <p className="mt-1.5 flex-1 text-xs font-bold leading-tight text-stone-800">{premio.nombre}</p>
                        <p className="mt-1 text-sm font-black text-[#2A6348] tabular-nums">
                          {formatearChefsitos(premio.precioPuntos)}
                          <span className="ml-1 text-[9px] font-bold uppercase text-stone-400">pts</span>
                        </p>
                        <button
                          type="button"
                          disabled={!puede}
                          onClick={() => abrirCanje(premio)}
                          className="mt-2 rounded-lg bg-[#2A6348] px-2 py-1.5 text-[10px] font-bold text-white transition-all hover:bg-[#22523b] disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-500"
                        >
                          {!premio.disponible ? 'Sin stock' : puede ? 'Canjear' : `Faltan ${formatearChefsitos(faltan)}`}
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {cuenta.movimientos.length > 0 && (
              <div className="mt-5">
                <h3 className="text-[10px] font-black uppercase tracking-widest text-stone-400">Últimos movimientos</h3>
                <ul className="mt-2 divide-y divide-stone-100">
                  {cuenta.movimientos.slice(0, 6).map((mov, indice) => (
                    <li key={`${mov.fecha ?? ''}-${indice}`} className="flex items-center justify-between gap-2 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-stone-700">
                          {ETIQUETAS_MOVIMIENTO[mov.concepto] ?? mov.concepto}
                        </p>
                        <p className="text-[10px] text-stone-400">{formatearFecha(mov.fecha)}</p>
                      </div>
                      <span className={`text-xs font-black tabular-nums ${mov.puntos >= 0 ? 'text-[#2A6348]' : 'text-stone-500'}`}>
                        {mov.puntos >= 0 ? '+' : '−'}{formatearChefsitos(Math.abs(mov.puntos))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <button
              type="button"
              onClick={volverATelefono}
              className="mt-4 w-full rounded-xl border border-stone-200 px-3 py-2 text-xs font-bold text-stone-500 hover:bg-stone-50 cursor-pointer"
            >
              Consultar otro teléfono
            </button>
          </>
        )}

        {paso === 'pin' && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-[#2A6348]">Seguridad</p>
                <h2 id="chefsitos-titulo" className="mt-0.5 text-lg font-black leading-tight text-stone-900">
                  {modoPin === 'cambiar' ? 'Cambiá tu PIN' : 'Creá tu PIN'}
                </h2>
              </div>
              
            </div>
            <p className="mt-2 text-sm text-stone-500 leading-relaxed">
              {modoPin === 'cambiar'
                ? 'Ingresá tu PIN actual y elegí uno nuevo.'
                : 'El PIN protege tus Chefsitos: sin él, nadie puede canjear. Son 4 dígitos.'}
            </p>
            <form onSubmit={guardarPin} className="mt-4 space-y-3">
              {modoPin === 'cambiar' && (
                <label className="block">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">PIN actual</span>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={pinActual}
                    onChange={(e) => setPinActual(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="••••"
                    className="mt-1 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2.5 text-center text-lg font-black tracking-[0.4em] text-stone-800 outline-none focus:border-[#2A6348] focus:bg-white"
                  />
                </label>
              )}
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                  {modoPin === 'cambiar' ? 'PIN nuevo' : 'Elegí tu PIN'}
                </span>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={pinNuevo}
                  onChange={(e) => setPinNuevo(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="mt-1 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2.5 text-center text-lg font-black tracking-[0.4em] text-stone-800 outline-none focus:border-[#2A6348] focus:bg-white"
                />
              </label>
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Repetí el PIN</span>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={pinRepetir}
                  onChange={(e) => setPinRepetir(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="mt-1 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2.5 text-center text-lg font-black tracking-[0.4em] text-stone-800 outline-none focus:border-[#2A6348] focus:bg-white"
                />
              </label>
              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</div>
              )}
              <button
                type="submit"
                disabled={guardandoPin}
                className="w-full rounded-xl bg-[#2A6348] px-4 py-2.5 text-sm font-bold text-white transition-all hover:bg-[#22523b] disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {guardandoPin && <Loader2 size={15} className="animate-spin" />}
                {guardandoPin ? 'Guardando...' : modoPin === 'cambiar' ? 'Guardar PIN nuevo' : 'Crear PIN'}
              </button>
            </form>
            <p className="mt-3 text-[10px] leading-relaxed text-stone-400">
              Para crear el PIN necesitás al menos un pedido entregado con este teléfono. Si todavía no compraste, hacé tu primer pedido y volvé.
            </p>
          </>
        )}

        {paso === 'canje' && premioElegido && cuenta && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-[#2A6348]">Canje</p>
                <h2 id="chefsitos-titulo" className="mt-0.5 text-lg font-black leading-tight text-stone-900">
                  {premioElegido.nombre}
                </h2>
                <p className="mt-1 text-xs text-stone-500">
                  {formatearChefsitos(premioElegido.precioPuntos)} Chefsitos · te quedan {formatearChefsitos(cuenta.saldo)}
                </p>
              </div>
              
            </div>

            <form onSubmit={canjear} className="mt-4 space-y-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">¿Cómo lo querés recibir?</span>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTipoEntrega('retiro')}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-bold transition-all ${tipoEntrega === 'retiro' ? 'border-[#2A6348] bg-[#2A6348]/5 text-[#2A6348]' : 'border-stone-200 text-stone-500 hover:bg-stone-50'}`}
                  >
                    <Store size={14} /> Retiro
                  </button>
                  <button
                    type="button"
                    onClick={() => setTipoEntrega('delivery')}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-bold transition-all ${tipoEntrega === 'delivery' ? 'border-[#2A6348] bg-[#2A6348]/5 text-[#2A6348]' : 'border-stone-200 text-stone-500 hover:bg-stone-50'}`}
                  >
                    <Truck size={14} /> Delivery
                  </button>
                </div>
                {tipoEntrega === 'delivery' && (
                  <p className="mt-1 text-[10px] text-stone-400">El local coordina la entrega del premio con vos.</p>
                )}
              </div>

              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">Tu PIN de 4 dígitos</span>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  autoFocus
                  value={pinCanje}
                  onChange={(e) => setPinCanje(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="mt-1 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2.5 text-center text-lg font-black tracking-[0.4em] text-stone-800 outline-none focus:border-[#2A6348] focus:bg-white"
                />
              </label>
              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</div>
              )}
              <button
                type="submit"
                disabled={canjeando}
                className="w-full rounded-xl bg-[#2A6348] px-4 py-2.5 text-sm font-bold text-white transition-all hover:bg-[#22523b] disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {canjeando && <Loader2 size={15} className="animate-spin" />}
                {canjeando ? 'Canjeando...' : `Canjear por ${formatearChefsitos(premioElegido.precioPuntos)} Chefsitos`}
              </button>
              <p className="text-[10px] leading-relaxed text-stone-400">
                Al confirmar, el premio entra al panel de pedidos. Si el pedido se cancela, los Chefsitos vuelven a tu cuenta.
              </p>
            </form>
          </>
        )}

        {paso === 'listo' && resultado && (
          <div className="text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#2A6348]/10 text-[#2A6348]">
              <Check size={28} />
            </div>
            <h2 id="chefsitos-titulo" className="mt-3 text-lg font-black text-stone-900">Canje registrado</h2>
            <p className="mt-1 text-sm text-stone-500">
              Preparate para tu <span className="font-bold text-stone-800">{resultado.premio}</span>.
            </p>
            <div className="mt-4 rounded-2xl bg-stone-50 px-4 py-3 text-left">
              <div className="flex items-center justify-between text-xs">
                <span className="text-stone-500">Chefsitos gastados</span>
                <span className="font-black text-stone-800">−{formatearChefsitos(resultado.puntosGastados)}</span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-xs">
                <span className="text-stone-500">Saldo nuevo</span>
                <span className="font-black text-[#2A6348]">{formatearChefsitos(resultado.saldoNuevo)}</span>
              </div>
              {resultado.pedidoId && (
                <p className="mt-2 border-t border-stone-200 pt-2 text-[10px] text-stone-400">
                  Pedido <span className="font-mono text-stone-500">{resultado.pedidoId}</span>
                </p>
              )}
            </div>
            <p className="mt-2 text-[11px] text-stone-400">Ya está en el panel del local para prepararlo.</p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setResultado(null)
                  setPremioElegido(null)
                  setPaso('cuenta')
                  setAviso('')
                }}
                className="flex-1 rounded-xl border border-stone-200 px-3 py-2 text-xs font-bold text-stone-600 hover:bg-stone-50 cursor-pointer"
              >
                Ver mis Chefsitos
              </button>
              <button
                type="button"
                onClick={volverATelefono}
                className="flex-1 rounded-xl bg-[#2A6348] px-3 py-2 text-xs font-bold text-white hover:bg-[#22523b] cursor-pointer"
              >
                Listo
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
