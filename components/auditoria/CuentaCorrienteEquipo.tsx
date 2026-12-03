'use client'

import React, { useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronUp, Users } from 'lucide-react'
import { cn, formatearPrecio } from '@/lib/utils'
import { usarConsumosPersonal } from '@/contexto/ConsumosPersonalContexto'
import type {
  DeudaEmpleadoResumen,
  DeudasAcumuladasEquipo,
  ItemDeudaEmpleado,
} from '@/lib/auditoria-noche'

function formatearFechaCorta(fechaYYYYMMDD: string): string {
  const partes = fechaYYYYMMDD.split('-')
  if (partes.length !== 3) return fechaYYYYMMDD
  return `${partes[2]}/${partes[1]}`
}

function AccionesCuentaCorrienteAdmin({
  deudasAcumuladas,
  emp,
  confirmarKey,
  saldandoKey,
  onSetConfirmarKey,
  onSetSaldandoKey,
  onSetErrorMsg,
  onDatosActualizados,
}: {
  deudasAcumuladas: DeudasAcumuladasEquipo
  emp: DeudaEmpleadoResumen
  confirmarKey: string | null
  saldandoKey: string | null
  onSetConfirmarKey: (key: string | null) => void
  onSetSaldandoKey: (key: string | null) => void
  onSetErrorMsg: (msg: string | null) => void
  onDatosActualizados?: () => void
}) {
  const { refrescarConsumos } = usarConsumosPersonal()
  const keyEmp = `emp:${emp.clave}`
  const confirmando = confirmarKey === keyEmp
  const saldando = saldandoKey === keyEmp

  const tieneConsumos = emp.consumoIds.length > 0
  const tieneAdelantosSaldables = emp.adelantoIds.length > 0 && deudasAcumuladas.adelantosSaldables
  const puedeSaldarAlgo = tieneConsumos || tieneAdelantosSaldables

  if (!puedeSaldarAlgo) return null

  const soloConsumosPorMigracion =
    tieneConsumos && emp.adelantoIds.length > 0 && !deudasAcumuladas.adelantosSaldables

  const ejecutarSaldarTodo = async () => {
    onSetErrorMsg(null)
    onSetSaldandoKey(keyEmp)
    try {
      if (tieneConsumos) {
        const res = await fetch('/api/admin/consumos-personal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accion: 'saldar_persona',
            persona_nombre: emp.nombre,
            ids: emp.consumoIds,
          }),
        })
        if (!res.ok) {
          const err = await res.json().catch(() => ({}))
          throw new Error(err.error || 'No se pudieron saldar los consumos.')
        }
      }

      if (tieneAdelantosSaldables) {
        const res = await fetch('/api/admin/caja-movimientos', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            empleado_nombre: emp.nombre,
            ids: emp.adelantoIds,
            saldado: true,
          }),
        })
        if (!res.ok) {
          const err = await res.json().catch(() => ({}))
          throw new Error(err.error || 'No se pudieron saldar los adelantos.')
        }
      }

      onSetConfirmarKey(null)
      await refrescarConsumos()
      onDatosActualizados?.()
    } catch (err: any) {
      onSetErrorMsg(err?.message || 'No se pudo saldar la cuenta. Probá de nuevo.')
    } finally {
      onSetSaldandoKey(null)
    }
  }

  if (confirmando) {
    return (
      <div
        className="inline-flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/50 rounded-xl px-2.5 py-1 print:hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-200">
          ¿Saldar {formatearPrecio(soloConsumosPorMigracion ? emp.totalConsumos : emp.totalAcumulado)}?
        </span>
        <button
          type="button"
          disabled={saldando}
          onClick={ejecutarSaldarTodo}
          className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-black cursor-pointer"
        >
          {saldando ? 'Saldando...' : 'Sí, saldar'}
        </button>
        <button
          type="button"
          disabled={saldando}
          onClick={() => onSetConfirmarKey(null)}
          className="min-h-[34px] px-2 py-1 text-[11px] font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400 cursor-pointer"
        >
          No
        </button>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onSetConfirmarKey(keyEmp)
      }}
      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-[11px] font-black inline-flex items-center gap-1 cursor-pointer print:hidden"
    >
      <CheckCircle2 size={13} />
      {soloConsumosPorMigracion ? 'Saldar consumos' : 'Saldar todo'}
    </button>
  )
}

