import test from 'node:test'
import assert from 'node:assert/strict'
import {
  construirReporteAuditoriaNoche,
  desglosarPagoPedido,
  obtenerFechaNegocioArg,
} from '../lib/auditoria-noche.ts'

test('desglosarPagoPedido contempla pagos mixtos y detecta descuadres', () => {
  const mixtoOk = desglosarPagoPedido({
    metodoPago: 'mixto',
    total: 15000,
    montoEfectivo: 10000,
    montoTransferencia: 5000,
    montoTarjeta: 0,
  })
  assert.equal(mixtoOk.efectivo, 10000)
  assert.equal(mixtoOk.transferencia, 5000)
  assert.equal(mixtoOk.tarjeta, 0)
  assert.equal(mixtoOk.descuadrado, false)

  const mixtoDescuadrado = desglosarPagoPedido({
    metodoPago: 'mixto',
    total: 15000,
    montoEfectivo: 10000,
    montoTransferencia: 2000,
    montoTarjeta: 0,
  })
  assert.equal(mixtoDescuadrado.descuadrado, true)
  assert.equal(mixtoDescuadrado.sumaMixto, 12000)
})

test('obtenerFechaNegocioArg asigna madrugada antes de las 05:00 AM al día anterior', () => {
  // 2026-12-03 02:30 AM hora Argentina (05:30 UTC) -> pertenece al 2026-12-02
  assert.equal(obtenerFechaNegocioArg('2026-12-03T05:30:00.000Z'), '2026-12-02')
  // 2026-12-02 21:30 PM hora Argentina (2026-12-03T00:30 UTC) -> pertenece al 2026-12-02
  assert.equal(obtenerFechaNegocioArg('2026-12-03T00:30:00.000Z'), '2026-12-02')
})

test('ecuación exacta de caja física con mixtos, consumos, gastos y origen por cadete', () => {
  const reporte = construirReporteAuditoriaNoche({
    fecha: '2026-12-02',
    modo: 'fecha',
    cajaInicial: 10000,
    montoBaseCadete: 4000,
    turnoActivo: false,
    pedidos: [
      {
        id: 'p1',
        cliente: 'Ana',
        tipoEntrega: 'delivery',
        total: 12000,
        costoEnvio: 2000,
        estado: 'entregado',
        metodoPago: 'efectivo',
        cadete_id: 'cad1',
        cadete_nombre: 'Lucas',
        fecha: '2026-12-02',
        hora: '21:15',
        productos: [{ idCatalogo: 'coca', nombre: 'Coca-Cola 1.5L', cantidad: 1, precio: 3000 }],
      },
      {
        id: 'p2',
        cliente: 'Beto',
        tipoEntrega: 'delivery',
        total: 15000,
        costoEnvio: 2000,
        estado: 'entregado',
        metodoPago: 'mixto',
        montoEfectivo: 5000,
        montoTransferencia: 10000,
        montoTarjeta: 0,
        pago_confirmado: true,
        cadete_id: 'cad2',
        cadete_nombre: 'Sofía',
        fecha: '2026-12-02',
        hora: '22:05',
        productos: [{ idCatalogo: 'burger', nombre: 'Chefsy Doble', cantidad: 1, precio: 13000 }],
      },
    ],
    consumosPersonal: [
      {
        id: 'c1',
        fecha: '2026-12-03T01:00:00.000Z', // 22:00 Arg
        producto_id: 'coca',
        producto_nombre: 'Coca-Cola 1.5L',
        precio: 3000,
        cantidad: 1,
        total: 3000,
        persona_nombre: 'Juan',
        tipo_pago: 'pagado',
      },
    ],
    movimientosCaja: [
      {
        id: 'm1',
        fecha: '2026-12-02',
        turno_tipo: 'noche',
        tipo: 'egreso',
        categoria: 'Hielo',
        concepto: 'Bolsa de hielo',
        monto: 2500,
        origen_fondos: 'caja_efectivo',
      },
      {
        id: 'm2',
        fecha: '2026-12-02',
        turno_tipo: 'noche',
        tipo: 'ingreso',
        categoria: 'Cambio',
        concepto: 'Refuerzo cambio',
        monto: 5000,
        origen_fondos: 'caja_efectivo',
      },
    ],
    registroAuditoria: {
      fecha: '2026-12-02',
      turno_tipo: 'noche',
      efectivo_contado: 26500,
      efectivo_esperado: null,
      diferencia_efectivo: null,
      pagos_cadetes_origen: {
        cad1: 'caja_efectivo', // Lucas: 2000 envio + 4000 base = 6000 sale de caja
        cad2: 'transferencia', // Sofía: 2000 envio + 4000 base = 6000 NO sale de caja efectivo
      },
      auditado: false,
    },
  })

  // Caja: 10000 inicial + (12000 + 5000 ventas ef) + 3000 consumo pagado + 5000 ingreso - 6000 cad1 - 2500 hielo = 26500
  assert.equal(reporte.cascadaCaja.efectivoEsperadoEnCaja, 26500)
  assert.equal(reporte.cascadaCaja.diferenciaEfectivo, 0)
  assert.equal(reporte.cascadaCaja.pagosCadetesCajaEfectivo, 6000)
  assert.equal(reporte.cascadaCaja.pagosCadetesTransferencia, 6000)
  assert.equal(reporte.metodosPago.totalesConsolidados.efectivo, 17000)
  assert.equal(reporte.metodosPago.totalesConsolidados.transferencia, 10000)

  const lucas = reporte.cadetes.find((c) => c.id === 'cad1')
  assert.equal(lucas.efectivoCobradoClientes, 12000)
  assert.equal(lucas.totalLiquidacion, 6000)
  assert.equal(lucas.netoEntregarACaja, 6000)
})

