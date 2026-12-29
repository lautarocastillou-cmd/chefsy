// ─────────────────────────────────────────────────────
// lib/auditoria-noche.ts
// Motor puro de auditoría nocturna (sin dependencias de Next/React).
// Centraliza la ecuación exacta de caja, el cruce de pagos mixtos,
// notificaciones MP/Banco, trazabilidad por producto (ventas, pagos,
// canales, consumos, cancelados y Kardex), rendición de cadetes,
// pulso horario, SLA, rentabilidad y semáforo de alertas.
// ─────────────────────────────────────────────────────

export type OrigenFondos = 'caja_efectivo' | 'transferencia' | 'aparte'
export type TipoMovimientoCaja =
  | 'egreso'
  | 'proveedor'
  | 'adelanto_sueldo'
  | 'retiro_dueno'
  | 'ingreso'
export type TipoCortesia =
  | 'invitacion_dueno'
  | 'error_cocina'
  | 'compensacion_demora'
  | 'descuento'
  | 'otro'
export type SeveridadAlerta = 'critica' | 'advertencia' | 'info'

export interface DesglosePagoPedido {
  efectivo: number
  transferencia: number
  tarjeta: number
  puntos: number
  sinEspecificar: number
  sumaMixto: number
  descuadrado: boolean
}

export function desglosarPagoPedido(p: {
  metodoPago?: string | null
  total?: number | null
  montoEfectivo?: number | null
  montoTransferencia?: number | null
  montoTarjeta?: number | null
}): DesglosePagoPedido {
  const total = Math.max(0, Number(p.total) || 0)
  const metodo = (p.metodoPago || 'sin_especificar').trim().toLowerCase()

  if (metodo === 'mixto') {
    const efectivo = Math.max(0, Number(p.montoEfectivo) || 0)
    const transferencia = Math.max(0, Number(p.montoTransferencia) || 0)
    const tarjeta = Math.max(0, Number(p.montoTarjeta) || 0)
    const sumaMixto = efectivo + transferencia + tarjeta
    return {
      efectivo,
      transferencia,
      tarjeta,
      puntos: 0,
      sinEspecificar: 0,
      sumaMixto,
      descuadrado: Math.abs(sumaMixto - total) > 1,
    }
  }

  return {
    efectivo: metodo === 'efectivo' ? total : 0,
    transferencia: metodo === 'transferencia' ? total : 0,
    tarjeta: metodo === 'tarjeta' ? total : 0,
    puntos: metodo === 'puntos' ? total : 0,
    sinEspecificar:
      metodo !== 'efectivo' &&
      metodo !== 'transferencia' &&
      metodo !== 'tarjeta' &&
      metodo !== 'puntos'
        ? total
        : 0,
    sumaMixto: 0,
    descuadrado: false,
  }
}

export interface MontosPagoResueltos {
  montoEfectivo: number | null
  montoTransferencia: number | null
  montoTarjeta: number | null
}

/**
 * Regla única de escritura de montos (12.4): un pago combinado debe sumar
 * exactamente el total; cualquier método único deja los montos en null
 * para que no resuciten al volver a mixto. La tolerancia ±1 de
 * desglosarPagoPedido es sólo de lectura para datos legados.
 */
export function resolverMontosPago(
  metodoPago: unknown,
  total: unknown,
  montos: { montoEfectivo?: unknown; montoTransferencia?: unknown; montoTarjeta?: unknown }
): { ok: true; montos: MontosPagoResueltos } | { ok: false; error: string } {
  const metodo = String(metodoPago ?? 'sin_especificar').trim().toLowerCase()
  const entero = (valor: unknown) => typeof valor === 'number' ||
    (typeof valor === 'string' && /^\d+$/.test(valor.trim()))
  if (!entero(total) || !Number.isSafeInteger(Number(total)) || Number(total) < 0) {
    return { ok: false, error: 'El total debe ser un importe válido en pesos enteros.' }
  }
  if (metodo !== 'mixto') {
    return { ok: true, montos: { montoEfectivo: null, montoTransferencia: null, montoTarjeta: null } }
  }
  const parsear = (valor: unknown): number | null => {
    if (valor === undefined || valor === null || valor === '') return 0
    const numero = Number(valor)
    if (!entero(valor) || !Number.isSafeInteger(numero) || numero < 0) return null
    return numero
  }
  const efectivo = parsear(montos.montoEfectivo)
  const transferencia = parsear(montos.montoTransferencia)
  const tarjeta = parsear(montos.montoTarjeta)
  if (efectivo === null || transferencia === null || tarjeta === null) {
    return { ok: false, error: 'Los montos del pago combinado son inválidos.' }
  }
  const totalRedondeado = Number(total)
  const suma = efectivo + transferencia + tarjeta
  if (suma < totalRedondeado) {
    return { ok: false, error: `Falta $${totalRedondeado - suma} para completar el total del pedido.` }
  }
  if (suma > totalRedondeado) {
    return { ok: false, error: `Los montos superan el total por $${suma - totalRedondeado}.` }
  }
  return { ok: true, montos: { montoEfectivo: efectivo, montoTransferencia: transferencia, montoTarjeta: tarjeta } }
}

export function etiquetaMetodoPago(metodo?: string | null): string {
  const m = (metodo || '').trim().toLowerCase()
  if (m === 'efectivo') return 'Efectivo'
  if (m === 'transferencia') return 'Transferencia'
  if (m === 'tarjeta') return 'Tarjeta'
  if (m === 'mixto') return 'Pago combinado'
  if (m === 'puntos') return 'Puntos'
  return 'Sin definir'
}

export function etiquetaOrigenFondos(origen?: string | null): string {
  if (origen === 'caja_efectivo') return 'De la caja (efectivo)'
  if (origen === 'transferencia') return 'Por transferencia'
  return 'Plata aparte'
}

export function pluralDiaSemana(diaNombre: string): string {
  const limpio = (diaNombre || '').trim().toLowerCase()
  if (limpio === 'sabado' || limpio === 'sábado') return 'sábados'
  if (limpio === 'domingo') return 'domingos'
  return limpio || 'días'
}

export function etiquetaTipoMovimiento(tipo?: string | null): string {
  if (tipo === 'egreso') return 'Gasto del día'
  if (tipo === 'proveedor') return 'Proveedor'
  if (tipo === 'adelanto_sueldo') return 'Adelanto a empleado'
  if (tipo === 'retiro_dueno') return 'Retiro de Fran'
  if (tipo === 'ingreso') return 'Entrada a caja'
  return 'Movimiento'
}

export function etiquetaTipoCortesia(tipo?: string | null): string {
  if (tipo === 'invitacion_dueno') return 'Invitación de Fran'
  if (tipo === 'error_cocina') return 'Error de cocina'
  if (tipo === 'compensacion_demora') return 'Compensación por demora'
  if (tipo === 'descuento') return 'Descuento / promo'
  return 'Otro'
}

export interface ItemPedidoEntrada {
  id?: string
  idCatalogo?: string
  id_catalogo?: string
  productoId?: string
  nombre?: string
  name?: string
  cantidad?: number
  qty?: number
  precio?: number
  price?: number
  precioUnitario?: number
  categoriaId?: string
  categoria_id?: string
  coccion?: string
}

export interface PedidoEntradaAuditoria {
  id: string
  cliente: string
  telefono?: string | null
  tipoEntrega: string
  direccion?: string | null
  productos: ItemPedidoEntrada[] | string
  total: number
  costoEnvio?: number | null
  estado: string
  metodoPago: string
  observaciones?: string | null
  hora?: string | null
  fecha: string
  created_at?: string | null
  cocina_at?: string | null
  listo_at?: string | null
  en_camino_at?: string | null
  entregado_at?: string | null
  pago_confirmado?: boolean | null
  archivado?: boolean | null
  cadete_id?: string | null
  cadete_nombre?: string | null
  montoEfectivo?: number | null
  montoTransferencia?: number | null
  montoTarjeta?: number | null
  puntos_ganados?: number | null
  puntos_gastados?: number | null
  es_prueba?: boolean | null
  turno_tipo?: string | null
}

export interface PagoExtraCadeteAuditoria {
  id: string
  cadete_id: string
  cadete_nombre: string
  monto: number
  motivo: string
  fecha: string
  turno_tipo?: string
  creado_por?: string | null
  created_at?: string | null
}

export interface ConsumoPersonalAuditoria {
  id: string
  fecha: string
  producto_id?: string | null
  producto_nombre: string
  categoria_nombre?: string | null
  precio: number
  cantidad: number
  total: number
  persona_nombre: string
  tipo_pago: 'anotado' | 'pagado' | string
  saldado?: boolean
  descontar_stock?: boolean
  notas?: string | null
  creado_por?: string | null
}

export interface MovimientoCajaAuditoria {
  id: string
  fecha: string
  turno_tipo: string
  tipo: TipoMovimientoCaja
  categoria: string
  concepto: string
  monto: number
  origen_fondos: OrigenFondos
  empleado_nombre?: string | null
  saldado?: boolean
  saldado_at?: string | null
  saldado_por?: string | null
  creado_por?: string | null
  notas?: string | null
  created_at?: string | null
}

export interface CortesiaNocheAuditoria {
  id: string
  fecha: string
  turno_tipo?: string | null
  tipo: TipoCortesia
  producto_id?: string | null
  producto_nombre: string
  categoria_nombre?: string | null
  cantidad: number
  valor_estimado: number
  motivo?: string | null
  descontar_stock?: boolean | null
  creado_por?: string | null
  created_at?: string | null
}

export interface DiaResumenSemanal {
  fecha: string
  diaCorto: string
  ventas: number
  pedidos: number
  estado: 'en_vivo' | 'cerrada' | 'auditada' | 'sin_actividad'
  efectivoEsperado: number | null
  efectivoContado: number | null
  diferenciaCaja: number | null
  retirosDueno: number
  cantidadRetirosDueno: number
  gastosCaja: number
}

export interface ResumenSemanalAuditoria {
  desde: string
  hasta: string
  dias: DiaResumenSemanal[]
  totales: {
    ventas: number
    pedidos: number
    nochesConActividad: number
    nochesAuditadas: number
    nochesConConteo: number
    diferenciaCajaAcumulada: number | null
    retirosDuenoTotal: number
    cantidadRetirosDueno: number
    gastosCajaTotal: number
  }
}

export interface RegistroCierreAuditoria {
  fecha: string
  turno_tipo: string
  efectivo_contado: number | null
  efectivo_esperado: number | null
  diferencia_efectivo: number | null
  fondo_para_manana?: number | null
  sobre_dueno?: number | null
  detalle_billetes?: Record<string, number> | null
  pagos_cadetes_origen?: Record<string, OrigenFondos> | null
  notas_cajero?: string | null
  cerrado_por?: string | null
  auditado: boolean
  auditado_por?: string | null
  auditado_at?: string | null
  notas_jefe?: string | null
  created_at?: string | null
  updated_at?: string | null
}

export interface ContinuidadCajaAuditoria {
  estado: 'ok' | 'faltante' | 'sobrante' | 'sin_dato_anterior' | 'pendiente_inicio'
  fechaAnterior: string | null
  diasEntreTurnos: number | null
  fondoDeclaradoAnterior: number | null
  cajaInicialActual: number
  diferencia: number | null
}

export interface LineaTiempoTurno {
  aperturaCajaAt: string | null
  aperturaCajaHora: string | null
  primerPedidoAt: string | null
  primerPedidoHora: string | null
  primerPedidoCliente: string | null
  ultimoPedidoAt: string | null
  ultimoPedidoHora: string | null
  ultimoPedidoCliente: string | null
  bacheMasLargo: {
    desdeAt: string
    hastaAt: string
    desdeHora: string
    hastaHora: string
    minutos: number
  } | null
  cierreAt: string | null
  cierreHora: string | null
  cerradoPor: string | null
  minutosTrasUltimoPedido: number | null
  cierreTardio: boolean
  cierreRegistroPosterior: boolean
}

export interface ItemDeudaEmpleado {
  id: string
  origen: 'consumo' | 'adelanto'
  fecha: string
  fechaIso: string
  detalle: string
  monto: number
  origenFondos?: OrigenFondos
  creadoPor?: string | null
}

export interface DeudaEmpleadoResumen {
  clave: string
  nombre: string
  consumoIds: string[]
  adelantoIds: string[]
  totalConsumos: number
  cantidadConsumos: number
  totalAdelantos: number
  cantidadAdelantos: number
  totalAcumulado: number
  fechaMasAntigua: string
  fechaMasReciente: string
  items: ItemDeudaEmpleado[]
}

export interface DeudasAcumuladasEquipo {
  empleados: DeudaEmpleadoResumen[]
  totales: {
    totalGeneral: number
    totalConsumos: number
    totalAdelantos: number
    cantidadEmpleados: number
    cantidadItems: number
  }
  adelantosSaldables: boolean
}

