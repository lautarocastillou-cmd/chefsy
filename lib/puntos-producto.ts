// ─────────────────────────────────────────────────────
// lib/puntos-producto.ts
// Cálculos del ajuste manual de Chefsitos: por producto o por monto gastado.
// El local los usa cuando carga el pedido de un cliente y quiere que la cifra
// sea exacta.
//
// Usa la misma regla que la base (1 Chefsito cada `cadaPesos`), sin los
// extras de nivel del Club: el ajuste manual acredita la base.
// Los combos/promos se cobran pero no suman (migración 035).
// ─────────────────────────────────────────────────────

/** Cada cuántos pesos se gana 1 Chefsito si la regla no llegó o es inválida. */
const CADA_PESOS_DEFECTO = 20

/** Normaliza la regla; si llegó vacía o rota, usa el respaldo del servidor. */
function normalizarCadaPesos(valor: number): number {
  const crudo = Number(valor)
  return Number.isFinite(crudo) && crudo >= 1 ? Math.floor(crudo) : CADA_PESOS_DEFECTO
}

/**
 * Chefsitos que genera un producto según la regla vigente.
 * Devuelve 0 para combos/promos, precios inválidos o cantidades inválidas.
 */
export function puntosPorProducto(args: {
  precio: number
  cantidad: number
  cadaPesos: number
  esCombo?: boolean
}): number {
  if (args.esCombo === true) return 0

  const precio = Number(args.precio)
  const cantidad = Math.floor(Number(args.cantidad))
  if (!Number.isFinite(precio) || precio <= 0) return 0
  if (!Number.isFinite(cantidad) || cantidad <= 0) return 0

  return Math.max(0, Math.floor((precio * cantidad) / normalizarCadaPesos(args.cadaPesos)))
}

/**
 * Chefsitos que genera un monto gastado. Es la misma cuenta que hace la base
 * con el total de un pedido: `floor(monto / cadaPesos)`.
 */
export function puntosPorMonto(args: { monto: number; cadaPesos: number }): number {
  const monto = Number(args.monto)
  if (!Number.isFinite(monto) || monto <= 0) return 0
  return Math.max(0, Math.floor(monto / normalizarCadaPesos(args.cadaPesos)))
}

/**
 * Motivo automático para el historial de la cuenta. El admin lo puede
 * reemplazar por otro texto antes de aplicar el ajuste.
 */
export function motivoPorProducto(nombre: string, cantidad: number): string {
  // El motivo que guarda la base admite hasta 200 caracteres.
  const limpio = String(nombre ?? '').trim().slice(0, 180)
  if (!limpio) return ''
  const cantidadFinal = Math.max(1, Math.floor(Number(cantidad) || 1))
  return cantidadFinal === 1 ? `Pedido: ${limpio}` : `Pedido: ${limpio} x${cantidadFinal}`
}

/** Motivo automático cuando se acredita por monto gastado. */
export function motivoPorMonto(monto: number): string {
  const valor = Number(monto)
  if (!Number.isFinite(valor) || valor <= 0) return ''
  const formateado = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(valor))
  return `Pedido: $${formateado}`
}
