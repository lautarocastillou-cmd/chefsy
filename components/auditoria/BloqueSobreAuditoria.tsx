'use client'

import React, { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Pencil, Wallet } from 'lucide-react'
import { cn, formatearPrecio } from '@/lib/utils'
import {
  etiquetaReferenciaTurnoAnterior,
  type ContinuidadCajaAuditoria,
  type ReporteAuditoriaNoche,
} from '@/lib/auditoria-noche'

export function BannerContinuidadCaja({
  continuidad,
}: {
  continuidad: ContinuidadCajaAuditoria
}) {
  if (!continuidad || continuidad.estado === 'sin_dato_anterior') {
    return null
  }

  const refAnt = etiquetaReferenciaTurnoAnterior(
    continuidad.fechaAnterior,
    continuidad.diasEntreTurnos
  )
  const fondoAnterior = continuidad.fondoDeclaradoAnterior ?? 0
  const diferencia = continuidad.diferencia ?? 0

  if (continuidad.estado === 'ok') {
    return (
      <div className="my-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 px-3 py-2 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
        <CheckCircle2 size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span>
          Continuidad de caja OK · Coincide con los{' '}
          <strong>{formatearPrecio(fondoAnterior)}</strong> que dejaron {refAnt.prefijoMin}.
        </span>
      </div>
    )
  }

  if (continuidad.estado === 'faltante') {
    return (
      <div className="my-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 px-3 py-2 text-[11px] font-bold text-rose-800 dark:text-rose-200 flex items-start gap-2">
        <AlertTriangle size={14} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
        <span>
          {refAnt.prefijo} dejaron {formatearPrecio(fondoAnterior)} {refAnt.destino}, pero la caja arrancó con{' '}
          {formatearPrecio(continuidad.cajaInicialActual)} — faltan{' '}
          {formatearPrecio(Math.abs(diferencia))} entre turnos.
        </span>
      </div>
    )
  }

  if (continuidad.estado === 'sobrante') {
    return (
      <div className="my-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 px-3 py-2 text-[11px] font-bold text-amber-800 dark:text-amber-200 flex items-start gap-2">
        <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <span>
          {refAnt.prefijo} dejaron {formatearPrecio(fondoAnterior)} {refAnt.destino}, pero la caja arrancó con{' '}
          {formatearPrecio(continuidad.cajaInicialActual)} — sobran +
          {formatearPrecio(diferencia)} al abrir.
        </span>
      </div>
    )
  }

  return (
    <div className="my-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/50 px-3 py-2 text-[11px] font-semibold text-sky-800 dark:text-sky-200 flex items-center gap-2">
      <Wallet size={14} className="shrink-0 text-sky-600 dark:text-sky-400" />
      <span>
        {refAnt.prefijo} dejaron <strong>{formatearPrecio(fondoAnterior)}</strong> para arrancar hoy (turno todavía sin abrir).
      </span>
    </div>
  )
}

const CHIPS_FONDO_MANANA = [5000, 10000, 15000, 20000]

