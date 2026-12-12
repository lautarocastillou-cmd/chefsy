// =====================================================
// app/api/admin/puntos/pin/route.ts
// El local (admin) fija el PIN de Chefsitos de un cliente. Solo admin.
//
// POR QUE EXISTE
// Antes el PIN lo creaba el propio cliente desde /chefsitos con solo su
// telefono. Eso dejaba la puerta abierta: si alguien conocia el numero de
// un cliente y actua antes que el, creaba el PIN primero y se quedaba con
// la cuenta (los Chefsitos y los canjes).
//
// Ahora el PIN inicial lo fija el local, que ademas ve el pedido en pantalla
// (nombre, direccion, telefono) y por lo tanto puede confirmar que la
// persona es esa. El cliente sigue cambiando su PIN cuando quiere, pero
// para eso tiene que conocer el anterior.
//
// La escritura la hace la RPC fijar_pin_admin (migracion 014): hashea el PIN,
// no pisa un PIN que ya existe y deja registro de quien lo fijo.
// =====================================================

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { normalizarTelefono, MENSAJES_PUNTOS } from '@/lib/puntos-servidor'

export const dynamic = 'force-dynamic'

const NO_CACHE = { 'Cache-Control': 'no-store' }
const MAX_MOTIVO = 200

function mensajeDeError(codigo: string): string | null {
  switch (codigo) {
    case 'PIN_INVALIDO':
      return 'El PIN tiene que tener 4 digitos.'
    case 'YA_TIENE_PIN':
      return 'Esta cuenta ya tiene PIN. Si el cliente lo olvido, usa el boton de resetear.'
    case 'MOTIVO_REQUERIDO':
      return 'Escribi un motivo de al menos 3 caracteres.'
    case 'TELEFONO_INVALIDO':
      return MENSAJES_PUNTOS.TELEFONO_INVALIDO
    default:
      return null
  }
}

export async function POST(request: Request) {
  const sesion = await obtenerSesion()
  if (!sesion || sesion.rol !== 'admin') {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403, headers: NO_CACHE })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const telefono = normalizarTelefono(body?.telefono)
    if (!telefono) {
      return NextResponse.json({ error: MENSAJES_PUNTOS.TELEFONO_INVALIDO }, { status: 400, headers: NO_CACHE })
    }

    const pin = String(body?.pin ?? '')
    if (!/^\d{4}$/.test(pin)) {
      return NextResponse.json(
        { error: 'El PIN tiene que tener 4 digitos.' },
        { status: 400, headers: NO_CACHE }
      )
    }

    const motivo = typeof body?.motivo === 'string' ? body.motivo.trim() : ''
    if (motivo.length < 3 || motivo.length > MAX_MOTIVO) {
      return NextResponse.json(
        { error: 'Escribi un motivo de entre 3 y 200 caracteres.' },
        { status: 400, headers: NO_CACHE }
      )
    }

    // Resetear: el cliente olvido su PIN. Es la unica salida para una
    // cuenta con PIN que el cliente no puede cambiar por si mismo.
    const resetear = body?.resetear === true

    const { data, error } = await obtenerSupabaseAdmin().rpc('fijar_pin_admin', {
      p_telefono: telefono,
      p_pin: pin,
      p_motivo: motivo,
      p_actor: sesion.usuario,
      p_resetar: resetear,
    })

    if (error) {
      const crudo = String((error as { message?: string })?.message ?? '')
      const codigo = crudo.trim().split(/\s+/)[0] ?? ''
      const mensaje = mensajeDeError(codigo)
      if (mensaje) {
        return NextResponse.json({ error: mensaje, codigo }, { status: 400, headers: NO_CACHE })
      }
      if ((error as { code?: string })?.code === 'PGRST202') {
        return NextResponse.json(
          { error: 'Falta aplicar la migracion 014 en la base.' },
          { status: 503, headers: NO_CACHE }
        )
      }
      throw error
    }

    return NextResponse.json(
      {
        ok: true,
        telefono,
        saldo: Number(data) || 0,
        resetear,
        pinFijadoPor: sesion.usuario,
        pinFijadoEn: new Date().toISOString(),
      },
      { headers: NO_CACHE }
    )
  } catch (err) {
    console.error('[Admin Puntos Pin] Error:', err)
    return NextResponse.json({ error: 'No pudimos fijar el PIN.' }, { status: 500, headers: NO_CACHE })
  }
}
