'use client'

import React, { useEffect, useState } from 'react'
import { CheckCircle2, ShieldCheck, Save } from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import {
  etiquetaOrigenFondos,
  etiquetaReferenciaTurnoAnterior,
  etiquetaTipoCortesia,
  type ReporteAuditoriaNoche,
  type TipoCortesia,
} from '@/lib/auditoria-noche'

export function generarTextoWhatsAppAuditoria(reporte: ReporteAuditoriaNoche): string {
  const {
    meta,
    cascadaCaja,
    metodosPago,
    resumenOperativo,
    cadetes,
    cortesias,
    productos,
    alertas,
    auditoriaEstado,
  } = reporte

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
    .map((p, i) => `  ${i + 1}. ${p.nombre}: ${p.unidades} unid. (${formatearPrecio(p.facturacion)})`)
    .join('\n')

  const detalleCadetes =
    cadetes.length > 0
      ? cadetes
          .map(
            (c) =>
              `  • ${c.nombre}: ${c.cantidadViajes === 1 ? '1 envío' : `${c.cantidadViajes} envíos`} | Cobró en efectivo: ${formatearPrecio(c.efectivoCobradoClientes)} | Se le pagó: ${formatearPrecio(c.totalLiquidacion)} (${etiquetaOrigenFondos(c.origenFondos)})`
          )
          .join('\n')
      : '  • Sin cadetes'

  const textoAlertas =
    alertas.length > 0
      ? `\n*PARA REVISAR (${alertas.length}):*\n` + alertas.map((a) => `  ⚠ ${a.titulo}`).join('\n')
      : '\n*CONTROL:* Todo en orden ✅'

  const estadoContado =
    cascadaCaja.efectivoContado !== null
      ? cascadaCaja.diferenciaEfectivo === 0
        ? `  • *Contaron:* ${formatearPrecio(cascadaCaja.efectivoContado)} (Cierra justo ✅)`
        : (cascadaCaja.diferenciaEfectivo || 0) > 0
        ? `  • *Contaron:* ${formatearPrecio(cascadaCaja.efectivoContado)} (Sobran +${formatearPrecio(cascadaCaja.diferenciaEfectivo || 0)})`
        : `  • *Contaron:* ${formatearPrecio(cascadaCaja.efectivoContado)} (Faltan ${formatearPrecio(cascadaCaja.diferenciaEfectivo || 0)})`
      : '  • *Contaron:* Falta contar billetes'

  const estadoTransf =
    metodosPago.transferencia.pendientes > 0
      ? `${metodosPago.transferencia.pendientes} sin confirmar`
      : 'todas confirmadas'

  const lineasGastosCaja: string[] = []
  if (cascadaCaja.gastosDiaCajaEfectivo > 0) {
    lineasGastosCaja.push(`  • Gastos del día (de caja): -${formatearPrecio(cascadaCaja.gastosDiaCajaEfectivo)}`)
  }
  if (cascadaCaja.proveedoresCajaEfectivo > 0) {
    lineasGastosCaja.push(`  • Proveedores (de caja): -${formatearPrecio(cascadaCaja.proveedoresCajaEfectivo)}`)
  }
  if (cascadaCaja.adelantosCajaEfectivo > 0) {
    lineasGastosCaja.push(`  • Adelantos a empleados (de caja): -${formatearPrecio(cascadaCaja.adelantosCajaEfectivo)}`)
  }
  if (cascadaCaja.retirosDuenoCajaEfectivo > 0) {
    lineasGastosCaja.push(`  • Retiros del dueño (de caja): -${formatearPrecio(cascadaCaja.retirosDuenoCajaEfectivo)}`)
  }
  if (lineasGastosCaja.length === 0) {
    lineasGastosCaja.push('  • Gastos y retiros (de caja): -$0')
  }

  const desgloseCortesias = (Object.keys(cortesias.porTipo) as TipoCortesia[])
    .filter((k) => cortesias.porTipo[k].unidades > 0)
    .map((k) => `${etiquetaTipoCortesia(k)}: ${cortesias.porTipo[k].unidades} u.`)
    .join(' | ')

  const bloqueCortesias =
    cortesias.totalUnidades > 0
      ? `\n*CORTESÍAS / INVITACIONES:*\n  • Total: ${
          cortesias.totalUnidades === 1 ? '1 unidad' : `${cortesias.totalUnidades} unidades`
        } (valor est. ${formatearPrecio(cortesias.totalValorEstimado)} · no toca caja)${
          desgloseCortesias ? `\n  • ${desgloseCortesias}` : ''
        }\n`
      : ''

  const cont = cascadaCaja.continuidadCaja
  let lineaContinuidad = ''
  if (cont.estado === 'ok' && cont.fondoDeclaradoAnterior !== null) {
    const refAnt = etiquetaReferenciaTurnoAnterior(cont.fechaAnterior, cont.diasEntreTurnos)
    lineaContinuidad = `\n  • Continuidad de caja: OK ✅ (coincide con ${formatearPrecio(cont.fondoDeclaradoAnterior)} que dejaron ${refAnt.prefijoMin})`
  } else if (cont.estado === 'faltante' && cont.diferencia !== null && cont.fondoDeclaradoAnterior !== null) {
    const refAnt = etiquetaReferenciaTurnoAnterior(cont.fechaAnterior, cont.diasEntreTurnos)
    lineaContinuidad = `\n  • ⚠ Continuidad entre turnos: ${refAnt.prefijo} dejaron ${formatearPrecio(cont.fondoDeclaradoAnterior)} ${refAnt.destino}, pero la caja arrancó con ${formatearPrecio(cont.cajaInicialActual)} — faltan ${formatearPrecio(Math.abs(cont.diferencia))} entre turnos`
  } else if (cont.estado === 'sobrante' && cont.diferencia !== null && cont.fondoDeclaradoAnterior !== null) {
    const refAnt = etiquetaReferenciaTurnoAnterior(cont.fechaAnterior, cont.diasEntreTurnos)
    lineaContinuidad = `\n  • ⚠ Continuidad entre turnos: ${refAnt.prefijo} dejaron ${formatearPrecio(cont.fondoDeclaradoAnterior)} ${refAnt.destino}, pero la caja arrancó con ${formatearPrecio(cont.cajaInicialActual)} — sobran +${formatearPrecio(cont.diferencia)} al abrir`
  }

  const tieneSobre = cascadaCaja.fondoParaManana !== null || cascadaCaja.sobreDueno !== null
  const bloqueSobre = tieneSobre
    ? `\n\n*CIERRE DE SOBRE:*\n  • Queda en caja para mañana: ${
        cascadaCaja.fondoParaManana !== null ? formatearPrecio(cascadaCaja.fondoParaManana) : 'Sin cargar'
      }\n  • Sobre que se lleva el dueño: ${
        cascadaCaja.sobreDueno !== null ? formatearPrecio(cascadaCaja.sobreDueno) : 'Sin cargar'
      }${
        cascadaCaja.diferenciaRepartoSobre !== null &&
        Math.abs(cascadaCaja.diferenciaRepartoSobre) >= 1 &&
        cascadaCaja.efectivoContado !== null
          ? `\n  • ⚠ Caja + sobre suma ${formatearPrecio(
              (cascadaCaja.fondoParaManana || 0) + (cascadaCaja.sobreDueno || 0)
            )} (vs ${formatearPrecio(cascadaCaja.efectivoContado)} contados)`
          : ''
      }`
    : ''

  return `*RESUMEN DE LA NOCHE — CHEFSY*
*Fecha:* ${fechaTexto} (${meta.estadoTurno === 'en_vivo' ? 'TURNO ABIERTO' : 'CERRADA'})
----------------------------------------
*Venta real del local:* ${formatearPrecio(cascadaCaja.totalGeneradoNoche)}
  • Total cobrado: ${formatearPrecio(cascadaCaja.facturacionBruta)} | Envíos (cadetes): -${formatearPrecio(cascadaCaja.totalCostosEnvio)}
  • Pedidos: ${resumenOperativo.totalPedidosValidos} | Promedio por pedido: ${formatearPrecio(resumenOperativo.ticketPromedio)}
  • Cancelados: ${resumenOperativo.pedidosCancelados} (${formatearPrecio(resumenOperativo.montoCancelados)})

*EFECTIVO EN CAJA:*
  • Cambio inicial: ${formatearPrecio(cascadaCaja.cajaInicial)}${lineaContinuidad}
  • Ventas en efectivo: +${formatearPrecio(cascadaCaja.efectivoVentasTotal)}
  • Comida del equipo pagada: +${formatearPrecio(cascadaCaja.consumosPagadosActo)}
  • Plata agregada a caja: +${formatearPrecio(cascadaCaja.ingresosCajaEfectivo)}
  • Pago a cadetes (de caja): -${formatearPrecio(cascadaCaja.pagosCadetesCajaEfectivo)}
${lineasGastosCaja.join('\n')}
  • *Debería haber:* ${formatearPrecio(cascadaCaja.efectivoEsperadoEnCaja)}
${estadoContado}${bloqueSobre}

*CÓMO PAGARON:*
  • Efectivo: ${formatearPrecio(metodosPago.totalesConsolidados.efectivo)}
  • Transferencias: ${formatearPrecio(metodosPago.totalesConsolidados.transferencia)} (${estadoTransf})
  • Tarjeta: ${formatearPrecio(metodosPago.totalesConsolidados.tarjeta)}

*CADETES:*
${detalleCadetes}
${bloqueCortesias}
*LO MÁS VENDIDO:*
${topProductos || '  • Sin ventas'}
${textoAlertas}
${auditoriaEstado.auditado ? `\n✅ *Revisada por:* ${auditoriaEstado.auditadoPor}` : ''}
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
        setMensaje(marcarAuditado ? '¡Listo! Noche marcada como revisada.' : 'Nota guardada.')
      } else {
        const err = await res.json().catch(() => ({}))
        setMensaje(err.error || 'No se pudo guardar. Probá de nuevo.')
      }
    } catch {
      setMensaje('Sin conexión. No se pudo guardar, probá de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section
      id="sello-jefe"
      className="scroll-mt-32 bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-[#363636] pb-3">
        <div className="flex items-center gap-2">
          <ShieldCheck size={18} className="text-amber-500" />
          <div>
            <h2 className="text-sm font-black text-slate-800 dark:text-slate-100">
              Visto bueno del cierre
            </h2>
            <p className="text-[11px] text-slate-400">
              Confirmá que ya revisaste los números de la noche y dejá una nota si hace falta.
            </p>
          </div>
        </div>

        {auditoriaEstado.auditado && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/60">
            <CheckCircle2 size={14} />
            Revisada por {auditoriaEstado.auditadoPor || 'Encargado'}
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
        placeholder="Ej: Faltaron $1.000 por compra de hielo sin ticket, o todo OK..."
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
                <Save size={13} /> Guardar nota
              </button>
              <button
                type="button"
                onClick={() => guardarRevision(false)}
                disabled={guardando || migracionPendiente}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50 cursor-pointer disabled:opacity-50"
              >
                Sacar visto bueno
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
              {guardando ? 'Guardando...' : 'Ya revisé esta noche ✓'}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
