import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerProductoCatalogoCompletoParaCarta } from '@/lib/carta-digital-servidor'
import type { ProductoCatalogo } from '@/tipos/catalogo'

// Actualiza el precio de UN producto desde el comparador lámina-vs-catálogo
// del panel de carta. Solo admin. El catálogo real puede vivir en el blob
// legacy o en datos/productos.ts, así que se resuelve el producto completo,
// se hace upsert en la tabla `productos` y se sincroniza el mismo precio en
// el blob (fuente que lee la tienda cuando las tablas están vacías).
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const sesion = await obtenerSesion()
  if (!sesion || sesion.rol !== 'admin') {
    return NextResponse.json(
      { error: 'Acceso denegado. Operación reservada para administradores.' },
      { status: 403 }
    )
  }

  const body = await request.json().catch(() => null)
  const productoId = typeof body?.productoId === 'string' ? body.productoId.trim().slice(0, 80) : ''
  const precio = Math.round(Number(body?.precio))
  if (!productoId || !Number.isFinite(precio) || precio <= 0 || precio > 10000000) {
    return NextResponse.json(
      { error: 'Datos inválidos: producto y precio requeridos.' },
      { status: 400 }
    )
  }

  const producto = await obtenerProductoCatalogoCompletoParaCarta(productoId)
  if (!producto) {
    return NextResponse.json({ error: 'Producto no encontrado.' }, { status: 404 })
  }

  const supabase = obtenerSupabaseAdmin()
  const fila = {
    id: producto.id,
    categoria_id: producto.categoriaId,
    nombre: producto.nombre,
    precio,
    precio_puntos: producto.precio_puntos ?? null,
    activo: producto.activo ?? true,
    es_combo: producto.esCombo ?? false,
    stock: producto.stock ?? null,
    modificadores_ids: producto.modificadoresIds ?? [],
  }

  const { error } = await supabase.from('productos').upsert(fila, { onConflict: 'id' })
  if (error) {
    return NextResponse.json({ error: 'No se pudo actualizar el precio del producto.' }, { status: 500 })
  }

  // Sincronizar el blob legacy (misma fila que usa la tienda si las tablas están vacías)
  try {
    const { data: blob } = await supabase
      .from('catalogo')
      .select('categorias, productos, modificadores')
      .eq('id', 'principal')
      .maybeSingle()
    if (blob && Array.isArray(blob.productos)) {
      const conPrecio: ProductoCatalogo[] = (blob.productos as ProductoCatalogo[]).some((p) => p.id === producto.id)
        ? (blob.productos as ProductoCatalogo[]).map((p) => (p.id === producto.id ? { ...p, precio } : p))
        : [...(blob.productos as ProductoCatalogo[]), { ...producto, precio }]
      await supabase.from('catalogo').upsert(
        {
          id: 'principal',
          categorias: blob.categorias,
          productos: conPrecio,
          modificadores: blob.modificadores,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      )
    }
  } catch (err) {
    console.warn('[Carta Actualizar Precio] No se pudo sincronizar el blob legacy:', err)
  }

  revalidatePath('/carta')
  revalidatePath('/tienda')

  return NextResponse.json({ ok: true, productoId: producto.id, nombre: producto.nombre, precio })
}