// ─────────────────────────────────────────────────────
// app/api/admin/premios/route.ts
// Gestión de los premios canjeables por Chefsitos.
//
// Los premios apuntan a un producto del catálogo y copian su nombre:
// si mañana el producto cambia, el historial de canjes no cambia.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { resolverCatalogoModificadoresParaCarta } from '@/lib/carta-digital-servidor'

export const dynamic = 'force-dynamic'

const NO_CACHE = { 'Cache-Control': 'no-store' }
const MAX_PUNTOS = 1_000_000
const MAX_STOCK = 100_000

async function hayAdmin(): Promise<boolean> {
  const sesion = await obtenerSesion()
  return Boolean(sesion && sesion.rol === 'admin')
}

/** Entero dentro de un rango, o null si no es válido. */
function entero(valor: unknown, min: number, max: number): number | null {
  if (valor === null || valor === undefined || valor === '') return null
  const n = Number(valor)
  if (!Number.isFinite(n)) return null
  const redondeado = Math.floor(n)
  return redondeado >= min && redondeado <= max ? redondeado : null
}

/** Stock vacío = ilimitado (null). */
function stockValido(valor: unknown): { ok: boolean; stock: number | null } {
  if (valor === null || valor === undefined || valor === '') return { ok: true, stock: null }
  const n = entero(valor, 0, MAX_STOCK)
  return n === null ? { ok: false, stock: null } : { ok: true, stock: n }
}

/**
 * Mantiene productos.precio_puntos alineado con el premio.
 *
 * La fuente de verdad del canje es la tabla premios. Esta columna es solo
 * compatibilidad con el carrito de la tienda vieja, que la lee para mostrar
 * los puntos del ítem. Si el producto no existe en esa tabla no pasa nada:
 * el catálogo real vive en el blob "catalogo", no en "productos".
 */
async function sincronizarPrecioProducto(
  productoId: string,
  precioPuntos: number,
  activo = true
): Promise<void> {
  if (productoId.startsWith('extra:')) return
  try {
    const { error } = await obtenerSupabaseAdmin()
      .from('productos')
      .update({ precio_puntos: activo ? precioPuntos : null })
      .eq('id', productoId)
    if (error) {
      console.warn(
        '[API Premios] No se pudo actualizar productos.precio_puntos:',
        error.message
      )
    }
  } catch (err: any) {
    console.warn('[API Premios] Falló la sincronización de precio en productos:', err?.message ?? err)
  }
}

export async function GET() {
  if (!(await hayAdmin())) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403, headers: NO_CACHE })
  }

  try {
    const { data, error } = await obtenerSupabaseAdmin()
      .from('premios')
      .select('id, producto_id, producto_nombre, precio_puntos, stock, canjes, activo, orden, creado_en, actualizado_en')
      .order('orden', { ascending: true })
      .order('creado_en', { ascending: true })

    if (error) throw error
    return NextResponse.json({ premios: data ?? [] }, { headers: NO_CACHE })
  } catch (err: any) {
    console.error('[API Premios] Error GET:', err?.message ?? err)
    return NextResponse.json({ error: 'No pudimos cargar los premios.' }, { status: 500, headers: NO_CACHE })
  }
}

