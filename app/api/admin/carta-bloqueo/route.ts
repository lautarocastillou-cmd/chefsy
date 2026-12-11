import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { guardarCartaPedidosHabilitados, obtenerCartaPedidosHabilitados } from '@/lib/carta-pedidos-bloqueo'

export const dynamic = 'force-dynamic'

export async function GET() {
  const sesion = await obtenerSesion()
  if (!sesion || sesion.rol !== 'admin') {
    return NextResponse.json({ error: 'Acceso denegado. Operación reservada para administradores.' }, { status: 403 })
  }
  const habilitado = await obtenerCartaPedidosHabilitados()
  return NextResponse.json({ habilitado }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  const sesion = await obtenerSesion()
  if (!sesion || sesion.rol !== 'admin') {
    return NextResponse.json({ error: 'Acceso denegado. Operación reservada para administradores.' }, { status: 403 })
  }
  const body = await request.json().catch(() => null)
  const habilitado = body?.habilitado
  if (typeof habilitado !== 'boolean') {
    return NextResponse.json({ error: 'Falta el estado del interruptor.' }, { status: 400 })
  }
  const guardado = await guardarCartaPedidosHabilitados(habilitado)
  return NextResponse.json({ habilitado: guardado }, { headers: { 'Cache-Control': 'no-store' } })
}
