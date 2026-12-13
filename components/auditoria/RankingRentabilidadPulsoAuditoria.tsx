'use client'

import {formatearMinutos} from '@/lib/tiempo'
import React, { useMemo, useState } from 'react'
import {
  Award,
  TrendingUp,
  PieChart,
  Clock,
  DollarSign,
  ArrowUpDown,
} from 'lucide-react'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts'
import { formatearPrecio, cn } from '@/lib/utils'
import type { ProductoAuditado, ReporteAuditoriaNoche } from '@/lib/auditoria-noche'

interface PropsRankingPulso {
  reporte: ReporteAuditoriaNoche
  onAuditarProducto: (id: string) => void
}

function resumirPagosProducto(p: ProductoAuditado): string {
  const partes: string[] = []
  if (p.porMetodoPago.efectivo.unidades > 0) partes.push(`${p.porMetodoPago.efectivo.unidades} Efectivo`)
  if (p.porMetodoPago.transferencia.unidades > 0) partes.push(`${p.porMetodoPago.transferencia.unidades} Transf.`)
  if (p.porMetodoPago.tarjeta.unidades > 0) partes.push(`${p.porMetodoPago.tarjeta.unidades} Tarjeta`)
  if (p.porMetodoPago.mixto.unidades > 0) partes.push(`${p.porMetodoPago.mixto.unidades} Combinado`)
  if (p.porMetodoPago.puntos.unidades > 0) partes.push(`${p.porMetodoPago.puntos.unidades} Puntos`)
  if (p.porMetodoPago.sinEspecificar.unidades > 0) partes.push(`${p.porMetodoPago.sinEspecificar.unidades} Sin def.`)
  return partes.join(' · ') || '—'
}

