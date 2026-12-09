'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { BarChart3, ChevronDown, ChevronUp, Flame, Loader2, RefreshCw } from 'lucide-react'
import type { HojaCarta } from '@/lib/carta-digital'
import type { ResumenAnaliticasCarta } from '@/app/api/admin/carta/analiticas/route'

interface Props {
  hojas: HojaCarta[]
}

function estiloCalorZona(clics: number, maxClics: number): {
  bg: string
  border: string
  badge: string
} {
  if (clics <= 0 || maxClics <= 0) {
    return {
      bg: 'rgba(148, 163, 184, 0.14)',
      border: 'rgba(148, 163, 184, 0.55)',
      badge: 'bg-slate-700 text-white',
    }
  }
  const ratio = clics / maxClics
  if (ratio >= 0.65) {
    return {
      bg: 'rgba(239, 68, 68, 0.34)',
      border: 'rgba(239, 68, 68, 0.95)',
      badge: 'bg-rose-600 text-white',
    }
  }
  if (ratio >= 0.3) {
    return {
      bg: 'rgba(245, 158, 11, 0.30)',
      border: 'rgba(245, 158, 11, 0.92)',
      badge: 'bg-amber-500 text-white',
    }
  }
  return {
    bg: 'rgba(16, 185, 129, 0.24)',
    border: 'rgba(16, 185, 129, 0.85)',
    badge: 'bg-emerald-600 text-white',
  }
}

function formatearSegundos(segundos: number | null | undefined): string {
  if (segundos === null || segundos === undefined || !Number.isFinite(segundos)) return '—'
  if (segundos < 60) return `${Math.round(segundos)} s`
  return `${Math.floor(segundos / 60)} min ${Math.round(segundos % 60)} s`
}

