import { NextResponse } from 'next/server'
import { obtenerIpCliente } from '@/lib/rate-limit'

/**
 * Devuelve únicamente la IP que el servidor observa para que el aviso de
 * autorización pueda ayudar al administrador a reconocer el dispositivo.
 * No guarda el dato ni recibe credenciales.
 */
export async function GET(request: Request) {
  return NextResponse.json(
    { ip: obtenerIpCliente(request) },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
