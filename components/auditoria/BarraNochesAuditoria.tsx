'use client'

import React, { useMemo, useState } from 'react'
import {
  Calendar,
  Zap,
  RefreshCw,
  Copy,
  Check,
  Printer,
  CheckCircle2,
  Lock,
  AlertTriangle,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'

export interface NocheRecienteItem {
  fecha: string
  facturacion: number
  pedidos: number
  estado: 'en_vivo' | 'cerrada' | 'auditada'
  diferenciaCaja: number | null
}

interface PropsBarraNochesAuditoria {
  modo: 'en_vivo' | 'fecha'
  fechaSeleccionada: string
  nochesRecientes: NocheRecienteItem[]
  cargando: boolean
  copiado: boolean
  auditado: boolean
  migracionPendiente: boolean
  migracionCortesiasPendiente?: boolean
  migracionSobrePendiente?: boolean
  migracionAdelantosPendiente?: boolean
  esAdmin?: boolean
  indicadorEnVivo?: React.ReactNode
  onCambiarModo: (modo: 'en_vivo' | 'fecha') => void
  onSeleccionarFecha: (fecha: string) => void
  onRefrescar: () => void
  onCopiarWhatsApp: () => void
  onImprimir: () => void
}

function formatearDiaCorto(fechaStr: string): { dia: string; fecha: string } {
  const dt = new Date(fechaStr + 'T12:00:00')
  if (isNaN(dt.getTime())) return { dia: '', fecha: fechaStr }
  const dia = dt.toLocaleDateString('es-AR', { weekday: 'short' }).replace('.', '')
  const fecha = dt.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })
  return { dia: dia.charAt(0).toUpperCase() + dia.slice(1), fecha }
}

