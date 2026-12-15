// El enlace solo contiene una referencia pública. El código llega de vuelta al chat.
/** Número del negocio. Usa el valor por defecto si no está configurado. */
export const TELEFONO_NEGOCIO_POR_DEFECTO = '5493834225445'

export interface ParamsMensajePinWhatsApp {
  codigo: string
  telefono: string
  nombre?: string | null
  /** Nombre del local, para que el mensaje sea claro. */
  nombreNegocio?: string | null
}

/**
 * Construye el mensaje que el cliente manda al local para pedir la verificación.
 */
export function construirMensajePinWhatsApp(params: ParamsMensajePinWhatsApp): string {
  const nombre = params.nombre?.trim()
  const saludo = nombre ? `Hola, soy ${nombre} y` : 'Hola,'

  return [
    `${saludo} quiero verificar mi WhatsApp en Chefsitos.`,
    '',
    `Solicitud Chefsitos: ${params.codigo}`,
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