export default function RankingRentabilidadPulsoAuditoria({
  reporte,
  onAuditarProducto,
}: PropsRankingPulso) {
  const [ordenProd, setOrdenProd] = useState<'facturacion' | 'unidades' | 'ganancia'>('unidades')

  const productosVendidos = useMemo(() => {
    const lista = reporte.productos.filter((p) => p.unidades > 0)
    return [...lista].sort((a, b) => {
      if (ordenProd === 'unidades') return b.unidades - a.unidades || b.facturacion - a.facturacion
      if (ordenProd === 'ganancia') return b.rentabilidad.gananciaEstimada - a.rentabilidad.gananciaEstimada
      return b.facturacion - a.facturacion || b.unidades - a.unidades
    })
  }, [reporte.productos, ordenProd])

  const { rankingTopUnidades, rankingTopFacturacion, categorias, rentabilidadResumen, pulsoHorario, slaResumen } =
    reporte

  return (
    <div className="space-y-5">
      {/* Destacados #1 Cantidad y #1 Plata */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-amber-500 text-white shrink-0">
              <Award size={20} />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-400">
                El producto más pedido (cantidad)
              </span>
              <p className="text-base font-black text-slate-900 dark:text-slate-100 truncate">
                {rankingTopUnidades ? rankingTopUnidades.nombre : 'Todavía sin ventas'}
              </p>
              {rankingTopUnidades && (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  <strong>
                    {rankingTopUnidades.unidades === 1
                      ? '1 unidad'
                      : `${rankingTopUnidades.unidades} unidades`}
                  </strong>{' '}
                  ({rankingTopUnidades.participacionUnidadesPct}% de todo lo vendido) ·{' '}
                  {formatearPrecio(rankingTopUnidades.facturacion)}
                </p>
              )}
            </div>
          </div>
          {rankingTopUnidades && (
            <button
              type="button"
              onClick={() => onAuditarProducto(rankingTopUnidades.id)}
              className="shrink-0 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-white dark:bg-[#222] border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-100 cursor-pointer print:hidden"
            >
              Ver detalle
            </button>
          )}
        </div>

        <div className="bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-emerald-600 text-white shrink-0">
              <TrendingUp size={20} />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                El producto que más plata dejó ($)
              </span>
              <p className="text-base font-black text-slate-900 dark:text-slate-100 truncate">
                {rankingTopFacturacion ? rankingTopFacturacion.nombre : 'Todavía sin ventas'}
              </p>
              {rankingTopFacturacion && (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  <strong>{formatearPrecio(rankingTopFacturacion.facturacion)}</strong> (
                  {rankingTopFacturacion.participacionFacturacionPct}% de la plata vendida) ·{' '}
                  {rankingTopFacturacion.unidades === 1
                    ? '1 unidad'
                    : `${rankingTopFacturacion.unidades} unidades`}
                </p>
              )}
            </div>
          </div>
          {rankingTopFacturacion && (
            <button
              type="button"
              onClick={() => onAuditarProducto(rankingTopFacturacion.id)}
              className="shrink-0 px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-white dark:bg-[#222] border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer print:hidden"
            >
              Ver detalle
            </button>
          )}
        </div>
      </div>

      {/* Tabla completa de productos vendidos */}
      <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-[#363636] pb-3">
          <div>
            <h2 className="text-sm font-black text-slate-800 dark:text-slate-100">
              Qué se vendió en la noche ({productosVendidos.length} productos)
            </h2>
            <p className="text-[11px] text-slate-400">
              Tocá un producto para ver cómo lo pagaron, si fue delivery o local, consumo de empleados y stock.
            </p>
          </div>
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#2f2f2f] p-1 rounded-xl text-[11px] font-bold print:hidden">
            {([
              { id: 'unidades', label: 'Más pedidos' },
              { id: 'facturacion', label: 'Más plata ($)' },
              { id: 'ganancia', label: 'Más ganancia' },
            ] as const).map((op) => (
              <button
                key={op.id}
                type="button"
                onClick={() => setOrdenProd(op.id)}
                className={cn(
                  'px-2.5 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1',
                  ordenProd === op.id
                    ? 'bg-white dark:bg-[#3f3f3f] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                )}
              >
                <ArrowUpDown size={11} />
                {op.label}
              </button>
            ))}
          </div>
        </div>

        {productosVendidos.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-6">
            Todavía no se vendió ningún producto esta noche.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-100 dark:border-[#333]">
                <tr>
                  <th className="py-2 pr-3">#</th>
                  <th className="py-2 pr-3">Producto</th>
                  <th className="py-2 pr-3">Categoría</th>
                  <th className="py-2 pr-3 text-right">Vendidos</th>
                  <th className="py-2 pr-3 text-right">Total vendido</th>
                  <th className="py-2 pr-3">Cómo se pagó</th>
                  <th className="py-2 text-right">Ganancia aprox.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#333]">
                {productosVendidos.map((p, idx) => (
                  <tr
                    key={p.id}
                    onClick={() => onAuditarProducto(p.id)}
                    className="hover:bg-emerald-50/50 dark:hover:bg-emerald-950/20 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 pr-3 font-mono text-slate-400">{idx + 1}</td>
                    <td className="py-2.5 pr-3 font-bold text-slate-800 dark:text-slate-100">
                      {p.nombre}
                      {p.consumoPersonal.unidades > 0 && (
                        <span className="ml-1.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                          (+{p.consumoPersonal.unidades} empleados)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-500">{p.categoria}</td>
                    <td className="py-2.5 pr-3 text-right font-black text-emerald-600 dark:text-emerald-400">
                      {p.unidades}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-black text-slate-900 dark:text-slate-100">
                      {formatearPrecio(p.facturacion)}
                    </td>
                    <td className="py-2.5 pr-3 text-[11px] text-slate-600 dark:text-slate-300">
                      {resumirPagosProducto(p)}
                    </td>
                    <td className="py-2.5 text-right font-bold">
                      {p.rentabilidad.tieneCosto ? (
                        <span className="text-emerald-600 dark:text-emerald-400">
                          {formatearPrecio(p.rentabilidad.gananciaEstimada)} ({p.rentabilidad.margenPct}%)
                        </span>
                      ) : (
                        <span className="text-slate-400 font-normal">Sin costo cargado</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Ventas por categoría + Ganancia aproximada + Ventas por hora */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 space-y-4">
          <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3">
            <div>
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <PieChart size={16} className="text-indigo-500" />
                Ventas por categoría
              </h3>
              <p className="text-[11px] text-slate-400">
                Cuánta plata y cuántas unidades trajo cada rubro
              </p>
            </div>
            {categorias.length === 0 ? (
              <p className="text-xs text-slate-400">Todavía no hay ventas para mostrar.</p>
            ) : (
              <div className="space-y-2.5">
                {categorias.map((c) => (
                  <div key={c.categoria} className="space-y-1 text-xs">
                    <div className="flex justify-between font-semibold">
                      <span className="text-slate-700 dark:text-slate-200">
                        {c.categoria}{' '}
                        <span className="text-slate-400">
                          ({c.unidades === 1 ? '1 unidad' : `${c.unidades} unidades`})
                        </span>
                      </span>
                      <span className="font-black text-slate-900 dark:text-slate-100">
                        {formatearPrecio(c.facturacion)} · {c.porcentajeFacturacion}%
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 dark:bg-[#333] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-indigo-500 rounded-full"
                        style={{ width: `${Math.min(100, c.porcentajeFacturacion)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <DollarSign size={16} className="text-emerald-500" />
                Ganancia aproximada de la comida
              </h3>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-[#333] text-slate-600 dark:text-slate-300">
                En {rentabilidadResumen.productosConCosto} de {rentabilidadResumen.totalProductosVendidos} productos con costo ({rentabilidadResumen.coberturaPct}%)
              </span>
            </div>
            {rentabilidadResumen.productosConCosto === 0 ? (
              <p className="text-xs text-slate-400">
                Para ver cuánto te deja la comida, cargá cuánto te sale hacer cada plato en Productos.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                  <div className="bg-slate-50 dark:bg-[#2c2c2c] p-2.5 rounded-xl">
                    <span className="text-[10px] text-slate-400 block">Costo de mercadería</span>
                    <strong className="text-rose-600 dark:text-rose-400">
                      {formatearPrecio(rentabilidadResumen.costoMercaderiaTotal)}
                    </strong>
                  </div>
                  <div className="bg-slate-50 dark:bg-[#2c2c2c] p-2.5 rounded-xl">
                    <span className="text-[10px] text-slate-400 block">Ganancia sobre comida</span>
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {formatearPrecio(rentabilidadResumen.gananciaBrutaEstimada)}
                    </strong>
                  </div>
                  <div className="bg-slate-50 dark:bg-[#2c2c2c] p-2.5 rounded-xl">
                    <span className="text-[10px] text-slate-400 block">% que te queda libre</span>
                    <strong className="text-slate-800 dark:text-slate-100">
                      {rentabilidadResumen.margenPromedioPct}%
                    </strong>
                  </div>
                </div>
                <p className="text-[10px] text-slate-400 leading-snug">
                  Total vendido menos costo de mercadería (no descuenta sueldos, alquiler ni gastos fijos).
                </p>
              </>
            )}
          </section>
        </div>

        {/* Ventas por hora y demoras */}
        <section className="lg:col-span-7 bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Clock size={16} className="text-amber-500" />
                Ventas por hora y demoras
              </h3>
              <p className="text-[11px] text-slate-400">
                Cuánta plata entró cada hora y cuánto tardó en promedio cada pedido.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {slaResumen.promCocinaMin !== null && (
                <span className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 font-bold">
                  Prom. cocina: {formatearMinutos(slaResumen.promCocinaMin)}
                </span>
              )}
              {slaResumen.promDeliveryMin !== null && (
                <span className="px-2 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/30 text-blue-800 dark:text-blue-300 font-bold">
                  Prom. envío: {formatearMinutos(slaResumen.promDeliveryMin)}
                </span>
              )}
              {slaResumen.promTotalMin !== null && (
                <span
                  className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 font-bold"
                  title="Desde que entra el pedido hasta que se entrega"
                >
                  Prom. total: {formatearMinutos(slaResumen.promTotalMin)}
                </span>
              )}
            </div>
          </div>

          {pulsoHorario.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-10">
              Todavía no hay pedidos para mostrar por hora.
            </p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={pulsoHorario} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                  <XAxis dataKey="etiqueta" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `$${Math.round(Number(v) / 1000)}k`} />
                  <Tooltip
                    formatter={(value: any, name: any) =>
                      name === 'facturacion'
                        ? [formatearPrecio(Number(value) || 0), 'Plata vendida']
                        : [value, 'Pedidos']
                    }
                  />
                  <Bar dataKey="facturacion" fill="#10b981" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
