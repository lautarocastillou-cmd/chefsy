// ─────────────────────────────────────────────────────
// app/api/puntos/canje/route.ts
// POST → canjea Chefsitos por un premio.
//
// La RPC de la migración 017 confirma juntos el débito, stock y pedido.
// Sólo después del commit se envía la señal al panel.
//
// EL PEDIDO DE CANJE ENTRA A /pedidos COMO UNO MÁS: total $0, método
// "puntos" y el nombre del premio, para que cocina lo prepare y el cajero
// lo entregue. Si el pedido se cancela, los puntos se devuelven.
//
// IDEMPOTENCIA (lo importante)
// La base deduplica los canjes por pedido_id. Para que esa deduplicación
// sirva, el id tiene que ser el MISMO en cada reintento del mismo canje.
// Por eso el cliente manda una clave estable (idempotencyKey) y el id del
// pedido se deriva de ella.
//
// Antes el id se armaba con Date.now() + Math.random() POR REQUEST: dos
// toques producían dos ids distintos, la deduplicación nunca se activaba y
// el cliente pagaba el premio dos veces.
//
// La clave se genera cuando el cliente elige el premio, no al confirmar:
// así un doble toque, un reintento por timeout o un refresh en la pantalla
// de confirmación reutilizan la misma clave.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerIpCliente, verificarRateLimit } from '@/lib/rate-limit'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import { notificarCambioPedido } from '@/lib/pedidos-broadcast'
import { MENSAJES_PUNTOS, traducirErrorPuntos } from '@/lib/puntos-servidor'
import { localAbiertoParaCanjes, socioActual } from '@/lib/chefsitos-acceso'
import { construirIdPedidoCanje, normalizarClaveCanje } from '@/lib/puntos-canje'

export const dynamic = 'force-dynamic'

const NO_CACHE = { 'Cache-Control': 'no-store' }

// Un PIN son 4 dígitos: sin este límite, 10.000 intentos lo adivinan.
const MAX_CANJES_POR_IP = 6
// Por TELÉFONO cada 10 min: los intentos de PIN se cuentan contra la cuenta
// que se ataca, no solo contra la IP desde la que se ataca.
const MAX_INTENTOS_POR_TELEFONO = 8
const VENTANA_SEG = 10 * 60

