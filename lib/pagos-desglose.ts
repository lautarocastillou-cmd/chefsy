// ─────────────────────────────────────────────────────
// lib/pagos-desglose.ts
// Re-exporta el helper puro de desglose de pagos desde
// lib/auditoria-noche para mantener una sola fuente de verdad.
// ─────────────────────────────────────────────────────

export { desglosarPagoPedido, type DesglosePagoPedido } from './auditoria-noche'
