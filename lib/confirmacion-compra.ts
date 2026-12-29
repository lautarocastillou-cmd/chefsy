import { limpiarBebidaRegaloDeNombre } from './pedido-compra'

export function idPedidoCarta() {
  if (typeof crypto.randomUUID === 'function') return 'carta-' + crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return 'carta-' + [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')
}

export function pedidoConfirmado(data: {ok?: unknown; id?: unknown} | null, id: string) {
  return data?.ok === true && data.id === id
}

export interface ComprobantePedidoMinimo {
  ok: true
  id: string
  total: number
  subtotal: number
  costoEnvio: number
  productos: Array<{ idCatalogo?: string; nombre: string; cantidad: number; precio: number }>
  yaProcesado?: boolean
  referencia?: string | null
  recompensa?: { nombre: string; puntos: number; repetido?: boolean } | null
}

export interface RecotizacionPrecioCliente {
  token: string
  total: number
  subtotal: number
  costoEnvio: number
  totalAnterior: number
  cambios: Array<{
    indice?: number
    idCatalogo?: string
    nombre: string
    cantidad?: number
    precioAnterior: number
    precioNuevo: number
    motivo: string
  }>
  productos?: Array<{ idCatalogo?: string; nombre: string; cantidad: number; precio: number }>
  mensaje?: string
}

function importeValido(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
}

export function esRespuestaRecotizacion(data: any): boolean {
  const r = data?.recotizacion
  return data?.motivo === 'recotizacion' && Boolean(r) &&
    typeof r.token === 'string' && r.token.length > 0 &&
    [r.total, r.subtotal, r.costoEnvio, r.totalAnterior].every(importeValido) &&
    r.total === r.subtotal + r.costoEnvio && Array.isArray(r.cambios) &&
    r.cambios.every((c: RecotizacionPrecioCliente['cambios'][number]) =>
      typeof c?.nombre === 'string' && importeValido(c.precioAnterior) && importeValido(c.precioNuevo))
}

function redondear(valor: unknown): number {
  const n = Number(valor)
  return Number.isFinite(n) ? Math.round(n) : NaN
}

function normalizarNombreItem(valor: unknown): string {
  return String(valor ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
}

function coincideItem(esperado: any, recibido: any): boolean {
  if (!esperado || !recibido) return false
  if (Math.trunc(Number(esperado.cantidad)) !== Math.trunc(Number(recibido.cantidad))) return false
  const idOriginal = esperado.idCatalogo ?? esperado.productoId
  const idEsperado = typeof idOriginal === 'string' ? idOriginal.trim() : ''
  const idRecibido = typeof recibido.idCatalogo === 'string' ? recibido.idCatalogo.trim() : ''
  if (idEsperado !== idRecibido) return false
  const nombreEsperado = normalizarNombreItem(esperado.nombre)
  const nombreRecibido = normalizarNombreItem(recibido.nombre)
  if (!nombreEsperado || !nombreRecibido) return false
  if (nombreEsperado === nombreRecibido) return true
  return normalizarNombreItem(limpiarBebidaRegaloDeNombre(esperado.nombre)) === nombreRecibido
}

export function validarComprobantePedido(
  data: any,
  esperado: {
    id: string
    total?: number
    costoEnvio?: number
    productos?: any[]
  }
): data is ComprobantePedidoMinimo {
  if (!data || data.ok !== true || typeof data.id !== 'string' || data.id !== esperado.id) return false
  const total = redondear(data.total)
  const subtotal = redondear(data.subtotal)
  const costoEnvio = redondear(data.costoEnvio)
  if (![data.total, data.subtotal, data.costoEnvio].every(importeValido)) return false
  if (total !== subtotal + costoEnvio) return false
  if (esperado.total !== undefined && total !== redondear(esperado.total)) return false
  if (esperado.costoEnvio !== undefined && costoEnvio !== redondear(esperado.costoEnvio)) return false
  if (!Array.isArray(data.productos) || data.productos.length === 0) return false

  let sumaProductos = 0
  for (const item of data.productos) {
    if (!item || typeof item !== 'object') return false
    if (typeof item.nombre !== 'string' || !item.nombre.trim()) return false
    const cantidad = Number(item.cantidad)
    const precio = redondear(item.precio)
    if (!Number.isSafeInteger(item.cantidad) || cantidad <= 0) return false
    if (!importeValido(item.precio)) return false
    sumaProductos += precio * cantidad
  }
  if (redondear(sumaProductos) !== subtotal) return false

  if (Array.isArray(esperado.productos)) {
    if (esperado.productos.length !== data.productos.length) return false
    for (let i = 0; i < esperado.productos.length; i++) {
      if (!coincideItem(esperado.productos[i], data.productos[i])) return false
    }
  }
  return true
}

export function construirPedidoConfirmado<T extends Record<string, any>>(
  pedidoBase: T,
  comprobante: ComprobantePedidoMinimo
): T {
  const baseProductos = Array.isArray(pedidoBase.productos) ? pedidoBase.productos : []
  const productos = comprobante.productos.map((item, i) => ({
    ...(baseProductos[i] && typeof baseProductos[i] === 'object' ? baseProductos[i] : {}),
    id: baseProductos[i]?.id ?? `comprobado-${i}`,
    ...(item.idCatalogo ? { idCatalogo: item.idCatalogo } : {}),
    nombre: item.nombre,
    cantidad: item.cantidad,
    precio: item.precio,
  }))
  return {
    ...pedidoBase,
    id: comprobante.id,
    total: comprobante.total,
    costoEnvio: comprobante.costoEnvio,
    productos,
  }
}

export function alternativaWhatsApp(enlace: string) {
  try {
    const url = new URL(enlace)
    const numero = url.pathname.slice(1)
    const texto = url.searchParams.get('text')
    if (url.origin !== 'https://wa.me' || !/^\d{6,15}$/.test(numero) || !texto) return null
    return { numero, texto, app: 'whatsapp://send?phone=' + numero + '&text=' + encodeURIComponent(texto) }
  } catch {
    return null
  }
}