function AccionSaldarItemAdmin({
  item,
  adelantosSaldables,
  confirmarKey,
  saldandoKey,
  onSetConfirmarKey,
  onSetSaldandoKey,
  onSetErrorMsg,
  onDatosActualizados,
}: {
  item: ItemDeudaEmpleado
  adelantosSaldables: boolean
  confirmarKey: string | null
  saldandoKey: string | null
  onSetConfirmarKey: (key: string | null) => void
  onSetSaldandoKey: (key: string | null) => void
  onSetErrorMsg: (msg: string | null) => void
  onDatosActualizados?: () => void
}) {
  const { refrescarConsumos } = usarConsumosPersonal()
  if (item.origen === 'adelanto' && !adelantosSaldables) return null

  const keyItem = `item:${item.origen}:${item.id}`
  const confirmando = confirmarKey === keyItem
  const saldando = saldandoKey === keyItem

  const ejecutarSaldarItem = async () => {
    onSetErrorMsg(null)
    onSetSaldandoKey(keyItem)
    try {
      if (item.origen === 'consumo') {
        const res = await fetch('/api/admin/consumos-personal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accion: 'marcar_saldado',
            id: item.id,
            saldado: true,
          }),
        })
        if (!res.ok) {
          const err = await res.json().catch(() => ({}))
          throw new Error(err.error || 'No se pudo saldar el consumo.')
        }
      } else {
        const res = await fetch('/api/admin/caja-movimientos', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: item.id,
            saldado: true,
          }),
        })
        if (!res.ok) {
          const err = await res.json().catch(() => ({}))
          throw new Error(err.error || 'No se pudo saldar el adelanto.')
        }
      }

      onSetConfirmarKey(null)
      await refrescarConsumos()
      onDatosActualizados?.()
    } catch (err: any) {
      onSetErrorMsg(err?.message || 'No se pudo saldar. Probá de nuevo.')
    } finally {
      onSetSaldandoKey(null)
    }
  }

  if (confirmando) {
    return (
      <div className="inline-flex items-center gap-1 text-[10px] print:hidden">
        <span className="text-slate-500 font-bold">¿Saldar?</span>
        <button
          type="button"
          disabled={saldando}
          onClick={ejecutarSaldarItem}
          className="min-h-[30px] px-2 font-black text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer"
        >
          {saldando ? '...' : 'Sí'}
        </button>
        <button
          type="button"
          disabled={saldando}
          onClick={() => onSetConfirmarKey(null)}
          className="min-h-[30px] px-1.5 font-bold text-slate-500 hover:underline cursor-pointer"
        >
          No
        </button>
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={() => onSetConfirmarKey(keyItem)}
      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold cursor-pointer print:hidden"
    >
      Saldar
    </button>
  )
}

