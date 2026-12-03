'use client'

import React, { useEffect, useState } from 'react'
import { CheckCircle2, ShieldCheck, Save } from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import type { ReporteAuditoriaNoche } from '@/lib/auditoria-noche'

export function generarTextoWhatsAppAuditoria(reporte: ReporteAuditoriaNoche): string {
  const { meta, cascadaCaja, metodosPago, resumenOperativo, cadetes, productos, alertas, auditoriaEstado } =
    reporte

  const fechaTexto = new Date(meta.fecha + 'T12:00:00').toLocaleDateString('es-AR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  const topProductos = productos
    .filter((p) => p.unidades > 0)
    .sort((a, b) => b.unidades - a.unidades)
    .slice(0, 5)
    .map((p, i) => `  ${i + 1}. ${p.nombre}: ${p.unidades} u. (${formatearPrecio(p.facturacion)})`)
    .join('\n')

  const detalleCadetes =
    cadetes.length > 0
      ? cadetes
          .map(
            (c) =>
              `  • ${c.nombre}: ${c.cantidadViajes} viajes | Cobró Ef: ${formatearPrecio(c.efectivoCobradoClientes)} | Liq: ${formatearPrecio(c.totalLiquidacion)} (${c.origenFondos === 'caja_efectivo' ? 'Caja $' : c.origenFondos})`
          )
          .join('\n')
      : '  • Sin cadetes'

  const textoAlertas =
    alertas.length > 0
      ? `\n*ALERTAS (${alertas.length}):*\n` + alertas.map((a) => `  ⚠ ${a.titulo}`).join('\n')
      : '\n*ALERTAS:* Sin inconsistencias'

  return `*AUDITORÍA DE CIERRE — CHEFSY*
*Fecha:* ${fechaTexto} (${meta.estadoTurno === 'en_vivo' ? 'EN VIVO' : 'CERRADA'})
----------------------------------------
*Total Generado Local:* ${formatearPrecio(cascadaCaja.totalGeneradoNoche)}
  • Bruto: ${formatearPrecio(cascadaCaja.facturacionBruta)} | Envíos: -${formatearPrecio(cascadaCaja.totalCostosEnvio)}
  • Pedidos válidos: ${resumenOperativo.totalPedidosValidos} | Ticket prom: ${formatearPrecio(resumenOperativo.ticketPromedio)}
  • Cancelados: ${resumenOperativo.pedidosCancelados} (${formatearPrecio(resumenOperativo.montoCancelados)})

*CAJA FÍSICA ($):*
  • Caja Inicial: ${formatearPrecio(cascadaCaja.cajaInicial)}
  • Efectivo Ventas: +${formatearPrecio(cascadaCaja.efectivoVentasTotal)}
  • Consumos Pagados: +${formatearPrecio(cascadaCaja.consumosPagadosActo)}
  • Ingresos Caja: +${formatearPrecio(cascadaCaja.ingresosCajaEfectivo)}
  • Cadetes (Caja): -${formatearPrecio(cascadaCaja.pagosCadetesCajaEfectivo)}
  • Gastos/Retiros (Caja): -${formatearPrecio(cascadaCaja.egresosCajaEfectivo + cascadaCaja.retirosDuenoCajaEfectivo)}
  • *Esperado en Caja:* ${formatearPrecio(cascadaCaja.efectivoEsperadoEnCaja)}
${cascadaCaja.efectivoContado !== null ? `  • *Contado Real:* ${formatearPrecio(cascadaCaja.efectivoContado)} (Dif: ${formatearPrecio(cascadaCaja.diferenciaEfectivo || 0)})` : '  • *Contado Real:* Pendiente'}

*BOLSILLOS:*
  • Efectivo: ${formatearPrecio(metodosPago.totalesConsolidados.efectivo)}
  • Transferencias: ${formatearPrecio(metodosPago.totalesConsolidados.transferencia)} (${metodosPago.transferencia.pendientes} pend.)
  • Tarjeta: ${formatearPrecio(metodosPago.totalesConsolidados.tarjeta)}

*CADETES:*
${detalleCadetes}

*TOP PRODUCTOS (UNIDADES):*
${topProductos || '  • Sin ventas'}
${textoAlertas}
${auditoriaEstado.auditado ? `\n✅ *Auditada por:* ${auditoriaEstado.auditadoPor}` : ''}
----------------------------------------`.trim()
}

interface PropsSelloJefe {
  fecha: string
  turnoTipo: string
  auditoriaEstado: ReporteAuditoriaNoche['auditoriaEstado']
  migracionPendiente: boolean
  onActualizado: (nuevo: ReporteAuditoriaNoche['auditoriaEstado']) => void
}

export default function SelloJefeYExportacion({
  fecha,
  turnoTipo,
  auditoriaEstado,
  migracionPendiente,
  onActualizado,
}: PropsSelloJefe) {
  const [notas, setNotas] = useState(auditoriaEstado.notasJefe || '')
  const [guardando, setGuardando] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)

  useEffect(() => {
    setNotas(auditoriaEstado.notasJefe || '')
  }, [auditoriaEstado.notasJefe, fecha])

  const guardarRevision = async (marcarAuditado: boolean) => {
    setGuardando(true)
    setMensaje(null)
    try {
      const res = await fetch('/api/admin/auditoria-noche/revisar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fecha,
          turno_tipo: turnoTipo,
          auditado: marcarAuditado,
          notas_jefe: notas,
        }),
      })
      if (res.ok) {
        const data = await res.json()
        if (data.auditoriaEstado) {
          onActualizado(data.auditoriaEstado)
        }
        setMensaje(marcarAuditado ? 'Noche marcada como auditada.' : 'Revisión actualizada.')
      } else {
        const err = await res.json().catch(() => ({}))
        setMensaje(err.error || 'No se pudo guardar la revisión.')
      }
    } catch {
      setMensaje('Error de conexión al guardar la revisión.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-[#363636] pb-3">
        <div className="flex items-center gap-2">
          <ShieldCheck size={18} className="text-amber-500" />
          <div>
            <h2 className="text-sm font-black text-slate-800 dark:text-slate-100">
              Revisión y Sello del Jefe
            </h2>
            <p className="text-[11px] text-slate-400">
              Dejá constancia de que auditaste la noche y anotá cualquier observación
            </p>
          </div>
        </div>

        {auditoriaEstado.auditado && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/60">
            <CheckCircle2 size={14} />
            Auditada por {auditoriaEstado.auditadoPor || 'Jefe'}
            {auditoriaEstado.auditadoAt
              ? ` · ${new Date(auditoriaEstado.auditadoAt).toLocaleString('es-AR', {
                  day: '2-digit',
                  month: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : ''}
          </span>
        )}
      </div>

      <textarea
        rows={2}
        value={notas}
        onChange={(e) => setNotas(e.target.value)}
        placeholder="Observaciones del jefe sobre este cierre..."
        className="w-full bg-slate-50 dark:bg-[#1e1e1e] border border-slate-200 dark:border-[#3c3c3c] rounded-xl p-3 text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-amber-500/40 resize-none"
      />

      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
          {mensaje || ''}
        </div>

        <div className="flex items-center gap-2">
          {auditoriaEstado.auditado ? (
            <>
              <button
                type="button"
                onClick={() => guardarRevision(true)}
                disabled={guardando || migracionPendiente}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-[#333] hover:bg-slate-200 text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save size={13} /> Actualizar Nota
              </button>
              <button
                type="button"
                onClick={() => guardarRevision(false)}
                disabled={guardando || migracionPendiente}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50 cursor-pointer disabled:opacity-50"
              >
                Quitar Sello
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => guardarRevision(true)}
              disabled={guardando || migracionPendiente}
              className={cn(
                'px-4 py-2.5 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50'
              )}
            >
              <CheckCircle2 size={15} />
              {guardando ? 'Guardando...' : 'Marcar Noche como Auditada ✓'}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
