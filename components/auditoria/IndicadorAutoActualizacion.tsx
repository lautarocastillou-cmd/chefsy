'use client'

import React, { useEffect, useState } from 'react'
import { Pause, Play, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'

interface PropsIndicadorAutoActualizacion {
  ultimaActualizacionAt: number | null
  actualizando: boolean
  pausado: boolean
  sinSenal: boolean
  onTogglePausa: () => void
  onActualizarAhora: () => void
}

function formatearTiempoTranscurrido(ms: number): string {
  const seg = Math.max(0, Math.floor(ms / 1000))
  if (seg < 5) return 'recién'
  if (seg < 60) return `hace ${seg} s`
  const min = Math.floor(seg / 60)
  return `hace ${min} min`
}

export default function IndicadorAutoActualizacion({
  ultimaActualizacionAt,
  actualizando,
  pausado,
  sinSenal,
  onTogglePausa,
  onActualizarAhora,
}: PropsIndicadorAutoActualizacion) {
  const [ahora, setAhora] = useState(() => Date.now())

  useEffect(() => {
    const id = window.setInterval(() => setAhora(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  const textoTiempo = ultimaActualizacionAt
    ? formatearTiempoTranscurrido(ahora - ultimaActualizacionAt)
    : 'recién'

  return (
    <div
      className={cn(
        'rounded-xl px-3 py-2 border flex items-center justify-between gap-2 text-xs print:hidden',
        sinSenal
          ? 'bg-amber-50/80 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/50 text-amber-800 dark:text-amber-200'
          : pausado
          ? 'bg-slate-100/80 dark:bg-[#222] border-slate-200 dark:border-[#3a3a3a] text-slate-600 dark:text-slate-300'
          : 'bg-emerald-50/75 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/40 text-emerald-800 dark:text-emerald-200'
      )}
    >
      <button
        type="button"
        onClick={onActualizarAhora}
        className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
        title="Tocar para actualizar ahora"
      >
        {actualizando ? (
          <RefreshCw size={13} className="animate-spin text-emerald-600 dark:text-emerald-400 shrink-0" />
        ) : (
          <span
            className={cn(
              'w-2 h-2 rounded-full shrink-0',
              sinSenal
                ? 'bg-amber-500'
                : pausado
                ? 'bg-slate-400'
                : 'bg-emerald-500 animate-pulse'
            )}
          />
        )}
        <span className="font-bold truncate">
          {actualizando
            ? 'Actualizando datos...'
            : sinSenal
            ? 'Sin señal · Reintentando...'
            : pausado
            ? `En pausa · Último dato ${textoTiempo}`
            : textoTiempo === 'recién'
            ? 'Actualizado recién'
            : `Actualizado ${textoTiempo}`}
        </span>
        {!actualizando && !pausado && !sinSenal && (
          <span className="hidden sm:inline text-[11px] font-medium opacity-75 shrink-0">
            · Se actualiza sola cada 1 min
          </span>
        )}
      </button>

      <button
        type="button"
        onClick={onTogglePausa}
        className={cn(
          'min-h-[36px] px-3 rounded-lg font-bold flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer',
          pausado
            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
            : 'bg-white dark:bg-[#252525] border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/60'
        )}
      >
        {pausado ? <Play size={12} /> : <Pause size={12} />}
        <span>{pausado ? 'Reanudar' : 'Pausar'}</span>
      </button>
    </div>
  )
}
