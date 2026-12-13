import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Settings } from 'lucide-react'
import FlujoChefsitos from '@/components/chefsitos/FlujoChefsitos'
import { obtenerSesion } from '@/lib/auth-server'
import './chefsitos.css'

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
    <main className="chefsitos-root">
      <div className="mx-auto w-full max-w-lg px-4 py-5 sm:py-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/"
            className="cf-cuerpo inline-flex items-center gap-1.5 text-xs font-bold text-[var(--cf-texto-3)] transition-colors hover:text-white"
          >
            <ArrowLeft size={14} /> Tienda
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/configuracion?tab=chefsitos"
              className="cf-cuerpo inline-flex items-center gap-1 rounded-full border border-[var(--cf-borde-fuerte)] bg-white/[0.04] px-2.5 py-1 text-[10px] font-bold text-[var(--cf-texto-2)] transition-colors hover:border-[var(--cf-verde)] hover:text-[var(--cf-verde)]"
            >
              <Settings size={12} /> Configurar
            </Link>
            <span className="cf-chip cf-chip-verde">Admin</span>
          </div>
        </div>

        <header className="mb-5 flex items-center gap-3">
          <Image
            src="/logo.jpg"
            alt="Chefsy"
            width={64}
            height={64}
            priority
            className="h-10 w-10 rounded-xl object-cover shadow-lg ring-1 ring-white/10"
          />
          <span className="cf-titulo text-xl">Chefsy <span className="text-[var(--cf-cheddar)]">Club</span></span>
        </header>

        <FlujoChefsitos />

        <p className="cf-cuerpo mt-8 text-center text-[11px] text-[var(--cf-texto-3)]">
          Chefsy Catamarca · Programa de fidelidad
        </p>
      </div>
    </main>
  )
}
