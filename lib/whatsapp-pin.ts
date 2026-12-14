// ─────────────────────────────────────────────────────
// lib/whatsapp-pin.ts
// Mensaje de WhatsApp para activar el PIN de Chefsitos.
//
// POR QUÉ ESTÁ SEPARADO
// El cliente propone su PIN y la app le da un código. Ese código tiene que
// llegar al local, que es quien activa el PIN.
//
// El local ya recibe pedidos por WhatsApp con el mismo mecanismo: el link
// wa.me con el mensaje escrito (ver lib/whatsapp-pedido.ts). Se usa el
// mismo patrón porque:
//
//   - no necesita cuenta de Meta ni plantillas aprobadas
//   - no cuesta por mensaje
//   - el local ya lo tiene abierto en el chat del negocio
//   - el cliente ya lo conoce: es como confirma sus pedidos
//
// El mensaje lleva el código y el teléfono del cliente. NO lleva el PIN:
// el PIN no tiene que viajar por el chat, el local lo activa y se lo dice
// al cliente por el canal que ya usen.
// ─────────────────────────────────────────────────────

/** Número del negocio. Cai al valor por defecto si no está configurado. */
export const TELEFONO_NEGOCIO_POR_DEFECTO = '5493834225445'

export interface ParamsMensajePinWhatsApp {
  codigo: string
  telefono: string
  nombre?: string | null
  /** Nombre del local, para que el mensaje sea claro. */
  nombreNegocio?: string | null
}

/**
 * Construye el mensaje que el cliente manda al local para activar su PIN.
 */
export function construirMensajePinWhatsApp(params: ParamsMensajePinWhatsApp): string {
  const nombre = params.nombre?.trim()
  const saludo = nombre ? `Hola, soy ${nombre} y` : 'Hola,'

  return [
    `${saludo} quiero activar mi PIN de Chefsitos.`,
    '',
    `Código de activación: ${params.codigo}`,
    `Teléfono: ${params.telefono}`,
    '',
    'Gracias!',
  ].join('\n')
}

/**
 * Devuelve el numero del negocio tal como lo usa wa.me: solo digitos, con
 * el prefijo de pais y sin el 0 inicial.
 */
export function obtenerTelefonoNegocio(configurado?: string | null): string {
  const crudo = String(configurado ?? '').trim() || TELEFONO_NEGOCIO_POR_DEFECTO
  const digitos = crudo.replace(/\D/g, '')
  if (!digitos) return TELEFONO_NEGOCIO_POR_DEFECTO

  // Mismo criterio que usa el cadete para escribirle al cliente
  // (components/cadeteria/TarjetaPedidoCadete.tsx): un movil argentino
  // necesita el 9 entre el pais y el area.
  if (digitos.length === 10) return '549' + digitos
  if (digitos.length === 11) {
    if (digitos.startsWith('9')) return '54' + digitos
    if (digitos.startsWith('0')) return '549' + digitos.slice(1)
    return '54' + digitos
  }
  if (digitos.length === 13 && digitos.startsWith('00')) return digitos.slice(2)

  // Si ya viene con el prefijo de pais, se respeta tal cual. Asi queda
  // como esta configurado (5493834225445), que es lo que hay que usar.
  if (digitos.startsWith('54') && digitos.length >= 12) return digitos

  // Un 0 inicial es el prefijo de discado: 0383... es 383...
  const local = digitos.startsWith('0') ? digitos.slice(1) : digitos
  return '549' + local
}

/**
 * Arma el link de WhatsApp con el mensaje ya escrito.
 *
 * wa.me abre el chat del numero destino con el texto en el campo: el
 * cliente solo tiene que apretar enviar.
 */
export function construirEnlaceWhatsAppPin(
  telefonoNegocio: string | null | undefined,
  params: ParamsMensajePinWhatsApp
): string {
  const destino = obtenerTelefonoNegocio(telefonoNegocio)
  const mensaje = construirMensajePinWhatsApp(params)
  return `https://wa.me/${destino}?text=${encodeURIComponent(mensaje)}`
}
