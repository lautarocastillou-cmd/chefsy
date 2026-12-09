'use client'

import React, { useEffect } from 'react'
import Link from 'next/link'
import { RefreshCw, ArrowLeft, AlertTriangle } from 'lucide-react'
import { reportarErrorManualmente } from '@/lib/logger'

export default function ErrorTiendaV2({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    reportarErrorManualmente(error, 'Error en Tienda V2 (app/tienda-v2/error.tsx)', {
      digest: error.digest,
    })
  }, [error])

  return (
    <main className="min-h-screen bg-[#F3ECE0] text-[#131B17] flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white border-2 border-[#0F513B]/15 rounded-[28px] p-6 sm:p-8 shadow-xl text-center flex flex-col items-center">
        <div className="w-16 h-16 rounded-2xl bg-[#FFB81C]/20 border-2 border-[#FFB81C] flex items-center justify-center mb-5 text-[#0F513B]">
          <AlertTriangle className="w-8 h-8" aria-hidden="true" />
        </div>

        <h1 className="v2-font-memoirs text-4xl tracking-wide text-[#0F513B] leading-none mb-3">
          ALGO FALLÓ EN LA PLANCHA
        </h1>

        <p className="text-sm text-[#131B17]/80 mb-6 leading-relaxed">
          No pudimos cargar la tienda en este momento. Tus productos guardados en el carrito siguen a salvo.
        </p>

        <div className="w-full space-y-3">
          <button
            type="button"
            onClick={() => reset()}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 bg-[#0F513B] hover:bg-[#146C4B] text-[#F3ECE0] font-bold py-3 px-6 rounded-full transition-colors cursor-pointer text-base"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Reintentar carga</span>
          </button>

          <Link
            href="/"
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 border-2 border-[#0F513B]/20 hover:border-[#0F513B] text-[#0F513B] font-bold py-2.5 px-6 rounded-full transition-colors text-sm"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Ir a la tienda clásica</span>
          </Link>
        </div>
      </div>
    </main>
  )
}
