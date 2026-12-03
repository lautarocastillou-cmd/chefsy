export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { esErrorTablaInexistente, esFechaValidaYYYYMMDD } from '@/lib/auditoria-servidor'
import { obtenerFechaNegocio } from '@/lib/tiempo'

const TIPOS_VALIDOS = ['egreso', 'proveedor', 'adelanto_sueldo', 'retiro_dueno', 'ingreso'] as const
const ORIGENES_VALIDOS = ['caja_efectivo', 'transferencia', 'aparte'] as const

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
      .select('id, fecha, turno_tipo, tipo, categoria, concepto, monto, origen_fondos, creado_por, notas, created_at')
      .eq('fecha', fecha)
      .eq('turno_tipo', turnoTipo)
      .order('created_at', { ascending: false })

    if (error) {
      if (esErrorTablaInexistente(error)) {
        return NextResponse.json({ movimientos: [], migracionPendiente: true })
      }
      throw error
    }

    return NextResponse.json({ movimientos: data || [], migracionPendiente: false })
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

    const supabase = obtenerSupabaseAdmin()
    const { data, error } = await supabase
      .from('caja_movimientos')
      .insert({
        fecha,
        turno_tipo: turnoTipo,
        tipo,
        categoria,
        concepto,
        monto,
        origen_fondos: origen,
        creado_por: sesion.nombre || sesion.usuario,
        notas,
      })
      .select('id, fecha, turno_tipo, tipo, categoria, concepto, monto, origen_fondos, creado_por, notas, created_at')
      .single()

    if (error) {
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

    return NextResponse.json({ ok: true, movimiento: data })
  } catch (error) {
    console.error('[API Caja Movimientos POST] Error:', error)
    return NextResponse.json({ error: 'Error al registrar movimiento de caja.' }, { status: 500 })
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
