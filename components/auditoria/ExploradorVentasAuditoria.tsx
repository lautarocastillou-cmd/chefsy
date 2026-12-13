'use client'

import ListaPorVentana from '@/components/ui/ListaPorVentana'
import {formatearMinutos} from '@/lib/tiempo'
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
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import { etiquetaMetodoPago, type PedidoAuditado } from '@/lib/auditoria-noche'

interface PropsExploradorVentas {
  pedidos: PedidoAuditado[]
  filtroPedidoIds: string[] | null
  filtroEtiqueta: string | null
  esAdmin?: boolean
  confirmandoIds?: Record<string, boolean>
  confirmadasLocales?: Record<string, boolean>
  errorConfirmacionIds?: Record<string, string>
  onConfirmarTransferencia?: (pedidoId: string) => Promise<boolean>
  onLimpiarFiltroIds: () => void
}

function normTexto(s?: string | null): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

function soloDigitos(s?: string | null): string {
  return (s || '').replace(/\D/g, '')
}

const ETIQUETAS_ESTADO_PEDIDO: Record<string, string> = {
  nuevo: 'Nuevo',
  pendiente: 'Nuevo',
  en_cocina: 'En cocina',
  listo: 'Listo',
  en_camino: 'En camino',
  entregado: 'Entregado',
}

