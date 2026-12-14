import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { normalizarCodigo } from '@/lib/puntos-pin'

export const dynamic = 'force-dynamic'

const NO_CACHE = { 'Cache-Control': 'no-store' }

function mensajeDeError(codigo: string): string | null {
  switch (codigo) {
    case 'CODIGO_NO_ENCONTRADO':
      return 'No hay ninguna solicitud con ese código.'
    case 'SOLICITUD_YA_RESUELTA':
      return 'Esa solicitud ya se resolvió antes.'
    case 'SOLICITUD_VENCIDA':
      return 'Esa solicitud venció (tiene más de 24 horas). Que el cliente proponga una nueva.'
    default:
      return null
  }
}

// El pedido sirve como referencia. El titular se confirma por WhatsApp.
export async function GET() {
  const sesion = await obtenerSesion()
  if (!sesion || sesion.rol !== 'admin') {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403, headers: NO_CACHE })
  }

  try {
    const { data, error } = await obtenerSupabaseAdmin().rpc('club_solicitudes')
    if (error) throw error
    return NextResponse.json({ solicitudes: data }, { headers: NO_CACHE })
  } catch (err) {
    console.error('[Admin Puntos Solicitud] Error GET:', err)
    return NextResponse.json({ error: 'No pudimos cargar las solicitudes.' }, { status: 500, headers: NO_CACHE })
  }
}

/**
 * POST: activar o rechazar una solicitud.
 */
export async function POST(request: Request) {
  const sesion = await obtenerSesion()
  if (!sesion || sesion.rol !== 'admin') {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403, headers: NO_CACHE })
  }

  try {
    const body = await request.json().catch(() => ({}))
    const codigo = normalizarCodigo(body?.codigo)
    if (!codigo) {
      return NextResponse.json({ error: 'El código no tiene el formato correcto.' }, { status: 400, headers: NO_CACHE })
    }

    if (!['activar','rechazar'].includes(body?.accion)) {
      return NextResponse.json({ error: 'Elegí activar o rechazar.' }, { status: 400, headers: NO_CACHE })
    }
    const rechazar = body.accion === 'rechazar'
    const supabase = obtenerSupabaseAdmin()

    if (rechazar) {
      const { data, error } = await supabase.rpc('rechazar_solicitud_pin', {
        p_codigo: codigo,
        p_actor: sesion.usuario,
      })
      if (error) {
        const codigoError = String(error?.message ?? '').trim().split('\n')[0].trim()
        const mensaje = mensajeDeError(codigoError)
        if ((error as { code?: string })?.code === 'PGRST202') {
          return NextResponse.json(
            { error: 'Verificá que se aplicaron las migraciones 015 y 024.' },
            { status: 503, headers: NO_CACHE }
          )
        }
        return NextResponse.json(
          { error: mensaje ?? 'No pudimos rechazar la solicitud.', codigo: codigoError },
          { status: 400, headers: NO_CACHE }
        )
      }
      if (!data) {
        return NextResponse.json(
          { error: 'Esa solicitud ya no estaba pendiente.' },
          { status: 409, headers: NO_CACHE }
        )
      }
      return NextResponse.json({ ok: true, accion: 'rechazada', codigo }, { headers: NO_CACHE })
    }

    const { data, error } = await supabase.rpc('activar_solicitud_pin', {
      p_codigo: codigo,
      p_actor: sesion.usuario,
    })

    if (error) {
      const codigoError = String(error?.message ?? '').trim().split('\n')[0].trim()
      const mensaje = mensajeDeError(codigoError)
      if ((error as { code?: string })?.code === 'PGRST202') {
        return NextResponse.json(
          { error: 'Verificá que se aplicaron las migraciones 015 y 024.' },
          { status: 503, headers: NO_CACHE }
        )
      }
      return NextResponse.json(
        { error: mensaje ?? 'No pudimos activar el PIN.', codigo: codigoError },
        { status: 400, headers: NO_CACHE }
      )
    }

    return NextResponse.json(
      {
        ok: true,
        accion: 'activada',
        codigo,
        saldo: Number(data) || 0,
      },
      { headers: NO_CACHE }
    )
  } catch (err) {
    console.error('[Admin Puntos Solicitud] Error POST:', err)
    return NextResponse.json({ error: 'No pudimos procesar la solicitud.' }, { status: 500, headers: NO_CACHE })
  }
}
