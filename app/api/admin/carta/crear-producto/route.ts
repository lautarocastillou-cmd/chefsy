import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { generarIdProducto } from '@/lib/utils'
import { limpiarTextoPlano } from '@/lib/carta-digital'
import { normalizarTextoComparacion } from '@/lib/carta-vinculacion'

// Crea un producto borrador desde la carta (plato sin match en el catálogo).
// Nace inactivo: se revisa/activa en /productos y ya queda vinculado a la zona.
// La categoría se infiere del título de la sección de la hoja.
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
  const nombre = limpiarTextoPlano(typeof body?.nombre === 'string' ? body.nombre : '', 80, '')
  const precioRaw = Math.round(Number(body?.precio))
  const precio = Number.isFinite(precioRaw) && precioRaw > 0 ? Math.min(precioRaw, 10000000) : 0
  const tituloSeccion = limpiarTextoPlano(
    typeof body?.tituloSeccion === 'string' ? body.tituloSeccion : '',
    80,
    ''
  )
  if (nombre.length < 3) {
    return NextResponse.json({ error: 'El nombre del producto es demasiado corto.' }, { status: 400 })
  }

  const supabase = obtenerSupabaseAdmin()

  const { data: productosExistentes, error: errProd } = await supabase
    .from('productos')
    .select('id, nombre, precio')
  if (errProd) {
    return NextResponse.json({ error: 'No se pudo leer el catálogo actual.' }, { status: 500 })
  }
  const nombreNorm = normalizarTextoComparacion(nombre)
  const yaExiste = (productosExistentes || []).find(
    (p: any) => normalizarTextoComparacion(String(p.nombre || '')) === nombreNorm
  )
  if (yaExiste) {
    return NextResponse.json(
      {
        error: 'Ese producto ya existe en el catálogo.',
        yaExiste: true,
        producto: {
          id: yaExiste.id,
          nombre: yaExiste.nombre,
          precio: Number(yaExiste.precio) || 0,
          activo: true,
          sinStock: false,
        },
      },
      { status: 409 }
    )
  }

  const { data: categorias, error: errCat } = await supabase
    .from('categorias')
    .select('id, nombre, orden, activa')
    .order('orden', { ascending: true })
  if (errCat || !categorias || categorias.length === 0) {
    return NextResponse.json(
      { error: 'No hay categorías cargadas para asignar el producto nuevo.' },
      { status: 409 }
    )
  }

  const tituloNorm = normalizarTextoComparacion(tituloSeccion)
  const tokensTitulo = new Set(tituloNorm.split(' ').filter((t) => t.length >= 3))
  let categoriaElegida: any = categorias[0]
  let mejorOverlap = -1
  for (const cat of categorias as any[]) {
    const nombreCat = normalizarTextoComparacion(String(cat.nombre || ''))
    const tokensCat = new Set(nombreCat.split(' ').filter((t) => t.length >= 3))
    let overlap = tituloNorm && nombreCat && (tituloNorm.includes(nombreCat) || nombreCat.includes(tituloNorm)) ? 3 : 0
    tokensTitulo.forEach((tok) => {
      if (tokensCat.has(tok)) overlap++
    })
    if (overlap > mejorOverlap) {
      mejorOverlap = overlap
      categoriaElegida = cat
    }
  }

  const id = generarIdProducto()
  const fila = {
    id,
    categoria_id: categoriaElegida.id,
    nombre,
    precio,
    precio_puntos: null,
    activo: false,
    es_combo: false,
    stock: null,
    modificadores_ids: [] as string[],
  }

  const { data: creado, error: errInsert } = await supabase
    .from('productos')
    .insert(fila)
    .select('id, nombre, precio')
    .single()
  if (errInsert || !creado) {
    return NextResponse.json({ error: 'No se pudo crear el producto borrador.' }, { status: 500 })
  }

  // Respaldo legacy: se agrega al blob solo si ya existe y todavía no está.
  try {
    const { data: blob } = await supabase.from('catalogo').select('categorias, productos, modificadores').eq('id', 'principal').maybeSingle()
    if (blob && Array.isArray(blob.productos) && !blob.productos.some((p: any) => p.id === id)) {
      await supabase
        .from('catalogo')
        .upsert(
          {
            id: 'principal',
            categorias: blob.categorias,
            productos: [
              ...blob.productos,
              {
                id,
                categoriaId: categoriaElegida.id,
                nombre,
                precio,
                activo: false,
                stock: null,
                esCombo: false,
                modificadoresIds: [] as string[],
              },
            ],
            modificadores: blob.modificadores,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        )
    }
  } catch (err) {
    console.warn('[Carta Crear Producto] No se pudo actualizar el blob legacy:', err)
  }

  revalidatePath('/carta')
  revalidatePath('/tienda')
  revalidatePath('/productos')

  return NextResponse.json({
    ok: true,
    producto: {
      id: creado.id,
      nombre: creado.nombre,
      precio: Number(creado.precio) || 0,
      activo: false,
      sinStock: true,
    },
    categoriaId: categoriaElegida.id,
    categoriaNombre: categoriaElegida.nombre,
  })
}