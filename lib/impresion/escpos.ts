// ─────────────────────────────────────────────────────
// lib/impresion/escpos.ts
// Codificador binario de comandos ESC/POS nativos para
// impresoras térmicas de 80mm (48 columnas) y 58mm (32 columnas).
// Tipografía nítida con espaciado natural (no apretado)
// y tamaño proporcional a las comandas estándar de Chefsy.
// ─────────────────────────────────────────────────────

import { Pedido } from '@/tipos'
import { formatearMontoTicket, formatearHoraTicket } from '@/lib/impresion/formato-ticket'
import {
  anchoColumnas as calcularAnchoColumnas,
  DOTS_POR_MM,
  dotsInterlineado,
  normalizarDocumento,
  TIPOGRAFIA_POR_DEFECTO,
  TipografiaDocumento,
} from '@/lib/impresion/tipografia'

export interface OpcionesImpresion {
  anchoMm?: 80 | 58
  cortarPapel?: boolean
  abrirCajon?: boolean
  sonarAlarma?: boolean
  /** Solo ticket cliente: imprime alias/titular/banco al pie (respuesta S). */
  conDatosPago?: boolean
  /** Tipografía del documento a generar. Si falta, se usa la de por defecto. */
  tipografia?: TipografiaDocumento
}

// ── Comandos ESC/POS estándar ─────────────────────────
const COMANDOS = {
  INIT: [0x1b, 0x40], // ESC @ (Inicializar impresora)
  CODE_PAGE_CP850: [0x1b, 0x74, 0x02], // ESC t 2 (Página de códigos CP850 Multilingual)
  FONT_A: [0x1b, 0x4d, 0x00], // ESC M 0 (Fuente A estándar 12x24 dots)
  FONT_B: [0x1b, 0x4d, 0x01], // ESC M 1 (Fuente B compacta 9x17 dots)
  ALIGN_LEFT: [0x1b, 0x61, 0x00], // ESC a 0
  ALIGN_CENTER: [0x1b, 0x61, 0x01], // ESC a 1
  ALIGN_RIGHT: [0x1b, 0x61, 0x02], // ESC a 2
  BOLD_ON: [0x1b, 0x45, 0x01], // ESC E 1
  BOLD_OFF: [0x1b, 0x45, 0x00], // ESC E 0
  SIZE_NORMAL: [0x1d, 0x21, 0x00], // GS ! 0 (Tamaño 1x1 natural)
  SIZE_DOUBLE_HEIGHT: [0x1d, 0x21, 0x01], // GS ! 1
  SIZE_DOUBLE_WIDTH: [0x1d, 0x21, 0x10], // GS ! 16
  SIZE_DOUBLE: [0x1d, 0x21, 0x11], // GS ! 17 (Doble ancho y alto proporcionado)
  SIZE_QUADRUPLE: [0x1d, 0x21, 0x22], // GS ! 34
  UNDERLINE_ON: [0x1b, 0x2d, 0x01], // ESC - 1
  UNDERLINE_OFF: [0x1b, 0x2d, 0x00], // ESC - 0
  FEED_LINES: (n: number) => [0x1b, 0x64, n], // ESC d n
  CUT_PAPER: [0x1d, 0x56, 0x41, 0x03], // GS V A 3 (Alimentar 3 líneas y cortar)
  CUT_PAPER_PARTIAL: [0x1d, 0x56, 0x01], // GS V 1 (Corte parcial)
  DRAWER_KICK: [0x1b, 0x70, 0x00, 0x19, 0xfa], // ESC p 0 25 250 (Abrir cajón)
  BEEP: [0x1b, 0x42, 0x02, 0x02], // ESC B 2 2 (Buzzer / pitido)
}

/**
 * Convierte un string JavaScript (Unicode) a bytes CP850 / Latin1
 * para que los acentos y la ñ se impriman correctamente en impresoras térmicas.
 */
export function stringABytesCP850(texto: string): number[] {
  const bytes: number[] = []
  const textoLimpio = texto.replace(/↳/g, '->')

  const mapaEspeciales: Record<string, number> = {
    á: 0xa0,
    é: 0x82,
    í: 0xa1,
    ó: 0xa2,
    ú: 0xa3,
    Á: 0xb5,
    É: 0x90,
    Í: 0xd6,
    Ó: 0xe0,
    Ú: 0xe9,
    ñ: 0xa4,
    Ñ: 0xa5,
    ü: 0x81,
    Ü: 0x9a,
    '¡': 0xad,
    '¿': 0xa8,
    '°': 0xf8,
    '·': 0xfa,
    '•': 0x07,
  }

  for (let i = 0; i < textoLimpio.length; i++) {
    const char = textoLimpio[i]
    if (mapaEspeciales[char]) {
      bytes.push(mapaEspeciales[char])
    } else {
      const code = char.charCodeAt(0)
      if (code < 128) {
        bytes.push(code)
      } else {
        const normalizado = char.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        bytes.push(normalizado.charCodeAt(0) || 0x20)
      }
    }
  }

  return bytes
}