export interface NotificacionPagoAuditoria {
  id: string
  cadete_id: string
  cadete_nombre: string
  monto: number
  metodo: string
  billetera: string
  remitente?: string
  pedido_id?: string
  pedido_cliente?: string
  mensaje?: string
  leida: boolean
  creado_en: string
}

export interface MovimientoStockAuditoria {
  id: string
  created_at: string
  insumo_id: string
  insumo_nombre: string
  tipo_movimiento: string
  cantidad_delta: number
  stock_anterior: number
  stock_nuevo: number
  unidad_medida: string
  motivo?: string | null
  usuario_nombre: string
  referencia_id?: string | null
}

export interface RecetaStockAuditoria {
  producto_id: string
  insumo_id: string
  cantidad: number
}

export interface CostoProductoAuditoria {
  producto_id: string
  costo_estimado: number
  insumo_principal?: number | null
  packaging?: number | null
  notas?: string | null
}

export interface CierreHistoricoResumen {
  fecha: string
  turno_tipo?: string | null
  facturacion_neta: number
  caja_inicial?: number | null
  total_pedidos: number
  efectivo_ventas?: number | null
  efectivo_rendir?: number | null
  tarjeta_total?: number | null
  transferencia_total?: number | null
  pedidos_cancelados?: number | null
  monto_cancelados?: number | null
  creado_el?: string | null
}

export interface CatalogoRefItem {
  id: string
  nombre: string
  categoriaId?: string
}

export interface EntradaConstruirAuditoria {
  fecha: string
  turnoTipo?: string
  modo: 'en_vivo' | 'fecha'
  cajaInicial: number
  montoBaseCadete: number
  turnoActivo: boolean
  turnoInicioAt?: string | null
  cierreCreadoAt?: string | null
  ahoraIso?: string | null
  fondoAnterior?: {
    fecha: string
    fondo_para_manana: number
    sobre_dueno?: number | null
    efectivo_contado?: number | null
  } | null
  pedidos: PedidoEntradaAuditoria[]
  pagosExtrasCadetes?: PagoExtraCadeteAuditoria[]
  consumosPersonal?: ConsumoPersonalAuditoria[]
  movimientosCaja?: MovimientoCajaAuditoria[]
  cortesias?: CortesiaNocheAuditoria[]
  registroAuditoria?: RegistroCierreAuditoria | null
  notificacionesPagos?: NotificacionPagoAuditoria[]
  stockMovimientos?: MovimientoStockAuditoria[]
  stockRecetas?: RecetaStockAuditoria[]
  productCosts?: CostoProductoAuditoria[]
  catalogo?: CatalogoRefItem[]
  cierresHistoricos?: CierreHistoricoResumen[]
}

export interface AlertaAuditoria {
  id: string
  severidad: SeveridadAlerta
  categoria: 'transferencias' | 'pagos' | 'cancelados' | 'cadetes' | 'caja' | 'stock' | 'pedidos'
  titulo: string
  descripcion: string
  monto?: number
  cantidad?: number
  pedidoIds?: string[]
  filtroRapido?:
    | 'transferencias_pendientes'
    | 'sin_especificar'
    | 'mixtos_descuadrados'
    | 'cancelados'
    | 'sin_cadete'
    | 'diferencia_precio'
    | 'envios_en_cero'
    | 'pedidos_en_cero'
    | 'sin_entregar'
}

export interface DesgloseCantidadMonto {
  unidades: number
  monto: number
}

export interface ProductoAuditado {
  id: string
  nombre: string
  categoria: string
  unidades: number
  facturacion: number
  participacionFacturacionPct: number
  participacionUnidadesPct: number
  comandasCount: number
  precioPromedio: number
  porMetodoPago: {
    efectivo: DesgloseCantidadMonto
    transferencia: DesgloseCantidadMonto
    tarjeta: DesgloseCantidadMonto
    mixto: DesgloseCantidadMonto
    puntos: DesgloseCantidadMonto
    sinEspecificar: DesgloseCantidadMonto
  }
  porModalidad: {
    delivery: DesgloseCantidadMonto
    retiro: DesgloseCantidadMonto
    consumo_local: DesgloseCantidadMonto
  }
  consumoPersonal: {
    unidades: number
    montoPagado: number
    montoAnotado: number
    registros: Array<{
      id: string
      persona: string
      cantidad: number
      tipo_pago: string
      total: number
      fecha: string
    }>
  }
  cortesias: {
    unidades: number
    unidadesConStock: number
    valorEstimado: number
    registros: Array<{
      id: string
      tipo: TipoCortesia
      cantidad: number
      valorEstimado: number
      motivo: string
      descontarStock: boolean
      fecha: string
    }>
  }
  cancelados: {
    unidades: number
    monto: number
    pedidoIds: string[]
  }
  kardex: {
    tieneReceta: boolean
    unidadesDescontadas: number
    diferenciaVsVentas: number
    movimientosCount: number
    insumosDetalle: Array<{
      insumoId: string
      insumoNombre: string
      descontado: number
      esperadoSegunReceta: number
      unidad: string
    }>
  }
  rentabilidad: {
    tieneCosto: boolean
    costoUnitario: number
    costoTotal: number
    gananciaEstimada: number
    margenPct: number
  }
  pedidoIds: string[]
}

export interface CadeteAuditado {
  id: string
  nombre: string
  cantidadViajes: number
  recaudadoViajes: number
  base: number
  totalExtras: number
  extras: PagoExtraCadeteAuditoria[]
  totalLiquidacion: number
  origenFondos: OrigenFondos
  efectivoCobradoClientes: number
  transferenciaClientes: number
  tarjetaClientes: number
  totalCobradoClientes: number
  netoEntregarACaja: number
  pedidoIds: string[]
}

export interface TransferenciaCruceItem {
  pedidoId: string
  cliente: string
  hora: string
  montoPedido: number
  montoTransferencia: number
  esMixto: boolean
  pagoConfirmado: boolean
  cadeteNombre: string | null
  notificacionCoincidente: {
    id: string
    billetera: string
    remitente?: string
    monto: number
    creado_en: string
    tipoMatch: 'pedido_id' | 'monto_exacto'
  } | null
}

export interface FranjaHorariaAuditoria {
  hora: number
  etiqueta: string
  pedidos: number
  facturacion: number
  promCocinaMin: number | null
  promDeliveryMin: number | null
}

export interface PedidoAuditado extends PedidoEntradaAuditoria {
  productosNormalizados: Array<{
    idKey: string
    nombre: string
    nombreOriginal: string
    categoria: string
    cantidad: number
    precioUnitario: number
    subtotal: number
  }>
  desglosePago: DesglosePagoPedido
  canceladoPostCocina: boolean
  tiempoCocinaMin: number | null
  tiempoDeliveryMin: number | null
  tiempoTotalMin: number | null
  sumaProductosYEnvio: number
  diferenciaPrecio: number
  tieneDiferenciaPrecio: boolean
  esCanjePuntos: boolean
  minutosSinEntregar: number | null
  colgadoSinEntregar: boolean
}

export interface ComparativaAuditoria {
  nocheAnterior: {
    fecha: string
    facturacion: number
    pedidos: number
    deltaPct: number | null
  } | null
  promedioMismoDia: {
    diaNombre: string
    muestras: number
    facturacionPromedio: number
    pedidosPromedio: number
    deltaPct: number | null
  } | null
}

export interface ReporteAuditoriaNoche {
  meta: {
    fecha: string
    turnoTipo: string
    modo: 'en_vivo' | 'fecha'
    estadoTurno: 'en_vivo' | 'cerrado'
    turnoActivo: boolean
    generadoEl: string
    montoBaseCadete: number
  }
  cascadaCaja: {
    cajaInicial: number
    facturacionBruta: number
    totalCostosEnvio: number
    facturacionNetaPedidos: number
    consumosPagadosActo: number
    consumosAnotadosSueldo: number
    totalGeneradoNoche: number
    efectivoVentasPuro: number
    efectivoMixtos: number
    efectivoVentasTotal: number
    ingresosCajaEfectivo: number
    gastosDiaCajaEfectivo: number
    proveedoresCajaEfectivo: number
    adelantosCajaEfectivo: number
    egresosCajaEfectivo: number
    retirosDuenoCajaEfectivo: number
    gastosTransferencia: number
    gastosAparte: number
    pagosCadetesCajaEfectivo: number
    pagosCadetesTransferencia: number
    pagosCadetesAparte: number
    totalLiquidacionCadetes: number
    efectivoEsperadoEnCaja: number
    efectivoContado: number | null
    diferenciaEfectivo: number | null
    fondoParaManana: number | null
    sobreDueno: number | null
    diferenciaRepartoSobre: number | null
    continuidadCaja: ContinuidadCajaAuditoria
    detalleBilletes: Record<string, number>
    notasCajero: string
    cerradoPor: string | null
  }
  metodosPago: {
    efectivo: { pedidos: number; total: number }
    transferencia: { pedidos: number; total: number; confirmadas: number; pendientes: number }
    tarjeta: { pedidos: number; total: number }
    mixto: {
      pedidos: number
      total: number
      efectivo: number
      transferencia: number
      tarjeta: number
      descuadrados: number
    }
    puntos: { pedidos: number; total: number }
    sinEspecificar: { pedidos: number; total: number }
    totalesConsolidados: {
      efectivo: number
      transferencia: number
      tarjeta: number
      puntos: number
      sinEspecificar: number
    }
  }
  modalidades: {
    delivery: { pedidos: number; total: number; porcentaje: number }
    retiro: { pedidos: number; total: number; porcentaje: number }
    consumo_local: { pedidos: number; total: number; porcentaje: number }
  }
  resumenOperativo: {
    totalPedidosValidos: number
    pedidosCancelados: number
    pedidosCanceladosPostCocina: number
    montoCancelados: number
    ticketPromedio: number
    totalUnidadesVendidas: number
    puntosGastadosTotal: number
    puntosGanadosTotal: number
  }
  alertas: AlertaAuditoria[]
  productos: ProductoAuditado[]
  rankingTopUnidades: ProductoAuditado | null
  rankingTopFacturacion: ProductoAuditado | null
  categorias: Array<{
    categoria: string
    unidades: number
    facturacion: number
    porcentajeFacturacion: number
  }>
  rentabilidadResumen: {
    totalProductosVendidos: number
    productosConCosto: number
    coberturaPct: number
    ventaProductosConCosto: number
    costoMercaderiaTotal: number
    gananciaBrutaEstimada: number
    margenPromedioPct: number
  }
  cadetes: CadeteAuditado[]
  consumosPersonal: {
    pagados: ConsumoPersonalAuditoria[]
    anotados: ConsumoPersonalAuditoria[]
    totalPagados: number
    totalAnotados: number
  }
  movimientosCaja: MovimientoCajaAuditoria[]
  cortesias: {
    items: CortesiaNocheAuditoria[]
    totalUnidades: number
    totalValorEstimado: number
    totalUnidadesStock: number
    porTipo: Record<TipoCortesia, { registros: number; unidades: number; valorEstimado: number }>
  }
  transferenciasCruce: {
    items: TransferenciaCruceItem[]
    totalTransferenciasEsperadas: number
    totalConfirmadas: number
    totalPendientes: number
    notificacionesHuerfanas: NotificacionPagoAuditoria[]
  }
  pulsoHorario: FranjaHorariaAuditoria[]
  slaResumen: {
    promCocinaMin: number | null
    promDeliveryMin: number | null
    promTotalMin: number | null
    muestrasCocina: number
    muestrasDelivery: number
    muestrasTotal: number
  }
  comparativa: ComparativaAuditoria
  lineaTiempo: LineaTiempoTurno
  auditoriaEstado: {
    auditado: boolean
    auditadoPor: string | null
    auditadoAt: string | null
    notasJefe: string
  }
  pedidos: PedidoAuditado[]
}

// ── Utilidades internas ────────────────────────────────────────────────────

const NOMBRES_DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']

/**
 * Calcula la fecha de negocio en Argentina (UTC-3) con corte a las 05:00 AM,
 * de forma independiente de la zona horaria del host/servidor.
 */
export function obtenerFechaNegocioArg(fechaIso?: string | Date | null): string {
  const d = fechaIso instanceof Date ? fechaIso : fechaIso ? new Date(fechaIso) : new Date()
  if (isNaN(d.getTime())) return ''
  const arg = new Date(d.getTime() - 3 * 3600000)
  if (arg.getUTCHours() < 5) {
    arg.setUTCDate(arg.getUTCDate() - 1)
  }
  const anio = arg.getUTCFullYear()
  const mes = String(arg.getUTCMonth() + 1).padStart(2, '0')
  const dia = String(arg.getUTCDate()).padStart(2, '0')
  return `${anio}-${mes}-${dia}`
}

