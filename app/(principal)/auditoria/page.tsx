'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import { cn } from '@/lib/utils'
import { usarAuth } from '@/contexto/AuthContexto'
import type {
  AlertaAuditoria,
  DeudasAcumuladasEquipo,
  DiaResumenSemanal,
  ReporteAuditoriaNoche,
  ResumenSemanalAuditoria,
} from '@/lib/auditoria-noche'
import BarraNochesAuditoria, { type NocheRecienteItem } from '@/components/auditoria/BarraNochesAuditoria'
import IndicadorAutoActualizacion from '@/components/auditoria/IndicadorAutoActualizacion'
import ResumenExpressMovil from '@/components/auditoria/ResumenExpressMovil'
import VistaSemanalAuditoria from '@/components/auditoria/VistaSemanalAuditoria'
import SemaforoAlertasAuditoria from '@/components/auditoria/SemaforoAlertasAuditoria'
import LineaTiempoTurnoAuditoria from '@/components/auditoria/LineaTiempoTurnoAuditoria'
import CascadaDineroAuditoria from '@/components/auditoria/CascadaDineroAuditoria'
import DrawerTrazabilidadAuditoria, { type ConceptoTrazabilidad } from '@/components/auditoria/DrawerTrazabilidadAuditoria'
import BuscadorYFichaProductoAuditoria from '@/components/auditoria/BuscadorYFichaProductoAuditoria'
import ExploradorVentasAuditoria from '@/components/auditoria/ExploradorVentasAuditoria'
import dynamic from 'next/dynamic'
const RankingRentabilidadPulsoAuditoria=dynamic(()=>import('@/components/auditoria/RankingRentabilidadPulsoAuditoria'),{ssr:false,loading:()=> <div className="py-6 text-sm text-slate-500">Cargando gráficos…</div>})
import CadetesPersonalGastosAuditoria from '@/components/auditoria/CadetesPersonalGastosAuditoria'
import SelloJefeYExportacion, { generarTextoWhatsAppAuditoria } from '@/components/auditoria/SelloJefeYExportacion'
import ErrorBoundary from '@/components/ui/ErrorBoundary'

type TabAuditoria = 'completo' | 'semanal' | 'caja' | 'productos' | 'ventas' | 'cadetes'

