// ─────────────────────────────────────────────────────
// lib/puntos-canje.ts
// Lógica pura del canje de Chefsitos. Sin servidor, sin base de datos.
//
// POR QUÉ ESTÁ SEPARADO
// El endpoint de canje tiene que resolver dos problemas que son fáciles de
// equivocar:
//
//   1. IDEMPOTENCIA. La base deduplica los canjes por pedido_id. Si cada
//      request genera un id nuevo, la deduplicación nunca se activa y un
//      doble toque cobra dos veces. Por eso el id tiene que derivarse de
//      algo ESTABLE que el cliente mande en cada intento.
//
//   2. RECUPERACIÓN. Si el débito de puntos funcionó pero el insert del
//      pedido falló, hay que devolver los puntos. Y si el pedido YA existe
//      (porque el insert sí entró y lo que falló fue la respuesta), no hay
//      que devolver nada: el cliente ya tiene su premio.
//
// Estas decisiones se prueban acá, sin mocks ni red.
// ─────────────────────────────────────────────────────

/** Longitud máxima de la clave de idempotencia que manda el cliente. */
export const MAX_CLAVE_CANJE = 64

/**
 * Valida y normaliza la clave de idempotencia que manda el cliente.
 *
 * Si viene vacía, se genera una del servidor: en ese caso el canje NO es
 * idempotente (cada intento cobra por separado). Por eso el cliente tiene
 * que mandarla siempre.
 *
 * Se aceptan letras, números, guion y guion bajo. Es lo que se usa como
 * parte del id del pedido, así que no puede traer caracteres que rompan el
 * primary key ni el path de la API.
 */
export function normalizarClaveCanje(valor: unknown): string | null {
  const crudo = typeof valor === 'string' ? valor.trim() : ''
  if (!crudo) return null
  if (crudo.length > MAX_CLAVE_CANJE) return null
  if (!/^[A-Za-z0-9_-]+$/.test(crudo)) return null
  return crudo
}

/**
 * Arma el id del pedido de canje a partir de la clave estable.
 *
 * El mismo cliente con la misma clave produce SIEMPRE el mismo id: eso es
 * lo que hace que la base pueda detectar el reintento y no cobrar de nuevo.
 */
export function construirIdPedidoCanje(clave: string): string {
  return `canje-${clave}`
}

/**
 * Qué hacer cuando el pedido de canje ya existe.
 *
 * - 'reenviar'  → el canje ya se procesó bien: se le devuelve al cliente el
 *                 mismo resultado. No se cobra nada extra.
 * - 'revertir'  → no hay pedido pero sí un débito: hay que devolver los
 *                 puntos antes de avisar.
 */
export type DecisionCanje = 'reenviar' | 'revertir'

/**
 * Decide qué hacer tras un insert fallido, según qué se encontró.
 *
 * `existePedido`  → el pedido ya está en la base (el canje se cobró bien).
 * `existeDebito`  → los puntos se debitaron pero no hay pedido.
 */
export function decidirTrasFalloCanje(args: {
  existePedido: boolean
  existeDebito: boolean
}): DecisionCanje {
  if (args.existePedido) return 'reenviar'
  if (args.existeDebito) return 'revertir'
  return 'reenviar'
}