export function normalizarCategoriaProducto(catId?: string, nombreProd?: string): string {
  const c = (catId || '').toLowerCase()
  const n = (nombreProd || '').toLowerCase()

  if (c.includes('zapping') || n.includes('zapping')) return 'Zapping'
  if (c.includes('burger') || c.includes('paty') || n.includes('burger') || n.includes('paty')) return 'Burgers & Patys'
  if (c.includes('lomo') || n.includes('lomo')) return 'Lomos'
  if (c.includes('mila-al-plato') || n.includes('al plato')) return 'Mila al Plato'
  if (c.includes('mila') || n.includes('mila')) return 'Milas'
  if (c.includes('pizza') || n.includes('pizza')) return 'Pizzas'
  if (c.includes('papa') || n.includes('papa')) return 'Papas Fritas'
  if (c.includes('tarta') || n.includes('tarta')) return 'Tartas XL'
  if (
    c.includes('bebida') ||
    c.includes('coca') ||
    n.includes('coca') ||
    n.includes('agua') ||
    n.includes('bebida') ||
    n.includes('cerveza') ||
    n.includes('sprite') ||
    n.includes('fanta') ||
    n.includes('gaseosa')
  ) {
    return 'Bebidas'
  }
  if (c.includes('promo') || n.includes('promo') || n.includes('combo')) return 'Promos'
  return 'Otros Platos'
}

