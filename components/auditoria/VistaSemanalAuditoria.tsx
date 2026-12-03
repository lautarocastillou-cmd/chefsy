'use client'

import React from 'react'
import { Calendar, CheckCircle2, ArrowRight, Wallet, ShieldCheck } from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import type { DiaResumenSemanal, ResumenSemanalAuditoria } from '@/lib/auditoria-noche'

interface PropsVistaSemanal {
  resumen: ResumenSemanalAuditoria | null
  migracionPendiente?: boolean
  onAbrirNoche: (dia: DiaResumenSemanal) => void
}

function formatearFechaLarga(fechaStr: string): string {
  const dt = new Date(fechaStr + 'T12:00:00')
  if (isNaN(dt.getTime())) return fechaStr
  const dia = dt.toLocaleDateString('es-AR', { weekday: 'long' })
  const dm = dt.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })
  return `${dia.charAt(0).toUpperCase() + dia.slice(1)} ${dm}`
}

function BadgeEstadoDia({ estado }: { estado: DiaResumenSemanal['estado'] }) {
  if (estado === 'en_vivo') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
        Turno abierto
      </span>
    )
  }
  if (estado === 'auditada') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30">
        <CheckCircle2 size={10} /> Revisada ✓
      </span>
    )
  }
  if (estado === 'cerrada') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
        Sin revisar
      </span>
    )
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-[#333] text-slate-400">
      Sin actividad
    </span>
  )
}

function textoDiferenciaDia(dif: number | null): { texto: string; clase: string } {
  if (dif === null) {
    return { texto: 'Sin contar billetes', clase: 'text-slate-400' }
  }
  if (dif === 0) {
    return { texto: 'Caja justa ✓', clase: 'text-emerald-600 dark:text-emerald-400 font-bold' }
  }
  if (dif > 0) {
    return {
      texto: `Sobran +${formatearPrecio(dif)}`,
      clase: 'text-amber-600 dark:text-amber-400 font-bold',
    }
  }
  return {
    texto: `Faltan ${formatearPrecio(dif)}`,
    clase: 'text-rose-600 dark:text-rose-400 font-bold',
  }
}

