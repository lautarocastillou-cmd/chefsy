import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Gift, Settings } from 'lucide-react'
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
      <div className="mx-auto w-full max-w-md px-4 py-6 sm:py-10">
        <div className="mb-6 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="cf-cuerpo inline-flex items-center gap-1.5 text-xs font-bold text-[var(--cf-texto-3)] transition-colors hover:text-white"
          >
            <ArrowLeft size={14} /> Volver al inicio
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/configuracion?tab=chefsitos"
              className="cf-cuerpo inline-flex items-center gap-1 rounded-full border border-[var(--cf-borde-fuerte)] bg-white/[0.04] px-2.5 py-1 text-[10px] font-bold text-[var(--cf-texto-2)] transition-colors hover:border-[var(--cf-verde)] hover:text-[var(--cf-verde)]"
            >
              <Settings size={12} /> Configurar
            </Link>
            <span className="cf-chip cf-chip-verde">Acceso admin</span>
          </div>
        </div>

        <header className="mb-7 text-center">
          <Image
            src="/logo.jpg"
            alt="Chefsy"
            width={64}
            height={64}
            priority
            className="mx-auto h-16 w-16 rounded-2xl object-cover shadow-lg ring-1 ring-white/10"
          />
        </header>

        <FlujoChefsitos />

        <p className="cf-cuerpo mt-8 text-center text-[11px] text-[var(--cf-texto-3)]">
          Chefsy Catamarca · Programa de fidelidad
        </p>
      </div>
    </main>
  )
}