export default function ExploradorVentasAuditoria({
  pedidos,
  filtroPedidoIds,
  filtroEtiqueta,
  esAdmin = false,
  confirmandoIds = {},
  confirmadasLocales = {},
  errorConfirmacionIds = {},
  onConfirmarTransferencia,
  onLimpiarFiltroIds,
}: PropsExploradorVentas) {
  const [busqueda, setBusqueda] = useState('')
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false)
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

  const activosCount = useMemo(
    () =>
      [
        metodoFiltro !== 'todos',
        modalidadFiltro !== 'todas',
        cadeteFiltro !== 'todos',
        estadoFiltro !== 'todos',
      ].filter(Boolean).length,
    [metodoFiltro, modalidadFiltro, cadeteFiltro, estadoFiltro]
  )

  const hayBusquedaOFiltros = activosCount > 0 || busqueda.trim().length > 0 || Boolean(filtroPedidoIds)

  const limpiarTodo = () => {
    setBusqueda('')
    setMetodoFiltro('todos')
    setModalidadFiltro('todas')
    setCadeteFiltro('todos')
    setEstadoFiltro('todos')
    if (filtroPedidoIds) onLimpiarFiltroIds()
  }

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

    const tokens = busqueda.trim().split(/\s+/).filter(Boolean)
    if (tokens.length > 0) {
      lista = lista.filter((p) => {
        const idCorto = p.id.slice(-4).toLowerCase()
        const textos = [
          p.cliente,
          p.direccion,
          p.telefono,
          p.cadete_nombre,
          p.cadete_id,
          p.observaciones,
          p.id,
          idCorto,
          `#${idCorto}`,
          etiquetaMetodoPago(p.metodoPago),
          p.hora,
          ...p.productosNormalizados.flatMap((pr) => [pr.nombre, pr.nombreOriginal]),
        ]
          .filter(Boolean)
          .map((s) => normTexto(s))

        const telDigitos = soloDigitos(p.telefono)
        const montosStr = [
          p.total,
          p.montoEfectivo,
          p.montoTransferencia,
          p.montoTarjeta,
        ]
          .map((n) => Number(n) || 0)
          .filter((n) => n > 0)
          .map((n) => String(Math.round(n)))

        return tokens.every((tk) => {
          const tNorm = normTexto(tk)
          const tSinNumeral = tNorm.replace(/^#/, '')
          if (textos.some((txt) => txt.includes(tNorm) || (tSinNumeral && txt.includes(tSinNumeral)))) {
            return true
          }
          const tDig = soloDigitos(tk)
          if (tDig.length >= 2) {
            if (telDigitos.includes(tDig)) return true
            if (montosStr.some((m) => m.includes(tDig))) return true
          }
          return false
        })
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
  }, [pedidos, filtroPedidoIds, estadoFiltro, metodoFiltro, modalidadFiltro, cadeteFiltro, busqueda, orden])

  const totalFiltrado = useMemo(() => {
    return pedidosFiltrados
      .filter((p) => p.estado !== 'cancelado')
      .reduce((acc, p) => acc + (Number(p.total) || 0), 0)
  }, [pedidosFiltrados])

  return (
    <section
      id="explorador-ventas-auditoria"
      className="scroll-mt-32 bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-4 sm:p-5 shadow-sm space-y-3.5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-[#363636] pb-3">
        <div>
          <h2 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <ClipboardList size={16} className="text-emerald-500" />
            {hayBusquedaOFiltros
              ? `Mostrando ${pedidosFiltrados.length} de ${pedidos.length} pedidos`
              : `Todos los pedidos de la noche (${pedidos.length})`}
          </h2>
          <p className="text-[11px] text-slate-400">
            Total de estos pedidos (sin cancelados):{' '}
            <strong className="text-slate-700 dark:text-slate-200">{formatearPrecio(totalFiltrado)}</strong> · Tocá un pedido para ver el detalle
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

      {/* Buscador libre instantáneo */}
      <div className="relative print:hidden">
        <Search
          size={15}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
        />
        <input
          type="search"
          inputMode="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar cliente, dirección, teléfono, plato, cadete, #ID o monto (ej: 31500)..."
          className="w-full h-11 sm:h-9 pl-9 pr-9 rounded-xl bg-slate-50 dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-base sm:text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-emerald-500/40"
        />
        {busqueda.length > 0 && (
          <button
            type="button"
            onClick={() => setBusqueda('')}
            aria-label="Limpiar búsqueda"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X size={15} />
          </button>
        )}
      </div>

      {/* Barra compacta de filtros en móvil */}
      <div className="flex sm:hidden items-center gap-2 print:hidden">
        <button
          type="button"
          onClick={() => setFiltrosAbiertos((v) => !v)}
          className={cn(
            'min-h-[40px] px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors',
            filtrosAbiertos || activosCount > 0
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              : 'bg-slate-50 dark:bg-[#1f1f1f] border-slate-200 dark:border-[#3d3d3d] text-slate-700 dark:text-slate-200'
          )}
        >
          <SlidersHorizontal size={14} />
          <span>{activosCount > 0 ? `Filtros (${activosCount})` : 'Filtros'}</span>
        </button>

        <select
          value={orden}
          onChange={(e) => setOrden(e.target.value as any)}
          className="flex-1 min-w-0 min-h-[40px] bg-slate-50 dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] rounded-xl px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none"
        >
          <option value="recientes">Orden: Más nuevos</option>
          <option value="antiguos">Orden: Más viejos</option>
          <option value="mayor_monto">Orden: Más caros</option>
          <option value="menor_monto">Orden: Más baratos</option>
        </select>

        {hayBusquedaOFiltros && (
          <button
            type="button"
            onClick={limpiarTodo}
            className="min-h-[40px] px-2.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 shrink-0 cursor-pointer"
          >
            Limpiar
          </button>
        )}
      </div>

      {/* Filtros combinables (en móvil solo si filtrosAbiertos, en desktop siempre visibles) */}
      <div
        className={cn(
          'grid-cols-2 sm:grid-cols-5 gap-2 print:hidden',
          filtrosAbiertos ? 'grid' : 'hidden sm:grid'
        )}
      >
        <select
          value={metodoFiltro}
          onChange={(e) => setMetodoFiltro(e.target.value)}
          className="min-h-[40px] sm:min-h-0 bg-slate-50 dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none"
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
          className="min-h-[40px] sm:min-h-0 bg-slate-50 dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none"
        >
          <option value="todas">Entrega: Todas</option>
          <option value="delivery">Delivery (envío)</option>
          <option value="retiro">Retira en el local</option>
          <option value="consumo_local">Comió en el local</option>
        </select>

        <select
          value={cadeteFiltro}
          onChange={(e) => setCadeteFiltro(e.target.value)}
          className="min-h-[40px] sm:min-h-0 bg-slate-50 dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none"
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
          className="min-h-[40px] sm:min-h-0 bg-slate-50 dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none"
        >
          <option value="todos">Estado: Todos (con cancelados)</option>
          <option value="validos">Solo pedidos concretados</option>
          <option value="cancelados">Solo cancelados</option>
        </select>

        <select
          value={orden}
          onChange={(e) => setOrden(e.target.value as any)}
          className="hidden sm:block bg-slate-50 dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none"
        >
          <option value="recientes">Orden: Más nuevos primero</option>
          <option value="antiguos">Orden: Más viejos primero</option>
          <option value="mayor_monto">Orden: Más caros primero</option>
          <option value="menor_monto">Orden: Más baratos primero</option>
        </select>
      </div>

      {/* Listado */}
      {pedidosFiltrados.length === 0 ? (
        <div className="text-center py-6 space-y-2">
          <p className="text-xs text-slate-400">
            {pedidos.length === 0
              ? 'Todavía no hay pedidos registrados en esta noche.'
              : busqueda.trim()
              ? `No encontramos pedidos para «${busqueda.trim()}». Probá con otro nombre, plato, teléfono o monto.`
              : 'No hay pedidos con estos filtros. Probá cambiar alguno.'}
          </p>
          {pedidos.length > 0 && hayBusquedaOFiltros && (
            <button
              type="button"
              onClick={limpiarTodo}
              className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              {busqueda.trim() ? 'Limpiar búsqueda y filtros' : 'Limpiar filtros'}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <ListaPorVentana datos={pedidosFiltrados} altura={145}>{(p) => {
            const abierto = expandidoId === p.id
            const esCancelado = p.estado === 'cancelado'
            const tieneTr =
              p.metodoPago === 'transferencia' ||
              (p.metodoPago === 'mixto' && p.desglosePago.transferencia > 0)
            const pagoConfirmadoEfectivo =
              Boolean(p.pago_confirmado) || Boolean(confirmadasLocales[p.id])
            const confirmando = Boolean(confirmandoIds[p.id])
            const errorPedido = errorConfirmacionIds[p.id]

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
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setExpandidoId(abierto ? null : p.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setExpandidoId(abierto ? null : p.id)
                    }
                  }}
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
                      {tieneTr && !esCancelado && (
                        <>
                          <span
                            className={cn(
                              'text-[10px] font-bold px-1.5 py-0.5 rounded inline-flex items-center gap-0.5',
                              pagoConfirmadoEfectivo
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                            )}
                          >
                            {pagoConfirmadoEfectivo ? <CheckCircle2 size={10} /> : <AlertTriangle size={10} />}
                            {pagoConfirmadoEfectivo ? 'Confirmada ✓' : 'Sin confirmar'}
                          </span>
                          {!pagoConfirmadoEfectivo && esAdmin && onConfirmarTransferencia && (
                            <button
                              type="button"
                              disabled={confirmando}
                              onClick={(e) => {
                                e.stopPropagation()
                                onConfirmarTransferencia(p.id)
                              }}
                              className="min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-black bg-emerald-600 hover:bg-emerald-500 active:scale-95 disabled:opacity-60 text-white inline-flex items-center gap-1 cursor-pointer print:hidden"
                            >
                              {confirmando ? 'Confirmando...' : 'Confirmar'}
                            </button>
                          )}
                        </>
                      )}
                      {!esCancelado && p.tieneDiferenciaPrecio && (
                        <span
                          className={cn(
                            'text-[10px] font-bold px-1.5 py-0.5 rounded inline-flex items-center gap-0.5',
                            p.diferenciaPrecio < 0
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                          )}
                        >
                          {p.diferenciaPrecio < 0
                            ? `Cobrado de menos (${formatearPrecio(p.diferenciaPrecio)})`
                            : `Cobrado de más (+${formatearPrecio(p.diferenciaPrecio)})`}
                        </span>
                      )}
                      {!esCancelado &&
                        p.tipoEntrega === 'delivery' &&
                        (Number(p.costoEnvio) || 0) <= 0 && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                            Envío $0
                          </span>
                        )}
                      {!esCancelado && (Number(p.total) || 0) <= 0 && !p.esCanjePuntos && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                          Cobrado $0
                        </span>
                      )}
                      {!esCancelado && p.colgadoSinEntregar && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                          Sin entregar (
                          {ETIQUETAS_ESTADO_PEDIDO[(p.estado || '').toLowerCase()] || p.estado}
                          {p.minutosSinEntregar !== null ? ` · ${formatearMinutos(p.minutosSinEntregar)}` : ''})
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
                    {errorPedido && (
                      <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                        {errorPedido}
                      </p>
                    )}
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
                </div>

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
                      {p.tiempoCocinaMin !== null && <span>Tardó en cocina: {formatearMinutos(p.tiempoCocinaMin)}</span>}
                      {p.tiempoDeliveryMin !== null && <span>Tardó el cadete: {formatearMinutos(p.tiempoDeliveryMin)}</span>}
                      {p.tiempoTotalMin !== null && <span>Demora total: {formatearMinutos(p.tiempoTotalMin)}</span>}
                    </div>

                    {!esCancelado && p.tieneDiferenciaPrecio && (
                      <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/30 px-2.5 py-1.5 rounded-lg">
                        Platos + envío suman {formatearPrecio(p.sumaProductosYEnvio)}, pero se cobró{' '}
                        {formatearPrecio(p.total)} (diferencia de{' '}
                        {p.diferenciaPrecio < 0
                          ? formatearPrecio(p.diferenciaPrecio)
                          : `+${formatearPrecio(p.diferenciaPrecio)}`}
                        ).
                      </p>
                    )}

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
          }}</ListaPorVentana>
        </div>
      )}
    </section>
  )
}