export async function POST(request: Request) {
  try {
    if (!request.headers.get('content-type')?.startsWith('application/json')) {
      return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400, headers: NO_CACHE })
    }
    const socio = await socioActual()
    if (!socio) return NextResponse.json({ error: 'Volvé a iniciar sesión.', codigo: 'SESION' }, { status: 401, headers: NO_CACHE })
    const telefono = socio.telefono
    const ip = obtenerIpCliente(request)
    const limite = verificarRateLimit(`puntos-canje:${ip}`, MAX_CANJES_POR_IP, VENTANA_SEG)
    if (!limite.permitido) {
      return NextResponse.json(
        { error: 'Demasiados intentos de canje. Esperá unos minutos.' },
        { status: 429, headers: { ...NO_CACHE, 'Retry-After': String(limite.segundosParaReset) } }
      )
    }

    const body = await request.json().catch(() => ({}))
    const premioId = typeof body?.premioId === 'string' ? body.premioId.trim() : ''
    if (premioId.startsWith('extra:')) {
      return NextResponse.json({ error: 'Elegí el plato y confirmá el extra desde el carrito de la carta.' }, { status: 409, headers: NO_CACHE })
    }
    const pin = String(body?.pin ?? '')
    if (!premioId || !/^\d{4}$/.test(pin)) {
      return NextResponse.json({ error: MENSAJES_PUNTOS.PIN_INVALIDO }, { status: 400, headers: NO_CACHE })
    }

    // La clave de idempotencia es OBLIGATORIA. Sin ella no hay forma de
    // distinguir un reintento de un canje nuevo, y un doble toque cobraría
    // dos veces. Se rechaza en vez de generar una: generar una del lado
    // del servidor devolvería la falsa sensación de que el canje es
    // idempotente cuando no lo es.
    const clave = normalizarClaveCanje(body?.idempotencyKey)
    if (!clave) {
      return NextResponse.json(
        { error: 'No pudimos identificar el canje. Probá de nuevo.' },
        { status: 400, headers: NO_CACHE }
      )
    }

    // Límite POR TELÉFONO, además del límite por IP.
    //
    // El PIN son 4 dígitos: 10.000 combinaciones. Con el límite solo por IP,
    // un atacante que rote direcciones puede probar los 10.000 PINs contra
    // un número y vaciarle el saldo. Este límite ata los intentos a la
    // cuenta que se quiere atacar.
    const limitePorTelefono = verificarRateLimit(
      `puntos-canje-tel:${telefono}`,
      MAX_INTENTOS_POR_TELEFONO,
      VENTANA_SEG
    )
    if (!limitePorTelefono.permitido) {
      return NextResponse.json(
        { error: 'Demasiados intentos para este número. Esperá unos minutos.' },
        { status: 429, headers: { ...NO_CACHE, 'Retry-After': String(limitePorTelefono.segundosParaReset) } }
      )
    }

    const tipoEntrega = body?.tipoEntrega === 'delivery' ? 'delivery' : 'retiro'

    // El id del pedido sale de la clave estable: el mismo canje reintentado
    // produce siempre el mismo id, y la base lo detecta y no cobra de nuevo.
    const pedidoId = construirIdPedidoCanje(clave)

    const supabase = obtenerSupabaseAdmin()

    if (!(await localAbiertoParaCanjes())) {
      // Aunque haya cerrado el turno, se puede recuperar un comprobante previo.
      const { data: previo, error } = await supabase.from('puntos_movimientos').select('pedido_id')
        .eq('telefono', telefono).eq('pedido_id', pedidoId).eq('concepto','canje').maybeSingle()
      if (error) throw error
      if (!previo) return NextResponse.json({ error: 'El local está cerrado. Volvé a intentar cuando abra.' }, { status: 409, headers: NO_CACHE })
    }
    const ahora = new Date()
    const destino = typeof body.destino === 'string' ? body.destino.trim() : ''
    if (destino.length>160) return NextResponse.json({error:'Pedido inválido.'},{status:400,headers:NO_CACHE})
    const { data, error } = destino ? await supabase.rpc('club_adjuntar',{
      p_telefono:telefono,p_pin:pin,p_premio_id:premioId,p_pedido_id:pedidoId,destino,
    }) : await supabase.rpc('canjear_con_pedido', {
      p_telefono: telefono,
      p_pin: pin,
      p_premio_id: premioId,
      p_pedido_id: pedidoId,
      p_entrega: tipoEntrega,
      p_fecha: obtenerFechaNegocio(ahora),
      p_hora: ahora.toLocaleTimeString('es-AR', {
        timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit',
      }),
    })

    if (error) {
      // CANJE_YA_PROCESADO: la base ya tenía el débito de este pedido_id.
      // Puede pasar si el pedido se borró del panel pero el libro no. Se
      // trata como canje ya hecho: no se cobra de nuevo.
      if (String(error?.message ?? '').startsWith('CANJE_YA_PROCESADO')) {
        return NextResponse.json(
          { error: MENSAJES_PUNTOS.CANJE_YA_PROCESADO, codigo: 'CANJE_YA_PROCESADO' },
          { status: 409, headers: NO_CACHE }
        )
      }

      if (destino && error.message==='PEDIDO_INVALIDO') return NextResponse.json({error:'El pedido ya no admite premios. Actualizá tu cuenta.'},{status:409,headers:NO_CACHE})
      const traducido = traducirErrorPuntos(error)
      return NextResponse.json({ error: traducido.mensaje, codigo: traducido.codigo }, { status: traducido.estado, headers: NO_CACHE })
    }

    const canje = Array.isArray(data) ? data[0] : data
    if (!canje) {
      return NextResponse.json({ error: 'No pudimos procesar el canje.' }, { status: 500, headers: NO_CACHE })
    }

    try {
      if (!canje.repetido) await notificarCambioPedido(destino||pedidoId, destino?'update':'insert')
    } catch {
      // el panel refetchea solo; el canje ya está hecho
    }

    // Bonus por retiro (+15, migración 039): se informa solo si quedó
    // asentado en el libro, para no prometer un saldo que no existe.
    let bonusRetiro = 0
    if (!destino && tipoEntrega === 'retiro' && !canje.repetido) {
      const { data: bono } = await supabase.from('puntos_movimientos').select('puntos')
        .eq('pedido_id', pedidoId).eq('concepto', 'canje_retiro').maybeSingle()
      bonusRetiro = Number(bono?.puntos) || 0
    }

    return NextResponse.json(
      {
        ok: true,
        yaProcesado: Boolean(canje.repetido),
        pedidoId:destino||pedidoId,
        puntosGastados: canje.puntos_gastados,
        saldoAnterior: canje.saldo_anterior,
        saldoNuevo: canje.saldo_nuevo,
        premio: canje.producto_nombre,
        bonusRetiro,
      },
      { headers: NO_CACHE }
    )
  } catch {
    console.error('[Puntos Canje] Error al procesar el pedido')
    return NextResponse.json({ error: 'No pudimos procesar el canje.' }, { status: 500, headers: NO_CACHE })
  }
}