export async function POST(request: Request) {
  if (!(await hayAdmin())) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403, headers: NO_CACHE })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const accion = String(body?.accion ?? '')
    const supabase = obtenerSupabaseAdmin()

    if (accion === 'crear') {
      const productoId = typeof body?.productoId === 'string' ? body.productoId.trim() : ''
      let productoNombre = typeof body?.productoNombre === 'string' ? body.productoNombre.trim().slice(0, 120) : ''
      const precioPuntos = entero(body?.precioPuntos, 1, MAX_PUNTOS)
      const stock = stockValido(body?.stock)

      if (!productoId || !productoNombre) {
        return NextResponse.json({ error: 'Elegí un producto para el premio.' }, { status: 400, headers: NO_CACHE })
      }
      if (precioPuntos === null) {
        return NextResponse.json({ error: 'El precio en Chefsitos tiene que ser mayor a 0.' }, { status: 400, headers: NO_CACHE })
      }
      if (!stock.ok) {
        return NextResponse.json({ error: 'El stock tiene que ser un número entero de 0 o más.' }, { status: 400, headers: NO_CACHE })
      }

      if (productoId.startsWith('extra:')) {
        const modificadores = await resolverCatalogoModificadoresParaCarta()
        const mod = modificadores.get(productoId.slice(6))
        if (!mod || mod.id.startsWith('promo-regalo-')) return NextResponse.json({error:'Extra no disponible.'},{status:400,headers:NO_CACHE})
        productoNombre = mod.nombre
      }
      // El orden nuevo va al final de la lista actual.
      const { data: ultimo } = await supabase
        .from('premios')
        .select('orden')
        .order('orden', { ascending: false })
        .limit(1)
        .maybeSingle()
      const orden = Number(ultimo?.orden ?? -1) + 1

      const { data, error } = await supabase
        .from('premios')
        .insert({
          id: productoId,
          producto_id: productoId,
          producto_nombre: productoNombre,
          precio_puntos: precioPuntos,
          stock: stock.stock,
          activo: body?.activo === undefined ? true : Boolean(body.activo),
          orden,
        })
        .select('id, producto_id, producto_nombre, precio_puntos, stock, canjes, activo, orden')
        .single()

      if (error) {
        if ((error as any)?.code === '23505') {
          return NextResponse.json({ error: 'Ese producto ya está en la lista de premios.' }, { status: 409, headers: NO_CACHE })
        }
        throw error
      }

      await sincronizarPrecioProducto(productoId, precioPuntos)
      return NextResponse.json({ ok: true, premio: data }, { headers: NO_CACHE })
    }

    if (accion === 'actualizar') {
      const id = typeof body?.id === 'string' ? body.id.trim() : ''
      const precioPuntos = entero(body?.precioPuntos, 1, MAX_PUNTOS)
      const stock = stockValido(body?.stock)
      if (!id) {
        return NextResponse.json({ error: 'Falta el premio.' }, { status: 400, headers: NO_CACHE })
      }
      if (precioPuntos === null) {
        return NextResponse.json({ error: 'El precio en Chefsitos tiene que ser mayor a 0.' }, { status: 400, headers: NO_CACHE })
      }
      if (!stock.ok) {
        return NextResponse.json({ error: 'El stock tiene que ser un número entero de 0 o más.' }, { status: 400, headers: NO_CACHE })
      }

      const { data, error } = await supabase
        .from('premios')
        .update({
          precio_puntos: precioPuntos,
          ...(body.stock !== undefined ? { stock: stock.stock } : {}),
          activo: body?.activo === undefined ? true : Boolean(body.activo),
          actualizado_en: new Date().toISOString(),
        })
        .eq('id', id)
        .select('id, producto_id, producto_nombre, precio_puntos, stock, canjes, activo, orden')
        .maybeSingle()

      if (error) throw error
      if (!data) {
        return NextResponse.json({ error: 'Ese premio ya no existe.' }, { status: 404, headers: NO_CACHE })
      }

      await sincronizarPrecioProducto(data.producto_id, precioPuntos, data.activo)
      return NextResponse.json({ ok: true, premio: data }, { headers: NO_CACHE })
    }

    if (accion === 'eliminar') {
      const id = typeof body?.id === 'string' ? body.id.trim() : ''
      if (!id) {
        return NextResponse.json({ error: 'Falta el premio.' }, { status: 400, headers: NO_CACHE })
      }

      const { data: premio, error: errorLectura } = await supabase
        .from('premios')
        .select('id, canjes')
        .eq('id', id)
        .maybeSingle()
      if (errorLectura) throw errorLectura
      if (!premio) {
        return NextResponse.json({ error: 'Ese premio ya no existe.' }, { status: 404, headers: NO_CACHE })
      }

      // Si ya se canjeó alguna vez, no se borra: se desactiva. Así el
      // historial de puntos sigue apuntando a un premio real.
      if (Number(premio.canjes) > 0) {
        const { error } = await supabase
          .from('premios')
          .update({ activo: false, actualizado_en: new Date().toISOString() })
          .eq('id', id)
        if (error) throw error
        return NextResponse.json({ ok: true, desactivado: true }, { headers: NO_CACHE })
      }

      const { error } = await supabase.from('premios').delete().eq('id', id)
      if (error) throw error
      return NextResponse.json({ ok: true, eliminado: true }, { headers: NO_CACHE })
    }

    return NextResponse.json({ error: 'Acción no válida.' }, { status: 400, headers: NO_CACHE })
  } catch (err: any) {
    console.error('[API Premios] Error POST:', err?.message ?? err)
    return NextResponse.json({ error: 'No pudimos guardar el premio.' }, { status: 500, headers: NO_CACHE })
  }
}