export class EscPosBuilder {
  private buffer: number[] = []
  private anchoColumnas: number
  private tamanoBase: { ancho: number; alto: number }

  constructor(anchoMm: 80 | 58 = 80, tipografia?: TipografiaDocumento) {
    const documento = normalizarDocumento(tipografia, TIPOGRAFIA_POR_DEFECTO.ticket)
    this.tamanoBase = { ancho: documento.ancho, alto: documento.alto }
    // Las columnas dependen de la fuente, el tamaño horizontal y el interletrado:
    // con 1 dot de espaciado ya no entran 48 caracteres en 80 mm.
    this.anchoColumnas = calcularAnchoColumnas(anchoMm, documento)

    this.buffer.push(...COMANDOS.INIT)
    this.buffer.push(...COMANDOS.CODE_PAGE_CP850)
    this.buffer.push(...(documento.fuente === 'B' ? COMANDOS.FONT_B : COMANDOS.FONT_A))
    this.buffer.push(0x1b, 0x20, documento.interletrado) // ESC SP (interletrado)
    this.buffer.push(0x1b, 0x33, dotsInterlineado(documento)) // ESC 3 (interlineado)
    this.aplicarTamano(documento.ancho, documento.alto)
  }

  private aplicarTamano(ancho: number, alto: number): this {
    const anchoFinal = Math.max(1, Math.min(8, Math.round(ancho)))
    const altoFinal = Math.max(1, Math.min(8, Math.round(alto)))
    this.buffer.push(0x1d, 0x21, ((anchoFinal - 1) << 4) | (altoFinal - 1))
    return this
  }

  alinear(alineacion: 'izq' | 'centro' | 'der'): this {
    if (alineacion === 'centro') this.buffer.push(...COMANDOS.ALIGN_CENTER)
    else if (alineacion === 'der') this.buffer.push(...COMANDOS.ALIGN_RIGHT)
    else this.buffer.push(...COMANDOS.ALIGN_LEFT)
    return this
  }

  negrita(activar: boolean = true): this {
    this.buffer.push(...(activar ? COMANDOS.BOLD_ON : COMANDOS.BOLD_OFF))
    return this
  }

  tamano(tipo: 'normal' | 'doble_alto' | 'doble_ancho' | 'doble' | 'cuadruple'): this {
    const { ancho, alto } = this.tamanoBase
    if (tipo === 'doble') return this.aplicarTamano(ancho * 2, alto * 2)
    if (tipo === 'doble_alto') return this.aplicarTamano(ancho, alto * 2)
    if (tipo === 'doble_ancho') return this.aplicarTamano(ancho * 2, alto)
    if (tipo === 'cuadruple') return this.aplicarTamano(ancho * 3, alto * 3)
    return this.aplicarTamano(ancho, alto)
  }

  fuente(tipo: 'A' | 'B'): this {
    this.buffer.push(...(tipo === 'B' ? COMANDOS.FONT_B : COMANDOS.FONT_A))
    return this
  }

  espaciado(dots: number = 1): this {
    this.buffer.push(0x1b, 0x20, Math.max(0, Math.min(32, dots)))
    return this
  }

  interlineado(dots?: number): this {
    if (dots === undefined) {
      this.buffer.push(0x1b, 0x32) // Reset a 1/6 pulgada
    } else {
      this.buffer.push(0x1b, 0x33, Math.max(0, Math.min(255, dots)))
    }
    return this
  }

  subrayar(activar: boolean = true): this {
    this.buffer.push(...(activar ? COMANDOS.UNDERLINE_ON : COMANDOS.UNDERLINE_OFF))
    return this
  }

  texto(str: string): this {
    this.buffer.push(...stringABytesCP850(str))
    return this
  }

  linea(str: string = ''): this {
    this.texto(str)
    this.buffer.push(0x0a) // \n
    return this
  }

  separador(char: string = '-'): this {
    const sep = char.repeat(this.anchoColumnas)
    this.alinear('centro')
    this.tamano('normal')
    this.negrita(false)
    this.linea(sep)
    return this
  }

