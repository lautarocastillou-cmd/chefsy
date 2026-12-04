import { NextResponse } from 'next/server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { verificarTokenFlutter } from '@/lib/auth-flutter'

// Endpoint para verificar si un cadete está activo o fue eliminado
// Usado por la app Flutter para bloquear el acceso si el cadete ya no existe
export async function GET(request: Request) {
  const auth = verificarTokenFlutter(request)
  if (!auth.autorizado) {
    return auth.errorResponse!
  }

  const { searchParams } = new URL(request.url)
  const cadeteId = searchParams.get('cadeteId')

  if (!cadeteId) {
    return NextResponse.json(
      { error: 'Falta cadeteId' },
      { status: 400 }
    )
  }

  const supabaseAdmin = obtenerSupabaseAdmin()

  // La eliminación administrativa borra el usuario; esa es la fuente de verdad.
  const { data, error } = await supabaseAdmin
    .from('usuarios')
    .select('usuario, nombre, rol')
    .eq('usuario', cadeteId.toLowerCase())
    .eq('rol', 'cadete')
    .single()

  if (error || !data) {
    return NextResponse.json({
      activo: false,
      eliminado: true,
      motivo: 'Cadete no encontrado en la base de datos',
      puedeReactivar: false,
    })
  }

  return NextResponse.json({
    activo: true,
    eliminado: false,
    motivo: null,
    puedeReactivar: false,
  })
}
