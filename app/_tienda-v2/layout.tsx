import type { Metadata } from 'next'
import { Modak, Mouse_Memoirs } from 'next/font/google'
import './tienda-v2.css'

const modak = Modak({
  weight: '400',
  subsets: ['latin'],
  variable: '--font-modak',
  display: 'swap',
})

const mouseMemoirs = Mouse_Memoirs({
  weight: '400',
  subsets: ['latin'],
  variable: '--font-mouse-memoirs',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Chefsy | Smash Burgers, Lomos y Pizzas en Catamarca',
  description:
    'Pedí online en la nueva experiencia Chefsy Catamarca: smash burgers con blend propio, lomos gigantes, milas y pizzas caseras. Delivery rápido o retiro en Rivadavia 195.',
  alternates: {
    canonical: 'https://chefsy.xyz/tienda-v2',
  },
  openGraph: {
    title: 'Chefsy | Smash Burgers, Lomos y Pizzas en Catamarca',
    description:
      'Plancha caliente, blend propio y mucho cheddar. Armá tu pedido en vivo desde Catamarca.',
    url: 'https://chefsy.xyz/tienda-v2',
    siteName: 'Chefsy Catamarca',
    locale: 'es_AR',
    type: 'website',
  },
}

export default function TiendaV2Layout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div
      className={`${modak.variable} ${mouseMemoirs.variable} tienda-v2-root min-h-screen bg-[#F3ECE0] text-[#131B17] v2-font-body selection:bg-[#FFB81C] selection:text-[#131B17]`}
    >
      {children}
    </div>
  )
}
