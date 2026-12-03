'use client'

import React from 'react'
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
  esAdmin?: boolean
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

export default function BarraNochesAuditoria({
  modo,
  fechaSeleccionada,
  nochesRecientes,
  cargando,
  copiado,
  auditado,
  migracionPendiente,
  esAdmin = false,
  onCambiarModo,
  onSeleccionarFecha,
  onRefrescar,
  onCopiarWhatsApp,
  onImprimir,
}: PropsBarraNochesAuditoria) {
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

  return (
    <div className="space-y-3">
      {/* Cabecera principal */}
      <div className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="p-2.5 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0">
            <ShieldCheck size={24} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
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
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
              {fechaLegible} · Toda la plata, los pedidos y los gastos de la noche
            </p>
          </div>
        </div>

        {/* Controles */}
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
            <span className="hidden sm:inline">{copiado ? '¡Copiado!' : 'Copiar para WhatsApp'}</span>
          </button>

          <button
            type="button"
            onClick={onImprimir}
            className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
          >
            <Printer size={14} />
            <span className="hidden sm:inline">Imprimir / PDF</span>
          </button>
        </div>
      </div>

      {/* Tira rápida de últimas noches */}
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
                  onClick={() => {
                    if (n.estado === 'en_vivo') {
                      onCambiarModo('en_vivo')
                      onSeleccionarFecha(n.fecha)
                    } else {
                      onCambiarModo('fecha')
                      onSeleccionarFecha(n.fecha)
                    }
                  }}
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

      {/* Aviso discreto solo para admin si falta la migración 008 */}
      {migracionPendiente && esAdmin && (
        <div
          className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-xl px-4 py-2.5 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300 print:hidden"
          title="Archivo pendiente: supabase/migrations/008_auditoria_nocturna.sql"
        >
          <AlertTriangle size={16} className="shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            Falta activar una actualización para guardar gastos, conteo de caja y el visto bueno de la noche. Avisale a soporte técnico (migración 008).
          </span>
        </div>
      )}
    </div>
  )
}
