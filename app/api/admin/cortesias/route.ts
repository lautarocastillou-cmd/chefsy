export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { esErrorTablaInexistente, esFechaValidaYYYYMMDD } from '@/lib/auditoria-servidor'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import { registrarCortesiaKardex } from '@/lib/stock-motor'

const TIPOS_CORTESIA_VALIDOS = [
  'invitacion_dueno',
  'error_cocina',
  'compensacion_demora',
  'descuento',
  'otro',
] as const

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
      .from('cortesias_noche')
      .select(
        'id, fecha, turno_tipo, tipo, producto_id, producto_nombre, categoria_nombre, cantidad, valor_estimado, motivo, descontar_stock, creado_por, created_at'
      )
      .eq('fecha', fecha)
      .eq('turno_tipo', turnoTipo)
      .order('created_at', { ascending: false })

    if (error) {
      if (esErrorTablaInexistente(error)) {
        return NextResponse.json({ cortesias: [], migracionPendiente: true })
      }
      throw error
    }

    return NextResponse.json({ cortesias: data || [], migracionPendiente: false })
  } catch (error) {
    console.error('[API Cortesias GET] Error:', error)
    return NextResponse.json({ error: 'Error al consultar cortesías.' }, { status: 500 })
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

    const fecha =
      typeof body.fecha === 'string' && body.fecha.trim() ? body.fecha.trim() : obtenerFechaNegocio()
    if (!esFechaValidaYYYYMMDD(fecha)) {
      return NextResponse.json({ error: 'Fecha inválida.' }, { status: 400 })
    }

    const turnoTipo =
      typeof body.turno_tipo === 'string' && body.turno_tipo.trim() ? body.turno_tipo.trim() : 'noche'
    const tipo = typeof body.tipo === 'string' ? body.tipo.trim() : ''
    if (!TIPOS_CORTESIA_VALIDOS.includes(tipo as any)) {
      return NextResponse.json({ error: 'Tipo de cortesía inválido.' }, { status: 400 })
    }

    const productoNombre = typeof body.producto_nombre === 'string' ? body.producto_nombre.trim() : ''
    if (!productoNombre || productoNombre.length > 200) {
      return NextResponse.json(
        { error: 'Elegí un producto o escribí qué se regaló o descontó (máx 200 caracteres).' },
        { status: 400 }
      )
    }

    const productoId =
      typeof body.producto_id === 'string' && body.producto_id.trim() ? body.producto_id.trim() : null
    const categoriaNombre =
      typeof body.categoria_nombre === 'string' && body.categoria_nombre.trim()
        ? body.categoria_nombre.trim().slice(0, 80)
        : null
    const cantidad = Math.max(1, Math.round(Number(body.cantidad) || 1))
    const valorEstimado = Math.max(0, Number(body.valor_estimado) || 0)
    if (!Number.isFinite(valorEstimado) || valorEstimado > 10000000) {
      return NextResponse.json({ error: 'Valor estimado inválido.' }, { status: 400 })
    }

    const motivo = typeof body.motivo === 'string' ? body.motivo.trim().slice(0, 400) : ''
    const descontarStock = Boolean(productoId) && body.descontar_stock !== false

    const supabase = obtenerSupabaseAdmin()
    const usuarioNombre = sesion.nombre || sesion.usuario
    const { data, error } = await supabase
      .from('cortesias_noche')
      .insert({
        fecha,
        turno_tipo: turnoTipo,
        tipo,
        producto_id: productoId,
        producto_nombre: productoNombre,
        categoria_nombre: categoriaNombre,
        cantidad,
        valor_estimado: valorEstimado,
        motivo,
        descontar_stock: descontarStock,
        creado_por: usuarioNombre,
      })
      .select(
        'id, fecha, turno_tipo, tipo, producto_id, producto_nombre, categoria_nombre, cantidad, valor_estimado, motivo, descontar_stock, creado_por, created_at'
      )
      .single()

    if (error) {
      if (esErrorTablaInexistente(error)) {
        return NextResponse.json(
          {
            error:
              'Falta ejecutar la migración 009_auditoria_cortesias_y_movimientos.sql en Supabase para habilitar Cortesías.',
            migracionPendiente: true,
          },
          { status: 503 }
        )
      }
      throw error
    }

    if (descontarStock && productoId && data?.id) {
      await registrarCortesiaKardex(
        productoId,
        productoNombre,
        cantidad,
        motivo || productoNombre,
        usuarioNombre,
        data.id
      )
    }

    return NextResponse.json({ ok: true, cortesia: data })
  } catch (error) {
    console.error('[API Cortesias POST] Error:', error)
    return NextResponse.json({ error: 'Error al registrar cortesía.' }, { status: 500 })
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
    const { error } = await supabase.from('cortesias_noche').delete().eq('id', id)
    if (error) {
      if (esErrorTablaInexistente(error)) {
        return NextResponse.json({ ok: true, migracionPendiente: true })
      }
      throw error
    }

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('[API Cortesias DELETE] Error:', error)
    return NextResponse.json({ error: 'Error al eliminar cortesía.' }, { status: 500 })
  }
}
