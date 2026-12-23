'use client'

import { Suspense } from 'react'
import dynamic from 'next/dynamic'
import { useSearchParams } from 'next/navigation'
import { normalizarPerfilMotorGps, perfilMotorGpsActivo } from '@/lib/perfil-motor-gps'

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

const EscenarioFlotaExperimental = dynamic(
  () => import('@/components/maptest/EscenarioFlotaExperimental'),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center bg-slate-950 text-white">
        <div className="w-8 h-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
      </div>
    ),
  }
)

const EscenarioLlegadaEta = dynamic(
  () => import('@/components/maptest/EscenarioLlegadaEta'),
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
  const perfilInicial = normalizarPerfilMotorGps(searchParams.get('perfil'), perfilMotorGpsActivo())
  if (modo === 'simulacion') return <LaboratorioSimulacion perfilInicial={perfilInicial} />
  if (modo === 'historial') return <ReproductorHistorial perfilInicial={perfilInicial} />
  if (modo === 'flota') return <EscenarioFlotaExperimental />
  if (modo === 'llegada') return <EscenarioLlegadaEta />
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
