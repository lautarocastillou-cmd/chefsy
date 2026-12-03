'use client'

import React from 'react'
import { AlertTriangle, CheckCircle2, Info, ArrowRight, ShieldAlert } from 'lucide-react'
import type { AlertaAuditoria } from '@/lib/auditoria-noche'
import { formatearPrecio, cn } from '@/lib/utils'

interface PropsSemaforoAlertas {
  alertas: AlertaAuditoria[]
  onVerPedidosAlerta: (alerta: AlertaAuditoria) => void
}

export default function SemaforoAlertasAuditoria({
  alertas,
  onVerPedidosAlerta,
}: PropsSemaforoAlertas) {
  if (alertas.length === 0) {
    return (
      <div
        id="semaforo-alertas"
        className="scroll-mt-32 bg-emerald-50 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/50 rounded-2xl p-4 flex items-center gap-3"
      >
        <div className="p-2 rounded-xl bg-emerald-500 text-white shrink-0">
          <CheckCircle2 size={18} />
        </div>
        <div>
          <p className="text-sm font-black text-emerald-900 dark:text-emerald-200">
            ¡Todo en orden! Cierra perfecto
          </p>
          <p className="text-xs text-emerald-700 dark:text-emerald-400">
            La caja, las transferencias, los pagos y los cadetes coinciden sin diferencias.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div id="semaforo-alertas" className="scroll-mt-32 space-y-2.5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 px-1">
        <h2 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <ShieldAlert size={14} className="text-rose-500" />
          Cosas para revisar ({alertas.length})
        </h2>
        <span className="text-[11px] text-slate-400">
          Rojo = revisar antes de cerrar · Amarillo = tener en cuenta
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {alertas.map((alerta) => {
          const esCritica = alerta.severidad === 'critica'
          const esAdv = alerta.severidad === 'advertencia'

          return (
            <div
              key={alerta.id}
              className={cn(
                'rounded-2xl border p-3.5 flex items-start justify-between gap-3 transition-all',
                esCritica
                  ? 'bg-rose-50/90 dark:bg-rose-950/25 border-rose-200 dark:border-rose-900/50'
                  : esAdv
                  ? 'bg-amber-50/90 dark:bg-amber-950/25 border-amber-200 dark:border-amber-900/50'
                  : 'bg-sky-50/90 dark:bg-sky-950/25 border-sky-200 dark:border-sky-900/50'
              )}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div
                  className={cn(
                    'p-1.5 rounded-lg shrink-0 mt-0.5',
                    esCritica
                      ? 'bg-rose-500 text-white'
                      : esAdv
                      ? 'bg-amber-500 text-white'
                      : 'bg-sky-500 text-white'
                  )}
                >
                  {esCritica || esAdv ? <AlertTriangle size={14} /> : <Info size={14} />}
                </div>
                <div className="min-w-0">
                  <p
                    className={cn(
                      'text-xs font-black',
                      esCritica
                        ? 'text-rose-900 dark:text-rose-200'
                        : esAdv
                        ? 'text-amber-900 dark:text-amber-200'
                        : 'text-sky-900 dark:text-sky-200'
                    )}
                  >
                    {alerta.titulo}
                  </p>
                  <p
                    className={cn(
                      'text-[11px] mt-0.5 leading-snug',
                      esCritica
                        ? 'text-rose-700 dark:text-rose-300'
                        : esAdv
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-sky-700 dark:text-sky-300'
                    )}
                  >
                    {alerta.descripcion}
                  </p>
                  {alerta.monto !== undefined &&
                    !['diferencia_caja', 'continuidad_caja', 'sobre_descuadrado'].includes(alerta.id) && (
                      <p className="text-xs font-black mt-1 text-slate-800 dark:text-slate-100">
                        Monto a revisar: {formatearPrecio(Math.abs(alerta.monto))}
                      </p>
                    )}
                </div>
              </div>

              {alerta.pedidoIds && alerta.pedidoIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => onVerPedidosAlerta(alerta)}
                  className="shrink-0 min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white dark:bg-[#222] border border-slate-200 dark:border-[#444] text-slate-700 dark:text-slate-200 hover:border-emerald-500 flex items-center gap-1 cursor-pointer print:hidden"
                >
                  <span>
                    {alerta.filtroRapido === 'transferencias_pendientes'
                      ? `Revisar y confirmar (${alerta.pedidoIds.length})`
                      : `Ver pedidos (${alerta.pedidoIds.length})`}
                  </span>
                  <ArrowRight size={12} />
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
