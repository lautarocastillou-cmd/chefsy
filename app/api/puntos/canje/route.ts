// ─────────────────────────────────────────────────────
// app/api/puntos/canje/route.ts
// POST → canjea Chefsitos por un premio.
//
// Todo lo decide la base en una sola transacción (canjear_premio): PIN,
// saldo y stock, con la cuenta bloqueada. Este endpoint solo genera el id
// del pedido de canje, inserta el pedido con ese id y avisa al panel.
//
// El pedido de canje entra a /pedidos como uno más: total $0, método
// «puntos» y el nombre del premio, para que cocina lo prepare y el cajero
// lo entregue. Si el pedido se cancela, los puntos se devuelven.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerIpCliente, verificarRateLimit } from '@/lib/rate-limit'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import { notificarCambioPedido } from '@/lib/pedidos-broadcast'
import { MENSAJES_PUNTOS, normalizarTelefono, traducirErrorPuntos } from '@/lib/puntos-servidor'
import { chefsitosHabilitadoParaSesion } from '@/lib/chefsitos-acceso'

export const dynamic = 'force-dynamic'

const NO_CACHE = { 'Cache-Control': 'no-store' }

// Un PIN son 4 dígitos: sin este límite, 10.000 intentos lo adivinan.
const MAX_CANJES_POR_IP = 6
const VENTANA_SEG = 10 * 60

export async function POST(request: Request) {
  // Chefsitos está en desarrollo: solo la sesión admin puede canjear.
  if (!(await chefsitosHabilitadoParaSesion())) {
    return NextResponse.json({ error: 'No encontrado.' }, { status: 404, headers: NO_CACHE })
  }

  try {
    const ip = obtenerIpCliente(request)
    const limite = verificarRateLimit(`puntos-canje:${ip}`, MAX_CANJES_POR_IP, VENTANA_SEG)
    if (!limite.permitido) {
      return NextResponse.json(
        { error: 'Demasiados intentos de canje. Esperá unos minutos.' },
        { status: 429, headers: { ...NO_CACHE, 'Retry-After': String(limite.segundosParaReset) } }
      )
    }

    const body = await request.json().catch(() => ({}))
    const telefono = normalizarTelefono(body?.telefono)
    if (!telefono) {
      return NextResponse.json({ error: MENSAJES_PUNTOS.TELEFONO_INVALIDO }, { status: 400, headers: NO_CACHE })
    }

    const premioId = typeof body?.premioId === 'string' ? body.premioId.trim() : ''
    const pin = String(body?.pin ?? '')
    if (!premioId || !/^\d{4}$/.test(pin)) {
      return NextResponse.json({ error: MENSAJES_PUNTOS.PIN_INVALIDO }, { status: 400, headers: NO_CACHE })
    }

    const nombre = typeof body?.nombre === 'string' ? body.nombre.trim().slice(0, 60) : ''
    const tipoEntrega = body?.tipoEntrega === 'delivery' ? 'delivery' : 'retiro'

    // El id del canje lo genera el servidor y es el mismo para el débito de
    // puntos y para el pedido: si el cliente toca dos veces, la base rechaza
    // el segundo débito por idempotencia y el pedido no se duplica.
    const pedidoId = `canje-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

    const supabase = obtenerSupabaseAdmin()
    const { data, error } = await supabase.rpc('canjear_premio', {
      p_telefono: telefono,
      p_pin: pin,
      p_premio_id: premioId,
      p_pedido_id: pedidoId,
    })

    if (error) {
      const traducido = traducirErrorPuntos(error)
      return NextResponse.json({ error: traducido.mensaje, codigo: traducido.codigo }, { status: traducido.estado, headers: NO_CACHE })
    }

    const canje = Array.isArray(data) ? data[0] : data
    if (!canje) {
      return NextResponse.json({ error: 'No pudimos procesar el canje.' }, { status: 500, headers: NO_CACHE })
    }

    // Puntos ya debitados: ahora sí, el pedido que cocina va a preparar.
    const pedidoCanje = {
      id: pedidoId,
      cliente: nombre || 'Canje de Chefsitos',
      telefono,
      tipoEntrega,
      direccion: tipoEntrega === 'delivery' ? 'A coordinar con el cliente' : 'Retiro por el local',
      productos: [
        {
          id: `${canje.producto_id}-${Date.now()}`,
          nombre: canje.producto_nombre,
          cantidad: 1,
          precio: 0,
          idCatalogo: canje.producto_id,
        },
      ],
      total: 0,
      costoEnvio: 0,
      estado: 'nuevo',
      metodoPago: 'puntos',
      observaciones: `CANJE DE CHEFSITOS: −${canje.puntos_gastados} pts. No cobrar.`,
      hora: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
      fecha: obtenerFechaNegocio(new Date()),
      created_at: new Date().toISOString(),
      puntos_gastados: canje.puntos_gastados,
      puntos_ganados: 0,
      archivado: false,
    }

    const { error: errorPedido } = await supabase.from('pedidos').insert(pedidoCanje)
    if (errorPedido) {
      // Los puntos ya se debitaron. Se devuelve el dinero del cliente antes de
      // avisar: lo contrario sería cobrarle puntos por un premio que no llega.
      console.error(`[Puntos Canje] El pedido ${pedidoId} no se insertó; se revierten los puntos:`, errorPedido.message)
      const { error: errorReversion } = await supabase.rpc('revertir_canje_fallido', {
        p_telefono: telefono,
        p_pedido_id: pedidoId,
      })
      if (errorReversion) {
        console.error(`[Puntos Canje] FALLÓ la reversión de ${pedidoId}:`, errorReversion.message)
      }
      return NextResponse.json({ error: 'No pudimos registrar tu canje. Tus Chefsitos no cambiaron.' }, { status: 500, headers: NO_CACHE })
    }

    try {
      await notificarCambioPedido(pedidoId, 'insert')
    } catch {
      // el panel refetchea solo; el canje ya está hecho
    }

    return NextResponse.json(
      {
        ok: true,
        pedidoId,
        puntosGastados: canje.puntos_gastados,
        saldoAnterior: canje.saldo_anterior,
        saldoNuevo: canje.saldo_nuevo,
        premio: canje.producto_nombre,
      },
      { headers: NO_CACHE }
    )
  } catch (err) {
    console.error('[Puntos Canje] Error POST:', err)
    return NextResponse.json({ error: 'No pudimos procesar el canje.' }, { status: 500, headers: NO_CACHE })
  }
}
