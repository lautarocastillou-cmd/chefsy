'use client'

import React, { useRef, useState } from 'react'
import { MoveDiagonal2 } from 'lucide-react'
import { limitarRectanguloCarta, type RectanguloCarta, type ZonaPedidoCarta } from '@/lib/carta-digital'

interface Props {
  zona: ZonaPedidoCarta
  conflicto: boolean
  bloqueado: boolean
  onCambiar: (rect: RectanguloCarta) => void
}

// Solo el marco seleccionado captura gestos. Mientras se arrastra, actualizar
// este componente sin volver a renderizar el visor, el buscador ni el panel.
export default function MarcoZonaCarta({ zona, conflicto, bloqueado, onCambiar }: Props) {
  const [preview, setPreview] = useState<RectanguloCarta | null>(null)
  const inicio = useRef<{
    id: number
    x: number
    y: number
    ancho: number
    alto: number
    redimensionar: boolean
  } | null>(null)

  const iniciar = (e: React.PointerEvent<HTMLDivElement>) => {
    if (bloqueado || !e.isPrimary || e.button !== 0 || inicio.current) return
    const hoja = e.currentTarget.offsetParent
    if (!hoja?.clientWidth || !hoja.clientHeight) return
    inicio.current = {
      id: e.pointerId,
      x: e.clientX, y: e.clientY,
      ancho: hoja.clientWidth, alto: hoja.clientHeight,
      redimensionar: Boolean((e.target as Element).closest('[data-resize]')),
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const calcular = (e: React.PointerEvent) => {
    const base = inicio.current
    if (!base || base.id !== e.pointerId) return null
    const dx = e.clientX - base.x
    const dy = e.clientY - base.y
    if (Math.hypot(dx, dy) < 4) return null
    const x = dx * 100 / base.ancho
    const y = dy * 100 / base.alto
    return limitarRectanguloCarta(base.redimensionar
      ? { ...zona, ancho: Math.min(100 - zona.x, zona.ancho + x), alto: Math.min(100 - zona.y, zona.alto + y) }
      : { ...zona, x: zona.x + x, y: zona.y + y })
  }

  const terminar = (e: React.PointerEvent) => {
    if (inicio.current?.id !== e.pointerId) return
    const final = e.type === 'pointerup' ? calcular(e) : null
    inicio.current = null
    setPreview(null)
    if (final && !bloqueado) onCambiar(final)
  }

  const rect = preview ?? zona
  return (
    <div
      data-zona-id={zona.id}
      onPointerDown={iniciar}
      onPointerMove={(e) => {
        if (inicio.current?.id === e.pointerId) setPreview(calcular(e))
      }}
      onPointerUp={terminar}
      onPointerCancel={terminar}
      onLostPointerCapture={terminar}
      style={{ left: rect.x + '%', top: rect.y + '%', width: rect.ancho + '%', height: rect.alto + '%' }}
      className={`absolute z-20 cursor-move touch-none rounded-md border-2 ring-1 ring-white ${
        conflicto ? 'border-rose-600 bg-rose-500/20' : 'border-emerald-500 bg-emerald-400/15'
      }`}
    >
      <span data-resize className="absolute -bottom-2 -right-2 flex h-6 w-6 cursor-nwse-resize items-center justify-center rounded-full bg-[#2A6348] text-white ring-2 ring-white">
        <MoveDiagonal2 aria-hidden size={15} />
      </span>
    </div>
  )
}
