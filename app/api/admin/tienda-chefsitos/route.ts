import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'

export const dynamic = 'force-dynamic'

function texto(valor: unknown, max = 120): string {
  return typeof valor === 'string' ? valor.trim().slice(0, max) : ''
}

export async function POST(req: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || sesion.rol !== 'admin') {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const body = await req.json().catch(() => ({}))
    const productoId = texto(body?.producto_id)
    const productoNombre = texto(body?.producto_nombre)
    const precioPuntosRaw = Number(body?.precio_puntos)
    const precioPuntos = Number.isFinite(precioPuntosRaw)
      ? Math.max(0, Math.floor(precioPuntosRaw))
      : 0

    if (!productoId) {
      return NextResponse.json({ error: 'Parámetros inválidos' }, { status: 400 })
    }

    const supabase = obtenerSupabaseAdmin()

    // 1) Compatibilidad con la tienda vieja: si el producto vive en la tabla,
    //    se sigue guardando su precio en puntos. Si vive solo en el blob, no
    //    es un error: la fuente nueva es la tabla premios.
    const { error: errorProducto } = await supabase
      .from('productos')
      .update({ precio_puntos: precioPuntos })
      .eq('id', productoId)

    if (errorProducto) {
      console.warn(
        '[API Tienda Chefsitos] No se pudo actualizar productos.precio_puntos:',
        errorProducto.message
      )
    }

    // 2) Fuente de verdad de Chefsitos: la tabla premios es la que lee /carta.
    if (precioPuntos > 0) {
      const { data: existente, error: errorBusqueda } = await supabase
        .from('premios')
        .select('id, producto_nombre')
        .eq('producto_id', productoId)
        .maybeSingle()

      if (errorBusqueda) throw errorBusqueda

      if (existente) {
        const { error } = await supabase
          .from('premios')
          .update({
            producto_nombre: productoNombre || existente.producto_nombre || productoId,
            precio_puntos: precioPuntos,
            activo: true,
            actualizado_en: new Date().toISOString(),
          })
          .eq('id', existente.id)

        if (error) throw error
      } else {
        // El orden nuevo va al final de la lista actual.
        const { data: ultimo } = await supabase
          .from('premios')
          .select('orden')
          .order('orden', { ascending: false })
          .limit(1)
          .maybeSingle()

        const { error } = await supabase.from('premios').insert({
          id: productoId,
          producto_id: productoId,
          producto_nombre: productoNombre || productoId,
          precio_puntos: precioPuntos,
          stock: null,
          activo: true,
          orden: Number(ultimo?.orden ?? -1) + 1,
        })

        if (error) throw error
      }
    } else {
      // 0 = no canjeable: se pausa sin borrar el historial de canjes.
      const { error } = await supabase
        .from('premios')
        .update({ activo: false, actualizado_en: new Date().toISOString() })
        .eq('producto_id', productoId)

      if (error) throw error
    }

    return NextResponse.json({ success: true, precio_puntos: precioPuntos })
  } catch (error: any) {
    console.error('[API Tienda Chefsitos] Error actualizando puntos:', error)
    return NextResponse.json(
      { error: error?.message || 'Error interno del servidor.' },
      { status: 500 }
    )
  }
}
