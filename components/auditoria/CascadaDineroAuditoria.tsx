'use client'

import React from 'react'
import {
  DollarSign,
  Banknote,
  Smartphone,
  CreditCard,
  TrendingUp,
  TrendingDown,
  ChevronRight,
  CheckCircle2,
  Clock,
  Receipt,
  AlertCircle,
} from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import {
  etiquetaMetodoPago,
  etiquetaTipoMovimiento,
  pluralDiaSemana,
  type ReporteAuditoriaNoche,
} from '@/lib/auditoria-noche'
import type { ConceptoTrazabilidad } from './DrawerTrazabilidadAuditoria'
import { BannerContinuidadCaja, BloqueSobreAuditoria } from './BloqueSobreAuditoria'

interface PropsCascadaDinero {
  reporte: ReporteAuditoriaNoche
  esAdmin?: boolean
  migracionSobrePendiente?: boolean
  confirmandoIds?: Record<string, boolean>
  confirmadasLocales?: Record<string, boolean>
  errorConfirmacionIds?: Record<string, string>
  onConfirmarTransferencia?: (pedidoId: string) => Promise<boolean>
  onSobreGuardado?: () => void
  onAbrirTrazabilidad: (concepto: ConceptoTrazabilidad) => void
}

export default function CascadaDineroAuditoria({
  reporte,
  esAdmin = false,
  migracionSobrePendiente = false,
  confirmandoIds = {},
  confirmadasLocales = {},
  errorConfirmacionIds = {},
  onConfirmarTransferencia,
  onSobreGuardado,
  onAbrirTrazabilidad,
}: PropsCascadaDinero) {
  const { cascadaCaja, metodosPago, resumenOperativo, comparativa, transferenciasCruce, pedidos } = reporte
  const pedidosValidos = pedidos.filter((p) => p.estado !== 'cancelado')

  const abrirEfectivoVentas = () => {
    const items = pedidosValidos
      .filter((p) => p.desglosePago.efectivo > 0)
      .map((p) => ({
        id: p.id,
        titulo: p.cliente,
        hora: p.hora || '',
        monto: p.desglosePago.efectivo,
        badge: p.metodoPago === 'mixto' ? `Pago combinado (total ${formatearPrecio(p.total)})` : 'Efectivo',
        detalle: p.productosNormalizados.map((pr) => `${pr.cantidad}x ${pr.nombre}`).join(', '),
        pedido: p,
      }))
    onAbrirTrazabilidad({
      titulo: 'Ventas cobradas en efectivo',
      subtitulo: 'Pedidos en efectivo y la parte en efectivo de los pagos combinados.',
      montoTotal: cascadaCaja.efectivoVentasTotal,
      items,
    })
  }

  const abrirTransferencias = () => {
    const items = pedidosValidos
      .filter((p) => p.desglosePago.transferencia > 0)
      .map((p) => ({
        id: p.id,
        titulo: p.cliente,
        hora: p.hora || '',
        monto: p.desglosePago.transferencia,
        badge: p.pago_confirmado ? 'Confirmada ✓' : 'Sin confirmar',
        detalle: p.productosNormalizados.map((pr) => `${pr.cantidad}x ${pr.nombre}`).join(', '),
        pedido: p,
      }))
    onAbrirTrazabilidad({
      titulo: 'Pagos por transferencia',
      subtitulo: 'Pedidos por transferencia y la parte transferida de los pagos combinados.',
      montoTotal: metodosPago.totalesConsolidados.transferencia,
      items,
    })
  }

  const abrirTarjeta = () => {
    const items = pedidosValidos
      .filter((p) => p.desglosePago.tarjeta > 0)
      .map((p) => ({
        id: p.id,
        titulo: p.cliente,
        hora: p.hora || '',
        monto: p.desglosePago.tarjeta,
        badge: p.metodoPago === 'mixto' ? 'Pago combinado' : 'Tarjeta',
        detalle: p.productosNormalizados.map((pr) => `${pr.cantidad}x ${pr.nombre}`).join(', '),
        pedido: p,
      }))
    onAbrirTrazabilidad({
      titulo: 'Pagos con tarjeta',
      subtitulo: 'Pedidos con tarjeta y la parte con tarjeta de los pagos combinados.',
      montoTotal: metodosPago.totalesConsolidados.tarjeta,
      items,
    })
  }

  const abrirEnvios = () => {
    const items = pedidosValidos
      .filter((p) => (p.costoEnvio || 0) > 0)
      .map((p) => ({
        id: p.id,
        titulo: `${p.cliente} (${p.cadete_nombre || 'Sin cadete'})`,
        hora: p.hora || '',
        monto: Number(p.costoEnvio) || 0,
        badge: etiquetaMetodoPago(p.metodoPago),
        detalle: p.direccion || 'Delivery',
        pedido: p,
      }))
    onAbrirTrazabilidad({
      titulo: 'Envíos cobrados en la noche',
      subtitulo: 'Esta plata corresponde a los envíos, por eso se separa de la venta de comida.',
      montoTotal: cascadaCaja.totalCostosEnvio,
      items,
    })
  }

  const abrirCadetesCaja = () => {
    const items = reporte.cadetes
      .filter((c) => c.origenFondos === 'caja_efectivo')
      .map((c) => ({
        id: c.id,
        titulo: c.nombre,
        monto: c.totalLiquidacion,
        esNegativo: true,
        badge: c.cantidadViajes === 1 ? '1 viaje' : `${c.cantidadViajes} viajes`,
        detalle: `Envíos ${formatearPrecio(c.recaudadoViajes)} + Fijo ${formatearPrecio(c.base)} + Extras ${formatearPrecio(c.totalExtras)}`,
      }))
    onAbrirTrazabilidad({
      titulo: 'Pago a cadetes sacado de la caja',
      subtitulo: 'Lo que se pagó en efectivo a los cadetes desde la caja del turno.',
      montoTotal: cascadaCaja.pagosCadetesCajaEfectivo,
      items,
    })
  }

  const abrirIngresosCaja = () => {
    const items = reporte.movimientosCaja
      .filter((m) => m.tipo === 'ingreso' && m.origen_fondos === 'caja_efectivo')
      .map((m) => ({
        id: m.id,
        titulo: m.concepto,
        monto: Number(m.monto) || 0,
        badge: etiquetaTipoMovimiento(m.tipo),
        detalle: m.creado_por ? `Por ${m.creado_por}` : m.categoria,
      }))
    onAbrirTrazabilidad({
      titulo: 'Entradas a caja (efectivo)',
      subtitulo: 'Plata que se agregó a la caja (por ejemplo cambio chico o refuerzo).',
      montoTotal: cascadaCaja.ingresosCajaEfectivo,
      items,
    })
  }

  const abrirGastosOperativosCaja = () => {
    const items = reporte.movimientosCaja
      .filter((m) => m.tipo !== 'ingreso' && m.tipo !== 'retiro_dueno' && m.origen_fondos === 'caja_efectivo')
      .map((m) => ({
        id: m.id,
        titulo: m.concepto,
        monto: Number(m.monto) || 0,
        esNegativo: true,
        badge: etiquetaTipoMovimiento(m.tipo),
        detalle: `${etiquetaTipoMovimiento(m.tipo)}${m.creado_por ? ` · Por ${m.creado_por}` : ''}`,
      }))
    onAbrirTrazabilidad({
      titulo: 'Gastos, proveedores y adelantos en efectivo',
      subtitulo: 'Plata que salió de la caja para gastos del local, proveedores o adelantos.',
      montoTotal: cascadaCaja.egresosCajaEfectivo,
      items,
    })
  }

  const abrirRetirosDuenoCaja = () => {
    const items = reporte.movimientosCaja
      .filter((m) => m.tipo === 'retiro_dueno' && m.origen_fondos === 'caja_efectivo')
      .map((m) => ({
        id: m.id,
        titulo: m.concepto,
        monto: Number(m.monto) || 0,
        esNegativo: true,
        badge: 'Retiro del dueño',
        detalle: m.creado_por ? `Por ${m.creado_por}` : 'Retiro en efectivo',
      }))
    onAbrirTrazabilidad({
      titulo: 'Retiros del dueño en efectivo',
      subtitulo: 'Plata que retiró el dueño de la caja durante la noche.',
      montoTotal: cascadaCaja.retirosDuenoCajaEfectivo,
      items,
    })
  }

  const detalleSubgruposEgresos: string[] = []
  if (cascadaCaja.gastosDiaCajaEfectivo > 0) {
    detalleSubgruposEgresos.push(`Gastos ${formatearPrecio(cascadaCaja.gastosDiaCajaEfectivo)}`)
  }
  if (cascadaCaja.proveedoresCajaEfectivo > 0) {
    detalleSubgruposEgresos.push(`Proveedores ${formatearPrecio(cascadaCaja.proveedoresCajaEfectivo)}`)
  }
  if (cascadaCaja.adelantosCajaEfectivo > 0) {
    detalleSubgruposEgresos.push(`Adelantos ${formatearPrecio(cascadaCaja.adelantosCajaEfectivo)}`)
  }

  const abrirConsumosPagados = () => {
    const items = reporte.consumosPersonal.pagados.map((c) => ({
      id: c.id,
      titulo: c.persona_nombre,
      monto: Number(c.total) || Number(c.precio) * Number(c.cantidad) || 0,
      badge: 'Pagó en el momento',
      detalle: `${c.cantidad}× ${c.producto_nombre}`,
    }))
    onAbrirTrazabilidad({
      titulo: 'Comida del equipo pagada en caja',
      subtitulo: 'Plata que entró a la caja por lo que comió o tomó el equipo.',
      montoTotal: cascadaCaja.consumosPagadosActo,
      items,
    })
  }

  const deltaMismoDia = comparativa.promedioMismoDia?.deltaPct

  return (
    <div className="space-y-5">
      {/* 4 KPIs de Cabecera */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* KPI 1: Venta real */}
        <div className="bg-gradient-to-br from-chefsy-800 to-chefsy-600 rounded-2xl p-4 text-white shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-chefsy-100">
              Venta real del local
            </span>
            <DollarSign size={16} className="text-chefsy-100" />
          </div>
          <p className="text-2xl font-black">{formatearPrecio(cascadaCaja.totalGeneradoNoche)}</p>
          <p className="text-[11px] text-chefsy-100">
            Total cobrado {formatearPrecio(cascadaCaja.facturacionBruta)} − Envíos {formatearPrecio(cascadaCaja.totalCostosEnvio)}
          </p>
          {deltaMismoDia !== null && deltaMismoDia !== undefined && comparativa.promedioMismoDia && (
            <div className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/15">
              {deltaMismoDia >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
              <span>
                {deltaMismoDia >= 0 ? '+' : ''}
                {deltaMismoDia}% comparado con los últimos {comparativa.promedioMismoDia.muestras}{' '}
                {pluralDiaSemana(comparativa.promedioMismoDia.diaNombre)}
              </span>
            </div>
          )}
        </div>

        {/* KPI 2: Efectivo en Caja */}
        <div className="bg-white dark:bg-[#252525] border border-emerald-200/80 dark:border-emerald-900/50 rounded-2xl p-4 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Efectivo que debe haber en caja
            </span>
            <Banknote size={16} className="text-emerald-500" />
          </div>
          <p className="text-2xl font-black text-emerald-700 dark:text-emerald-300">
            {formatearPrecio(cascadaCaja.efectivoEsperadoEnCaja)}
          </p>
          {cascadaCaja.efectivoContado !== null ? (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">
                Contaron: <strong className="text-slate-800 dark:text-slate-200">{formatearPrecio(cascadaCaja.efectivoContado)}</strong>
              </span>
              <span
                className={cn(
                  'font-black px-2 py-0.5 rounded-md',
                  cascadaCaja.diferenciaEfectivo === 0
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300'
                    : (cascadaCaja.diferenciaEfectivo || 0) < 0
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300'
                    : 'bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300'
                )}
              >
                {cascadaCaja.diferenciaEfectivo === 0
                  ? 'Cierra justo ✓'
                  : (cascadaCaja.diferenciaEfectivo || 0) > 0
                  ? `Sobran +${formatearPrecio(cascadaCaja.diferenciaEfectivo || 0)}`
                  : `Faltan ${formatearPrecio(cascadaCaja.diferenciaEfectivo || 0)}`}
              </span>
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">Todavía no cargaron el conteo de billetes</p>
          )}
        </div>

        {/* KPI 3: Bancos / Digital */}
        <div className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-4 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Plata en banco / Mercado Pago
            </span>
            <Smartphone size={16} className="text-indigo-500" />
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-slate-100">
            {formatearPrecio(
              metodosPago.totalesConsolidados.transferencia + metodosPago.totalesConsolidados.tarjeta
            )}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Transferencias: <strong>{formatearPrecio(metodosPago.totalesConsolidados.transferencia)}</strong> · Tarjetas:{' '}
            <strong>{formatearPrecio(metodosPago.totalesConsolidados.tarjeta)}</strong>
          </p>
        </div>

        {/* KPI 4: Pedidos */}
        <div className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-4 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Pedidos de la noche
            </span>
            <Receipt size={16} className="text-amber-500" />
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-slate-100">
            {resumenOperativo.totalPedidosValidos === 1
              ? '1 pedido'
              : `${resumenOperativo.totalPedidosValidos} pedidos`}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Promedio por pedido: <strong>{formatearPrecio(resumenOperativo.ticketPromedio)}</strong> · Cancelados:{' '}
            <strong className={resumenOperativo.pedidosCancelados > 0 ? 'text-rose-500' : ''}>
              {resumenOperativo.pedidosCancelados}
            </strong>
          </p>
        </div>
      </div>

      {/* Cuenta paso a paso + Medios de pago */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Columna izquierda: Ecuación exacta de Caja */}
        <section className="lg:col-span-7 bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#363636] pb-2.5">
            <div>
              <h2 className="text-sm font-black text-slate-800 dark:text-slate-100">
                Cuenta de la caja paso a paso
              </h2>
              <p className="text-[11px] text-slate-400">
                Tocá cualquier fila con flecha › para ver el detalle uno por uno.
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-[#333] text-xs">
            <div className="py-2.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  (+) Cambio inicial (con lo que arrancó la caja)
                </span>
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  {formatearPrecio(cascadaCaja.cajaInicial)}
                </span>
              </div>
              <BannerContinuidadCaja continuidad={cascadaCaja.continuidadCaja} />
            </div>

            <button
              type="button"
              onClick={abrirEfectivoVentas}
              className="w-full py-2.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-[#2d2d2d] rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer text-left"
            >
              <span className="font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                (+) Ventas en efectivo
                {cascadaCaja.efectivoMixtos > 0 && (
                  <span className="text-[10px] font-medium text-slate-400">
                    (incluye {formatearPrecio(cascadaCaja.efectivoMixtos)} de pagos combinados)
                  </span>
                )}
                <ChevronRight size={13} className="text-slate-400" />
              </span>
              <span className="font-black text-emerald-600 dark:text-emerald-400">
                +{formatearPrecio(cascadaCaja.efectivoVentasTotal)}
              </span>
            </button>

            <button
              type="button"
              onClick={abrirConsumosPagados}
              className="w-full py-2.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-[#2d2d2d] rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer text-left"
            >
              <span className="font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                (+) Comida del equipo pagada en el momento
                <ChevronRight size={13} className="text-slate-400" />
              </span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400">
                +{formatearPrecio(cascadaCaja.consumosPagadosActo)}
              </span>
            </button>

            {cascadaCaja.ingresosCajaEfectivo > 0 && (
              <button
                type="button"
                onClick={abrirIngresosCaja}
                className="w-full py-2.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-[#2d2d2d] rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer text-left"
              >
                <span className="font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                  (+) Entradas a caja (cambio u otros)
                  <ChevronRight size={13} className="text-slate-400" />
                </span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  +{formatearPrecio(cascadaCaja.ingresosCajaEfectivo)}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={abrirCadetesCaja}
              className="w-full py-2.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-[#2d2d2d] rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer text-left"
            >
              <span className="font-semibold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
                (−) Pago a cadetes sacado de la caja
                <ChevronRight size={13} className="text-slate-400" />
              </span>
              <span className="font-bold text-rose-600 dark:text-rose-400">
                −{formatearPrecio(cascadaCaja.pagosCadetesCajaEfectivo)}
              </span>
            </button>

            <button
              type="button"
              onClick={abrirGastosOperativosCaja}
              className="w-full py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#2d2d2d] rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer text-left"
            >
              <div className="min-w-0">
                <span className="font-semibold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
                  (−) Gastos, proveedores y adelantos (efectivo)
                  <ChevronRight size={13} className="text-slate-400 shrink-0" />
                </span>
                {detalleSubgruposEgresos.length > 0 && (
                  <span className="text-[10px] font-medium text-slate-400 block">
                    {detalleSubgruposEgresos.join(' · ')}
                  </span>
                )}
              </div>
              <span className="font-bold text-rose-600 dark:text-rose-400 shrink-0">
                −{formatearPrecio(cascadaCaja.egresosCajaEfectivo)}
              </span>
            </button>

            {cascadaCaja.retirosDuenoCajaEfectivo > 0 && (
              <button
                type="button"
                onClick={abrirRetirosDuenoCaja}
                className="w-full py-2.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-[#2d2d2d] rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer text-left"
              >
                <span className="font-semibold text-sky-700 dark:text-sky-400 flex items-center gap-1.5">
                  (−) Retiros del dueño (en efectivo)
                  <ChevronRight size={13} className="text-slate-400" />
                </span>
                <span className="font-bold text-sky-600 dark:text-sky-400">
                  −{formatearPrecio(cascadaCaja.retirosDuenoCajaEfectivo)}
                </span>
              </button>
            )}

            <div className="pt-3 mt-1 flex items-center justify-between bg-emerald-50 dark:bg-emerald-950/30 p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/50">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-900 dark:text-emerald-200">
                (=) Efectivo que debería haber en caja
              </span>
              <span className="text-lg font-black text-emerald-800 dark:text-emerald-300">
                {formatearPrecio(cascadaCaja.efectivoEsperadoEnCaja)}
              </span>
            </div>
          </div>

          <BloqueSobreAuditoria
            reporte={reporte}
            esAdmin={esAdmin}
            migracionSobrePendiente={migracionSobrePendiente}
            onSobreGuardado={onSobreGuardado}
          />

          {cascadaCaja.gastosTransferencia + cascadaCaja.gastosAparte > 0 && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Además se anotaron{' '}
              <strong>{formatearPrecio(cascadaCaja.gastosTransferencia + cascadaCaja.gastosAparte)}</strong>{' '}
              pagados por transferencia o plata aparte (no restan de la caja).
            </p>
          )}

          {cascadaCaja.notasCajero && (
            <div className="bg-slate-50 dark:bg-[#2b2b2b] border border-slate-200 dark:border-[#3d3d3d] rounded-xl p-3 text-xs">
              <span className="font-black text-slate-600 dark:text-slate-300 uppercase text-[10px] block mb-0.5">
                Comentario del cajero al cerrar:
              </span>
              <p className="text-slate-700 dark:text-slate-200">{cascadaCaja.notasCajero}</p>
            </div>
          )}

          {Object.values(cascadaCaja.detalleBilletes || {}).some((v) => Number(v) > 0) && (
            <div className="space-y-1.5 pt-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Billetes contados:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(cascadaCaja.detalleBilletes)
                  .filter(([, cant]) => Number(cant) > 0)
                  .sort((a, b) => Number(b[0]) - Number(a[0]))
                  .map(([denom, cant]) => (
                    <span
                      key={denom}
                      className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#333] text-slate-600 dark:text-slate-300"
                    >
                      {cant} × ${Number(denom).toLocaleString('es-AR')}
                    </span>
                  ))}
              </div>
            </div>
          )}
        </section>

        {/* Columna derecha: Cómo pagaron los clientes */}
        <section className="lg:col-span-5 bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3">
          <div className="border-b border-slate-100 dark:border-[#363636] pb-2.5">
            <h2 className="text-sm font-black text-slate-800 dark:text-slate-100">
              ¿Cómo pagaron los clientes?
            </h2>
            <p className="text-[11px] text-slate-400">
              Si alguien pagó mitad efectivo y mitad transferencia, ya está separado acá.
            </p>
          </div>

          <div className="space-y-2 text-xs">
            <button
              type="button"
              onClick={abrirEfectivoVentas}
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#2c2c2c] hover:border-emerald-400 border border-slate-200/70 dark:border-[#3c3c3c] flex items-center justify-between cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5">
                <Banknote size={16} className="text-emerald-500" />
                <div>
                  <p className="font-bold text-slate-800 dark:text-slate-100">Efectivo</p>
                  <p className="text-[10px] text-slate-400">
                    {metodosPago.efectivo.pedidos} solo efectivo + {metodosPago.mixto.pedidos} pagos combinados
                  </p>
                </div>
              </div>
              <span className="font-black text-slate-900 dark:text-slate-100">
                {formatearPrecio(metodosPago.totalesConsolidados.efectivo)}
              </span>
            </button>

            <button
              type="button"
              onClick={abrirTransferencias}
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#2c2c2c] hover:border-indigo-400 border border-slate-200/70 dark:border-[#3c3c3c] flex items-center justify-between cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5">
                <Smartphone size={16} className="text-indigo-500" />
                <div>
                  <p className="font-bold text-slate-800 dark:text-slate-100">Transferencias</p>
                  <p className="text-[10px] text-slate-400">
                    {metodosPago.transferencia.confirmadas} confirmadas · {metodosPago.transferencia.pendientes} sin confirmar
                  </p>
                </div>
              </div>
              <span className="font-black text-slate-900 dark:text-slate-100">
                {formatearPrecio(metodosPago.totalesConsolidados.transferencia)}
              </span>
            </button>

            <button
              type="button"
              onClick={abrirTarjeta}
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#2c2c2c] hover:border-sky-400 border border-slate-200/70 dark:border-[#3c3c3c] flex items-center justify-between cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5">
                <CreditCard size={16} className="text-sky-500" />
                <div>
                  <p className="font-bold text-slate-800 dark:text-slate-100">Tarjeta (débito / crédito)</p>
                  <p className="text-[10px] text-slate-400">{metodosPago.tarjeta.pedidos} con tarjeta + combinados</p>
                </div>
              </div>
              <span className="font-black text-slate-900 dark:text-slate-100">
                {formatearPrecio(metodosPago.totalesConsolidados.tarjeta)}
              </span>
            </button>

            <button
              type="button"
              onClick={abrirEnvios}
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#2c2c2c] hover:border-orange-400 border border-slate-200/70 dark:border-[#3c3c3c] flex items-center justify-between cursor-pointer text-left"
            >
              <div>
                <p className="font-bold text-slate-800 dark:text-slate-100">Envíos a domicilio (cadetes)</p>
                <p className="text-[10px] text-slate-400">
                  {reporte.modalidades.delivery.pedidos} envíos ({reporte.modalidades.delivery.porcentaje}% de las ventas)
                </p>
              </div>
              <span className="font-black text-orange-600 dark:text-orange-400">
                {formatearPrecio(cascadaCaja.totalCostosEnvio)}
              </span>
            </button>

            {(cascadaCaja.consumosAnotadosSueldo > 0 || resumenOperativo.puntosGastadosTotal > 0) && (
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/40 text-[11px] space-y-1">
                {cascadaCaja.consumosAnotadosSueldo > 0 && (
                  <p className="flex justify-between">
                    <span className="text-amber-800 dark:text-amber-300 font-semibold">
                      Comida del equipo (a descontar del sueldo):
                    </span>
                    <strong className="text-amber-900 dark:text-amber-200">
                      {formatearPrecio(cascadaCaja.consumosAnotadosSueldo)}
                    </strong>
                  </p>
                )}
                {resumenOperativo.puntosGastadosTotal > 0 && (
                  <p className="flex justify-between">
                    <span className="text-amber-800 dark:text-amber-300 font-semibold">
                      Puntos usados por clientes:
                    </span>
                    <strong className="text-amber-900 dark:text-amber-200">
                      {resumenOperativo.puntosGastadosTotal} pts
                    </strong>
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Control de Transferencias (Mercado Pago / Banco) */}
      <section
        id="control-transferencias-auditoria"
        className="scroll-mt-32 bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-4 sm:p-5 shadow-sm space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-[#363636] pb-3">
          <div>
            <h2 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <Smartphone size={16} className="text-indigo-500" />
              Control de transferencias (Mercado Pago / Banco)
            </h2>
            <p className="text-[11px] text-slate-400">
              Chequeá si cada pedido por transferencia realmente entró a la cuenta.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold">
              Confirmadas: {formatearPrecio(transferenciasCruce.totalConfirmadas)}
            </span>
            {transferenciasCruce.totalPendientes > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold">
                Sin confirmar: {formatearPrecio(transferenciasCruce.totalPendientes)}
              </span>
            )}
          </div>
        </div>

        {transferenciasCruce.items.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-4">
            No hubo pedidos por transferencia esta noche.
          </p>
        ) : (
          <>
            {/* Móvil: Tarjetas apiladas con Confirmar en 1 toque */}
            <div className="sm:hidden space-y-2">
              {transferenciasCruce.items.map((item) => {
                const estaConfirmada = Boolean(item.pagoConfirmado || confirmadasLocales[item.pedidoId])
                const confirmando = Boolean(confirmandoIds[item.pedidoId])
                const errorItem = errorConfirmacionIds[item.pedidoId]

                return (
                  <div
                    key={`mob_${item.pedidoId}`}
                    className={cn(
                      'rounded-xl border p-3 space-y-2',
                      estaConfirmada
                        ? 'bg-slate-50 dark:bg-[#2a2a2a] border-slate-200/80 dark:border-[#383838]'
                        : 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-200/80 dark:border-rose-900/40'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-black text-slate-900 dark:text-slate-100">
                            {item.cliente}
                          </span>
                          {item.esMixto && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300">
                              Combinado
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono text-slate-500">
                          {item.hora || '—'} · #{item.pedidoId.slice(-4).toUpperCase()}
                        </span>
                      </div>
                      <strong className="text-sm font-black text-slate-900 dark:text-slate-100 shrink-0 tabular-nums">
                        {formatearPrecio(item.montoTransferencia)}
                      </strong>
                    </div>

                    <p className="text-[11px]">
                      {item.notificacionCoincidente ? (
                        <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                          Aviso en celu: {item.notificacionCoincidente.billetera}
                          {item.notificacionCoincidente.remitente
                            ? ` · ${item.notificacionCoincidente.remitente}`
                            : ''}
                        </span>
                      ) : (
                        <span className="text-slate-400">No llegó aviso al celu</span>
                      )}
                    </p>

                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-[#383838]">
                      {estaConfirmada ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 size={13} /> Confirmada ✓
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 dark:text-rose-400">
                          <Clock size={13} /> Sin confirmar
                        </span>
                      )}

                      {!estaConfirmada && esAdmin && onConfirmarTransferencia && (
                        <button
                          type="button"
                          disabled={confirmando}
                          onClick={() => onConfirmarTransferencia(item.pedidoId)}
                          className="min-h-[38px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 active:scale-95 disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition-all print:hidden"
                        >
                          {confirmando ? 'Confirmando...' : 'Confirmar'}
                        </button>
                      )}
                    </div>

                    {errorItem && (
                      <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                        {errorItem}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Desktop: Tabla clásica con botón Confirmar en 1 toque */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-100 dark:border-[#333]">
                  <tr>
                    <th className="py-2 pr-3">Hora / Nº</th>
                    <th className="py-2 pr-3">Cliente</th>
                    <th className="py-2 pr-3">Monto</th>
                    <th className="py-2 pr-3">¿Entró?</th>
                    <th className="py-2">Aviso en el celu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#333]">
                  {transferenciasCruce.items.map((item) => {
                    const estaConfirmada = Boolean(item.pagoConfirmado || confirmadasLocales[item.pedidoId])
                    const confirmando = Boolean(confirmandoIds[item.pedidoId])
                    const errorItem = errorConfirmacionIds[item.pedidoId]

                    return (
                      <tr key={item.pedidoId} className="hover:bg-slate-50/60 dark:hover:bg-[#2b2b2b]">
                        <td className="py-2.5 pr-3 font-mono text-slate-500">
                          {item.hora || '—'} · #{item.pedidoId.slice(-4).toUpperCase()}
                        </td>
                        <td className="py-2.5 pr-3 font-bold text-slate-800 dark:text-slate-100">
                          {item.cliente}
                          {item.esMixto && (
                            <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300">
                              Combinado
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-black text-slate-800 dark:text-slate-100">
                          {formatearPrecio(item.montoTransferencia)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            {estaConfirmada ? (
                              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold">
                                <CheckCircle2 size={13} /> Confirmada ✓
                              </span>
                            ) : (
                              <>
                                <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-bold">
                                  <Clock size={13} /> Sin confirmar
                                </span>
                                {esAdmin && onConfirmarTransferencia && (
                                  <button
                                    type="button"
                                    disabled={confirmando}
                                    onClick={() => onConfirmarTransferencia(item.pedidoId)}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer transition-colors print:hidden"
                                  >
                                    {confirmando ? 'Confirmando...' : 'Confirmar'}
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                          {errorItem && (
                            <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                              {errorItem}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5">
                          {item.notificacionCoincidente ? (
                            <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                              {item.notificacionCoincidente.billetera}
                              {item.notificacionCoincidente.remitente
                                ? ` · ${item.notificacionCoincidente.remitente}`
                                : ''}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">No llegó aviso al celu</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {transferenciasCruce.notificacionesHuerfanas.length > 0 && (
          <div className="bg-sky-50/70 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-900/40 rounded-xl p-3 space-y-1.5">
            <p className="text-[11px] font-black text-sky-800 dark:text-sky-300 flex items-center gap-1.5">
              <AlertCircle size={13} />
              Plata que llegó al celu sin pedido vinculado ({transferenciasCruce.notificacionesHuerfanas.length})
            </p>
            <p className="text-[11px] text-sky-700 dark:text-sky-400">
              Revisá si corresponde a un pedido que quedó cargado como efectivo.
            </p>
            <div className="flex flex-wrap gap-2 pt-0.5">
              {transferenciasCruce.notificacionesHuerfanas.map((n) => (
                <span
                  key={n.id}
                  className="text-[11px] bg-white dark:bg-[#222] border border-sky-200 dark:border-sky-800/50 px-2.5 py-1 rounded-lg font-semibold text-slate-700 dark:text-slate-200"
                >
                  {formatearPrecio(n.monto)} · {n.billetera}
                  {n.remitente ? ` (${n.remitente})` : ''}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
