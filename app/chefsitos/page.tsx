import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Gift, Settings } from 'lucide-react'
import FlujoChefsitos from '@/components/chefsitos/FlujoChefsitos'
import { obtenerSesion } from '@/lib/auth-server'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Mis Chefsitos',
  description:
    'Consultá tus Chefsitos y canjealos por premios en Chefsy Catamarca.',
  robots: { index: false, follow: false },
}

export default async function PaginaChefsitos() {
  const sesion = await obtenerSesion().catch(() => null)
  // El programa sigue en pruebas: la página existe solo para administradores.
  if (sesion?.rol !== 'admin') notFound()

  return (
    <main className="min-h-dvh bg-[#F7F3EA] px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-5 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-stone-500 transition-colors hover:text-[#2A6348]"
          >
            <ArrowLeft size={14} /> Volver al inicio
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/configuracion?tab=chefsitos"
              className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white/70 px-2.5 py-1 text-[10px] font-bold text-stone-500 transition-colors hover:border-[#2A6348]/30 hover:text-[#2A6348]"
            >
              <Settings size={12} /> Configurar
            </Link>
            <span className="rounded-full border border-[#2A6348]/20 bg-white/70 px-2.5 py-1 text-[10px] font-black uppercase tracking-widest text-[#2A6348]">
              Acceso admin
            </span>
          </div>
        </div>

        <header className="mb-5 text-center">
          <Image
            src="/logo.jpg"
            alt="Chefsy"
            width={72}
            height={72}
            priority
            className="mx-auto h-[72px] w-[72px] rounded-2xl object-cover shadow-sm ring-1 ring-black/5"
          />
          <h1 className="mt-3 flex items-center justify-center gap-2 text-2xl font-black text-stone-900">
            <Gift size={24} className="text-[#2A6348]" /> Mis Chefsitos
          </h1>
          <p className="mt-1 text-sm text-stone-500">
            Consultá tu saldo y canjeá premios.
          </p>
        </header>

        <FlujoChefsitos />

        <p className="mt-5 text-center text-[11px] text-stone-400">
          Chefsy Catamarca · Programa de fidelidad
        </p>
      </div>
    </main>
  )
}
