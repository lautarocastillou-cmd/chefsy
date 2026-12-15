import { timingSafeEqual } from 'node:crypto'
import { emitirCodigo } from '@/lib/chefsitos-acceso'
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
  if (!esCodigoValido(body?.referencia) || typeof body.telefono !== 'string' || !/^[0-9]{10}$/.test(body.telefono)) {
    return new Response(null, { status: 400 })
  }
  try {
    const mensaje = await emitirCodigo(body.telefono, body.referencia, 'Bot del local')
    return mensaje ? Response.json({ mensaje }, { headers }) : new Response(null, { status: 204, headers })
  } catch {
    return new Response(null, { status: 503, headers })
  }
}
