'use client'

import { conceptoClub } from '@/lib/club-chefsitos'

import { useMemo, useState, type FormEvent } from 'react'
import { Banknote, Check, Clock, Hash, Loader2, Minus, Package, Plus, Search, Wallet } from 'lucide-react'
import { usarCatalogo } from '@/contexto/CatalogoContexto'
import { motivoPorMonto, motivoPorProducto, puntosPorMonto, puntosPorProducto } from '@/lib/puntos-producto'

interface MovimientoAdmin {
  tipo: string
  concepto: string
  puntos: number
  saldoResultante: number | null
  fecha: string | null
  creadoPor: string | null
  nota: string | null
  pedidoId: string | null
}

interface ReglaCuenta {
  activo: boolean
  cadaPesos: number
}

interface CuentaAdmin {
  telefono: string
  nombre: string | null
  existe: boolean
  tienePin: boolean
  saldo: number
  regla: ReglaCuenta
  movimientos: MovimientoAdmin[]
}

const ETIQUETAS_MOVIMIENTO: Record<string, string> = {
  pedido: 'Pedido',
  cancelacion: 'Pedido cancelado',
  canje: 'Canje de premio',
  canje_revertido: 'Canje devuelto',
  canje_retiro: 'Bonus por retiro',
  canje_retiro_revertido: 'Bonus por retiro revertido',
  ajuste: 'Ajuste',
  ajuste_admin: 'Ajuste manual',
}

interface ResultadoBusqueda {
  nombre: string
  telefono: string
  existe: boolean
  tienePin: boolean
}

const REGLA_POR_DEFECTO: ReglaCuenta = { activo: true, cadaPesos: 20 }
const MAX_CHEFSITOS = 100_000

const numero = new Intl.NumberFormat('es-AR')

function formatearChefsitos(valor: number): string {
  return numero.format(Math.round(Number(valor) || 0))
}

function formatearPesos(valor: number): string {
  return '$' + numero.format(Math.max(0, Math.round(Number(valor) || 0)))
}

