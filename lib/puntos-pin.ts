// ─────────────────────────────────────────────────────
// lib/puntos-pin.ts
// Reglas del PIN de Chefsitos. Sin servidor, sin base de datos.
//
// POR QUÉ ESTÁ SEPARADO
// El PIN cambió de dueño: antes lo creaba el cliente desde /chefsitos con
// solo su teléfono, y eso dejaba la puerta abierta a que alguien que
// conociera el número se quedara con la cuenta. Ahora lo inicializa el local
// (migración 014) y el cliente solo puede cambiarlo.
//
// Estas reglas son las que la UI necesita para:
//   - saber qué puede hacer el cliente en cada momento
//   - no ofrecer una acción que el servidor va a rechazar
//   - explicar con claridad qué tiene que hacer
//
// La validación real (hash, existencia del PIN) la hace la base.
// ─────────────────────────────────────────────────────

/** El PIN son 4 dígitos. */
export const LONGITUD_PIN = 4

/**
 * Un PIN válido: exactamente 4 dígitos.
 */
export function esPinValido(pin: unknown): boolean {
  return typeof pin === 'string' && new RegExp(`^\\d{${LONGITUD_PIN}}$`).test(pin)
}

/**
 * Qué puede hacer el cliente con su PIN ahora mismo.
 *
 * - 'crear'   -> no tiene PIN. Antes podía crearlo; ahora lo fija el local.
 * - 'cambiar' -> tiene PIN y puede cambiarlo si conoce el actual.
 * - 'usar'    -> tiene PIN y alcanza para canjear.
 */
export type EstadoPin = 'crear' | 'cambiar' | 'usar'

/**
 * Decide el estado del PIN segun si la cuenta tiene uno.
 */
export function obtenerEstadoPin(tienePin: boolean): EstadoPin {
  return tienePin ? 'cambiar' : 'crear'
}

/**
 * Qué tiene que hacer el cliente cuando todavía no hay PIN.
 *
 * Antes: "creá tu PIN". Ahora: "pedile al local que te fije uno".
 * El saldo no depende del PIN: se sigue acumulando igual.
 */
export const MENSAJE_PIN_PEDIDO_AL_LOCAL =
  'Todavía no tenés un PIN. Pedile al local que te lo fije para poder canjear. ' +
  'Mientras tanto tus Chefsitos se siguen acumulando.'

/**
 * Qué tiene que hacer el cliente cuando tiene PIN y quiere canjear.
 */
export const MENSAJE_PIN_ACTIVO =
  'Tu PIN está activo. Te lo pide el local cuando lo necesitás.'

/**
 * Texto del botón según el estado.
 */
export function etiquetaAccionPin(estado: EstadoPin): string {
  switch (estado) {
    case 'crear':
      return 'Pedir PIN al local'
    case 'cambiar':
      return 'Cambiar PIN'
    default:
      return 'Usar PIN'
  }
}

/**
 * Normaliza lo que el cliente escribe: solo dígitos, máximo 4.
 *
 * Se usa en el input para que no haya que validar en cada tecla.
 */
export function limpiarPin(valor: string): string {
  return String(valor ?? '').replace(/\D/g, '').slice(0, LONGITUD_PIN)
}
