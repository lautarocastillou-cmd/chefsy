export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import {
  esErrorColumnaInexistente,
  esErrorTablaInexistente,
  esFechaValidaYYYYMMDD,
} from '@/lib/auditoria-servidor'
import { obtenerFechaNegocio } from '@/lib/tiempo'

const COLS_BASE =
  'id, fecha, turno_tipo, efectivo_contado, efectivo_esperado, diferencia_efectivo, detalle_billetes, pagos_cadetes_origen, notas_cajero, cerrado_por, auditado, auditado_por, auditado_at, notas_jefe, updated_at'
const COLS_CON_SOBRE = `${COLS_BASE}, fondo_para_manana, sobre_dueno`

function parsearNumeroOpcional(val: unknown): number | null | 'invalido' {
  if (val === undefined || val === null || val === '') return null
  const num = Number(val)
  if (!Number.isFinite(num) || num < 0 || num > 100000000) return 'invalido'
  return num
}

export async function GET(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || (sesion.rol !== 'admin' && sesion.rol !== 'jefe')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const fecha = searchParams.get('fecha') || obtenerFechaNegocio()
    const turnoTipo = searchParams.get('turno_tipo') || 'noche'
    const incluirFondoAnterior = searchParams.get('incluir_fondo_anterior') === '1'

    if (!esFechaValidaYYYYMMDD(fecha)) {
      return NextResponse.json({ error: 'Fecha inválida (YYYY-MM-DD).' }, { status: 400 })
    }

    const supabase = obtenerSupabaseAdmin()
    const { data, error } = await supabase
      .from('cierres_auditoria')
      .select(COLS_CON_SOBRE)
      .eq('fecha', fecha)
      .eq('turno_tipo', turnoTipo)
      .maybeSingle()

    if (error) {
      if (esErrorColumnaInexistente(error)) {
        const { data: dataBase, error: errBase } = await supabase
          .from('cierres_auditoria')
          .select(COLS_BASE)
          .eq('fecha', fecha)
          .eq('turno_tipo', turnoTipo)
          .maybeSingle()

        if (errBase) {
          if (esErrorTablaInexistente(errBase)) {
            return NextResponse.json({
              registro: null,
              migracionPendiente: true,
              migracionSobrePendiente: true,
              ultimoFondoAnterior: null,
            })
          }
          throw errBase
        }

        return NextResponse.json({
          registro: dataBase ? { ...dataBase, fondo_para_manana: null, sobre_dueno: null } : null,
          migracionPendiente: false,
          migracionSobrePendiente: true,
          ultimoFondoAnterior: null,
        })
      }

      if (esErrorTablaInexistente(error)) {
        return NextResponse.json({
          registro: null,
          migracionPendiente: true,
          migracionSobrePendiente: true,
          ultimoFondoAnterior: null,
        })
      }
      throw error
    }

    let ultimoFondoAnterior: { fecha: string; fondo_para_manana: number } | null = null
    if (incluirFondoAnterior) {
      const { data: antData, error: antErr } = await supabase
        .from('cierres_auditoria')
        .select('fecha, fondo_para_manana')
        .eq('turno_tipo', turnoTipo)
        .lt('fecha', fecha)
        .not('fondo_para_manana', 'is', null)
        .order('fecha', { ascending: false })
        .limit(1)
        .maybeSingle()

      if (!antErr && antData && antData.fondo_para_manana !== null && antData.fondo_para_manana !== undefined) {
        ultimoFondoAnterior = {
          fecha: antData.fecha,
          fondo_para_manana: Number(antData.fondo_para_manana),
        }
      }
    }

    return NextResponse.json({
      registro: data || null,
      migracionPendiente: false,
      migracionSobrePendiente: false,
      ultimoFondoAnterior,
    })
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

    const fondoMananaParsed =
      body.fondo_para_manana !== undefined ? parsearNumeroOpcional(body.fondo_para_manana) : undefined
    const sobreDuenoParsed =
      body.sobre_dueno !== undefined ? parsearNumeroOpcional(body.sobre_dueno) : undefined

    if (fondoMananaParsed === 'invalido' || sobreDuenoParsed === 'invalido') {
      return NextResponse.json({ error: 'Monto de cierre o fondo para mañana inválido.' }, { status: 400 })
    }

    const turnoTipo = typeof body.turno_tipo === 'string' && body.turno_tipo.trim() ? body.turno_tipo.trim() : 'noche'
    const supabase = obtenerSupabaseAdmin()

    let sobreDisponible = true
    let existente: Record<string, any> | null = null

    const { data: exConSobre, error: errExistente } = await supabase
      .from('cierres_auditoria')
      .select(COLS_CON_SOBRE)
      .eq('fecha', fecha)
      .eq('turno_tipo', turnoTipo)
      .maybeSingle()

    if (errExistente) {
      if (esErrorColumnaInexistente(errExistente)) {
        sobreDisponible = false
        const { data: exBase, error: errBase } = await supabase
          .from('cierres_auditoria')
          .select(COLS_BASE)
          .eq('fecha', fecha)
          .eq('turno_tipo', turnoTipo)
          .maybeSingle()
        if (errBase) {
          if (esErrorTablaInexistente(errBase)) {
            return NextResponse.json(
              { error: 'Falta ejecutar la migración 008_auditoria_nocturna.sql en Supabase.', migracionPendiente: true },
              { status: 503 }
            )
          }
          throw errBase
        }
        existente = (exBase as Record<string, any> | null) || null
      } else if (esErrorTablaInexistente(errExistente)) {
        return NextResponse.json(
          { error: 'Falta ejecutar la migración 008_auditoria_nocturna.sql en Supabase.', migracionPendiente: true },
          { status: 503 }
        )
      } else {
        throw errExistente
      }
    } else {
      existente = (exConSobre as Record<string, any> | null) || null
    }

    const traeSoloSobre =
      (body.fondo_para_manana !== undefined || body.sobre_dueno !== undefined) &&
      body.efectivo_contado === undefined &&
      body.efectivo_esperado === undefined &&
      body.diferencia_efectivo === undefined &&
      body.detalle_billetes === undefined &&
      body.pagos_cadetes_origen === undefined &&
      body.notas_cajero === undefined &&
      body.cerrado_por === undefined

    if (!sobreDisponible && traeSoloSobre) {
      return NextResponse.json(
        {
          error: 'Falta ejecutar la migración 010_auditoria_sobre_y_adelantos.sql en Supabase para guardar el destino del efectivo.',
          migracionSobrePendiente: true,
        },
        { status: 503 }
      )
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

    if (sobreDisponible) {
      payload.fondo_para_manana =
        fondoMananaParsed !== undefined ? fondoMananaParsed : existente?.fondo_para_manana ?? null
      payload.sobre_dueno =
        sobreDuenoParsed !== undefined ? sobreDuenoParsed : existente?.sobre_dueno ?? null
    }

    const { data, error } = await supabase
      .from('cierres_auditoria')
      .upsert(payload, { onConflict: 'fecha,turno_tipo' })
      .select(sobreDisponible ? COLS_CON_SOBRE : COLS_BASE)
      .single()

    if (error) throw error

    return NextResponse.json({
      ok: true,
      registro: sobreDisponible ? data : { ...(data as Record<string, any>), fondo_para_manana: null, sobre_dueno: null },
      migracionSobrePendiente: !sobreDisponible,
    })
  } catch (error) {
    console.error('[API Cierres Auditoría POST] Error:', error)
    return NextResponse.json({ error: 'Error al guardar arqueo de auditoría.' }, { status: 500 })
  }
}
