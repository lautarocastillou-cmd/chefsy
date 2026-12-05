import type { Metadata, Viewport } from 'next'
import VisorCartaPublica from '@/components/carta/VisorCartaPublica'
import {
  obtenerHojasVisibles,
  obtenerPrimeraImagenVisible,
  type ProductoVinculadoCarta,
} from '@/lib/carta-digital'
import {
  obtenerConfiguracionCartaServidor,
  obtenerEstadoHorarioCartaServidor,
  obtenerProductosParaCartaServidor,
} from '@/lib/carta-digital-servidor'

export const dynamic = 'force-dynamic'

// Bloqueo de zoom en móvil para que personas mayores no se pierdan ampliando la pantalla
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#ffffff',
}

export async function generateMetadata(): Promise<Metadata> {
  const config = await obtenerConfiguracionCartaServidor()
  const hojasVisibles = obtenerHojasVisibles(config)
  const primeraImagen = obtenerPrimeraImagenVisible(hojasVisibles)
  const portada = primeraImagen?.imagenUrl || '/logo.jpg'

  return {
    title: {
      absolute: `${config.titulo} | Chefsy Catamarca`,
    },
    description: config.subtitulo,
    alternates: {
      canonical: 'https://chefsy.xyz/carta',
    },
    openGraph: {
      title: config.titulo,
      description: config.subtitulo,
      url: 'https://chefsy.xyz/carta',
      siteName: 'Chefsy Catamarca',
      locale: 'es_AR',
      type: 'website',
      images: [
        {
          url: portada,
          width: primeraImagen?.ancho || 800,
          height: primeraImagen?.alto || 800,
          alt: config.titulo,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: config.titulo,
      description: config.subtitulo,
      images: [portada],
    },
  }
}

export default async function PaginaCartaDigital() {
  const [config, estadoHorario] = await Promise.all([
    obtenerConfiguracionCartaServidor(),
    obtenerEstadoHorarioCartaServidor(),
  ])
  const hojasVisibles = obtenerHojasVisibles(config)

  const idsVinculados = config.zonasPedidoHabilitadas
    ? Array.from(
        new Set(
          hojasVisibles.flatMap((h) =>
            (h.zonasPedido || []).flatMap((z) => [
              ...(z.productoId ? [z.productoId] : []),
              ...(z.opciones || [])
                .map((op) => op.productoId)
                .filter((id): id is string => Boolean(id)),
            ])
          )
        )
      )
    : []
  const listaProductos = await obtenerProductosParaCartaServidor(idsVinculados)
  const productosVinculados: Record<string, ProductoVinculadoCarta> = {}
  for (const prod of listaProductos) {
    productosVinculados[prod.id] = prod
  }

  return (
    <VisorCartaPublica
      config={config}
      hojas={hojasVisibles}
      estadoHorario={estadoHorario}
      productosVinculados={productosVinculados}
    />
  )
}