function formatearFecha(valor: string | null): string {
  if (!valor) return ''
  const fecha = new Date(valor)
  if (Number.isNaN(fecha.getTime())) return ''
  return fecha.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

/** Búsqueda tolerante a mayúsculas y tildes. */
function normalizarTexto(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function normalizarCuenta(data: Record<string, unknown> | null, telefono: string): CuentaAdmin {
  const movimientos = Array.isArray(data?.movimientos) ? (data.movimientos as MovimientoAdmin[]) : []
  const reglaCruda = (data?.regla && typeof data.regla === 'object' ? data.regla : {}) as Record<string, unknown>
  const cada = Math.floor(Number(reglaCruda.cadaPesos))
  return {
    telefono: typeof data?.telefono === 'string' ? data.telefono : telefono,
    nombre: typeof data?.nombre === 'string' ? data.nombre : null,
    existe: Boolean(data?.existe),
    tienePin: Boolean(data?.tienePin),
    saldo: Number(data?.saldo) || 0,
    regla: {
      activo: reglaCruda.activo !== false,
      cadaPesos: Number.isFinite(cada) && cada >= 1 ? Math.min(MAX_CHEFSITOS, cada) : REGLA_POR_DEFECTO.cadaPesos,
    },
    movimientos,
  }
}

export default function AjusteManualPuntos({ inicial = '', onCambio, avisoManual = false }: { inicial?: string; onCambio?:()=>void; avisoManual?: boolean } = {}) {
  const { productos, estaListoCatalogo } = usarCatalogo()

  const [telefono, setTelefono] = useState(inicial)
  const [resultados, setResultados] = useState<ResultadoBusqueda[] | null>(null)
  const [cuenta, setCuenta] = useState<CuentaAdmin | null>(null)
  const [buscando, setBuscando] = useState(false)
  const [signo, setSigno] = useState<'sumar' | 'restar'>('sumar')
  const [modo, setModo] = useState<'producto' | 'monto' | 'manual'>('producto')
  const [productoId, setProductoId] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [cantidadProducto, setCantidadProducto] = useState('1')
  const [monto, setMonto] = useState('')
  const [cantidad, setCantidad] = useState('')
  const [motivo, setMotivo] = useState('')
  const [aplicando, setAplicando] = useState(false)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [avisar, setAvisar] = useState(true)

  const cadaPesos = cuenta?.regla.cadaPesos ?? REGLA_POR_DEFECTO.cadaPesos
  const esModoProducto = signo === 'sumar' && modo === 'producto'
  const esModoMonto = signo === 'sumar' && modo === 'monto'

  const productosDisponibles = useMemo(
    () => productos.filter((p) => p.activo !== false),
    [productos]
  )

  const productoElegido = useMemo(
    () => productosDisponibles.find((p) => p.id === productoId) ?? null,
    [productosDisponibles, productoId]
  )

  const filtrados = useMemo(() => {
    const q = normalizarTexto(busqueda)
    const base = q
      ? productosDisponibles.filter((p) => normalizarTexto(p.nombre).includes(q))
      : productosDisponibles
    return base.slice(0, 40)
  }, [productosDisponibles, busqueda])

  const cantidadElegida = Math.max(1, Math.floor(Number(cantidadProducto) || 1))
  const puntosProducto = productoElegido
    ? puntosPorProducto({
        precio: productoElegido.precio,
        cantidad: cantidadElegida,
        cadaPesos,
        esCombo: productoElegido.esCombo,
      })
    : 0

  const montoNumero = Math.max(0, Number(monto) || 0)
  const puntosMonto = puntosPorMonto({ monto: montoNumero, cadaPesos })
  const puntosEfectivos = esModoProducto ? puntosProducto : esModoMonto ? puntosMonto : Number(cantidad) || 0

  /** Completa el motivo solo si el admin no escribió uno propio. */
  const sugerirMotivo = (texto: string) => {
    setMotivo((actual) => (actual.trim() === '' || actual.startsWith('Pedido: ') ? texto : actual))
  }

  const elegirProducto = (id: string, nombre: string) => {
    setProductoId(id)
    setBusqueda('')
    sugerirMotivo(motivoPorProducto(nombre, cantidadElegida))
  }

  const cambiarCantidadProducto = (valor: number, nombre: string) => {
    const siguiente = Math.min(999, Math.max(1, Math.floor(Number(valor) || 1)))
    setCantidadProducto(String(siguiente))
    sugerirMotivo(motivoPorProducto(nombre, siguiente))
  }

  const cargarCuenta = async (tel: string) => {
    const res = await fetch('/api/admin/puntos/cuenta', { method: 'POST', headers: {'Content-Type':'application/json'}, body:JSON.stringify({ telefono:tel }), cache:'no-store' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data?.error || 'No pudimos buscar la cuenta.')
    setCuenta(normalizarCuenta(data, tel))
    setResultados(null)
  }

  const elegirResultado = async (resultado: ResultadoBusqueda) => {
    setError('')
    setAviso('')
    setTelefono(resultado.telefono)
    setBuscando(true)
    try {
      await cargarCuenta(resultado.telefono)
    } catch (err) {
      setCuenta(null)
      setError(err instanceof Error ? err.message : 'No pudimos buscar la cuenta.')
    } finally {
      setBuscando(false)
    }
  }

  const buscar = async (evento?: FormEvent) => {
    evento?.preventDefault()
    setError('')
    setAviso('')

    const valor = telefono.trim()
    // Con letras se busca por nombre; sin letras se lo trata como teléfono.
    if (/\p{L}/u.test(valor)) {
      if (normalizarTexto(valor).length < 2) {
        setError('Escribí al menos 2 letras del nombre.')
        return
      }
      setBuscando(true)
      try {
        const res = await fetch('/api/admin/puntos/cuenta', { method: 'POST', headers: {'Content-Type':'application/json'}, body:JSON.stringify({ nombre:valor }), cache:'no-store' })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data?.error || 'No pudimos buscar por nombre.')
        const lista = (Array.isArray(data?.resultados) ? data.resultados : []) as ResultadoBusqueda[]
        setCuenta(null)
        if (lista.length === 1) await elegirResultado(lista[0])
        else setResultados(lista)
      } catch (err) {
        setResultados(null)
        setError(err instanceof Error ? err.message : 'No pudimos buscar por nombre.')
      } finally {
        setBuscando(false)
      }
      return
    }

    if (valor.replace(/\D/g, '').length < 8) {
      setError('Ingresá un teléfono válido o el nombre del cliente.')
      return
    }

    setBuscando(true)
    try {
      await cargarCuenta(valor)
    } catch (err) {
      setCuenta(null)
      setError(err instanceof Error ? err.message : 'No pudimos buscar la cuenta.')
    } finally {
      setBuscando(false)
    }
  }

  const aplicar = async (evento: FormEvent) => {
    evento.preventDefault()
    setError('')
    setAviso('')

    if (!cuenta) {
      setError('Buscá al cliente por teléfono o por nombre antes de aplicar un ajuste.')
      return
    }

    const n = puntosEfectivos

    if (esModoProducto) {
      if (!productoElegido) {
        setError('Elegí un producto del catálogo.')
        return
      }
      if (productoElegido.esCombo) {
        setError('Ese producto es combo/promo: se cobra, pero no suma Chefsitos. Si querés acreditarlos igual, usá Puntos manuales.')
        return
      }
      if (!Number.isFinite(n) || n <= 0 || n > MAX_CHEFSITOS) {
        setError(`Ese producto no alcanza para sumar Chefsitos (se suma 1 cada ${formatearPesos(cadaPesos)}).`)
        return
      }
    } else if (esModoMonto) {
      if (!Number.isFinite(montoNumero) || montoNumero <= 0) {
        setError('Ingresá el monto que gastó el cliente.')
        return
      }
      if (!Number.isFinite(n) || n <= 0 || n > MAX_CHEFSITOS) {
        setError(`Ese monto no alcanza para sumar Chefsitos (se suma 1 cada ${formatearPesos(cadaPesos)}).`)
        return
      }
    } else if (!Number.isInteger(n) || n <= 0 || n > MAX_CHEFSITOS) {
      setError('La cantidad tiene que ser un entero entre 1 y 100.000.')
      return
    }

    const textoMotivo = (
      motivo.trim() ||
      (esModoProducto && productoElegido
        ? motivoPorProducto(productoElegido.nombre, cantidadElegida)
        : esModoMonto
          ? motivoPorMonto(montoNumero)
          : '')
    ).trim()
    if (textoMotivo.length < 3 || textoMotivo.length > 200) {
      setError('Escribí un motivo de entre 3 y 200 caracteres.')
      return
    }

    const puntos = signo === 'sumar' ? n : -n
    if (cuenta.saldo + puntos < 0) {
      setError('El ajuste dejaría el saldo en negativo. Revisá la cantidad.')
      return
    }

    const nombre = cuenta.nombre ? `de ${cuenta.nombre} (${cuenta.telefono})` : `del teléfono ${cuenta.telefono}`
    const detalleProducto = esModoProducto && productoElegido
      ? `${cantidadElegida} × ${productoElegido.nombre} (${formatearPesos(productoElegido.precio)} c/u)\n`
      : ''
    const detalleMonto = esModoMonto
      ? `Monto gastado: ${formatearPesos(montoNumero)}\n`
      : ''
    const enviar = avisoManual && puntos > 0 ? avisar : undefined
    const confirmado = window.confirm(
      `Vas a ${signo} ${formatearChefsitos(n)} Chefsitos ${nombre}.\n` +
        detalleProducto +
        detalleMonto +
        `Saldo actual: ${formatearChefsitos(cuenta.saldo)}.\n` +
        `Motivo: ${textoMotivo}\n` +
        (enviar === undefined ? '' : enviar
          ? `El bot enviará la cantidad y el motivo por WhatsApp al ${cuenta.telefono}. Verificá el número.\n`
          : 'Sin aviso por WhatsApp.\n') +
        '\n¿Confirmás?'
    )
    if (!confirmado) return

    setAplicando(true)
    try {
      const res = await fetch('/api/admin/puntos/ajuste', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telefono: cuenta.telefono, puntos, motivo: textoMotivo, avisar: enviar }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos aplicar el ajuste.')

      const saldoNuevo = Number(data?.saldo) || 0
      const movimiento = data?.movimiento as MovimientoAdmin | undefined
      setCuenta((actual) =>
        actual
          ? {
              ...actual,
              existe: true,
              saldo: saldoNuevo,
              movimientos: movimiento ? [movimiento, ...actual.movimientos].slice(0, 20) : actual.movimientos,
            }
          : actual
      )
      onCambio?.()
      setCantidad('')
      setMonto('')
      setMotivo('')
      setProductoId('')
      setBusqueda('')
      setCantidadProducto('1')
      const resultado =
        esModoProducto && productoElegido
          ? `${productoElegido.nombre} acreditado. Saldo nuevo: ${formatearChefsitos(saldoNuevo)} Chefsitos.`
          : esModoMonto
            ? `${formatearChefsitos(n)} Chefsitos por ${formatearPesos(montoNumero)}. Saldo nuevo: ${formatearChefsitos(saldoNuevo)}.`
            : `Ajuste aplicado. Saldo nuevo: ${formatearChefsitos(saldoNuevo)} Chefsitos.`
      const estado = data.aviso
        ? data.conectado ? ' WhatsApp en cola.' : ' WhatsApp en cola. El bot no registra conexión reciente. Revisá el panel del bot.'
        : enviar === false ? ' Sin aviso por WhatsApp.' : ''
      setAviso(resultado + estado)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos aplicar el ajuste.')
    } finally {
      setAplicando(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="p-1.5 bg-chefsy/10 text-chefsy dark:text-chefsy-400 rounded-lg">
          <Wallet size={15} />
        </span>
        <div>
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
            Ajuste manual
          </h4>
          <p className="text-xs text-slate-400">
            Sumá Chefsitos por un producto, por el monto gastado o escribí la cantidad exacta. Queda registrado en el historial.
          </p>
        </div>
      </div>

      <form onSubmit={buscar} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          inputMode="search"
          autoComplete="off"
          aria-label="Buscar cliente por nombre o teléfono"
          value={telefono}
          onChange={(e) => { setTelefono(e.target.value); setResultados(null) }}
          placeholder="Nombre o teléfono del cliente"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-base text-slate-700 outline-none focus:border-chefsy focus:ring-2 focus:ring-chefsy/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 md:text-sm"
        />
        <button
          type="submit"
          disabled={buscando}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          {buscando ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
          {buscando ? 'Buscando...' : 'Buscar'}
        </button>
      </form>

      {resultados && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
          {resultados.length === 0 ? (
            <p className="px-3 py-2.5 text-xs text-slate-500 dark:text-slate-400">
              No encontramos clientes con ese nombre. Probá con el teléfono.
            </p>
          ) : (
            <>
              <p className="border-b border-slate-100 px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:border-slate-800">
                ¿Quién es?
              </p>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {resultados.map((resultado) => (
                  <li key={resultado.telefono}>
                    <button
                      type="button"
                      disabled={buscando}
                      onClick={() => void elegirResultado(resultado)}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-slate-50 disabled:opacity-60 dark:hover:bg-slate-800"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-bold text-slate-800 dark:text-slate-200">
                          {resultado.nombre}
                        </span>
                        <span className="block text-[11px] text-slate-400">{resultado.telefono}</span>
                      </span>
                      <span className={'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ' + (resultado.existe
                        ? 'bg-chefsy/10 text-chefsy dark:text-chefsy-400'
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400')}>
                        {resultado.existe ? 'Cuenta Chefsitos' : 'Sin cuenta'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}
      {aviso && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
          <Check size={14} /> {aviso}
        </div>
      )}

      {cuenta && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-700">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-slate-800 dark:text-slate-200">
                {cuenta.nombre || (cuenta.existe ? 'Sin nombre' : 'Cuenta nueva')}
              </p>
              <p className="text-[11px] text-slate-400">
                {cuenta.telefono}
                {cuenta.existe ? ` · PIN ${cuenta.tienePin ? 'creado' : 'sin crear'}` : ' · todavía no existe'}
              </p>
            </div>
            <div className="shrink-0 rounded-full bg-chefsy/10 px-2.5 py-1 text-right">
              <p className="text-[10px] font-bold uppercase tracking-wider text-chefsy dark:text-chefsy-400">Saldo</p>
              <p className="text-sm font-black leading-none text-chefsy dark:text-chefsy-400">
                {formatearChefsitos(cuenta.saldo)}
              </p>
            </div>
          </div>

          {cuenta.movimientos.length > 0 ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {cuenta.movimientos.slice(0, 5).map((m, indice) => (
                <li key={`${m.concepto}-${m.fecha}-${indice}`} className="flex items-start justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                      {ETIQUETAS_MOVIMIENTO[m.concepto] ?? conceptoClub(m.concepto)}
                    </p>
                    <p className="flex items-center gap-1 text-[11px] text-slate-400">
                      <Clock size={10} /> {formatearFecha(m.fecha)}
                      {m.creadoPor ? ` · ${m.creadoPor}` : ''}
                    </p>
                    {m.nota && (
                      <p className="mt-0.5 break-words text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                        «{m.nota}»
                      </p>
                    )}
                  </div>
                  <span
                    className={`shrink-0 text-xs font-black ${
                      m.puntos >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {m.puntos >= 0 ? '+' : '−'}
                    {formatearChefsitos(Math.abs(m.puntos))}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-2 text-xs text-slate-400">Todavía no tiene movimientos.</p>
          )}
        </div>
      )}

      {cuenta && (
        <form onSubmit={aplicar} className="space-y-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setSigno('sumar')}
              className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold transition-colors ${
                signo === 'sumar'
                  ? 'bg-emerald-500 text-white'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Plus size={12} /> Sumar
            </button>
            <button
              type="button"
              onClick={() => setSigno('restar')}
              className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold transition-colors ${
                signo === 'restar'
                  ? 'bg-red-500 text-white'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Minus size={12} /> Restar
            </button>
          </div>

          {signo === 'sumar' && (
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setModo('producto')}
                className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold transition-colors ${
                  modo === 'producto'
                    ? 'bg-chefsy text-white'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Package size={12} /> Producto
              </button>
              <button
                type="button"
                onClick={() => setModo('monto')}
                className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold transition-colors ${
                  modo === 'monto'
                    ? 'bg-chefsy text-white'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Banknote size={12} /> Monto
              </button>
              <button
                type="button"
                onClick={() => setModo('manual')}
                className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold transition-colors ${
                  modo === 'manual'
                    ? 'bg-chefsy text-white'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Hash size={12} /> Manual
              </button>
            </div>
          )}

          {signo === 'sumar' && (
            <p className="text-[11px] leading-snug text-slate-400">
              {cuenta.regla.activo
                ? 'Si el pedido ya está cargado con este teléfono, los Chefsitos se acreditan solos al entregarlo. Usá esta opción para un pedido que no está en el sistema.'
                : 'La acumulación automática está en pausa; este ajuste manual sí se acredita.'}
            </p>
          )}

          {esModoProducto ? (
            <div className="space-y-2">
              {productoElegido ? (
                <div className="space-y-2.5 rounded-xl border border-chefsy/30 bg-white p-2.5 dark:border-chefsy/40 dark:bg-slate-900">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                        {productoElegido.nombre}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {formatearPesos(productoElegido.precio)} c/u · 1 Chefsito cada {formatearPesos(cadaPesos)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setProductoId('')
                        setBusqueda('')
                      }}
                      className="shrink-0 text-[11px] font-bold text-chefsy hover:underline dark:text-chefsy-400"
                    >
                      Cambiar
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Cantidad</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Restar uno"
                        onClick={() => cambiarCantidadProducto(cantidadElegida - 1, productoElegido.nombre)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        disabled={cantidadElegida <= 1}
                      >
                        <Minus size={12} />
                      </button>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max="999"
                        step="1"
                        aria-label="Cantidad del producto"
                        value={cantidadProducto}
                        onChange={(e) => setCantidadProducto(e.target.value.replace(/\D/g, '').slice(0, 3))}
                        onBlur={() => setCantidadProducto(String(cantidadElegida))}
                        className="w-14 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-center text-sm font-bold text-slate-700 outline-none focus:border-chefsy focus:ring-2 focus:ring-chefsy/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        aria-label="Sumar uno"
                        onClick={() => cambiarCantidadProducto(cantidadElegida + 1, productoElegido.nombre)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        disabled={cantidadElegida >= 999}
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-lg bg-chefsy/5 px-2.5 py-1.5 dark:bg-chefsy/10">
                    <span className="text-[11px] text-slate-500 dark:text-slate-300">
                      {cantidadElegida} × {formatearPesos(productoElegido.precio)} = {formatearPesos(productoElegido.precio * cantidadElegida)}
                    </span>
                    <b className="shrink-0 text-xs text-chefsy dark:text-chefsy-400">
                      +{formatearChefsitos(puntosProducto)} Chefsitos
                    </b>
                  </div>

                  {productoElegido.esCombo ? (
                    <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
                      Es un combo/promo: se cobra normalmente, pero no suma Chefsitos.
                    </p>
                  ) : puntosProducto <= 0 ? (
                    <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
                      No alcanza para 1 Chefsito con la regla actual ({formatearPesos(cadaPesos)}). Probá con más cantidad o cargá los puntos a mano.
                    </p>
                  ) : null}
                </div>
              ) : (
                <>
                  <input
                    type="search"
                    aria-label="Buscar producto"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    placeholder="Buscar producto por nombre..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-700 outline-none focus:border-chefsy focus:ring-2 focus:ring-chefsy/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 md:text-sm"
                  />
                  <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                    {productosDisponibles.length === 0 && !estaListoCatalogo ? (
                      <p className="px-3 py-3 text-center text-xs text-slate-400">Cargando productos...</p>
                    ) : filtrados.length === 0 ? (
                      <p className="px-3 py-3 text-center text-xs text-slate-400">
                        {productosDisponibles.length === 0
                          ? 'Todavía no hay productos en el catálogo.'
                          : 'No encontramos productos con ese nombre.'}
                      </p>
                    ) : (
                      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filtrados.map((p) => {
                          const puntos = puntosPorProducto({
                            precio: p.precio,
                            cantidad: 1,
                            cadaPesos,
                            esCombo: p.esCombo,
                          })
                          return (
                            <li key={p.id}>
                              <button
                                type="button"
                                onClick={() => elegirProducto(p.id, p.nombre)}
                                className="flex w-full items-center justify-between gap-3 px-2.5 py-2 text-left transition-colors hover:bg-chefsy/5 dark:hover:bg-chefsy/10"
                              >
                                <span className="min-w-0">
                                  <span className="block truncate text-xs font-bold text-slate-700 dark:text-slate-200">
                                    {p.nombre}
                                  </span>
                                  <span className="block text-[11px] text-slate-400">{formatearPesos(p.precio)}</span>
                                </span>
                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    p.esCombo
                                      ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                                      : 'bg-chefsy/10 text-chefsy dark:bg-chefsy/20 dark:text-chefsy-400'
                                  }`}
                                >
                                  {p.esCombo ? 'No suma' : `+${formatearChefsitos(puntos)} pts`}
                                </span>
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Se acredita 1 Chefsito cada {formatearPesos(cadaPesos)} del producto.
                    {!busqueda && productosDisponibles.length > 40
                      ? ' Mostrando los primeros 40; escribí para buscar el resto.'
                      : ''}
                  </p>
                </>
              )}
            </div>
          ) : esModoMonto ? (
            <div className="space-y-2">
              <div className="space-y-1">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Monto gastado
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">
                    $
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="1"
                    aria-label="Monto gastado"
                    value={monto}
                    onChange={(e) => {
                      const valor = e.target.value
                      setMonto(valor)
                      const numeroMonto = Number(valor) || 0
                      sugerirMotivo(numeroMonto > 0 ? motivoPorMonto(numeroMonto) : '')
                    }}
                    placeholder="Ej.: 15000"
                    className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-7 pr-3 text-base text-slate-700 outline-none focus:border-chefsy focus:ring-2 focus:ring-chefsy/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 md:text-sm"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg bg-chefsy/5 px-2.5 py-1.5 dark:bg-chefsy/10">
                <span className="text-[11px] text-slate-500 dark:text-slate-300">
                  {formatearPesos(montoNumero)} ÷ {formatearPesos(cadaPesos)}
                </span>
                <b className="shrink-0 text-xs text-chefsy dark:text-chefsy-400">
                  +{formatearChefsitos(puntosMonto)} Chefsitos
                </b>
              </div>

              <p className="text-[11px] leading-snug text-slate-400">
                Se acredita 1 Chefsito cada {formatearPesos(cadaPesos)} gastados. Si el pedido incluye combos/promos, restalos del monto: no suman Chefsitos.
              </p>

              {montoNumero > 0 && puntosMonto <= 0 && (
                <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/30 dark:text-amber-300">
                  No alcanza para 1 Chefsito con la regla actual ({formatearPesos(cadaPesos)}).
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-1">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Cantidad de Chefsitos
              </label>
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max="100000"
                step="1"
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value)}
                placeholder="Ej.: 100"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-700 outline-none focus:border-chefsy focus:ring-2 focus:ring-chefsy/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 md:text-sm"
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Motivo
            </label>
            <input
              type="text"
              maxLength={200}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej.: compensación por la demora del pedido"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-700 outline-none focus:border-chefsy focus:ring-2 focus:ring-chefsy/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 md:text-sm"
            />
            {signo === 'sumar' && avisoManual && (
              <label className="flex items-start gap-2 py-2 text-xs font-semibold">
                <input type="checkbox" className="accent-chefsy" checked={avisar} disabled={aplicando}
                  onChange={e => setAvisar(e.target.checked)} />
                <span>Enviar cantidad y motivo por WhatsApp al {cuenta.telefono}
                  <span className="block font-normal text-slate-500 dark:text-slate-400">
                    Este envío manual funciona incluso sin PIN y con el club pausado. Verificá el número y evitá datos privados.
                  </span>
                </span>
              </label>
            )}
            {signo === 'sumar' && !avisoManual && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Si los avisos están activos, el cliente con cuenta verificada verá este motivo por WhatsApp. Evitá datos privados.
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={aplicando || (esModoProducto && (!productoElegido || puntosProducto <= 0)) || (esModoMonto && puntosMonto <= 0)}
            className={`w-full rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-all active:scale-95 disabled:opacity-60 ${
              signo === 'sumar' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
            }`}
          >
            {aplicando ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 size={14} className="animate-spin" /> Aplicando...
              </span>
            ) : (
              `${signo === 'sumar' ? 'Sumar' : 'Restar'} ${formatearChefsitos(puntosEfectivos)} Chefsitos`
            )}
          </button>
        </form>
      )}
    </div>
  )
}
