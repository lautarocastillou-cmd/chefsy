'use client'

import { Suspense } from 'react'
import dynamic from 'next/dynamic'
import { useSearchParams } from 'next/navigation'

const MapTestEnVivo = dynamic(
  () => import('@/components/maptest/MapTestEnVivo'),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center bg-slate-950 text-white">
        <div className="w-8 h-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
      </div>
    ),
  }
)

const LaboratorioSimulacion = dynamic(
  () => import('@/components/maptest/LaboratorioSimulacion'),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center bg-slate-950 text-white">
        <div className="w-8 h-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
      </div>
    ),
  }
)

const ReproductorHistorial = dynamic(
  () => import('@/components/maptest/ReproductorHistorial'),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center bg-slate-950 text-white">
        <div className="w-8 h-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
      </div>
    ),
  }
)

function MapTestSelector() {
  const searchParams = useSearchParams()
  const modo = searchParams.get('modo')
  if (modo === 'simulacion') return <LaboratorioSimulacion />
  if (modo === 'historial') return <ReproductorHistorial />
  return <MapTestEnVivo />
}

export default function MapTestPage() {
  return (
    <Suspense fallback={
      <div className="w-full h-full flex items-center justify-center bg-slate-950 text-white">
        <div className="w-8 h-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
      </div>
    }>
      <MapTestSelector />
    </Suspense>
  )
}
