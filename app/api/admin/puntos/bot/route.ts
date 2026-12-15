import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'

const headers = { 'Cache-Control': 'private, no-store' }

/** Estado, eventos y activity reciente del bot de WhatsApp para el panel. */
export async function GET() {
  const sesion = await obtenerSesion()
  if (sesion?.rol !== 'admin') return Response.json({ error: 'No autorizado' }, { status: 403, headers })
  try {
    const db = obtenerSupabaseAdmin()
    const hace24h = new Date(Date.now() - 864e5).toISOString()
    const [estado, eventos, mensajes] = await Promise.all([
      db.from('bot_estado').select('*').eq('id', 1).maybeSingle(),
      db.from('bot_eventos').select('id, tipo, detalle, creado_en').order('creado_en', { ascending: false }).limit(40),
      db.from('mensajes_bot').select('enviado_en', { count: 'exact' }).gte('enviado_en', hace24h).order('enviado_en', { ascending: false }).limit(1),
    ])
    if (estado.error) throw estado.error
    return Response.json({
      estado: estado.data ?? null,
      eventos: eventos.data ?? [],
      mensajes24h: mensajes.count ?? 0,
      ultimoMensaje: mensajes.data?.[0]?.enviado_en ?? null,
      configurado: {
        numero: process.env.NEXT_PUBLIC_CHEFSITOS_WHATSAPP ?? null,
        token: !!process.env.CHEFSITOS_BOT_TOKEN,
        url: process.env.CHEFSITOS_URL ?? null,
      },
      ahora: new Date().toISOString(),
    }, { headers })
  } catch {
    return Response.json({ error: 'No pudimos leer el estado del bot. Verificá que la migración 033 esté aplicada.' }, { status: 503, headers })
  }
}

/** Pide al bot que reinicie la conexión en su próximo latido. */
export async function POST(request: Request) {
  const sesion = await obtenerSesion()
  if (sesion?.rol !== 'admin') return Response.json({ error: 'No autorizado' }, { status: 403, headers })
  const body = await request.json().catch(() => null)
  if (body?.accion !== 'reconectar') return Response.json({ error: 'Acción inválida' }, { status: 400, headers })
  try {
    const db = obtenerSupabaseAdmin()
    const ahora = new Date().toISOString()
    const { data, error } = await db.from('bot_estado')
      .update({ comando: 'reconectar', comando_solicitado_en: ahora })
      .eq('id', 1).select('id')
    if (error) throw error
    if (!data?.length) return Response.json({ error: 'El bot todavía no se conectó desde esta instalación.' }, { status: 409, headers })
    await db.from('bot_eventos').insert({ tipo: 'comando', detalle: 'Reconexión solicitada por ' + sesion.usuario })
    return Response.json({ ok: true }, { headers })
  } catch {
    return Response.json({ error: 'No pudimos enviar el pedido. Verificá la migración 033.' }, { status: 503, headers })
  }
}