  /**
   * Imprime dos textos justificados a los extremos (ej: "2x Hamburguesa Clásica         $12.500")
   * Por defecto utiliza espacios limpios sin relleno de puntos para replicar la tabla limpia de Chefsy.
   */
  filaDosColumnas(izq: string, der: string, relleno: string = ' '): this {
    const lenDer = der.length
    const espacioMaxIzq = this.anchoColumnas - lenDer - 1

    if (izq.length <= espacioMaxIzq) {
      const espacioDisponible = Math.max(1, this.anchoColumnas - izq.length - lenDer)
      const lineaTexto = izq + relleno.repeat(espacioDisponible) + der
      this.alinear('izq').linea(lineaTexto)
    } else {
      // Si el texto izquierdo es muy largo, partimos de forma elegante para no truncar con '..'
      const palabras = izq.split(' ')
      let linea1 = ''
      let linea2 = ''

      for (const pal of palabras) {
        if (!linea2 && (linea1 + (linea1 ? ' ' : '') + pal).length <= espacioMaxIzq) {
          linea1 += (linea1 ? ' ' : '') + pal
        } else {
          linea2 += (linea2 ? ' ' : '') + pal
        }
      }

      if (linea2) {
        this.alinear('izq').linea(linea1)
        const espacio2 = Math.max(1, this.anchoColumnas - linea2.length - lenDer)
        this.alinear('izq').linea(linea2 + relleno.repeat(espacio2) + der)
      } else {
        const espacio = Math.max(1, this.anchoColumnas - izq.length - lenDer)
        this.alinear('izq').linea(izq + relleno.repeat(espacio) + der)
      }
    }
    return this
  }

  alimentar(lineas: number = 3): this {
    this.buffer.push(...COMANDOS.FEED_LINES(lineas))
    return this
  }

  /** Avanza el papel una cantidad exacta de dots sin imprimir contenido. */
  alimentarDots(dots: number): this {
    let restante = Math.max(0, Math.round(dots))
    while (restante > 0) {
      const paso = Math.min(255, restante)
      this.buffer.push(0x1b, 0x4a, paso) // ESC J n (imprimir y avanzar n dots)
      restante -= paso
    }
    return this
  }

  cortar(parcial: boolean = false): this {
    this.alimentar(2)
    this.buffer.push(...(parcial ? COMANDOS.CUT_PAPER_PARTIAL : COMANDOS.CUT_PAPER))
    return this
  }

  abrirCajon(): this {
    this.buffer.push(...COMANDOS.DRAWER_KICK)
    return this
  }

  sonarAlarma(): this {
    this.buffer.push(...COMANDOS.BEEP)
    return this
  }

  obtenerBytes(): Uint8Array {
    return new Uint8Array(this.buffer)
  }
}

// ─────────────────────────────────────────────────────
// Generadores de Documentos de Alto Nivel
// ─────────────────────────────────────────────────────

/**
 * Genera el ticket final para el cliente con precios, desglose y datos de entrega.
 * Réplica exacta de la plantilla htmlTicket de Chefsy en tamaño normal y proporción natural.
 */
