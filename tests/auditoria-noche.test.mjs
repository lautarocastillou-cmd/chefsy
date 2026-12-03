import test from 'node:test'
import assert from 'node:assert/strict'
import {
  construirDeudasAcumuladasEquipo,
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

test('separa gastos del día, proveedores, adelantos y retiros, y aísla cortesías de la caja', () => {
  const reporte = construirReporteAuditoriaNoche({
    fecha: '2026-12-02',
    modo: 'fecha',
    cajaInicial: 10000,
    montoBaseCadete: 0,
    turnoActivo: false,
    catalogo: [{ id: 'burger-1', nombre: 'Chefsy Clásica', categoriaId: 'burgers' }],
    stockRecetas: [{ producto_id: 'burger-1', insumo_id: 'ins-carne', cantidad: 1 }],
    stockMovimientos: [
      {
        id: 'sm-v',
        created_at: '2026-12-03T01:00:00.000Z',
        insumo_id: 'ins-carne',
        insumo_nombre: 'Medallón',
        tipo_movimiento: 'venta_automatica',
        cantidad_delta: -2,
        stock_anterior: 50,
        stock_nuevo: 48,
        unidad_medida: 'u.',
        usuario_nombre: 'Cocina',
        referencia_id: 'ped-1',
      },
      {
        id: 'sm-c',
        created_at: '2026-12-03T01:15:00.000Z',
        insumo_id: 'ins-carne',
        insumo_nombre: 'Medallón',
        tipo_movimiento: 'cortesia',
        cantidad_delta: -1,
        stock_anterior: 48,
        stock_nuevo: 47,
        unidad_medida: 'u.',
        usuario_nombre: 'Admin',
        referencia_id: 'cort-1',
      },
    ],
    pedidos: [
      {
        id: 'ped-1',
        cliente: 'Juan',
        tipoEntrega: 'retiro',
        total: 20000,
        estado: 'entregado',
        metodoPago: 'efectivo',
        fecha: '2026-12-02',
        hora: '21:30',
        productos: [{ idCatalogo: 'burger-1', nombre: 'Chefsy Clásica', cantidad: 2, precio: 10000 }],
      },
    ],
    movimientosCaja: [
      {
        id: 'mov-1',
        fecha: '2026-12-02',
        turno_tipo: 'noche',
        tipo: 'egreso',
        categoria: 'Gasto del día',
        concepto: 'Hielo',
        monto: 2000,
        origen_fondos: 'caja_efectivo',
      },
      {
        id: 'mov-2',
        fecha: '2026-12-02',
        turno_tipo: 'noche',
        tipo: 'proveedor',
        categoria: 'Proveedor',
        concepto: 'Panadería',
        monto: 5000,
        origen_fondos: 'caja_efectivo',
      },
      {
        id: 'mov-3',
        fecha: '2026-12-02',
        turno_tipo: 'noche',
        tipo: 'adelanto_sueldo',
        categoria: 'Adelanto a empleado',
        concepto: 'Adelanto a Lucas',
        monto: 3000,
        origen_fondos: 'caja_efectivo',
      },
      {
        id: 'mov-4',
        fecha: '2026-12-02',
        turno_tipo: 'noche',
        tipo: 'retiro_dueno',
        categoria: 'Retiro del dueño',
        concepto: 'Sobre dueño',
        monto: 4000,
        origen_fondos: 'caja_efectivo',
      },
    ],
    cortesias: [
      {
        id: 'cort-1',
        fecha: '2026-12-02',
        turno_tipo: 'noche',
        tipo: 'invitacion_dueno',
        producto_id: 'burger-1',
        producto_nombre: 'Chefsy Clásica',
        cantidad: 1,
        valor_estimado: 10000,
        motivo: 'Amigo del dueño',
        descontar_stock: true,
      },
      {
        id: 'cort-2',
        fecha: '2026-12-02',
        turno_tipo: 'noche',
        tipo: 'descuento',
        producto_id: null,
        producto_nombre: 'Descuento 10% mesa 2',
        cantidad: 1,
        valor_estimado: 2500,
        motivo: 'Promo habitual',
        descontar_stock: false,
      },
    ],
  })

  assert.equal(reporte.cascadaCaja.gastosDiaCajaEfectivo, 2000)
  assert.equal(reporte.cascadaCaja.proveedoresCajaEfectivo, 5000)
  assert.equal(reporte.cascadaCaja.adelantosCajaEfectivo, 3000)
  assert.equal(reporte.cascadaCaja.egresosCajaEfectivo, 10000)
  assert.equal(reporte.cascadaCaja.retirosDuenoCajaEfectivo, 4000)
  // Caja: 10000 + 20000 - 10000 (egresos) - 4000 (retiro) = 16000 (cortesías NO tocan caja)
  assert.equal(reporte.cascadaCaja.efectivoEsperadoEnCaja, 16000)
  assert.equal(reporte.cascadaCaja.totalGeneradoNoche, 20000)

  assert.equal(reporte.cortesias.totalUnidades, 2)
  assert.equal(reporte.cortesias.totalUnidadesStock, 1)
  assert.equal(reporte.cortesias.totalValorEstimado, 12500)

  const burger = reporte.productos.find((p) => p.id === 'burger-1')
  assert.ok(burger)
  assert.equal(burger.cortesias.unidades, 1)
  assert.equal(burger.cortesias.unidadesConStock, 1)
  assert.equal(burger.kardex.unidadesDescontadas, 3)
  assert.equal(burger.kardex.diferenciaVsVentas, 0)
  // El descuento libre sin producto_id no contamina la lista de productos
  assert.equal(reporte.productos.length, 1)
})

test('detecta diferencia de precio, envíos $0, pedidos $0 (sin falsos positivos por puntos), colgados y línea de tiempo', () => {
  const reporte = construirReporteAuditoriaNoche({
    fecha: '2026-12-02',
    modo: 'fecha',
    cajaInicial: 10000,
    montoBaseCadete: 0,
    turnoActivo: false,
    turnoInicioAt: '2026-12-02T23:30:00.000Z', // 20:30 Arg
    cierreCreadoAt: '2026-12-03T04:40:00.000Z', // 01:40 Arg (100 min tras último pedido 00:00)
    ahoraIso: '2026-12-03T04:50:00.000Z',
    registroAuditoria: {
      fecha: '2026-12-02',
      turno_tipo: 'noche',
      efectivo_contado: 25000,
      efectivo_esperado: null,
      diferencia_efectivo: null,
      cerrado_por: 'Malu',
      auditado: false,
    },
    pedidos: [
      {
        id: 'ped-ok-puntos',
        cliente: 'Canje Tienda',
        tipoEntrega: 'retiro',
        total: 0,
        estado: 'entregado',
        metodoPago: 'efectivo', // tienda guarda efectivo incluso en canjes $0
        puntos_gastados: 500,
        fecha: '2026-12-02',
        hora: '21:00',
        created_at: '2026-12-03T00:00:00.000Z', // 21:00 Arg
        productos: [
          {
            idCatalogo: 'b1',
            nombre: 'Burger Simple [PAGADO CON PUNTOS]',
            cantidad: 1,
            precio: 0,
          },
        ],
      },
      {
        id: 'ped-dif-precio',
        cliente: 'Lucía',
        tipoEntrega: 'delivery',
        total: 10000, // suma platos (12000) + envío (2500) = 14500 => -4500
        costoEnvio: 2500,
        estado: 'entregado',
        metodoPago: 'efectivo',
        cadete_id: 'agustin',
        cadete_nombre: 'Agustín',
        fecha: '2026-12-02',
        hora: '21:50',
        created_at: '2026-12-03T00:50:00.000Z', // 21:50 Arg (50 min después => bache)
        productos: [{ idCatalogo: 'l1', nombre: 'Lomo Completo', cantidad: 1, precio: 12000 }],
      },
      {
        id: 'ped-envio0-colgado',
        cliente: 'Mateo',
        tipoEntrega: 'delivery',
        total: 9000,
        costoEnvio: 0,
        estado: 'en_camino', // colgado en turno cerrado
        metodoPago: 'efectivo',
        cadete_id: 'agustin',
        cadete_nombre: 'Agustín',
        fecha: '2026-12-02',
        hora: '22:30',
        created_at: '2026-12-03T01:30:00.000Z', // 22:30 Arg
        productos: [{ idCatalogo: 'b2', nombre: 'Burger Doble', cantidad: 1, precio: 9000 }],
      },
      {
        id: 'ped-cero-real',
        cliente: 'Error Carga',
        tipoEntrega: 'retiro',
        total: 0,
        estado: 'entregado',
        metodoPago: 'efectivo',
        fecha: '2026-12-03',
        hora: '00:00',
        created_at: '2026-12-03T03:00:00.000Z', // 00:00 Arg (90 min después => bache más largo)
        productos: [],
      },
    ],
  })

  const pedDif = reporte.pedidos.find((p) => p.id === 'ped-dif-precio')
  assert.equal(pedDif.sumaProductosYEnvio, 14500)
  assert.equal(pedDif.diferenciaPrecio, -4500)
  assert.equal(pedDif.tieneDiferenciaPrecio, true)

  const pedPuntos = reporte.pedidos.find((p) => p.id === 'ped-ok-puntos')
  assert.equal(pedPuntos.esCanjePuntos, true)
  assert.equal(pedPuntos.tieneDiferenciaPrecio, false)

  const idsAlertas = reporte.alertas.map((a) => a.id)
  assert.ok(idsAlertas.includes('diferencia_precio'))
  assert.ok(idsAlertas.includes('envios_en_cero'))
  assert.ok(idsAlertas.includes('pedidos_en_cero'))
  assert.ok(idsAlertas.includes('pedidos_sin_entregar'))
  assert.ok(idsAlertas.includes('cierre_tardio'))

  const alertaCero = reporte.alertas.find((a) => a.id === 'pedidos_en_cero')
  assert.deepEqual(alertaCero.pedidoIds, ['ped-cero-real']) // no incluye el canje de puntos

  assert.equal(reporte.lineaTiempo.aperturaCajaHora, '20:30')
  assert.equal(reporte.lineaTiempo.primerPedidoHora, '21:00')
  assert.equal(reporte.lineaTiempo.ultimoPedidoHora, '00:00')
  assert.equal(reporte.lineaTiempo.cierreHora, '01:40')
  assert.equal(reporte.lineaTiempo.cerradoPor, 'Malu')
  assert.equal(reporte.lineaTiempo.bacheMasLargo.minutos, 90)
  assert.equal(reporte.lineaTiempo.cierreTardio, true)
})

test('sobre de caja, continuidad entre turnos y cuenta corriente acumulada del equipo', () => {
  const repFaltante = construirReporteAuditoriaNoche({
    fecha: '2026-12-02',
    modo: 'en_vivo',
    cajaInicial: 8100,
    montoBaseCadete: 0,
    turnoActivo: true,
    fondoAnterior: { fecha: '2026-12-01', fondo_para_manana: 10000 },
    cierresHistoricos: [{ fecha: '2026-12-01', turno_tipo: 'noche', facturacion_neta: 100000, total_pedidos: 10 }],
    pedidos: [
      {
        id: 'p-1',
        cliente: 'Sofía',
        tipoEntrega: 'retiro',
        total: 10000,
        estado: 'entregado',
        metodoPago: 'efectivo',
        fecha: '2026-12-02',
        hora: '21:15',
        productos: [{ idCatalogo: 'x', nombre: 'Lomo', cantidad: 1, precio: 10000 }],
      },
    ],
    registroAuditoria: {
      fecha: '2026-12-02',
      turno_tipo: 'noche',
      efectivo_contado: 18100,
      efectivo_esperado: 18100,
      diferencia_efectivo: 0,
      fondo_para_manana: 10000,
      sobre_dueno: 7500, // suma 17500 vs 18100 contado -> descuadrado
      auditado: false,
    },
  })

  assert.equal(repFaltante.cascadaCaja.continuidadCaja.estado, 'faltante')
  assert.equal(repFaltante.cascadaCaja.continuidadCaja.diferencia, -1900)
  assert.equal(repFaltante.cascadaCaja.diferenciaRepartoSobre, -600)
  assert.ok(repFaltante.alertas.some((a) => a.id === 'continuidad_caja'))
  assert.ok(repFaltante.alertas.some((a) => a.id === 'sobre_descuadrado'))

  // Si hubo un cierre intermedio (2026-12-01) sin sobre declarado y el sobre vino de 2026-11-30, no genera falso faltante
  const repIntermedio = construirReporteAuditoriaNoche({
    fecha: '2026-12-02',
    modo: 'en_vivo',
    cajaInicial: 8100,
    montoBaseCadete: 0,
    turnoActivo: true,
    fondoAnterior: { fecha: '2026-11-30', fondo_para_manana: 15000 },
    cierresHistoricos: [{ fecha: '2026-12-01', turno_tipo: 'noche', facturacion_neta: 90000, total_pedidos: 9 }],
    pedidos: [],
  })
  assert.equal(repIntermedio.cascadaCaja.continuidadCaja.estado, 'sin_dato_anterior')

  // Cuenta corriente acumulada (agrupación insensible a tildes y parsing legacy de adelantos)
  const deudas = construirDeudasAcumuladasEquipo(
    [
      {
        id: 'cons-1',
        fecha: '2026-12-01T01:00:00.000Z',
        producto_nombre: 'Coca-Cola 500ml',
        precio: 2500,
        cantidad: 2,
        total: 5000,
        persona_nombre: 'Agustin',
        tipo_pago: 'anotado',
        saldado: false,
      },
      {
        id: 'cons-2',
        fecha: '2026-12-02T01:00:00.000Z',
        producto_nombre: 'Burger',
        precio: 7000,
        cantidad: 1,
        total: 7000,
        persona_nombre: 'Agustín',
        tipo_pago: 'pagado', // pagado no entra
        saldado: true,
      },
    ],
    [
      {
        id: 'mov-adv-1',
        fecha: '2026-12-02',
        turno_tipo: 'noche',
        tipo: 'adelanto_sueldo',
        categoria: 'Adelanto a empleado',
        concepto: 'Adelanto a Agustín · Nafta moto',
        monto: 10000,
        origen_fondos: 'caja_efectivo',
        saldado: false,
      },
    ],
    true
  )

  assert.equal(deudas.empleados.length, 1)
  assert.equal(deudas.empleados[0].nombre, 'Agustín')
  assert.equal(deudas.empleados[0].totalConsumos, 5000)
  assert.equal(deudas.empleados[0].totalAdelantos, 10000)
  assert.equal(deudas.empleados[0].totalAcumulado, 15000)
  assert.equal(deudas.empleados[0].items[0].detalle, 'Nafta moto')
  assert.equal(deudas.totales.totalGeneral, 15000)
})
