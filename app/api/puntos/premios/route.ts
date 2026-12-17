// ─────────────────────────────────────────────────────
// app/api/puntos/premios/route.ts
// Catálogo de premios canjeables por Chefsitos.
// Solo se publican los datos que el cliente necesita ver.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerConfigPuntos } from '@/lib/puntos-servidor'
import { localAbiertoParaCanjes, socioActual } from '@/lib/chefsitos-acceso'
import { resolverCatalogoProductosParaCarta } from '@/lib/carta-digital-servidor'

export const dynamic = 'force-dynamic'

// Depende de la cookie de sesión: no se puede cachear en la red.
const NO_CACHE = { 'Cache-Control': 'private, no-store, max-age=0' }

export async function GET() {
  try {
    if (!(await socioActual())) return NextResponse.json({ error: 'Volvé a iniciar sesión.', codigo: 'SESION' }, { status: 401, headers: NO_CACHE })
    const { data, error } = await obtenerSupabaseAdmin()
      .from('premios')
      .select('id, producto_id, producto_nombre, precio_puntos, stock, activo')
      .eq('activo', true)
      .order('orden', { ascending: true })

    if (error) throw error

    const [config, abierto] = await Promise.all([obtenerConfigPuntos(), localAbiertoParaCanjes()])

    // La foto de cada premio sale de tienda_metadata, la misma tabla que
    // usa la tienda pública. Si no hay foto, el premio se muestra igual
    // (sin imagen), pero con su color y tipografía.
    const ids = (data ?? []).map((p) => p.producto_id).filter(Boolean)
    const mapaImagenes = new Map<string, string>()
    if (ids.length > 0) {
      const { data: metadata } = await obtenerSupabaseAdmin()
        .from('tienda_metadata')
        .select('producto_id, imagen_url')
        .in('producto_id', ids)
      for (const fila of metadata ?? []) {
        const url = typeof fila.imagen_url === 'string' ? fila.imagen_url.split('|')[0].trim() : ''
        if (/^(?:\/(?!\/)|https:\/\/(?:res\.cloudinary\.com|bdwgglizirgyuxfwssvc\.supabase\.co|images\.unsplash\.com|drive\.google\.com|lh3\.googleusercontent\.com)\/)/.test(url)) mapaImagenes.set(fila.producto_id, url)
      }
    }

    const hayExtras = ids.some(id=>id.startsWith('extra:'))
    const productos = hayExtras ? [...(await resolverCatalogoProductosParaCarta()).values()] : []
    const premios = (data ?? []).map((p) => ({
      id: p.id,
      productoId: p.producto_id,
      ...(p.producto_id.startsWith('extra:') ? {
        compatibles: productos.filter(f=>f.activo !== false && Array.isArray(f.modificadoresIds) && f.modificadoresIds.includes(p.producto_id.slice(6))).map(f=>f.id),
      } : {}),
      nombre: p.producto_nombre,
      precioPuntos: p.precio_puntos,
      imagen: mapaImagenes.get(p.producto_id) ?? null,
      // null = stock ilimitado. No se publica el número exacto: solo si hay.
      disponible: p.stock === null || p.stock > 0,
    }))

    return NextResponse.json({ activo: config.activo, abierto, premios }, { headers: NO_CACHE })
  } catch (err) {
    console.error('[Puntos Premios] Error GET:', err)
    return NextResponse.json({ error: 'No pudimos cargar los premios.' }, { status: 500 })
  }
}