export function generarEscPosTicketCliente(pedido: Pedido, opciones: OpcionesImpresion = {}): Uint8Array {
  const anchoMm = opciones.anchoMm || 80
  const tipografia = normalizarDocumento(opciones.tipografia, TIPOGRAFIA_POR_DEFECTO.ticket)
  const builder = new EscPosBuilder(anchoMm, tipografia)
  const espaciadoTitulo = Math.min(8, tipografia.interletrado + 1)
  const f = formatearMontoTicket

  if (tipografia.margenSuperior > 0) {
    builder.alimentarDots(tipografia.margenSuperior * DOTS_POR_MM)
  }

  const metodoPagoLabel: Record<string, string> = {
    efectivo: 'Efectivo',
    tarjeta: 'Tarjeta',
    transferencia: 'Transferencia',
    mixto: 'Mixto',
    puntos: 'Chefsitos',
    sin_especificar: 'Sin especificar',
  }

  // 1. Encabezado
  builder
    .alinear('centro')
    .tamano('normal')
    .negrita(true)
    .espaciado(espaciadoTitulo)
    .linea('CHEFSY')
    .espaciado(tipografia.interletrado)
    .negrita(false)
    .linea('Ticket de Pedido')
    .linea(`Pedido #${pedido.id.slice(0, 6).toUpperCase()} - ${formatearHoraTicket(pedido.hora)}`)
    .separador('-')

  // 2. Datos del Cliente
  builder.alinear('izq').tamano('normal')
  builder.negrita(true).texto('Cliente: ').negrita(false).linea(pedido.cliente)

  if (pedido.telefono && pedido.telefono !== 'Sin especificar') {
    builder.negrita(true).texto('Tel: ').negrita(false).linea(pedido.telefono)
  }

  const tipoEntregaStr =
    pedido.tipoEntrega === 'delivery'
      ? 'Delivery'
      : pedido.tipoEntrega === 'retiro'
      ? 'Retiro en local'
      : 'Consumo en local'

  builder.negrita(true).texto('Entrega: ').negrita(false).linea(tipoEntregaStr)

  if (pedido.direccion) {
    builder.negrita(true).texto('Dir: ').negrita(false).linea(pedido.direccion)
  }

  builder.separador('-')

  // 3. Detalle de Productos (tabla limpia con espacios, tamaño normal proporcionado)
  builder.alinear('izq').tamano('normal')
  for (const item of pedido.productos) {
    const cantidadStr = `${item.cantidad}x `
    const precioStr = f(item.precio * item.cantidad)
    builder.negrita(true).filaDosColumnas(cantidadStr + item.nombre, precioStr, ' ')

    if (item.coccion) {
      const coccionStr = item.coccion === 'fritas' ? 'FRITAS' : 'AL HORNO'
      builder.negrita(true).linea(`   ↳ [${coccionStr}]`)
    }

    const aclaracion = (item as any).aclaracion
    if (aclaracion) {
      builder.negrita(false).linea(`   * ${aclaracion}`)
    }

    if ((item as any).modificadores && Array.isArray((item as any).modificadores)) {
      for (const mod of (item as any).modificadores) {
        builder.negrita(false).linea(`   + ${mod.nombre || mod}`)
      }
    }

    for (let i = 0; i < tipografia.espacioItems; i++) {
      builder.linea('')
    }
  }

  builder.separador('-')

  // 4. Totales y Envío
  if (pedido.costoEnvio !== undefined && pedido.costoEnvio > 0) {
    builder.filaDosColumnas('Subtotal:', f(pedido.total - pedido.costoEnvio), ' ')
    builder.filaDosColumnas('Envío:', f(pedido.costoEnvio), ' ')
  }

  builder
    .alinear('izq')
    .tamano('normal')
    .negrita(true)
    .filaDosColumnas('TOTAL:', f(pedido.total), ' ')
    .negrita(false)
    .filaDosColumnas('Pago:', metodoPagoLabel[pedido.metodoPago ?? 'sin_especificar'] ?? 'Sin especificar', ' ')

  // 5. Observaciones / Notas
  if (pedido.observaciones && pedido.observaciones.trim()) {
    builder
      .separador('-')
      .alinear('izq')
      .negrita(true)
      .linea(`NOTAS: ${pedido.observaciones.toUpperCase()}`)
  }

  if (opciones.conDatosPago) {
    builder
      .separador('-')
      .alinear('izq')
      .negrita(true)
      .linea('Datos de pago')
      .negrita(false)
      .linea('Alias: chefsy')
      .linea('Titular: Hector Alejandro Obregon')
      .linea('Banco: Mercado Pago')
  }

  // 6. Pie de Página
  builder
    .separador('-')
    .alinear('centro')
    .tamano('normal')
    .negrita(false)
    .linea('¡Gracias por su compra! · Sistema Chefsy')

  if (opciones.abrirCajon) {
    builder.abrirCajon()
  }

  if (opciones.cortarPapel !== false) {
    builder.cortar()
  }

  return builder.obtenerBytes()
}

/**
 * Genera la comanda para cocina.
 * Réplica exacta de la plantilla htmlCocina de Chefsy en tamaño normal proporcionado y letra espaciada.
 */
