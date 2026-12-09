import { formatearPrecio } from './utils'

// Constructor único del mensaje de WhatsApp al confirmar un pedido.
// Lo usan la tienda (mobile/desktop) y la carta digital, para que el texto
// que recibe cocina sea idéntico venga de donde venga el pedido.
// El formato replica el histórico de la tienda, con dos salvedades para
// ítems sin precio vinculado (solo pueden venir de la carta): se omite el
// monto de ese ítem y, si hay unidades sin precio, el subtotal se rotula
// parcial y no se muestra un total calculado sobre precios incompletos.

export interface ItemMensajePedidoWhatsApp {
  nombre: string
  cantidad: number
  precio?: number
}

export interface ParamsMensajePedidoWhatsApp {
  mensajeBase?: string | null
  cliente: string
  telefono: string
  // La tienda también conoce 'consumo_local': todo lo que no es delivery
  // se rotula como retiro, igual que en el mensaje histórico.
  tipoEntrega: string
  direccion?: string | null
  metodoPago?: string | null
  observaciones?: string | null
  items: ItemMensajePedidoWhatsApp[]
  costoEnvio?: number
  total?: number
  unidadesSinPrecio?: number
  ubicacionUrl?: string | null
}

export function construirMensajePedidoWhatsApp(params: ParamsMensajePedidoWhatsApp): string {
  const costoEnvio = params.costoEnvio || 0
  const subtotalItems = params.items.reduce(
    (acc, item) => acc + (typeof item.precio === 'number' && item.precio > 0 ? item.precio * item.cantidad : 0),
    0
  )
  const subtotal = params.total !== undefined ? params.total - costoEnvio : subtotalItems
  const total = params.total !== undefined ? params.total : subtotalItems + costoEnvio

  let mensaje = params.mensajeBase
    ? `${params.mensajeBase}\n\n`
    : `¡Hola Chefsy! Hice un pedido :)\n\n`

  mensaje += `Nombre: ${params.cliente}\n`
  mensaje += `Teléfono: ${params.telefono}\n`
  mensaje += `Entrega: ${params.tipoEntrega === 'delivery' ? (params.direccion || 'Delivery') : 'Retiro por local'}\n`
  if (params.ubicacionUrl) {
    mensaje += `Ubicación: ${params.ubicacionUrl}\n`
  }
  mensaje += `Método de pago: ${params.metodoPago?.toUpperCase() || 'NO ESPECIFICADO'}\n`
  if (params.observaciones) {
    mensaje += `Notas: ${params.observaciones}\n`
  }

  mensaje += `\n--------------------------------\n\n`
  mensaje += `Detalle del pedido: \n`

  for (const item of params.items) {
    mensaje +=
      typeof item.precio === 'number' && item.precio > 0
        ? `• ${item.cantidad}x ${item.nombre} - ${formatearPrecio(item.precio * item.cantidad)}\n`
        : `• ${item.cantidad}x ${item.nombre}\n`
  }

  if (params.tipoEntrega === 'delivery') {
    mensaje +=
      costoEnvio === 0
        ? `• Costo de envío - envío gratis!\n`
        : `• Costo de envío - ${formatearPrecio(costoEnvio)}\n`
  }

  if ((params.unidadesSinPrecio || 0) > 0) {
    mensaje += `\nSubtotal parcial: ${formatearPrecio(subtotal)}\n`
  } else {
    mensaje += `\nSubtotal: ${formatearPrecio(subtotal)}\n`
    mensaje += `Total: ${formatearPrecio(total)}\n`
  }

  mensaje += `\n--------------------------------\n\n`
  mensaje += `• Datos de pago\n`
  mensaje += `• Alias: chefsy\n`
  mensaje += `• Titular: Hector Alejandro Obregón\n`
  mensaje += `• Banco: Mercado Pago`

  return mensaje
}

export function construirEnlaceWhatsAppPedido(telefonoDestino: string, mensaje: string): string {
  const telLimpio = telefonoDestino.replace(/\D/g, '')
  return `https://wa.me/${telLimpio}?text=${encodeURIComponent(mensaje)}`
}
