import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { normalizarTelefonoArgentino, problemaNombre, problemaTelefono } from '@/lib/motor-clientes'
import { invalidarCache } from '@/lib/cache-servidor'
import { responderError } from '@/lib/api-error'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || (sesion.rol !== 'admin' && sesion.rol !== 'cajero')) {
      return NextResponse.json({ error: 'Acceso denegado. Se requiere sesión autorizada.' }, { status: 403 })
    }

    const { nombrePrincipal, telefonoPrincipal, pedidoIds } = await request.json()
    const nombre = typeof nombrePrincipal === 'string' ? nombrePrincipal.trim().replace(/\s+/g, ' ') : ''
    const tel = typeof telefonoPrincipal === 'string' ? telefonoPrincipal : ''
    if (nombre.length > 120 || tel.length > 40 || problemaNombre(nombre) || problemaTelefono(tel)) {
      return NextResponse.json({ error: 'Revisá el nombre y el teléfono con código de área.' }, { status: 400 })
    }
    if (!Array.isArray(pedidoIds) || !pedidoIds.length || pedidoIds.length > 2000 ||
        pedidoIds.some(id => typeof id !== 'string' || !id.trim() || id.length > 64)) {
      return NextResponse.json({ error: 'Selección de pedidos inválida.' }, { status: 400 })
    }
    const telefono = normalizarTelefonoArgentino(tel)
    const filas = Array.from(new Set<string>(pedidoIds), pedido_id => ({pedido_id, nombre, telefono}))
    const { error } = await obtenerSupabaseAdmin().from('agenda_correcciones').upsert(filas)
    if (error) {
      if (error.code === 'PGRST205' || error.code === '42P01') {
        return NextResponse.json({error: 'Falta aplicar la migración 032 de la agenda.'}, {status: 503})
      }
      throw error
    }
    invalidarCache('clientes_sugerencias_cache')
    return NextResponse.json({ok: true, mensaje: 'Agenda actualizada para ' + filas.length + ' pedidos.'})
  } catch (error: unknown) {
    return responderError(error, { contexto: '[Agenda]', mensaje: 'No se pudieron guardar los cambios.' })
  }
}
