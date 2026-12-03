'use client'

import React, { useMemo, useState } from 'react'
import {
  ClipboardList,
  ChevronDown,
  ChevronUp,
  Clock,
  Bike,
  Store,
  UtensilsCrossed,
  X,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import { etiquetaMetodoPago, type PedidoAuditado } from '@/lib/auditoria-noche'

interface PropsExploradorVentas {
  pedidos: PedidoAuditado[]
  filtroPedidoIds: string[] | null
  filtroEtiqueta: string | null
  onLimpiarFiltroIds: () => void
}

export default function ExploradorVentasAuditoria({
  pedidos,
  filtroPedidoIds,
  filtroEtiqueta,
  onLimpiarFiltroIds,
}: PropsExploradorVentas) {
  const [metodoFiltro, setMetodoFiltro] = useState<string>('todos')
  const [modalidadFiltro, setModalidadFiltro] = useState<string>('todas')
  const [cadeteFiltro, setCadeteFiltro] = useState<string>('todos')
  const [estadoFiltro, setEstadoFiltro] = useState<'validos' | 'cancelados' | 'todos'>('todos')
  const [orden, setOrden] = useState<'recientes' | 'antiguos' | 'mayor_monto' | 'menor_monto'>('recientes')
  const [expandidoId, setExpandidoId] = useState<string | null>(null)

  const cadetesDisponibles = useMemo(() => {
    const map = new Map<string, string>()
    pedidos.forEach((p) => {
      if (p.tipoEntrega === 'delivery') {
        const key = p.cadete_id || p.cadete_nombre || 'sin_asignar'
        const nom = p.cadete_nombre || (p.cadete_id ? p.cadete_id : 'Sin cadete asignado')
        if (!map.has(key)) map.set(key, nom)
      }
    })
    return Array.from(map.entries())
  }, [pedidos])

  const pedidosFiltrados = useMemo(() => {
    let lista = [...pedidos]

    if (filtroPedidoIds && filtroPedidoIds.length > 0) {
      const setIds = new Set(filtroPedidoIds)
      lista = lista.filter((p) => setIds.has(p.id))
    }

    if (estadoFiltro === 'validos') lista = lista.filter((p) => p.estado !== 'cancelado')
    else if (estadoFiltro === 'cancelados') lista = lista.filter((p) => p.estado === 'cancelado')

    if (metodoFiltro !== 'todos') {
      lista = lista.filter((p) => (p.metodoPago || 'sin_especificar').toLowerCase() === metodoFiltro)
    }

    if (modalidadFiltro !== 'todas') {
      lista = lista.filter((p) => p.tipoEntrega === modalidadFiltro)
    }

    if (cadeteFiltro !== 'todos') {
      lista = lista.filter((p) => {
        const key = p.cadete_id || p.cadete_nombre || 'sin_asignar'
        return key === cadeteFiltro
      })
    }

    lista.sort((a, b) => {
      if (orden === 'mayor_monto') return (Number(b.total) || 0) - (Number(a.total) || 0)
      if (orden === 'menor_monto') return (Number(a.total) || 0) - (Number(b.total) || 0)
      const ta = new Date(a.created_at || 0).getTime() || 0
      const tb = new Date(b.created_at || 0).getTime() || 0
      return orden === 'recientes' ? tb - ta : ta - tb
    })

    return lista
  }, [pedidos, filtroPedidoIds, estadoFiltro, metodoFiltro, modalidadFiltro, cadeteFiltro, orden])

  const totalFiltrado = useMemo(() => {
    return pedidosFiltrados
      .filter((p) => p.estado !== 'cancelado')
      .reduce((acc, p) => acc + (Number(p.total) || 0), 0)
  }, [pedidosFiltrados])

  return (
    <section
      id="explorador-ventas-auditoria"
      className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-[#363636] pb-3">
        <div>
          <h2 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <ClipboardList size={16} className="text-emerald-500" />
            Todos los pedidos de la noche ({pedidosFiltrados.length})
          </h2>
          <p className="text-[11px] text-slate-400">
            Total de estos pedidos (sin cancelados): <strong className="text-slate-700 dark:text-slate-200">{formatearPrecio(totalFiltrado)}</strong> · Tocá un pedido para ver qué pidió y cuánto tardó
          </p>
        </div>

        {filtroPedidoIds && (
          <button
            type="button"
            onClick={onLimpiarFiltroIds}
            className="self-start sm:self-auto px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60 flex items-center gap-1.5 cursor-pointer print:hidden"
          >
            <span>Mostrando aviso: {filtroEtiqueta || 'Activo'} (quitar)</span>
            <X size={13} />
          </button>
        )}
      </div>

      {/* Filtros combinables */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 print:hidden">
        <select
          value={metodoFiltro}
          onChange={(e) => setMetodoFiltro(e.target.value)}
          className="bg-slate-50 dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none"
        >
          <option value="todos">Forma de pago: Todas</option>
          <option value="efectivo">Efectivo</option>
          <option value="transferencia">Transferencia</option>
          <option value="tarjeta">Tarjeta</option>
          <option value="mixto">Pago combinado</option>
          <option value="puntos">Puntos</option>
          <option value="sin_especificar">Sin definir</option>
        </select>

        <select
          value={modalidadFiltro}
          onChange={(e) => setModalidadFiltro(e.target.value)}
          className="bg-slate-50 dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none"
        >
          <option value="todas">Entrega: Todas</option>
          <option value="delivery">Delivery (envío)</option>
          <option value="retiro">Retira en el local</option>
          <option value="consumo_local">Comió en el local</option>
        </select>

        <select
          value={cadeteFiltro}
          onChange={(e) => setCadeteFiltro(e.target.value)}
          className="bg-slate-50 dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none"
        >
          <option value="todos">Cadete: Todos</option>
          {cadetesDisponibles.map(([id, nom]) => (
            <option key={id} value={id}>
              {nom}
            </option>
          ))}
        </select>

        <select
          value={estadoFiltro}
          onChange={(e) => setEstadoFiltro(e.target.value as any)}
          className="bg-slate-50 dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none"
        >
          <option value="todos">Estado: Todos (con cancelados)</option>
          <option value="validos">Solo pedidos concretados</option>
          <option value="cancelados">Solo cancelados</option>
        </select>

        <select
          value={orden}
          onChange={(e) => setOrden(e.target.value as any)}
          className="col-span-2 sm:col-span-1 bg-slate-50 dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none"
        >
          <option value="recientes">Orden: Más nuevos primero</option>
          <option value="antiguos">Orden: Más viejos primero</option>
          <option value="mayor_monto">Orden: Más caros primero</option>
          <option value="menor_monto">Orden: Más baratos primero</option>
        </select>
      </div>

      {/* Listado */}
      {pedidosFiltrados.length === 0 ? (
        <p className="text-xs text-slate-400 text-center py-6">
          No hay pedidos con estos filtros. Probá cambiar alguno.
        </p>
      ) : (
        <div className="space-y-2">
          {pedidosFiltrados.map((p) => {
            const abierto = expandidoId === p.id
            const esCancelado = p.estado === 'cancelado'
            return (
              <div
                key={p.id}
                className={cn(
                  'rounded-xl border transition-all',
                  esCancelado
                    ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-200 dark:border-rose-900/50'
                    : 'bg-slate-50/70 dark:bg-[#2a2a2a] border-slate-200/70 dark:border-[#383838]'
                )}
              >
                <button
                  type="button"
                  onClick={() => setExpandidoId(abierto ? null : p.id)}
                  className="w-full p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-black text-slate-900 dark:text-slate-100">
                        {p.cliente}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        Pedido #{p.id.slice(-4).toUpperCase()}
                      </span>
                      <span className="text-[10px] text-slate-500 inline-flex items-center gap-1">
                        <Clock size={10} /> {p.hora || '—'}
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#444] text-slate-700 dark:text-slate-300">
                        {etiquetaMetodoPago(p.metodoPago)}
                      </span>
                      {p.metodoPago === 'transferencia' && (
                        <span
                          className={cn(
                            'text-[10px] font-bold px-1.5 py-0.5 rounded inline-flex items-center gap-0.5',
                            p.pago_confirmado
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                          )}
                        >
                          {p.pago_confirmado ? <CheckCircle2 size={10} /> : <AlertTriangle size={10} />}
                          {p.pago_confirmado ? 'Plata recibida' : 'Falta confirmar'}
                        </span>
                      )}
                      {esCancelado && (
                        <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-500 text-white">
                          {p.canceladoPostCocina ? 'CANCELADO (YA EN COCINA)' : 'CANCELADO'}
                        </span>
                      )}
                    </div>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {p.productosNormalizados.map((pr) => `${pr.cantidad}× ${pr.nombre}`).join(', ')}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                    <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                      {p.tipoEntrega === 'delivery' ? (
                        <>
                          <Bike size={12} className="text-blue-500" /> {p.cadete_nombre || 'Sin cadete asignado'}
                        </>
                      ) : p.tipoEntrega === 'retiro' ? (
                        <>
                          <Store size={12} className="text-amber-500" /> Retira en local
                        </>
                      ) : (
                        <>
                          <UtensilsCrossed size={12} className="text-purple-500" /> En salón
                        </>
                      )}
                    </span>
                    <span className={cn('text-sm font-black', esCancelado ? 'text-rose-600 line-through' : 'text-slate-900 dark:text-slate-100')}>
                      {formatearPrecio(p.total)}
                    </span>
                    {abierto ? <ChevronUp size={15} className="text-slate-400" /> : <ChevronDown size={15} className="text-slate-400" />}
                  </div>
                </button>

                {abierto && (
                  <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-200/70 dark:border-[#363636] text-xs space-y-2">
                    <div className="bg-white dark:bg-[#1e1e1e] rounded-xl p-3 border border-slate-200/70 dark:border-[#333] space-y-1">
                      {p.productosNormalizados.map((pr, idx) => (
                        <div key={idx} className="flex justify-between text-[11px]">
                          <span className="text-slate-700 dark:text-slate-200">
                            <strong className="text-emerald-600 dark:text-emerald-400">{pr.cantidad}×</strong> {pr.nombreOriginal}
                          </span>
                          <span className="font-mono text-slate-500">{formatearPrecio(pr.subtotal)}</span>
                        </div>
                      ))}
                      {(p.costoEnvio || 0) > 0 && (
                        <div className="flex justify-between text-[11px] pt-1 border-t border-slate-100 dark:border-[#333] text-orange-600 dark:text-orange-400">
                          <span>Costo de envío</span>
                          <span className="font-mono">{formatearPrecio(p.costoEnvio || 0)}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                      {p.telefono && <span>Teléfono: {p.telefono}</span>}
                      {p.direccion && <span>Dirección: {p.direccion}</span>}
                      {p.tiempoCocinaMin !== null && <span>Tardó en cocina: {p.tiempoCocinaMin} min</span>}
                      {p.tiempoDeliveryMin !== null && <span>Tardó el cadete: {p.tiempoDeliveryMin} min</span>}
                      {p.tiempoTotalMin !== null && <span>Demora total: {p.tiempoTotalMin} min</span>}
                    </div>

                    {p.canceladoPostCocina && (
                      <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/30 px-2.5 py-1.5 rounded-lg">
                        Se canceló cuando ya se estaba preparando en cocina.
                      </p>
                    )}

                    {p.metodoPago === 'mixto' && (
                      <div className="text-[11px] font-bold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/30 px-2.5 py-1.5 rounded-lg">
                        Pago combinado: Efectivo {formatearPrecio(p.desglosePago.efectivo)} · Transferencia{' '}
                        {formatearPrecio(p.desglosePago.transferencia)} · Tarjeta {formatearPrecio(p.desglosePago.tarjeta)}
                        {p.desglosePago.descuadrado && ' (⚠ La suma de los pagos no da igual al total del pedido)'}
                      </div>
                    )}

                    {p.observaciones && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1.5 rounded-lg">
                        Nota del pedido: {p.observaciones}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
