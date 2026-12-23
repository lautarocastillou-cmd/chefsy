import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { obtenerSesion, firmarToken } from '@/lib/auth-server'

export async function POST(req: Request) {
  try {
    // Solo admins pueden generar QRs
    const sesion = await obtenerSesion()
    if (!sesion || sesion.rol !== 'admin') {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const body = await req.json()
    const { usuario, nombre, soloHoy } = body

    if (typeof usuario !== 'string' || !usuario.trim() || !nombre) {
      return NextResponse.json({ error: 'Faltan datos del cadete' }, { status: 400 })
    }

    const { data: cadete, error } = await obtenerSupabaseAdmin()
      .from('usuarios').select('usuario, nombre').eq('usuario', usuario).eq('rol', 'cadete').maybeSingle()
    if (error) throw error
    if (!cadete) return NextResponse.json({ error: 'Cadete no encontrado' }, { status: 404 })

    const token = await firmarToken({
      usuario: cadete.usuario,
      nombre: cadete.nombre,
      rol: 'cadete',
      ...(soloHoy === true ? { soloHoy: true as const } : {})
    }, 72)

    return NextResponse.json({ token, soloHoy: soloHoy === true }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('Error generando token QR:', error)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}
