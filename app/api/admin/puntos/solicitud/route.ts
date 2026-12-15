import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { emitirCodigo } from '@/lib/chefsitos-acceso'
import { esCodigoValido, telefonoSocio } from '@/lib/puntos-pin'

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
    return Response.json({ solicitudes: data }, { headers })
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
    if (body.accion === 'rechazar') {
      const { data, error } = await obtenerSupabaseAdmin().rpc('rechazar_solicitud_pin', {
        p_codigo: referencia, p_actor: sesion.usuario,
      })
      if (error) throw error
      return data ? Response.json({ ok: true }, { headers }) : fallo('Actualizá la lista.', 409)
    }
    const tel = telefonoSocio(body.telefono)
    if (!tel || body.accion !== 'preparar') return fallo('Solicitud inválida.', 400)
    const mensaje = await emitirCodigo(tel, referencia, sesion.usuario)
    if (!mensaje) return fallo('Revisá la solicitud. Se permiten 3 envíos, separados por un minuto.', 409)
    return Response.json({ enlace: 'https://wa.me/549' + tel + '?text=' + encodeURIComponent(mensaje) }, { headers })
  } catch {
    return fallo('No pudimos procesar la solicitud.', 503)
  }
}
