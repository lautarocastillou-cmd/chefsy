import { timingSafeEqual } from 'node:crypto'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerIpCliente, verificarRateLimit } from '@/lib/rate-limit'

const headers = { 'Cache-Control': 'private, no-store' }
const ESTADOS = new Set(['iniciando', 'esperando_qr', 'conectado', 'reconectando', 'desconectado', 'error', 'detenido'])
const COMANDO_VIGENCIA_MS = 5 * 60_000

function texto(valor: unknown, max: number): string | null {
  return typeof valor === 'string' && valor.trim() ? valor.trim().slice(0, max) : null
}

/** Latido y eventos del bot local. Devuelve el comando pendiente, si hay. */
export async function POST(request: Request) {
  const clave = process.env.CHEFSITOS_BOT_TOKEN
  if (!clave || clave.length < 32) return new Response(null, { status: 503 })
  const esperada = Buffer.from('Bearer ' + clave)
  const recibida = Buffer.from(request.headers.get('authorization') || '')
  if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) return new Response(null, { status: 401 })
  if (!verificarRateLimit('club-bot-estado:' + obtenerIpCliente(request), 120, 60).permitido) return new Response(null, { status: 429 })

  const body = await request.json().catch(() => null)
  const estado = texto(body?.estado, 20)
  if (!estado || !ESTADOS.has(estado)) return new Response(null, { status: 400 })

  const numero = typeof body?.numero === 'string' && /^[0-9]{10,15}$/.test(body.numero) ? body.numero : null
  const bateria = Number.isInteger(body?.bateria) && body.bateria >= 0 && body.bateria <= 100 ? body.bateria : null
  const mensajes = Number.isInteger(body?.mensajes) && body.mensajes >= 0 ? body.mensajes : null
  const qr = typeof body?.qr === 'string' && body.qr.length <= 4000 ? body.qr : null
  const ahora = new Date().toISOString()

  try {
    const db = obtenerSupabaseAdmin()
    const { data: anterior } = await db.from('bot_estado').select('*').eq('id', 1).maybeSingle()

    let comando: string | null = null
    if (anterior?.comando && anterior.comando_solicitado_en) {
      const edad = Date.now() - new Date(anterior.comando_solicitado_en).getTime()
      if (edad >= 0 && edad < COMANDO_VIGENCIA_MS) comando = anterior.comando
    }

    const fila = {
      id: 1,
      estado,
      numero: numero ?? anterior?.numero ?? null,
      nombre: texto(body?.nombre, 120) ?? anterior?.nombre ?? null,
      bateria,
      detalle: texto(body?.detalle, 400),
      qr,
      qr_actualizado_en: qr ? ahora : null,
      version: texto(body?.version, 40) ?? anterior?.version ?? null,
      mensajes,
      iniciado_en: estado === 'conectado' && anterior?.estado !== 'conectado' ? ahora : (anterior?.iniciado_en ?? ahora),
      actualizado_en: ahora,
      comando: null,
      comando_solicitado_en: null,
    }
    const { error } = await db.from('bot_estado').upsert(fila, { onConflict: 'id' })
    if (error) throw error

    if (anterior?.estado !== estado) {
      const detalle = texto(body?.detalle, 400) ?? (estado === 'conectado' && fila.numero ? 'Línea ' + fila.numero : null)
      await db.from('bot_eventos').insert({ tipo: estado, detalle })
      await db.from('bot_eventos').delete().lt('creado_en', new Date(Date.now() - 30 * 864e5).toISOString())
    }
    return comando ? Response.json({ comando }, { headers }) : new Response(null, { status: 204, headers })
  } catch {
    return new Response(null, { status: 503, headers })
  }
}
