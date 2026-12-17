import { randomBytes, timingSafeEqual } from 'node:crypto'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { origenChefsitos, resumenEnlace } from '@/lib/chefsitos-acceso'
import { esCodigoValido } from '@/lib/puntos-pin'
import { obtenerIpCliente, verificarRateLimit } from '@/lib/rate-limit'

const headers = { 'Cache-Control': 'private, no-store' }
export async function POST(request: Request) {
  const clave = process.env.CHEFSITOS_BOT_TOKEN
  if (!clave || clave.length < 32) return new Response(null, { status: 503 })
  const esperada = Buffer.from('Bearer ' + clave)
  const recibida = Buffer.from(request.headers.get('authorization') || '')
  if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) return new Response(null, { status: 401 })
  if (!verificarRateLimit('club-bot:' + obtenerIpCliente(request), 90, 60).permitido) return new Response(null, { status: 429 })
  const body = await request.json().catch(() => null)
  try {
    const db = obtenerSupabaseAdmin()
    const aviso = typeof body?.referencia === 'string' &&
      /^aviso-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(body.referencia)
    if (body?.accion === 'confirmar' && (aviso || esCodigoValido(body.referencia)) &&
        typeof body.token === 'string' && /^[a-f0-9]{64}$/.test(body.token)) {
      const { error } = await db.rpc(aviso ? 'club_confirmar_aviso' : 'club_confirmar_envio', {
        referencia: body.referencia, resumen: resumenEnlace(body.token),
      })
      if (error) throw error
      return new Response(null, { status: 204, headers })
    }
    if (body?.accion !== 'siguiente') return new Response(null, { status: 400, headers })
    const token = randomBytes(32).toString('hex')
    const origen = origenChefsitos().origin
    const params = { resumen: resumenEnlace(token) }
    const reserva = await db.rpc('club_reservar_mensaje', params)
    // Mantener las altas disponibles durante el despliegue de la migración 036.
    const { data, error } = reserva.error?.code === 'PGRST202'
      ? await db.rpc('club_reservar_enlace', params)
      : reserva
    if (error) throw error
    if (!data) return new Response(null, { status: 204, headers })
    const { referencia, telefono, recuperacion } = data
    if (data.mensaje) return Response.json({ telefono, referencia, token, mensaje: data.mensaje }, { headers })
    const enlace = origen + '/chefsitos#alta=' + referencia + '.' + token
    const titulo = recuperacion ? 'Restablecé tu PIN de Chefsitos' : 'Activá tu cuenta de Chefsitos'
    const mensaje = titulo + ' con este enlace personal de un solo uso. Vence en 10 minutos. Si no lo pediste, ignorá este mensaje. No compartas el enlace.\n' + enlace
    return Response.json({ telefono, referencia, token, mensaje }, { headers })
  } catch {
    return new Response(null, { status: 503, headers })
  }
}
