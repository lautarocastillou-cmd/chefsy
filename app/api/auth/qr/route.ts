import { NextResponse } from 'next/server'
import { verificarToken, configurarCookieSesion, firmarToken } from '@/lib/auth-server'
import { cookies } from 'next/headers'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const qrToken = searchParams.get('token')

  if (!qrToken) {
    return NextResponse.json({ error: 'Falta el token de acceso' }, { status: 400 })
  }

  try {
    // Verificar que el token sea válido.
    const payload = await verificarToken(qrToken)

    if (!payload || payload.rol !== 'cadete') {
      if (request.headers.get('accept')?.includes('text/html')) {
        const respuesta = NextResponse.redirect(new URL('/repartos', request.url))
        respuesta.headers.set('Referrer-Policy', 'no-referrer')
        respuesta.headers.set('Cache-Control', 'private, no-store')
        return respuesta
      }
      return NextResponse.json({ error: 'Token inválido o expirado' }, { status: 401 })
    }

    // Reabrir el enlace temporal nunca extiende la vigencia original.
    const temporal = payload.soloHoy === true
    const segundos = temporal ? (payload.exp ?? 0) - Math.floor(Date.now() / 1000) : 720 * 3600
    if (segundos <= 0) return NextResponse.json({ error: 'Acceso vencido' }, { status: 401 })
    const sessionToken = temporal ? qrToken : await firmarToken(
      { usuario: payload.usuario, nombre: payload.nombre, rol: payload.rol }, 720
    )
    const cookieOpts = configurarCookieSesion(sessionToken)
    const cookieStore = await cookies()
    cookieStore.set({ ...cookieOpts, maxAge: segundos })

    // Redirigir al panel de cadetería
    const url = new URL('/repartos', request.url)
    const respuesta = NextResponse.redirect(url)
    respuesta.headers.set('Referrer-Policy', 'no-referrer')
    respuesta.headers.set('Cache-Control', 'private, no-store')
    return respuesta
  } catch (error) {
    console.error('[QR Auth] Error:', error)
    return NextResponse.json({ error: 'Error procesando la autorización' }, { status: 500 })
  }
}
