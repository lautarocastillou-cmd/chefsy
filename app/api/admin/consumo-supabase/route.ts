import { obtenerSesion } from '@/lib/auth-server'
import { resumenConsumo, resumenRealtime } from '@/lib/monitor-consumo'

export async function GET() {
  const headers = { 'Cache-Control': 'private, no-store' }
  if ((await obtenerSesion())?.rol !== 'admin') {
    return Response.json({ error: 'Acceso denegado' }, { status: 403, headers })
  }
  return Response.json({ ...resumenConsumo(), realtime: resumenRealtime() }, { headers })
}
