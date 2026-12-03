export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import {
  esErrorColumnaInexistente,
  esErrorTablaInexistente,
  esFechaValidaYYYYMMDD,
} from '@/lib/auditoria-servidor'
import { extraerEmpleadoDeAdelanto, normalizarClavePersona } from '@/lib/auditoria-noche'
import { obtenerFechaNegocio } from '@/lib/tiempo'

const TIPOS_VALIDOS = ['egreso', 'proveedor', 'adelanto_sueldo', 'retiro_dueno', 'ingreso'] as const
const ORIGENES_VALIDOS = ['caja_efectivo', 'transferencia', 'aparte'] as const

const COLS_BASE =
  'id, fecha, turno_tipo, tipo, categoria, concepto, monto, origen_fondos, creado_por, notas, created_at'
const COLS_EXT = `${COLS_BASE}, empleado_nombre, saldado, saldado_at, saldado_por`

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
      .from('caja_movimientos')
      .select(COLS_EXT)
      .eq('fecha', fecha)
      .eq('turno_tipo', turnoTipo)
      .order('created_at', { ascending: false })

    if (error) {
      if (esErrorColumnaInexistente(error)) {
        const { data: legacyData, error: legacyErr } = await supabase
          .from('caja_movimientos')
          .select(COLS_BASE)
          .eq('fecha', fecha)
          .eq('turno_tipo', turnoTipo)
          .order('created_at', { ascending: false })

        if (legacyErr) {
          if (esErrorTablaInexistente(legacyErr)) {
            return NextResponse.json({ movimientos: [], migracionPendiente: true, migracionAdelantosPendiente: true })
          }
          throw legacyErr
        }

        const enriquecidos = (legacyData || []).map((m: any) => ({
          ...m,
          empleado_nombre: m.tipo === 'adelanto_sueldo' ? extraerEmpleadoDeAdelanto(m).empleado : null,
          saldado: false,
        }))
        return NextResponse.json({
          movimientos: enriquecidos,
          migracionPendiente: false,
          migracionAdelantosPendiente: true,
        })
      }

      if (esErrorTablaInexistente(error)) {
        return NextResponse.json({ movimientos: [], migracionPendiente: true, migracionAdelantosPendiente: true })
      }
      throw error
    }

    return NextResponse.json({
      movimientos: data || [],
      migracionPendiente: false,
      migracionAdelantosPendiente: false,
    })
  } catch (error) {
    console.error('[API Caja Movimientos GET] Error:', error)
    return NextResponse.json({ error: 'Error al consultar movimientos de caja.' }, { status: 500 })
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
    const tipo = typeof body.tipo === 'string' ? body.tipo.trim() : ''
    if (!TIPOS_VALIDOS.includes(tipo as any)) {
      return NextResponse.json({ error: 'Tipo de movimiento inválido.' }, { status: 400 })
    }

    const origen = typeof body.origen_fondos === 'string' ? body.origen_fondos.trim() : 'caja_efectivo'
    if (!ORIGENES_VALIDOS.includes(origen as any)) {
      return NextResponse.json({ error: 'Origen de fondos inválido.' }, { status: 400 })
    }

    const concepto = typeof body.concepto === 'string' ? body.concepto.trim() : ''
    if (!concepto || concepto.length > 200) {
      return NextResponse.json({ error: 'Concepto obligatorio (máx 200 caracteres).' }, { status: 400 })
    }

    const categoria = typeof body.categoria === 'string' && body.categoria.trim() ? body.categoria.trim().slice(0, 80) : 'Otros'
    const monto = Number(body.monto)
    if (!Number.isFinite(monto) || monto <= 0 || monto > 10000000) {
      return NextResponse.json({ error: 'Monto inválido (debe ser mayor a 0).' }, { status: 400 })
    }

    const notas = typeof body.notas === 'string' ? body.notas.trim().slice(0, 500) : null
    const empleadoBody = typeof body.empleado_nombre === 'string' ? body.empleado_nombre.trim().slice(0, 120) : ''
    const empleadoNombre =
      tipo === 'adelanto_sueldo'
        ? empleadoBody || extraerEmpleadoDeAdelanto({ concepto }).empleado
        : null

    const baseInsert = {
      fecha,
      turno_tipo: turnoTipo,
      tipo,
      categoria,
      concepto,
      monto,
      origen_fondos: origen,
      creado_por: sesion.nombre || sesion.usuario,
      notas,
    }

    const supabase = obtenerSupabaseAdmin()
    const { data, error } = await supabase
      .from('caja_movimientos')
      .insert({
        ...baseInsert,
        empleado_nombre: empleadoNombre,
        saldado: false,
      })
      .select(COLS_EXT)
      .single()

    if (error) {
      if (esErrorColumnaInexistente(error)) {
        const { data: legacyData, error: legacyErr } = await supabase
          .from('caja_movimientos')
          .insert(baseInsert)
          .select(COLS_BASE)
          .single()

        if (legacyErr) {
          if (esErrorTablaInexistente(legacyErr)) {
            return NextResponse.json(
              { error: 'Falta ejecutar la migración 008_auditoria_nocturna.sql en Supabase.', migracionPendiente: true },
              { status: 503 }
            )
          }
          if ((legacyErr as { code?: string }).code === '23514') {
            return NextResponse.json(
              {
                error:
                  'Falta ejecutar la migración 009_auditoria_cortesias_y_movimientos.sql en Supabase para habilitar Proveedores y Adelantos.',
                migracionPendiente: true,
              },
              { status: 503 }
            )
          }
          throw legacyErr
        }

        return NextResponse.json({
          ok: true,
          movimiento: {
            ...(legacyData as Record<string, any>),
            empleado_nombre: empleadoNombre,
            saldado: false,
          },
          migracionAdelantosPendiente: true,
        })
      }

      if (esErrorTablaInexistente(error)) {
        return NextResponse.json(
          { error: 'Falta ejecutar la migración 008_auditoria_nocturna.sql en Supabase.', migracionPendiente: true },
          { status: 503 }
        )
      }
      if ((error as { code?: string }).code === '23514') {
        return NextResponse.json(
          {
            error:
              'Falta ejecutar la migración 009_auditoria_cortesias_y_movimientos.sql en Supabase para habilitar Proveedores y Adelantos.',
            migracionPendiente: true,
          },
          { status: 503 }
        )
      }
      throw error
    }

    return NextResponse.json({ ok: true, movimiento: data, migracionAdelantosPendiente: false })
  } catch (error) {
    console.error('[API Caja Movimientos POST] Error:', error)
    return NextResponse.json({ error: 'Error al registrar movimiento de caja.' }, { status: 500 })
  }
}