function sumarDiasLocal(fechaStr: string, dias: number): string {
  const [y, m, d] = fechaStr.split('-').map(Number)
  if (!y || !m || !d) return fechaStr
  const dt = new Date(Date.UTC(y, m - 1, d + dias))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`
}

export default function BarraNochesAuditoria({
  modo,
  fechaSeleccionada,
  nochesRecientes,
  cargando,
  copiado,
  auditado,
  migracionPendiente,
  migracionCortesiasPendiente = false,
  migracionSobrePendiente = false,
  migracionAdelantosPendiente = false,
  esAdmin = false,
  indicadorEnVivo,
  onCambiarModo,
  onSeleccionarFecha,
  onRefrescar,
  onCopiarWhatsApp,
  onImprimir,
}: PropsBarraNochesAuditoria) {
  const [listaAbiertaMovil, setListaAbiertaMovil] = useState(false)

  const fechaLegible = (() => {
    const dt = new Date(fechaSeleccionada + 'T12:00:00')
    if (isNaN(dt.getTime())) return fechaSeleccionada
    const txt = dt.toLocaleDateString('es-AR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
    return txt.charAt(0).toUpperCase() + txt.slice(1)
  })()

  const { dia: diaCortoActual, fecha: fechaCortaActual } = formatearDiaCorto(fechaSeleccionada)

  const indiceActual = useMemo(
    () => nochesRecientes.findIndex((n) => n.fecha === fechaSeleccionada),
    [nochesRecientes, fechaSeleccionada]
  )

  const fechaMasReciente = nochesRecientes[0]?.fecha || fechaSeleccionada
  const esMasReciente =
    modo === 'en_vivo' || (indiceActual === 0 && nochesRecientes.length > 0) || fechaSeleccionada >= fechaMasReciente

  const seleccionarNoche = (n: NocheRecienteItem) => {
    if (n.estado === 'en_vivo') {
      onCambiarModo('en_vivo')
      onSeleccionarFecha(n.fecha)
    } else {
      onCambiarModo('fecha')
      onSeleccionarFecha(n.fecha)
    }
    setListaAbiertaMovil(false)
  }

  const irAnterior = () => {
    if (indiceActual >= 0 && indiceActual + 1 < nochesRecientes.length) {
      seleccionarNoche(nochesRecientes[indiceActual + 1])
    } else {
      onCambiarModo('fecha')
      onSeleccionarFecha(sumarDiasLocal(fechaSeleccionada, -1))
    }
  }

  const irSiguiente = () => {
    if (esMasReciente) return
    if (indiceActual > 0) {
      seleccionarNoche(nochesRecientes[indiceActual - 1])
    } else {
      const siguiente = sumarDiasLocal(fechaSeleccionada, 1)
      const enVivo = nochesRecientes.find((n) => n.estado === 'en_vivo')
      if (enVivo && siguiente >= enVivo.fecha) {
        seleccionarNoche(enVivo)
      } else {
        onCambiarModo('fecha')
        onSeleccionarFecha(siguiente)
      }
    }
  }

  const irAHoy = () => {
    const enVivo = nochesRecientes.find((n) => n.estado === 'en_vivo')
    onCambiarModo('en_vivo')
    if (enVivo) onSeleccionarFecha(enVivo.fecha)
    setListaAbiertaMovil(false)
  }

  const archivosPendientes: string[] = []
  if (migracionPendiente) archivosPendientes.push('008_auditoria_nocturna.sql')
  if (migracionCortesiasPendiente) archivosPendientes.push('009_auditoria_cortesias_y_movimientos.sql')
  if (migracionSobrePendiente || migracionAdelantosPendiente) {
    archivosPendientes.push('010_auditoria_sobre_y_adelantos.sql')
  }

  return (
    <div className="space-y-3">
      {/* ── MÓVIL: Cabecera compacta + navegación paso a paso + desplegable ── */}
      <div className="md:hidden bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-3.5 shadow-sm space-y-3 print:hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0">
              <ShieldCheck size={18} />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-black text-slate-900 dark:text-slate-100 truncate">
                Control de la noche
              </h1>
              <div className="flex items-center flex-wrap gap-1.5 mt-0.5">
                {modo === 'en_vivo' ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Turno abierto
                  </span>
                ) : auditado ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-sky-700 dark:text-sky-400">
                    <CheckCircle2 size={11} /> Revisada ✓
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    <Lock size={11} /> Cerrada · Sin revisar
                  </span>
                )}
                {modo === 'en_vivo' && indicadorEnVivo && (
                  <>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    {indicadorEnVivo}
                  </>
                )}
                {copiado && (
                  <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                    ¡Copiado!
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onRefrescar}
              disabled={cargando}
              aria-label="Actualizar datos"
              className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-[#2f2f2f] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#444] flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={16} className={cn(cargando && 'animate-spin')} />
            </button>
            <button
              type="button"
              onClick={onCopiarWhatsApp}
              aria-label="Copiar resumen para WhatsApp"
              className={cn(
                'w-10 h-10 rounded-xl border flex items-center justify-center cursor-pointer transition-colors',
                copiado
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-slate-100 dark:bg-[#2f2f2f] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#444]'
              )}
            >
              {copiado ? <Check size={16} /> : <Copy size={16} />}
            </button>
            <button
              type="button"
              onClick={onImprimir}
              aria-label="Imprimir o guardar PDF"
              className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white flex items-center justify-center cursor-pointer"
            >
              <Printer size={16} />
            </button>
          </div>
        </div>

        {/* Barra paso a paso: ‹ Anterior | Fecha actual | Siguiente › */}
        <div className="grid grid-cols-[auto_1fr_auto] items-center gap-1.5">
          <button
            type="button"
            onClick={irAnterior}
            disabled={cargando}
            className="min-h-[44px] px-2.5 rounded-xl bg-slate-100 dark:bg-[#2f2f2f] border border-slate-200 dark:border-[#444] text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-0.5 shrink-0 cursor-pointer disabled:opacity-40"
          >
            <ChevronLeft size={15} />
            <span>Anterior</span>
          </button>

          <button
            type="button"
            onClick={() => setListaAbiertaMovil((v) => !v)}
            className="min-h-[44px] px-2.5 rounded-xl bg-slate-50 dark:bg-[#1e1e1e] border border-slate-200 dark:border-[#444] flex flex-col items-center justify-center min-w-0 cursor-pointer"
          >
            <span className="text-xs font-black text-slate-900 dark:text-slate-100 truncate">
              {diaCortoActual} {fechaCortaActual}
            </span>
            <span
              className={cn(
                'text-[10px] font-extrabold uppercase truncate',
                modo === 'en_vivo'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : auditado
                  ? 'text-sky-600 dark:text-sky-400'
                  : 'text-amber-600 dark:text-amber-400'
              )}
            >
              {modo === 'en_vivo' ? 'HOY · En vivo' : auditado ? 'Revisada ✓' : 'Sin revisar'}
            </span>
          </button>

          <button
            type="button"
            onClick={irSiguiente}
            disabled={esMasReciente || cargando}
            className="min-h-[44px] px-2.5 rounded-xl bg-slate-100 dark:bg-[#2f2f2f] border border-slate-200 dark:border-[#444] text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-0.5 shrink-0 cursor-pointer disabled:opacity-40"
          >
            <span>Siguiente</span>
            <ChevronRight size={15} />
          </button>
        </div>

        {/* Fila rápida: Ver otras noches + Ir a hoy */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setListaAbiertaMovil((v) => !v)}
            className="flex-1 min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#2f2f2f] border border-slate-200 dark:border-[#444] text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              <Calendar size={14} className="text-slate-400" />
              {listaAbiertaMovil ? 'Ocultar noches' : 'Ver otras noches'}
            </span>
            {listaAbiertaMovil ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>

          {modo !== 'en_vivo' && (
            <button
              type="button"
              onClick={irAHoy}
              className="shrink-0 min-h-[40px] px-3 rounded-xl bg-emerald-600 active:bg-emerald-700 text-white text-xs font-black flex items-center gap-1 cursor-pointer"
            >
              <Zap size={13} />
              Ir a hoy
            </button>
          )}
        </div>

        {/* Panel desplegable con fecha + últimas noches */}
        {listaAbiertaMovil && (
          <div className="pt-2 border-t border-slate-100 dark:border-[#363636] space-y-2.5">
            <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#1e1e1e] border border-slate-200 dark:border-[#444] rounded-xl px-3 py-1.5">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                Elegir otra fecha:
              </span>
              <input
                type="date"
                value={fechaSeleccionada}
                onChange={(e) => {
                  if (e.target.value) {
                    onCambiarModo('fecha')
                    onSeleccionarFecha(e.target.value)
                    setListaAbiertaMovil(false)
                  }
                }}
                className="min-h-[36px] bg-transparent border-none text-xs font-black text-slate-800 dark:text-slate-100 outline-none cursor-pointer"
              />
            </div>

            {nochesRecientes.length > 0 && (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-[#333] border border-slate-100 dark:border-[#363636] rounded-xl">
                {nochesRecientes.map((n) => {
                  const { dia, fecha } = formatearDiaCorto(n.fecha)
                  const activa =
                    (n.estado === 'en_vivo' && modo === 'en_vivo') ||
                    (n.fecha === fechaSeleccionada && (modo === 'fecha' || n.estado === 'en_vivo'))
                  return (
                    <button
                      key={`mob_${n.fecha}_${n.estado}`}
                      type="button"
                      onClick={() => seleccionarNoche(n)}
                      className={cn(
                        'w-full min-h-[52px] px-3 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors',
                        activa
                          ? 'bg-emerald-50 dark:bg-emerald-950/30'
                          : 'bg-white dark:bg-[#222] hover:bg-slate-50 dark:hover:bg-[#2c2c2c]'
                      )}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-black text-slate-800 dark:text-slate-100">
                            {dia} {fecha}
                          </span>
                          {n.estado === 'en_vivo' ? (
                            <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                              HOY
                            </span>
                          ) : n.estado === 'auditada' ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300">
                              Revisada ✓
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                              Sin revisar
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {n.pedidos === 1 ? '1 pedido' : `${n.pedidos} pedidos`}
                        </span>
                      </div>

                      <div className="text-right shrink-0">
                        <strong className="text-xs font-black text-slate-900 dark:text-slate-100 block">
                          {formatearPrecio(n.facturacion)}
                        </strong>
                        {n.diferenciaCaja !== null && (
                          <span
                            className={cn(
                              'text-[10px] font-bold',
                              n.diferenciaCaja === 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : n.diferenciaCaja > 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                            )}
                          >
                            {n.diferenciaCaja === 0
                              ? 'Cierra justo'
                              : n.diferenciaCaja > 0
                              ? `Sobran +${formatearPrecio(n.diferenciaCaja)}`
                              : `Faltan ${formatearPrecio(n.diferenciaCaja)}`}
                          </span>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── DESKTOP: Cabecera amplia + tira rápida horizontal ── */}
      <div className="hidden md:block space-y-3">
        <div className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="p-2.5 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0">
              <ShieldCheck size={24} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
                  Resumen y Control de la Noche
                </h1>
                {modo === 'en_vivo' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> Turno abierto
                  </span>
                ) : auditado ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30">
                    <CheckCircle2 size={11} /> Revisada
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase bg-slate-200 dark:bg-[#3a3a3a] text-slate-600 dark:text-slate-300">
                    <Lock size={11} /> Cerrada · Sin revisar
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
                <span>{fechaLegible} · Toda la plata, los pedidos y los gastos de la noche</span>
                {modo === 'en_vivo' && indicadorEnVivo && (
                  <>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    {indicadorEnVivo}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#2f2f2f] p-1 rounded-xl border border-slate-200 dark:border-[#444] text-xs">
              <button
                type="button"
                onClick={() => onCambiarModo('en_vivo')}
                className={cn(
                  'px-2.5 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 cursor-pointer',
                  modo === 'en_vivo'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                )}
              >
                <Zap size={13} />
                <span>Hoy (en vivo)</span>
              </button>
              <button
                type="button"
                onClick={() => onCambiarModo('fecha')}
                className={cn(
                  'px-2.5 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 cursor-pointer',
                  modo === 'fecha'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                )}
              >
                <Calendar size={13} />
                <span>Otra noche</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 border border-slate-200 dark:border-[#444] rounded-xl px-2.5 py-1.5 bg-slate-50 dark:bg-[#2f2f2f]">
              <Calendar size={14} className="text-slate-400" />
              <input
                type="date"
                value={fechaSeleccionada}
                onChange={(e) => {
                  if (e.target.value) {
                    onCambiarModo('fecha')
                    onSeleccionarFecha(e.target.value)
                  }
                }}
                className="bg-transparent border-none text-xs outline-none text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
              />
            </div>

            <button
              type="button"
              onClick={onRefrescar}
              disabled={cargando}
              className="p-2 rounded-xl bg-slate-100 dark:bg-[#2f2f2f] hover:bg-slate-200 dark:hover:bg-[#3a3a3a] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#444] transition-colors cursor-pointer disabled:opacity-50"
              title="Actualizar datos"
            >
              <RefreshCw size={15} className={cn(cargando && 'animate-spin')} />
            </button>

            <button
              type="button"
              onClick={onCopiarWhatsApp}
              className={cn(
                'px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border',
                copiado
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white dark:bg-[#2f2f2f] hover:bg-slate-50 dark:hover:bg-[#3a3a3a] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#444]'
              )}
            >
              {copiado ? <Check size={14} /> : <Copy size={14} />}
              <span>{copiado ? '¡Copiado!' : 'Copiar para WhatsApp'}</span>
            </button>

            <button
              type="button"
              onClick={onImprimir}
              className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
            >
              <Printer size={14} />
              <span>Imprimir / PDF</span>
            </button>
          </div>
        </div>

        {nochesRecientes.length > 0 && (
          <div className="space-y-1.5 print:hidden">
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 px-1">
              Últimas noches (tocá una para verla):
            </p>
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {nochesRecientes.map((n) => {
                const { dia, fecha } = formatearDiaCorto(n.fecha)
                const activa =
                  (n.estado === 'en_vivo' && modo === 'en_vivo') ||
                  (n.fecha === fechaSeleccionada && (modo === 'fecha' || n.estado === 'en_vivo'))
                return (
                  <button
                    key={`${n.fecha}_${n.estado}`}
                    type="button"
                    onClick={() => seleccionarNoche(n)}
                    className={cn(
                      'shrink-0 px-3 py-2 rounded-xl border text-left transition-all cursor-pointer min-w-[138px]',
                      activa
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : 'bg-white dark:bg-[#252525] border-slate-200/80 dark:border-[#3d3d3d] hover:border-emerald-400 text-slate-700 dark:text-slate-200'
                    )}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className={cn('text-[10px] font-extrabold uppercase', activa ? 'text-emerald-100' : 'text-slate-400')}>
                        {dia} {fecha}
                      </span>
                      {n.estado === 'en_vivo' ? (
                        <span className="text-[9px] font-black px-1.5 py-0.2 rounded bg-emerald-400/30 text-white">
                          HOY
                        </span>
                      ) : n.estado === 'auditada' ? (
                        <CheckCircle2 size={12} className={activa ? 'text-white' : 'text-sky-500'} />
                      ) : null}
                    </div>
                    <p className="text-xs font-black mt-0.5">{formatearPrecio(n.facturacion)}</p>
                    <p className={cn('text-[10px]', activa ? 'text-emerald-100' : 'text-slate-400')}>
                      {n.pedidos === 1 ? '1 ped.' : `${n.pedidos} ped.`}
                      {n.diferenciaCaja !== null && n.diferenciaCaja !== 0
                        ? n.diferenciaCaja > 0
                          ? ` · Sobran +${formatearPrecio(n.diferenciaCaja)}`
                          : ` · Faltan ${formatearPrecio(n.diferenciaCaja)}`
                        : ''}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Aviso discreto solo para admin si falta alguna migración */}
      {archivosPendientes.length > 0 && esAdmin && (
        <div
          className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-xl px-4 py-2.5 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300 print:hidden"
          title={`Pendiente en Supabase: ${archivosPendientes.join(', ')}`}
        >
          <AlertTriangle size={16} className="shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            {migracionPendiente
              ? 'Falta activar una actualización en la base para guardar gastos, conteo de caja y cortesías'
              : 'Falta activar la actualización de cortesías, proveedores y adelantos en la base'}{' '}
            ({archivosPendientes.join(', ')}).
          </span>
        </div>
      )}
    </div>
  )
}
