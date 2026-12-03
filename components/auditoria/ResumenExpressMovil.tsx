'use client'

import React, { useState } from 'react'
import { CheckCircle2, AlertTriangle, ArrowRight } from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import type { ReporteAuditoriaNoche } from '@/lib/auditoria-noche'

interface PropsResumenExpressMovil {
  reporte: ReporteAuditoriaNoche
  onVerAlertas: () => void
  onVerNota: () => void
  onAuditoriaActualizada: (nuevo: ReporteAuditoriaNoche['auditoriaEstado']) => void
}

export default function ResumenExpressMovil({
  reporte,
  onVerAlertas,
  onVerNota,
  onAuditoriaActualizada,
}: PropsResumenExpressMovil) {
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { cascadaCaja, resumenOperativo, alertas, auditoriaEstado, meta } = reporte
  const criticas = alertas.filter((a) => a.severidad === 'critica').length
  const totalPedidos = resumenOperativo.totalPedidosValidos

  const handleDarVistoBueno = async () => {
    if (guardando) return
    setGuardando(true)
    setError(null)
    try {
      const res = await fetch('/api/admin/auditoria-noche/revisar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fecha: meta.fecha,
          turno_tipo: meta.turnoTipo,
          auditado: true,
          notas_jefe: auditoriaEstado.notasJefe || '',
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'No se pudo guardar. Probá de nuevo.')
      }
      const data = await res.json()
      if (data.auditoriaEstado) {
        onAuditoriaActualizada(data.auditoriaEstado)
      }
    } catch (e: any) {
      setError(e?.message || 'No se pudo guardar. Probá de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section className="md:hidden bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-3.5 shadow-sm space-y-3 print:hidden">
      {/* 2 KPIs rápidos */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="bg-slate-50 dark:bg-[#1e1e1e] rounded-xl p-3 min-w-0">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
            Venta real
          </span>
          <strong className="text-lg font-black text-slate-900 dark:text-slate-100 tabular-nums truncate block mt-0.5">
            {formatearPrecio(cascadaCaja.totalGeneradoNoche)}
          </strong>
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate block mt-0.5">
            {totalPedidos === 1 ? '1 pedido' : `${totalPedidos} pedidos`}
          </span>
        </div>

        <div className="bg-slate-50 dark:bg-[#1e1e1e] rounded-xl p-3 min-w-0">
          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
            Efectivo en caja
          </span>
          {cascadaCaja.efectivoContado === null ? (
            <>
              <strong className="text-lg font-black text-slate-900 dark:text-slate-100 tabular-nums truncate block mt-0.5">
                {formatearPrecio(cascadaCaja.efectivoEsperadoEnCaja)}
              </strong>
              <span
                className={cn(
                  'text-[11px] font-bold truncate block mt-0.5',
                  meta.estadoTurno === 'en_vivo'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                )}
              >
                {meta.estadoTurno === 'en_vivo' ? 'Esperado ahora' : 'Falta contar billetes'}
              </span>
            </>
          ) : (
            <>
              <strong className="text-lg font-black text-slate-900 dark:text-slate-100 tabular-nums truncate block mt-0.5">
                {formatearPrecio(cascadaCaja.efectivoContado)}
              </strong>
              <span
                className={cn(
                  'text-[11px] font-extrabold truncate block mt-0.5',
                  cascadaCaja.diferenciaEfectivo === 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : (cascadaCaja.diferenciaEfectivo || 0) > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-rose-600 dark:text-rose-400'
                )}
              >
                {cascadaCaja.diferenciaEfectivo === 0
                  ? 'Cierra justo ✓'
                  : (cascadaCaja.diferenciaEfectivo || 0) > 0
                  ? `Sobran +${formatearPrecio(cascadaCaja.diferenciaEfectivo || 0)}`
                  : `Faltan ${formatearPrecio(cascadaCaja.diferenciaEfectivo || 0)}`}
              </span>
              <span className="text-[10px] text-slate-400 tabular-nums truncate block">
                Esperado: {formatearPrecio(cascadaCaja.efectivoEsperadoEnCaja)}
              </span>
            </>
          )}
        </div>
      </div>

      {(cascadaCaja.fondoParaManana !== null || cascadaCaja.sobreDueno !== null) && (
        <div className="bg-slate-50 dark:bg-[#1e1e1e] rounded-xl px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2 border border-slate-100 dark:border-[#333]">
          <span className="truncate">
            Se lleva Fran:{' '}
            <strong className="text-slate-800 dark:text-slate-100">
              {cascadaCaja.sobreDueno !== null ? formatearPrecio(cascadaCaja.sobreDueno) : '—'}
            </strong>
          </span>
          <span className="text-slate-300 dark:text-slate-600">·</span>
          <span className="truncate text-right">
            Queda mañana:{' '}
            <strong className="text-slate-800 dark:text-slate-100">
              {cascadaCaja.fondoParaManana !== null ? formatearPrecio(cascadaCaja.fondoParaManana) : '—'}
            </strong>
          </span>
        </div>
      )}

      {/* Tira de cosas para revisar */}
      <button
        type="button"
        onClick={onVerAlertas}
        className={cn(
          'w-full min-h-[40px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 transition-colors cursor-pointer',
          alertas.length === 0
            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300'
            : criticas > 0
            ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/50 text-rose-800 dark:text-rose-200'
            : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-200'
        )}
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate">
          {alertas.length === 0 ? (
            <CheckCircle2 size={14} className="shrink-0" />
          ) : (
            <AlertTriangle size={14} className="shrink-0" />
          )}
          <span className="truncate">
            {alertas.length === 0
              ? 'Todo en orden · Sin diferencias'
              : criticas > 0
              ? alertas.length === 1
                ? '1 cosa para revisar'
                : `${alertas.length} cosas para revisar`
              : alertas.length === 1
              ? '1 aviso para mirar'
              : `${alertas.length} avisos para mirar`}
          </span>
        </span>
        {alertas.length > 0 && (
          <span className="inline-flex items-center gap-0.5 shrink-0 font-black">
            Ver <ArrowRight size={13} />
          </span>
        )}
      </button>

      {/* Visto bueno en 1 toque */}
      {!auditoriaEstado.auditado ? (
        <div className="space-y-1.5">
          <button
            type="button"
            disabled={guardando}
            onClick={handleDarVistoBueno}
            className="w-full min-h-[44px] rounded-xl bg-emerald-600 active:bg-emerald-700 disabled:opacity-50 text-white text-sm font-black flex items-center justify-center gap-2 shadow-xs cursor-pointer transition-colors"
          >
            <CheckCircle2 size={16} />
            {guardando ? 'Guardando...' : 'Dar visto bueno ✓'}
          </button>
          {error && (
            <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400 text-center">
              {error}
            </p>
          )}
        </div>
      ) : (
        <div className="w-full min-h-[44px] px-3 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <CheckCircle2 size={15} className="text-sky-600 dark:text-sky-400 shrink-0" />
            <span className="text-xs font-black text-sky-700 dark:text-sky-300 shrink-0">
              Revisada ✓
            </span>
            <span className="text-[11px] text-sky-600/90 dark:text-sky-400 truncate">
              · {auditoriaEstado.auditadoPor || 'Encargado'}
            </span>
          </div>
          <button
            type="button"
            onClick={onVerNota}
            className="text-xs font-bold text-sky-700 dark:text-sky-300 hover:underline shrink-0 cursor-pointer py-1 px-1.5"
          >
            Ver nota
          </button>
        </div>
      )}
    </section>
  )
}
