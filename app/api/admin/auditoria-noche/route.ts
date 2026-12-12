export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import { obtenerDeCache, guardarEnCache } from '@/lib/cache-servidor'
import { coincideIfNoneMatch, crearEtag } from '@/lib/http-etag'

// El reporte arma ~18 consultas. Con varias pestañas abiertas o el
// refresco automático de 60 s, una respuesta reciente se reutiliza en vez
// de reconstruir todo. Se invalida al guardar la revisión del jefe.
const TTL_AUDITORIA_SEG = 20
import { obtenerNotificacionesPagosServidor } from '@/lib/notificaciones-pagos-servidor'
import { productosCatalogo } from '@/datos/productos'
import {
  construirDeudasAcumuladasEquipo,
  construirReporteAuditoriaNoche,
  type CatalogoRefItem,
  type ConsumoPersonalAuditoria,
  type CortesiaNocheAuditoria,
  type DiaResumenSemanal,
  type MovimientoCajaAuditoria,
  type RegistroCierreAuditoria,
  type ResumenSemanalAuditoria,
} from '@/lib/auditoria-noche'
import {
  esErrorColumnaInexistente,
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

    const claveCache = `auditoria:${modoParam}:${fechaParam || 'vivo'}:${turnoTipo}`
    const cacheado = obtenerDeCache<{ cuerpo: unknown; etag: string }>(claveCache)
    if (cacheado) {
      if (coincideIfNoneMatch(request, cacheado.etag)) {
        return new NextResponse(null, { status: 304, headers: { ETag: cacheado.etag, 'Cache-Control': 'private, no-cache, max-age=0' } })
      }
      return NextResponse.json(cacheado.cuerpo, { headers: { ETag: cacheado.etag, 'Cache-Control': 'private, no-cache, max-age=0' } })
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
    const fechaAnclaSemana = pedidosEnVivo[0]?.fecha || fechaHoyNegocio
    const desdeSemana = sumarDiasFecha(fechaAnclaSemana, -6)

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
      cortesiasRes,
      movimientosSemanaRes,
      fondoAnteriorRes,
      consumosPendientesRes,
      adelantosPendientesRes,
    ] = await Promise.all([
      supabase
        .from('pedidos')
        .select(COLUMNAS_PEDIDOS_AUDITORIA)
        .eq('fecha', fechaObjetivo)
        .not('es_prueba', 'is', true)
        .or('turno_tipo.is.null,turno_tipo.neq.prueba')
        .order('created_at', { ascending: false })
        .limit(1000),
      supabase.from('turnos').select('id, activo, caja_inicial, fecha_inicio, tipo_turno').eq('id', 1).maybeSingle(),
      supabase
        .from('cierres_diarios')
        .select('fecha, turno_tipo, facturacion_neta, caja_inicial, total_pedidos, efectivo_ventas, efectivo_rendir, tarjeta_total, transferencia_total, pedidos_cancelados, monto_cancelados, creado_el')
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
        .select('id, fecha, turno_tipo, tipo, categoria, concepto, monto, origen_fondos, empleado_nombre, saldado, creado_por, notas, created_at')
        .eq('fecha', fechaObjetivo)
        .eq('turno_tipo', turnoTipo)
        .order('created_at', { ascending: false }),
      supabase
        .from('cierres_auditoria')
        .select('fecha, turno_tipo, efectivo_contado, efectivo_esperado, diferencia_efectivo, fondo_para_manana, sobre_dueno, detalle_billetes, pagos_cadetes_origen, notas_cajero, cerrado_por, auditado, auditado_por, auditado_at, notas_jefe, created_at, updated_at')
        .eq('fecha', fechaObjetivo)
        .eq('turno_tipo', turnoTipo)
        .maybeSingle(),
      supabase
        .from('cierres_auditoria')
        .select('fecha, turno_tipo, auditado, efectivo_contado, efectivo_esperado, diferencia_efectivo')
        .order('fecha', { ascending: false })
        .limit(45),
      supabase
        .from('cortesias_noche')
        .select('id, fecha, turno_tipo, tipo, producto_id, producto_nombre, categoria_nombre, cantidad, valor_estimado, motivo, descontar_stock, creado_por, created_at')
        .eq('fecha', fechaObjetivo)
        .eq('turno_tipo', turnoTipo)
        .order('created_at', { ascending: false }),
      supabase
        .from('caja_movimientos')
        .select('fecha, turno_tipo, tipo, monto, origen_fondos')
        .gte('fecha', desdeSemana)
        .lte('fecha', fechaAnclaSemana)
        .eq('turno_tipo', turnoTipo),
      supabase
        .from('cierres_auditoria')
        .select('fecha, fondo_para_manana, sobre_dueno, efectivo_contado')
        .eq('turno_tipo', turnoTipo)
        .lt('fecha', fechaObjetivo)
        .not('fondo_para_manana', 'is', null)
        .order('fecha', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('consumos_personal')
        .select('id, fecha, producto_nombre, cantidad, precio, total, persona_nombre, tipo_pago, saldado, notas, creado_por')
        .eq('tipo_pago', 'anotado')
        .or('saldado.is.null,saldado.eq.false')
        .order('fecha', { ascending: false })
        .limit(1000),
      supabase
        .from('caja_movimientos')
        .select('id, fecha, turno_tipo, tipo, categoria, concepto, monto, origen_fondos, empleado_nombre, saldado, creado_por, notas, created_at')
        .eq('tipo', 'adelanto_sueldo')
        .or('saldado.is.null,saldado.eq.false')
        .order('fecha', { ascending: false })
        .limit(500),
    ])

    if (pedidosFechaRes.error) throw pedidosFechaRes.error

    // Extraer resultados extra del Promise.all por índice rest-safe
    void configRes
    void stockMovsRes
    void recetasRes
    void costosRes
    void notificacionesPagos
    void extrasRes
    void movimientosSemanaRes

    // Verificar si falta migración 008 o 010 en caja_movimientos / cierres_auditoria
    let migracionPendiente = false
    let migracionAdelantosPendiente = false
    let movimientosCaja: MovimientoCajaAuditoria[] = []
    if (movimientosCajaRes.error) {
      if (esErrorColumnaInexistente(movimientosCajaRes.error)) {
        migracionAdelantosPendiente = true
        const { data: legacyMovs, error: legacyMovErr } = await supabase
          .from('caja_movimientos')
          .select('id, fecha, turno_tipo, tipo, categoria, concepto, monto, origen_fondos, creado_por, notas, created_at')
          .eq('fecha', fechaObjetivo)
          .eq('turno_tipo', turnoTipo)
          .order('created_at', { ascending: false })
        if (!legacyMovErr && Array.isArray(legacyMovs)) {
          movimientosCaja = legacyMovs as MovimientoCajaAuditoria[]
        }
      } else if (esErrorTablaInexistente(movimientosCajaRes.error)) {
        migracionPendiente = true
      } else {
        console.warn('[API Auditoria Noche] Error leyendo caja_movimientos:', movimientosCajaRes.error)
      }
    } else {
      movimientosCaja = (movimientosCajaRes.data || []) as MovimientoCajaAuditoria[]
    }

    let migracionSobrePendiente = false
    let registroAuditoria: RegistroCierreAuditoria | null = null
    if (auditoriaFechaRes.error) {
      if (esErrorColumnaInexistente(auditoriaFechaRes.error)) {
        migracionSobrePendiente = true
        const { data: audBase, error: audBaseErr } = await supabase
          .from('cierres_auditoria')
          .select('fecha, turno_tipo, efectivo_contado, efectivo_esperado, diferencia_efectivo, detalle_billetes, pagos_cadetes_origen, notas_cajero, cerrado_por, auditado, auditado_por, auditado_at, notas_jefe, created_at, updated_at')
          .eq('fecha', fechaObjetivo)
          .eq('turno_tipo', turnoTipo)
          .maybeSingle()
        if (!audBaseErr) {
          registroAuditoria = (audBase as RegistroCierreAuditoria | null) || null
        } else if (esErrorTablaInexistente(audBaseErr)) {
          migracionPendiente = true
        }
      } else if (esErrorTablaInexistente(auditoriaFechaRes.error)) {
        migracionPendiente = true
      } else {
        console.warn('[API Auditoria Noche] Error leyendo cierres_auditoria:', auditoriaFechaRes.error)
      }
    } else {
      registroAuditoria = (auditoriaFechaRes.data as RegistroCierreAuditoria | null) || null
    }

    let fondoAnterior: {
      fecha: string
      fondo_para_manana: number
      sobre_dueno?: number | null
      efectivo_contado?: number | null
    } | null = null
    if (fondoAnteriorRes.error) {
      if (esErrorColumnaInexistente(fondoAnteriorRes.error)) {
        migracionSobrePendiente = true
      } else if (!esErrorTablaInexistente(fondoAnteriorRes.error)) {
        console.warn('[API Auditoria Noche] Error leyendo fondoAnterior:', fondoAnteriorRes.error)
      }
    } else if (
      fondoAnteriorRes.data &&
      fondoAnteriorRes.data.fondo_para_manana !== null &&
      fondoAnteriorRes.data.fondo_para_manana !== undefined
    ) {
      fondoAnterior = {
        fecha: fondoAnteriorRes.data.fecha,
        fondo_para_manana: Number(fondoAnteriorRes.data.fondo_para_manana),
        sobre_dueno:
          fondoAnteriorRes.data.sobre_dueno !== null && fondoAnteriorRes.data.sobre_dueno !== undefined
            ? Number(fondoAnteriorRes.data.sobre_dueno)
            : null,
        efectivo_contado:
          fondoAnteriorRes.data.efectivo_contado !== null &&
          fondoAnteriorRes.data.efectivo_contado !== undefined
            ? Number(fondoAnteriorRes.data.efectivo_contado)
            : null,
      }
    }

    let consumosPendientes: ConsumoPersonalAuditoria[] = []
    if (!consumosPendientesRes.error && Array.isArray(consumosPendientesRes.data)) {
      consumosPendientes = consumosPendientesRes.data as ConsumoPersonalAuditoria[]
    } else {
      const fallbackCons = ((configRes.data?.prioridades as any)?.consumos_personal ||
        []) as ConsumoPersonalAuditoria[]
      consumosPendientes = fallbackCons.filter((c) => c.tipo_pago === 'anotado' && !c.saldado)
    }

    let adelantosPendientes: MovimientoCajaAuditoria[] = []
    if (adelantosPendientesRes.error) {
      if (esErrorColumnaInexistente(adelantosPendientesRes.error)) {
        migracionAdelantosPendiente = true
        const { data: legacyAdelantos, error: legacyAdErr } = await supabase
          .from('caja_movimientos')
          .select('id, fecha, turno_tipo, tipo, categoria, concepto, monto, origen_fondos, creado_por, notas, created_at')
          .eq('tipo', 'adelanto_sueldo')
          .order('fecha', { ascending: false })
          .limit(500)
        if (!legacyAdErr && Array.isArray(legacyAdelantos)) {
          adelantosPendientes = legacyAdelantos as MovimientoCajaAuditoria[]
        }
      } else if (!esErrorTablaInexistente(adelantosPendientesRes.error)) {
        console.warn('[API Auditoria Noche] Error leyendo adelantos pendientes:', adelantosPendientesRes.error)
      }
    } else {
      adelantosPendientes = (adelantosPendientesRes.data || []) as MovimientoCajaAuditoria[]
    }

    const deudasAcumuladasEquipo = construirDeudasAcumuladasEquipo(
      consumosPendientes,
      adelantosPendientes,
      !migracionAdelantosPendiente
    )

    let migracionCortesiasPendiente = false
    let cortesias: CortesiaNocheAuditoria[] = []
    if (cortesiasRes.error) {
      if (esErrorTablaInexistente(cortesiasRes.error)) {
        migracionCortesiasPendiente = true
      } else {
        console.warn('[API Auditoria Noche] Error leyendo cortesias_noche:', cortesiasRes.error)
      }
    } else {
      cortesias = (cortesiasRes.data || []) as CortesiaNocheAuditoria[]
    }

    const auditoriasPorFecha = new Map<
      string,
      {
        auditado: boolean
        efectivoContado: number | null
        efectivoEsperado: number | null
        diferencia: number | null
      }
    >()
    if (!auditoriasRecientesRes.error && Array.isArray(auditoriasRecientesRes.data)) {
      auditoriasRecientesRes.data.forEach((a: any) => {
        if (!auditoriasPorFecha.has(a.fecha)) {
          auditoriasPorFecha.set(a.fecha, {
            auditado: Boolean(a.auditado),
            efectivoContado:
              a.efectivo_contado !== null && a.efectivo_contado !== undefined
                ? Number(a.efectivo_contado)
                : null,
            efectivoEsperado:
              a.efectivo_esperado !== null && a.efectivo_esperado !== undefined
                ? Number(a.efectivo_esperado)
                : null,
            diferencia:
              a.diferencia_efectivo !== null && a.diferencia_efectivo !== undefined
                ? Number(a.diferencia_efectivo)
                : null,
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
      turnoInicioAt: turnoRes.data?.fecha_inicio || null,
      cierreCreadoAt: cierreDeLaFecha?.creado_el || null,
      fondoAnterior,
      pedidos: (pedidosFechaRes.data || []) as any[],
      pagosExtrasCadetes: (extrasRes.data || []) as any[],
      consumosPersonal: (consumosRes.data || []) as any[],
      movimientosCaja,
      cortesias,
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

    // Resumen semanal de los últimos 7 días de negocio (orden descendente: hoy primero)
    const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
    const movsSemana = !movimientosSemanaRes.error && Array.isArray(movimientosSemanaRes.data)
      ? movimientosSemanaRes.data
      : []

    const fechaVivo = pedidosEnVivo[0]?.fecha || fechaHoyNegocio
    const hayVivo = pedidosEnVivo.length > 0 || turnoActivo
    const diasSemana: DiaResumenSemanal[] = []

    for (let offset = 0; offset >= -6; offset--) {
      const fechaDia = sumarDiasFecha(fechaAnclaSemana, offset)
      const dtDia = new Date(fechaDia + 'T12:00:00')
      const diaCorto = !isNaN(dtDia.getTime()) ? DIAS_CORTOS[dtDia.getDay()] : ''
      const aud = auditoriasPorFecha.get(fechaDia)

      const movsDia = movsSemana.filter(
        (m: any) => m.fecha === fechaDia && m.origen_fondos === 'caja_efectivo'
      )
      const retirosMovs = movsDia.filter((m: any) => m.tipo === 'retiro_dueno')
      const retirosDueno = retirosMovs.reduce((acc: number, m: any) => acc + (Number(m.monto) || 0), 0)
      const cantidadRetirosDueno = retirosMovs.length
      const gastosCaja = movsDia
        .filter((m: any) => m.tipo === 'egreso' || m.tipo === 'proveedor' || m.tipo === 'adelanto_sueldo')
        .reduce((acc: number, m: any) => acc + (Number(m.monto) || 0), 0)

      if (hayVivo && fechaDia === fechaVivo) {
        const pedidosVivoValidos = pedidosEnVivo.filter((p) => p.estado !== 'cancelado')
        const ventasVivo =
          modoParam === 'en_vivo' && fechaDia === fechaObjetivo
            ? reporte.cascadaCaja.totalGeneradoNoche
            : pedidosVivoValidos.reduce(
                (acc, p) => acc + ((Number(p.total) || 0) - (Number(p.costoEnvio) || 0)),
                0
              )
        const efEsperado =
          modoParam === 'en_vivo' && fechaDia === fechaObjetivo
            ? reporte.cascadaCaja.efectivoEsperadoEnCaja
            : aud?.efectivoEsperado ?? null
        const efContado =
          modoParam === 'en_vivo' && fechaDia === fechaObjetivo
            ? reporte.cascadaCaja.efectivoContado
            : aud?.efectivoContado ?? null
        const difCaja =
          modoParam === 'en_vivo' && fechaDia === fechaObjetivo
            ? reporte.cascadaCaja.diferenciaEfectivo
            : aud?.diferencia ?? null

        diasSemana.push({
          fecha: fechaDia,
          diaCorto,
          ventas: ventasVivo,
          pedidos: pedidosVivoValidos.length,
          estado: 'en_vivo',
          efectivoEsperado: efEsperado,
          efectivoContado: efContado,
          diferenciaCaja: difCaja,
          retirosDueno,
          cantidadRetirosDueno,
          gastosCaja,
        })
      } else {
        const cierreDia =
          cierresHistoricos.find((c) => c.fecha === fechaDia && (c.turno_tipo || 'noche') === turnoTipo) ||
          cierresHistoricos.find((c) => c.fecha === fechaDia)

        const estado: DiaResumenSemanal['estado'] = aud?.auditado
          ? 'auditada'
          : cierreDia
          ? 'cerrada'
          : 'sin_actividad'

        diasSemana.push({
          fecha: fechaDia,
          diaCorto,
          ventas: Number(cierreDia?.facturacion_neta) || 0,
          pedidos: Number(cierreDia?.total_pedidos) || 0,
          estado,
          efectivoEsperado:
            aud?.efectivoEsperado ??
            (cierreDia?.efectivo_rendir !== null && cierreDia?.efectivo_rendir !== undefined
              ? Number(cierreDia.efectivo_rendir)
              : null),
          efectivoContado: aud?.efectivoContado ?? null,
          diferenciaCaja: aud?.diferencia ?? null,
          retirosDueno,
          cantidadRetirosDueno,
          gastosCaja,
        })
      }
    }

    const diasConActividad = diasSemana.filter((d) => d.estado !== 'sin_actividad')
    const diasConConteo = diasSemana.filter((d) => d.diferenciaCaja !== null)
    const resumenSemanal: ResumenSemanalAuditoria = {
      desde: desdeSemana,
      hasta: fechaAnclaSemana,
      dias: diasSemana,
      totales: {
        ventas: diasSemana.reduce((acc, d) => acc + d.ventas, 0),
        pedidos: diasSemana.reduce((acc, d) => acc + d.pedidos, 0),
        nochesConActividad: diasConActividad.length,
        nochesAuditadas: diasConActividad.filter((d) => d.estado === 'auditada').length,
        nochesConConteo: diasConConteo.length,
        diferenciaCajaAcumulada:
          diasConConteo.length > 0
            ? diasConConteo.reduce((acc, d) => acc + (d.diferenciaCaja || 0), 0)
            : null,
        retirosDuenoTotal: diasSemana.reduce((acc, d) => acc + d.retirosDueno, 0),
        cantidadRetirosDueno: diasSemana.reduce((acc, d) => acc + d.cantidadRetirosDueno, 0),
        gastosCajaTotal: diasSemana.reduce((acc, d) => acc + d.gastosCaja, 0),
      },
    }

    const cuerpo = {
        ok: true,
        reporte,
        nochesRecientes,
        resumenSemanal,
        deudasAcumuladasEquipo,
        migracionPendiente,
        migracionCortesiasPendiente,
        migracionSobrePendiente,
        migracionAdelantosPendiente,
    }
    // Sin cambios desde la última respuesta: el navegador no descarga el JSON.
    const etag = crearEtag(cuerpo)
    const headers = { ETag: etag, 'Cache-Control': 'private, no-cache, max-age=0' }
    guardarEnCache(claveCache, { cuerpo, etag }, TTL_AUDITORIA_SEG)
    if (coincideIfNoneMatch(request, etag)) {
      return new NextResponse(null, { status: 304, headers })
    }
    return NextResponse.json(cuerpo, { headers })
  } catch (error) {
    console.error('[API Auditoria Noche GET] Error:', error)
    return NextResponse.json({ error: 'Error interno al construir la auditoría de la noche.' }, { status: 500 })
  }
}
