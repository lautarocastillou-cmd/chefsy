// ─────────────────────────────────────────────────────
// app/api/puntos/premios/route.ts
// Catálogo de premios canjeables por Chefsitos.
// Mientras el programa está en desarrollo responde solo a sesiones ADMIN.
// Solo se publican los datos que el cliente necesita ver.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerConfigPuntos } from '@/lib/puntos-servidor'
import { chefsitosHabilitadoParaSesion } from '@/lib/chefsitos-acceso'

export const dynamic = 'force-dynamic'

// Depende de la cookie de sesión: no se puede cachear en la red.
const NO_CACHE = { 'Cache-Control': 'private, no-store, max-age=0' }

export async function GET() {
  // Chefsitos está en desarrollo: solo la sesión admin puede verlo.
  if (!(await chefsitosHabilitadoParaSesion())) {
    return NextResponse.json({ error: 'No encontrado.' }, { status: 404, headers: NO_CACHE })
  }

  try {
    const { data, error } = await obtenerSupabaseAdmin()
      .from('premios')
      .select('id, producto_id, producto_nombre, precio_puntos, stock, activo')
      .eq('activo', true)
      .order('orden', { ascending: true })

    if (error) throw error

    const config = await obtenerConfigPuntos()

    const premios = (data ?? []).map((p) => ({
      id: p.id,
      productoId: p.producto_id,
      nombre: p.producto_nombre,
      precioPuntos: p.precio_puntos,
      // null = stock ilimitado. No se publica el número exacto: solo si hay.
      disponible: p.stock === null || p.stock > 0,
    }))

    return NextResponse.json({ activo: config.activo, premios }, { headers: NO_CACHE })
  } catch (err) {
    console.error('[Puntos Premios] Error GET:', err)
    return NextResponse.json({ error: 'No pudimos cargar los premios.' }, { status: 500 })
  }
}
