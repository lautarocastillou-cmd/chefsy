// ─────────────────────────────────────────────────────
// app/api/tienda/promo-flash/route.ts
// Endpoint público en tiempo real del estado y cupo restante
// de la Promo Flash (Burger Cheese a $5.000 — Solo por hoy).
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerEstadoPromoFlashServidor } from '@/lib/promo-flash-servidor'
import { obtenerDeCache, guardarEnCache } from '@/lib/cache-servidor'
import type { EstadoPromoFlash } from '@/lib/promo-flash'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    // Caché en memoria (5 s) + caché de borde de Vercel: la tienda consulta
    // cada 30 s por visitante y el estado es idéntico para todos, así que la
    // mayoría de las consultas no llega a Supabase. La validación real del
    // cupo la hace /api/tienda/pedido al recibir el pedido.
    const CACHE_KEY = 'promo_flash_publico'
    let estado: EstadoPromoFlash | null = obtenerDeCache<EstadoPromoFlash>(CACHE_KEY)
    if (!estado) {
      estado = await obtenerEstadoPromoFlashServidor()
      guardarEnCache(CACHE_KEY, estado, 5)
    }
    return NextResponse.json(
      { ok: true, estado },
      {
        headers: {
          ETag: '"' + JSON.stringify(estado).length + '-' + estado.vendidas + '"',
          'Cache-Control': 'public, max-age=0, s-maxage=5, stale-while-revalidate=15, must-revalidate',
        },
      }
    )
  } catch (err) {
    console.error('[API Tienda Promo Flash GET]:', err)
    return NextResponse.json(
      { ok: false, error: 'No se pudo consultar la promo flash.' },
      { status: 500 }
    )
  }
}
