// ─────────────────────────────────────────────────────
// app/api/admin/puntos/solicitud/route.ts
// El local activa (o rechaza) la solicitud de PIN de un cliente. Solo admin.
//
// POR QUE EXISTE
// El cliente propone su PIN y recibe un codigo. Ese codigo no sirve de nada
// hasta que alguien del local lo activa: el local tiene el pedido en
// pantalla (nombre, direccion, telefono, productos) y por lo tanto puede
// confirmar que el PIN es de esa persona.
//
// Un atacante puede proponer un PIN, pero no puede activarlo. Esa es la
// diferencia con el modelo anterior, donde el que knew el numero y actua
// primero se quedaba con la cuenta.
//
// GET  -> lista las solicitudes pendientes (con el pedido asociado, para
//         que el local pueda verificarlas de un vistazo)
// POST -> activa el PIN de una solicitud (o la rechaza)
//
// La escritura la hacen las RPCs de la migracion 015:
// solicitar/activar/rechazar_solicitud_pin.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { normalizarCodigo } from '@/lib/puntos-pin'

export const dynamic = 'force-dynamic'

const NO_CACHE = { 'Cache-Control': 'no-store' }
const MAX_PEDIDOS = 30

function mensajeDeError(codigo: string): string | null {
  switch (codigo) {
    case 'CODIGO_NO_ENCONTRADO':
      return 'No hay ninguna solicitud con ese codigo.'
    case 'SOLICITUD_YA_RESUELTA':
      return 'Esa solicitud ya se resolvio antes.'
    case 'SOLICITUD_VENCIDA':
      return 'Esa solicitud vencio (tiene mas de 24 horas). Que el cliente proponga una nueva.'
    default:
      return null
  }
}

/**
 * GET: solicitudes pendientes, con el pedido asociado.
 *
 * El pedido es lo que le permite al local verificar de un vistazo de quien
 * es el PIN: sin el, solo tendria un codigo suelto.
 */
export async function GET() {
  const sesion = await obtenerSesion()
  if (!sesion || sesion.rol !== 'admin') {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403, headers: NO_CACHE })
  }

  try {
    const supabase = obtenerSupabaseAdmin()

    const { data: solicitudes, error } = await supabase
      .from('puntos_solicitudes_pin')
      .select('id, telefono, codigo, estado, creado_en, pedido_id')
      .eq('estado', 'pendiente')
      .order('creado_en', { ascending: false })
      .limit(MAX_PEDIDOS)

    if (error) throw error

    // Los pedidos de los codigos pendientes: son la prueba de que el PIN es
    // de esa persona. Se piden solo los que todavia no tienen pedido guardado.
    const pedidosPorId = new Map<string, any>()
    // Ultimo pedido entregado por telefono: es lo que permite al local
    // verificar de quien es el PIN cuando la solicitud no trae pedido_id.
    const pedidosPorTelefono = new Map<string, any>()
    const idsPedido = (solicitudes ?? [])
      .map((s) => s.pedido_id)
      .filter((id): id is string => Boolean(id))

    if (idsPedido.length > 0) {
      const { data: pedidos } = await supabase
        .from('pedidos')
        .select('id, cliente, telefono, total, estado, created_at, fecha, hora, productos')
        .in('id', idsPedido)
      for (const p of pedidos ?? []) pedidosPorId.set(p.id, p)
    }

    // Para las solicitudes sin pedido guardado, se busca el ultimo pedido
    // entregado de ese telefono: el local necesita ver SOME pedido real.
    const telefonosSinPedido = (solicitudes ?? [])
      .filter((s) => !s.pedido_id)
      .map((s) => s.telefono)
      .filter(Boolean)

    for (const tel of telefonosSinPedido) {
      const { data: ultimo } = await supabase
        .from('pedidos')
        .select('id, cliente, telefono, total, estado, created_at, fecha, hora, productos')
        .eq('telefono', tel)
        .eq('estado', 'entregado')
        .eq('es_prueba', false)
        .order('created_at', { ascending: false })
        .limit(1)
      const pedido = ultimo?.[0]
      if (pedido) {
        const solicitud = (solicitudes ?? []).find((s) => s.telefono === tel)
        if (solicitud) pedidosPorTelefono.set(solicitud.telefono, pedido)
      }
    }

    const lista = (solicitudes ?? []).map((s) => {
      const pedido = s.pedido_id ? pedidosPorId.get(s.pedido_id) : undefined
      const pedidoResuelto = pedido ?? pedidosPorTelefono.get(s.telefono)
      return {
        id: s.id,
        telefono: s.telefono,
        codigo: s.codigo,
        estado: s.estado,
        creadoEn: s.creado_en,
        pedidoId: s.pedido_id ?? pedidoResuelto?.id ?? null,
        pedido: pedidoResuelto
          ? {
              cliente: pedidoResuelto.cliente,
              total: pedidoResuelto.total,
              estado: pedidoResuelto.estado,
              fecha: pedidoResuelto.fecha,
              hora: pedidoResuelto.hora,
            }
          : null,
      }
    })

    return NextResponse.json({ solicitudes: lista }, { headers: NO_CACHE })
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
      return NextResponse.json({ error: 'El codigo no tiene el formato correcto.' }, { status: 400, headers: NO_CACHE })
    }

    const rechazar = body?.accion === 'rechazar'
    const supabase = obtenerSupabaseAdmin()

    if (rechazar) {
      const { data, error } = await supabase.rpc('rechazar_solicitud_pin', {
        p_codigo: codigo,
        p_actor: sesion.usuario,
      })
      if (error) {
        const codigoError = String(error?.message ?? '').trim().split('\n')[0].trim()
        const mensaje = mensajeDeError(codigoError)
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
          { error: 'Falta aplicar la migracion 015 en la base.' },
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
