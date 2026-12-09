import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'

// Actualiza el precio de UN producto de /productos desde el comparador
// lámina-vs-catálogo del panel de carta. Solo admin; el precio viene de la
// lámina escaneada con IA y lo confirma el admin en la interfaz.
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

  const supabase = obtenerSupabaseAdmin()
  const { data, error } = await supabase
    .from('productos')
    .update({ precio })
    .eq('id', productoId)
    .select('id, nombre, precio')
    .maybeSingle()

  if (error) {
    return NextResponse.json({ error: 'No se pudo actualizar el precio del producto.' }, { status: 500 })
  }
  if (!data) {
    return NextResponse.json({ error: 'Producto no encontrado.' }, { status: 404 })
  }

  revalidatePath('/carta')
  revalidatePath('/tienda')

  return NextResponse.json({ ok: true, productoId: data.id, nombre: data.nombre, precio: data.precio })
}