'use client'

// ─────────────────────────────────────────────────────
// app/(principal)/pedidos/page.tsx
// Lista completa de pedidos con filtros por estado y fecha.
// ─────────────────────────────────────────────────────

import ListaPorVentana from '@/components/ui/ListaPorVentana'
import { useCallback, useState, useEffect, useMemo } from 'react'
import { usarPanelPedido, usarListaPedidos } from '@/contexto/PedidosContexto'
import TarjetaPedido from '@/components/pedidos/TarjetaPedido'
import TarjetaPedidoErrorBoundary from '@/components/pedidos/TarjetaPedidoErrorBoundary'
import { EstadoPedido, TipoEntrega, Pedido } from '@/tipos'
import { opcionesTipoEntrega } from '@/lib/entrega'
import { cn } from '@/lib/utils'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import { Plus, X, Calendar, LayoutGrid, List, Grid, Zap } from 'lucide-react'
import dynamic from 'next/dynamic'
const FormularioPedido=dynamic(()=>import('@/components/pedidos/FormularioPedido'),{ssr:false})
import IconoTipoEntrega from '@/components/ui/IconoTipoEntrega'
import { Button } from '@/components/ui/button'

// Opciones del filtro de estado
const opcionesFiltro: { valor: EstadoPedido | 'todos'; etiqueta: string }[] = [
  { valor: 'todos',      etiqueta: 'Todos' },
  { valor: 'nuevo',      etiqueta: 'Nuevos' },
  { valor: 'en_cocina',  etiqueta: 'En Cocina' },
  { valor: 'listo',      etiqueta: 'Listos' },
  { valor: 'entregado',  etiqueta: 'Entregados' },
  { valor: 'cancelado',  etiqueta: 'Cancelados' },
]

