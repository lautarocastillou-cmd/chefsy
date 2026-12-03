'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import { cn } from '@/lib/utils'
import { usarAuth } from '@/contexto/AuthContexto'
import type { AlertaAuditoria, ReporteAuditoriaNoche } from '@/lib/auditoria-noche'
import BarraNochesAuditoria, { type NocheRecienteItem } from '@/components/auditoria/BarraNochesAuditoria'
import SemaforoAlertasAuditoria from '@/components/auditoria/SemaforoAlertasAuditoria'
import CascadaDineroAuditoria from '@/components/auditoria/CascadaDineroAuditoria'
import DrawerTrazabilidadAuditoria, { type ConceptoTrazabilidad } from '@/components/auditoria/DrawerTrazabilidadAuditoria'
import BuscadorYFichaProductoAuditoria from '@/components/auditoria/BuscadorYFichaProductoAuditoria'
import ExploradorVentasAuditoria from '@/components/auditoria/ExploradorVentasAuditoria'
import RankingRentabilidadPulsoAuditoria from '@/components/auditoria/RankingRentabilidadPulsoAuditoria'
import CadetesPersonalGastosAuditoria from '@/components/auditoria/CadetesPersonalGastosAuditoria'
import SelloJefeYExportacion, { generarTextoWhatsAppAuditoria } from '@/components/auditoria/SelloJefeYExportacion'
import ErrorBoundary from '@/components/ui/ErrorBoundary'

type TabAuditoria = 'completo' | 'caja' | 'productos' | 'ventas' | 'cadetes'