export async function PATCH(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || sesion.rol !== 'admin') {
      return NextResponse.json({ error: 'Operación reservada para administradores.' }, { status: 403 })
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Cuerpo inválido.' }, { status: 400 })
    }

    const saldado = body.saldado !== undefined ? Boolean(body.saldado) : true
    const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : null
    const ids = Array.isArray(body.ids)
      ? body.ids.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
      : null
    const empleadoNombre =
      typeof body.empleado_nombre === 'string' && body.empleado_nombre.trim()
        ? body.empleado_nombre.trim()
        : null

    if (!id && (!ids || ids.length === 0) && !empleadoNombre) {
      return NextResponse.json(
        { error: 'Indicá el ID del adelanto o el nombre del empleado a saldar.' },
        { status: 400 }
      )
    }

    const payloadUpdate = {
      saldado,
      saldado_at: saldado ? new Date().toISOString() : null,
      saldado_por: saldado ? sesion.nombre || sesion.usuario : null,
    }

    const supabase = obtenerSupabaseAdmin()

    if (id) {
      const { data, error } = await supabase
        .from('caja_movimientos')
        .update(payloadUpdate)
        .eq('id', id)
        .eq('tipo', 'adelanto_sueldo')
        .select('id')

      if (error) {
        if (esErrorColumnaInexistente(error)) {
          return NextResponse.json(
            {
              error: 'Falta ejecutar la migración 010_auditoria_sobre_y_adelantos.sql en Supabase para saldar adelantos.',
              migracionPendiente: true,
            },
            { status: 503 }
          )
        }
        if (esErrorTablaInexistente(error)) {
          return NextResponse.json(
            { error: 'Falta ejecutar la migración 008_auditoria_nocturna.sql en Supabase.', migracionPendiente: true },
            { status: 503 }
          )
        }
        throw error
      }

      return NextResponse.json({ ok: true, actualizados: data?.length || 0 })
    }

    if (ids && ids.length > 0) {
      const { data, error } = await supabase
        .from('caja_movimientos')
        .update(payloadUpdate)
        .in('id', ids)
        .eq('tipo', 'adelanto_sueldo')
        .select('id')

      if (error) {
        if (esErrorColumnaInexistente(error)) {
          return NextResponse.json(
            {
              error: 'Falta ejecutar la migración 010_auditoria_sobre_y_adelantos.sql en Supabase para saldar adelantos.',
              migracionPendiente: true,
            },
            { status: 503 }
          )
        }
        throw error
      }

      return NextResponse.json({ ok: true, actualizados: data?.length || 0 })
    }

    // Por nombre de empleado (tolerante a tildes y concepto legacy)
    const { data: pendientes, error: errPend } = await supabase
      .from('caja_movimientos')
      .select('id, concepto, empleado_nombre')
      .eq('tipo', 'adelanto_sueldo')
      .or('saldado.is.null,saldado.eq.false')

    if (errPend) {
      if (esErrorColumnaInexistente(errPend)) {
        return NextResponse.json(
          {
            error: 'Falta ejecutar la migración 010_auditoria_sobre_y_adelantos.sql en Supabase para saldar adelantos.',
            migracionPendiente: true,
          },
          { status: 503 }
        )
      }
      throw errPend
    }

    const claveBuscada = normalizarClavePersona(empleadoNombre)
    const matchedIds = (pendientes || [])
      .filter((r: any) => normalizarClavePersona(extraerEmpleadoDeAdelanto(r).empleado) === claveBuscada)
      .map((r: any) => r.id)

    if (matchedIds.length === 0) {
      return NextResponse.json({ ok: true, actualizados: 0 })
    }

    const { data: updated, error: errUpd } = await supabase
      .from('caja_movimientos')
      .update(payloadUpdate)
      .in('id', matchedIds)
      .select('id')

    if (errUpd) throw errUpd
    return NextResponse.json({ ok: true, actualizados: updated?.length || matchedIds.length })
  } catch (error) {
    console.error('[API Caja Movimientos PATCH] Error:', error)
    return NextResponse.json({ error: 'Error al saldar adelantos.' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || sesion.rol !== 'admin') {
      return NextResponse.json({ error: 'Operación reservada para administradores.' }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    if (!id) {
      return NextResponse.json({ error: 'ID requerido.' }, { status: 400 })
    }

    const supabase = obtenerSupabaseAdmin()
    const { error } = await supabase.from('caja_movimientos').delete().eq('id', id)
    if (error) {
      if (esErrorTablaInexistente(error)) {
        return NextResponse.json({ ok: true, migracionPendiente: true })
      }
      throw error
    }

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('[API Caja Movimientos DELETE] Error:', error)
    return NextResponse.json({ error: 'Error al eliminar movimiento de caja.' }, { status: 500 })
  }
}
