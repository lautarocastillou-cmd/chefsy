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
import {
  etiquetaMetodoPago,
  etiquetaTipoCortesia,
  type PedidoAuditado,
  type ProductoAuditado,
} from '@/lib/auditoria-noche'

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

function textoUnidades(n: number): string {
  return n === 1 ? '1 unidad' : `${n} unidades`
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
            Buscar un producto, cliente o pedido
          </h2>
          <p className="text-[11px] text-slate-400">
            Escribí un producto (ej: coca), nombre de cliente, teléfono, nro. de pedido, cadete o monto para ver todo el detalle.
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
            <X size={12} /> Borrar búsqueda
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
          placeholder="Ej: coca, hamburguesa, Juan, 15000 o número de pedido..."
          className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-[#1e1e1e] border border-slate-200 dark:border-[#3c3c3c] rounded-xl text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-emerald-500/40"
        />
      </div>

      {/* Chips de productos coincidentes */}
      {q && productosCoincidentes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase text-slate-400 mr-1">
            Tocá un producto para ver su detalle ({productosCoincidentes.length}):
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
                  ({p.unidades === 1 ? '1 vendida' : `${p.unidades} vendidas`})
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
                  Salió en <strong>{productoFicha.comandasCount === 1 ? '1 pedido' : `${productoFicha.comandasCount} pedidos`}</strong> · Es el {productoFicha.participacionFacturacionPct}% de la plata vendida
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="text-right">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">Cantidad vendida</span>
                <span className="text-lg font-black text-emerald-600 dark:text-emerald-400">
                  {textoUnidades(productoFicha.unidades)}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">Total vendido</span>
                <span className="text-lg font-black text-slate-900 dark:text-slate-100">
                  {formatearPrecio(productoFicha.facturacion)}
                </span>
              </div>
            </div>
          </div>

          {/* ¿Cómo lo pagaron? */}
          <div>
            <p className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              ¿Cómo lo pagaron los clientes?
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
              <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-2.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                  <Banknote size={12} /> Efectivo
                </span>
                <p className="font-black text-slate-800 dark:text-slate-100 mt-1">
                  {textoUnidades(productoFicha.porMetodoPago.efectivo.unidades)}
                </p>
                <p className="text-[10px] text-slate-400">{formatearPrecio(productoFicha.porMetodoPago.efectivo.monto)}</p>
              </div>

              <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-2.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                  <Smartphone size={12} /> Transferencia
                </span>
                <p className="font-black text-slate-800 dark:text-slate-100 mt-1">
                  {textoUnidades(productoFicha.porMetodoPago.transferencia.unidades)}
                </p>
                <p className="text-[10px] text-slate-400">{formatearPrecio(productoFicha.porMetodoPago.transferencia.monto)}</p>
              </div>

              <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-2.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-600 dark:text-sky-400">
                  <CreditCard size={12} /> Tarjeta
                </span>
                <p className="font-black text-slate-800 dark:text-slate-100 mt-1">
                  {textoUnidades(productoFicha.porMetodoPago.tarjeta.unidades)}
                </p>
                <p className="text-[10px] text-slate-400">{formatearPrecio(productoFicha.porMetodoPago.tarjeta.monto)}</p>
              </div>

              <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-2.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-purple-600 dark:text-purple-400">
                  <Layers size={12} /> Pago combinado
                </span>
                <p className="font-black text-slate-800 dark:text-slate-100 mt-1">
                  {textoUnidades(productoFicha.porMetodoPago.mixto.unidades)}
                </p>
                <p className="text-[10px] text-slate-400">{formatearPrecio(productoFicha.porMetodoPago.mixto.monto)}</p>
              </div>

              <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-2.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                  <Gift size={12} /> Puntos o sin definir
                </span>
                <p className="font-black text-slate-800 dark:text-slate-100 mt-1">
                  {textoUnidades(
                    productoFicha.porMetodoPago.puntos.unidades + productoFicha.porMetodoPago.sinEspecificar.unidades
                  )}
                </p>
                <p className="text-[10px] text-slate-400">
                  {formatearPrecio(
                    productoFicha.porMetodoPago.puntos.monto + productoFicha.porMetodoPago.sinEspecificar.monto
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* ¿Cómo salió del local? + Empleados, cancelados y stock */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-3 space-y-2">
              <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                ¿Cómo salió del local?
              </p>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <Bike size={13} className="text-blue-500" /> Delivery (envío)
                </span>
                <strong>
                  {textoUnidades(productoFicha.porModalidad.delivery.unidades)} ({formatearPrecio(productoFicha.porModalidad.delivery.monto)})
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <Store size={13} className="text-amber-500" /> Retira en el local
                </span>
                <strong>
                  {textoUnidades(productoFicha.porModalidad.retiro.unidades)} ({formatearPrecio(productoFicha.porModalidad.retiro.monto)})
                </strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <UtensilsCrossed size={13} className="text-purple-500" /> Comió en el local
                </span>
                <strong>
                  {textoUnidades(productoFicha.porModalidad.consumo_local.unidades)} ({formatearPrecio(productoFicha.porModalidad.consumo_local.monto)})
                </strong>
              </div>
            </div>

            <div className="bg-white dark:bg-[#262626] border border-slate-200/80 dark:border-[#383838] rounded-xl p-3 space-y-2">
              <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                Empleados, cortesías, cancelados y stock
              </p>

              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <Coffee size={13} className="text-amber-500" /> Consumo de empleados
                </span>
                {productoFicha.consumoPersonal.unidades > 0 ? (
                  <strong className="text-amber-600 dark:text-amber-400 text-right">
                    {textoUnidades(productoFicha.consumoPersonal.unidades)} (
                    {productoFicha.consumoPersonal.registros
                      .map((r) => `${r.persona} · ${r.tipo_pago === 'pagado' ? 'pagó en caja' : 'anotado a sueldo'}`)
                      .join(', ')}
                    )
                  </strong>
                ) : (
                  <span className="text-slate-400">0 unidades</span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <Gift size={13} className="text-purple-500" /> Cortesías e invitaciones
                </span>
                {productoFicha.cortesias.unidades > 0 ? (
                  <strong className="text-purple-600 dark:text-purple-400 text-right">
                    {textoUnidades(productoFicha.cortesias.unidades)} (
                    {Array.from(
                      new Set(productoFicha.cortesias.registros.map((r) => etiquetaTipoCortesia(r.tipo)))
                    ).join(' · ')}
                    {productoFicha.cortesias.valorEstimado > 0
                      ? ` · aprox. ${formatearPrecio(productoFicha.cortesias.valorEstimado)} · no suma en caja`
                      : ''}
                    )
                  </strong>
                ) : (
                  <span className="text-slate-400">0 unidades</span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <AlertTriangle size={13} className="text-rose-500" /> En pedidos cancelados
                </span>
                {productoFicha.cancelados.unidades > 0 ? (
                  <strong className="text-rose-600 dark:text-rose-400 text-right">
                    {textoUnidades(productoFicha.cancelados.unidades)} ({formatearPrecio(productoFicha.cancelados.monto)} · no suma arriba)
                  </strong>
                ) : (
                  <span className="text-slate-400">0 unidades</span>
                )}
              </div>

              <div className="space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <Boxes size={13} className="text-emerald-500" /> Stock descontado
                  </span>
                  {productoFicha.kardex.tieneReceta ? (
                    <strong className="text-right">
                      Se descontaron {productoFicha.kardex.unidadesDescontadas} unid.
                      {productoFicha.kardex.diferenciaVsVentas > 0 && (
                        <span className="text-amber-600 dark:text-amber-400 ml-1">
                          (Se descontaron {productoFicha.kardex.diferenciaVsVentas} de más)
                        </span>
                      )}
                      {productoFicha.kardex.diferenciaVsVentas < 0 && (
                        <span className="text-amber-600 dark:text-amber-400 ml-1">
                          (Faltaron descontar {Math.abs(productoFicha.kardex.diferenciaVsVentas)})
                        </span>
                      )}
                    </strong>
                  ) : (
                    <span className="text-slate-400">Sin receta cargada (no descuenta stock)</span>
                  )}
                </div>
                {productoFicha.kardex.tieneReceta && (
                  <p className="text-[10px] text-slate-400">
                    Compara lo descontado en stock contra (vendidas + consumo de empleados + cortesías con stock).
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Lista de pedidos donde salió este producto */}
          <div className="space-y-2">
            <div>
              <p className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Pedidos donde salió &quot;{productoFicha.nombre}&quot; ({pedidosDeLaFicha.length})
              </p>
              <p className="text-[11px] text-slate-400">
                Tocá un pedido para ver todo lo que pidió
              </p>
            </div>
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
                          {ped.hora} · Pedido #{ped.id.slice(-4).toUpperCase()}
                        </span>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#333] text-slate-600 dark:text-slate-300">
                          {etiquetaMetodoPago(ped.metodoPago)}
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
                              <strong>{pr.cantidad}×</strong> {pr.nombreOriginal}
                            </span>
                            <span>{formatearPrecio(pr.subtotal)}</span>
                          </div>
                        ))}
                        {ped.metodoPago === 'mixto' && (
                          <p className="text-[10px] text-purple-600 dark:text-purple-300 font-semibold pt-1">
                            Pagó combinado: Efectivo {formatearPrecio(ped.desglosePago.efectivo)} · Transferencia{' '}
                            {formatearPrecio(ped.desglosePago.transferencia)} · Tarjeta{' '}
                            {formatearPrecio(ped.desglosePago.tarjeta)}
                          </p>
                        )}
                        {ped.observaciones && (
                          <p className="text-[10px] text-amber-700 dark:text-amber-300">Nota: {ped.observaciones}</p>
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

      {/* Resultados de texto si no es un producto */}
      {q && !productoFicha && (
        <div className="space-y-2">
          <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
            {pedidosCoincidentesTexto.length === 1
              ? `1 pedido encontrado para "${busqueda}"`
              : `${pedidosCoincidentesTexto.length} pedidos encontrados para "${busqueda}"`}
          </p>
          {pedidosCoincidentesTexto.length === 0 ? (
            <p className="text-xs text-slate-400 py-3">
              No encontramos ningún producto ni pedido con &quot;{busqueda}&quot;. Probá con otra palabra.
            </p>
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
                        {ped.hora} · Pedido #{ped.id.slice(-4).toUpperCase()}
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white dark:bg-[#222] border border-slate-200 dark:border-[#444]">
                        {etiquetaMetodoPago(ped.metodoPago)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {ped.productosNormalizados.map((pr) => `${pr.cantidad}× ${pr.nombre}`).join(', ')}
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
