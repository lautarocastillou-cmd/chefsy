'use client'

import React from 'react'
import { X, Clock, Bike, Store, UtensilsCrossed, CheckCircle2 } from 'lucide-react'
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
  esAdmin?: boolean
  confirmandoIds?: Record<string, boolean>
  confirmadasLocales?: Record<string, boolean>
  errorConfirmacionIds?: Record<string, string>
  onConfirmarTransferencia?: (pedidoId: string) => Promise<boolean>
  onCerrar: () => void
}

export default function DrawerTrazabilidadAuditoria({
  concepto,
  esAdmin = false,
  confirmandoIds = {},
  confirmadasLocales = {},
  errorConfirmacionIds = {},
  onConfirmarTransferencia,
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
            aria-label="Cerrar detalle"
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
            concepto.items.map((item) => {
              const ped = item.pedido
              const tieneTr = Boolean(ped && ped.desglosePago.transferencia > 0)
              const estaConfirmada = Boolean(
                ped && (ped.pago_confirmado || confirmadasLocales[ped.id])
              )
              const confirmando = Boolean(ped && confirmandoIds[ped.id])
              const errorPedido = ped ? errorConfirmacionIds[ped.id] : undefined

              return (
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
                          <span
                            className={cn(
                              'text-[10px] font-bold px-1.5 py-0.5 rounded',
                              tieneTr && estaConfirmada
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                : 'bg-slate-200 dark:bg-[#383838] text-slate-600 dark:text-slate-300'
                            )}
                          >
                            {tieneTr && estaConfirmada ? 'Confirmada ✓' : item.badge}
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

                  {ped && (
                    <div className="pt-2 border-t border-slate-200/70 dark:border-[#333] flex items-center justify-between gap-2 flex-wrap text-[10px] text-slate-500">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="inline-flex items-center gap-1">
                          {ped.tipoEntrega === 'delivery' ? (
                            <Bike size={11} className="text-blue-500" />
                          ) : ped.tipoEntrega === 'retiro' ? (
                            <Store size={11} className="text-amber-500" />
                          ) : (
                            <UtensilsCrossed size={11} className="text-purple-500" />
                          )}
                          {ped.tipoEntrega === 'delivery'
                            ? `Delivery (${ped.cadete_nombre || 'Sin cadete'})`
                            : ped.tipoEntrega === 'retiro'
                            ? 'Retiro en local'
                            : 'Salón'}
                        </span>
                        <span className="font-mono">Pedido #{ped.id.slice(-4).toUpperCase()}</span>
                      </div>

                      {tieneTr && esAdmin && onConfirmarTransferencia && (
                        <div className="shrink-0">
                          {estaConfirmada ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 size={12} /> Confirmada ✓
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={confirmando}
                              onClick={() => onConfirmarTransferencia(ped.id)}
                              className="px-3 py-1.5 min-h-[34px] rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer transition-colors"
                            >
                              {confirmando ? 'Confirmando...' : 'Confirmar'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {errorPedido && (
                    <p className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                      {errorPedido}
                    </p>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
