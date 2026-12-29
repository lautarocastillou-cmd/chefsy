// Reglas puras del Bloque 12.1: redondeo único, recotización y comprobante
// mínimo para altas y repeticiones. Sin React, red, Supabase ni timers.

export const NOMBRES_BEBIDA_REGALO = [
  'Bebida de regalo: Fanta 375cc',
  'Bebida de regalo: Sprite 375cc',
  'Bebida de regalo: Coca-Cola 375cc',
]

/** Única regla de redondeo monetario del flujo de compra: pesos enteros. */
export function redondearPesos(valor: unknown): number {
  const n = Number(valor)
  if (!Number.isFinite(n)) return 0
  return Math.round(n)
}

export function precioUnitarioPedido(valor: unknown): number {
  return Math.max(0, redondearPesos(valor))
}

export function subtotalLineaPedido(precioUnitario: unknown, cantidad: unknown): number {
  const cant = Math.max(0, Math.trunc(Number(cantidad) || 0))
  return redondearPesos(precioUnitario) * cant
}

export function totalPedido(subtotal: unknown, costoEnvio: unknown): number {
  return redondearPesos(redondearPesos(subtotal) + redondearPesos(costoEnvio))
}

export function limpiarBebidaRegaloDeNombre(nombre: string): string {
  let limpio = String(nombre ?? '')
  for (const token of NOMBRES_BEBIDA_REGALO) {
    if (limpio.includes(token)) limpio = limpio.split(token).join('')
  }
  return limpio
    .replace(/\(\+\s*\|\s*/g, '(+ ')
    .replace(/\s*\|\s*\)/g, ')')
    .replace(/\(\+\s*,/g, '(+ ')
    .replace(/,\s*\)/g, ')')
    .replace(/,\s*,/g, ',')
    .replace(/\(\+\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizarTextoPedido(valor: unknown): string {
  return String(valor ?? '').replace(/\s+/g, ' ').trim()
}

export function normalizarNombreComparacion(valor: unknown): string {
  return normalizarTextoPedido(limpiarBebidaRegaloDeNombre(String(valor ?? ''))).toLowerCase()
}

/** Normaliza teléfonos con la misma regla nacional que la base (10 dígitos). */
export function normalizarTelefonoPedido(valor: unknown): string | null {
  let d = String(valor ?? '').replace(/\D/g, '')
  if (d.startsWith('54') && d.length >= 12) d = d.slice(2)
  if (d.startsWith('9') && d.length === 11) d = d.slice(1)
  if (d.startsWith('15') && d.length === 12) d = d.slice(2)
  if (d.startsWith('0') && d.length === 11) d = d.slice(1)
  if (/^\d{10}$/.test(d)) return d
  // Carta admite desde 6 dígitos y Tienda desde 8. Sólo para comparar.
  return /^\d{6,15}$/.test(d) ? d : null
}

export interface CambioPrecioPedido {
  indice?: number
  idCatalogo?: string
  nombre: string
  cantidad?: number
  precioAnterior: number
  precioNuevo: number
  motivo: string
}

export interface ItemComprobantePedido {
  idCatalogo?: string
  nombre: string
  cantidad: number
  precio: number
}

export interface ProductoPrecioCatalogo {
  id: string
  nombre: string
  precio: number
  activo?: boolean | null
}

export interface EstadoPromoParaCotizar {
  disponible: boolean
  config: {
    precioPromo: number
    precioRegular: number
  }
}

export interface EntradaCotizacionPedido {
  productos: any[]
  mapaProductos: Map<string, ProductoPrecioCatalogo>
  promoFlash: EstadoPromoParaCotizar | null
  esItemPromoFlash: (item: any, precioPromoMax?: number) => boolean
  tipoEntrega: 'delivery' | 'retiro'
  costoEnvio: number
  costoEnvioDeclarado?: unknown
}

export type ResultadoCotizacionPedido =
  | {
      ok: true
      subtotal: number
      costoEnvio: number
      total: number
      productos: any[]
      comprobanteProductos: ItemComprobantePedido[]
      cambios: CambioPrecioPedido[]
      promoConvertidaARegular: boolean
    }
  | { ok: false; status: number; error: string }

export function cotizarPedido(entrada: EntradaCotizacionPedido): ResultadoCotizacionPedido {
  const productosCotizados: any[] = []
  const comprobanteProductos: ItemComprobantePedido[] = []
  const cambios: CambioPrecioPedido[] = []
  let subtotal = 0
  let promoConvertidaARegular = false

  for (let indice = 0; indice < entrada.productos.length; indice++) {
    const item = entrada.productos[indice] || {}
    const idProducto = item.idCatalogo || item.id
    const cantidad = Number(item.cantidad)
    if (!Number.isInteger(cantidad) || cantidad <= 0 || cantidad > 50) {
      return {
        ok: false,
        status: 400,
        error: `Cantidad inválida para el producto "${item.nombre || 'desconocido'}"`,
      }
    }

    const precioCliente = precioUnitarioPedido(item.precio)
    const esPromo = Boolean(
      entrada.promoFlash && entrada.esItemPromoFlash(item, entrada.promoFlash.config.precioPromo)
    )
    const prodDb = entrada.mapaProductos.get(idProducto)
    const pagoConPuntos = Boolean(item.pago_con_puntos || item.nombre?.includes('[PAGADO CON PUNTOS]'))
    let precioEfectivo = precioCliente
    let motivo = ''

    if (esPromo && entrada.promoFlash) {
      if (!entrada.promoFlash.disponible) {
        const precioCatalogo = prodDb ? redondearPesos(prodDb.precio) : 0
        const precioPromo = redondearPesos(entrada.promoFlash.config.precioPromo)
        const precioRegular = redondearPesos(entrada.promoFlash.config.precioRegular)
        precioEfectivo = precioCatalogo > precioPromo
          ? precioCatalogo
          : precioRegular > precioPromo
            ? precioRegular
            : precioCliente
        motivo = 'promo-no-disponible'
        promoConvertidaARegular = true
      } else {
        if (pagoConPuntos) {
          return { ok: false, status: 400, error: 'La Promo Burger Cheese $5.000 no se puede canjear con puntos.' }
        }
        // El precio enviado puede incluir adicionales elegidos en la tienda.
        precioEfectivo = Math.max(precioCliente, redondearPesos(entrada.promoFlash.config.precioPromo))
        motivo = 'precio-promo'
      }
    } else if (prodDb) {
      if (prodDb.activo === false) {
        return { ok: false, status: 400, error: `El producto "${prodDb.nombre}" no está disponible en este momento.` }
      }
      if (pagoConPuntos) {
        return {
          ok: false,
          status: 400,
          error: 'El pago con puntos en el carrito ya no esta disponible. Canjea tus Chefsitos desde Chefsitos.',
        }
      }
      const precioBaseDb = redondearPesos(prodDb.precio)
      if (precioCliente < precioBaseDb) {
        precioEfectivo = precioBaseDb
        motivo = 'precio-catalogo'
      }
    }

    if (precioEfectivo !== precioCliente) {
      cambios.push({
        indice,
        ...(typeof item.idCatalogo === 'string' && item.idCatalogo ? { idCatalogo: item.idCatalogo } : {}),
        nombre: String(item.nombre ?? ''),
        cantidad,
        precioAnterior: precioCliente,
        precioNuevo: precioEfectivo,
        motivo: motivo || 'redondeo',
      })
    }

    subtotal += precioEfectivo * cantidad
    productosCotizados.push({ ...item, precio: precioEfectivo })
    comprobanteProductos.push({
      ...(typeof item.idCatalogo === 'string' && item.idCatalogo ? { idCatalogo: item.idCatalogo } : {}),
      nombre: String(item.nombre ?? ''),
      cantidad,
      precio: precioEfectivo,
    })
  }

  subtotal = redondearPesos(subtotal)
  const envio = redondearPesos(entrada.costoEnvio)
  if (entrada.costoEnvioDeclarado !== undefined && entrada.costoEnvioDeclarado !== null) {
    const envioDeclaradoNum = Number(entrada.costoEnvioDeclarado)
    if (Number.isFinite(envioDeclaradoNum) && redondearPesos(envioDeclaradoNum) !== envio) {
      cambios.push({
        nombre: 'Costo de envío',
        precioAnterior: redondearPesos(envioDeclaradoNum),
        precioNuevo: envio,
        motivo: 'envio',
      })
    }
  }

  return {
    ok: true,
    subtotal,
    costoEnvio: envio,
    total: totalPedido(subtotal, envio),
    productos: productosCotizados,
    comprobanteProductos,
    cambios,
    promoConvertidaARegular,
  }
}

function fnv1a(texto: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < texto.length; i++) {
    hash ^= texto.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function tokenRecotizacion(entrada: {
  id: string
  subtotal: number
  costoEnvio: number
  total: number
  productos: ItemComprobantePedido[]
}): string {
  const detalle = (entrada.productos || []).map(p => [
    p.idCatalogo || '',
    p.nombre || '',
    Number(p.cantidad) || 0,
    Number(p.precio) || 0,
  ])
  const base = JSON.stringify([
    'recotizacion-v1',
    entrada.id,
    redondearPesos(entrada.subtotal),
    redondearPesos(entrada.costoEnvio),
    redondearPesos(entrada.total),
    detalle,
  ])
  return 'rq1-' + fnv1a(base) + '-' + fnv1a(base + '|detalle')
}

export interface RecotizacionPrecio {
  token: string
  total: number
  subtotal: number
  costoEnvio: number
  totalAnterior: number
  cambios: CambioPrecioPedido[]
  productos: ItemComprobantePedido[]
  mensaje: string
}

export function crearRecotizacion(entrada: {
  id: string
  totalAnterior: number
  subtotal: number
  costoEnvio: number
  total: number
  cambios: CambioPrecioPedido[]
  productos: ItemComprobantePedido[]
}): RecotizacionPrecio {
  const total = redondearPesos(entrada.total)
  return {
    token: tokenRecotizacion({
      id: entrada.id,
      subtotal: entrada.subtotal,
      costoEnvio: entrada.costoEnvio,
      total,
      productos: entrada.productos,
    }),
    total,
    subtotal: redondearPesos(entrada.subtotal),
    costoEnvio: redondearPesos(entrada.costoEnvio),
    totalAnterior: redondearPesos(entrada.totalAnterior),
    cambios: entrada.cambios,
    productos: entrada.productos,
    mensaje: `El importe del pedido cambió. El total actualizado es $${total.toLocaleString('es-AR')}.`,
  }
}

export function aceptacionPrecioValida(
  cuerpo: any,
  recotizacion: RecotizacionPrecio
): boolean {
  const aceptacion = cuerpo?.aceptacionPrecio
  if (!aceptacion || typeof aceptacion !== 'object') return false
  if (typeof aceptacion.token !== 'string' || aceptacion.token !== recotizacion.token) return false
  return aceptacion.total === recotizacion.total && redondearPesos(cuerpo.total) === recotizacion.total
}

function claveEstableItem(item: any): string {
  const idCatalogo = item?.idCatalogo ?? item?.idProductoCatalogo ?? item?.productoId ?? item?.producto_id ?? item?.id_producto
  return typeof idCatalogo === 'string' && idCatalogo.trim() ? 'id:' + idCatalogo.trim() : ''
}

function esLineaExtra(item: any): boolean {
  return Boolean(item && typeof item === 'object' && (
    item.canjeClub === true || String(item.id ?? '').startsWith('canje-extra-')
  ))
}

export function productosEstablesPedido(productos: unknown): Array<{ id: string; nombre: string; cantidad: number }> | null {
  if (!Array.isArray(productos)) return null
  return productos
    .filter((item: any) => item && typeof item === 'object' && !esLineaExtra(item))
    .map((item: any) => ({
      id: claveEstableItem(item),
      nombre: normalizarNombreComparacion(item.nombre),
      cantidad: Math.trunc(Number(item.cantidad) || 0),
    }))
}

export interface SolicitudRepeticionPedido {
  total: number
  coordenadas?: { latitud: number; longitud: number } | null
  direccion?: string
  cliente: string
  telefono: string
  tipoEntrega: string
  metodoPago: string
  observaciones?: string | null
  productos: any[]
  extra?: {
    id: string
    indice: number
    puntos: number
  } | null
}

export interface ComprobanteDesdePersistido {
  ok: true
  total: number
  subtotal: number
  costoEnvio: number
  productos: ItemComprobantePedido[]
  recompensa: { nombre: string; puntos: number; repetido: true } | null
}

export function validarRepeticionPedido(
  persistido: any,
  solicitud: SolicitudRepeticionPedido
): ComprobanteDesdePersistido | null {
  if (!persistido || typeof persistido !== 'object') return null
  if (String(persistido.estado || '').toLowerCase() === 'cancelado') return null

  const telPersistido = normalizarTelefonoPedido(persistido.telefono)
  const telSolicitud = normalizarTelefonoPedido(solicitud.telefono)
  if (!telPersistido || !telSolicitud || telPersistido !== telSolicitud) return null
  if (normalizarTextoPedido(persistido.cliente).toLowerCase() !== normalizarTextoPedido(solicitud.cliente).toLowerCase()) return null
  if (String(persistido.tipoEntrega || '') !== String(solicitud.tipoEntrega || '')) return null
  if (redondearPesos(solicitud.total) !== redondearPesos(persistido.total)) return null
  if (solicitud.tipoEntrega === 'delivery') {
    // La geocodificación inversa puede cambiar el texto, pero conserva el pin.
    const a = persistido.coordenadas
    const b = solicitud.coordenadas
    if (a || b) {
      if (!a || !b || !Number.isFinite(b.latitud) || !Number.isFinite(b.longitud) ||
          a.latitud !== b.latitud || a.longitud !== b.longitud) return null
    } else if (normalizarTextoPedido(persistido.direccion) !== normalizarTextoPedido(solicitud.direccion)) return null
  }
  if (String(persistido.metodoPago || '').toLowerCase() !== String(solicitud.metodoPago || '').toLowerCase()) return null
  if (normalizarTextoPedido(persistido.observaciones) !== normalizarTextoPedido(solicitud.observaciones)) return null

  const establesPersistidos = productosEstablesPedido(persistido.productos)
  const establesSolicitud = productosEstablesPedido(solicitud.productos)
  if (!establesPersistidos || !establesSolicitud) return null
  if (JSON.stringify(establesPersistidos) !== JSON.stringify(establesSolicitud)) return null

  const lineasCrudas = Array.isArray(persistido.productos) ? persistido.productos : []
  const lineasExtra = lineasCrudas.filter(esLineaExtra)
  const extraSolicitado = solicitud.extra || null

  if (extraSolicitado) {
    if (lineasExtra.length !== 1) return null
    const lineaExtra = lineasExtra[0]
    const ticketEsperado = 'canje-extra-' + String(persistido.id)
    if (String(lineaExtra.id || '') !== ticketEsperado) return null
    if (String(lineaExtra.idCatalogo || '') !== String(extraSolicitado.id)) return null
    if (String(lineaExtra.posicionPlato ?? '') !== String(extraSolicitado.indice)) return null
    const puntosPersistidos = Number(persistido.puntos_gastados)
    if (!Number.isFinite(puntosPersistidos) || puntosPersistidos !== Number(extraSolicitado.puntos)) return null
  } else if (lineasExtra.length > 0) {
    return null
  }

  const lineasBase = lineasCrudas.filter((item: any) => item && typeof item === 'object' && !esLineaExtra(item))
  if (lineasBase.length === 0) return null
  const productos: ItemComprobantePedido[] = []
  let subtotal = 0
  for (const item of lineasBase) {
    const cantidad = Math.trunc(Number(item.cantidad) || 0)
    const precio = redondearPesos(item.precio)
    if (cantidad <= 0) return null
    subtotal += precio * cantidad
    productos.push({
      ...(typeof item.idCatalogo === 'string' && item.idCatalogo ? { idCatalogo: item.idCatalogo } : {}),
      nombre: String(item.nombre ?? ''),
      cantidad,
      precio,
    })
  }
  subtotal = redondearPesos(subtotal)
  const costoEnvio = redondearPesos(persistido.costoEnvio ?? 0)
  const total = redondearPesos(persistido.total)
  if (!Number.isFinite(Number(persistido.total)) || total !== totalPedido(subtotal, costoEnvio)) return null

  let recompensa: ComprobanteDesdePersistido['recompensa'] = null
  if (extraSolicitado) {
    const lineaExtra = lineasExtra[0]
    const puntos = Number(persistido.puntos_gastados)
    recompensa = {
      nombre: String(lineaExtra.nombre || ''),
      puntos: Number.isFinite(puntos) ? puntos : Number(extraSolicitado.puntos),
      repetido: true,
    }
  }

  return { ok: true, total, subtotal, costoEnvio, productos, recompensa }
}

/**
 * Equivalencia para el alta administrativa (POS): compara sólo datos
 * estables del pedido, excluyendo estado y marcas de tiempo, que pueden
 * avanzar entre el alta y un reintento legítimo.
 */
export function repeticionAdminEquivalente(persistido: any, payload: any): boolean {
  if (!persistido || typeof persistido !== 'object' || !payload || typeof payload !== 'object') return false
  if (!payload.id || persistido.id !== payload.id) return false
  if (Boolean(persistido.es_prueba) !== (Boolean(payload.es_prueba) || payload.turno_tipo === 'prueba')) return false
  if ((persistido.turno_tipo || 'noche') !== (payload.turno_tipo || 'noche')) return false
  for (const campo of ['observaciones', 'direccion']) {
    if (normalizarTextoPedido(persistido[campo]) !== normalizarTextoPedido(payload[campo])) return false
  }
  for (const campo of ['latitud', 'longitud']) {
    if (persistido.coordenadas?.[campo] !== payload.coordenadas?.[campo]) return false
  }
  for (const campo of ['montoEfectivo', 'montoTransferencia', 'montoTarjeta', 'puntos_gastados']) {
    if (Number(persistido[campo] ?? 0) !== Number(payload[campo] ?? 0)) return false
  }
  if (String(persistido.estado || '').toLowerCase() === 'cancelado') return false
  if (!Number.isFinite(Number(payload.total)) || redondearPesos(payload.total) !== redondearPesos(persistido.total)) return false
  const envioPayload = payload.costoEnvio === undefined || payload.costoEnvio === null ? 0 : redondearPesos(payload.costoEnvio)
  if (envioPayload !== redondearPesos(persistido.costoEnvio ?? 0)) return false
  if (String(persistido.tipoEntrega || '') !== String(payload.tipoEntrega || '')) return false
  if (String(persistido.metodoPago || '').toLowerCase() !== String(payload.metodoPago || '').toLowerCase()) return false
  if (normalizarTextoPedido(persistido.cliente).toLowerCase() !== normalizarTextoPedido(payload.cliente).toLowerCase()) return false
  // Mostrador guarda literalmente "Sin especificar" cuando falta teléfono.
  if (normalizarTextoPedido(persistido.telefono) !== normalizarTextoPedido(payload.telefono)) {
    const telPersistido = normalizarTelefonoPedido(persistido.telefono)
    const telPayload = normalizarTelefonoPedido(payload.telefono)
    if (!telPersistido || !telPayload || telPersistido !== telPayload) return false
  }
  if (!Array.isArray(payload.productos) || !Array.isArray(persistido.productos) ||
      persistido.productos.length !== payload.productos.length) return false
  return payload.productos.every((item: any, indice: number) => {
    const linea = persistido.productos[indice]
    return item && linea && claveEstableItem(item) === claveEstableItem(linea) &&
      normalizarTextoPedido(item.nombre) === normalizarTextoPedido(linea.nombre) &&
      Number(item.cantidad) === Number(linea.cantidad) && Number(item.precio) === Number(linea.precio) &&
      esLineaExtra(item) === esLineaExtra(linea)
  })
}

// ── Recuperación del intento tras recargar la página (12.2) ─────────────────
// Sólo se persiste el ID del intento, la huella de su firma y, si el cliente
// ya aceptó una recotización, el token de esa cotización con sus importes.
// Nunca PIN, tokens de sesión ni datos personales: la firma viaja hasheada.

export interface AceptacionIntentoPersistida {
  token: string
  total: number
  costoEnvio: number
}

export interface IntentoPedidoPersistido {
  id: string
  huella: string
  aceptacion?: AceptacionIntentoPersistida
}

export interface AlmacenamientoIntento {
  getItem: (clave: string) => string | null
  setItem: (clave: string, valor: string) => void
  removeItem: (clave: string) => void
}

// Resolver antes de escribir. Reabrir y volver a recargar el mismo intento
// debe conservar tanto el ID como el último importe aceptado.
export function prepararIntentoCompra(
  guardado: IntentoPedidoPersistido | null,
  firma: string,
  nuevoId: () => string,
  actual: { id: string; firma: string } | null,
  aceptacion?: AceptacionIntentoPersistida | null
): IntentoPedidoPersistido {
  const huella = huellaIntentoPedido(firma)
  const previo = guardado?.huella === huella ? guardado : null
  const id = actual?.firma === firma ? actual.id : previo?.id ?? nuevoId()
  const precio = aceptacion ?? (previo?.id === id ? previo.aceptacion : undefined)
  return { id, huella, ...(precio ? { aceptacion: precio } : {}) }
}

export function huellaIntentoPedido(texto: string): string {
  return 'h1-' + fnv1a(texto) + '-' + fnv1a(texto + '|intento')
}

export function almacenamientoSesionSeguro(): AlmacenamientoIntento | null {
  try {
    const almacenamiento = (globalThis as { sessionStorage?: unknown }).sessionStorage as AlmacenamientoIntento | undefined
    return almacenamiento && typeof almacenamiento.getItem === 'function' ? almacenamiento : null
  } catch {
    return null
  }
}

function aceptacionPersistidaValida(valor: unknown): AceptacionIntentoPersistida | null {
  if (!valor || typeof valor !== 'object') return null
  const candidata = valor as Record<string, unknown>
  if (typeof candidata.token !== 'string' || !candidata.token) return null
  if (!Number.isSafeInteger(candidata.total) || (candidata.total as number) < 0) return null
  if (!Number.isSafeInteger(candidata.costoEnvio) || (candidata.costoEnvio as number) < 0) return null
  return {
    token: candidata.token,
    total: candidata.total as number,
    costoEnvio: candidata.costoEnvio as number,
  }
}

export function leerIntentoPersistido(
  almacenamiento: AlmacenamientoIntento | null,
  clave: string
): IntentoPedidoPersistido | null {
  try {
    if (!almacenamiento) return null
    const crudo = almacenamiento.getItem(clave)
    if (!crudo) return null
    const parsed = JSON.parse(crudo) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return null
    if (typeof parsed.id !== 'string' || !parsed.id || parsed.id.length > 64) return null
    if (typeof parsed.huella !== 'string' || !parsed.huella) return null
    const aceptacion = aceptacionPersistidaValida(parsed.aceptacion)
    return {
      id: parsed.id,
      huella: parsed.huella,
      ...(aceptacion ? { aceptacion } : {}),
    }
  } catch {
    return null
  }
}

export function guardarIntentoPersistido(
  almacenamiento: AlmacenamientoIntento | null,
  clave: string,
  intento: IntentoPedidoPersistido
): void {
  try {
    if (!almacenamiento || !intento) return
    if (typeof intento.id !== 'string' || !intento.id || intento.id.length > 64) return
    if (typeof intento.huella !== 'string' || !intento.huella) return
    const aceptacion = aceptacionPersistidaValida(intento.aceptacion)
    almacenamiento.setItem(clave, JSON.stringify({
      id: intento.id,
      huella: intento.huella,
      ...(aceptacion ? { aceptacion } : {}),
    }))
  } catch { /* almacenamiento bloqueado: el intento sigue sólo en memoria */ }
}

export function limpiarIntentoPersistido(
  almacenamiento: AlmacenamientoIntento | null,
  clave: string
): void {
  try {
    almacenamiento?.removeItem(clave)
  } catch { /* nada que limpiar */ }
}
