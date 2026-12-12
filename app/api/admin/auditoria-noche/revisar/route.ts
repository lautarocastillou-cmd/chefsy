export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { esErrorTablaInexistente, esFechaValidaYYYYMMDD } from '@/lib/auditoria-servidor'
import { invalidarCache } from '@/lib/cache-servidor'

export async function POST(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || (sesion.rol !== 'admin' && sesion.rol !== 'jefe')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Cuerpo inválido.' }, { status: 400 })
    }

    const fecha = typeof body.fecha === 'string' ? body.fecha.trim() : ''
    if (!esFechaValidaYYYYMMDD(fecha)) {
      return NextResponse.json({ error: 'Fecha inválida (YYYY-MM-DD).' }, { status: 400 })
    }

    const turnoTipo = typeof body.turno_tipo === 'string' && body.turno_tipo.trim() ? body.turno_tipo.trim() : 'noche'
    const auditado = Boolean(body.auditado)
    const notasJefe = typeof body.notas_jefe === 'string' ? body.notas_jefe.trim().slice(0, 2000) : ''

    const supabase = obtenerSupabaseAdmin()

    // Leer existente para preservar los campos del cajero (efectivo_contado, pagos_cadetes_origen, etc.)
    const { data: existente, error: errExistente } = await supabase
      .from('cierres_auditoria')
      .select('efectivo_contado, efectivo_esperado, diferencia_efectivo, detalle_billetes, pagos_cadetes_origen, notas_cajero, cerrado_por')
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

    const payload = {
      fecha,
      turno_tipo: turnoTipo,
      efectivo_contado: existente?.efectivo_contado ?? null,
      efectivo_esperado: existente?.efectivo_esperado ?? null,
      diferencia_efectivo: existente?.diferencia_efectivo ?? null,
      detalle_billetes: existente?.detalle_billetes ?? {},
      pagos_cadetes_origen: existente?.pagos_cadetes_origen ?? {},
      notas_cajero: existente?.notas_cajero ?? '',
      cerrado_por: existente?.cerrado_por ?? null,
      auditado,
      auditado_por: sesion.nombre || sesion.usuario,
      auditado_at: auditado ? new Date().toISOString() : null,
      notas_jefe: notasJefe,
      updated_at: new Date().toISOString(),
    }

    const { data, error } = await supabase
      .from('cierres_auditoria')
      .upsert(payload, { onConflict: 'fecha,turno_tipo' })
      .select('fecha, turno_tipo, auditado, auditado_por, auditado_at, notas_jefe')
      .single()

    if (error) throw error

    invalidarCache('auditoria:')

    return NextResponse.json({
      ok: true,
      auditoriaEstado: {
        auditado: Boolean(data.auditado),
        auditadoPor: data.auditado_por || null,
        auditadoAt: data.auditado_at || null,
        notasJefe: data.notas_jefe || '',
      },
    })
  } catch (error) {
    console.error('[API Auditoria Revisar POST] Error:', error)
    return NextResponse.json({ error: 'Error al guardar revisión del jefe.' }, { status: 500 })
  }
}
