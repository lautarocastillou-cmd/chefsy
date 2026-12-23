// ─────────────────────────────────────────────────────
// middleware.ts
// Interceptor de rutas privadas de Chefsy.
// Se ejecuta en el Edge Runtime de Next.js antes de
// que cualquier página o API procese la petición.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { jwtVerify } from 'jose/jwt/verify'

const NOMBRE_COOKIE = 'chefsy-token'

// Rutas privadas y los roles que tienen acceso
const REGLAS_ACCESO = [
  { prefijo: '/auditoria',          roles: ['admin', 'jefe'] },
  { prefijo: '/api/admin/auditoria-noche', roles: ['admin', 'jefe'] },
  { prefijo: '/dashboard',          roles: ['admin'] },
  { prefijo: '/pedidos',            roles: ['admin'] },
  { prefijo: '/productos',          roles: ['admin'] },
  { prefijo: '/chefsitos-admin', roles: ['admin'] },
  { prefijo: '/clientes',           roles: ['admin'] },
  { prefijo: '/cierre',             roles: ['admin'] },
  { prefijo: '/nuevo-pedido',       roles: ['admin'] },
  { prefijo: '/configuracion',      roles: ['admin'] },
  { prefijo: '/dev-tools',          roles: ['admin'] },
  { prefijo: '/maptest',            roles: ['admin'] },
  { prefijo: '/cadeteria',          roles: ['admin'] },
  { prefijo: '/repartos',           roles: ['cadete'] },
  { prefijo: '/api/admin/pedidos',  roles: ['admin', 'cadete'] },
  { prefijo: '/api/admin/configuracion', roles: ['admin', 'cadete'] },
  { prefijo: '/api/admin',          roles: ['admin'] },
]

function obtenerClave() {
  const secreto = process.env.CHEFSY_JWT_SECRET
  if (!secreto) {
    throw new Error('CHEFSY_JWT_SECRET no configurada')
  }
  return new TextEncoder().encode(secreto)
}

function rechazarAcceso(request: NextRequest, esPeticionAPI: boolean) {
  if (esPeticionAPI) {
    return new NextResponse(
      JSON.stringify({ error: 'No autenticado. Acceso denegado.' }),
      {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }
    )
  }
  // Redirigir al dashboard (donde el LoginPage se renderiza si no hay sesión)
  const url = request.nextUrl.clone()
  url.pathname = '/dashboard'
  return NextResponse.redirect(url)
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Buscar si la ruta coincide con alguna regla de acceso privado
  const regla = REGLAS_ACCESO.find((r) => pathname.startsWith(r.prefijo))

  // Si no hay regla, es una ruta pública — dejar pasar
  if (!regla) {
    return NextResponse.next()
  }

  const esPeticionAPI = pathname.startsWith('/api/')
  const token = request.cookies.get(NOMBRE_COOKIE)?.value

  // Sin token
  if (!token) {
    // Si ya va a /dashboard o /auditoria, dejar pasar para que se renderice el LoginPage inline
    if (pathname === '/repartos' || pathname === '/dashboard' || pathname === '/auditoria') {
      return NextResponse.next()
    }
    return rechazarAcceso(request, esPeticionAPI)
  }

  try {
    // Verificar firma y expiración del JWT en el Edge Runtime
    const { payload } = await jwtVerify(token, obtenerClave(), { audience: 'chefsy:admin' })
    const rolUsuario = payload.rol as string

    // Verificar que el rol del usuario tiene permiso para esta ruta
    const gpsPropio = rolUsuario === 'cadete' && pathname === '/api/admin/cadetes' && request.method === 'POST'
    if (!gpsPropio && !regla.roles.includes(rolUsuario)) {
      if (esPeticionAPI) return NextResponse.json({ error: 'Sin permiso' }, { status: 403 })
      if (rolUsuario === 'admin' && pathname === '/repartos') {
        return NextResponse.redirect(new URL('/cadeteria', request.url))
      }
      // Si es un cadete intentando acceder a una ruta de admin, redirigir a su panel
      if (rolUsuario === 'cadete') {
        return NextResponse.redirect(new URL('/repartos', request.url))
      }
      // Si es un jefe intentando acceder a rutas operativas, redirigir a /auditoria (salvo peticiones API)
      if (rolUsuario === 'jefe' && !esPeticionAPI) {
        return NextResponse.redirect(new URL('/auditoria', request.url))
      }
      // Para otros casos no autorizados, denegar el acceso
      return rechazarAcceso(request, esPeticionAPI)
    }

    // Acceso concedido — continuar con la petición
    return NextResponse.next()
  } catch {
    // JWT inválido, manipulado o expirado
    // Si ya está en /dashboard o /auditoria, dejar pasar limpiando la cookie para evitar bucles
    if (pathname === '/repartos' || pathname === '/dashboard' || pathname === '/auditoria') {
      const response = NextResponse.next()
      response.cookies.delete(NOMBRE_COOKIE)
      return response
    }
    const response = rechazarAcceso(request, esPeticionAPI)
    response.cookies.delete(NOMBRE_COOKIE)
    return response
  }
}

// Limitar la ejecución del middleware a las rutas que necesitan protección
export const config = {
  matcher: [
    '/auditoria/:path*',
    '/dashboard/:path*',
    '/pedidos/:path*',
    '/productos/:path*',
    '/chefsitos-admin/:path*',
    '/clientes/:path*',
    '/cierre/:path*',
    '/nuevo-pedido/:path*',
    '/configuracion/:path*',
    '/dev-tools/:path*',
    '/maptest/:path*',
    '/cadeteria/:path*',
    '/repartos/:path*',
    '/api/admin/:path*',
  ],
}
