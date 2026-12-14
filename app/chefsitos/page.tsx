import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { ArrowLeft, Settings } from 'lucide-react'
import FlujoChefsitos from '@/components/chefsitos/FlujoChefsitos'
import { chefsitosHabilitadoParaSesion } from '@/lib/chefsitos-acceso'
import './chefsitos.css'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Mis Chefsitos',
  description: 'Sumá Chefsitos con tus pedidos y canjealos por premios en Chefsy Catamarca.',
  robots: { index: false, follow: false },
}

export default async function PaginaChefsitos() {
  const admin = await chefsitosHabilitadoParaSesion()
  return (
    <main className="chefsitos-root cf-cuerpo">
      <div className="mx-auto w-full max-w-6xl px-4 pb-10 sm:px-7">
        <header className="flex flex-wrap items-center justify-between gap-3 py-5 sm:py-7">
          <div className="flex items-center gap-2.5">
            <Image src="/logo.jpg" alt="" width={48} height={48} priority className="h-10 w-10 rounded-xl object-cover" />
            <span className="cf-titulo text-xl">Chefsy <span className="text-[var(--cf-cheddar)]">Club</span></span>
          </div>
          <div className="flex items-center gap-4 text-xs font-bold">
            {admin && <Link href="/chefsitos-admin" aria-label="Administrar Chefsitos"><Settings size={19}/></Link>}
            <Link href="/carta" className="cf-boton cf-boton-fantasma inline-flex items-center gap-2 px-3">
              <ArrowLeft size={15}/> Ver carta
            </Link>
          </div>
        </header>
        <FlujoChefsitos />
        <footer className="mt-10 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-[var(--cf-texto-3)]">
          <span>Chefsy Catamarca</span><Link href="/terminos">Términos</Link><Link href="/privacidad">Privacidad</Link>
        </footer>
      </div>
    </main>
  )
}
