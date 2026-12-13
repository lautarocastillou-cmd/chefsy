'use client'

import { conceptoClub } from '@/lib/club-chefsitos'

import { useState, type FormEvent } from 'react'
import { Check, Clock, KeyRound, Loader2, Minus, Plus, Search, Wallet } from 'lucide-react'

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

interface CuentaAdmin {
  telefono: string
  nombre: string | null
  existe: boolean
  tienePin: boolean
  saldo: number
  movimientos: MovimientoAdmin[]
}

const ETIQUETAS_MOVIMIENTO: Record<string, string> = {
  pedido: 'Pedido',
  cancelacion: 'Pedido cancelado',
  canje: 'Canje de premio',
  canje_revertido: 'Canje devuelto',
  ajuste: 'Ajuste',
  ajuste_admin: 'Ajuste manual',
}

const numero = new Intl.NumberFormat('es-AR')

function formatearChefsitos(valor: number): string {
  return numero.format(Math.round(Number(valor) || 0))
}

function formatearFecha(valor: string | null): string {
  if (!valor) return ''
  const fecha = new Date(valor)
  if (Number.isNaN(fecha.getTime())) return ''
  return fecha.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

function normalizarCuenta(data: Record<string, unknown> | null, telefono: string): CuentaAdmin {
  const movimientos = Array.isArray(data?.movimientos) ? (data.movimientos as MovimientoAdmin[]) : []
  return {
    telefono: typeof data?.telefono === 'string' ? data.telefono : telefono,
    nombre: typeof data?.nombre === 'string' ? data.nombre : null,
    existe: Boolean(data?.existe),
    tienePin: Boolean(data?.tienePin),
    saldo: Number(data?.saldo) || 0,
    movimientos,
  }
}

export default function AjusteManualPuntos({ inicial = '', onCambio }: { inicial?: string; onCambio?:()=>void } = {}) {
  const [telefono, setTelefono] = useState(inicial)
  const [cuenta, setCuenta] = useState<CuentaAdmin | null>(null)
  const [buscando, setBuscando] = useState(false)
  const [signo, setSigno] = useState<'sumar' | 'restar'>('sumar')
  const [cantidad, setCantidad] = useState('')
  const [motivo, setMotivo] = useState('')
  const [aplicando, setAplicando] = useState(false)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  // PIN: lo fija el local, no el cliente (ver migracion 014).
  const [pinNuevo, setPinNuevo] = useState('')
  const [pinMotivo, setPinMotivo] = useState('')
  const [fijandoPin, setFijandoPin] = useState(false)
  // Resetear un PIN que ya existe: el cliente lo olvido.
  const [resetPin, setResetPin] = useState(false)

  const buscar = async (evento?: FormEvent) => {
    evento?.preventDefault()
    setError('')
    setAviso('')

    const tel = telefono.trim()
    if (tel.replace(/\D/g, '').length < 8) {
      setError('Ingresá un teléfono válido.')
      return
    }

    setBuscando(true)
    try {
      const res = await fetch('/api/admin/puntos/cuenta', { method: 'POST', headers: {'Content-Type':'application/json'}, body:JSON.stringify({ telefono:tel }), cache:'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos buscar la cuenta.')
      setCuenta(normalizarCuenta(data, tel))
      // Si la cuenta ya tiene PIN, el panel ofrece resetearlo (el cliente
      // lo olvidó). Si no, se ofrece fijarlo por primera vez.
      setResetPin(Boolean(data?.tienePin))
    } catch (err) {
      setCuenta(null)
      setError(err instanceof Error ? err.message : 'No pudimos buscar la cuenta.')
    } finally {
      setBuscando(false)
    }
  }

  // El local fija el PIN inicial del cliente. Antes lo creaba el cliente
  // desde /chefsitos con solo su telefono, y eso permitia que alguien que
  // conociera el numero se quedara con la cuenta.
  const fijarPin = async (evento: FormEvent) => {
    evento.preventDefault()
    setError('')
    setAviso('')

    if (!cuenta) {
      setError('Buscá el teléfono antes de fijar el PIN.')
      return
    }
    if (cuenta.tienePin && !resetPin) {
      setError('Esta cuenta ya tiene PIN. Para cambiarlo, el cliente usa su PIN actual. Si lo olvidó, usá el botón de resetear.')
      return
    }
    if (!/^\d{4}$/.test(pinNuevo)) {
      setError('El PIN tiene que tener 4 dígitos.')
      return
    }
    const textoMotivo = pinMotivo.trim()
    if (textoMotivo.length < 3) {
      setError('Escribí un motivo de al menos 3 caracteres.')
      return
    }

    const nombre = cuenta.nombre ? cuenta.nombre : `el teléfono ${cuenta.telefono}`
    const encabezado = resetPin
      ? `Vas a RESETEAR el PIN de ${nombre}.\n`
      : `Vas a fijar el PIN de ${nombre}.\n`
    const confirmado = window.confirm(
      encabezado +
        `El cliente lo usa para canjear Chefsitos.\n` +
        `Motivo: ${textoMotivo}\n\n¿Confirmás?`
    )
    if (!confirmado) return

    setFijandoPin(true)
    try {
      const res = await fetch('/api/admin/puntos/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telefono: cuenta.telefono, pin: pinNuevo, motivo: textoMotivo, resetear: resetPin }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos fijar el PIN.')

      setCuenta((actual) => (actual ? { ...actual, tienePin: true } : actual))
      setPinNuevo('')
      setPinMotivo('')
      setAviso(
        resetPin
          ? 'PIN reseteado. Avisale al cliente para que pueda canjear.'
          : 'PIN fijado. Avisale al cliente para que pueda canjear.'
      )
      setResetPin(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos fijar el PIN.')
    } finally {
      setFijandoPin(false)
    }
  }

  const aplicar = async (evento: FormEvent) => {
    evento.preventDefault()
    setError('')
    setAviso('')

    if (!cuenta) {
      setError('Buscá el teléfono antes de aplicar un ajuste.')
      return
    }

    const n = Number(cantidad)
    if (!Number.isInteger(n) || n <= 0 || n > 100_000) {
      setError('La cantidad tiene que ser un entero entre 1 y 100.000.')
      return
    }

    const textoMotivo = motivo.trim()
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
    const confirmado = window.confirm(
      `Vas a ${signo} ${formatearChefsitos(n)} Chefsitos ${nombre}.\n` +
        `Saldo actual: ${formatearChefsitos(cuenta.saldo)}.\n` +
        `Motivo: ${textoMotivo}\n\n¿Confirmás?`
    )
    if (!confirmado) return

    setAplicando(true)
    try {
      const res = await fetch('/api/admin/puntos/ajuste', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telefono: cuenta.telefono, puntos, motivo: textoMotivo }),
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
      setMotivo('')
      setAviso(`Ajuste aplicado. Saldo nuevo: ${formatearChefsitos(saldoNuevo)} Chefsitos.`)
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
            Acreditá o debitá Chefsitos con un motivo. Queda registrado en el historial.
          </p>
        </div>
      </div>

      <form onSubmit={buscar} className="flex flex-col gap-2 sm:flex-row">
        <input
          type="tel"
          inputMode="tel"
          autoComplete="off"
          value={telefono}
          onChange={(e) => setTelefono(e.target.value)}
          placeholder="Teléfono del cliente"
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
        <form
          onSubmit={fijarPin}
          className="space-y-3 rounded-xl border border-amber-200/80 bg-amber-50/40 p-3 dark:border-amber-900/50 dark:bg-amber-950/20"
        >
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-amber-500/15 text-amber-700 dark:text-amber-400 rounded-lg">
              <KeyRound size={15} />
            </span>
            <div className="min-w-0">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                {cuenta.tienePin ? 'Resetear PIN del cliente' : 'Fijar PIN del cliente'}
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {cuenta.tienePin
                  ? 'El cliente olvidó su PIN. Fijale uno nuevo para que pueda canjear otra vez.'
                  : 'Esta cuenta no tiene PIN. El cliente no puede canjear hasta que se lo fijes.'}
              </p>
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              PIN de 4 dígitos
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              value={pinNuevo}
              onChange={(e) => setPinNuevo(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="0000"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-center text-lg font-black tracking-[0.4em] text-slate-700 outline-none focus:border-chefsy focus:ring-2 focus:ring-chefsy/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Motivo
            </label>
            <input
              type="text"
              maxLength={200}
              value={pinMotivo}
              onChange={(e) => setPinMotivo(e.target.value)}
              placeholder="Ej.: PIN fijado en mostrador"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-700 outline-none focus:border-chefsy focus:ring-2 focus:ring-chefsy/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 md:text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={fijandoPin}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-all hover:bg-amber-700 active:scale-95 disabled:opacity-60"
          >
            {fijandoPin ? (
              <>
                <Loader2 size={14} className="animate-spin" /> {cuenta.tienePin ? 'Reseteando...' : 'Fijando...'}
              </>
            ) : (
              <>
                <KeyRound size={14} /> {cuenta.tienePin ? 'Resetear PIN' : 'Fijar PIN'}
              </>
            )}
          </button>
        </form>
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

          <div className="space-y-1">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Motivo
            </label>
            <input
              type="text"
              maxLength={200}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ej.: compensación por pedido demorado"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-700 outline-none focus:border-chefsy focus:ring-2 focus:ring-chefsy/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 md:text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={aplicando}
            className={`w-full rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-all active:scale-95 disabled:opacity-60 ${
              signo === 'sumar' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
            }`}
          >
            {aplicando ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 size={14} className="animate-spin" /> Aplicando...
              </span>
            ) : (
              `${signo === 'sumar' ? 'Sumar' : 'Restar'} ${cantidad || '0'} Chefsitos`
            )}
          </button>
        </form>
      )}
    </div>
  )
}