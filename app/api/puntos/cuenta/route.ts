// ─────────────────────────────────────────────────────
// app/api/puntos/cuenta/route.ts
// GET  → saldo, si tiene PIN y últimos movimientos de un teléfono.
// POST → crea o cambia el PIN de Chefsitos.
//
// Mientras Chefsitos está en desarrollo, responde solo a sesiones ADMIN.
// En producción no habrá login: el teléfono es el identificador y lo que
// protege la cuenta es el PIN, que solo se puede crear tras un pedido
// entregado real. Por eso este endpoint tiene rate limit por IP.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerIpCliente, verificarRateLimit } from '@/lib/rate-limit'
import {
  MENSAJES_PUNTOS,
  normalizarTelefono,
  traducirErrorPuntos,
} from '@/lib/puntos-servidor'
import { chefsitosHabilitadoParaSesion } from '@/lib/chefsitos-acceso'

export const dynamic = 'force-dynamic'

const NO_CACHE = { 'Cache-Control': 'no-store' }

const MAX_CONSULTAS = 60        // por IP cada 10 min: ver el saldo no cuesta nada
const MAX_INTENTOS_PIN = 10     // por IP cada 10 min: crear/cambiar PIN
// Por TELÉFONO cada 10 min. Ata los intentos a la cuenta que se quiere
// atacar, para que rotar de IP no sirva para probar los 10.000 PINs.
const MAX_INTENTOS_PIN_POR_TELEFONO = 10
const VENTANA_SEG = 10 * 60

export async function GET(request: Request) {
  // Chefsitos está en desarrollo: solo la sesión admin puede consultarlo.
  if (!(await chefsitosHabilitadoParaSesion())) {
    return NextResponse.json({ error: 'No encontrado.' }, { status: 404, headers: NO_CACHE })
  }

  try {
    const ip = obtenerIpCliente(request)
    const limite = verificarRateLimit(`puntos-cuenta:${ip}`, MAX_CONSULTAS, VENTANA_SEG)
    if (!limite.permitido) {
      return NextResponse.json({ error: 'Demasiadas consultas. Esperá unos minutos.' }, { status: 429, headers: NO_CACHE })
    }

    const telefonoCrudo = new URL(request.url).searchParams.get('telefono') ?? ''
    const telefono = normalizarTelefono(telefonoCrudo)
    if (!telefono) {
      return NextResponse.json({ error: MENSAJES_PUNTOS.TELEFONO_INVALIDO }, { status: 400, headers: NO_CACHE })
    }

    const supabase = obtenerSupabaseAdmin()

    // Saldo y movimientos en una sola consulta: el saldo es la suma del libro.
    // El saldo sale de la suma del libro, no del último saldo anotado: si
    // dos operaciones se cruzan, el saldo anotado puede quedar viejo pero la
    // suma de los movimientos siempre es la verdad.
    const [{ data: movimientos, error }, { data: saldoReal, error: errorSaldo }] = await Promise.all([
      supabase
        .from('puntos_movimientos')
        .select('tipo, concepto, puntos, creado_en, pedido_id')
        .eq('telefono', telefono)
        .order('creado_en', { ascending: false })
        .limit(20),
      supabase.rpc('saldo_puntos', { p_telefono: telefono }),
    ])

    if (error) throw error
    // Sin saldo real no se inventa un 0: se avisa que no se pudo consultar.
    if (errorSaldo) throw errorSaldo

    const { data: cuenta } = await supabase
      .from('puntos_cuentas')
      .select('nombre, pin_hash')
      .eq('telefono', telefono)
      .maybeSingle()

    // La ultima solicitud de PIN: el cliente necesita saber si el local ya
    // la activo, si sigue pendiente o si la rechazo.
    const { data: solicitudes } = await supabase
      .from('puntos_solicitudes_pin')
      .select('codigo, estado, creado_en, activado_en')
      .eq('telefono', telefono)
      .order('creado_en', { ascending: false })
      .limit(1)

    const solicitud = solicitudes?.[0] ?? null

    const lista = movimientos ?? []
    const saldo = Number(saldoReal) || 0

    return NextResponse.json(
      {
        saldo,
        tienePin: Boolean(cuenta?.pin_hash),
        nombre: cuenta?.nombre ?? null,
        solicitud: solicitud
          ? {
              codigo: solicitud.codigo,
              estado: solicitud.estado,
              creadaEn: solicitud.creado_en,
              activadaEn: solicitud.activado_en ?? null,
            }
          : null,
        movimientos: lista.map((m) => ({
          tipo: m.tipo,
          concepto: m.concepto,
          puntos: m.puntos,
          fecha: m.creado_en,
        })),
      },
      { headers: NO_CACHE }
    )
  } catch (err) {
    console.error('[Puntos Cuenta] Error GET:', err)
    return NextResponse.json({ error: 'No pudimos consultar tus Chefsitos.' }, { status: 500, headers: NO_CACHE })
  }
}

export async function POST(request: Request) {
  // Chefsitos está en desarrollo: solo la sesión admin puede modificarlo.
  if (!(await chefsitosHabilitadoParaSesion())) {
    return NextResponse.json({ error: 'No encontrado.' }, { status: 404, headers: NO_CACHE })
  }

  try {
    const ip = obtenerIpCliente(request)
    const limite = verificarRateLimit(`puntos-pin:${ip}`, MAX_INTENTOS_PIN, VENTANA_SEG)
    if (!limite.permitido) {
      return NextResponse.json({ error: 'Demasiados intentos. Esperá unos minutos.' }, { status: 429, headers: NO_CACHE })
    }

    const body = await request.json().catch(() => ({}))
    const telefono = normalizarTelefono(body?.telefono)
    if (!telefono) {
      return NextResponse.json({ error: MENSAJES_PUNTOS.TELEFONO_INVALIDO }, { status: 400, headers: NO_CACHE })
    }

    // Límite POR TELÉFONO, además del límite por IP.
    //
    // Un PIN son 4 dígitos: 10.000 combinaciones. Con el límite solo por IP,
    // un atacante que rote direcciones (VPN, proxy rotativo) puede probar los
    // 10.000 PINs contra un número. El límite por teléfono ata los intentos a
    // la cuenta que se quiere atacar: 10 intentos por número y por ventana.
    const limitePorTelefono = verificarRateLimit(
      `puntos-pin-tel:${telefono}`,
      MAX_INTENTOS_PIN_POR_TELEFONO,
      VENTANA_SEG
    )
    if (!limitePorTelefono.permitido) {
      return NextResponse.json(
        { error: 'Demasiados intentos para este número. Esperá unos minutos.' },
        { status: 429, headers: { ...NO_CACHE, 'Retry-After': String(limitePorTelefono.segundosParaReset) } }
      )
    }

    const pinNuevo = String(body?.pin ?? '')
    const pinActual = body?.pinActual !== undefined && body?.pinActual !== null ? String(body.pinActual) : null

    const { error } = await obtenerSupabaseAdmin().rpc('definir_pin_puntos', {
      p_telefono: telefono,
      p_pin_nuevo: pinNuevo,
      p_pin_actual: pinActual,
    })

    if (error) {
      const traducido = traducirErrorPuntos(error)
      return NextResponse.json({ error: traducido.mensaje, codigo: traducido.codigo }, { status: traducido.estado, headers: NO_CACHE })
    }

    return NextResponse.json({ ok: true }, { headers: NO_CACHE })
  } catch (err) {
    console.error('[Puntos Cuenta] Error POST:', err)
    return NextResponse.json({ error: 'No pudimos guardar tu PIN.' }, { status: 500, headers: NO_CACHE })
  }
}
