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
import type { ReporteAuditoriaNoche } from '@/lib/auditoria-noche'
import type { ConceptoTrazabilidad } from './DrawerTrazabilidadAuditoria'

interface PropsCascadaDinero {
  reporte: ReporteAuditoriaNoche
  onAbrirTrazabilidad: (concepto: ConceptoTrazabilidad) => void
}

export default function CascadaDineroAuditoria({
  reporte,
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
        badge: p.metodoPago === 'mixto' ? `Mixto (de ${formatearPrecio(p.total)})` : 'Efectivo',
        detalle: p.productosNormalizados.map((pr) => `${pr.cantidad}x ${pr.nombre}`).join(', '),
        pedido: p,
      }))
    onAbrirTrazabilidad({
      titulo: 'Efectivo ingresado por ventas',
      subtitulo: 'Pedidos en efectivo puro + parte en efectivo de pagos mixtos',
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
        badge: p.pago_confirmado ? 'Acreditada ✓' : 'Pendiente',
        detalle: p.productosNormalizados.map((pr) => `${pr.cantidad}x ${pr.nombre}`).join(', '),
        pedido: p,
      }))
    onAbrirTrazabilidad({
      titulo: 'Transferencias de la noche',
      subtitulo: 'Transferencias puras + parte transferencia de pagos mixtos',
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
        badge: p.metodoPago === 'mixto' ? 'Mixto' : 'Tarjeta',
        detalle: p.productosNormalizados.map((pr) => `${pr.cantidad}x ${pr.nombre}`).join(', '),
        pedido: p,
      }))
    onAbrirTrazabilidad({
      titulo: 'Pagos con Tarjeta / Débito',
      subtitulo: 'Tarjeta pura + parte tarjeta de pagos mixtos',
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
        badge: p.metodoPago,
        detalle: p.direccion || 'Delivery',
        pedido: p,
      }))
    onAbrirTrazabilidad({
      titulo: 'Costos de envío cobrados en pedidos',
      subtitulo: 'Se restan de la facturación bruta para calcular la venta real del local',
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
        badge: `${c.cantidadViajes} viajes`,
        detalle: `Viajes ${formatearPrecio(c.recaudadoViajes)} + Base ${formatearPrecio(c.base)} + Extras ${formatearPrecio(c.totalExtras)}`,
      }))
    onAbrirTrazabilidad({
      titulo: 'Liquidación a Cadetes pagada desde Caja ($)',
      subtitulo: 'Cadetes configurados como "Sale de Caja Efectivo"',
      montoTotal: cascadaCaja.pagosCadetesCajaEfectivo,
      items,
    })
  }

  const abrirGastosCaja = () => {
    const items = reporte.movimientosCaja
      .filter((m) => m.tipo !== 'ingreso' && m.origen_fondos === 'caja_efectivo')
      .map((m) => ({
        id: m.id,
        titulo: m.concepto,
        monto: Number(m.monto) || 0,
        esNegativo: true,
        badge: m.categoria,
        detalle: `${m.tipo === 'retiro_dueno' ? 'Retiro dueño' : 'Gasto'}${m.creado_por ? ` · Por ${m.creado_por}` : ''}`,
      }))
    onAbrirTrazabilidad({
      titulo: 'Gastos y Retiros sacados de Caja ($)',
      subtitulo: 'Egresos en efectivo registrados en el turno',
      montoTotal: cascadaCaja.egresosCajaEfectivo + cascadaCaja.retirosDuenoCajaEfectivo,
      items,
    })
  }

  const abrirConsumosPagados = () => {
    const items = reporte.consumosPersonal.pagados.map((c) => ({
      id: c.id,
      titulo: c.persona_nombre,
      monto: Number(c.total) || Number(c.precio) * Number(c.cantidad) || 0,
      badge: 'Pagado en el acto',
      detalle: `${c.cantidad}x ${c.producto_nombre}`,
    }))
    onAbrirTrazabilidad({
      titulo: 'Consumos del Personal Pagados en Caja',
      subtitulo: 'Dinero que entró a la caja física por consumos del equipo',
      montoTotal: cascadaCaja.consumosPagadosActo,
      items,
    })
  }

  const deltaMismoDia = comparativa.promedioMismoDia?.deltaPct

  return (
    <div className="space-y-5">
      {/* 4 KPIs de Cabecera */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* KPI 1: Facturación Neta */}
        <div className="bg-gradient-to-br from-chefsy-800 to-chefsy-600 rounded-2xl p-4 text-white shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-chefsy-100">
              Total Generado Local
            </span>
            <DollarSign size={16} className="text-chefsy-100" />
          </div>
          <p className="text-2xl font-black">{formatearPrecio(cascadaCaja.totalGeneradoNoche)}</p>
          <p className="text-[11px] text-chefsy-100">
            Bruto {formatearPrecio(cascadaCaja.facturacionBruta)} − Envíos {formatearPrecio(cascadaCaja.totalCostosEnvio)}
          </p>
          {deltaMismoDia !== null && deltaMismoDia !== undefined && comparativa.promedioMismoDia && (
            <div className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/15">
              {deltaMismoDia >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
              <span>
                {deltaMismoDia >= 0 ? '+' : ''}
                {deltaMismoDia}% vs prom. {comparativa.promedioMismoDia.muestras} {comparativa.promedioMismoDia.diaNombre}s
              </span>
            </div>
          )}
        </div>

        {/* KPI 2: Efectivo en Caja */}
        <div className="bg-white dark:bg-[#252525] border border-emerald-200/80 dark:border-emerald-900/50 rounded-2xl p-4 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Debe Haber en Caja ($)
            </span>
            <Banknote size={16} className="text-emerald-500" />
          </div>
          <p className="text-2xl font-black text-emerald-700 dark:text-emerald-300">
            {formatearPrecio(cascadaCaja.efectivoEsperadoEnCaja)}
          </p>
          {cascadaCaja.efectivoContado !== null ? (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">
                Contado: <strong className="text-slate-800 dark:text-slate-200">{formatearPrecio(cascadaCaja.efectivoContado)}</strong>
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
                  ? 'Exacto $0'
                  : `${(cascadaCaja.diferenciaEfectivo || 0) > 0 ? '+' : ''}${formatearPrecio(cascadaCaja.diferenciaEfectivo || 0)}`}
              </span>
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">Sin arqueo físico cargado todavía</p>
          )}
        </div>

        {/* KPI 3: Bancos / Digital */}
        <div className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-4 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Transferencia + Tarjeta
            </span>
            <Smartphone size={16} className="text-indigo-500" />
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-slate-100">
            {formatearPrecio(
              metodosPago.totalesConsolidados.transferencia + metodosPago.totalesConsolidados.tarjeta
            )}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Transf: <strong>{formatearPrecio(metodosPago.totalesConsolidados.transferencia)}</strong> · Tarj:{' '}
            <strong>{formatearPrecio(metodosPago.totalesConsolidados.tarjeta)}</strong>
          </p>
        </div>

        {/* KPI 4: Pedidos & Ticket */}
        <div className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-4 shadow-sm space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Pedidos & Ticket Promedio
            </span>
            <Receipt size={16} className="text-amber-500" />
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-slate-100">
            {resumenOperativo.totalPedidosValidos} pedidos
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Ticket prom: <strong>{formatearPrecio(resumenOperativo.ticketPromedio)}</strong> · Cancelados:{' '}
            <strong className={resumenOperativo.pedidosCancelados > 0 ? 'text-rose-500' : ''}>
              {resumenOperativo.pedidosCancelados}
            </strong>
          </p>
        </div>
      </div>

      {/* Cascada Paso a Paso + Desglose de Bolsillos */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Columna izquierda: Ecuación exacta de Caja */}
        <section className="lg:col-span-7 bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#363636] pb-2.5">
            <div>
              <h2 className="text-sm font-black text-slate-800 dark:text-slate-100">
                ¿Cuánto tiene que haber en caja? — Cascada Exacta
              </h2>
              <p className="text-[11px] text-slate-400">
                Hacé click en cualquier fila con flecha para ver los pedidos o movimientos exactos
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-[#333] text-xs">
            <div className="py-2.5 flex items-center justify-between">
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                (+) Caja Inicial (Cambio del turno)
              </span>
              <span className="font-bold text-slate-800 dark:text-slate-100">
                {formatearPrecio(cascadaCaja.cajaInicial)}
              </span>
            </div>

            <button
              type="button"
              onClick={abrirEfectivoVentas}
              className="w-full py-2.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-[#2d2d2d] rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer text-left"
            >
              <span className="font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                (+) Efectivo de Ventas
                {cascadaCaja.efectivoMixtos > 0 && (
                  <span className="text-[10px] font-medium text-slate-400">
                    (incluye {formatearPrecio(cascadaCaja.efectivoMixtos)} de mixtos)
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
                (+) Consumos Personal Pagados en Caja
                <ChevronRight size={13} className="text-slate-400" />
              </span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400">
                +{formatearPrecio(cascadaCaja.consumosPagadosActo)}
              </span>
            </button>

            {cascadaCaja.ingresosCajaEfectivo > 0 && (
              <div className="py-2.5 flex items-center justify-between">
                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                  (+) Ingresos Manuales / Refuerzo de Cambio
                </span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  +{formatearPrecio(cascadaCaja.ingresosCajaEfectivo)}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={abrirCadetesCaja}
              className="w-full py-2.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-[#2d2d2d] rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer text-left"
            >
              <span className="font-semibold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
                (−) Liquidación a Cadetes pagada de Caja ($)
                <ChevronRight size={13} className="text-slate-400" />
              </span>
              <span className="font-bold text-rose-600 dark:text-rose-400">
                −{formatearPrecio(cascadaCaja.pagosCadetesCajaEfectivo)}
              </span>
            </button>

            <button
              type="button"
              onClick={abrirGastosCaja}
              className="w-full py-2.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-[#2d2d2d] rounded-lg px-1.5 -mx-1.5 transition-colors cursor-pointer text-left"
            >
              <span className="font-semibold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
                (−) Gastos y Retiros sacados de Caja ($)
                <ChevronRight size={13} className="text-slate-400" />
              </span>
              <span className="font-bold text-rose-600 dark:text-rose-400">
                −{formatearPrecio(cascadaCaja.egresosCajaEfectivo + cascadaCaja.retirosDuenoCajaEfectivo)}
              </span>
            </button>

            <div className="pt-3 mt-1 flex items-center justify-between bg-emerald-50 dark:bg-emerald-950/30 p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/50">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-900 dark:text-emerald-200">
                (=) Efectivo Teórico Esperado en Caja
              </span>
              <span className="text-lg font-black text-emerald-800 dark:text-emerald-300">
                {formatearPrecio(cascadaCaja.efectivoEsperadoEnCaja)}
              </span>
            </div>
          </div>

          {cascadaCaja.notasCajero && (
            <div className="bg-slate-50 dark:bg-[#2b2b2b] border border-slate-200 dark:border-[#3d3d3d] rounded-xl p-3 text-xs">
              <span className="font-black text-slate-600 dark:text-slate-300 uppercase text-[10px] block mb-0.5">
                Nota del cajero al cerrar:
              </span>
              <p className="text-slate-700 dark:text-slate-200">{cascadaCaja.notasCajero}</p>
            </div>
          )}

          {Object.values(cascadaCaja.detalleBilletes || {}).some((v) => Number(v) > 0) && (
            <div className="flex flex-wrap gap-1.5 pt-1">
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
          )}
        </section>

        {/* Columna derecha: ¿De qué es cada plata? (todos los bolsillos) */}
        <section className="lg:col-span-5 bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3">
          <div className="border-b border-slate-100 dark:border-[#363636] pb-2.5">
            <h2 className="text-sm font-black text-slate-800 dark:text-slate-100">
              ¿De qué es cada plata? (Por Bolsillo)
            </h2>
            <p className="text-[11px] text-slate-400">
              Incluye desglose proporcional de pagos mixtos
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
                    {metodosPago.efectivo.pedidos} puros + {metodosPago.mixto.pedidos} mixtos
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
                    {metodosPago.transferencia.confirmadas} acreditadas · {metodosPago.transferencia.pendientes} pendientes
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
                  <p className="font-bold text-slate-800 dark:text-slate-100">Tarjeta / Débito</p>
                  <p className="text-[10px] text-slate-400">{metodosPago.tarjeta.pedidos} pedidos + mixtos</p>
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
                <p className="font-bold text-slate-800 dark:text-slate-100">Envíos Delivery (Cadetería)</p>
                <p className="text-[10px] text-slate-400">
                  {reporte.modalidades.delivery.pedidos} deliveries ({reporte.modalidades.delivery.porcentaje}% de ventas)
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
                    <span className="text-amber-800 dark:text-amber-300 font-semibold">Consumos anotados a sueldo:</span>
                    <strong className="text-amber-900 dark:text-amber-200">{formatearPrecio(cascadaCaja.consumosAnotadosSueldo)}</strong>
                  </p>
                )}
                {resumenOperativo.puntosGastadosTotal > 0 && (
                  <p className="flex justify-between">
                    <span className="text-amber-800 dark:text-amber-300 font-semibold">Puntos canjeados:</span>
                    <strong className="text-amber-900 dark:text-amber-200">{resumenOperativo.puntosGastadosTotal} pts</strong>
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Cruce de Transferencias vs Notificaciones MP/Banco */}
      <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-[#363636] pb-3">
          <div>
            <h2 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <Smartphone size={16} className="text-indigo-500" />
              Cruce de Transferencias vs Mercado Pago / Banco
            </h2>
            <p className="text-[11px] text-slate-400">
              Compara los pedidos por transferencia contra las notificaciones reales captadas esa noche
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold">
              Confirmadas: {formatearPrecio(transferenciasCruce.totalConfirmadas)}
            </span>
            {transferenciasCruce.totalPendientes > 0 && (
              <span className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold">
                Pendientes: {formatearPrecio(transferenciasCruce.totalPendientes)}
              </span>
            )}
          </div>
        </div>

        {transferenciasCruce.items.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-4">
            No hubo pedidos abonados por transferencia en esta noche.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-100 dark:border-[#333]">
                <tr>
                  <th className="py-2 pr-3">Hora / Pedido</th>
                  <th className="py-2 pr-3">Cliente</th>
                  <th className="py-2 pr-3">Monto Transf.</th>
                  <th className="py-2 pr-3">Estado</th>
                  <th className="py-2">Cruce con Billetera / MP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#333]">
                {transferenciasCruce.items.map((item) => (
                  <tr key={item.pedidoId} className="hover:bg-slate-50/60 dark:hover:bg-[#2b2b2b]">
                    <td className="py-2.5 pr-3 font-mono text-slate-500">
                      {item.hora || '—'} · #{item.pedidoId.slice(-4).toUpperCase()}
                    </td>
                    <td className="py-2.5 pr-3 font-bold text-slate-800 dark:text-slate-100">
                      {item.cliente}
                      {item.esMixto && (
                        <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300">
                          Mixto
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-black text-slate-800 dark:text-slate-100">
                      {formatearPrecio(item.montoTransferencia)}
                    </td>
                    <td className="py-2.5 pr-3">
                      {item.pagoConfirmado ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold">
                          <CheckCircle2 size={13} /> Acreditada
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-bold">
                          <Clock size={13} /> Pendiente
                        </span>
                      )}
                    </td>
                    <td className="py-2.5">
                      {item.notificacionCoincidente ? (
                        <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                          {item.notificacionCoincidente.billetera}
                          {item.notificacionCoincidente.remitente ? ` · ${item.notificacionCoincidente.remitente}` : ''}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">Sin aviso automático</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {transferenciasCruce.notificacionesHuerfanas.length > 0 && (
          <div className="bg-sky-50/70 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-900/40 rounded-xl p-3 space-y-1.5">
            <p className="text-[11px] font-black text-sky-800 dark:text-sky-300 flex items-center gap-1.5">
              <AlertCircle size={13} />
              Transferencias recibidas en el celular sin pedido vinculado ({transferenciasCruce.notificacionesHuerfanas.length})
            </p>
            <div className="flex flex-wrap gap-2">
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
