'use client'

import { useEffect, useState } from 'react'
import { Check, Gift, Info, Loader2 } from 'lucide-react'
import { CartelChefsitos } from '@/components/chefsitos/AnuncioChefsitos'
import { CANTIDAD_ANUNCIO, textoAnuncio } from '@/lib/anuncio-chefsitos'
import AjusteManualPuntos from '@/components/chefsitos/AjusteManualPuntos'
import PanelSolicitudesPin from '@/components/chefsitos/PanelSolicitudesPin'

interface RespuestaConfig {
  limites?: unknown
  prioridades?: Record<string, unknown>
  [clave: string]: unknown
}

interface ReglaPuntos {
  activo: boolean
  cadaPesos: number
  anuncioActivo: boolean
  cantidadAnuncio: number
}

const CADA_PESOS_DEFECTO = 20
const TOTAL_EJEMPLO = 10000

export default function PanelChefsitosConfig({ soloRegla = false }: { soloRegla?: boolean } = {}) {
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [config, setConfig] = useState<RespuestaConfig | null>(null)
  const [activo, setActivo] = useState(true)
  const [anuncioActivo, setAnuncioActivo] = useState(true)
  const [cantidad, setCantidad] = useState(String(CANTIDAD_ANUNCIO))
  const [previa, setPrevia] = useState(false)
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
        const puntos = ((data?.prioridades as any)?.puntos ?? {}) as Partial<ReglaPuntos>
        setActivo(puntos.activo !== undefined ? Boolean(puntos.activo) : true)
        setAnuncioActivo(puntos.anuncioActivo !== false)
        setCantidad(String(puntos.cantidadAnuncio ?? CANTIDAD_ANUNCIO))
        const cada = Number(puntos.cadaPesos)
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
    if (!reglaValida || !cantidadValida) {
      setError('Ingresá números enteros entre 1 y 100.000 para los pesos y los Chefsitos.')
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
            puntos: { activo, cadaPesos: cada, anuncioActivo, cantidadAnuncio: Number(cantidad) },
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

  const cada = Number(cadaPesos)
  const reglaValida = Number.isInteger(cada) && cada >= 1 && cada <= 100000
  const cantidadValida = Number.isInteger(Number(cantidad)) && Number(cantidad) >= 1 && Number(cantidad) <= 100000
  const mensaje = reglaValida && cantidadValida ? textoAnuncio(cada, Number(cantidad)) : ''
  const ejemplo = activo && reglaValida ? Math.floor(TOTAL_EJEMPLO / Math.floor(cada)) : 0

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
      <div className="border-b border-slate-100 dark:border-slate-800/60 pb-3 flex items-center gap-2.5">
        <span className="p-2 bg-chefsy/10 text-chefsy dark:text-chefsy-400 rounded-xl">
          <Gift size={18} />
        </span>
        <div>
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-200">
            Regla de acumulación
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Cuántos Chefsitos suma cada compra. Se acreditan al entregar el pedido.
          </p>
        </div>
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
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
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

          <div className="space-y-2">
            <label
              htmlFor="chefsitos-cada-pesos"
              className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider"
            >
              Cada cuántos pesos gana 1 Chefsito
            </label>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-400">$</span>
              <input
                id="chefsitos-cada-pesos"
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                value={cadaPesos}
                onChange={(e) => setCadaPesos(e.target.value)}
                aria-describedby="chefsitos-cada-pesos-ayuda"
                className="w-full border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-chefsy focus:border-transparent bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-100"
              />
              <span className="shrink-0 text-xs font-bold text-slate-400">= 1 Chefsito</span>
            </div>
            <p id="chefsitos-cada-pesos-ayuda" className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Con esta regla, un pedido de <span className="font-bold text-slate-700 dark:text-slate-200">$10.000</span> suma
              {' '}<span className="font-black text-chefsy dark:text-chefsy-400">{ejemplo.toLocaleString('es-AR')} Chefsitos</span>.
              {' '}El cálculo se redondea siempre hacia abajo.
            </p>
            <p className="flex items-start gap-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              <Info size={13} className="mt-0.5 shrink-0" />
              <span>
                Los productos marcados como <span className="font-bold text-slate-700 dark:text-slate-200">combo o promo especial</span>{' '}
                se cobran normalmente, pero no suman Chefsitos. Este descuento se aplica solo a esos ítems.
              </span>
            </p>
          </div>

          <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-3">
            <label className="flex items-center justify-between gap-3 text-sm font-bold cursor-pointer">
              Anuncio de bienvenida
              <input type="checkbox" className="size-5 accent-emerald-600" checked={anuncioActivo}
                onChange={e => setAnuncioActivo(e.target.checked)} />
            </label>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Se muestra una sola vez por navegador al entrar a la carta o la tienda.
              {!activo && ' Mientras la acumulación esté pausada, el anuncio no se mostrará.'}
            </p>
            <label className="flex items-center justify-between gap-3 text-xs font-semibold">
              Chefsitos que muestra el ejemplo
              <input type="number" min="1" max="100000" step="1" inputMode="numeric" value={cantidad}
                onChange={e => setCantidad(e.target.value)}
                className="w-28 rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-base dark:border-slate-600" />
            </label>
            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Para cambiar cuánto gana el cliente, editá los pesos por Chefsito arriba.
              La cantidad del ejemplo solo cambia cómo se explica la regla.
            </p>
            <div className="flex flex-wrap gap-3 items-center justify-between bg-[#00463b] rounded-xl p-3">
              <strong className="text-sm text-[#ffbf24]">{mensaje || 'Revisá los importes'}</strong>
              <button type="button" disabled={!mensaje} onClick={() => setPrevia(true)}
                className="text-xs font-bold rounded-lg bg-white/15 text-white py-2 px-3 hover:bg-white/25 disabled:opacity-50">
                Vista previa
              </button>
            </div>
            {previa && <CartelChefsitos previa texto={mensaje} cerrar={() => setPrevia(false)} />}
          </section>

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

      {!soloRegla && <>
      <div className="border-t border-slate-100 dark:border-slate-800/60 pt-4">
        <PanelSolicitudesPin />
      </div>

      <div className="border-t border-slate-100 dark:border-slate-800/60 pt-4">
        <AjusteManualPuntos avisoManual />
      </div>
      </>}
    </div>
  )
}
