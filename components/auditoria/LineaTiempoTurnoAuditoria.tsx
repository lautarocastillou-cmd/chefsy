'use client'

import React from 'react'
import { Clock } from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import type { LineaTiempoTurno } from '@/lib/auditoria-noche'

interface PropsLineaTiempoTurno {
  lineaTiempo: LineaTiempoTurno
  modo: 'en_vivo' | 'fecha'
  cajaInicial: number
}

function formatearDuracion(mins: number): string {
  if (mins < 60) return `${mins} min`
  const h = Math.floor(mins / 60)
  const rest = mins % 60
  return rest > 0 ? `${h} h ${rest} min` : `${h} h`
}

export default function LineaTiempoTurnoAuditoria({
  lineaTiempo,
  modo,
  cajaInicial,
}: PropsLineaTiempoTurno) {
  const durCierre =
    lineaTiempo.minutosTrasUltimoPedido !== null
      ? formatearDuracion(lineaTiempo.minutosTrasUltimoPedido)
      : null

  return (
    <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs sm:text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
          <Clock size={15} className="text-sky-500 shrink-0" />
          Línea de tiempo del turno
        </h2>

        {modo === 'en_vivo' ? (
          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
            En curso
          </span>
        ) : lineaTiempo.cierreTardio && durCierre ? (
          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
            Cerró tarde (+{durCierre})
          </span>
        ) : lineaTiempo.cerradoPor ? (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#333] text-slate-600 dark:text-slate-300">
            Cerró {lineaTiempo.cerradoPor}
          </span>
        ) : null}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="bg-slate-50 dark:bg-[#1e1e1e] rounded-xl p-2.5 border border-slate-100 dark:border-[#333] min-w-0">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">Apertura</span>
          <strong className="text-sm font-black text-slate-800 dark:text-slate-100 tabular-nums block mt-0.5">
            {lineaTiempo.aperturaCajaHora || 'Sin registro'}
          </strong>
          <span className="text-[10px] text-slate-400 truncate block">
            {lineaTiempo.aperturaCajaHora
              ? `Cambio ${formatearPrecio(cajaInicial)}`
              : 'Solo turno actual'}
          </span>
        </div>

        <div className="bg-slate-50 dark:bg-[#1e1e1e] rounded-xl p-2.5 border border-slate-100 dark:border-[#333] min-w-0">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">Primer pedido</span>
          <strong className="text-sm font-black text-slate-800 dark:text-slate-100 tabular-nums block mt-0.5">
            {lineaTiempo.primerPedidoHora || '—'}
          </strong>
          <span className="text-[10px] text-slate-400 truncate block">
            {lineaTiempo.primerPedidoCliente || 'Sin pedidos'}
          </span>
        </div>

        <div className="bg-slate-50 dark:bg-[#1e1e1e] rounded-xl p-2.5 border border-slate-100 dark:border-[#333] min-w-0">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">Último pedido</span>
          <strong className="text-sm font-black text-slate-800 dark:text-slate-100 tabular-nums block mt-0.5">
            {lineaTiempo.ultimoPedidoHora || '—'}
          </strong>
          <span className="text-[10px] text-slate-400 truncate block">
            {lineaTiempo.ultimoPedidoCliente || 'Sin pedidos'}
          </span>
        </div>

        <div className="bg-slate-50 dark:bg-[#1e1e1e] rounded-xl p-2.5 border border-slate-100 dark:border-[#333] min-w-0">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">Cierre</span>
          <strong className="text-sm font-black text-slate-800 dark:text-slate-100 tabular-nums block mt-0.5">
            {modo === 'en_vivo'
              ? 'Abierto'
              : lineaTiempo.cierreRegistroPosterior
              ? 'Reg. posterior'
              : lineaTiempo.cierreHora || 'Sin hora'}
          </strong>
          <span className="text-[10px] text-slate-400 truncate block">
            {modo === 'en_vivo'
              ? 'Turno en curso'
              : lineaTiempo.cerradoPor
              ? `Por ${lineaTiempo.cerradoPor}`
              : durCierre
              ? `+${durCierre} del último`
              : 'Sin dato de cierre'}
          </span>
        </div>
      </div>

      {lineaTiempo.bacheMasLargo && (
        <div className="bg-slate-50 dark:bg-[#1e1e1e] border border-slate-100 dark:border-[#333] rounded-xl px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
          <span>
            Pausa más larga sin pedidos:{' '}
            <strong className="text-slate-800 dark:text-slate-100">
              {lineaTiempo.bacheMasLargo.desdeHora} a {lineaTiempo.bacheMasLargo.hastaHora}
            </strong>
          </span>
          <span
            className={cn(
              'px-2 py-0.5 rounded-md text-[10px] font-black shrink-0',
              lineaTiempo.bacheMasLargo.minutos >= 60
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                : 'bg-slate-200 text-slate-700 dark:bg-[#333] dark:text-slate-200'
            )}
          >
            {lineaTiempo.bacheMasLargo.minutos} min
          </span>
        </div>
      )}

      {lineaTiempo.cierreTardio && durCierre && (
        <div className="bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/50 rounded-xl px-3 py-2 text-[11px] font-bold text-amber-800 dark:text-amber-300">
          Cerró {durCierre} después del último pedido ({lineaTiempo.ultimoPedidoHora} →{' '}
          {lineaTiempo.cierreHora}).
        </div>
      )}
    </section>
  )
}