export default function PaginaAuditoriaNocturna() {
  const { usuarioActivo } = usarAuth()
  const esAdmin = usuarioActivo?.rol === 'admin'
  const esJefe = usuarioActivo?.rol === 'jefe'

  const [modo, setModo] = useState<'en_vivo' | 'fecha'>('en_vivo')
  const [fechaSeleccionada, setFechaSeleccionada] = useState(() => obtenerFechaNegocio())
  const [tab, setTab] = useState<TabAuditoria>('completo')

  const [reporte, setReporte] = useState<ReporteAuditoriaNoche | null>(null)
  const [nochesRecientes, setNochesRecientes] = useState<NocheRecienteItem[]>([])
  const [resumenSemanal, setResumenSemanal] = useState<ResumenSemanalAuditoria | null>(null)
  const [deudasAcumuladas, setDeudasAcumuladas] = useState<DeudasAcumuladasEquipo | null>(null)
  const [migracionPendiente, setMigracionPendiente] = useState(false)
  const [migracionCortesiasPendiente, setMigracionCortesiasPendiente] = useState(false)
  const [migracionSobrePendiente, setMigracionSobrePendiente] = useState(false)
  const [migracionAdelantosPendiente, setMigracionAdelantosPendiente] = useState(false)
  const [cargando, setCargando] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Auto-actualización silenciosa en Turno abierto
  const [ultimaActualizacionAt, setUltimaActualizacionAt] = useState<number | null>(null)
  const [actualizandoSilencioso, setActualizandoSilencioso] = useState(false)
  const [autoPausado, setAutoPausado] = useState(false)
  const [errorSilencioso, setErrorSilencioso] = useState(false)
  const requestIdRef = useRef(0)
  // ETag de la última respuesta por URL: si el servidor responde 304, el
  // reporte no cambió y no se descarga de nuevo.
  const etagAuditoriaRef = useRef<{ url: string; etag: string | null }>({ url: '', etag: null })

  // Confirmación de transferencias en 1 toque
  const [confirmandoIds, setConfirmandoIds] = useState<Record<string, boolean>>({})
  const [confirmadasLocales, setConfirmadasLocales] = useState<Record<string, boolean>>({})
  const [errorConfirmacionIds, setErrorConfirmacionIds] = useState<Record<string, string>>({})

  const [copiado, setCopiado] = useState(false)
  const [conceptoDrawer, setConceptoDrawer] = useState<ConceptoTrazabilidad | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const [productoSeleccionadoId, setProductoSeleccionadoId] = useState<string | null>(null)
  const [filtroPedidoIds, setFiltroPedidoIds] = useState<string[] | null>(null)
  const [filtroEtiqueta, setFiltroEtiqueta] = useState<string | null>(null)

  const cargarAuditoria = useCallback(
    async (opciones?: { silencioso?: boolean }) => {
      const silencioso = Boolean(opciones?.silencioso)
      const reqId = ++requestIdRef.current

      if (silencioso) {
        setActualizandoSilencioso(true)
      } else {
        setCargando(true)
        setErrorMsg(null)
      }

      try {
        const params = new URLSearchParams({ modo })
        if (modo === 'fecha') {
          params.set('fecha', fechaSeleccionada)
        }
        const url = `/api/admin/auditoria-noche?${params.toString()}`
        const etagPrevio = etagAuditoriaRef.current.url === url ? etagAuditoriaRef.current.etag : null
        const res = await fetch(url, {
          cache: 'no-store',
          headers: etagPrevio ? { 'If-None-Match': etagPrevio } : {},
        })
        if (res.status === 304) {
          if (reqId === requestIdRef.current) {
            setUltimaActualizacionAt(Date.now())
            setErrorSilencioso(false)
            if (silencioso) setActualizandoSilencioso(false)
            else setCargando(false)
          }
          return
        }
        if (!res.ok) {
          const err = await res.json().catch(() => ({}))
          throw new Error(err.error || 'No pudimos cargar el resumen de la noche. Probá actualizar.')
        }
        const data = await res.json()
        etagAuditoriaRef.current = { url, etag: res.headers.get('etag') }
        if (reqId !== requestIdRef.current) return

        setReporte(data.reporte || null)
        setNochesRecientes(Array.isArray(data.nochesRecientes) ? data.nochesRecientes : [])
        setResumenSemanal(data.resumenSemanal || null)
        setDeudasAcumuladas(data.deudasAcumuladasEquipo || null)
        setMigracionPendiente(Boolean(data.migracionPendiente))
        setMigracionCortesiasPendiente(Boolean(data.migracionCortesiasPendiente))
        setMigracionSobrePendiente(Boolean(data.migracionSobrePendiente))
        setMigracionAdelantosPendiente(Boolean(data.migracionAdelantosPendiente))
        setUltimaActualizacionAt(Date.now())
        setErrorSilencioso(false)
        setConfirmadasLocales({})

        if (modo === 'en_vivo' && data.reporte?.meta?.fecha) {
          setFechaSeleccionada(data.reporte.meta.fecha)
        }
      } catch (e: any) {
        if (reqId !== requestIdRef.current) return
        if (silencioso) {
          setErrorSilencioso(true)
        } else {
          setErrorMsg(e?.message || 'No pudimos cargar el resumen de la noche. Probá actualizar.')
        }
      } finally {
        if (reqId === requestIdRef.current) {
          if (silencioso) setActualizandoSilencioso(false)
          else setCargando(false)
        }
      }
    },
    [modo, fechaSeleccionada]
  )

  useEffect(() => {
    cargarAuditoria()
  }, [cargarAuditoria])

  // Auto-actualización cada 60 s solo en "en_vivo" y si la pestaña está visible
  useEffect(() => {
    if (modo !== 'en_vivo' || autoPausado) return

    const intervaloId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void cargarAuditoria({ silencioso: true })
      }
    }, 60_000)

    const onVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        ultimaActualizacionAt &&
        Date.now() - ultimaActualizacionAt >= 60_000
      ) {
        void cargarAuditoria({ silencioso: true })
      }
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.clearInterval(intervaloId)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [modo, autoPausado, ultimaActualizacionAt, cargarAuditoria])

  const handleConfirmarTransferencia = useCallback(
    async (pedidoId: string): Promise<boolean> => {
      setConfirmandoIds((prev) => ({ ...prev, [pedidoId]: true }))
      setErrorConfirmacionIds((prev) => {
        const next = { ...prev }
        delete next[pedidoId]
        return next
      })

      try {
        const res = await fetch('/api/admin/pedidos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accion: 'confirmar_pago', id: pedidoId, pago_confirmado: true }),
        })
        if (!res.ok) {
          throw new Error('No pudimos confirmarla. Probá de nuevo.')
        }

        setConfirmadasLocales((prev) => ({ ...prev, [pedidoId]: true }))
        setConceptoDrawer((prev) =>
          prev
            ? {
                ...prev,
                items: prev.items.map((it) =>
                  it.pedido?.id === pedidoId
                    ? {
                        ...it,
                        badge: 'Confirmada ✓',
                        pedido: { ...it.pedido, pago_confirmado: true },
                      }
                    : it
                ),
              }
            : null
        )
        void cargarAuditoria({ silencioso: true })
        return true
      } catch (e: any) {
        setErrorConfirmacionIds((prev) => ({
          ...prev,
          [pedidoId]: e?.message || 'No pudimos confirmarla. Probá de nuevo.',
        }))
        return false
      } finally {
        setConfirmandoIds((prev) => {
          const next = { ...prev }
          delete next[pedidoId]
          return next
        })
      }
    },
    [cargarAuditoria]
  )

  const handleAuditoriaActualizada = useCallback(
    (nuevo: ReporteAuditoriaNoche['auditoriaEstado']) => {
      const fechaActual = reporte?.meta.fecha
      setReporte((prev) => (prev ? { ...prev, auditoriaEstado: nuevo } : prev))
      if (!fechaActual) return

      setNochesRecientes((prev) =>
        prev.map((n) =>
          n.fecha === fechaActual && n.estado !== 'en_vivo'
            ? { ...n, estado: nuevo.auditado ? 'auditada' : 'cerrada' }
            : n
        )
      )

      setResumenSemanal((prev) => {
        if (!prev) return prev
        const diasActualizados = prev.dias.map((d) =>
          d.fecha === fechaActual && d.estado !== 'en_vivo' && d.estado !== 'sin_actividad'
            ? { ...d, estado: (nuevo.auditado ? 'auditada' : 'cerrada') as DiaResumenSemanal['estado'] }
            : d
        )
        const conAct = diasActualizados.filter((d) => d.estado !== 'sin_actividad')
        return {
          ...prev,
          dias: diasActualizados,
          totales: {
            ...prev.totales,
            nochesAuditadas: conAct.filter((d) => d.estado === 'auditada').length,
          },
        }
      })
    },
    [reporte?.meta.fecha]
  )

  const handleVerPedidosAlerta = (alerta: AlertaAuditoria) => {
    if (alerta.filtroRapido === 'transferencias_pendientes') {
      if (tab !== 'completo' && tab !== 'caja') {
        setTab('caja')
      }
      setTimeout(() => {
        document
          .getElementById('control-transferencias-auditoria')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 90)
      return
    }

    if (!alerta.pedidoIds || alerta.pedidoIds.length === 0) return
    setFiltroPedidoIds(alerta.pedidoIds)
    setFiltroEtiqueta(alerta.titulo)
    if (tab !== 'completo' && tab !== 'ventas') {
      setTab('ventas')
    }
    setTimeout(() => {
      document.getElementById('explorador-ventas-auditoria')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 90)
  }

  const handleAuditarProducto = (id: string) => {
    setProductoSeleccionadoId(id)
    if (tab !== 'completo' && tab !== 'productos') {
      setTab('productos')
    }
    setTimeout(() => {
      document.getElementById('buscador-ficha-auditoria')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 90)
  }

  const handleAbrirNocheDesdeSemanal = (dia: DiaResumenSemanal) => {
    setFiltroPedidoIds(null)
    setFiltroEtiqueta(null)
    setProductoSeleccionadoId(null)
    setModo(dia.estado === 'en_vivo' ? 'en_vivo' : 'fecha')
    setFechaSeleccionada(dia.fecha)
    setTab('completo')
    window.scrollTo({ top: 0, behavior: 'smooth' })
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

  // Cómputo de avisos / contadores para las pestañas sticky
  const avisosTabs = useMemo(() => {
    const alertas = reporte?.alertas || []
    const criticasTotales = alertas.filter((a) => a.severidad === 'critica').length

    const alertasCaja = alertas.filter(
      (a) => a.categoria === 'caja' || a.categoria === 'transferencias' || a.categoria === 'pagos'
    )
    const cajaCritica = alertasCaja.some((a) => a.severidad === 'critica')

    const stockAlerta = alertas.some((a) => a.categoria === 'stock')
    const ventasAlerta = alertas.some((a) => a.categoria === 'cancelados' || a.categoria === 'pedidos')
    const cadetesAlertas = alertas.filter((a) => a.categoria === 'cadetes')

    const nochesSinRevisar7d = resumenSemanal
      ? Math.max(0, resumenSemanal.totales.nochesConActividad - resumenSemanal.totales.nochesAuditadas)
      : nochesRecientes.slice(0, 7).filter((n) => n.estado === 'cerrada').length

    return {
      criticasTotales,
      nochesSinRevisar7d,
      cajaCount: alertasCaja.length,
      cajaCritica,
      stockAlerta,
      pedidosCount: reporte?.resumenOperativo.totalPedidosValidos || 0,
      ventasAlerta,
      cadetesCount: cadetesAlertas.length,
      cadetesCritica: cadetesAlertas.some((a) => a.severidad === 'critica'),
    }
  }, [reporte, resumenSemanal, nochesRecientes])

  return (
    <ErrorBoundary contexto="Resumen de la noche">
      <div className="space-y-4 sm:space-y-5 pb-12 overflow-x-clip auditoria-print-root">
        <BarraNochesAuditoria
          modo={modo}
          fechaSeleccionada={fechaSeleccionada}
          nochesRecientes={nochesRecientes}
          cargando={cargando}
          copiado={copiado}
          auditado={Boolean(reporte?.auditoriaEstado.auditado)}
          migracionPendiente={migracionPendiente}
          migracionCortesiasPendiente={migracionCortesiasPendiente}
          migracionSobrePendiente={migracionSobrePendiente}
          migracionAdelantosPendiente={migracionAdelantosPendiente}
          esAdmin={esAdmin}
          indicadorEnVivo={
            modo === 'en_vivo' ? (
              <IndicadorAutoActualizacion
                ultimaActualizacionAt={ultimaActualizacionAt}
                actualizando={actualizandoSilencioso}
                pausado={autoPausado}
                sinSenal={errorSilencioso}
                onTogglePausa={() => {
                  const vaAReanudar = autoPausado
                  setAutoPausado(!autoPausado)
                  if (
                    vaAReanudar &&
                    ultimaActualizacionAt &&
                    Date.now() - ultimaActualizacionAt >= 60_000
                  ) {
                    void cargarAuditoria({ silencioso: true })
                  }
                }}
                onActualizarAhora={() => void cargarAuditoria({ silencioso: true })}
              />
            ) : undefined
          }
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
          onRefrescar={() => void cargarAuditoria()}
          onCopiarWhatsApp={handleCopiarWhatsApp}
          onImprimir={handleImprimir}
        />

        {/* Tarjetita resumen express arriba en móvil */}
        {reporte && tab !== 'semanal' && (
          <ResumenExpressMovil
            reporte={reporte}
            onVerAlertas={() => {
              if (tab !== 'completo' && tab !== 'caja') setTab('caja')
              setTimeout(() => {
                document.getElementById('semaforo-alertas')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }, 90)
            }}
            onVerNota={() => {
              document.getElementById('sello-jefe')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }}
            onAuditoriaActualizada={handleAuditoriaActualizada}
          />
        )}

        {/* Pestañas fijas arriba (sticky) con avisos */}
        <div
          className={cn(
            'sticky z-30 -mx-3 px-3 py-1.5 md:mx-0 md:px-0 bg-chefsy-50/95 dark:bg-zinc-950/95 backdrop-blur-md print:hidden',
            esJefe ? 'top-[60px] md:top-[64px]' : 'top-[56px] md:top-0'
          )}
        >
          <div className="relative bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] p-1.5 rounded-2xl shadow-sm">
            <div className="flex items-center gap-1.5 overflow-x-auto snap-x snap-mandatory scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {(
                [
                  { id: 'completo', label: 'Resumen' },
                  { id: 'semanal', label: 'Últimos 7 días' },
                  { id: 'caja', label: 'Caja y pagos' },
                  { id: 'productos', label: 'Qué se vendió' },
                  { id: 'ventas', label: 'Pedidos' },
                  { id: 'cadetes', label: 'Cadetes y gastos' },
                ] as const
              ).map((t) => {
                const activo = tab === t.id
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={(e) => {
                      setTab(t.id)
                      e.currentTarget.scrollIntoView({
                        behavior: 'smooth',
                        inline: 'center',
                        block: 'nearest',
                      })
                    }}
                    className={cn(
                      'min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 flex items-center gap-1.5 snap-start transition-all cursor-pointer',
                      activo
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#333]'
                    )}
                  >
                    <span>{t.label}</span>

                    {t.id === 'completo' && avisosTabs.criticasTotales > 0 && (
                      <span
                        className={cn(
                          'w-2 h-2 rounded-full',
                          activo ? 'bg-white' : 'bg-rose-500'
                        )}
                      />
                    )}

                    {t.id === 'semanal' && avisosTabs.nochesSinRevisar7d > 0 && (
                      <span
                        className={cn(
                          'px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none',
                          activo
                            ? 'bg-white/25 text-white'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        )}
                      >
                        {avisosTabs.nochesSinRevisar7d}
                      </span>
                    )}

                    {t.id === 'caja' && avisosTabs.cajaCount > 0 && (
                      <span
                        className={cn(
                          'px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none',
                          activo
                            ? 'bg-white/25 text-white'
                            : avisosTabs.cajaCritica
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        )}
                      >
                        {avisosTabs.cajaCount}
                      </span>
                    )}

                    {t.id === 'productos' && avisosTabs.stockAlerta && (
                      <span
                        className={cn(
                          'w-2 h-2 rounded-full',
                          activo ? 'bg-white' : 'bg-amber-500'
                        )}
                      />
                    )}

                    {t.id === 'ventas' && avisosTabs.pedidosCount > 0 && (
                      <span
                        className={cn(
                          'px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none',
                          activo
                            ? 'bg-white/25 text-white'
                            : avisosTabs.ventasAlerta
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-slate-200 text-slate-700 dark:bg-[#3a3a3a] dark:text-slate-200'
                        )}
                      >
                        {avisosTabs.pedidosCount}
                      </span>
                    )}

                    {t.id === 'cadetes' && avisosTabs.cadetesCount > 0 && (
                      <span
                        className={cn(
                          'px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none',
                          activo
                            ? 'bg-white/25 text-white'
                            : avisosTabs.cadetesCritica
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        )}
                      >
                        {avisosTabs.cadetesCount}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
            <div className="pointer-events-none md:hidden absolute inset-y-1.5 right-1.5 w-6 rounded-r-xl bg-gradient-to-l from-white dark:from-[#252525] to-transparent" />
          </div>
        </div>

        {errorMsg && (
          <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-2xl p-4 text-xs font-bold text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        {tab === 'semanal' ? (
          <VistaSemanalAuditoria
            resumen={resumenSemanal}
            migracionPendiente={migracionPendiente}
            onAbrirNoche={handleAbrirNocheDesdeSemanal}
          />
        ) : cargando && !reporte ? (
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
                esAdmin={esAdmin}
                migracionSobrePendiente={migracionSobrePendiente}
                confirmandoIds={confirmandoIds}
                confirmadasLocales={confirmadasLocales}
                errorConfirmacionIds={errorConfirmacionIds}
                onConfirmarTransferencia={handleConfirmarTransferencia}
                onSobreGuardado={() => void cargarAuditoria({ silencioso: true })}
                onAbrirTrazabilidad={setConceptoDrawer}
              />
            )}

            {/* Línea de tiempo del turno */}
            {(tab === 'completo' || tab === 'caja') && (
              <LineaTiempoTurnoAuditoria
                lineaTiempo={reporte.lineaTiempo}
                modo={reporte.meta.modo}
                cajaInicial={reporte.cascadaCaja.cajaInicial}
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
                esAdmin={esAdmin}
                confirmandoIds={confirmandoIds}
                confirmadasLocales={confirmadasLocales}
                errorConfirmacionIds={errorConfirmacionIds}
                onConfirmarTransferencia={handleConfirmarTransferencia}
                onLimpiarFiltroIds={() => {
                  setFiltroPedidoIds(null)
                  setFiltroEtiqueta(null)
                }}
              />
            )}

            {/* Cadetes, empleados, gastos y cortesías */}
            {(tab === 'completo' || tab === 'cadetes') && (
              <CadetesPersonalGastosAuditoria
                reporte={reporte}
                deudasAcumuladas={deudasAcumuladas}
                migracionAdelantosPendiente={migracionAdelantosPendiente}
                esAdmin={esAdmin}
                onDatosActualizados={() => void cargarAuditoria({ silencioso: true })}
              />
            )}

            {/* Visto bueno del cierre */}
            <SelloJefeYExportacion
              fecha={reporte.meta.fecha}
              turnoTipo={reporte.meta.turnoTipo}
              auditoriaEstado={reporte.auditoriaEstado}
              migracionPendiente={migracionPendiente}
              onActualizado={handleAuditoriaActualizada}
            />
          </div>
        ) : null}

        <DrawerTrazabilidadAuditoria
          concepto={conceptoDrawer}
          esAdmin={esAdmin}
          confirmandoIds={confirmandoIds}
          confirmadasLocales={confirmadasLocales}
          errorConfirmacionIds={errorConfirmacionIds}
          onConfirmarTransferencia={handleConfirmarTransferencia}
          onCerrar={() => setConceptoDrawer(null)}
        />
      </div>
    </ErrorBoundary>
  )
}
