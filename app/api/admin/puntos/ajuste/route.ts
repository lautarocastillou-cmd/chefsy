// ─────────────────────────────────────────────────────
// app/api/admin/puntos/ajuste/route.ts
// Acredita o debita Chefsitos con un motivo. Solo admin.
//
// La escritura la hace la RPC ajustar_puntos_admin (migración 013):
// bloquea la cuenta, escribe en el libro mayor y no permite saldo negativo.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { normalizarTelefono, MENSAJES_PUNTOS } from '@/lib/puntos-servidor'

export const dynamic = 'force-dynamic'

const NO_CACHE = { 'Cache-Control': 'no-store' }
const MAX_AJUSTE = 100_000
const MAX_MOTIVO = 200

function mensajeDeError(codigo: string): string | null {
  switch (codigo) {
    case 'AJUSTE_INVALIDO':
      return 'El ajuste tiene que ser distinto de 0.'
    case 'MOTIVO_REQUERIDO':
      return 'Escribí un motivo de al menos 3 caracteres.'
    case 'SALDO_INSUFICIENTE':
      return 'No podés dejar el saldo en negativo.'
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

    const puntos = Number(body?.puntos)
    if (!Number.isInteger(puntos) || puntos === 0 || Math.abs(puntos) > MAX_AJUSTE) {
      return NextResponse.json(
        { error: 'El ajuste tiene que ser un entero distinto de 0, de hasta 100.000 Chefsitos.' },
        { status: 400, headers: NO_CACHE }
      )
    }

    const motivo = typeof body?.motivo === 'string' ? body.motivo.trim() : ''
    if (motivo.length < 3 || motivo.length > MAX_MOTIVO) {
      return NextResponse.json(
        { error: 'Escribí un motivo de entre 3 y 200 caracteres.' },
        { status: 400, headers: NO_CACHE }
      )
    }

    const db = obtenerSupabaseAdmin()
    const manual = puntos > 0 && typeof body.avisar === 'boolean'
    const params = {
      p_telefono: telefono,
      p_puntos: puntos,
      p_motivo: motivo,
      p_actor: sesion.usuario,
    }
    const { data, error } = manual
      ? await db.rpc('ajustar_puntos_con_aviso', { ...params, p_avisar: body.avisar })
      : await db.rpc('ajustar_puntos_admin', params)

    if (error) {
      const crudo = String((error as { message?: string })?.message ?? '')
      const codigo = crudo.trim().split(/\s+/)[0] ?? ''
      const mensaje = mensajeDeError(codigo)
      if (mensaje) {
        return NextResponse.json({ error: mensaje, codigo }, { status: 400, headers: NO_CACHE })
      }
      if ((error as { code?: string })?.code === 'PGRST202') {
        return NextResponse.json(
          { error: manual
            ? 'No se aplicó el ajuste. Faltan las migraciones de WhatsApp hasta la 038 en Supabase.'
            : 'Falta aplicar la migración 013 en la base.' },
          { status: 503, headers: NO_CACHE }
        )
      }
      throw error
    }

    const saldo = Number(manual ? data.saldo : data) || 0
    return NextResponse.json(
      {
        ok: true,
        telefono,
        saldo,
        aviso: manual ? data.aviso : null,
        conectado: manual ? data.conectado : null,
        movimiento: {
          tipo: 'ajuste',
          concepto: 'ajuste_admin',
          puntos,
          saldoResultante: saldo,
          fecha: new Date().toISOString(),
          creadoPor: sesion.usuario,
          nota: motivo,
          pedidoId: null,
        },
      },
      { headers: NO_CACHE }
    )
  } catch (err) {
    console.error('[Admin Puntos Ajuste] Error:', err)
    return NextResponse.json({ error: 'No pudimos aplicar el ajuste.' }, { status: 500, headers: NO_CACHE })
  }
}