export default function PanelAnaliticasCarta({ hojas }: Props) {
  const [abierto, setAbierto] = useState(false)
  const [dias, setDias] = useState<1 | 7 | 30>(7)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [datos, setDatos] = useState<ResumenAnaliticasCarta | null>(null)
  const [hojaMapaId, setHojaMapaId] = useState<string | null>(null)

  const hojasConZonas = useMemo(
    () => hojas.filter((h) => h.tipo !== 'titulo' && (h.zonasPedido?.length ?? 0) > 0),
    [hojas]
  )

  useEffect(() => {
    if (hojasConZonas.length > 0 && (!hojaMapaId || !hojasConZonas.some((h) => h.id === hojaMapaId))) {
      setHojaMapaId(hojasConZonas[0].id)
    }
  }, [hojasConZonas, hojaMapaId])

  const cargarAnaliticas = useCallback(async (rangoDias: 1 | 7 | 30) => {
    setCargando(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/carta/analiticas?dias=${rangoDias}`, {
        cache: 'no-store',
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(json?.error || 'No se pudieron cargar las analíticas.')
      }
      setDatos(json as ResumenAnaliticasCarta)
    } catch (err: any) {
      setError(err?.message || 'Error cargando analíticas.')
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    if (abierto) {
      void cargarAnaliticas(dias)
    }
  }, [abierto, dias, cargarAnaliticas])

  const hojaMapaActiva = useMemo(
    () => hojasConZonas.find((h) => h.id === hojaMapaId) || hojasConZonas[0] || null,
    [hojasConZonas, hojaMapaId]
  )

  const horaPico = useMemo(() => {
    if (!datos?.porHora?.length) return null
    let mejor = datos.porHora[0]
    for (const h of datos.porHora) {
      if (h.interacciones > mejor.interacciones) mejor = h
    }
    return mejor.interacciones > 0 ? mejor : null
  }, [datos])

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-chefsy dark:text-emerald-300 flex items-center justify-center shrink-0">
            <BarChart3 size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
              Analíticas y mapa de calor de /carta
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Clics por plato, variantes elegidas, envíos a WhatsApp y mapa visual por hoja.
            </p>
          </div>
        </div>
        <span className="shrink-0 text-slate-400">
          {abierto ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </span>
      </button>

      {abierto && (
        <div className="border-t border-slate-100 dark:border-slate-800 p-4 space-y-4">
          {/* Filtros de período */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 gap-1">
              {([1, 7, 30] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDias(d)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    dias === d
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  {d === 1 ? 'Últimas 24h' : `Últimos ${d} días`}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void cargarAnaliticas(dias)}
              disabled={cargando}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 px-3 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={12} className={cargando ? 'animate-spin' : ''} />
              Actualizar
            </button>
          </div>

          {error && (
            <p className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
              {error}
            </p>
          )}

          {cargando && !datos ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-400">
              <Loader2 size={16} className="animate-spin text-chefsy" />
              Cargando métricas...
            </div>
          ) : datos ? (
            <>
              {/* Tarjetas resumen */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Sesiones</p>
                  <p className="mt-1 text-lg font-black tabular-nums text-slate-900 dark:text-white">
                    {datos.resumen.sesionesUnicas}
                  </p>
                  <p className="text-[10px] text-slate-400">{datos.resumen.vistas} vistas</p>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Toques platos</p>
                  <p className="mt-1 text-lg font-black tabular-nums text-chefsy dark:text-emerald-400">
                    {datos.resumen.clicsZonas + datos.resumen.clicsVariantes}
                  </p>
                  <p className="text-[10px] text-slate-400">
                    {datos.resumen.clicsVariantes > 0
                      ? `${datos.resumen.clicsVariantes} con variante`
                      : 'Interés directo'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">WhatsApp</p>
                  <p className="mt-1 text-lg font-black tabular-nums text-emerald-700 dark:text-emerald-300">
                    {datos.resumen.enviosWhatsapp}
                  </p>
                  <p className="text-[10px] text-slate-400">Pedidos enviados</p>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Conversión</p>
                  <p className="mt-1 text-lg font-black tabular-nums text-slate-900 dark:text-white">
                    {datos.resumen.tasaConversionPct}%
                  </p>
                  <p className="text-[10px] text-slate-400">
                    {horaPico ? `Pico: ${String(horaPico.hora).padStart(2, '0')} hs` : 'Sin pico aún'}
                  </p>
                </div>
              </div>

              {/* Embudo de interacción: guía, primer agregado, bandeja y atajos */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Primer agregado</p>
                  <p className="mt-1 text-lg font-black tabular-nums text-slate-900 dark:text-white">
                    {datos.resumen.primerosAgregados ?? 0} <span className="text-[11px] font-bold text-slate-400">sesiones</span>
                  </p>
                  <p className="text-[10px] text-slate-400">
                    {datos.resumen.tasaPrimerAgregadoPct ?? 0}% · mediana{' '}
                    {formatearSegundos(datos.resumen.tiempoMedianoPrimerAgregadoSeg)} · prom.{' '}
                    {formatearSegundos(datos.resumen.tiempoPromedioPrimerAgregadoSeg)}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Bandeja abierta</p>
                  <p className="mt-1 text-lg font-black tabular-nums text-slate-900 dark:text-white">
                    {datos.resumen.aperturasBandeja ?? 0}
                  </p>
                  <p className="text-[10px] text-slate-400">{datos.resumen.tasaAperturaBandejaPct ?? 0}% de las sesiones</p>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Guía vista</p>
                  <p className="mt-1 text-lg font-black tabular-nums text-slate-900 dark:text-white">
                    {datos.resumen.guiasVistas ?? 0} <span className="text-[11px] font-bold text-slate-400">sesiones</span>
                  </p>
                  <p className="text-[10px] text-slate-400">Sin pedido previo (localStorage)</p>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Deshacer</p>
                  <p className="mt-1 text-lg font-black tabular-nums text-slate-900 dark:text-white">
                    {datos.resumen.deshacerAgregados ?? 0}
                  </p>
                  <p className="text-[10px] text-slate-400">Veces que quitaron un plato</p>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Búsqueda</p>
                  <p className="mt-1 text-lg font-black tabular-nums text-slate-900 dark:text-white">
                    {datos.resumen.busquedasAbiertas ?? 0} <span className="text-[11px] font-bold text-slate-400">aperturas</span>
                  </p>
                  <p className="text-[10px] text-slate-400">
                    {datos.resumen.clicsResultadosBusqueda ?? 0} clics en resultados
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">WhatsApp directo</p>
                  <p className="mt-1 text-lg font-black tabular-nums text-slate-900 dark:text-white">
                    {datos.resumen.whatsappDirectos ?? 0}
                  </p>
                  <p className="text-[10px] text-slate-400">Sin armar pedido en la carta</p>
                </div>
              </div>

              {/* Top platos + Mapa de calor */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Ranking */}
                <div className="space-y-2 rounded-xl border border-slate-200/80 dark:border-slate-800 p-3 bg-slate-50/40 dark:bg-slate-950/50">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Flame size={13} className="text-amber-500" />
                    Platos más tocados
                  </p>

                  {datos.topPlatos.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400">
                      Todavía no hay toques registrados en este período. Apenas un cliente toque un plato en /carta aparecerá acá.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {datos.topPlatos.map((plato, idx) => {
                        const pct =
                          datos.maxClicsZona > 0
                            ? Math.max(8, Math.round((plato.clics / datos.maxClicsZona) * 100))
                            : 0
                        const entradasVariantes = Object.entries(plato.variantes)
                        return (
                          <li key={plato.clave} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="min-w-0 flex-1 truncate font-bold text-slate-700 dark:text-slate-200">
                                <span className="mr-1.5 text-[10px] font-black text-slate-400">
                                  #{idx + 1}
                                </span>
                                {plato.nombre}
                              </span>
                              <span className="shrink-0 tabular-nums text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                                {plato.clics} {plato.clics === 1 ? 'clic' : 'clics'}
                                {plato.envios > 0 && (
                                  <span className="ml-1.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                                    · {plato.envios} ped.
                                  </span>
                                )}
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-chefsy transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            {entradasVariantes.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {entradasVariantes.map(([varNombre, cant]) => (
                                  <span
                                    key={varNombre}
                                    className="rounded-md bg-violet-100 dark:bg-violet-950/60 px-1.5 py-0.5 text-[10px] font-bold text-violet-700 dark:text-violet-300"
                                  >
                                    {varNombre}: {cant}
                                  </span>
                                ))}
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>

                {/* Mapa de calor por hoja */}
                <div className="space-y-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 p-3 bg-slate-50/40 dark:bg-slate-950/50">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Mapa de calor sobre la hoja
                    </p>
                    <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                      <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" /> Bajo
                      <span className="inline-block w-2 h-2 rounded-full bg-amber-500 ml-1" /> Medio
                      <span className="inline-block w-2 h-2 rounded-full bg-rose-500 ml-1" /> Alto
                    </div>
                  </div>

                  {hojasConZonas.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400">
                      Escaneá o marcá zonas en al menos una hoja para ver el mapa de calor.
                    </p>
                  ) : (
                    <>
                      {hojasConZonas.length > 1 && (
                        <div className="flex flex-wrap gap-1.5">
                          {hojasConZonas.map((h, i) => (
                            <button
                              key={h.id}
                              type="button"
                              onClick={() => setHojaMapaId(h.id)}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-colors cursor-pointer ${
                                hojaMapaActiva?.id === h.id
                                  ? 'bg-chefsy text-white'
                                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {h.titulo.trim() || `Hoja ${i + 1}`}
                            </button>
                          ))}
                        </div>
                      )}

                      {hojaMapaActiva && (
                        <div className="relative mx-auto w-full max-w-xs overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white">
                          <img
                            src={hojaMapaActiva.imagenUrl}
                            alt={hojaMapaActiva.titulo || 'Mapa de calor de hoja'}
                            className="block w-full h-auto"
                          />
                          {(hojaMapaActiva.zonasPedido || []).map((zona) => {
                            const metrica = datos.porZona[`${hojaMapaActiva.id}:${zona.id}`]
                            const clics = metrica?.clics || 0
                            const estilo = estiloCalorZona(clics, datos.maxClicsZona)
                            return (
                              <div
                                key={zona.id}
                                title={`${zona.nombre}: ${clics} clics`}
                                className="absolute rounded border-2 flex items-start justify-end p-0.5"
                                style={{
                                  left: `${zona.x}%`,
                                  top: `${zona.y}%`,
                                  width: `${zona.ancho}%`,
                                  height: `${zona.alto}%`,
                                  backgroundColor: estilo.bg,
                                  borderColor: estilo.border,
                                }}
                              >
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[9px] font-black tabular-nums leading-none shadow-sm ${estilo.badge}`}
                                >
                                  {clics}
                                </span>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  )
}
