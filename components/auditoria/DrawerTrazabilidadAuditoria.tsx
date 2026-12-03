'use client'

import React from 'react'
import { X, Clock, Bike, Store, UtensilsCrossed } from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import type { PedidoAuditado } from '@/lib/auditoria-noche'

export interface ConceptoTrazabilidad {
  titulo: string
  subtitulo: string
  montoTotal: number
  items: Array<{
    id: string
    titulo: string
    detalle: string
    hora?: string
    monto: number
    esNegativo?: boolean
    badge?: string
    pedido?: PedidoAuditado
  }>
}

interface PropsDrawerTrazabilidad {
  concepto: ConceptoTrazabilidad | null
  onCerrar: () => void
}

export default function DrawerTrazabilidadAuditoria({
  concepto,
  onCerrar,
}: PropsDrawerTrazabilidad) {
  if (!concepto) return null

  const totalItems = concepto.items.length

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/70 backdrop-blur-[2px] animate-in fade-in duration-150 print:hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCerrar()
      }}
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#1e1e1e] h-full shadow-2xl border-l border-slate-200 dark:border-[#333] flex flex-col animate-in slide-in-from-right duration-200">
        <div className="p-5 border-b border-slate-200 dark:border-[#333] flex items-start justify-between gap-3 bg-slate-50 dark:bg-[#252525]">
          <div>
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Detalle paso a paso
            </span>
            <h3 className="text-base font-black text-slate-900 dark:text-slate-100 mt-0.5">
              {concepto.titulo}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {concepto.subtitulo}
            </p>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            className="p-2 rounded-xl bg-white dark:bg-[#333] border border-slate-200 dark:border-[#444] text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-5 py-3 bg-emerald-50/70 dark:bg-emerald-950/25 border-b border-emerald-200/70 dark:border-emerald-900/40 flex items-center justify-between">
          <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
            {totalItems === 1 ? '1 movimiento en este total' : `${totalItems} movimientos en este total`}
          </span>
          <span className="text-base font-black text-emerald-900 dark:text-emerald-200">
            {formatearPrecio(concepto.montoTotal)}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {totalItems === 0 ? (
            <p className="text-xs text-slate-400 text-center py-10">
              No hubo movimientos de este tipo en la noche.
            </p>
          ) : (
            concepto.items.map((item) => (
              <div
                key={item.id}
                className="bg-slate-50 dark:bg-[#252525] border border-slate-200/80 dark:border-[#363636] rounded-xl p-3 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-black text-slate-800 dark:text-slate-100">
                        {item.titulo}
                      </span>
                      {item.badge && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-[#383838] text-slate-600 dark:text-slate-300">
                          {item.badge}
                        </span>
                      )}
                    </div>
                    {item.hora && (
                      <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 mt-0.5">
                        <Clock size={10} /> {item.hora}
                      </span>
                    )}
                  </div>
                  <span
                    className={cn(
                      'text-sm font-black shrink-0',
                      item.esNegativo
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    )}
                  >
                    {item.esNegativo ? '-' : ''}
                    {formatearPrecio(item.monto)}
                  </span>
                </div>

                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                  {item.detalle}
                </p>

                {item.pedido && (
                  <div className="pt-1.5 border-t border-slate-200/70 dark:border-[#333] flex items-center justify-between text-[10px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      {item.pedido.tipoEntrega === 'delivery' ? (
                        <Bike size={11} className="text-blue-500" />
                      ) : item.pedido.tipoEntrega === 'retiro' ? (
                        <Store size={11} className="text-amber-500" />
                      ) : (
                        <UtensilsCrossed size={11} className="text-purple-500" />
                      )}
                      {item.pedido.tipoEntrega === 'delivery'
                        ? `Delivery (${item.pedido.cadete_nombre || 'Sin cadete'})`
                        : item.pedido.tipoEntrega === 'retiro'
                        ? 'Retiro en local'
                        : 'Salón'}
                    </span>
                    <span className="font-mono">Pedido #{item.pedido.id.slice(-4).toUpperCase()}</span>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