export default function PaginaAuditoriaNocturna() {
  const { usuarioActivo } = usarAuth()
  const esAdmin = usuarioActivo?.rol === 'admin'

  const [modo, setModo] = useState<'en_vivo' | 'fecha'>('en_vivo')
  const [fechaSeleccionada, setFechaSeleccionada] = useState(() => obtenerFechaNegocio())
  const [tab, setTab] = useState<TabAuditoria>('completo')

  const [reporte, setReporte] = useState<ReporteAuditoriaNoche | null>(null)
  const [nochesRecientes, setNochesRecientes] = useState<NocheRecienteItem[]>([])
  const [migracionPendiente, setMigracionPendiente] = useState(false)
  const [cargando, setCargando] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [copiado, setCopiado] = useState(false)
  const [conceptoDrawer, setConceptoDrawer] = useState<ConceptoTrazabilidad | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const [productoSeleccionadoId, setProductoSeleccionadoId] = useState<string | null>(null)
  const [filtroPedidoIds, setFiltroPedidoIds] = useState<string[] | null>(null)
  const [filtroEtiqueta, setFiltroEtiqueta] = useState<string | null>(null)

  const cargarAuditoria = useCallback(async () => {
    setCargando(true)
    setErrorMsg(null)
    try {
      const params = new URLSearchParams({ modo })
      if (modo === 'fecha') {
        params.set('fecha', fechaSeleccionada)
      }
      const res = await fetch(`/api/admin/auditoria-noche?${params.toString()}`, {
        cache: 'no-store',
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'No pudimos cargar el resumen de la noche. Probá actualizar.')
      }
      const data = await res.json()
      setReporte(data.reporte || null)
      setNochesRecientes(Array.isArray(data.nochesRecientes) ? data.nochesRecientes : [])
      setMigracionPendiente(Boolean(data.migracionPendiente))
      if (modo === 'en_vivo' && data.reporte?.meta?.fecha) {
        setFechaSeleccionada(data.reporte.meta.fecha)
      }
    } catch (e: any) {
      setErrorMsg(e?.message || 'No pudimos cargar el resumen de la noche. Probá actualizar.')
    } finally {
      setCargando(false)
    }
  }, [modo, fechaSeleccionada])

  useEffect(() => {
    cargarAuditoria()
  }, [cargarAuditoria])

  const handleVerPedidosAlerta = (alerta: AlertaAuditoria) => {
    if (!alerta.pedidoIds || alerta.pedidoIds.length === 0) return
    setFiltroPedidoIds(alerta.pedidoIds)
    setFiltroEtiqueta(alerta.titulo)
    if (tab !== 'completo' && tab !== 'ventas') {
      setTab('ventas')
    }
    setTimeout(() => {
      document.getElementById('explorador-ventas-auditoria')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
  }

  const handleAuditarProducto = (id: string) => {
    setProductoSeleccionadoId(id)
    if (tab !== 'completo' && tab !== 'productos') {
      setTab('productos')
    }
    setTimeout(() => {
      document.getElementById('buscador-ficha-auditoria')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
  }

  const handleCopiarWhatsApp = () => {
    if (!reporte) return
    const txt = generarTextoWhatsAppAuditoria(reporte)
    navigator.clipboard
      .writeText(txt)
      .then(() => {
        setCopiado(true)
        setTimeout(() => setCopiado(false), 2500)
      })
      .catch(() => {})
  }

  const handleImprimir = () => {
    if (tab !== 'completo') {
      setTab('completo')
      setTimeout(() => window.print(), 150)
    } else {
      window.print()
    }
  }

  return (
    <ErrorBoundary contexto="Resumen de la noche">
      <div className="space-y-5 pb-12 auditoria-print-root">
        <BarraNochesAuditoria
          modo={modo}
          fechaSeleccionada={fechaSeleccionada}
          nochesRecientes={nochesRecientes}
          cargando={cargando}
          copiado={copiado}
          auditado={Boolean(reporte?.auditoriaEstado.auditado)}
          migracionPendiente={migracionPendiente}
          esAdmin={esAdmin}
          onCambiarModo={(m) => {
            setFiltroPedidoIds(null)
            setFiltroEtiqueta(null)
            setProductoSeleccionadoId(null)
            setModo(m)
          }}
          onSeleccionarFecha={(f) => {
            setFiltroPedidoIds(null)
            setFiltroEtiqueta(null)
            setProductoSeleccionadoId(null)
            setFechaSeleccionada(f)
          }}
          onRefrescar={cargarAuditoria}
          onCopiarWhatsApp={handleCopiarWhatsApp}
          onImprimir={handleImprimir}
        />

        {/* Navegación por vistas */}
        <div className="flex items-center gap-1.5 overflow-x-auto bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] p-1.5 rounded-2xl shadow-xs print:hidden">
          {([
            { id: 'completo', label: 'Resumen completo' },
            { id: 'caja', label: 'Caja y pagos' },
            { id: 'productos', label: 'Qué se vendió' },
            { id: 'ventas', label: 'Todos los pedidos' },
            { id: 'cadetes', label: 'Cadetes, empleados y gastos' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer',
                tab === t.id
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#333]'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-2xl p-4 text-xs font-bold text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        {cargando && !reporte ? (
          <div className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-12 flex flex-col items-center justify-center gap-3">
            <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-xs font-bold text-slate-400">Armando el resumen de la noche...</p>
          </div>
        ) : reporte ? (
          <div className={cn('space-y-5 transition-opacity', cargando && 'opacity-60')}>
            {/* Cosas para revisar */}
            {(tab === 'completo' || tab === 'caja') && (
              <SemaforoAlertasAuditoria
                alertas={reporte.alertas}
                onVerPedidosAlerta={handleVerPedidosAlerta}
              />
            )}

            {/* Cuenta de caja y medios de pago */}
            {(tab === 'completo' || tab === 'caja') && (
              <CascadaDineroAuditoria
                reporte={reporte}
                onAbrirTrazabilidad={setConceptoDrawer}
              />
            )}

            {/* Buscador + ficha por producto */}
            {(tab === 'completo' || tab === 'productos') && (
              <div id="buscador-ficha-auditoria">
                <BuscadorYFichaProductoAuditoria
                  productos={reporte.productos}
                  pedidos={reporte.pedidos}
                  productoSeleccionadoId={productoSeleccionadoId}
                  onSeleccionarProducto={setProductoSeleccionadoId}
                  busqueda={busqueda}
                  onCambiarBusqueda={setBusqueda}
                />
              </div>
            )}

            {/* Qué se vendió, categorías, ganancia y ventas por hora */}
            {(tab === 'completo' || tab === 'productos') && (
              <RankingRentabilidadPulsoAuditoria
                reporte={reporte}
                onAuditarProducto={handleAuditarProducto}
              />
            )}

            {/* Todos los pedidos */}
            {(tab === 'completo' || tab === 'ventas') && (
              <ExploradorVentasAuditoria
                pedidos={reporte.pedidos}
                filtroPedidoIds={filtroPedidoIds}
                filtroEtiqueta={filtroEtiqueta}
                onLimpiarFiltroIds={() => {
                  setFiltroPedidoIds(null)
                  setFiltroEtiqueta(null)
                }}
              />
            )}

            {/* Cadetes, empleados y gastos */}
            {(tab === 'completo' || tab === 'cadetes') && (
              <CadetesPersonalGastosAuditoria
                reporte={reporte}
                esAdmin={esAdmin}
                onConsumoAgregado={cargarAuditoria}
              />
            )}

            {/* Visto bueno del cierre */}
            <SelloJefeYExportacion
              fecha={reporte.meta.fecha}
              turnoTipo={reporte.meta.turnoTipo}
              auditoriaEstado={reporte.auditoriaEstado}
              migracionPendiente={migracionPendiente}
              onActualizado={(nuevo) =>
                setReporte((prev) => (prev ? { ...prev, auditoriaEstado: nuevo } : prev))
              }
            />
          </div>
        ) : null}

        <DrawerTrazabilidadAuditoria
          concepto={conceptoDrawer}
          onCerrar={() => setConceptoDrawer(null)}
        />
      </div>
    </ErrorBoundary>
  )
}