export default function CuentaCorrienteEquipo({
  deudasAcumuladas,
  esAdmin = false,
  migracionAdelantosPendiente = false,
  onDatosActualizados,
}: {
  deudasAcumuladas?: DeudasAcumuladasEquipo | null
  esAdmin?: boolean
  migracionAdelantosPendiente?: boolean
  onDatosActualizados?: () => void
}) {
  const [expandidoClave, setExpandidoClave] = useState<string | null>(null)
  const [confirmarKey, setConfirmarKey] = useState<string | null>(null)
  const [saldandoKey, setSaldandoKey] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  if (!deudasAcumuladas) return null

  const { empleados, totales, adelantosSaldables } = deudasAcumuladas

  return (
    <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
      <div className="border-b border-slate-100 dark:border-[#363636] pb-2.5 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <Users size={16} className="text-amber-500" />
            Cuenta corriente del equipo (sin saldar)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Todo lo que lleva anotado cada empleado entre consumos y adelantos acumulados hasta hoy.
          </p>
        </div>

        <div className="text-right">
          <span className="text-sm font-black text-amber-600 dark:text-amber-400 block">
            {formatearPrecio(totales.totalGeneral)}
          </span>
          {totales.totalGeneral > 0 && (
            <span className="text-[10px] text-slate-400 block">
              Consumos {formatearPrecio(totales.totalConsumos)} · Adelantos{' '}
              {formatearPrecio(totales.totalAdelantos)}
            </span>
          )}
        </div>
      </div>

      {migracionAdelantosPendiente && (
        <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-lg px-2.5 py-1.5">
          Falta correr la actualización SQL <code className="font-mono">010_auditoria_sobre_y_adelantos.sql</code> para poder marcar adelantos de sueldo como saldados.
        </p>
      )}

      {errorMsg && (
        <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">{errorMsg}</p>
      )}

      {empleados.length === 0 ? (
        <p className="text-xs text-slate-400 text-center py-4">
          Nadie del equipo tiene consumos ni adelantos pendientes por cobrar.
        </p>
      ) : (
        <div className="space-y-2 text-xs">
          {empleados.map((emp) => {
            const abierto = expandidoClave === emp.clave
            const rangoFechas =
              emp.fechaMasAntigua === emp.fechaMasReciente
                ? formatearFechaCorta(emp.fechaMasReciente)
                : `del ${formatearFechaCorta(emp.fechaMasAntigua)} al ${formatearFechaCorta(
                    emp.fechaMasReciente
                  )}`

            const partesDetalle: string[] = []
            if (emp.cantidadConsumos > 0) {
              partesDetalle.push(
                `${emp.cantidadConsumos} ${emp.cantidadConsumos === 1 ? 'consumo' : 'consumos'} (${formatearPrecio(emp.totalConsumos)})`
              )
            }
            if (emp.cantidadAdelantos > 0) {
              partesDetalle.push(
                `${emp.cantidadAdelantos} ${emp.cantidadAdelantos === 1 ? 'adelanto' : 'adelantos'} (${formatearPrecio(emp.totalAdelantos)})`
              )
            }

            return (
              <div
                key={emp.clave}
                className="bg-slate-50 dark:bg-[#2c2c2c] border border-slate-200/70 dark:border-[#3a3a3a] rounded-xl overflow-hidden"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setExpandidoClave(abierto ? null : emp.clave)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setExpandidoClave(abierto ? null : emp.clave)
                    }
                  }}
                  className="p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-[#333] transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-slate-800 dark:text-slate-100">
                        {emp.nombre}
                      </span>
                      <span className="text-[10px] font-semibold text-slate-400">
                        {rangoFechas}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {partesDetalle.join(' · ')}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                    <strong className="text-sm font-black text-amber-600 dark:text-amber-400">
                      {formatearPrecio(emp.totalAcumulado)}
                    </strong>

                    {esAdmin && (
                      <AccionesCuentaCorrienteAdmin
                        deudasAcumuladas={deudasAcumuladas}
                        emp={emp}
                        confirmarKey={confirmarKey}
                        saldandoKey={saldandoKey}
                        onSetConfirmarKey={setConfirmarKey}
                        onSetSaldandoKey={setSaldandoKey}
                        onSetErrorMsg={setErrorMsg}
                        onDatosActualizados={onDatosActualizados}
                      />
                    )}

                    {abierto ? (
                      <ChevronUp size={15} className="text-slate-400" />
                    ) : (
                      <ChevronDown size={15} className="text-slate-400" />
                    )}
                  </div>
                </div>

                {abierto && (
                  <div className="px-3 pb-3 pt-2 border-t border-slate-200/70 dark:border-[#3a3a3a] space-y-1.5 bg-white/70 dark:bg-[#232323]">
                    {emp.items.map((item) => (
                      <div
                        key={`${item.origen}-${item.id}`}
                        className="flex items-center justify-between gap-2 py-1.5 px-2 rounded-lg bg-white dark:bg-[#2a2a2a] border border-slate-200/60 dark:border-[#363636]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[10px] font-mono text-slate-400">
                              {formatearFechaCorta(item.fecha)}
                            </span>
                            <span
                              className={cn(
                                'text-[10px] font-bold px-1.5 py-0.5 rounded',
                                item.origen === 'adelanto'
                                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                                  : 'bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                              )}
                            >
                              {item.origen === 'adelanto' ? 'Adelanto' : 'Consumo'}
                            </span>
                            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                              {item.detalle}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <strong className="text-xs font-black text-slate-800 dark:text-slate-100">
                            {formatearPrecio(item.monto)}
                          </strong>

                          {esAdmin && (
                            <AccionSaldarItemAdmin
                              item={item}
                              adelantosSaldables={adelantosSaldables}
                              confirmarKey={confirmarKey}
                              saldandoKey={saldandoKey}
                              onSetConfirmarKey={setConfirmarKey}
                              onSetSaldandoKey={setSaldandoKey}
                              onSetErrorMsg={setErrorMsg}
                              onDatosActualizados={onDatosActualizados}
                            />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
