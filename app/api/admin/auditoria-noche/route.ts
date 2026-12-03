export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import { obtenerNotificacionesPagosServidor } from '@/lib/notificaciones-pagos-servidor'
import { productosCatalogo } from '@/datos/productos'
import {
  construirReporteAuditoriaNoche,
  type CatalogoRefItem,
  type RegistroCierreAuditoria,
  type MovimientoCajaAuditoria,
} from '@/lib/auditoria-noche'
import {
  esErrorTablaInexistente,
  esFechaValidaYYYYMMDD,
  sumarDiasFecha,
} from '@/lib/auditoria-servidor'

const COLUMNAS_PEDIDOS_AUDITORIA =
  'id, cliente, telefono, tipoEntrega, direccion, productos, total, costoEnvio, estado, metodoPago, observaciones, hora, fecha, created_at, cocina_at, listo_at, en_camino_at, entregado_at, pago_confirmado, archivado, cadete_id, cadete_nombre, montoEfectivo, montoTransferencia, montoTarjeta, puntos_ganados, puntos_gastados, es_prueba, turno_tipo'

export async function GET(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || (sesion.rol !== 'admin' && sesion.rol !== 'jefe')) {
      return NextResponse.json({ error: 'No autorizado.' }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const modoParam = searchParams.get('modo') === 'fecha' ? 'fecha' : 'en_vivo'
    const fechaParam = searchParams.get('fecha')
    const turnoTipo = searchParams.get('turno_tipo') || 'noche'

    if (fechaParam && !esFechaValidaYYYYMMDD(fechaParam)) {
      return NextResponse.json({ error: 'Parámetro fecha inválido (YYYY-MM-DD).' }, { status: 400 })
    }

    const fechaHoyNegocio = obtenerFechaNegocio()
    let fechaObjetivo = fechaParam || fechaHoyNegocio

    const supabase = obtenerSupabaseAdmin()

    // 1. Si el modo es en_vivo, detectar primero si hay pedidos activos (ej. turno pendiente de fecha previa)
    let pedidosEnVivo: any[] = []
    if (modoParam === 'en_vivo') {
      const { data, error } = await supabase
        .from('pedidos')
        .select(COLUMNAS_PEDIDOS_AUDITORIA)
        .eq('archivado', false)
        .not('es_prueba', 'is', true)
        .or('turno_tipo.is.null,turno_tipo.neq.prueba')
        .order('created_at', { ascending: false })
        .limit(500)

      if (error) throw error
      pedidosEnVivo = data || []

      if (!fechaParam && pedidosEnVivo.length > 0 && pedidosEnVivo[0]?.fecha) {
        fechaObjetivo = pedidosEnVivo[0].fecha
      }
    }

    const desdeVentana = `${sumarDiasFecha(fechaObjetivo, -1)}T00:00:00.000Z`
    const hastaVentana = `${sumarDiasFecha(fechaObjetivo, 2)}T23:59:59.999Z`

    // 2. Consultas en paralelo
    const [
      pedidosFechaRes,
      turnoRes,
      cierresRes,
      extrasRes,
      consumosRes,
      stockMovsRes,
      recetasRes,
      costosRes,
      configRes,
      notificacionesPagos,
      movimientosCajaRes,
      auditoriaFechaRes,
      auditoriasRecientesRes,
    ] = await Promise.all([
      modoParam === 'fecha'
        ? supabase
            .from('pedidos')
            .select(COLUMNAS_PEDIDOS_AUDITORIA)
            .eq('fecha', fechaObjetivo)
            .not('es_prueba', 'is', true)
            .or('turno_tipo.is.null,turno_tipo.neq.prueba')
            .order('created_at', { ascending: false })
            .limit(1000)
        : Promise.resolve({ data: pedidosEnVivo, error: null }),
      supabase.from('turnos').select('id, activo, caja_inicial, fecha_inicio, tipo_turno').eq('id', 1).maybeSingle(),
      supabase
        .from('cierres_diarios')
        .select('fecha, turno_tipo, facturacion_neta, caja_inicial, total_pedidos, efectivo_ventas, efectivo_rendir, tarjeta_total, transferencia_total, pedidos_cancelados, monto_cancelados')
        .order('fecha', { ascending: false })
        .limit(60),
      supabase
        .from('cadetes_pagos_extras')
        .select('id, cadete_id, cadete_nombre, monto, motivo, fecha, turno_tipo, creado_por, created_at')
        .eq('fecha', fechaObjetivo)
        .order('created_at', { ascending: false }),
      supabase
        .from('consumos_personal')
        .select('id, fecha, producto_id, producto_nombre, categoria_nombre, precio, cantidad, total, persona_nombre, tipo_pago, saldado, descontar_stock, notas, creado_por')
        .gte('fecha', desdeVentana)
        .lte('fecha', hastaVentana)
        .order('fecha', { ascending: false }),
      supabase
        .from('stock_movimientos')
        .select('id, created_at, insumo_id, insumo_nombre, tipo_movimiento, cantidad_delta, stock_anterior, stock_nuevo, unidad_medida, motivo, usuario_nombre, referencia_id')
        .gte('created_at', desdeVentana)
        .lte('created_at', hastaVentana)
        .order('created_at', { ascending: false }),
      supabase.from('stock_recetas').select('producto_id, insumo_id, cantidad'),
      supabase.from('producto_costos').select('producto_id, costo_estimado, insumo_principal, packaging, notas'),
      supabase.from('configuracion_operativa').select('prioridades').eq('id', 1).maybeSingle(),
      obtenerNotificacionesPagosServidor({ limite: 100 }).catch(() => []),
      supabase
        .from('caja_movimientos')
        .select('id, fecha, turno_tipo, tipo, categoria, concepto, monto, origen_fondos, creado_por, notas, created_at')
        .eq('fecha', fechaObjetivo)
        .eq('turno_tipo', turnoTipo)
        .order('created_at', { ascending: false }),
      supabase
        .from('cierres_auditoria')
        .select('fecha, turno_tipo, efectivo_contado, efectivo_esperado, diferencia_efectivo, detalle_billetes, pagos_cadetes_origen, notas_cajero, cerrado_por, auditado, auditado_por, auditado_at, notas_jefe')
        .eq('fecha', fechaObjetivo)
        .eq('turno_tipo', turnoTipo)
        .maybeSingle(),
      supabase
        .from('cierres_auditoria')
        .select('fecha, turno_tipo, auditado, efectivo_contado, diferencia_efectivo')
        .order('fecha', { ascending: false })
        .limit(45),
    ])

    if (pedidosFechaRes.error) throw pedidosFechaRes.error

    // Verificar si falta migración 008
    let migracionPendiente = false
    let movimientosCaja: MovimientoCajaAuditoria[] = []
    if (movimientosCajaRes.error) {
      if (esErrorTablaInexistente(movimientosCajaRes.error)) {
        migracionPendiente = true
      } else {
        console.warn('[API Auditoria Noche] Error leyendo caja_movimientos:', movimientosCajaRes.error)
      }
    } else {
      movimientosCaja = (movimientosCajaRes.data || []) as MovimientoCajaAuditoria[]
    }

    let registroAuditoria: RegistroCierreAuditoria | null = null
    if (auditoriaFechaRes.error) {
      if (esErrorTablaInexistente(auditoriaFechaRes.error)) {
        migracionPendiente = true
      } else {
        console.warn('[API Auditoria Noche] Error leyendo cierres_auditoria:', auditoriaFechaRes.error)
      }
    } else {
      registroAuditoria = (auditoriaFechaRes.data as RegistroCierreAuditoria | null) || null
    }

    const auditoriasPorFecha = new Map<string, { auditado: boolean; diferencia: number | null }>()
    if (!auditoriasRecientesRes.error && Array.isArray(auditoriasRecientesRes.data)) {
      auditoriasRecientesRes.data.forEach((a: any) => {
        if (!auditoriasPorFecha.has(a.fecha)) {
          auditoriasPorFecha.set(a.fecha, {
            auditado: Boolean(a.auditado),
            diferencia: a.diferencia_efectivo !== null && a.diferencia_efectivo !== undefined ? Number(a.diferencia_efectivo) : null,
          })
        }
      })
    }

    const cierresHistoricos = (cierresRes.data || []) as any[]
    const cierreDeLaFecha =
      cierresHistoricos.find((c) => c.fecha === fechaObjetivo && (c.turno_tipo || 'noche') === turnoTipo) ||
      cierresHistoricos.find((c) => c.fecha === fechaObjetivo)

    const turnoActivo = Boolean(turnoRes.data?.activo)
    const cajaInicial =
      modoParam === 'en_vivo'
        ? Number(turnoRes.data?.caja_inicial) || Number(cierreDeLaFecha?.caja_inicial) || 0
        : Number(cierreDeLaFecha?.caja_inicial) || 0

    const montoBaseCadete = Number((configRes.data?.prioridades as any)?.montoBaseCadete ?? 4000)

    const catalogoRef: CatalogoRefItem[] = productosCatalogo.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      categoriaId: p.categoriaId,
    }))

    const reporte = construirReporteAuditoriaNoche({
      fecha: fechaObjetivo,
      turnoTipo,
      modo: modoParam,
      cajaInicial,
      montoBaseCadete,
      turnoActivo,
      pedidos: (pedidosFechaRes.data || []) as any[],
      pagosExtrasCadetes: (extrasRes.data || []) as any[],
      consumosPersonal: (consumosRes.data || []) as any[],
      movimientosCaja,
      registroAuditoria,
      notificacionesPagos: notificacionesPagos as any[],
      stockMovimientos: (stockMovsRes.data || []) as any[],
      stockRecetas: (recetasRes.data || []) as any[],
      productCosts: (costosRes.data || []) as any[],
      catalogo: catalogoRef,
      cierresHistoricos,
    })

    // Índice rápido de las últimas 21 noches para la barra superior
    const nochesMap = new Map<
      string,
      {
        fecha: string
        facturacion: number
        pedidos: number
        estado: 'en_vivo' | 'cerrada' | 'auditada'
        diferenciaCaja: number | null
      }
    >()

    if (pedidosEnVivo.length > 0 || turnoActivo) {
      const fechaVivo = pedidosEnVivo[0]?.fecha || fechaHoyNegocio
      const totalVivo = pedidosEnVivo
        .filter((p) => p.estado !== 'cancelado')
        .reduce((acc, p) => acc + ((Number(p.total) || 0) - (Number(p.costoEnvio) || 0)), 0)
      const countVivo = pedidosEnVivo.filter((p) => p.estado !== 'cancelado').length
      nochesMap.set(fechaVivo, {
        fecha: fechaVivo,
        facturacion: totalVivo,
        pedidos: countVivo,
        estado: 'en_vivo',
        diferenciaCaja: auditoriasPorFecha.get(fechaVivo)?.diferencia ?? null,
      })
    }

    cierresHistoricos.slice(0, 21).forEach((c) => {
      if (!c.fecha || nochesMap.has(c.fecha)) return
      const aud = auditoriasPorFecha.get(c.fecha)
      nochesMap.set(c.fecha, {
        fecha: c.fecha,
        facturacion: Number(c.facturacion_neta) || 0,
        pedidos: Number(c.total_pedidos) || 0,
        estado: aud?.auditado ? 'auditada' : 'cerrada',
        diferenciaCaja: aud?.diferencia ?? null,
      })
    })

    const nochesRecientes = Array.from(nochesMap.values())
      .sort((a, b) => b.fecha.localeCompare(a.fecha))
      .slice(0, 14)

    return NextResponse.json(
      {
        ok: true,
        reporte,
        nochesRecientes,
        migracionPendiente,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        },
      }
    )
  } catch (error) {
    console.error('[API Auditoria Noche GET] Error:', error)
    return NextResponse.json({ error: 'Error interno al construir la auditoría de la noche.' }, { status: 500 })
  }
}
