// ─────────────────────────────────────────────────────
// app/api/puntos/solicitar-pin/route.ts
// POST → el cliente propone su PIN y recibe un codigo de activacion.
//
// POR QUE EXISTE
// Antes el local fijaba el PIN a mano y se lo comunicaba al cliente de otra
// forma. Con esto, el cliente elige su PIN, la app le da un codigo, y el
// local lo activa desde el panel. El local ve el pedido en pantalla, asi que
// puede confirmar que el PIN es de esa persona.
//
// El atacante puede PROPONER un PIN, pero no puede ACTIVARLO: activar es
// una accion del local. Esa es la diferencia con el modelo anterior, donde
// el que ganaba la carrera creaba el PIN.
//
// El PIN nunca viaja en claro por la app: se hashea en la base (la RPC
// guardar_pin_cliente usa hash_pin_puntos). El codigo si se muestra, pero
// solo sirve si el local lo activa.
//
// Idempotencia: si el cliente vuelve a proponer, su solicitud pendiente
// anterior se invalida y se crea una nueva. Nunca hay dos pendientes.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerIpCliente, verificarRateLimit } from '@/lib/rate-limit'
import { normalizarTelefono, MENSAJES_PUNTOS } from '@/lib/puntos-servidor'
import { chefsitosHabilitadoParaSesion } from '@/lib/chefsitos-acceso'
import { esPinValido, generarCodigoActivacion, normalizarCodigo } from '@/lib/puntos-pin'

export const dynamic = 'force-dynamic'

const NO_CACHE = { 'Cache-Control': 'no-store' }

// Proponer un PIN no es una accion frecuente: 3 por numero cada 10 minutos
// alcanza para reintentar si se corta la red, y frena el que prueba codigos.
const MAX_SOLICITUDES_POR_TELEFONO = 3
const MAX_SOLICITUDES_POR_IP = 8
const VENTANA_SEG = 10 * 60

export async function POST(request: Request) {
  // Chefsitos esta en desarrollo: solo la sesion admin puede usar esto.
  if (!(await chefsitosHabilitadoParaSesion())) {
    return NextResponse.json({ error: 'No encontrado.' }, { status: 404, headers: NO_CACHE })
  }

  try {
    const ip = obtenerIpCliente(request)
    const limiteIp = verificarRateLimit(`puntos-solicitar-pin:${ip}`, MAX_SOLICITUDES_POR_IP, VENTANA_SEG)
    if (!limiteIp.permitido) {
      return NextResponse.json(
        { error: 'Demasiados intentos. Espera unos minutos.' },
        { status: 429, headers: { ...NO_CACHE, 'Retry-After': String(limiteIp.segundosParaReset) } }
      )
    }

    const body = await request.json().catch(() => ({}))
    const telefono = normalizarTelefono(body?.telefono)
    if (!telefono) {
      return NextResponse.json({ error: MENSAJES_PUNTOS.TELEFONO_INVALIDO }, { status: 400, headers: NO_CACHE })
    }

    const limiteTel = verificarRateLimit(
      `puntos-solicitar-pin-tel:${telefono}`,
      MAX_SOLICITUDES_POR_TELEFONO,
      VENTANA_SEG
    )
    if (!limiteTel.permitido) {
      return NextResponse.json(
        { error: 'Demasiados intentos para este numero. Espera unos minutos.' },
        { status: 429, headers: { ...NO_CACHE, 'Retry-After': String(limiteTel.segundosParaReset) } }
      )
    }

    const pin = String(body?.pin ?? '')
    if (!esPinValido(pin)) {
      return NextResponse.json({ error: MENSAJES_PUNTOS.PIN_INVALIDO }, { status: 400, headers: NO_CACHE })
    }

    // El codigo lo genera el servidor. El cliente no lo elige: si lo eligiera,
    // podria adivinar el de otro o el suyo propio quedaria vulnerable a
    // fuerza bruta sobre un espacio de 32^6.
    const codigo = normalizarCodigo(generarCodigoActivacion())
    if (!codigo) {
      return NextResponse.json({ error: 'No pudimos generar el codigo. Intenta de nuevo.' }, { status: 500, headers: NO_CACHE })
    }

    const pedidoId = typeof body?.pedidoId === 'string' ? body.pedidoId.trim().slice(0, 64) : null

    const { data, error } = await obtenerSupabaseAdmin().rpc('solicitar_pin_cliente', {
      p_telefono: telefono,
      p_pin: pin,
      p_codigo: codigo,
      p_pedido: pedidoId,
    })

    if (error) {
      const codigoError = String(error?.message ?? '').trim().split('\n')[0].trim()
      const mensaje = MENSAJES_PUNTOS[codigoError] ?? 'No pudimos registrar tu PIN.'
      const estado = codigoError === 'SIN_PEDIDOS_ENTREGADOS' ? 403 : 400
      return NextResponse.json({ error: mensaje, codigo: codigoError }, { status: estado, headers: NO_CACHE })
    }

    return NextResponse.json(
      {
        ok: true,
        codigo: String(data ?? codigo),
        telefono,
      },
      { headers: NO_CACHE }
    )
  } catch (err) {
    console.error('[Puntos Solicitar Pin] Error POST:', err)
    return NextResponse.json({ error: 'No pudimos registrar tu PIN.' }, { status: 500, headers: NO_CACHE })
  }
}
