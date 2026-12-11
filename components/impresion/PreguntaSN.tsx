'use client'

import React, { useEffect } from 'react'

interface PropsPreguntaSN {
  titulo?: string
  onResponder: (respuesta: boolean) => void
}

// Ventana propia S/N: botón o tecla confirman al toque, sin Enter obligatorio.
// Escape cuenta como No. Se monta en un portal sobre el documento.
export default function PreguntaSN({ titulo, onResponder }: PropsPreguntaSN) {
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      const tecla = e.key.toLowerCase()
      if (tecla === 's') onResponder(true)
      else if (tecla === 'n' || tecla === 'enter' || tecla === 'escape') onResponder(false)
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  }, [onResponder])

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl">
        <p className="text-sm font-bold text-stone-900">
          {titulo || '¿Imprimir con datos de pago (alias)?'}
        </p>
        <p className="mt-1 text-[11px] font-semibold text-stone-500">Tocá S o N, o presioná la tecla</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => onResponder(true)}
            className="rounded-xl bg-[#2A6348] py-3 text-base font-black text-white hover:bg-[#22503a] cursor-pointer"
          >
            S — Sí
          </button>
          <button
            type="button"
            onClick={() => onResponder(false)}
            className="rounded-xl bg-stone-100 py-3 text-base font-black text-stone-800 hover:bg-stone-200 cursor-pointer"
          >
            N — No
          </button>
        </div>
      </div>
    </div>
  )
}