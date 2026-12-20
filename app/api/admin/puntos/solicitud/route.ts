import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { nombresDeClientes } from '@/lib/chefsitos-acceso'
import { esCodigoValido } from '@/lib/puntos-pin'

const headers = { 'Cache-Control': 'private, no-store' }
function fallo(error: string, status: number) {
  return Response.json({ error }, { status, headers })
}

export async function GET() {
  const sesion = await obtenerSesion()
  if (sesion?.rol !== 'admin') return fallo('No autorizado', 403)
  try {
    const { data, error } = await obtenerSupabaseAdmin().rpc('club_solicitudes')
    if (error) throw error
    const filas = (data ?? []) as Array<{ telefono?: string; codigo?: string }>
    const nombres = await nombresDeClientes([...new Set(filas.map(s => s.telefono).filter((t): t is string => Boolean(t)))])
    const solicitudes = filas.map((s) => ({
      ...s,
      cliente: s.telefono ? nombres.get(s.telefono) : undefined,
    }))
    return Response.json({ solicitudes }, { headers })
  } catch {
    return fallo('No pudimos cargar las solicitudes.', 503)
  }
}

export async function POST(request: Request) {
  const sesion = await obtenerSesion()
  if (sesion?.rol !== 'admin') return fallo('No autorizado', 403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) return fallo('Solicitud inválida.', 400)
  const body = await request.json().catch(() => null)
  const referencia = body?.codigo
  if (!esCodigoValido(referencia)) return fallo('Revisá la referencia.', 400)
  try {
    if (body.accion === 'reenviar') {
      if (typeof body.id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(body.id)
        || !Number.isInteger(body.envios) || body.envios < 0 || body.envios >= 4) {
        return fallo('Actualizá la lista de solicitudes.', 400)
      }
      const { data, error } = await obtenerSupabaseAdmin().rpc('club_reencolar_admin', {
        solicitud: body.id, referencia, intentos: body.envios,
      })
      if (error?.code === 'PGRST202') return fallo('Aplicá la migración 040 en Supabase.', 503)
      if (error) throw error
      return data ? Response.json({ enCola: true }, { headers })
        : fallo('No se pudo reenviar. Actualizá la lista y verificá que haya pasado un minuto desde el último envío.', 409)
    }
    if (body.accion === 'rechazar') {
      const { data, error } = await obtenerSupabaseAdmin().rpc('rechazar_solicitud_pin', {
        p_codigo: referencia, p_actor: sesion.usuario,
      })
      if (error) throw error
      return data ? Response.json({ ok: true }, { headers }) : fallo('Actualizá la lista.', 409)
    }
    return fallo('La verificación se realiza únicamente con el enlace del bot.', 400)
  } catch (error) {
    const codigo = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
    console.error('[Chefsitos admin] Falló la solicitud', /^[A-Z0-9_]+$/.test(codigo) ? codigo : 'SIN_CODIGO')
    return fallo('No pudimos procesar la solicitud.', 503)
  }
}
