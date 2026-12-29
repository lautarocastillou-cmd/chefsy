// ─────────────────────────────────────────────────────
// lib/pagos-desglose.ts
// Re-exporta el helper puro de desglose de pagos desde
// lib/auditoria-noche para mantener una sola fuente de verdad.
// ─────────────────────────────────────────────────────

export {
  desglosarPagoPedido,
  resolverMontosPago,
  type DesglosePagoPedido,
  type MontosPagoResueltos,
} from './auditoria-noche'

// Comparar en el mismo UPDATE todos los campos que se usaron al validar.
// PostgREST necesita IS NULL para los medios sin monto registrado.
export function filtrarPorPagoPrevio(consulta: any, previo: Record<string, unknown>) {
  let cambio = consulta.eq('archivado', false)
  for (const campo of ['estado', 'total', 'metodoPago', 'pago_confirmado',
    'montoEfectivo', 'montoTransferencia', 'montoTarjeta']) {
    const valor = previo[campo]
    cambio = valor == null ? cambio.is(campo, null) : cambio.eq(campo, valor)
  }
  return cambio
}
