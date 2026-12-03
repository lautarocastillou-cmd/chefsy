'use client'

import React, { useState } from 'react'
import {
  Bike,
  Coffee,
  ArrowDownCircle,
  ArrowUpCircle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import { etiquetaMetodoPago, type ReporteAuditoriaNoche } from '@/lib/auditoria-noche'

interface PropsCadetesPersonalGastos {
  reporte: ReporteAuditoriaNoche
}

export default function CadetesPersonalGastosAuditoria({
  reporte,
}: PropsCadetesPersonalGastos) {
  const [cadeteExpandido, setCadeteExpandido] = useState<string | null>(null)
  const { cadetes, consumosPersonal, movimientosCaja, pedidos } = reporte

  const pedidosMap = new Map(pedidos.map((p) => [p.id, p]))

  return (
    <div className="space-y-5">
      {/* Cuentas con los Cadetes */}
      <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-[#363636] pb-3">
          <div>
            <h2 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <Bike size={16} className="text-orange-500" />
              Cadetes del turno (viajes, cobros y su pago)
            </h2>
            <p className="text-[11px] text-slate-400">
              Mirá cuánto efectivo trajo cada cadete de sus viajes y cuánto corresponde pagarle por trabajar esta noche.
            </p>
          </div>
          <span className="text-xs font-black text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/30 px-2.5 py-1 rounded-lg">
            Total a pagar a cadetes: {formatearPrecio(reporte.cascadaCaja.totalLiquidacionCadetes)}
          </span>
        </div>

        {cadetes.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-4">
            No hubo envíos ni extras de cadetes esta noche.
          </p>
        ) : (
          <div className="space-y-3">
            {cadetes.map((c) => {
              const abierto = cadeteExpandido === c.id
              return (
                <div
                  key={c.id}
                  className="bg-slate-50 dark:bg-[#2c2c2c] border border-slate-200/70 dark:border-[#3a3a3a] rounded-xl p-3.5 space-y-2.5"
                >
                  <button
                    type="button"
                    onClick={() => setCadeteExpandido(abierto ? null : c.id)}
                    className="w-full flex flex-col md:flex-row md:items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-black text-slate-800 dark:text-slate-100">{c.nombre}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 dark:bg-[#3f3f3f] text-slate-700 dark:text-slate-200">
                          {c.cantidadViajes === 1 ? '1 viaje' : `${c.cantidadViajes} viajes`}
                        </span>
                        <span
                          className={cn(
                            'text-[10px] font-bold px-2 py-0.5 rounded',
                            c.origenFondos === 'caja_efectivo'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : c.origenFondos === 'transferencia'
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                              : 'bg-slate-200 text-slate-600 dark:bg-[#3f3f3f] dark:text-slate-300'
                          )}
                        >
                          {c.origenFondos === 'caja_efectivo'
                            ? 'Se paga desde la caja (efectivo)'
                            : c.origenFondos === 'transferencia'
                            ? 'Se paga por transferencia'
                            : 'Se paga aparte (no sale de caja)'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Efectivo que trajo de viajes:{' '}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {formatearPrecio(c.efectivoCobradoClientes)}
                        </strong>{' '}
                        · Pedidos por transferencia: {formatearPrecio(c.transferenciaClientes)} · Tarjeta:{' '}
                        {formatearPrecio(c.tarjetaClientes)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Detalle de su pago: Envíos {formatearPrecio(c.recaudadoViajes)}
                        {c.base > 0 ? ` + Fijo del turno ${formatearPrecio(c.base)}` : ''}
                        {c.totalExtras > 0 ? ` + Extras ${formatearPrecio(c.totalExtras)}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center justify-between md:justify-end gap-3 shrink-0 border-t md:border-t-0 pt-2 md:pt-0 border-slate-200 dark:border-[#3d3d3d]">
                      <div className="md:text-right">
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">
                          {c.id === 'sin_asignar'
                            ? 'Envíos sin cadete'
                            : reporte.meta.estadoTurno === 'en_vivo'
                            ? 'A pagarle al cierre'
                            : 'Pago del turno'}
                        </span>
                        <span
                          className={cn(
                            'text-base font-black',
                            c.id === 'sin_asignar'
                              ? 'text-slate-600 dark:text-slate-300'
                              : 'text-orange-600 dark:text-orange-400'
                          )}
                        >
                          {formatearPrecio(c.totalLiquidacion)}
                        </span>
                        <span className="text-[10px] text-slate-400 block">
                          {c.id === 'sin_asignar'
                            ? 'Asigná un cadete al pedido para sumarlo a su cuenta.'
                            : c.origenFondos === 'caja_efectivo'
                            ? 'Sale de la caja (el efectivo de viajes ya entra aparte)'
                            : c.origenFondos === 'transferencia'
                            ? 'Se paga por transferencia (no sale de caja)'
                            : 'Se paga aparte (no sale de caja)'}
                        </span>
                      </div>
                      {abierto ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </div>
                  </button>

                  {abierto && (
                    <div className="pt-2.5 border-t border-slate-200 dark:border-[#3a3a3a] space-y-2 text-xs">
                      {c.extras.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {c.extras.map((ext) => (
                            <span
                              key={ext.id}
                              className="text-[11px] px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50"
                            >
                              Extra: +{formatearPrecio(ext.monto)} ({ext.motivo})
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="space-y-1">
                        {c.pedidoIds.map((pid) => {
                          const ped = pedidosMap.get(pid)
                          if (!ped) return null
                          const metodoLower = (ped.metodoPago || '').toLowerCase()
                          const trajoEfectivo = metodoLower === 'efectivo' || metodoLower === 'mixto'
                          return (
                            <div
                              key={pid}
                              className="bg-white dark:bg-[#222] rounded-lg px-2.5 py-1.5 flex items-center justify-between text-[11px]"
                            >
                              <span className="truncate">
                                <strong>{ped.hora}</strong> · {ped.cliente} ({ped.direccion || 'Sin dirección'}) ·{' '}
                                <span
                                  className={cn(
                                    'font-bold',
                                    trajoEfectivo && 'text-emerald-600 dark:text-emerald-400'
                                  )}
                                >
                                  {etiquetaMetodoPago(ped.metodoPago)}
                                </span>
                              </span>
                              <span className="font-black shrink-0 ml-2">
                                {formatearPrecio(ped.total)}{' '}
                                <span className="text-orange-500 font-normal">(envío {formatearPrecio(ped.costoEnvio || 0)})</span>
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Consumos de Empleados y Gastos/Retiros de Caja */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-100 dark:border-[#363636] pb-2.5">
            <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <Coffee size={16} className="text-amber-500" />
              Lo que consumieron los empleados
            </h3>
            <div className="flex items-center gap-2 text-[11px] font-bold">
              <span className="text-emerald-600 dark:text-emerald-400">
                Pagaron en caja: +{formatearPrecio(consumosPersonal.totalPagados)}
              </span>
              <span className="text-amber-600 dark:text-amber-400">
                A descontar del sueldo: {formatearPrecio(consumosPersonal.totalAnotados)}
              </span>
            </div>
          </div>

          {consumosPersonal.pagados.length === 0 && consumosPersonal.anotados.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-4">
              Ningún empleado anotó consumos esta noche.
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {[...consumosPersonal.pagados, ...consumosPersonal.anotados].map((c) => (
                <div
                  key={c.id}
                  className="bg-slate-50 dark:bg-[#2c2c2c] rounded-xl p-2.5 flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-bold text-slate-800 dark:text-slate-100">{c.persona_nombre}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {c.cantidad}× {c.producto_nombre}
                    </p>
                  </div>
                  <div className="text-right">
                    <span
                      className={cn(
                        'text-[10px] font-bold px-1.5 py-0.5 rounded block mb-0.5',
                        c.tipo_pago === 'pagado'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                      )}
                    >
                      {c.tipo_pago === 'pagado' ? 'Pagó en caja' : 'Descontar del sueldo'}
                    </span>
                    <strong className="text-slate-800 dark:text-slate-100">
                      {formatearPrecio(c.total || c.precio * c.cantidad)}
                    </strong>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#363636] pb-2.5">
            <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <ArrowDownCircle size={16} className="text-rose-500" />
              Gastos, retiros y entradas de caja
            </h3>
            <span className="text-[11px] font-bold text-slate-500">
              {movimientosCaja.length === 1 ? '1 movimiento' : `${movimientosCaja.length} movimientos`}
            </span>
          </div>

          {movimientosCaja.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-4">
              No hubo gastos, retiros ni entradas extras de plata.
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {movimientosCaja.map((m) => {
                const esIng = m.tipo === 'ingreso'
                const etiquetaTipo =
                  m.tipo === 'ingreso' ? 'Ingreso' : m.tipo === 'retiro_dueno' ? 'Retiro del dueño' : 'Gasto'
                const etiquetaOrigen =
                  m.origen_fondos === 'caja_efectivo'
                    ? 'Efectivo de caja'
                    : m.origen_fondos === 'transferencia'
                    ? 'Transferencia'
                    : 'Plata aparte (no toca caja)'

                return (
                  <div
                    key={m.id}
                    className="bg-slate-50 dark:bg-[#2c2c2c] rounded-xl p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {esIng ? (
                        <ArrowUpCircle size={15} className="text-emerald-500 shrink-0" />
                      ) : (
                        <ArrowDownCircle size={15} className="text-rose-500 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{m.concepto}</p>
                        <p className="text-[10px] text-slate-400">
                          {etiquetaTipo} · {m.categoria} · {etiquetaOrigen}
                          {m.creado_por ? ` · ${m.creado_por}` : ''}
                        </p>
                      </div>
                    </div>
                    <strong className={cn('shrink-0', esIng ? 'text-emerald-600' : 'text-rose-600')}>
                      {esIng ? '+' : '-'}
                      {formatearPrecio(m.monto)}
                    </strong>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
