'use client'

import React, { useMemo, useState } from 'react'
import {
  Search,
  Package,
  X,
  Banknote,
  Smartphone,
  CreditCard,
  Layers,
  Gift,
  Bike,
  Store,
  UtensilsCrossed,
  Coffee,
  AlertTriangle,
  Boxes,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import type { PedidoAuditado, ProductoAuditado } from '@/lib/auditoria-noche'

interface PropsBuscadorYFicha {
  productos: ProductoAuditado[]
  pedidos: PedidoAuditado[]
  productoSeleccionadoId: string | null
  onSeleccionarProducto: (id: string | null) => void
  busqueda: string
  onCambiarBusqueda: (valor: string) => void
}

function normalizar(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

export default function BuscadorYFichaProductoAuditoria({
  productos,
  pedidos,
  productoSeleccionadoId,
  onSeleccionarProducto,
  busqueda,
  onCambiarBusqueda,
}: PropsBuscadorYFicha) {
  const [pedidoExpandido, setPedidoExpandido] = useState<string | null>(null)
  const q = normalizar(busqueda)

  const productosCoincidentes = useMemo(() => {
    if (!q) return []
    return productos.filter(
      (p) =>
        normalizar(p.nombre).includes(q) ||
        normalizar(p.categoria).includes(q)
    )
  }, [productos, q])

  const pedidosCoincidentesTexto = useMemo(() => {
    if (!q) return []
    return pedidos.filter((p) => {
      if (normalizar(p.cliente || '').includes(q)) return true
      if (normalizar(p.telefono || '').includes(q)) return true
      if (normalizar(p.id).includes(q)) return true
      if (normalizar(p.cadete_nombre || '').includes(q)) return true
      if (normalizar(p.observaciones || '').includes(q)) return true
      if (String(p.total).includes(q)) return true
      return p.productosNormalizados.some((pr) => normalizar(pr.nombre).includes(q))
    })
  }, [pedidos, q])

  // Ficha activa: producto elegido explícitamente o primer producto coincidente cuando la búsqueda apunta a productos
  const productoFicha = useMemo(() => {
    if (productoSeleccionadoId) {
      return productos.find((p) => p.id === productoSeleccionadoId) || null
    }
    if (q && productosCoincidentes.length > 0) {
      return productosCoincidentes[0]
    }
    return null
  }, [productoSeleccionadoId, productos, q, productosCoincidentes])

  const pedidosDeLaFicha = useMemo(() => {
    if (!productoFicha) return []
    const setIds = new Set([...productoFicha.pedidoIds, ...productoFicha.cancelados.pedidoIds])
    return pedidos.filter((p) => setIds.has(p.id))
  }, [productoFicha, pedidos])

  return (
    <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <Search size={16} className="text-emerald-500" />
            Buscador Total de la Noche & Auditoría por Producto
          </h2>
          <p className="text-[11px] text-slate-400">
            Buscá &quot;coca&quot;, un cliente, teléfono, #ID, cadete o monto para ver en qué se vendió cada unidad
          </p>
        </div>

        {(busqueda || productoSeleccionadoId) && (
          <button
            type="button"
            onClick={() => {
              onCambiarBusqueda('')
              onSeleccionarProducto(null)
            }}
            className="self-start sm:self-auto px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-[#333] text-slate-600 dark:text-slate-300 hover:bg-slate-200 flex items-center gap-1 cursor-pointer print:hidden"
          >
            <X size={12} /> Limpiar búsqueda
          </button>
        )}
      </div>

      {/* Input buscador */}
      <div className="relative">
        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={busqueda}
          onChange={(e) => {
            onCambiarBusqueda(e.target.value)
            if (productoSeleccionadoId) onSeleccionarProducto(null)
          }}
          placeholder="Ej: coca, burger, juan, 15000, #A4F1..."
          className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-[#1e1e1e] border border-slate-200 dark:border-[#3c3c3c] rounded-xl text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-emerald-500/40"
        />
      </div>

      {/* Chips de productos coincidentes si hay más de 1 */}
      {q && productosCoincidentes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase text-slate-400 mr-1">
            Productos encontrados ({productosCoincidentes.length}):
          </span>
          {productosCoincidentes.slice(0, 12).map((p) => {
            const activo = productoFicha?.id === p.id
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSeleccionarProducto(p.id)}
                className={cn(
                  'px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5',
                  activo
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 dark:bg-[#2d2d2d] border-slate-200 dark:border-[#404040] text-slate-700 dark:text-slate-200 hover:border-emerald-400'
                )}
              >
                <span>{p.nombre}</span>
                <span className={cn('text-[10px]', activo ? 'text-emerald-100' : 'text-slate-400')}>
                  ({p.unidades} u.)
                </span>
              </button>
            )
          })}
        </div>
      )}

      {/* Ficha completa del producto */}
      {productoFicha && (
        <div className="bg-slate-50 dark:bg-[#1f1f1f] border border-emerald-200/80 dark:border-emerald-900/50 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 dark:border-[#333] pb-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <Package size={20} />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-black text-slate-900 dark:text-slate-100">
                    {productoFicha.nombre}
                  </h3>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-[#333] text-slate-600 dark:text-slate-300">
                    {productoFicha.categoria}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Presente en <strong>{productoFicha.comandasCount}</strong> pedidos · {productoFicha.participacionFacturacionPct}% de la facturación
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="text-right">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">Unidades Vendidas</span>
                <span className="text-lg font-black text-emerald-600 dark:text-emerald-400">
                  {productoFicha.unidades} u.
                </span>
              </div>
              <div className="text-right">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">Recaudación</span>
                <span className="text-lg font-black text-slate-900 dark:text-slate-100">
                  {formatearPrecio(productoFicha.facturacion)}
                </span>
              </div>
            </div>
          </div>

          {/* ¿En qué se pagó? */}
          <div>
            <p className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              ¿En qué método de pago se vendió?
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
              <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-2.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                  <Banknote size={12} /> Efectivo
                </span>
                <p className="font-black text-slate-800 dark:text-slate-100 mt-1">
                  {productoFicha.porMetodoPago.efectivo.unidades} u.
                </p>
                <p className="text-[10px] text-slate-400">{formatearPrecio(productoFicha.porMetodoPago.efectivo.monto)}</p>
              </div>

              <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-2.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                  <Smartphone size={12} /> Transferencia
                </span>
                <p className="font-black text-slate-800 dark:text-slate-100 mt-1">
                  {productoFicha.porMetodoPago.transferencia.unidades} u.
                </p>
                <p className="text-[10px] text-slate-400">{formatearPrecio(productoFicha.porMetodoPago.transferencia.monto)}</p>
              </div>

              <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-2.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-600 dark:text-sky-400">
                  <CreditCard size={12} /> Tarjeta
                </span>
                <p className="font-black text-slate-800 dark:text-slate-100 mt-1">
                  {productoFicha.porMetodoPago.tarjeta.unidades} u.
                </p>
                <p className="text-[10px] text-slate-400">{formatearPrecio(productoFicha.porMetodoPago.tarjeta.monto)}</p>
              </div>

              <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-2.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-purple-600 dark:text-purple-400">
                  <Layers size={12} /> Mixto
                </span>
                <p className="font-black text-slate-800 dark:text-slate-100 mt-1">
                  {productoFicha.porMetodoPago.mixto.unidades} u.
                </p>
                <p className="text-[10px] text-slate-400">{formatearPrecio(productoFicha.porMetodoPago.mixto.monto)}</p>
              </div>

              <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-2.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                  <Gift size={12} /> Puntos / Otro
                </span>
                <p className="font-black text-slate-800 dark:text-slate-100 mt-1">
                  {productoFicha.porMetodoPago.puntos.unidades + productoFicha.porMetodoPago.sinEspecificar.unidades} u.
                </p>
                <p className="text-[10px] text-slate-400">
                  {formatearPrecio(
                    productoFicha.porMetodoPago.puntos.monto + productoFicha.porMetodoPago.sinEspecificar.monto
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* Canal + Cruce Personal + Cancelados + Stock/Kardex */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-3 space-y-2">
              <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Salida por Canal de Entrega
              </p>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <Bike size={13} className="text-blue-500" /> Delivery
                </span>
                <strong>
                  {productoFicha.porModalidad.delivery.unidades} u. ({formatearPrecio(productoFicha.porModalidad.delivery.monto)})
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <Store size={13} className="text-amber-500" /> Retiro Local
                </span>
                <strong>
                  {productoFicha.porModalidad.retiro.unidades} u. ({formatearPrecio(productoFicha.porModalidad.retiro.monto)})
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <UtensilsCrossed size={13} className="text-purple-500" /> Consumo Salón
                </span>
                <strong>
                  {productoFicha.porModalidad.consumo_local.unidades} u. ({formatearPrecio(productoFicha.porModalidad.consumo_local.monto)})
                </strong>
              </div>
            </div>

            <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-3 space-y-2">
              <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Cruce Personal, Cancelados y Stock
              </p>

              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <Coffee size={13} className="text-amber-500" /> Consumos Personal
                </span>
                {productoFicha.consumoPersonal.unidades > 0 ? (
                  <strong className="text-amber-600 dark:text-amber-400">
                    {productoFicha.consumoPersonal.unidades} u. (
                    {productoFicha.consumoPersonal.registros.map((r) => `${r.persona} · ${r.tipo_pago}`).join(', ')})
                  </strong>
                ) : (
                  <span className="text-slate-400">0 u.</span>
                )}
              </div>

              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <AlertTriangle size={13} className="text-rose-500" /> En Pedidos Cancelados
                </span>
                {productoFicha.cancelados.unidades > 0 ? (
                  <strong className="text-rose-600 dark:text-rose-400">
                    {productoFicha.cancelados.unidades} u. ({formatearPrecio(productoFicha.cancelados.monto)})
                  </strong>
                ) : (
                  <span className="text-slate-400">0 u.</span>
                )}
              </div>

              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <Boxes size={13} className="text-emerald-500" /> Stock / Kardex
                </span>
                {productoFicha.kardex.tieneReceta ? (
                  <strong>
                    Descontó {productoFicha.kardex.unidadesDescontadas} u.
                    {productoFicha.kardex.diferenciaVsVentas !== 0 && (
                      <span className="text-amber-600 dark:text-amber-400 ml-1">
                        (Dif {productoFicha.kardex.diferenciaVsVentas > 0 ? '+' : ''}
                        {productoFicha.kardex.diferenciaVsVentas})
                      </span>
                    )}
                  </strong>
                ) : (
                  <span className="text-slate-400">Sin receta en stock</span>
                )}
              </div>
            </div>
          </div>

          {/* Lista exacta de pedidos donde salió este producto */}
          <div className="space-y-2">
            <p className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Pedidos exactos donde apareció &quot;{productoFicha.nombre}&quot; ({pedidosDeLaFicha.length})
            </p>
            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {pedidosDeLaFicha.map((ped) => {
                const itemMatch = ped.productosNormalizados.filter((pr) => pr.idKey === productoFicha.id)
                const cantEnPed = itemMatch.reduce((acc, pr) => acc + pr.cantidad, 0)
                const abierto = pedidoExpandido === ped.id
                return (
                  <div
                    key={ped.id}
                    className={cn(
                      'bg-white dark:bg-[#262626] border rounded-xl p-2.5 text-xs',
                      ped.estado === 'cancelado'
                        ? 'border-rose-200 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/15'
                        : 'border-slate-200/80 dark:border-[#383838]'
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setPedidoExpandido(abierto ? null : ped.id)}
                      className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <span className="font-black text-emerald-600 dark:text-emerald-400">
                          {cantEnPed}×
                        </span>
                        <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                          {ped.cliente}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {ped.hora} · #{ped.id.slice(-4).toUpperCase()}
                        </span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#333] text-slate-600 dark:text-slate-300 uppercase">
                          {ped.metodoPago}
                        </span>
                        {ped.estado === 'cancelado' && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                            CANCELADO
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-black text-slate-800 dark:text-slate-100">
                          {formatearPrecio(ped.total)}
                        </span>
                        {abierto ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </div>
                    </button>

                    {abierto && (
                      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-[#333] space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                        {ped.productosNormalizados.map((pr, idx) => (
                          <div key={idx} className="flex justify-between">
                            <span>
                              <strong>{pr.cantidad}x</strong> {pr.nombreOriginal}
                            </span>
                            <span>{formatearPrecio(pr.subtotal)}</span>
                          </div>
                        ))}
                        {ped.metodoPago === 'mixto' && (
                          <p className="text-[10px] text-purple-600 dark:text-purple-300 font-semibold pt-1">
                            Pago mixto: Ef {formatearPrecio(ped.desglosePago.efectivo)} · Transf{' '}
                            {formatearPrecio(ped.desglosePago.transferencia)} · Tarj{' '}
                            {formatearPrecio(ped.desglosePago.tarjeta)}
                          </p>
                        )}
                        {ped.observaciones && (
                          <p className="text-[10px] text-amber-700 dark:text-amber-300">Obs: {ped.observaciones}</p>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* Resultados de texto si no es un producto (ej: buscó cliente, cadete o monto) */}
      {q && !productoFicha && (
        <div className="space-y-2">
          <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
            {pedidosCoincidentesTexto.length} pedido(s) coinciden con &quot;{busqueda}&quot;
          </p>
          {pedidosCoincidentesTexto.length === 0 ? (
            <p className="text-xs text-slate-400 py-3">No se encontraron ventas ni productos con ese criterio.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {pedidosCoincidentesTexto.map((ped) => (
                <div
                  key={ped.id}
                  className="bg-slate-50 dark:bg-[#2c2c2c] border border-slate-200/80 dark:border-[#3a3a3a] rounded-xl p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-slate-800 dark:text-slate-100">{ped.cliente}</span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {ped.hora} · #{ped.id.slice(-4).toUpperCase()}
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white dark:bg-[#222] border border-slate-200 dark:border-[#444] uppercase">
                        {ped.metodoPago}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {ped.productosNormalizados.map((pr) => `${pr.cantidad}x ${pr.nombre}`).join(', ')}
                    </p>
                  </div>
                  <span className="font-black text-emerald-600 dark:text-emerald-400 shrink-0">
                    {formatearPrecio(ped.total)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