export default function VistaSemanalAuditoria({
  resumen,
  migracionPendiente = false,
  onAbrirNoche,
}: PropsVistaSemanal) {
  if (!resumen || resumen.dias.length === 0) {
    return (
      <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-8 text-center shadow-sm space-y-1.5">
        <Calendar size={24} className="mx-auto text-slate-400" />
        <h2 className="text-sm font-black text-slate-800 dark:text-slate-100">
          Todavía no hay noches registradas
        </h2>
        <p className="text-xs text-slate-400">
          Cuando haya ventas o cierres de caja, van a aparecer acá los últimos 7 días.
        </p>
      </section>
    )
  }

  const { totales, dias } = resumen
  const faltanRevisar = Math.max(0, totales.nochesConActividad - totales.nochesAuditadas)

  return (
    <div className="space-y-4">
      {/* Cabecera */}
      <div className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
        <div>
          <h2 className="text-sm sm:text-base font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <Calendar size={17} className="text-emerald-500" />
            Últimos 7 días
          </h2>
          <p className="text-[11px] text-slate-400">
            Tocá cualquier noche para abrir el detalle completo.
          </p>
        </div>

        {/* 4 KPIs semanales */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          <div className="bg-slate-50 dark:bg-[#1e1e1e] rounded-xl p-3 border border-slate-100 dark:border-[#333] min-w-0">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
              Venta de la semana
            </span>
            <strong className="text-lg font-black text-slate-900 dark:text-slate-100 tabular-nums truncate block mt-0.5">
              {formatearPrecio(totales.ventas)}
            </strong>
            <span className="text-[11px] text-slate-400 truncate block mt-0.5">
              {totales.pedidos} pedidos en{' '}
              {totales.nochesConActividad === 1 ? '1 noche' : `${totales.nochesConActividad} noches`}
            </span>
          </div>

          <div className="bg-slate-50 dark:bg-[#1e1e1e] rounded-xl p-3 border border-slate-100 dark:border-[#333] min-w-0">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <ShieldCheck size={12} className="text-sky-500 shrink-0" />
              Noches revisadas
            </span>
            <strong className="text-lg font-black text-slate-900 dark:text-slate-100 tabular-nums truncate block mt-0.5">
              {totales.nochesAuditadas} de {totales.nochesConActividad}
            </strong>
            <span
              className={cn(
                'text-[11px] font-bold truncate block mt-0.5',
                totales.nochesConActividad > 0 && faltanRevisar === 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              )}
            >
              {totales.nochesConActividad === 0
                ? 'Sin noches para revisar'
                : faltanRevisar === 0
                ? '¡Semana al día! ✓'
                : faltanRevisar === 1
                ? 'Falta 1 por revisar'
                : `Faltan ${faltanRevisar} por revisar`}
            </span>
          </div>

          <div className="bg-slate-50 dark:bg-[#1e1e1e] rounded-xl p-3 border border-slate-100 dark:border-[#333] min-w-0">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
              Diferencia de caja
            </span>
            {totales.diferenciaCajaAcumulada === null ? (
              <>
                <strong className="text-lg font-black text-slate-500 dark:text-slate-300 block mt-0.5">
                  Sin conteo
                </strong>
                <span className="text-[11px] text-slate-400 truncate block mt-0.5">
                  Todavía no cargaron billetes
                </span>
              </>
            ) : (
              <>
                <strong
                  className={cn(
                    'text-lg font-black tabular-nums truncate block mt-0.5',
                    totales.diferenciaCajaAcumulada === 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : totales.diferenciaCajaAcumulada > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                  )}
                >
                  {totales.diferenciaCajaAcumulada === 0
                    ? '$0 · Cierra justo'
                    : totales.diferenciaCajaAcumulada > 0
                    ? `+${formatearPrecio(totales.diferenciaCajaAcumulada)}`
                    : formatearPrecio(totales.diferenciaCajaAcumulada)}
                </strong>
                <span className="text-[11px] text-slate-400 truncate block mt-0.5">
                  En {totales.nochesConConteo}{' '}
                  {totales.nochesConConteo === 1 ? 'noche contada' : 'noches contadas'}
                </span>
              </>
            )}
          </div>

          <div className="bg-slate-50 dark:bg-[#1e1e1e] rounded-xl p-3 border border-slate-100 dark:border-[#333] min-w-0">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Wallet size={12} className="text-sky-500 shrink-0" />
              Retiros del dueño
            </span>
            <strong className="text-lg font-black text-slate-900 dark:text-slate-100 tabular-nums truncate block mt-0.5">
              {migracionPendiente ? 'No disponible' : formatearPrecio(totales.retirosDuenoTotal)}
            </strong>
            <span className="text-[11px] text-slate-400 truncate block mt-0.5">
              {migracionPendiente
                ? 'Falta activar registro de caja'
                : totales.retirosDuenoTotal === 0
                ? 'Sin retiros esta semana'
                : totales.cantidadRetirosDueno === 1
                ? '1 retiro registrado'
                : `${totales.cantidadRetirosDueno} retiros registrados`}
            </span>
          </div>
        </div>
      </div>

      {/* Móvil: Tarjetas por noche */}
      <div className="md:hidden space-y-2.5">
        {dias.map((d) => {
          const difInfo = textoDiferenciaDia(d.diferenciaCaja)
          return (
            <button
              key={d.fecha}
              type="button"
              onClick={() => onAbrirNoche(d)}
              className="w-full text-left bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] active:border-emerald-500 rounded-2xl p-3.5 shadow-xs space-y-2 cursor-pointer transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-black text-slate-800 dark:text-slate-100">
                  {formatearFechaLarga(d.fecha)}
                </span>
                <BadgeEstadoDia estado={d.estado} />
              </div>

              <div className="flex items-baseline justify-between gap-2">
                <strong className="text-lg font-black text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatearPrecio(d.ventas)}
                </strong>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {d.pedidos === 1 ? '1 pedido' : `${d.pedidos} pedidos`}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-[#333] text-[11px]">
                <span className="truncate text-slate-500 dark:text-slate-400">
                  <span className={difInfo.clase}>{difInfo.texto}</span>
                  {d.retirosDueno > 0 && (
                    <span className="text-sky-600 dark:text-sky-400 font-semibold">
                      {' '}
                      · Retiro: {formatearPrecio(d.retirosDueno)}
                    </span>
                  )}
                </span>
                <span className="font-extrabold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-0.5 shrink-0">
                  Ver noche <ArrowRight size={12} />
                </span>
              </div>
            </button>
          )
        })}
      </div>

      {/* Desktop: Tabla limpia */}
      <div className="hidden md:block bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl shadow-sm overflow-hidden">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-100 dark:border-[#363636] text-[11px] font-extrabold uppercase text-slate-400 bg-slate-50/70 dark:bg-[#222]">
              <th className="py-3 px-4">Noche</th>
              <th className="py-3 px-4">Venta real</th>
              <th className="py-3 px-4">Pedidos</th>
              <th className="py-3 px-4">Caja</th>
              <th className="py-3 px-4">Retiros dueño</th>
              <th className="py-3 px-4">Estado</th>
              <th className="py-3 px-4 text-right">Detalle</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#333]">
            {dias.map((d) => {
              const difInfo = textoDiferenciaDia(d.diferenciaCaja)
              return (
                <tr
                  key={d.fecha}
                  onClick={() => onAbrirNoche(d)}
                  className="hover:bg-emerald-50/50 dark:hover:bg-emerald-950/20 cursor-pointer transition-colors"
                >
                  <td className="py-3 px-4 font-bold text-slate-800 dark:text-slate-100">
                    {formatearFechaLarga(d.fecha)}
                  </td>
                  <td className="py-3 px-4 font-black text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatearPrecio(d.ventas)}
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                    {d.pedidos === 1 ? '1 pedido' : `${d.pedidos} pedidos`}
                  </td>
                  <td className={cn('py-3 px-4', difInfo.clase)}>{difInfo.texto}</td>
                  <td className="py-3 px-4 font-semibold text-sky-700 dark:text-sky-300 tabular-nums">
                    {d.retirosDueno > 0 ? formatearPrecio(d.retirosDueno) : '—'}
                  </td>
                  <td className="py-3 px-4">
                    <BadgeEstadoDia estado={d.estado} />
                  </td>
                  <td className="py-3 px-4 text-right font-extrabold text-emerald-600 dark:text-emerald-400">
                    Ver →
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
