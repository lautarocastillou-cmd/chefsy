// ─────────────────────────────────────────────────────
// app/api/puntos/canje/route.ts
// POST → canjea Chefsitos por un premio.
//
// Todo lo decide la base en una sola transacción (canjear_premio): PIN,
// saldo y stock, con la cuenta bloqueada. Este endpoint arma el id del
// pedido de canje, inserta el pedido con ese id y avisa al panel.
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
import { MENSAJES_PUNTOS, normalizarTelefono, traducirErrorPuntos } from '@/lib/puntos-servidor'
import { chefsitosHabilitadoParaSesion } from '@/lib/chefsitos-acceso'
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

    const nombre = typeof body?.nombre === 'string' ? body.nombre.trim().slice(0, 60) : ''
    const tipoEntrega = body?.tipoEntrega === 'delivery' ? 'delivery' : 'retiro'

    // El id del pedido sale de la clave estable: el mismo canje reintentado
    // produce siempre el mismo id, y la base lo detecta y no cobra de nuevo.
    const pedidoId = construirIdPedidoCanje(clave)

    const supabase = obtenerSupabaseAdmin()

    // Si el pedido ya existe, este canje ya se procesó. Se devuelve el
    // resultado guardado en lugar de cobrar otra vez. Esto cubre el caso
    // en que el insert entró pero la respuesta se perdió.
    const { data: pedidoExistente } = await supabase
      .from('pedidos')
      .select('id, cliente, puntos_gastados, productos')
      .eq('id', pedidoId)
      .maybeSingle()

    if (pedidoExistente) {
      const { data: movimiento } = await supabase
        .from('puntos_movimientos')
        .select('puntos, saldo_resultante')
        .eq('pedido_id', pedidoId)
        .eq('concepto', 'canje')
        .maybeSingle()

      const producto = Array.isArray(pedidoExistente.productos) ? pedidoExistente.productos[0] : null

      return NextResponse.json(
        {
          ok: true,
          yaProcesado: true,
          pedidoId,
          puntosGastados: Number(pedidoExistente.puntos_gastados) || Math.abs(Number(movimiento?.puntos) || 0),
          saldoNuevo: Number(movimiento?.saldo_resultante) || 0,
          premio: producto?.nombre ?? 'Canje de Chefsitos',
        },
        { headers: NO_CACHE }
      )
    }

    const { data, error } = await supabase.rpc('canjear_premio', {
      p_telefono: telefono,
      p_pin: pin,
      p_premio_id: premioId,
      p_pedido_id: pedidoId,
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
          id: `${canje.producto_id}-${pedidoId}`,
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
      observaciones: `CANJE DE CHEFSITOS: -${canje.puntos_gastados} pts. No cobrar.`,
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

      // Si el insert falló porque el pedido YA existía (carrera con un
      // reintento simultáneo), no hay que revertir: el canje está bien.
      const { data: pedidoYaInsertado } = await supabase
        .from('pedidos')
        .select('id')
        .eq('id', pedidoId)
        .maybeSingle()

      if (!pedidoYaInsertado) {
        const { error: errorReversion } = await supabase.rpc('revertir_canje_fallido', {
          p_telefono: telefono,
          p_pedido_id: pedidoId,
        })
        if (errorReversion) {
          console.error(`[Puntos Canje] FALLÓ la reversión de ${pedidoId}:`, errorReversion.message)
        }
        return NextResponse.json({ error: 'No pudimos registrar tu canje. Tus Chefsitos no cambiaron.' }, { status: 500, headers: NO_CACHE })
      }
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
