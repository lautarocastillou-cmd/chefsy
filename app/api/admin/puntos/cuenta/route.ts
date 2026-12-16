// ─────────────────────────────────────────────────────
// app/api/admin/puntos/cuenta/route.ts
// Consulta ampliada de una cuenta de Chefsitos para administración.
//
// A diferencia de /api/puntos/cuenta (que ve el cliente), esta versión
// incluye el motivo de cada ajuste manual y quién lo hizo. Solo admin.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { normalizarTelefono, MENSAJES_PUNTOS, obtenerConfigPuntos } from '@/lib/puntos-servidor'

export const dynamic = 'force-dynamic'

const NO_CACHE = { 'Cache-Control': 'no-store' }

export async function POST(request: Request) {
  const sesion = await obtenerSesion()
  if (!sesion || sesion.rol !== 'admin') {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403, headers: NO_CACHE })
  }

  const telefono = normalizarTelefono((await request.json().catch(() => null))?.telefono)
  if (!telefono) {
    return NextResponse.json({ error: MENSAJES_PUNTOS.TELEFONO_INVALIDO }, { status: 400, headers: NO_CACHE })
  }

  try {
    const supabase = obtenerSupabaseAdmin()

    const [{ data: movimientos, error: errorMovimientos }, { data: saldoReal, error: errorSaldo }, { data: cuenta, error: errorCuenta }] =
      await Promise.all([
        supabase
          .from('puntos_movimientos')
          .select('tipo, concepto, puntos, saldo_resultante, creado_en, creado_por, nota, pedido_id')
          .eq('telefono', telefono)
          .order('creado_en', { ascending: false })
          .limit(20),
        supabase.rpc('saldo_puntos', { p_telefono: telefono }),
        supabase
          .from('puntos_cuentas')
          .select('nombre, pin_hash')
          .eq('telefono', telefono)
          .maybeSingle(),
      ])

    if (errorMovimientos) throw errorMovimientos
    if (errorSaldo) throw errorSaldo
    if (errorCuenta) throw errorCuenta

    // La regla acompaña la cuenta para que el panel pueda acreditar por
    // producto con la misma cifra que usa la base.
    const regla = await obtenerConfigPuntos()

    return NextResponse.json(
      {
        telefono,
        nombre: cuenta?.nombre ?? null,
        existe: Boolean(cuenta),
        tienePin: Boolean(cuenta?.pin_hash),
        saldo: Number(saldoReal) || 0,
        regla: { activo: regla.activo, cadaPesos: regla.cadaPesos },
        movimientos: (movimientos ?? []).map((m) => ({
          tipo: m.tipo,
          concepto: m.concepto,
          puntos: Number(m.puntos) || 0,
          saldoResultante: m.saldo_resultante === null ? null : Number(m.saldo_resultante),
          fecha: m.creado_en,
          creadoPor: m.creado_por ?? null,
          nota: m.nota ?? null,
          pedidoId: m.pedido_id ?? null,
        })),
      },
      { headers: NO_CACHE }
    )
  } catch (err) {
    console.error('[Admin Puntos Cuenta] Error:', err)
    return NextResponse.json({ error: 'No pudimos consultar la cuenta.' }, { status: 500, headers: NO_CACHE })
  }
}
