import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { nombresDeClientes } from '@/lib/chefsitos-acceso'

const headers = { 'Cache-Control': 'private, no-store' }

/** Historial de mensajes preparados por el bot o por un administrador. */
export async function GET(request: Request) {
  const sesion = await obtenerSesion()
  if (sesion?.rol !== 'admin') return Response.json({ error: 'No autorizado' }, { status: 403, headers })
  try {
    const db = obtenerSupabaseAdmin()
    let consulta = db.from('mensajes_bot')
      .select('id, telefono, referencia, texto, origen, actor, enviado_en')
      .order('enviado_en', { ascending: false })
      .limit(200)
    // Solo dígitos, letras y guion: el filtro entra a un .or() de PostgREST.
    const buscar = new URL(request.url).searchParams.get('buscar')?.replace(/[^0-9A-Za-z-]/g, '').slice(0, 20)
    if (buscar) consulta = consulta.or(`telefono.ilike.%${buscar}%,referencia.ilike.%${buscar}%`)
    const { data, error } = await consulta
    if (error) throw error
    const filas = data ?? []
    const nombres = await nombresDeClientes([...new Set(filas.map(m => m.telefono))])
    const mensajes = filas.map(m => ({ ...m, cliente: nombres.get(m.telefono) ?? null }))
    return Response.json({ mensajes }, { headers })
  } catch {
    return Response.json({ error: 'No pudimos cargar los mensajes.' }, { status: 503, headers })
  }
}