function parsearItemsPedido(raw: ItemPedidoEntrada[] | string): ItemPedidoEntrada[] {
  if (Array.isArray(raw)) return raw
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

function obtenerHora24Pedido(p: { hora?: string | null; created_at?: string | null }): number {
  if (p.hora) {
    const esPM = /p\.?\s*m\.?|pm/i.test(p.hora)
    const esAM = /a\.?\s*m\.?|am/i.test(p.hora)
    const numStr = p.hora.replace(/[^0-9:]/g, '').split(':')[0]
    let h = Number(numStr)
    if (Number.isFinite(h)) {
      if (esPM && h < 12) h += 12
      else if (esAM && h === 12) h = 0
      if (h >= 0 && h <= 23) return h
    }
  }
  if (p.created_at) {
    const d = new Date(p.created_at)
    if (!isNaN(d.getTime())) {
      const arg = new Date(d.getTime() - 3 * 3600000)
      return arg.getUTCHours()
    }
  }
  return 21
}

function calcMinutosEntre(inicio?: string | null, fin?: string | null, maxMin = 240): number | null {
  if (!inicio || !fin) return null
  const a = new Date(inicio).getTime()
  const b = new Date(fin).getTime()
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  const diff = (b - a) / 60000
  if (diff <= 0 || diff > maxMin) return null
  return Math.round(diff * 10) / 10
}

function limpiarNombreProducto(rawNombre: string): string {
  return rawNombre.split(' (+ ')[0].trim().replace(/^["']|["']$/g, '')
}

function normalizarTextoMatch(s?: string | null): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

export function formatearHoraArg(iso?: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (isNaN(d.getTime())) return null
  const arg = new Date(d.getTime() - 3 * 3600000)
  return `${String(arg.getUTCHours()).padStart(2, '0')}:${String(arg.getUTCMinutes()).padStart(2, '0')}`
}

export function normalizarClavePersona(nombre?: string | null): string {
  return (nombre || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

export function extraerEmpleadoDeAdelanto(mov: {
  empleado_nombre?: string | null
  concepto?: string | null
}): { empleado: string; detalle: string } {
  const conceptoRaw = (mov.concepto || '').trim()
  const nomDirecto = (mov.empleado_nombre || '').trim().replace(/\s+/g, ' ')
  if (nomDirecto) {
    const detalleLimpio = conceptoRaw
      .replace(/^\s*adelanto(?:\s+de\s+sueldo)?\s+(?:a|para)\s+[^·\-–:|]+(?:\s*[·\-–:|]\s*)?/i, '')
      .trim()
    return {
      empleado: nomDirecto,
      detalle: detalleLimpio || 'Adelanto de sueldo',
    }
  }

  const m = /^\s*adelanto(?:\s+de\s+sueldo)?\s+(?:a|para)\s+([^·\-–:|]+?)(?:\s*[·\-–:|]\s*(.*))?$/i.exec(
    conceptoRaw
  )
  if (m && m[1]?.trim()) {
    return {
      empleado: m[1].trim().replace(/\s+/g, ' '),
      detalle: (m[2] || '').trim() || 'Adelanto de sueldo',
    }
  }

  return {
    empleado: 'Sin asignar',
    detalle: conceptoRaw || 'Adelanto de sueldo',
  }
}

export function etiquetaReferenciaTurnoAnterior(
  fechaAnterior: string | null,
  diasEntreTurnos: number | null
): { prefijo: string; prefijoMin: string; destino: string } {
  if (diasEntreTurnos === 1) {
    return { prefijo: 'Anoche', prefijoMin: 'anoche', destino: 'para hoy' }
  }
  if (fechaAnterior) {
    const dt = new Date(fechaAnterior + 'T12:00:00')
    if (!isNaN(dt.getTime())) {
      const diaCorto = dt
        .toLocaleDateString('es-AR', { weekday: 'short' })
        .replace('.', '')
        .toLowerCase()
      const dm = dt.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })
      return {
        prefijo: `El ${diaCorto} ${dm}`,
        prefijoMin: `el ${diaCorto} ${dm}`,
        destino: 'para el próximo turno',
      }
    }
  }
  return { prefijo: 'En el turno anterior', prefijoMin: 'en el turno anterior', destino: 'para hoy' }
}

function esMejorNombreDisplay(candidato: string, actual: string): boolean {
  const tieneTilde = (s: string) => /[áéíóúüñÁÉÍÓÚÜÑ]/.test(s)
  const empiezaMayus = (s: string) => /^[A-ZÁÉÍÓÚÜÑ]/.test(s.trim())
  if (tieneTilde(candidato) && !tieneTilde(actual)) return true
  if (empiezaMayus(candidato) && !empiezaMayus(actual)) return true
  return false
}

export function construirDeudasAcumuladasEquipo(
  consumosPendientes: ConsumoPersonalAuditoria[],
  adelantosPendientes: MovimientoCajaAuditoria[],
  adelantosSaldables = true
): DeudasAcumuladasEquipo {
  const grupos = new Map<
    string,
    {
      clave: string
      nombre: string
      consumoIds: string[]
      adelantoIds: string[]
      totalConsumos: number
      cantidadConsumos: number
      totalAdelantos: number
      cantidadAdelantos: number
      items: ItemDeudaEmpleado[]
    }
  >()

  const asegurarGrupo = (nombreRaw: string) => {
    const limpio = (nombreRaw || '').trim().replace(/\s+/g, ' ') || 'Sin asignar'
    const clave = normalizarClavePersona(limpio) || 'sin asignar'
    if (!grupos.has(clave)) {
      grupos.set(clave, {
        clave,
        nombre: limpio,
        consumoIds: [],
        adelantoIds: [],
        totalConsumos: 0,
        cantidadConsumos: 0,
        totalAdelantos: 0,
        cantidadAdelantos: 0,
        items: [],
      })
    } else {
      const g = grupos.get(clave)!
      if (esMejorNombreDisplay(limpio, g.nombre)) {
        g.nombre = limpio
      }
    }
    return grupos.get(clave)!
  }

  ;(consumosPendientes || []).forEach((c) => {
    if (c.tipo_pago !== 'anotado' || c.saldado) return
    const cant = Math.max(1, Number(c.cantidad) || 1)
    const monto = Number(c.total) || (Number(c.precio) || 0) * cant || 0
    if (monto <= 0) return
    const fechaNeg = /^\d{4}-\d{2}-\d{2}$/.test(c.fecha)
      ? c.fecha
      : obtenerFechaNegocioArg(c.fecha) || c.fecha.slice(0, 10)
    const g = asegurarGrupo(c.persona_nombre)
    g.consumoIds.push(c.id)
    g.totalConsumos += monto
    g.cantidadConsumos += 1
    g.items.push({
      id: c.id,
      origen: 'consumo',
      fecha: fechaNeg,
      fechaIso: c.fecha,
      detalle: `${cant}× ${c.producto_nombre}`,
      monto,
      creadoPor: c.creado_por || null,
    })
  })

  ;(adelantosPendientes || []).forEach((m) => {
    if (m.tipo !== 'adelanto_sueldo' || m.saldado) return
    const monto = Number(m.monto) || 0
    if (monto <= 0) return
    const { empleado, detalle } = extraerEmpleadoDeAdelanto(m)
    const g = asegurarGrupo(empleado)
    g.adelantoIds.push(m.id)
    g.totalAdelantos += monto
    g.cantidadAdelantos += 1
    g.items.push({
      id: m.id,
      origen: 'adelanto',
      fecha: m.fecha,
      fechaIso: m.created_at || `${m.fecha}T23:00:00-03:00`,
      detalle,
      monto,
      origenFondos: m.origen_fondos,
      creadoPor: m.creado_por || null,
    })
  })

  const empleados: DeudaEmpleadoResumen[] = Array.from(grupos.values())
    .map((g) => {
      const itemsOrdenados = [...g.items].sort((a, b) => b.fechaIso.localeCompare(a.fechaIso))
      const fechas = itemsOrdenados.map((i) => i.fecha).filter(Boolean).sort()
      const totalAcumulado = g.totalConsumos + g.totalAdelantos
      return {
        clave: g.clave,
        nombre: g.nombre,
        consumoIds: g.consumoIds,
        adelantoIds: g.adelantoIds,
        totalConsumos: g.totalConsumos,
        cantidadConsumos: g.cantidadConsumos,
        totalAdelantos: g.totalAdelantos,
        cantidadAdelantos: g.cantidadAdelantos,
        totalAcumulado,
        fechaMasAntigua: fechas[0] || '',
        fechaMasReciente: fechas[fechas.length - 1] || '',
        items: itemsOrdenados,
      }
    })
    .filter((e) => e.totalAcumulado > 0)
    .sort((a, b) => b.totalAcumulado - a.totalAcumulado || a.nombre.localeCompare(b.nombre))

  return {
    empleados,
    totales: {
      totalGeneral: empleados.reduce((acc, e) => acc + e.totalAcumulado, 0),
      totalConsumos: empleados.reduce((acc, e) => acc + e.totalConsumos, 0),
      totalAdelantos: empleados.reduce((acc, e) => acc + e.totalAdelantos, 0),
      cantidadEmpleados: empleados.length,
      cantidadItems: empleados.reduce((acc, e) => acc + e.items.length, 0),
    },
    adelantosSaldables,
  }
}

// ── Función principal pura ─────────────────────────────────────────────────

export function construirReporteAuditoriaNoche(entrada: EntradaConstruirAuditoria): ReporteAuditoriaNoche {
  const fecha = entrada.fecha
  const turnoTipo = entrada.turnoTipo || 'noche'
  const cajaInicial = Math.max(0, Number(entrada.cajaInicial) || 0)
  const montoBaseCadete = Math.max(0, Number(entrada.montoBaseCadete) || 0)
  const registroAuditoria = entrada.registroAuditoria || null
  const pagosCadetesOrigenMap = registroAuditoria?.pagos_cadetes_origen || {}

  // Mapa canónico del catálogo
  const mapaCatalogo = new Map<string, CatalogoRefItem>()
  const mapaCatalogoNombre = new Map<string, CatalogoRefItem>()
  ;(entrada.catalogo || []).forEach((item) => {
    mapaCatalogo.set(item.id.toLowerCase(), item)
    mapaCatalogoNombre.set(normalizarTextoMatch(item.nombre), item)
  })

  // Mapa de costos
  const mapaCostos = new Map<string, number>()
  ;(entrada.productCosts || []).forEach((c) => {
    const key = (c.producto_id || '').trim().toLowerCase()
    if (key && Number(c.costo_estimado) > 0) {
      mapaCostos.set(key, Number(c.costo_estimado))
    }
  })

  // Filtrar estrictamente pedidos de prueba
  const pedidosReales = (entrada.pedidos || []).filter(
    (p) => !p.es_prueba && p.turno_tipo !== 'prueba'
  )

  const TOLERANCIA_DIFERENCIA_PRECIO = 10
  const UMBRAL_COLGADO_EN_VIVO_MIN = 90
  const ahoraMs = entrada.ahoraIso ? new Date(entrada.ahoraIso).getTime() : Date.now()

  // Normalizar todos los pedidos
  const pedidosAuditados: PedidoAuditado[] = pedidosReales.map((p) => {
    const rawItems = parsearItemsPedido(p.productos)
    const productosNormalizados = rawItems
      .map((it) => {
        const rawNombre = (it.nombre || it.name || '').trim()
        if (!rawNombre) return null
        const nombreLimpio = limpiarNombreProducto(rawNombre)
        const rawId = (it.idCatalogo || it.id_catalogo || it.productoId || it.id || '').trim()
        const catItem =
          (rawId ? mapaCatalogo.get(rawId.toLowerCase()) : undefined) ||
          mapaCatalogoNombre.get(normalizarTextoMatch(nombreLimpio))
        const idKey = (catItem?.id || rawId || nombreLimpio).toLowerCase()
        const nombreFinal = catItem?.nombre || nombreLimpio
        const catIdFinal = catItem?.categoriaId || it.categoriaId || it.categoria_id || ''
        const categoria = normalizarCategoriaProducto(catIdFinal, nombreFinal)
        const cantidad = Math.max(1, Number(it.cantidad ?? it.qty ?? 1) || 1)
        const precioUnitario = Math.max(0, Number(it.precioUnitario ?? it.precio ?? it.price ?? 0) || 0)

        return {
          idKey,
          nombre: nombreFinal,
          nombreOriginal: rawNombre,
          categoria,
          cantidad,
          precioUnitario,
          subtotal: precioUnitario * cantidad,
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)

    const desglosePago = desglosarPagoPedido(p)
    const canceladoPostCocina = p.estado === 'cancelado' && Boolean(p.cocina_at || p.listo_at)
    const tiempoCocinaMin = calcMinutosEntre(p.created_at, p.listo_at, 240)
    const tiempoDeliveryMin = calcMinutosEntre(p.en_camino_at || p.listo_at, p.entregado_at, 180)
    const tiempoTotalMin = calcMinutosEntre(p.created_at, p.entregado_at, 300)

    const sumaProductos = productosNormalizados.reduce((acc, it) => acc + it.subtotal, 0)
    const costoEnvioNum = Math.max(0, Number(p.costoEnvio) || 0)
    const sumaProductosYEnvio = Math.round(sumaProductos + costoEnvioNum)
    const totalCobradoNum = Math.round(Math.max(0, Number(p.total) || 0))
    const diferenciaPrecio =
      productosNormalizados.length > 0 ? totalCobradoNum - sumaProductosYEnvio : 0
    const tieneDiferenciaPrecio =
      p.estado !== 'cancelado' &&
      productosNormalizados.length > 0 &&
      Math.abs(diferenciaPrecio) > TOLERANCIA_DIFERENCIA_PRECIO

    const metodoNorm = (p.metodoPago || '').trim().toLowerCase()
    const esCanjePuntos =
      metodoNorm === 'puntos' ||
      (Number(p.puntos_gastados) || 0) > 0 ||
      (productosNormalizados.length > 0 &&
        productosNormalizados.every((it) => it.nombreOriginal.includes('[PAGADO CON PUNTOS]')))

    const estadoNorm = (p.estado || '').trim().toLowerCase()
    let minutosSinEntregar: number | null = null
    let colgadoSinEntregar = false
    if (p.estado !== 'cancelado' && estadoNorm !== 'entregado') {
      const creadoMs = p.created_at ? new Date(p.created_at).getTime() : NaN
      if (Number.isFinite(creadoMs) && Number.isFinite(ahoraMs) && ahoraMs > creadoMs) {
        minutosSinEntregar = Math.round((ahoraMs - creadoMs) / 60000)
      }
      colgadoSinEntregar =
        entrada.modo === 'fecha'
          ? true
          : minutosSinEntregar !== null && minutosSinEntregar > UMBRAL_COLGADO_EN_VIVO_MIN
    }

    return {
      ...p,
      productosNormalizados,
      desglosePago,
      canceladoPostCocina,
      tiempoCocinaMin,
      tiempoDeliveryMin,
      tiempoTotalMin,
      sumaProductosYEnvio,
      diferenciaPrecio,
      tieneDiferenciaPrecio,
      esCanjePuntos,
      minutosSinEntregar,
      colgadoSinEntregar,
    }
  })

  const pedidosValidos = pedidosAuditados.filter((p) => p.estado !== 'cancelado')
  const pedidosCancelados = pedidosAuditados.filter((p) => p.estado === 'cancelado')

  // ── Facturación y modalidades ──────────────────────────────────────────
  const facturacionBruta = pedidosValidos.reduce((acc, p) => acc + (Number(p.total) || 0), 0)
  const totalCostosEnvio = pedidosValidos.reduce((acc, p) => acc + (Number(p.costoEnvio) || 0), 0)
  const facturacionNetaPedidos = facturacionBruta - totalCostosEnvio

  const totalPedidosValidos = pedidosValidos.length
  const ticketPromedio = totalPedidosValidos > 0 ? facturacionNetaPedidos / totalPedidosValidos : 0

  const deliveryPedidos = pedidosValidos.filter((p) => p.tipoEntrega === 'delivery')
  const retiroPedidos = pedidosValidos.filter((p) => p.tipoEntrega === 'retiro' || p.tipoEntrega === 'mostrador')
  const localPedidos = pedidosValidos.filter((p) => p.tipoEntrega === 'consumo_local')

  const deliveryTotal = deliveryPedidos.reduce((acc, p) => acc + (Number(p.total) || 0), 0)
  const retiroTotal = retiroPedidos.reduce((acc, p) => acc + (Number(p.total) || 0), 0)
  const localTotal = localPedidos.reduce((acc, p) => acc + (Number(p.total) || 0), 0)

  // ── Desglose por método de pago ────────────────────────────────────────
  let efPuroCount = 0
  let efPuroTotal = 0
  let trPuroCount = 0
  let trPuroTotal = 0
  let trConfirmadas = 0
  let trPendientes = 0
  let tjPuroCount = 0
  let tjPuroTotal = 0
  let mxCount = 0
  let mxTotal = 0
  let mxEf = 0
  let mxTr = 0
  let mxTj = 0
  let mxDescuadrados = 0
  let ptsCount = 0
  let ptsTotal = 0
  let sinEspCount = 0
  let sinEspTotal = 0

  pedidosValidos.forEach((p) => {
    const metodo = (p.metodoPago || 'sin_especificar').trim().toLowerCase()
    const total = Number(p.total) || 0
    if (metodo === 'efectivo') {
      efPuroCount++
      efPuroTotal += total
    } else if (metodo === 'transferencia') {
      trPuroCount++
      trPuroTotal += total
      if (p.pago_confirmado) trConfirmadas++
      else trPendientes++
    } else if (metodo === 'tarjeta') {
      tjPuroCount++
      tjPuroTotal += total
    } else if (metodo === 'mixto') {
      mxCount++
      mxTotal += total
      mxEf += p.desglosePago.efectivo
      mxTr += p.desglosePago.transferencia
      mxTj += p.desglosePago.tarjeta
      if (p.desglosePago.descuadrado) mxDescuadrados++
    } else if (metodo === 'puntos') {
      ptsCount++
      ptsTotal += total
    } else {
      sinEspCount++
      sinEspTotal += total
    }
  })

  const efectivoVentasTotal = efPuroTotal + mxEf
  const transferenciaConsolidada = trPuroTotal + mxTr
  const tarjetaConsolidada = tjPuroTotal + mxTj

  // ── Consumos del personal ──────────────────────────────────────────────
  const consumosFiltrados = (entrada.consumosPersonal || []).filter(
    (c) => obtenerFechaNegocioArg(c.fecha) === fecha
  )
  const consumosPagados = consumosFiltrados.filter((c) => c.tipo_pago === 'pagado')
  const consumosAnotados = consumosFiltrados.filter((c) => c.tipo_pago !== 'pagado')
  const totalConsumosPagadosActo = consumosPagados.reduce(
    (acc, c) => acc + (Number(c.total) || Number(c.precio) * Number(c.cantidad) || 0),
    0
  )
  const totalConsumosAnotadosSueldo = consumosAnotados.reduce(
    (acc, c) => acc + (Number(c.total) || Number(c.precio) * Number(c.cantidad) || 0),
    0
  )

  const totalGeneradoNoche = facturacionNetaPedidos + totalConsumosPagadosActo

  // ── Movimientos de caja (gastos, retiros, ingresos) ────────────────────
  const movimientosCaja = (entrada.movimientosCaja || []).filter(
    (m) => m.fecha === fecha && (!m.turno_tipo || m.turno_tipo === turnoTipo)
  )

  let ingresosCajaEfectivo = 0
  let gastosDiaCajaEfectivo = 0
  let proveedoresCajaEfectivo = 0
  let adelantosCajaEfectivo = 0
  let retirosDuenoCajaEfectivo = 0
  let gastosTransferencia = 0
  let gastosAparte = 0

  movimientosCaja.forEach((m) => {
    const monto = Number(m.monto) || 0
    if (m.tipo === 'ingreso') {
      if (m.origen_fondos === 'caja_efectivo') ingresosCajaEfectivo += monto
    } else {
      if (m.origen_fondos === 'caja_efectivo') {
        if (m.tipo === 'retiro_dueno') retirosDuenoCajaEfectivo += monto
        else if (m.tipo === 'proveedor') proveedoresCajaEfectivo += monto
        else if (m.tipo === 'adelanto_sueldo') adelantosCajaEfectivo += monto
        else gastosDiaCajaEfectivo += monto
      } else if (m.origen_fondos === 'transferencia') {
        gastosTransferencia += monto
      } else {
        gastosAparte += monto
      }
    }
  })

  const egresosCajaEfectivo =
    gastosDiaCajaEfectivo + proveedoresCajaEfectivo + adelantosCajaEfectivo

  // ── Cortesías, invitaciones y descuentos (no tocan caja ni ventas) ───────
  const cortesiasFiltradas = (entrada.cortesias || []).filter((c) => {
    const fechaMatch = /^\d{4}-\d{2}-\d{2}$/.test(c.fecha)
      ? c.fecha === fecha
      : obtenerFechaNegocioArg(c.fecha) === fecha
    return fechaMatch && (!c.turno_tipo || c.turno_tipo === turnoTipo)
  })

  const cortesiasPorTipo: Record<TipoCortesia, { registros: number; unidades: number; valorEstimado: number }> = {
    invitacion_dueno: { registros: 0, unidades: 0, valorEstimado: 0 },
    error_cocina: { registros: 0, unidades: 0, valorEstimado: 0 },
    compensacion_demora: { registros: 0, unidades: 0, valorEstimado: 0 },
    descuento: { registros: 0, unidades: 0, valorEstimado: 0 },
    otro: { registros: 0, unidades: 0, valorEstimado: 0 },
  }

  let totalCortesiasUnidades = 0
  let totalCortesiasValor = 0
  let totalCortesiasStock = 0

  cortesiasFiltradas.forEach((c) => {
    const cant = Math.max(1, Number(c.cantidad) || 1)
    const val = Math.max(0, Number(c.valor_estimado) || 0)
    const tipoKey: TipoCortesia =
      c.tipo === 'invitacion_dueno' ||
      c.tipo === 'error_cocina' ||
      c.tipo === 'compensacion_demora' ||
      c.tipo === 'descuento' ||
      c.tipo === 'otro'
        ? c.tipo
        : 'otro'

    totalCortesiasUnidades += cant
    totalCortesiasValor += val
    if (c.descontar_stock) totalCortesiasStock += cant

    cortesiasPorTipo[tipoKey].registros += 1
    cortesiasPorTipo[tipoKey].unidades += cant
    cortesiasPorTipo[tipoKey].valorEstimado += val
  })

  // ── Rendición por cadete ───────────────────────────────────────────────
  const cadeteGrupos = new Map<
    string,
    {
      id: string
      nombre: string
      cantidadViajes: number
      recaudadoViajes: number
      base: number
      extras: PagoExtraCadeteAuditoria[]
      totalExtras: number
      efectivoCobradoClientes: number
      transferenciaClientes: number
      tarjetaClientes: number
      totalCobradoClientes: number
      pedidoIds: string[]
    }
  >()

  deliveryPedidos.forEach((p) => {
    const key = p.cadete_id || p.cadete_nombre || 'sin_asignar'
    const nombre = p.cadete_nombre || (p.cadete_id ? p.cadete_id : 'Sin cadete')
    if (!cadeteGrupos.has(key)) {
      cadeteGrupos.set(key, {
        id: key,
        nombre,
        cantidadViajes: 0,
        recaudadoViajes: 0,
        base: key === 'sin_asignar' ? 0 : montoBaseCadete,
        extras: [],
        totalExtras: 0,
        efectivoCobradoClientes: 0,
        transferenciaClientes: 0,
        tarjetaClientes: 0,
        totalCobradoClientes: 0,
        pedidoIds: [],
      })
    }
    const g = cadeteGrupos.get(key)!
    g.cantidadViajes += 1
    g.recaudadoViajes += Number(p.costoEnvio) || 0
    g.efectivoCobradoClientes += p.desglosePago.efectivo
    g.transferenciaClientes += p.desglosePago.transferencia
    g.tarjetaClientes += p.desglosePago.tarjeta
    g.totalCobradoClientes += Number(p.total) || 0
    g.pedidoIds.push(p.id)
  })

  ;(entrada.pagosExtrasCadetes || []).forEach((ext) => {
    const key = ext.cadete_id
    const nombre = ext.cadete_nombre || ext.cadete_id
    if (!cadeteGrupos.has(key)) {
      cadeteGrupos.set(key, {
        id: key,
        nombre,
        cantidadViajes: 0,
        recaudadoViajes: 0,
        base: key === 'sin_asignar' ? 0 : montoBaseCadete,
        extras: [],
        totalExtras: 0,
        efectivoCobradoClientes: 0,
        transferenciaClientes: 0,
        tarjetaClientes: 0,
        totalCobradoClientes: 0,
        pedidoIds: [],
      })
    }
    const g = cadeteGrupos.get(key)!
    g.extras.push(ext)
    g.totalExtras += Number(ext.monto) || 0
  })

  let pagosCadetesCajaEfectivo = 0
  let pagosCadetesTransferencia = 0
  let pagosCadetesAparte = 0

  const cadetes: CadeteAuditado[] = Array.from(cadeteGrupos.values())
    .map((g) => {
      const totalLiquidacion = g.recaudadoViajes + g.base + g.totalExtras
      const origenDefault: OrigenFondos = g.id === 'sin_asignar' ? 'aparte' : 'caja_efectivo'
      const origenFondos: OrigenFondos = pagosCadetesOrigenMap[g.id] || origenDefault

      if (origenFondos === 'caja_efectivo') pagosCadetesCajaEfectivo += totalLiquidacion
      else if (origenFondos === 'transferencia') pagosCadetesTransferencia += totalLiquidacion
      else pagosCadetesAparte += totalLiquidacion

      const netoEntregarACaja =
        origenFondos === 'caja_efectivo'
          ? g.efectivoCobradoClientes - totalLiquidacion
          : g.efectivoCobradoClientes

      return {
        ...g,
        totalLiquidacion,
        origenFondos,
        netoEntregarACaja,
      }
    })
    .sort((a, b) => b.cantidadViajes - a.cantidadViajes || b.totalLiquidacion - a.totalLiquidacion)

  const totalLiquidacionCadetes =
    pagosCadetesCajaEfectivo + pagosCadetesTransferencia + pagosCadetesAparte

  // ── Ecuación exacta de caja física ─────────────────────────────────────
  const efectivoEsperadoEnCaja =
    cajaInicial +
    efectivoVentasTotal +
    totalConsumosPagadosActo +
    ingresosCajaEfectivo -
    pagosCadetesCajaEfectivo -
    egresosCajaEfectivo -
    retirosDuenoCajaEfectivo

  const efectivoContado =
    registroAuditoria && registroAuditoria.efectivo_contado !== null && registroAuditoria.efectivo_contado !== undefined
      ? Number(registroAuditoria.efectivo_contado)
      : null

  const diferenciaEfectivo =
    efectivoContado !== null ? efectivoContado - efectivoEsperadoEnCaja : null

  const fondoParaManana =
    registroAuditoria &&
    registroAuditoria.fondo_para_manana !== null &&
    registroAuditoria.fondo_para_manana !== undefined
      ? Number(registroAuditoria.fondo_para_manana)
      : null

  const sobreDueno =
    registroAuditoria &&
    registroAuditoria.sobre_dueno !== null &&
    registroAuditoria.sobre_dueno !== undefined
      ? Number(registroAuditoria.sobre_dueno)
      : null

  const diferenciaRepartoSobre =
    efectivoContado !== null && fondoParaManana !== null && sobreDueno !== null
      ? Math.round((fondoParaManana + sobreDueno - efectivoContado) * 100) / 100
      : null

  // ── Cruce de Transferencias con Notificaciones MP / Banco ──────────────
  const notificacionesFecha = (entrada.notificacionesPagos || []).filter(
    (n) => obtenerFechaNegocioArg(n.creado_en) === fecha
  )

  const notificacionesUsadas = new Set<string>()
  const pedidosConTransferencia = pedidosValidos.filter(
    (p) => p.metodoPago === 'transferencia' || (p.metodoPago === 'mixto' && p.desglosePago.transferencia > 0)
  )

  const transferenciasCruceItems: TransferenciaCruceItem[] = pedidosConTransferencia.map((p) => {
    const montoTr = p.metodoPago === 'mixto' ? p.desglosePago.transferencia : Number(p.total) || 0
    // 1. Match por pedido_id directo
    let notif = notificacionesFecha.find(
      (n) => !notificacionesUsadas.has(n.id) && n.pedido_id && n.pedido_id === p.id
    )
    let tipoMatch: 'pedido_id' | 'monto_exacto' | null = notif ? 'pedido_id' : null

    // 2. Match por monto exacto (tolerancia $1)
    if (!notif) {
      notif = notificacionesFecha.find(
        (n) => !notificacionesUsadas.has(n.id) && Math.abs((Number(n.monto) || 0) - montoTr) <= 1
      )
      if (notif) tipoMatch = 'monto_exacto'
    }

    if (notif) notificacionesUsadas.add(notif.id)

    return {
      pedidoId: p.id,
      cliente: p.cliente,
      hora: p.hora || '',
      montoPedido: Number(p.total) || 0,
      montoTransferencia: montoTr,
      esMixto: p.metodoPago === 'mixto',
      pagoConfirmado: Boolean(p.pago_confirmado),
      cadeteNombre: p.cadete_nombre || null,
      notificacionCoincidente:
        notif && tipoMatch
          ? {
              id: notif.id,
              billetera: notif.billetera,
              remitente: notif.remitente,
              monto: Number(notif.monto) || 0,
              creado_en: notif.creado_en,
              tipoMatch,
            }
          : null,
    }
  })

  const notificacionesHuerfanas = notificacionesFecha.filter((n) => !notificacionesUsadas.has(n.id))

  // ── Auditoría por Producto + Cruce Personal + Cancelados + Kardex ──────
  interface ProductoAcum {
    id: string
    nombre: string
    categoria: string
    unidades: number
    facturacion: number
    comandasSet: Set<string>
    pedidoIds: Set<string>
    cortesiaIds: Set<string>
    porMetodoPago: ProductoAuditado['porMetodoPago']
    porModalidad: ProductoAuditado['porModalidad']
    consumoPersonal: ProductoAuditado['consumoPersonal']
    cortesias: ProductoAuditado['cortesias']
    cancelados: { unidades: number; monto: number; pedidoIds: Set<string> }
  }

  const mapaProductos = new Map<string, ProductoAcum>()

  const asegurarProducto = (idKey: string, nombre: string, categoria: string): ProductoAcum => {
    if (!mapaProductos.has(idKey)) {
      mapaProductos.set(idKey, {
        id: idKey,
        nombre,
        categoria,
        unidades: 0,
        facturacion: 0,
        comandasSet: new Set(),
        pedidoIds: new Set(),
        cortesiaIds: new Set(),
        porMetodoPago: {
          efectivo: { unidades: 0, monto: 0 },
          transferencia: { unidades: 0, monto: 0 },
          tarjeta: { unidades: 0, monto: 0 },
          mixto: { unidades: 0, monto: 0 },
          puntos: { unidades: 0, monto: 0 },
          sinEspecificar: { unidades: 0, monto: 0 },
        },
        porModalidad: {
          delivery: { unidades: 0, monto: 0 },
          retiro: { unidades: 0, monto: 0 },
          consumo_local: { unidades: 0, monto: 0 },
        },
        consumoPersonal: {
          unidades: 0,
          montoPagado: 0,
          montoAnotado: 0,
          registros: [],
        },
        cortesias: {
          unidades: 0,
          unidadesConStock: 0,
          valorEstimado: 0,
          registros: [],
        },
        cancelados: {
          unidades: 0,
          monto: 0,
          pedidoIds: new Set(),
        },
      })
    }
    return mapaProductos.get(idKey)!
  }

  // Ventas válidas por producto
  pedidosValidos.forEach((p) => {
    const metodo = (p.metodoPago || 'sin_especificar').trim().toLowerCase()
    const modKey: 'delivery' | 'retiro' | 'consumo_local' =
      p.tipoEntrega === 'delivery'
        ? 'delivery'
        : p.tipoEntrega === 'consumo_local'
        ? 'consumo_local'
        : 'retiro'

    p.productosNormalizados.forEach((it) => {
      const acc = asegurarProducto(it.idKey, it.nombre, it.categoria)
      acc.unidades += it.cantidad
      acc.facturacion += it.subtotal
      acc.comandasSet.add(p.id)
      acc.pedidoIds.add(p.id)

      if (metodo === 'efectivo') {
        acc.porMetodoPago.efectivo.unidades += it.cantidad
        acc.porMetodoPago.efectivo.monto += it.subtotal
      } else if (metodo === 'transferencia') {
        acc.porMetodoPago.transferencia.unidades += it.cantidad
        acc.porMetodoPago.transferencia.monto += it.subtotal
      } else if (metodo === 'tarjeta') {
        acc.porMetodoPago.tarjeta.unidades += it.cantidad
        acc.porMetodoPago.tarjeta.monto += it.subtotal
      } else if (metodo === 'mixto') {
        acc.porMetodoPago.mixto.unidades += it.cantidad
        acc.porMetodoPago.mixto.monto += it.subtotal
      } else if (metodo === 'puntos') {
        acc.porMetodoPago.puntos.unidades += it.cantidad
        acc.porMetodoPago.puntos.monto += it.subtotal
      } else {
        acc.porMetodoPago.sinEspecificar.unidades += it.cantidad
        acc.porMetodoPago.sinEspecificar.monto += it.subtotal
      }

      acc.porModalidad[modKey].unidades += it.cantidad
      acc.porModalidad[modKey].monto += it.subtotal
    })
  })

  // Cancelados por producto
  pedidosCancelados.forEach((p) => {
    p.productosNormalizados.forEach((it) => {
      const acc = asegurarProducto(it.idKey, it.nombre, it.categoria)
      acc.cancelados.unidades += it.cantidad
      acc.cancelados.monto += it.subtotal
      acc.cancelados.pedidoIds.add(p.id)
    })
  })

  // Consumos del personal por producto
  consumosFiltrados.forEach((c) => {
    const nombreLimpio = limpiarNombreProducto(c.producto_nombre || 'Producto')
    const rawId = (c.producto_id || '').trim()
    const catMatch =
      (rawId ? mapaCatalogo.get(rawId.toLowerCase()) : undefined) ||
      mapaCatalogoNombre.get(normalizarTextoMatch(nombreLimpio))
    const idKey = (catMatch?.id || rawId || nombreLimpio).toLowerCase()
    const nombreFinal = catMatch?.nombre || nombreLimpio
    const categoria = normalizarCategoriaProducto(catMatch?.categoriaId || c.categoria_nombre || '', nombreFinal)

    const acc = asegurarProducto(idKey, nombreFinal, categoria)
    const cant = Math.max(1, Number(c.cantidad) || 1)
    const tot = Number(c.total) || Number(c.precio) * cant || 0
    acc.consumoPersonal.unidades += cant
    if (c.tipo_pago === 'pagado') acc.consumoPersonal.montoPagado += tot
    else acc.consumoPersonal.montoAnotado += tot
    acc.consumoPersonal.registros.push({
      id: c.id,
      persona: c.persona_nombre,
      cantidad: cant,
      tipo_pago: c.tipo_pago,
      total: tot,
      fecha: c.fecha,
    })
  })

  // Cortesías e invitaciones por producto (solo cuando hay referencia a un producto del catálogo)
  cortesiasFiltradas.forEach((c) => {
    const nombreLimpio = limpiarNombreProducto(c.producto_nombre || '')
    const rawId = (c.producto_id || '').trim()
    const catMatch =
      (rawId ? mapaCatalogo.get(rawId.toLowerCase()) : undefined) ||
      (nombreLimpio ? mapaCatalogoNombre.get(normalizarTextoMatch(nombreLimpio)) : undefined)

    if (!rawId && !catMatch) return

    const idKey = (catMatch?.id || rawId).toLowerCase()
    const nombreFinal = catMatch?.nombre || nombreLimpio || 'Producto'
    const categoria = normalizarCategoriaProducto(catMatch?.categoriaId || c.categoria_nombre || '', nombreFinal)

    const acc = asegurarProducto(idKey, nombreFinal, categoria)
    const cant = Math.max(1, Number(c.cantidad) || 1)
    const val = Math.max(0, Number(c.valor_estimado) || 0)
    const descStock = Boolean(c.descontar_stock)
    const tipoKey: TipoCortesia =
      c.tipo === 'invitacion_dueno' ||
      c.tipo === 'error_cocina' ||
      c.tipo === 'compensacion_demora' ||
      c.tipo === 'descuento' ||
      c.tipo === 'otro'
        ? c.tipo
        : 'otro'

    acc.cortesias.unidades += cant
    if (descStock) acc.cortesias.unidadesConStock += cant
    acc.cortesias.valorEstimado += val
    acc.cortesiaIds.add(c.id)
    acc.cortesias.registros.push({
      id: c.id,
      tipo: tipoKey,
      cantidad: cant,
      valorEstimado: val,
      motivo: c.motivo || '',
      descontarStock: descStock,
      fecha: c.fecha,
    })
  })

  // Preparar cruce de Stock / Kardex
  const stockMovsFecha = (entrada.stockMovimientos || []).filter(
    (m) => obtenerFechaNegocioArg(m.created_at) === fecha
  )
  const recetasPorProducto = new Map<string, RecetaStockAuditoria[]>()
  const productosPorInsumo = new Map<string, Set<string>>()
  ;(entrada.stockRecetas || []).forEach((r) => {
    const pKey = (r.producto_id || '').trim().toLowerCase()
    const iKey = (r.insumo_id || '').trim()
    if (!pKey || !iKey) return
    if (!recetasPorProducto.has(pKey)) recetasPorProducto.set(pKey, [])
    recetasPorProducto.get(pKey)!.push(r)
    if (!productosPorInsumo.has(iKey)) productosPorInsumo.set(iKey, new Set())
    productosPorInsumo.get(iKey)!.add(pKey)
  })

  const totalUnidadesVendidas = Array.from(mapaProductos.values()).reduce((a, b) => a + b.unidades, 0)
  const totalFacturacionProductos = Array.from(mapaProductos.values()).reduce((a, b) => a + b.facturacion, 0)

  let productosConCosto = 0
  let ventaProductosConCosto = 0
  let costoMercaderiaTotal = 0

  const productos: ProductoAuditado[] = Array.from(mapaProductos.values())
    .map((p) => {
      const precioPromedio = p.unidades > 0 ? Math.round(p.facturacion / p.unidades) : 0
      const participacionUnidadesPct =
        totalUnidadesVendidas > 0 ? Math.round((p.unidades / totalUnidadesVendidas) * 1000) / 10 : 0
      const participacionFacturacionPct =
        totalFacturacionProductos > 0 ? Math.round((p.facturacion / totalFacturacionProductos) * 1000) / 10 : 0

      // Kardex
      const recetas = recetasPorProducto.get(p.id) || []
      let unidadesDescontadas = 0
      let movimientosCount = 0
      const insumosDetalle: ProductoAuditado['kardex']['insumosDetalle'] = []

      if (recetas.length > 0) {
        recetas.forEach((rec) => {
          const movsInsumo = stockMovsFecha.filter(
            (m) =>
              m.insumo_id === rec.insumo_id &&
              (m.tipo_movimiento === 'venta_automatica' ||
                m.tipo_movimiento === 'consumo_personal' ||
                m.tipo_movimiento === 'cortesia') &&
              Number(m.cantidad_delta) < 0
          )
          // Si múltiples productos comparten un insumo, filtrar por referencia_id del producto cuando sea posible
          const comparteInsumo = (productosPorInsumo.get(rec.insumo_id)?.size || 1) > 1
          const movsFiltrados = comparteInsumo
            ? movsInsumo.filter((m) =>
                m.referencia_id ? p.pedidoIds.has(m.referencia_id) || p.cortesiaIds.has(m.referencia_id) : false
              )
            : movsInsumo

          const descontadoInsumo = movsFiltrados.reduce((acc, m) => acc + Math.abs(Number(m.cantidad_delta) || 0), 0)
          movimientosCount += movsFiltrados.length
          const cantReceta = Number(rec.cantidad) || 0
          const esperado = (p.unidades + p.consumoPersonal.unidades + p.cortesias.unidadesConStock) * cantReceta
          if (cantReceta > 0 && insumosDetalle.length === 0) {
            unidadesDescontadas = Math.round((descontadoInsumo / cantReceta) * 100) / 100
          }
          insumosDetalle.push({
            insumoId: rec.insumo_id,
            insumoNombre: movsFiltrados[0]?.insumo_nombre || rec.insumo_id,
            descontado: descontadoInsumo,
            esperadoSegunReceta: esperado,
            unidad: movsFiltrados[0]?.unidad_medida || 'u.',
          })
        })
      }

      const diferenciaVsVentas =
        recetas.length > 0
          ? Math.round(
              (unidadesDescontadas - (p.unidades + p.consumoPersonal.unidades + p.cortesias.unidadesConStock)) * 100
            ) / 100
          : 0

      // Rentabilidad
      const costoUnitario =
        mapaCostos.get(p.id) ?? mapaCostos.get(normalizarTextoMatch(p.nombre)) ?? 0
      const tieneCosto = costoUnitario > 0
      const costoTotal = tieneCosto ? costoUnitario * p.unidades : 0
      const gananciaEstimada = tieneCosto ? p.facturacion - costoTotal : 0
      const margenPct =
        tieneCosto && p.facturacion > 0 ? Math.round((gananciaEstimada / p.facturacion) * 1000) / 10 : 0

      if (tieneCosto && p.unidades > 0) {
        productosConCosto++
        ventaProductosConCosto += p.facturacion
        costoMercaderiaTotal += costoTotal
      }

      return {
        id: p.id,
        nombre: p.nombre,
        categoria: p.categoria,
        unidades: p.unidades,
        facturacion: p.facturacion,
        participacionFacturacionPct,
        participacionUnidadesPct,
        comandasCount: p.comandasSet.size,
        precioPromedio,
        porMetodoPago: p.porMetodoPago,
        porModalidad: p.porModalidad,
        consumoPersonal: p.consumoPersonal,
        cortesias: p.cortesias,
        cancelados: {
          unidades: p.cancelados.unidades,
          monto: p.cancelados.monto,
          pedidoIds: Array.from(p.cancelados.pedidoIds),
        },
        kardex: {
          tieneReceta: recetas.length > 0,
          unidadesDescontadas,
          diferenciaVsVentas,
          movimientosCount,
          insumosDetalle,
        },
        rentabilidad: {
          tieneCosto,
          costoUnitario,
          costoTotal,
          gananciaEstimada,
          margenPct,
        },
        pedidoIds: Array.from(p.pedidoIds),
      }
    })
    .sort((a, b) => b.facturacion - a.facturacion || b.unidades - a.unidades)

  const productosVendidos = productos.filter((p) => p.unidades > 0)
  const rankingTopUnidades =
    [...productosVendidos].sort((a, b) => b.unidades - a.unidades || b.facturacion - a.facturacion)[0] || null
  const rankingTopFacturacion = productosVendidos[0] || null

  // Mix por categorías
  const catMap = new Map<string, { categoria: string; unidades: number; facturacion: number }>()
  productosVendidos.forEach((p) => {
    if (!catMap.has(p.categoria)) {
      catMap.set(p.categoria, { categoria: p.categoria, unidades: 0, facturacion: 0 })
    }
    const c = catMap.get(p.categoria)!
    c.unidades += p.unidades
    c.facturacion += p.facturacion
  })
  const categorias = Array.from(catMap.values())
    .map((c) => ({
      ...c,
      porcentajeFacturacion:
        totalFacturacionProductos > 0 ? Math.round((c.facturacion / totalFacturacionProductos) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.facturacion - a.facturacion)

  const gananciaBrutaEstimada = ventaProductosConCosto - costoMercaderiaTotal
  const margenPromedioPct =
    ventaProductosConCosto > 0 ? Math.round((gananciaBrutaEstimada / ventaProductosConCosto) * 1000) / 10 : 0

  // ── Pulso Horario y SLA ────────────────────────────────────────────────
  const franjaMap = new Map<
    number,
    { hora: number; pedidos: number; facturacion: number; cocinaSum: number; cocinaN: number; delivSum: number; delivN: number }
  >()
  const cocinaAll: number[] = []
  const delivAll: number[] = []
  const totalAll: number[] = []

  pedidosValidos.forEach((p) => {
    const h = obtenerHora24Pedido(p)
    if (!franjaMap.has(h)) {
      franjaMap.set(h, { hora: h, pedidos: 0, facturacion: 0, cocinaSum: 0, cocinaN: 0, delivSum: 0, delivN: 0 })
    }
    const slot = franjaMap.get(h)!
    slot.pedidos += 1
    slot.facturacion += Number(p.total) || 0

    if (p.tiempoCocinaMin !== null) {
      slot.cocinaSum += p.tiempoCocinaMin
      slot.cocinaN += 1
      cocinaAll.push(p.tiempoCocinaMin)
    }
    if (p.tiempoDeliveryMin !== null) {
      slot.delivSum += p.tiempoDeliveryMin
      slot.delivN += 1
      delivAll.push(p.tiempoDeliveryMin)
    }
    if (p.tiempoTotalMin !== null) {
      totalAll.push(p.tiempoTotalMin)
    }
  })

  // Orden nocturno natural: 18..23 seguidas de 00..05 (si hubo pedidos fuera de ese rango se muestran ordenados)
  const ordenHoraNocturna = (h: number) => (h < 6 ? h + 24 : h)
  const pulsoHorario: FranjaHorariaAuditoria[] = Array.from(franjaMap.values())
    .sort((a, b) => ordenHoraNocturna(a.hora) - ordenHoraNocturna(b.hora))
    .map((s) => ({
      hora: s.hora,
      etiqueta: `${String(s.hora).padStart(2, '0')}:00`,
      pedidos: s.pedidos,
      facturacion: s.facturacion,
      promCocinaMin: s.cocinaN > 0 ? Math.round((s.cocinaSum / s.cocinaN) * 10) / 10 : null,
      promDeliveryMin: s.delivN > 0 ? Math.round((s.delivSum / s.delivN) * 10) / 10 : null,
    }))

  const promedioArr = (arr: number[]) =>
    arr.length > 0 ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : null

  // ── Línea de tiempo del turno ──────────────────────────────────────────
  const aperturaCajaAt =
    entrada.turnoInicioAt && obtenerFechaNegocioArg(entrada.turnoInicioAt) === fecha
      ? entrada.turnoInicioAt
      : null

  const pedidosConTimestamp = pedidosValidos
    .filter((p) => p.created_at && !isNaN(new Date(p.created_at).getTime()))
    .sort((a, b) => new Date(a.created_at!).getTime() - new Date(b.created_at!).getTime())

  const primerPedido = pedidosConTimestamp[0] || null
  const ultimoPedido = pedidosConTimestamp[pedidosConTimestamp.length - 1] || null

  let bacheMasLargo: LineaTiempoTurno['bacheMasLargo'] = null
  for (let i = 0; i + 1 < pedidosConTimestamp.length; i++) {
    const prev = pedidosConTimestamp[i]
    const next = pedidosConTimestamp[i + 1]
    const prevMs = new Date(prev.created_at!).getTime()
    const nextMs = new Date(next.created_at!).getTime()
    const diffMin = Math.round((nextMs - prevMs) / 60000)
    if (diffMin >= 35 && diffMin <= 600) {
      if (!bacheMasLargo || diffMin > bacheMasLargo.minutos) {
        const desdeHora = formatearHoraArg(prev.created_at!) || prev.hora || ''
        const hastaHora = formatearHoraArg(next.created_at!) || next.hora || ''
        bacheMasLargo = {
          desdeAt: prev.created_at!,
          hastaAt: next.created_at!,
          desdeHora,
          hastaHora,
          minutos: diffMin,
        }
      }
    }
  }

  let cierreAt: string | null = null
  if (entrada.modo === 'fecha') {
    cierreAt =
      entrada.cierreCreadoAt ||
      registroAuditoria?.created_at ||
      (!registroAuditoria?.auditado_at ? registroAuditoria?.updated_at : null) ||
      null
  }

  let minutosTrasUltimoPedido: number | null = null
  let cierreTardio = false
  let cierreRegistroPosterior = false
  if (cierreAt && ultimoPedido?.created_at) {
    const cierreMs = new Date(cierreAt).getTime()
    const ultimoMs = new Date(ultimoPedido.created_at).getTime()
    if (Number.isFinite(cierreMs) && Number.isFinite(ultimoMs) && cierreMs > ultimoMs) {
      const diffMin = Math.round((cierreMs - ultimoMs) / 60000)
      if (diffMin > 1440) {
        cierreRegistroPosterior = true
      } else {
        minutosTrasUltimoPedido = diffMin
        cierreTardio = diffMin > 90
      }
    }
  }

  const lineaTiempo: LineaTiempoTurno = {
    aperturaCajaAt,
    aperturaCajaHora: formatearHoraArg(aperturaCajaAt),
    primerPedidoAt: primerPedido?.created_at || null,
    primerPedidoHora: formatearHoraArg(primerPedido?.created_at) || primerPedido?.hora || null,
    primerPedidoCliente: primerPedido?.cliente || null,
    ultimoPedidoAt: ultimoPedido?.created_at || null,
    ultimoPedidoHora: formatearHoraArg(ultimoPedido?.created_at) || ultimoPedido?.hora || null,
    ultimoPedidoCliente: ultimoPedido?.cliente || null,
    bacheMasLargo,
    cierreAt,
    cierreHora: formatearHoraArg(cierreAt),
    cerradoPor: registroAuditoria?.cerrado_por || null,
    minutosTrasUltimoPedido,
    cierreTardio,
    cierreRegistroPosterior,
  }

  // ── Comparativa y Continuidad contra noches anteriores ─────────────────
  const historicosOrdenados = (entrada.cierresHistoricos || [])
    .filter((c) => c.fecha && c.fecha < fecha && (c.turno_tipo || 'noche') !== 'prueba')
    .sort((a, b) => b.fecha.localeCompare(a.fecha))

  const fechaUltimaOperada =
    historicosOrdenados.find((c) => (c.turno_tipo || 'noche') === turnoTipo)?.fecha ?? null

  const fondoAnteriorValido =
    entrada.fondoAnterior &&
    (!fechaUltimaOperada || entrada.fondoAnterior.fecha >= fechaUltimaOperada)
      ? entrada.fondoAnterior
      : null

  let diasEntreTurnos: number | null = null
  if (fondoAnteriorValido) {
    const [ay, am, ad] = fondoAnteriorValido.fecha.split('-').map(Number)
    const [hy, hm, hd] = fecha.split('-').map(Number)
    if (ay && am && ad && hy && hm && hd) {
      const dtAnt = Date.UTC(ay, am - 1, ad)
      const dtHoy = Date.UTC(hy, hm - 1, hd)
      diasEntreTurnos = Math.max(1, Math.round((dtHoy - dtAnt) / 86400000))
    }
  }

  const continuidadCaja: ContinuidadCajaAuditoria = (() => {
    if (!fondoAnteriorValido) {
      return {
        estado: 'sin_dato_anterior',
        fechaAnterior: null,
        diasEntreTurnos: null,
        fondoDeclaradoAnterior: null,
        cajaInicialActual: cajaInicial,
        diferencia: null,
      }
    }

    const fondoAnt = Number(fondoAnteriorValido.fondo_para_manana) || 0
    if (entrada.modo === 'en_vivo' && !entrada.turnoActivo && pedidosValidos.length === 0 && cajaInicial === 0) {
      return {
        estado: 'pendiente_inicio',
        fechaAnterior: fondoAnteriorValido.fecha,
        diasEntreTurnos,
        fondoDeclaradoAnterior: fondoAnt,
        cajaInicialActual: cajaInicial,
        diferencia: null,
      }
    }

    if (entrada.modo === 'fecha' && pedidosValidos.length === 0 && cajaInicial === 0 && !registroAuditoria) {
      return {
        estado: 'sin_dato_anterior',
        fechaAnterior: fondoAnteriorValido.fecha,
        diasEntreTurnos,
        fondoDeclaradoAnterior: fondoAnt,
        cajaInicialActual: cajaInicial,
        diferencia: null,
      }
    }

    const diff = Math.round((cajaInicial - fondoAnt) * 100) / 100
    return {
      estado: Math.abs(diff) < 1 ? 'ok' : diff < 0 ? 'faltante' : 'sobrante',
      fechaAnterior: fondoAnteriorValido.fecha,
      diasEntreTurnos,
      fondoDeclaradoAnterior: fondoAnt,
      cajaInicialActual: cajaInicial,
      diferencia: Math.abs(diff) < 1 ? 0 : diff,
    }
  })()

  // ── Semáforo de alertas automáticas ────────────────────────────────────
  const alertas: AlertaAuditoria[] = []

  if (
    (continuidadCaja.estado === 'faltante' || continuidadCaja.estado === 'sobrante') &&
    continuidadCaja.diferencia !== null &&
    continuidadCaja.fondoDeclaradoAnterior !== null
  ) {
    const refAnt = etiquetaReferenciaTurnoAnterior(
      continuidadCaja.fechaAnterior,
      continuidadCaja.diasEntreTurnos
    )
    const diff = continuidadCaja.diferencia
    const antTxt = `$${continuidadCaja.fondoDeclaradoAnterior.toLocaleString('es-AR')}`
    const iniTxt = `$${continuidadCaja.cajaInicialActual.toLocaleString('es-AR')}`

    if (diff < 0) {
      alertas.push({
        id: 'continuidad_caja',
        severidad: Math.abs(diff) >= 500 ? 'critica' : 'advertencia',
        categoria: 'caja',
        titulo: `Faltan $${Math.abs(diff).toLocaleString('es-AR')} entre turnos`,
        descripcion: `${refAnt.prefijo} dejaron ${antTxt} ${refAnt.destino}, pero la caja arrancó con ${iniTxt} — faltan $${Math.abs(diff).toLocaleString('es-AR')} entre turnos.`,
        monto: diff,
      })
    } else {
      alertas.push({
        id: 'continuidad_caja',
        severidad: 'advertencia',
        categoria: 'caja',
        titulo: `Sobran +$${diff.toLocaleString('es-AR')} al abrir la caja`,
        descripcion: `${refAnt.prefijo} dejaron ${antTxt} ${refAnt.destino}, pero la caja arrancó con ${iniTxt} — hay $${diff.toLocaleString('es-AR')} de más entre turnos.`,
        monto: diff,
      })
    }
  }

  if (diferenciaRepartoSobre !== null && Math.abs(diferenciaRepartoSobre) >= 1 && efectivoContado !== null) {
    alertas.push({
      id: 'sobre_descuadrado',
      severidad: 'advertencia',
      categoria: 'caja',
      titulo: 'Lo que queda para mañana y lo que se lleva Fran no coinciden con lo contado',
      descripcion: `Contaron $${efectivoContado.toLocaleString('es-AR')}, pero caja para mañana ($${(fondoParaManana || 0).toLocaleString('es-AR')}) + se lleva Fran ($${(sobreDueno || 0).toLocaleString('es-AR')}) suman $${((fondoParaManana || 0) + (sobreDueno || 0)).toLocaleString('es-AR')}.`,
      monto: diferenciaRepartoSobre,
    })
  }

  const pedidosTrPendientes = pedidosConTransferencia.filter((p) => !p.pago_confirmado)
  if (pedidosTrPendientes.length > 0) {
    const n = pedidosTrPendientes.length
    const montoPend = pedidosTrPendientes.reduce(
      (acc, p) => acc + (p.metodoPago === 'mixto' ? p.desglosePago.transferencia : Number(p.total) || 0),
      0
    )
    alertas.push({
      id: 'tr_pendientes',
      severidad: 'critica',
      categoria: 'transferencias',
      titulo: n === 1 ? '1 transferencia sin confirmar' : `${n} transferencias sin confirmar`,
      descripcion: 'Revisá en Mercado Pago o tu banco si esta plata ya entró.',
      monto: montoPend,
      cantidad: n,
      pedidoIds: pedidosTrPendientes.map((p) => p.id),
      filtroRapido: 'transferencias_pendientes',
    })
  }

  const pedidosSinEspecificar = pedidosValidos.filter(
    (p) => (p.metodoPago || 'sin_especificar').trim().toLowerCase() === 'sin_especificar'
  )
  if (pedidosSinEspecificar.length > 0) {
    const n = pedidosSinEspecificar.length
    alertas.push({
      id: 'sin_especificar',
      severidad: 'critica',
      categoria: 'pagos',
      titulo: n === 1 ? '1 pedido sin forma de pago' : `${n} pedidos sin forma de pago`,
      descripcion:
        'Falta indicar si pagaron en efectivo, transferencia o tarjeta (todavía no suman en la caja).',
      monto: pedidosSinEspecificar.reduce((acc, p) => acc + (Number(p.total) || 0), 0),
      cantidad: n,
      pedidoIds: pedidosSinEspecificar.map((p) => p.id),
      filtroRapido: 'sin_especificar',
    })
  }

  const mixtosDescuadrados = pedidosValidos.filter((p) => p.metodoPago === 'mixto' && p.desglosePago.descuadrado)
  if (mixtosDescuadrados.length > 0) {
    const n = mixtosDescuadrados.length
    alertas.push({
      id: 'mixtos_descuadrados',
      severidad: 'critica',
      categoria: 'pagos',
      titulo:
        n === 1 ? '1 pago combinado que no da la cuenta' : `${n} pagos combinados que no dan la cuenta`,
      descripcion: 'Lo que cargaron en efectivo, transferencia y tarjeta no suma el total del pedido.',
      monto: mixtosDescuadrados.reduce(
        (acc, p) => acc + Math.abs(p.desglosePago.sumaMixto - (Number(p.total) || 0)),
        0
      ),
      cantidad: n,
      pedidoIds: mixtosDescuadrados.map((p) => p.id),
      filtroRapido: 'mixtos_descuadrados',
    })
  }

  if (diferenciaEfectivo !== null && Math.abs(diferenciaEfectivo) >= 1) {
    alertas.push({
      id: 'diferencia_caja',
      severidad: Math.abs(diferenciaEfectivo) >= 500 ? 'critica' : 'advertencia',
      categoria: 'caja',
      titulo:
        diferenciaEfectivo < 0
          ? `Faltan $${Math.abs(diferenciaEfectivo).toLocaleString('es-AR')} en la caja`
          : `Sobran $${diferenciaEfectivo.toLocaleString('es-AR')} en la caja`,
      descripcion:
        'Lo que contaron en billetes no coincide con lo que debería haber según las ventas y gastos.',
      monto: diferenciaEfectivo,
    })
  }

  const canceladosPostCocina = pedidosCancelados.filter((p) => p.canceladoPostCocina)
  if (canceladosPostCocina.length > 0) {
    const n = canceladosPostCocina.length
    alertas.push({
      id: 'cancelados_post_cocina',
      severidad: 'critica',
      categoria: 'cancelados',
      titulo:
        n === 1
          ? '1 pedido cancelado después de cocinarse'
          : `${n} pedidos cancelados después de cocinarse`,
      descripcion: 'Ya se estaban preparando cuando los cancelaron. Revisá si se perdió comida o fue un error.',
      monto: canceladosPostCocina.reduce((acc, p) => acc + (Number(p.total) || 0), 0),
      cantidad: n,
      pedidoIds: canceladosPostCocina.map((p) => p.id),
      filtroRapido: 'cancelados',
    })
  } else if (pedidosCancelados.length > 0) {
    const n = pedidosCancelados.length
    alertas.push({
      id: 'cancelados_normales',
      severidad: 'advertencia',
      categoria: 'cancelados',
      titulo: n === 1 ? '1 pedido cancelado' : `${n} pedidos cancelados`,
      descripcion: 'Se cancelaron antes de entrar a cocina (no se perdió comida).',
      monto: pedidosCancelados.reduce((acc, p) => acc + (Number(p.total) || 0), 0),
      cantidad: n,
      pedidoIds: pedidosCancelados.map((p) => p.id),
      filtroRapido: 'cancelados',
    })
  }

  const deliverySinCadete = deliveryPedidos.filter((p) => !p.cadete_id && !p.cadete_nombre)
  if (deliverySinCadete.length > 0) {
    const n = deliverySinCadete.length
    alertas.push({
      id: 'delivery_sin_cadete',
      severidad: 'advertencia',
      categoria: 'cadetes',
      titulo: n === 1 ? '1 envío sin cadete' : `${n} envíos sin cadete`,
      descripcion: 'Falta elegir qué cadete lo llevó para calcularle bien el pago.',
      monto: deliverySinCadete.reduce((acc, p) => acc + (Number(p.total) || 0), 0),
      cantidad: n,
      pedidoIds: deliverySinCadete.map((p) => p.id),
      filtroRapido: 'sin_cadete',
    })
  }

  if (notificacionesHuerfanas.length > 0) {
    const n = notificacionesHuerfanas.length
    alertas.push({
      id: 'notifs_huerfanas',
      severidad: 'info',
      categoria: 'transferencias',
      titulo:
        n === 1
          ? '1 transferencia sin pedido vinculado'
          : `${n} transferencias sin pedido vinculado`,
      descripcion: 'Llegó plata a Mercado Pago o al banco, pero no se pudo asociar a ningún pedido.',
      monto: notificacionesHuerfanas.reduce((acc, notif) => acc + (Number(notif.monto) || 0), 0),
      cantidad: n,
    })
  }

  // Control 1: Diferencia entre suma de platos + envío vs total cobrado
  const pedidosDifPrecio = pedidosValidos.filter((p) => p.tieneDiferenciaPrecio)
  if (pedidosDifPrecio.length > 0) {
    const n = pedidosDifPrecio.length
    const totalDeMenos = pedidosDifPrecio
      .filter((p) => p.diferenciaPrecio < 0)
      .reduce((acc, p) => acc + Math.abs(p.diferenciaPrecio), 0)
    const totalDeMas = pedidosDifPrecio
      .filter((p) => p.diferenciaPrecio > 0)
      .reduce((acc, p) => acc + p.diferenciaPrecio, 0)
    const montoDifAbs = totalDeMenos + totalDeMas

    const detalleSentido =
      totalDeMenos > 0 && totalDeMas > 0
        ? 'Hay cobros de menos y de más respecto a lo que suman los platos + envío.'
        : totalDeMenos > 0
        ? 'Se cobró menos de lo que suman los platos + envío. Revisá si hubo descuento o error al editar.'
        : 'Se cobró más de lo que suman los platos + envío. Revisá si faltó cargar algún plato o el envío.'

    alertas.push({
      id: 'diferencia_precio',
      severidad: totalDeMenos > 0 ? 'critica' : 'advertencia',
      categoria: 'pedidos',
      titulo:
        n === 1
          ? '1 pedido donde el total no coincide con los platos'
          : `${n} pedidos donde el total no coincide con los platos`,
      descripcion: detalleSentido,
      monto: montoDifAbs,
      cantidad: n,
      pedidoIds: pedidosDifPrecio.map((p) => p.id),
      filtroRapido: 'diferencia_precio',
    })
  }

  // Control 2A: Delivery con envío en $0
  const enviosEnCero = deliveryPedidos.filter((p) => (Number(p.costoEnvio) || 0) <= 0)
  if (enviosEnCero.length > 0) {
    const n = enviosEnCero.length
    alertas.push({
      id: 'envios_en_cero',
      severidad: 'advertencia',
      categoria: 'cadetes',
      titulo: n === 1 ? '1 envío con costo $0' : `${n} envíos con costo $0`,
      descripcion:
        'Se cargó como delivery pero sin costo de envío. Revisá si fue envío bonificado o faltó cobrarlo al cliente y sumarlo al cadete.',
      cantidad: n,
      pedidoIds: enviosEnCero.map((p) => p.id),
      filtroRapido: 'envios_en_cero',
    })
  }

  // Control 2B: Pedidos en $0 (excluyendo canjes de puntos)
  const pedidosEnCero = pedidosValidos.filter(
    (p) => (Number(p.total) || 0) <= 0 && !p.esCanjePuntos
  )
  if (pedidosEnCero.length > 0) {
    const n = pedidosEnCero.length
    alertas.push({
      id: 'pedidos_en_cero',
      severidad: 'critica',
      categoria: 'pedidos',
      titulo: n === 1 ? '1 pedido cobrado en $0' : `${n} pedidos cobrados en $0`,
      descripcion:
        'No fue pagado con puntos ni está cancelado. Revisá si fue una cortesía, comida del equipo o un error de carga.',
      cantidad: n,
      pedidoIds: pedidosEnCero.map((p) => p.id),
      filtroRapido: 'pedidos_en_cero',
    })
  }

  // Control 3: Pedidos colgados sin entregar
  const pedidosColgados = pedidosValidos.filter((p) => p.colgadoSinEntregar)
  if (pedidosColgados.length > 0) {
    const n = pedidosColgados.length
    const esCerrado = entrada.modo === 'fecha'
    alertas.push({
      id: 'pedidos_sin_entregar',
      severidad: esCerrado ? 'critica' : 'advertencia',
      categoria: 'pedidos',
      titulo: esCerrado
        ? n === 1
          ? '1 pedido quedó sin marcar como entregado'
          : `${n} pedidos quedaron sin marcar como entregados`
        : n === 1
        ? '1 pedido lleva más de 90 min sin entregarse'
        : `${n} pedidos llevan más de 90 min sin entregarse`,
      descripcion: esCerrado
        ? 'El turno ya cerró con estos pedidos abiertos. Si se entregaron, faltó cerrarlos (y tampoco descontaron stock).'
        : 'Pasaron más de 90 minutos desde que entraron y siguen sin marcarse entregados. Chequeá si se olvidaron de cerrarlos.',
      monto: pedidosColgados.reduce((acc, p) => acc + (Number(p.total) || 0), 0),
      cantidad: n,
      pedidoIds: pedidosColgados.map((p) => p.id),
      filtroRapido: 'sin_entregar',
    })
  }

  // Control 4: Cierre tardío de caja
  if (lineaTiempo.cierreTardio && lineaTiempo.minutosTrasUltimoPedido !== null) {
    const mins = lineaTiempo.minutosTrasUltimoPedido
    const durTexto =
      mins >= 60
        ? `${Math.floor(mins / 60)} h ${mins % 60 > 0 ? `${mins % 60} min` : ''}`.trim()
        : `${mins} min`
    alertas.push({
      id: 'cierre_tardio',
      severidad: 'advertencia',
      categoria: 'caja',
      titulo: `La caja se cerró ${durTexto} después del último pedido`,
      descripcion: `Último pedido a las ${lineaTiempo.ultimoPedidoHora} y cierre a las ${lineaTiempo.cierreHora}${
        lineaTiempo.cerradoPor ? ` (cerró ${lineaTiempo.cerradoPor})` : ''
      }. Revisá por qué tardó tanto en cerrarse el turno.`,
    })
  }

  // ── Comparativa contra noches anteriores ───────────────────────────────

  const nocheAnt = historicosOrdenados[0] || null
  const nocheAnterior = nocheAnt
    ? {
        fecha: nocheAnt.fecha,
        facturacion: Number(nocheAnt.facturacion_neta) || 0,
        pedidos: Number(nocheAnt.total_pedidos) || 0,
        deltaPct:
          Number(nocheAnt.facturacion_neta) > 0
            ? Math.round(((totalGeneradoNoche - Number(nocheAnt.facturacion_neta)) / Number(nocheAnt.facturacion_neta)) * 1000) / 10
            : null,
      }
    : null

  const [y, m, d] = fecha.split('-').map(Number)
  const diaTarget = y && m && d ? new Date(y, m - 1, d).getDay() : 5
  const diaNombre = NOMBRES_DIAS[diaTarget] || 'Día'

  const mismosDias = historicosOrdenados
    .filter((c) => {
      const [cy, cm, cd] = c.fecha.split('-').map(Number)
      if (!cy || !cm || !cd) return false
      return new Date(cy, cm - 1, cd).getDay() === diaTarget
    })
    .slice(0, 4)

  const promedioMismoDia =
    mismosDias.length > 0
      ? (() => {
          const promFact =
            mismosDias.reduce((acc, c) => acc + (Number(c.facturacion_neta) || 0), 0) / mismosDias.length
          const promPed =
            mismosDias.reduce((acc, c) => acc + (Number(c.total_pedidos) || 0), 0) / mismosDias.length
          return {
            diaNombre,
            muestras: mismosDias.length,
            facturacionPromedio: Math.round(promFact),
            pedidosPromedio: Math.round(promPed * 10) / 10,
            deltaPct: promFact > 0 ? Math.round(((totalGeneradoNoche - promFact) / promFact) * 1000) / 10 : null,
          }
        })()
      : null

  return {
    meta: {
      fecha,
      turnoTipo,
      modo: entrada.modo,
      estadoTurno: entrada.modo === 'en_vivo' ? 'en_vivo' : 'cerrado',
      turnoActivo: entrada.turnoActivo,
      generadoEl: new Date().toISOString(),
      montoBaseCadete,
    },
    cascadaCaja: {
      cajaInicial,
      facturacionBruta,
      totalCostosEnvio,
      facturacionNetaPedidos,
      consumosPagadosActo: totalConsumosPagadosActo,
      consumosAnotadosSueldo: totalConsumosAnotadosSueldo,
      totalGeneradoNoche,
      efectivoVentasPuro: efPuroTotal,
      efectivoMixtos: mxEf,
      efectivoVentasTotal,
      ingresosCajaEfectivo,
      gastosDiaCajaEfectivo,
      proveedoresCajaEfectivo,
      adelantosCajaEfectivo,
      egresosCajaEfectivo,
      retirosDuenoCajaEfectivo,
      gastosTransferencia,
      gastosAparte,
      pagosCadetesCajaEfectivo,
      pagosCadetesTransferencia,
      pagosCadetesAparte,
      totalLiquidacionCadetes,
      efectivoEsperadoEnCaja,
      efectivoContado,
      diferenciaEfectivo,
      fondoParaManana,
      sobreDueno,
      diferenciaRepartoSobre,
      continuidadCaja,
      detalleBilletes: (registroAuditoria?.detalle_billetes || {}) as Record<string, number>,
      notasCajero: registroAuditoria?.notas_cajero || '',
      cerradoPor: registroAuditoria?.cerrado_por || null,
    },
    metodosPago: {
      efectivo: { pedidos: efPuroCount, total: efPuroTotal },
      transferencia: {
        pedidos: trPuroCount,
        total: trPuroTotal,
        confirmadas: trConfirmadas,
        pendientes: trPendientes,
      },
      tarjeta: { pedidos: tjPuroCount, total: tjPuroTotal },
      mixto: {
        pedidos: mxCount,
        total: mxTotal,
        efectivo: mxEf,
        transferencia: mxTr,
        tarjeta: mxTj,
        descuadrados: mxDescuadrados,
      },
      puntos: { pedidos: ptsCount, total: ptsTotal },
      sinEspecificar: { pedidos: sinEspCount, total: sinEspTotal },
      totalesConsolidados: {
        efectivo: efectivoVentasTotal,
        transferencia: transferenciaConsolidada,
        tarjeta: tarjetaConsolidada,
        puntos: ptsTotal,
        sinEspecificar: sinEspTotal,
      },
    },
    modalidades: {
      delivery: {
        pedidos: deliveryPedidos.length,
        total: deliveryTotal,
        porcentaje: facturacionBruta > 0 ? Math.round((deliveryTotal / facturacionBruta) * 1000) / 10 : 0,
      },
      retiro: {
        pedidos: retiroPedidos.length,
        total: retiroTotal,
        porcentaje: facturacionBruta > 0 ? Math.round((retiroTotal / facturacionBruta) * 1000) / 10 : 0,
      },
      consumo_local: {
        pedidos: localPedidos.length,
        total: localTotal,
        porcentaje: facturacionBruta > 0 ? Math.round((localTotal / facturacionBruta) * 1000) / 10 : 0,
      },
    },
    resumenOperativo: {
      totalPedidosValidos,
      pedidosCancelados: pedidosCancelados.length,
      pedidosCanceladosPostCocina: canceladosPostCocina.length,
      montoCancelados: pedidosCancelados.reduce((acc, p) => acc + (Number(p.total) || 0), 0),
      ticketPromedio,
      totalUnidadesVendidas,
      puntosGastadosTotal: pedidosValidos.reduce((acc, p) => acc + (Number(p.puntos_gastados) || 0), 0),
      puntosGanadosTotal: pedidosValidos.reduce((acc, p) => acc + (Number(p.puntos_ganados) || 0), 0),
    },
    alertas,
    productos,
    rankingTopUnidades,
    rankingTopFacturacion,
    categorias,
    rentabilidadResumen: {
      totalProductosVendidos: productosVendidos.length,
      productosConCosto,
      coberturaPct:
        productosVendidos.length > 0 ? Math.round((productosConCosto / productosVendidos.length) * 1000) / 10 : 0,
      ventaProductosConCosto,
      costoMercaderiaTotal,
      gananciaBrutaEstimada,
      margenPromedioPct,
    },
    cadetes,
    consumosPersonal: {
      pagados: consumosPagados,
      anotados: consumosAnotados,
      totalPagados: totalConsumosPagadosActo,
      totalAnotados: totalConsumosAnotadosSueldo,
    },
    movimientosCaja,
    cortesias: {
      items: cortesiasFiltradas,
      totalUnidades: totalCortesiasUnidades,
      totalValorEstimado: totalCortesiasValor,
      totalUnidadesStock: totalCortesiasStock,
      porTipo: cortesiasPorTipo,
    },
    transferenciasCruce: {
      items: transferenciasCruceItems,
      totalTransferenciasEsperadas: transferenciaConsolidada,
      totalConfirmadas: transferenciasCruceItems
        .filter((t) => t.pagoConfirmado)
        .reduce((acc, t) => acc + t.montoTransferencia, 0),
      totalPendientes: transferenciasCruceItems
        .filter((t) => !t.pagoConfirmado)
        .reduce((acc, t) => acc + t.montoTransferencia, 0),
      notificacionesHuerfanas,
    },
    pulsoHorario,
    slaResumen: {
      promCocinaMin: promedioArr(cocinaAll),
      promDeliveryMin: promedioArr(delivAll),
      promTotalMin: promedioArr(totalAll),
      muestrasCocina: cocinaAll.length,
      muestrasDelivery: delivAll.length,
      muestrasTotal: totalAll.length,
    },
    comparativa: {
      nocheAnterior,
      promedioMismoDia,
    },
    lineaTiempo,
    auditoriaEstado: {
      auditado: Boolean(registroAuditoria?.auditado),
      auditadoPor: registroAuditoria?.auditado_por || null,
      auditadoAt: registroAuditoria?.auditado_at || null,
      notasJefe: registroAuditoria?.notas_jefe || '',
    },
    pedidos: pedidosAuditados,
  }
}
