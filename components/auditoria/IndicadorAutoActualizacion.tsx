'use client'

import React, { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'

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
    <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500 print:hidden">
      <button
        type="button"
        onClick={onActualizarAhora}
        title="Tocar para actualizar ahora"
        className="hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
      >
        {actualizando ? (
          <>
            <RefreshCw size={10} className="animate-spin inline mr-1" />
            Actualizando...
          </>
        ) : sinSenal ? (
          <span className="text-amber-500 font-medium">Sin señal</span>
        ) : pausado ? (
          'En pausa'
        ) : textoTiempo === 'recién' ? (
          'Actualizado recién'
        ) : (
          `Actualizado ${textoTiempo}`
        )}
      </button>
      <span aria-hidden="true">·</span>
      <button
        type="button"
        onClick={onTogglePausa}
        className="font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:underline cursor-pointer"
      >
        {pausado ? 'Reanudar' : 'Pausar'}
      </button>
    </span>
  )
}