export function generarEscPosComandaCocina(pedido: Pedido, opciones: OpcionesImpresion = {}): Uint8Array {
  const anchoMm = opciones.anchoMm || 80
  const tipografia = normalizarDocumento(opciones.tipografia, TIPOGRAFIA_POR_DEFECTO.comanda)
  const builder = new EscPosBuilder(anchoMm, tipografia)
  const espaciadoTitulo = Math.min(8, tipografia.interletrado + 1)

  if (tipografia.margenSuperior > 0) {
    builder.alimentarDots(tipografia.margenSuperior * DOTS_POR_MM)
  }

  // 1. Encabezado de Cocina
  builder
    .alinear('centro')
    .tamano('normal')
    .negrita(true)
    .espaciado(espaciadoTitulo)
    .linea('COCINA')
    .espaciado(tipografia.interletrado)
    .negrita(false)
    .linea(pedido.hora)
    .negrita(true)
    .linea(pedido.cliente)
    .negrita(false)
    .separador('-')

  // 2. Lista de Platos con Cantidades Resaltadas (tamaño normal, nunca distorsionado)
  builder.alinear('izq').tamano('normal')
  for (const item of pedido.productos) {
    builder
      .negrita(true)
      .linea(`${item.cantidad}x ${item.nombre}`)

    if (item.coccion) {
      const coccionStr = item.coccion === 'fritas' ? 'FRITAS' : 'AL HORNO'
      builder
        .negrita(true)
        .linea(`   ↳ [${coccionStr}]`)
    }

    const aclaracion = (item as any).aclaracion
    if (aclaracion) {
      builder
        .negrita(false)
        .linea(`   * ${String(aclaracion).toUpperCase()}`)
    }

    if ((item as any).modificadores && Array.isArray((item as any).modificadores)) {
      for (const mod of (item as any).modificadores) {
        builder
          .negrita(false)
          .linea(`   + ${mod.nombre || mod}`)
      }
    }

    for (let i = 0; i < tipografia.espacioItems; i++) {
      builder.linea('')
    }
  }

  // 3. Notas Urgentes de Cocina
  if (pedido.observaciones && pedido.observaciones.trim()) {
    builder
      .separador('-')
      .alinear('izq')
      .tamano('normal')
      .negrita(true)
      .linea(`NOTA: ${pedido.observaciones.toUpperCase()}`)
  }

  // 4. Tipo de Entrega
  const tipoEntregaStr =
    pedido.tipoEntrega === 'delivery'
      ? 'DELIVERY'
      : pedido.tipoEntrega === 'retiro'
      ? 'RETIRO EN LOCAL'
      : 'CONSUMO EN LOCAL'

  builder
    .separador('-')
    .alinear('centro')
    .tamano('normal')
    .negrita(true)
    .espaciado(espaciadoTitulo)
    .linea(`[ ${tipoEntregaStr} ]`)
    .espaciado(tipografia.interletrado)

  if (opciones.sonarAlarma) {
    builder.sonarAlarma()
  }

  if (opciones.cortarPapel !== false) {
    builder.cortar()
  }

  return builder.obtenerBytes()
}

/**
 * Genera un ticket de prueba para calibrar ancho de papel, fuentes y guillotina.
 * Tamaño natural y espaciado limpio.
 */
export function generarEscPosTicketPrueba(opciones: OpcionesImpresion = {}): Uint8Array {
  const anchoMm = opciones.anchoMm || 80
  const tipografia = normalizarDocumento(opciones.tipografia, TIPOGRAFIA_POR_DEFECTO.ticket)
  const builder = new EscPosBuilder(anchoMm, tipografia)
  const espaciadoTitulo = Math.min(8, tipografia.interletrado + 1)

  if (tipografia.margenSuperior > 0) {
    builder.alimentarDots(tipografia.margenSuperior * DOTS_POR_MM)
  }

  builder
    .alinear('centro')
    .tamano('normal')
    .negrita(true)
    .espaciado(espaciadoTitulo)
    .linea('CHEFSY POS')
    .espaciado(tipografia.interletrado)
    .negrita(false)
    .linea(`Prueba de Impresión · ${anchoMm}mm`)
    .separador('-')
    .alinear('izq').tamano('normal')
    .filaDosColumnas('Estado conexión:', 'ONLINE', ' ')
    .filaDosColumnas('Fecha:', new Date().toLocaleDateString('es-AR'), ' ')
    .filaDosColumnas('Hora:', new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }), ' ')
    .separador('-')
    .negrita(true)
    .filaDosColumnas('Item de prueba 1', '$ 4.500', ' ')
    .filaDosColumnas('Item de prueba 2', '$ 7.800', ' ')
    .separador('-')
    .negrita(true)
    .filaDosColumnas('TOTAL TEST:', '$ 12.300', ' ')
    .negrita(false)
    .separador('-')
    .alinear('centro')
    .negrita(true)
    .linea('¡Impresora Térmica Configurada!')
    .negrita(false)
    .linea('chefsy.xyz')

  if (opciones.sonarAlarma) {
    builder.sonarAlarma()
  }

  if (opciones.cortarPapel !== false) {
    builder.cortar()
  }

  return builder.obtenerBytes()
}