test('auditoría de producto ("Coca") cruza métodos de pago, canales, personal, cancelados y Kardex', () => {
  const reporte = construirReporteAuditoriaNoche({
    fecha: '2026-12-02',
    modo: 'fecha',
    cajaInicial: 0,
    montoBaseCadete: 0,
    turnoActivo: false,
    catalogo: [{ id: 'coca-15', nombre: 'Coca-Cola 1.5L', categoriaId: 'bebidas' }],
    productCosts: [{ producto_id: 'coca-15', costo_estimado: 1500 }],
    stockRecetas: [{ producto_id: 'coca-15', insumo_id: 'ins-coca', cantidad: 1 }],
    stockMovimientos: [
      {
        id: 'sm1',
        created_at: '2026-12-03T01:10:00.000Z',
        insumo_id: 'ins-coca',
        insumo_nombre: 'Coca-Cola 1.5L',
        tipo_movimiento: 'venta_automatica',
        cantidad_delta: -3,
        stock_anterior: 20,
        stock_nuevo: 17,
        unidad_medida: 'u.',
        usuario_nombre: 'Cocina',
        referencia_id: 'p1',
      },
      {
        id: 'sm2',
        created_at: '2026-12-03T01:20:00.000Z',
        insumo_id: 'ins-coca',
        insumo_nombre: 'Coca-Cola 1.5L',
        tipo_movimiento: 'consumo_personal',
        cantidad_delta: -1,
        stock_anterior: 17,
        stock_nuevo: 16,
        unidad_medida: 'u.',
        usuario_nombre: 'Leo',
      },
    ],
    consumosPersonal: [
      {
        id: 'cp1',
        fecha: '2026-12-03T01:20:00.000Z',
        producto_id: 'coca-15',
        producto_nombre: 'Coca-Cola 1.5L',
        precio: 3000,
        cantidad: 1,
        total: 3000,
        persona_nombre: 'Leo',
        tipo_pago: 'anotado',
      },
    ],
    pedidos: [
      {
        id: 'p1',
        cliente: 'Carlos',
        tipoEntrega: 'retiro',
        total: 6000,
        estado: 'entregado',
        metodoPago: 'efectivo',
        fecha: '2026-12-02',
        hora: '21:10',
        productos: [{ idCatalogo: 'coca-15', nombre: 'Coca-Cola 1.5L', cantidad: 2, precio: 3000 }],
      },
      {
        id: 'p2',
        cliente: 'Diana',
        tipoEntrega: 'delivery',
        total: 3000,
        estado: 'entregado',
        metodoPago: 'transferencia',
        pago_confirmado: false,
        fecha: '2026-12-02',
        hora: '21:40',
        productos: [{ idCatalogo: 'coca-15', nombre: 'Coca-Cola 1.5L', cantidad: 1, precio: 3000 }],
      },
      {
        id: 'p3',
        cliente: 'Eva',
        tipoEntrega: 'retiro',
        total: 3000,
        estado: 'cancelado',
        cocina_at: '2026-12-03T00:50:00.000Z',
        metodoPago: 'efectivo',
        fecha: '2026-12-02',
        hora: '21:50',
        productos: [{ idCatalogo: 'coca-15', nombre: 'Coca-Cola 1.5L', cantidad: 1, precio: 3000 }],
      },
    ],
  })

  const coca = reporte.productos.find((p) => p.id === 'coca-15')
  assert.ok(coca)
  assert.equal(coca.unidades, 3)
  assert.equal(coca.facturacion, 9000)
  assert.equal(coca.porMetodoPago.efectivo.unidades, 2)
  assert.equal(coca.porMetodoPago.transferencia.unidades, 1)
  assert.equal(coca.porModalidad.retiro.unidades, 2)
  assert.equal(coca.porModalidad.delivery.unidades, 1)
  assert.equal(coca.consumoPersonal.unidades, 1)
  assert.equal(coca.consumoPersonal.montoAnotado, 3000)
  assert.equal(coca.cancelados.unidades, 1)
  assert.equal(coca.kardex.unidadesDescontadas, 4)
  assert.equal(coca.kardex.diferenciaVsVentas, 0)
  assert.equal(coca.rentabilidad.gananciaEstimada, 4500)

  // Semáforo de alertas: transferencia pendiente + cancelado post-cocina
  const idsAlertas = reporte.alertas.map((a) => a.id)
  assert.ok(idsAlertas.includes('tr_pendientes'))
  assert.ok(idsAlertas.includes('cancelados_post_cocina'))
})
