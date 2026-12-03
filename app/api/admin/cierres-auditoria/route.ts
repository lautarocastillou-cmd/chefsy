export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { esErrorTablaInexistente, esFechaValidaYYYYMMDD } from '@/lib/auditoria-servidor'
import { obtenerFechaNegocio } from '@/lib/tiempo'

export async function GET(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || (sesion.rol !== 'admin' && sesion.rol !== 'jefe')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const fecha = searchParams.get('fecha') || obtenerFechaNegocio()
    const turnoTipo = searchParams.get('turno_tipo') || 'noche'

    if (!esFechaValidaYYYYMMDD(fecha)) {
      return NextResponse.json({ error: 'Fecha inválida (YYYY-MM-DD).' }, { status: 400 })
    }

    const supabase = obtenerSupabaseAdmin()
    const { data, error } = await supabase
      .from('cierres_auditoria')
      .select('id, fecha, turno_tipo, efectivo_contado, efectivo_esperado, diferencia_efectivo, detalle_billetes, pagos_cadetes_origen, notas_cajero, cerrado_por, auditado, auditado_por, auditado_at, notas_jefe, updated_at')
      .eq('fecha', fecha)
      .eq('turno_tipo', turnoTipo)
      .maybeSingle()

    if (error) {
      if (esErrorTablaInexistente(error)) {
        return NextResponse.json({ registro: null, migracionPendiente: true })
      }
      throw error
    }

    return NextResponse.json({ registro: data || null, migracionPendiente: false })
  } catch (error) {
    console.error('[API Cierres Auditoría GET] Error:', error)
    return NextResponse.json({ error: 'Error al consultar auditoría de cierre.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || sesion.rol !== 'admin') {
      return NextResponse.json({ error: 'Operación reservada para administradores.' }, { status: 403 })
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Cuerpo inválido.' }, { status: 400 })
    }

    const fecha = typeof body.fecha === 'string' && body.fecha.trim() ? body.fecha.trim() : obtenerFechaNegocio()
    if (!esFechaValidaYYYYMMDD(fecha)) {
      return NextResponse.json({ error: 'Fecha inválida.' }, { status: 400 })
    }

    const turnoTipo = typeof body.turno_tipo === 'string' && body.turno_tipo.trim() ? body.turno_tipo.trim() : 'noche'
    const supabase = obtenerSupabaseAdmin()

    // Leer existente para preservar los campos de revisión del jefe (auditado, notas_jefe)
    const { data: existente, error: errExistente } = await supabase
      .from('cierres_auditoria')
      .select('efectivo_contado, efectivo_esperado, diferencia_efectivo, detalle_billetes, pagos_cadetes_origen, notas_cajero, cerrado_por, auditado, auditado_por, auditado_at, notas_jefe')
      .eq('fecha', fecha)
      .eq('turno_tipo', turnoTipo)
      .maybeSingle()

    if (errExistente) {
      if (esErrorTablaInexistente(errExistente)) {
        return NextResponse.json(
          { error: 'Falta ejecutar la migración 008_auditoria_nocturna.sql en Supabase.', migracionPendiente: true },
          { status: 503 }
        )
      }
      throw errExistente
    }

    const payload: Record<string, unknown> = {
      fecha,
      turno_tipo: turnoTipo,
      efectivo_contado:
        body.efectivo_contado !== undefined
          ? body.efectivo_contado === null
            ? null
            : Number(body.efectivo_contado)
          : existente?.efectivo_contado ?? null,
      efectivo_esperado:
        body.efectivo_esperado !== undefined
          ? body.efectivo_esperado === null
            ? null
            : Number(body.efectivo_esperado)
          : existente?.efectivo_esperado ?? null,
      diferencia_efectivo:
        body.diferencia_efectivo !== undefined
          ? body.diferencia_efectivo === null
            ? null
            : Number(body.diferencia_efectivo)
          : existente?.diferencia_efectivo ?? null,
      detalle_billetes:
        body.detalle_billetes !== undefined && typeof body.detalle_billetes === 'object'
          ? body.detalle_billetes
          : existente?.detalle_billetes ?? {},
      pagos_cadetes_origen:
        body.pagos_cadetes_origen !== undefined && typeof body.pagos_cadetes_origen === 'object'
          ? body.pagos_cadetes_origen
          : existente?.pagos_cadetes_origen ?? {},
      notas_cajero:
        typeof body.notas_cajero === 'string'
          ? body.notas_cajero.trim().slice(0, 1000)
          : existente?.notas_cajero ?? '',
      cerrado_por:
        body.cerrado_por !== undefined
          ? body.cerrado_por
          : existente?.cerrado_por ?? (sesion.nombre || sesion.usuario),
      auditado: existente?.auditado ?? false,
      auditado_por: existente?.auditado_por ?? null,
      auditado_at: existente?.auditado_at ?? null,
      notas_jefe: existente?.notas_jefe ?? '',
      updated_at: new Date().toISOString(),
    }

    const { data, error } = await supabase
      .from('cierres_auditoria')
      .upsert(payload, { onConflict: 'fecha,turno_tipo' })
      .select('id, fecha, turno_tipo, efectivo_contado, efectivo_esperado, diferencia_efectivo, detalle_billetes, pagos_cadetes_origen, notas_cajero, cerrado_por, auditado, auditado_por, auditado_at, notas_jefe, updated_at')
      .single()

    if (error) throw error

    return NextResponse.json({ ok: true, registro: data })
  } catch (error) {
    console.error('[API Cierres Auditoría POST] Error:', error)
    return NextResponse.json({ error: 'Error al guardar arqueo de auditoría.' }, { status: 500 })
  }
}