export function BloqueSobreAuditoria({
  reporte,
  esAdmin,
  migracionSobrePendiente,
  onSobreGuardado,
}: {
  reporte: ReporteAuditoriaNoche
  esAdmin?: boolean
  migracionSobrePendiente?: boolean
  onSobreGuardado?: () => void
}) {
  const { cascadaCaja, meta } = reporte
  const tieneSobre =
    cascadaCaja.fondoParaManana !== null || cascadaCaja.sobreDueno !== null

  const referenciaEfectivo =
    cascadaCaja.efectivoContado !== null
      ? cascadaCaja.efectivoContado
      : cascadaCaja.efectivoEsperadoEnCaja

  const [editando, setEditando] = useState(false)
  const [fondoInput, setFondoInput] = useState('')
  const [sobreInput, setSobreInput] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!editando) return
    const fondoInicial =
      cascadaCaja.fondoParaManana !== null ? Math.round(cascadaCaja.fondoParaManana) : 0
    const sobreSugerido =
      cascadaCaja.sobreDueno !== null
        ? Math.round(cascadaCaja.sobreDueno)
        : Math.max(0, Math.round(referenciaEfectivo - fondoInicial))
    setFondoInput(cascadaCaja.fondoParaManana !== null ? String(fondoInicial) : '')
    setSobreInput(String(sobreSugerido))
    setErrorMsg(null)
  }, [editando, cascadaCaja.fondoParaManana, cascadaCaja.sobreDueno, referenciaEfectivo])

  const seleccionarChipFondo = (monto: number) => {
    setFondoInput(String(monto))
    const sobreSugerido = Math.max(0, Math.round(referenciaEfectivo - monto))
    setSobreInput(String(sobreSugerido))
    setErrorMsg(null)
  }

  const handleGuardarSobre = async (e: React.FormEvent) => {
    e.preventDefault()
    const fondoNum = fondoInput.trim() === '' ? 0 : Math.max(0, Math.round(Number(fondoInput)))
    const sobreNum = sobreInput.trim() === '' ? 0 : Math.max(0, Math.round(Number(sobreInput)))

    if (!Number.isFinite(fondoNum) || !Number.isFinite(sobreNum)) {
      setErrorMsg('Revisá los montos: poné números válidos.')
      return
    }

    setGuardando(true)
    setErrorMsg(null)
    try {
      const res = await fetch('/api/admin/cierres-auditoria', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fecha: meta.fecha,
          turno_tipo: meta.turnoTipo,
          fondo_para_manana: fondoNum,
          sobre_dueno: sobreNum,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'No se pudo guardar el destino del efectivo.')
      }
      setEditando(false)
      onSobreGuardado?.()
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo guardar el destino del efectivo.')
    } finally {
      setGuardando(false)
    }
  }

  const totalDeclaradoPreview =
    (Number(fondoInput) || 0) + (Number(sobreInput) || 0)
  const diffPreview = Math.round(totalDeclaradoPreview - referenciaEfectivo)

  return (
    <div className="rounded-xl border border-slate-200 dark:border-[#3d3d3d] bg-slate-50/70 dark:bg-[#1e1e1e] p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Wallet size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
          <h4 className="text-xs font-black text-slate-800 dark:text-slate-100">
            Destino del efectivo (caja mañana vs. Fran)
          </h4>
        </div>

        {esAdmin && tieneSobre && !editando && !migracionSobrePendiente && (
          <button
            type="button"
            onClick={() => setEditando(true)}
            className="min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#333] inline-flex items-center gap-1 cursor-pointer print:hidden"
          >
            <Pencil size={12} /> Editar
          </button>
        )}
      </div>

      {migracionSobrePendiente && (
        <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-lg px-2.5 py-1.5">
          Para guardar el destino del efectivo falta correr la actualización SQL <code className="font-mono">010_auditoria_sobre_y_adelantos.sql</code>.
        </p>
      )}

      {editando && esAdmin ? (
        <form onSubmit={handleGuardarSobre} className="space-y-3 text-xs pt-1 print:hidden">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
              Cambio rápido para mañana:
            </span>
            {CHIPS_FONDO_MANANA.map((monto) => (
              <button
                key={monto}
                type="button"
                onClick={() => seleccionarChipFondo(monto)}
                className={cn(
                  'min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer',
                  Number(fondoInput) === monto
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white dark:bg-[#2a2a2a] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-[#3d3d3d] hover:bg-slate-100 dark:hover:bg-[#333]'
                )}
              >
                {formatearPrecio(monto)}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="space-y-1 block">
              <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
                Plata que queda en caja para mañana ($)
              </span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={fondoInput}
                onChange={(e) => {
                  const val = e.target.value
                  setFondoInput(val)
                  const num = Math.max(0, Number(val) || 0)
                  setSobreInput(String(Math.max(0, Math.round(referenciaEfectivo - num))))
                }}
                placeholder="0"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#262626] border border-slate-200 dark:border-[#3d3d3d] text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </label>

            <label className="space-y-1 block">
              <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
                Se lleva Fran ($)
              </span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={sobreInput}
                onChange={(e) => setSobreInput(e.target.value)}
                placeholder="0"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#262626] border border-slate-200 dark:border-[#3d3d3d] text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </label>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Total repartido: <strong>{formatearPrecio(totalDeclaradoPreview)}</strong>{' '}
            {Math.abs(diffPreview) <= 10
              ? `(coincide con el ${cascadaCaja.efectivoContado !== null ? 'efectivo contado' : 'esperado'})`
              : diffPreview > 0
              ? `(+${formatearPrecio(diffPreview)} por encima del ${cascadaCaja.efectivoContado !== null ? 'efectivo contado' : 'esperado'})`
              : `(${formatearPrecio(diffPreview)} respecto al ${cascadaCaja.efectivoContado !== null ? 'efectivo contado' : 'esperado'})`}
          </p>

          {errorMsg && (
            <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">{errorMsg}</p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditando(false)}
              className="min-h-[40px] px-3 text-xs font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {guardando ? 'Guardando...' : 'Guardar reparto'}
            </button>
          </div>
        </form>
      ) : tieneSobre ? (
        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="rounded-xl bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#363636] p-2.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Queda en caja para mañana
              </span>
              <strong className="text-sm font-black text-slate-900 dark:text-slate-100">
                {formatearPrecio(cascadaCaja.fondoParaManana ?? 0)}
              </strong>
            </div>
            <div className="rounded-xl bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#363636] p-2.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Se lleva Fran
              </span>
              <strong className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                {formatearPrecio(cascadaCaja.sobreDueno ?? 0)}
              </strong>
            </div>
          </div>

          {cascadaCaja.diferenciaRepartoSobre !== null && (
            Math.abs(cascadaCaja.diferenciaRepartoSobre) <= 10 ? (
              <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 size={13} className="shrink-0" />
                La suma de lo que queda para mañana más lo que se lleva Fran coincide con el efectivo contado.
              </p>
            ) : (
              <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-start gap-1.5">
                <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                <span>
                  El reparto declarado (
                  {formatearPrecio(
                    (cascadaCaja.fondoParaManana ?? 0) + (cascadaCaja.sobreDueno ?? 0)
                  )}
                  ) tiene una diferencia de{' '}
                  {cascadaCaja.diferenciaRepartoSobre > 0
                    ? `+${formatearPrecio(cascadaCaja.diferenciaRepartoSobre)}`
                    : formatearPrecio(cascadaCaja.diferenciaRepartoSobre)}{' '}
                  frente al efectivo contado.
                </span>
              </p>
            )
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Todavía no cargaron cuánto quedó en caja ni cuánto se llevó Fran.
          </p>
          {esAdmin && !migracionSobrePendiente && (
            <button
              type="button"
              onClick={() => setEditando(true)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer print:hidden"
            >
              Cargar plata para mañana y Fran
            </button>
          )}
        </div>
      )}
    </div>
  )
}
