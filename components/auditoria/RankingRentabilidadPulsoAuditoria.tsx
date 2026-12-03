'use client'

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
import type { ReporteAuditoriaNoche } from '@/lib/auditoria-noche'

interface PropsRankingPulso {
  reporte: ReporteAuditoriaNoche
  onAuditarProducto: (id: string) => void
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
      {/* Destacados #1 Unidades y #1 Facturación */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-amber-500 text-white shrink-0">
              <Award size={20} />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Producto Más Vendido (Unidades)
              </span>
              <p className="text-base font-black text-slate-900 dark:text-slate-100 truncate">
                {rankingTopUnidades ? rankingTopUnidades.nombre : 'Sin ventas'}
              </p>
              {rankingTopUnidades && (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  <strong>{rankingTopUnidades.unidades} u.</strong> ({rankingTopUnidades.participacionUnidadesPct}% del volumen) ·{' '}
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
              Auditar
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
                Producto #1 en Facturación ($)
              </span>
              <p className="text-base font-black text-slate-900 dark:text-slate-100 truncate">
                {rankingTopFacturacion ? rankingTopFacturacion.nombre : 'Sin ventas'}
              </p>
              {rankingTopFacturacion && (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  <strong>{formatearPrecio(rankingTopFacturacion.facturacion)}</strong> (
                  {rankingTopFacturacion.participacionFacturacionPct}% de ventas) · {rankingTopFacturacion.unidades} u.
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
              Auditar
            </button>
          )}
        </div>
      </div>

      {/* Tabla completa de productos vendidos */}
      <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-[#363636] pb-3">
          <div>
            <h2 className="text-sm font-black text-slate-800 dark:text-slate-100">
              Todos los Productos Vendidos en la Noche ({productosVendidos.length})
            </h2>
            <p className="text-[11px] text-slate-400">
              Tocá cualquier producto para abrir su ficha detallada de pagos, canales, personal y stock
            </p>
          </div>
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#2f2f2f] p-1 rounded-xl text-[11px] font-bold print:hidden">
            {([
              { id: 'unidades', label: 'Por Unidades' },
              { id: 'facturacion', label: 'Por Plata ($)' },
              { id: 'ganancia', label: 'Por Ganancia' },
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
          <p className="text-xs text-slate-400 text-center py-6">Sin productos vendidos en esta noche.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-100 dark:border-[#333]">
                <tr>
                  <th className="py-2 pr-3">#</th>
                  <th className="py-2 pr-3">Producto</th>
                  <th className="py-2 pr-3">Categoría</th>
                  <th className="py-2 pr-3 text-right">Unid.</th>
                  <th className="py-2 pr-3 text-right">Facturación</th>
                  <th className="py-2 pr-3 text-right">Ef / Tr / Tj / Mx</th>
                  <th className="py-2 text-right">Ganancia Est.</th>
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
                          (+{p.consumoPersonal.unidades} pers.)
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
                    <td className="py-2.5 pr-3 text-right font-mono text-[11px] text-slate-500">
                      {p.porMetodoPago.efectivo.unidades}/{p.porMetodoPago.transferencia.unidades}/
                      {p.porMetodoPago.tarjeta.unidades}/{p.porMetodoPago.mixto.unidades}
                    </td>
                    <td className="py-2.5 text-right font-bold">
                      {p.rentabilidad.tieneCosto ? (
                        <span className="text-emerald-600 dark:text-emerald-400">
                          {formatearPrecio(p.rentabilidad.gananciaEstimada)} ({p.rentabilidad.margenPct}%)
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Mix por Categoría + Rentabilidad + Pulso Horario */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Categorías y Rentabilidad */}
        <div className="lg:col-span-5 space-y-4">
          <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3">
            <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <PieChart size={16} className="text-indigo-500" />
              Mix por Categoría
            </h3>
            {categorias.length === 0 ? (
              <p className="text-xs text-slate-400">Sin datos</p>
            ) : (
              <div className="space-y-2.5">
                {categorias.map((c) => (
                  <div key={c.categoria} className="space-y-1 text-xs">
                    <div className="flex justify-between font-semibold">
                      <span className="text-slate-700 dark:text-slate-200">
                        {c.categoria} <span className="text-slate-400">({c.unidades} u.)</span>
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
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <DollarSign size={16} className="text-emerald-500" />
                Rentabilidad Estimada
              </h3>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-[#333] text-slate-600 dark:text-slate-300">
                {rentabilidadResumen.productosConCosto}/{rentabilidadResumen.totalProductosVendidos} con costo ({rentabilidadResumen.coberturaPct}%)
              </span>
            </div>
            {rentabilidadResumen.productosConCosto === 0 ? (
              <p className="text-xs text-slate-400">
                Cargá costos de insumos en Productos / Métricas para calcular margen bruto de la noche.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                <div className="bg-slate-50 dark:bg-[#2c2c2c] p-2.5 rounded-xl">
                  <span className="text-[10px] text-slate-400 block">Costo Insumos</span>
                  <strong className="text-rose-600 dark:text-rose-400">
                    {formatearPrecio(rentabilidadResumen.costoMercaderiaTotal)}
                  </strong>
                </div>
                <div className="bg-slate-50 dark:bg-[#2c2c2c] p-2.5 rounded-xl">
                  <span className="text-[10px] text-slate-400 block">Ganancia Bruta</span>
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {formatearPrecio(rentabilidadResumen.gananciaBrutaEstimada)}
                  </strong>
                </div>
                <div className="bg-slate-50 dark:bg-[#2c2c2c] p-2.5 rounded-xl">
                  <span className="text-[10px] text-slate-400 block">Margen</span>
                  <strong className="text-slate-800 dark:text-slate-100">
                    {rentabilidadResumen.margenPromedioPct}%
                  </strong>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Pulso Horario y Velocidad */}
        <section className="lg:col-span-7 bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Clock size={16} className="text-amber-500" />
                Pulso Horario & Tiempos de la Noche
              </h3>
              <p className="text-[11px] text-slate-400">
                Facturación y pedidos franja por franja + velocidad operativa real
              </p>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              {slaResumen.promCocinaMin !== null && (
                <span className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 font-bold">
                  Cocina: {slaResumen.promCocinaMin} min
                </span>
              )}
              {slaResumen.promDeliveryMin !== null && (
                <span className="px-2 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/30 text-blue-800 dark:text-blue-300 font-bold">
                  Envío: {slaResumen.promDeliveryMin} min
                </span>
              )}
              {slaResumen.promTotalMin !== null && (
                <span className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 font-bold">
                  Total: {slaResumen.promTotalMin} min
                </span>
              )}
            </div>
          </div>

          {pulsoHorario.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-10">Sin datos horarios para graficar.</p>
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
                        ? [formatearPrecio(Number(value) || 0), 'Facturación']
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
