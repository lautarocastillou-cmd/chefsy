// ─────────────────────────────────────────────────────
// lib/puntos-estado.ts
// Decisión pura sobre qué hacer con los puntos cuando un pedido cambia de
// estado. Sin servidor, sin base de datos.
//
// POR QUÉ ESTÁ SEPARADO
// Reactivar un pedido parece "devolverle los puntos al cliente", pero solo
// si antes le SACARON puntos. Si el pedido nunca fue acreditado (por
// ejemplo, se creó con el programa en pausa), reactivar no debe inventar un
// crédito que el cliente nunca recibió.
//
// El caso real: con el candado de administrador, un pedido de cliente
// guardaba puntos_ganados: 0 y no tocaba el libro. Si ese pedido se
// cancelaba y se reactivaba, el ajuste le acreditaba puntos que nunca
// habían existido. El saldo quedaba inflado para siempre, porque la
// reversión solo revierte lo que finds acreditado.
//
// Acá se decide SI hay que mover el libro. El HOW lo resuelven las RPC,
// que ya son transaccionales e idempotentes.
// ─────────────────────────────────────────────────────

/**
 * El último movimiento de un pedido, si es de los que importan.
 * 'pedido' = se acreditó. 'cancelacion' = se revirtió. null = nunca se tocó.
 */
export type UltimoMovimiento = 'pedido' | 'cancelacion' | null

/**
 * Qué hay que hacer con el libro de puntos ante un cambio de estado.
 *
 * - 'nada'     → no se toca el libro.
 * - 'revertir' → el pedido estaba acreditado: hay que sacar los puntos.
 * - 'acreditar'→ el pedido estaba revertido: hay que reponer los puntos.
 */
export type AjustePuntos = 'nada' | 'revertir' | 'acreditar'

/**
 * Decide el ajuste según el último movimiento del pedido.
 *
 * Reglas:
 *  - Si nunca se acreditó, no hay nada que revertir ni que reponer.
 *    Reactivar un pedido nunca acreditado NO crea un crédito nuevo.
 *  - Si estaba acreditado y se cancela, se revierte.
 *  - Si estaba revertido y se reactiva, se repone el crédito original
 *    (la base usa el monto original, no el que arroje la regla de hoy).
 */
export function decidirAjustePuntos(args: {
  estadoAnterior: string | null | undefined
  estadoNuevo: string
  ultimoMovimiento: UltimoMovimiento
}): AjustePuntos {
  const eraCancelado = args.estadoAnterior === 'cancelado'
  const esCancelado = args.estadoNuevo === 'cancelado'

  // No es un cambio de ida y vuelta: el saldo no se toca.
  if (eraCancelado === esCancelado) return 'nada'

  if (esCancelado) {
    // Cancelar: solo hay algo que sacar si se acreditó en algún momento.
    // 'cancelacion' como último movimiento significa que ya estaba
    // revertido: la reversión es idempotente y no vuelve a sacar nada.
    return args.ultimoMovimiento === 'pedido' ? 'revertir' : 'nada'
  }

  // Reactivar: solo hay algo que reponer si estaba revertido.
  // Si nunca se acreditó, NO se inventa un crédito.
  return args.ultimoMovimiento === 'cancelacion' ? 'acreditar' : 'nada'
}

/**
 * Los puntos que hay que pasarle a la RPC.
 *
 * La base ignora el monto cuando ya hay un movimiento del pedido (usa el
 * original), así que el valor es una cota, no el resultado final. Cuando la
 * regla de acumulación da 0 pero hay que reponer algo, se pasa 1 como
 * mínimo para que la base tenga un número con qué trabajar.
 */
export function calcularPuntosParaAjuste(args: {
  puntosCalculados: number
  ajuste: AjustePuntos
}): number {
  if (args.ajuste === 'nada') return 0
  return Math.max(1, Math.floor(Number(args.puntosCalculados) || 0))
}
