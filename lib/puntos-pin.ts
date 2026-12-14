// ─────────────────────────────────────────────────────
// lib/puntos-pin.ts
// Reglas del PIN de Chefsitos. Sin servidor, sin base de datos.
//
// POR QUÉ ESTÁ SEPARADO
// El cliente elige su PIN. El local confirma el código enviado desde su WhatsApp.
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
 * - 'crear'   -> no tiene PIN. Puede solicitar el alta.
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
 * El saldo no depende del PIN: se sigue acumulando igual.
 */
export const MENSAJE_PIN_PEDIDO_AL_LOCAL =
  'Todavía no tenés un PIN. Creá tu cuenta y enviá el código al local por WhatsApp. ' +
  'Mientras tanto tus Chefsitos se siguen acumulando.'

/**
 * Qué tiene que hacer el cliente cuando tiene PIN y quiere canjear.
 */
export const MENSAJE_PIN_ACTIVO =
  'Tu PIN está activo. Nunca lo compartas con el local.'

/**
 * Texto del botón según el estado.
 */
export function etiquetaAccionPin(estado: EstadoPin): string {
  switch (estado) {
    case 'crear':
      return 'Crear cuenta'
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
  // Primero se filtran los no-digitos y despues se recorta: al reves, "12a34"
  // se cortaria en "12a3" y el 4 se perderia.
  return String(valor ?? '').replace(/\D/g, '').slice(0, LONGITUD_PIN)
}

// ─────────────────────────────────────────────────────
// OPCIÓN D: el cliente elige su PIN y lo activa con un código
// ─────────────────────────────────────────────────────
//
// El local ya no tiene que escribir el PIN a mano. El cliente propone uno y
// se lo manda al local por WhatsApp (wa.me, que ya se usa para los pedidos
// y no necesita cuenta de Meta). El local lo activa desde el panel.
//
// El código de activación es lo que ata la solicitud al pedido: el local
// lo ve en pantalla junto con el pedido y confirma que el PIN es de esa
// persona. Un atacante puede proponer un PIN, pero NO puede activarlo.
//
// El PIN nunca viaja solo: viaja con el código. Si alguien ve el PIN en el
// chat de WhatsApp del local, ya tiene el código, y el código solo sirve si
// el local lo activa.

/** Formato del código: 4 caracteres + guion + 2 (ej: "A7K-42"). */
export const FORMATO_CODIGO = /^[A-Z0-9]{4}-\d{2}$/

/** Cantidad de caracteres del código antes del guion. */
export const LONGITUD_CODIGO = 4

/**
 * Normaliza un código de activación: mayúsculas, sin espacios, con el guion
 * en el medio. "a7k42" -> "A7K-42".
 */
export function normalizarCodigo(valor: unknown): string {
  const crudo = String(valor ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (crudo.length !== LONGITUD_CODIGO + 2) return ''
  return crudo.slice(0, LONGITUD_CODIGO) + '-' + crudo.slice(LONGITUD_CODIGO)
}

/**
 * Un código de activación bien formado.
 */
export function esCodigoValido(valor: unknown): boolean {
  return typeof valor === 'string' && FORMATO_CODIGO.test(valor)
}

/**
 * Genera un código de activación.
 *
 * No usa caracteres que se confundan al dictar por WhatsApp: sin O/0 ni
 * I/1.
 */
export function generarCodigoActivacion(azar: () => number = Math.random): string {
  // Sin O/0 ni I/1: son los que mas se confunden dictando por WhatsApp.
  const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  // Los ultimos dos son DIGITOS: es lo que exige el patron de la base
  // (AAAA-99). Con el alfabeto entero, el codigo generado no pasaria la
  // validacion de la RPC.
  const digitos = '23456789'
  let base = ''
  for (let i = 0; i < LONGITUD_CODIGO; i++) {
    base += alfabeto[Math.floor(azar() * alfabeto.length)]
  }
  let numero = ''
  for (let i = 0; i < 2; i++) {
    numero += digitos[Math.floor(azar() * digitos.length)]
  }
  return base + '-' + numero
}

/**
 * Estado de una solicitud de activación de PIN.
 *
 * - 'pendiente' -> el cliente propuso su PIN y espera que el local active.
 * - 'aprobada'  -> el local la activó: el PIN ya sirve para canjear.
 * - 'rechazada' -> el local la rechazó (o se venció).
 */
export type EstadoSolicitudPin = 'pendiente' | 'aprobada' | 'rechazada'

/**
 * Cuánto tiempo tiene el local para activar la solicitud.
 *
 * El PIN no es urgente: el cliente puede proponer uno nuevo cuando quiera. Pero
 * una solicitud vieja sin activar es ruido en el panel, y acorta la ventana
 * para que alguien con un pedido viejo intente activar un PIN.
 */
export const VIGENCIA_SOLICITUD_HORAS = 24

/**
 * Si una solicitud todavía se puede activar.
 */
export function solicitudVigente(creadaEn: string | null | undefined, ahora: number = Date.now()): boolean {
  if (!creadaEn) return false
  const t = new Date(creadaEn).getTime()
  if (!Number.isFinite(t)) return false
  return ahora - t < VIGENCIA_SOLICITUD_HORAS * 60 * 60 * 1000
}

/**
 * Mensaje para el cliente según el estado de su solicitud.
 */
export function mensajeSolicitud(estado: EstadoSolicitudPin): string {
  switch (estado) {
    case 'pendiente':
      return 'Mandanos el código por WhatsApp y volvé acá para comprobar la activación.'
    case 'aprobada':
      return 'Tu PIN ya está activo. Ya podés canjear tus Chefsitos.'
    case 'rechazada':
      return 'No pudimos activar tu PIN. Revisá tu número y pedí otro código.'
    default:
      return ''
  }
}

/** Nombre visible en la tarjeta del club y en el pedido de canje. */
export function nombreSocio(valor: unknown): string | null {
  if (typeof valor !== 'string') return null
  const nombre = valor.trim().replace(/\s+/g, ' ')
  return nombre.length >= 2 && nombre.length <= 60 && /\p{L}/u.test(nombre) &&
    !/[\p{Cc}\p{Cf}]/u.test(nombre) ? nombre : null
}

/** Mismos formatos que public.normalizar_telefono (012). */
export function telefonoSocio(valor: unknown): string | null {
  if (typeof valor !== 'string' || !/^[+()0-9 .-]{1,40}$/.test(valor)) return null
  const d = valor.replace(/\D/g, '')
  const match = /^(?:5415|549|54|15|0)?(\d{10})$/.exec(d)
  return match?.[1] ?? null
}
