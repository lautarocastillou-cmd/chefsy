'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Check, Gift, Loader2 } from 'lucide-react'
import AjusteManualPuntos from '@/components/chefsitos/AjusteManualPuntos'

interface RespuestaConfig {
  limites?: unknown
  prioridades?: Record<string, unknown>
  [clave: string]: unknown
}

const PORCENTAJE_DEFECTO = 5
const CADA_PESOS_DEFECTO = 1

export default function PanelChefsitosConfig() {
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [config, setConfig] = useState<RespuestaConfig | null>(null)
  const [activo, setActivo] = useState(true)
  const [porcentaje, setPorcentaje] = useState(String(PORCENTAJE_DEFECTO))
  const [cadaPesos, setCadaPesos] = useState(String(CADA_PESOS_DEFECTO))

  useEffect(() => {
    let vigente = true
    ;(async () => {
      try {
        const res = await fetch('/api/admin/configuracion', { cache: 'no-store' })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data?.error || 'No pudimos leer la configuración.')
        if (!vigente) return
        setConfig(data)
        const puntos = (data?.prioridades as any)?.puntos ?? {}
        setActivo(puntos.activo !== undefined ? Boolean(puntos.activo) : true)
        const pct = Number(puntos.porcentaje)
        const cada = Number(puntos.cadaPesos)
        setPorcentaje(String(Number.isFinite(pct) ? pct : PORCENTAJE_DEFECTO))
        setCadaPesos(String(Number.isFinite(cada) && cada >= 1 ? cada : CADA_PESOS_DEFECTO))
      } catch (err: any) {
        if (vigente) setError(err?.message || 'No pudimos leer la configuración.')
      } finally {
        if (vigente) setCargando(false)
      }
    })()
    return () => {
      vigente = false
    }
  }, [])

  const guardar = async () => {
    setError('')
    setOk('')
    const pct = Number(porcentaje)
    const cada = Number(cadaPesos)
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      setError('El porcentaje tiene que estar entre 0 y 100.')
      return
    }
    if (!Number.isFinite(cada) || cada < 1) {
      setError('«Cada cuántos pesos» tiene que ser 1 o más.')
      return
    }
    if (!config) {
      setError('La configuración todavía no terminó de cargar.')
      return
    }

    setGuardando(true)
    try {
      const res = await fetch('/api/admin/configuracion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          limites: config.limites,
          prioridades: {
            ...(config.prioridades ?? {}),
            puntos: { activo, porcentaje: pct, cadaPesos: cada },
          },
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos guardar la regla de Chefsitos.')
      setOk('Regla de Chefsitos guardada.')
    } catch (err: any) {
      setError(err?.message || 'No pudimos guardar la regla de Chefsitos.')
    } finally {
      setGuardando(false)
    }
  }

  // Ejemplo con un pedido de $10.000, calculado igual que en el servidor.
  const pct = Number(porcentaje)
  const cada = Number(cadaPesos)
  const ejemplo = activo && Number.isFinite(pct) && Number.isFinite(cada) && cada >= 1
    ? Math.max(0, Math.floor((10000 * pct) / 100 / cada))
    : 0

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
      <div className="border-b border-slate-100 dark:border-slate-800/60 pb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="p-2 bg-chefsy/10 text-chefsy dark:text-chefsy-400 rounded-xl">
            <Gift size={18} />
          </span>
          <div>
            <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-200">
              Chefsitos
            </h3>
            <p className="text-[11px] text-slate-400">
              Puntos que suma cada compra. Se acreditan solos al crear el pedido.
            </p>
          </div>
        </div>
        <Link
          href="/chefsitos"
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-chefsy/25 px-2.5 py-1 text-[10px] font-bold text-chefsy transition-colors hover:bg-chefsy/10 dark:border-chefsy-400/30 dark:text-chefsy-400"
        >
          Abrir canje
          <ArrowUpRight size={12} />
        </Link>
      </div>

      {cargando ? (
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-400 py-2">
          <Loader2 size={15} className="animate-spin" /> Cargando la regla actual...
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2.5">
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Sumar Chefsitos en las compras
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Si lo desactivás, se dejan de sumar. Los saldos que ya existen no se tocan.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={activo}
                onChange={(e) => setActivo(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 dark:text-slate-350 uppercase tracking-wider block">
                Porcentaje del total</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="100"
                  step="0.5"
                  value={porcentaje}
                  onChange={(e) => setPorcentaje(e.target.value)}
                  className="w-full border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-chefsy focus:border-transparent bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-100"
                />
                <span className="text-xs font-bold text-slate-400">%</span>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 dark:text-slate-350 uppercase tracking-wider block">
                Cada cuántos pesos</label>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-400">$</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  value={cadaPesos}
                  onChange={(e) => setCadaPesos(e.target.value)}
                  className="w-full border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-chefsy focus:border-transparent bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-100"
                />
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700 px-3 py-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Con esta regla, un pedido de <span className="font-bold text-slate-700 dark:text-slate-200">$10.000</span> suma
              {' '}<span className="font-black text-chefsy dark:text-chefsy-400">{ejemplo.toLocaleString('es-AR')} Chefsitos</span>.
              {' '}El cálculo se redondea siempre hacia abajo.
            </p>
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
              {error}
            </div>
          )}
          {ok && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
              <Check size={14} /> {ok}
            </div>
          )}

          <button
            type="button"
            onClick={guardar}
            disabled={guardando}
            className="w-full sm:w-auto bg-chefsy hover:bg-chefsy-700 disabled:opacity-60 text-white font-bold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all"
          >
            {guardando ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            {guardando ? 'Guardando...' : 'Guardar regla de Chefsitos'}
          </button>
        </>
      )}

      <div className="border-t border-slate-100 dark:border-slate-800/60 pt-4">
        <AjusteManualPuntos />
      </div>
    </div>
  )
}
