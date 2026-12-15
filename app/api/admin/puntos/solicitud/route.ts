import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { autorizarSolicitudAdmin, autorizacionValida, emitirCodigo, firmaAutorizacion, nombresDeClientes } from '@/lib/chefsitos-acceso'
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
    const filas = (data ?? []) as Array<{ telefono?: string; codigo?: string }>
    const nombres = await nombresDeClientes([...new Set(filas.map(s => s.telefono).filter((t): t is string => Boolean(t)))])
    const solicitudes = filas.map((s) => ({
      ...s,
      tokenAutorizacion: s.telefono && s.codigo ? firmaAutorizacion(s.codigo, s.telefono) : undefined,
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
    if (body.accion === 'rechazar') {
      const { data, error } = await obtenerSupabaseAdmin().rpc('rechazar_solicitud_pin', {
        p_codigo: referencia, p_actor: sesion.usuario,
      })
      if (error) throw error
      return data ? Response.json({ ok: true }, { headers }) : fallo('Actualizá la lista.', 409)
    }
    if (body.accion === 'autorizar') {
      const tel = telefonoSocio(body.telefono)
      if (!tel || !autorizacionValida(referencia, tel, body.token)) return fallo('Enlace de autorización inválido.', 403)
      const ok = await autorizarSolicitudAdmin(tel, referencia, sesion.usuario)
      return ok ? Response.json({ ok: true }, { headers }) : fallo('La solicitud ya no está disponible. Actualizá la lista.', 409)
    }
    const tel = telefonoSocio(body.telefono)
    if (!tel || body.accion !== 'preparar') return fallo('Solicitud inválida.', 400)
    const mensaje = await emitirCodigo(tel, referencia, sesion.usuario)
    if (!mensaje) return fallo('Revisá la solicitud. Se permiten 3 envíos, separados por un minuto.', 409)
    return Response.json({ enlace: 'https://wa.me/549' + tel + '?text=' + encodeURIComponent(mensaje) }, { headers })
  } catch (error) {
    const codigo = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
    console.error('[Chefsitos admin] Falló la solicitud', /^[A-Z0-9_]+$/.test(codigo) ? codigo : 'SIN_CODIGO')
    return fallo('No pudimos procesar la solicitud.', 503)
  }
}