export default function PaginaPedidos() {
  const {pedidos,obtenerPedidosPorFecha}=usarListaPedidos()
  const {abrirModalNuevoPedido}=usarPanelPedido()
  
  // Vistas: activos (no archivados, tiempo real) o historial (por fecha, incluye archivados)
  const [vista, setVista] = useState<'activos' | 'historial'>('activos')
  // Modo de vista para activos: cuadricula o lista vertical
  const [modoVista, setModoVista] = useState<'cuadricula' | 'lista_vertical'>('cuadricula')
  
  const [fechaSeleccionada, setFechaSeleccionada] = useState(() => obtenerFechaNegocio())
  const [pedidosHistoricos, setPedidosHistoricos] = useState<Pedido[]>([])
  const [cargandoHistorial, setCargandoHistorial] = useState(false)

  const [filtroActivo, setFiltroActivo] = useState<EstadoPedido | 'todos'>('todos')
  const [filtroEntrega, setFiltroEntrega] = useState<TipoEntrega | 'todos'>('todos')
  
  const [pedidoAEditar, setPedidoAEditar] = useState<Pedido | null>(null)

  const renderPedido = useCallback((pedido: Pedido) => (
    <TarjetaPedidoErrorBoundary pedidoId={pedido.id} cliente={pedido.cliente}>
      <TarjetaPedido pedido={pedido} onEditarPedido={setPedidoAEditar} />
    </TarjetaPedidoErrorBoundary>
  ), [])

  // Cargar pedidos del día seleccionado cuando corresponda (solo al cambiar fecha o entrar a historial)
  useEffect(() => {
    if (vista !== 'historial') return
    if (!fechaSeleccionada) {
      setCargandoHistorial(false)
      setPedidosHistoricos([])
      return
    }
    const controller = new AbortController()
    async function cargar() {
      setCargandoHistorial(true)
      try {
        const data = await obtenerPedidosPorFecha(fechaSeleccionada, controller.signal)
        if (!controller.signal.aborted) {
          setPedidosHistoricos(data)
        }
      } finally {
        if (!controller.signal.aborted) {
          setCargandoHistorial(false)
        }
      }
    }
    cargar()
    return () => {
      controller.abort()
    }
  }, [fechaSeleccionada, vista, obtenerPedidosPorFecha])

  // Determinar el conjunto base de pedidos según la pestaña activa
  const pedidosBase = vista === 'activos' ? pedidos : pedidosHistoricos

  const { pedidosFiltrados, conteosPorEstado } = useMemo(() => {
    const conteosPorEstado: Record<string, number> = { todos: 0 }
    const pedidosFiltrados: Pedido[] = []
    for (const pedido of pedidosBase) {
      const enTodos = vista !== 'activos' || pedido.estado !== 'cancelado'
      if (enTodos) conteosPorEstado.todos++
      conteosPorEstado[pedido.estado] = (conteosPorEstado[pedido.estado] || 0) + 1
      if (filtroActivo === 'todos' ? !enTodos : pedido.estado !== filtroActivo) continue
      if (filtroEntrega === 'todos' || pedido.tipoEntrega === filtroEntrega) pedidosFiltrados.push(pedido)
    }
    return { pedidosFiltrados, conteosPorEstado }
  }, [pedidosBase, filtroActivo, filtroEntrega, vista])

  const tarjetas = useMemo(() => (
    <ListaPorVentana datos={pedidosFiltrados} altura={310}>{renderPedido}</ListaPorVentana>
  ), [pedidosFiltrados, renderPedido])

  // Anticipar el módulo cuando el panel ya está interactivo. Los datos del CRM
  // se solicitan recién al abrir un alta con autocompletado habilitado.
  useEffect(() => {
    if (!window.requestIdleCallback || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return
    const id = window.requestIdleCallback(() => { void import('@/components/pedidos/FormularioPedido').catch(() => {}) })
    return () => window.cancelIdleCallback(id)
  }, [])

  return (
    <div className="space-y-5">

      {/* ── Selector de Vista (Activos vs Historial) ── */}
      <div className="flex items-end justify-between gap-2 border-b border-gray-150 dark:border-slate-800 flex-wrap">
        <div className="flex gap-1 self-stretch">
          <Button
            variant="ghost"
            onClick={() => {
              setVista('activos')
              setFiltroActivo('todos')
            }}
            className={cn(
              "h-auto p-0 px-4 pt-2.5 pb-1.5 mb-[-1px] font-semibold text-sm transition-all border-b-2 rounded-none inline-flex items-center gap-1.5 leading-none",
              vista === 'activos'
                ? "border-emerald-600 text-emerald-700 dark:text-emerald-400 bg-transparent hover:bg-transparent"
                : "border-transparent text-gray-400 hover:text-gray-600 dark:hover:text-slate-200"
            )}
          >
            <Zap className="w-4 h-4 text-amber-500 fill-amber-500/20 shrink-0" /> Pedidos en Curso
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setVista('historial')
              setFiltroActivo('todos')
              setModoVista('cuadricula') // Historial siempre en cuadricula
            }}
            className={cn(
              "h-auto p-0 px-4 pt-2.5 pb-1.5 mb-[-1px] font-semibold text-sm transition-all border-b-2 rounded-none inline-flex items-center gap-1.5 leading-none",
              vista === 'historial'
                ? "border-emerald-600 text-emerald-700 dark:text-emerald-400 bg-transparent hover:bg-transparent"
                : "border-transparent text-gray-400 hover:text-gray-600 dark:hover:text-slate-200"
            )}
          >
            <Calendar className="w-4 h-4 text-slate-500 shrink-0" /> Historial del Día
          </Button>
        </div>

        <div className="flex items-center gap-3">
          {/* Toggle de Modo Vista (Solo visible en 'activos' y oculto en móvil) */}
          {vista === 'activos' && (
            <div className="hidden md:flex items-center bg-slate-100 dark:bg-slate-800 rounded-lg p-1">
              <button
                onClick={() => setModoVista('cuadricula')}
                className={cn(
                  "p-1.5 rounded-md flex items-center gap-1.5 text-xs font-semibold transition-all",
                  modoVista === 'cuadricula'
                    ? "bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm"
                    : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300"
                )}
                title="Vista de Cuadrícula"
              >
                <Grid size={16} /> Cuadrícula
              </button>
              <button
                onClick={() => setModoVista('lista_vertical')}
                className={cn(
                  "p-1.5 rounded-md flex items-center gap-1.5 text-xs font-semibold transition-all",
                  modoVista === 'lista_vertical'
                    ? "bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm"
                    : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300"
                )}
                title="Vista de Lista"
              >
                <List size={16} /> Lista
              </button>
            </div>
          )}

          {vista === 'historial' && (
            <div className="sm:ml-auto flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-850 px-3 py-1.5 rounded-2xl shadow-sm animate-in fade-in duration-200">
              <Calendar className="w-4 h-4 text-chefsy dark:text-chefsy-400" />
              <input
                type="date"
                value={fechaSeleccionada}
                onChange={(e) => setFechaSeleccionada(e.target.value)}
                className="bg-transparent text-sm font-semibold text-gray-700 dark:text-slate-200 border-none outline-none focus:ring-0 p-0 w-32 cursor-pointer [color-scheme:light] dark:[color-scheme:dark]"
              />
            </div>
          )}
        </div>
      </div>

      {/* ── Barra de Filtros de Estado Móvil y Desktop ── */}
      {(
        <>
          <div className="space-y-2.5">
            {/* Carrusel Horizontal de Estados con Conteo y Badges */}
            <div className="flex items-center gap-2 overflow-x-auto scrollbar-none snap-x py-1 -mx-3 px-3 md:mx-0 md:px-0">
              {opcionesFiltro.map((opcion) => {
                const count = conteosPorEstado[opcion.valor] || 0
                const activo = filtroActivo === opcion.valor

                return (
                  <Button
                    key={opcion.valor}
                    variant={activo ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => {
                      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(10)
                      setFiltroActivo(opcion.valor)
                    }}
                    className={cn(
                      'snap-start shrink-0 rounded-xl text-xs font-black transition-all flex items-center gap-2 active:scale-95 select-none h-auto px-3.5 py-2',
                      activo
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md shadow-emerald-600/20 border-transparent'
                        : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-850'
                    )}
                  >
                    <span>{opcion.etiqueta}</span>
                    <span
                      className={cn(
                        'text-[10px] font-black px-1.5 py-0.2 rounded-full',
                        activo
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                      )}
                    >
                      {count}
                    </span>
                  </Button>
                )
              })}
            </div>

            {/* Filtros de Tipo de Entrega */}
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none snap-x py-0.5 -mx-3 px-3 md:mx-0 md:px-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setFiltroEntrega('todos')}
                className={cn(
                  'snap-start shrink-0 rounded-lg text-[11px] font-bold transition-all active:scale-95 select-none h-auto px-2.5 py-1.5',
                  filtroEntrega === 'todos'
                    ? 'bg-slate-800 dark:bg-slate-700 text-white border-slate-800 dark:border-slate-700 shadow-xs hover:bg-slate-800'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-50'
                )}
              >
                Todos los canales
              </Button>
              {opcionesTipoEntrega.map((opcion) => (
                <Button
                  key={opcion.valor}
                  variant="outline"
                  size="sm"
                  onClick={() => setFiltroEntrega(opcion.valor)}
                  className={cn(
                    'snap-start shrink-0 rounded-lg text-[11px] font-bold transition-all inline-flex items-center gap-1.5 active:scale-95 select-none h-auto px-2.5 py-1.5',
                    filtroEntrega === opcion.valor
                      ? 'bg-slate-800 dark:bg-slate-700 text-white border-slate-800 dark:border-slate-700 shadow-xs hover:bg-slate-800'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-50'
                  )}
                >
                  <IconoTipoEntrega tipo={opcion.valor} />
                  <span>{opcion.etiqueta}</span>
                </Button>
              ))}
            </div>
          </div>

          {/* ── Contador e info de modo ── */}
          <div className="flex justify-between items-center text-xs text-gray-400">
            <p className="font-semibold">
              {pedidosFiltrados.length}{' '}
              {pedidosFiltrados.length === 1 ? 'pedido' : 'pedidos'}
            </p>
            {vista === 'historial' && (
              <p className="text-xs text-chefsy dark:text-chefsy-400 font-medium">
                Visualizando pedidos del {new Date(fechaSeleccionada + 'T00:00:00').toLocaleDateString('es-AR')}
              </p>
            )}
          </div>
        </>
      )}

      {/* ── Vista principal ── */}
      {vista === 'historial' && cargandoHistorial ? (
        <div className="text-center py-16 text-gray-400 text-sm animate-pulse">
          Cargando historial de pedidos...
        </div>
      ) : pedidosFiltrados.length === 0 ? (
        <div className="text-center py-16 text-gray-400 text-sm">
          ¡Todo al día! No hay pedidos pendientes en esta sección.
        </div>
      ) : (
        <div className={cn(
          "animate-in fade-in duration-200",
          modoVista === 'lista_vertical' 
            ? "flex flex-col gap-3.5 max-w-3xl mx-auto w-full" 
            : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5"
        )}>
          {tarjetas}
        </div>
      )}

      {/* ── Botón Flotante para Crear Pedido (Solo Desktop/Tablet, en Móvil está en BottomNav) ── */}
      <Button
        onClick={abrirModalNuevoPedido}
        className="hidden md:flex fixed bottom-6 right-6 z-40 bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-700 hover:to-emerald-600 text-white font-bold py-3 px-5 rounded-full shadow-lg shadow-emerald-600/20 items-center gap-2 hover:scale-105 active:scale-95 transition-all text-sm"
      >
        <Plus size={18} />
        <span>Nuevo Pedido</span>
      </Button>

      {/* ── Modal de Editar Pedido (Fullscreen en Móvil, Diálogo en Desktop) ── */}
      {pedidoAEditar && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-0 md:p-4 bg-slate-950/85 transition-opacity duration-200 will-change-opacity animate-in fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPedidoAEditar(null)
          }}
        >
          <div 
            className="bg-white dark:bg-slate-900 border-0 md:border border-slate-200/50 dark:border-slate-800 rounded-none md:rounded-3xl shadow-2xl max-w-5xl w-full h-full md:h-auto md:max-h-[90vh] overflow-y-auto scrollbar-hide animate-in zoom-in-95 duration-200 relative flex flex-col" 
            data-lenis-prevent="true"
            onWheel={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
          >
            <FormularioPedido 
              pedidoInicial={pedidoAEditar}
              conHeaderModal={true}
              onClose={() => setPedidoAEditar(null)} 
            />
          </div>
        </div>
      )}

    </div>
  )
}

