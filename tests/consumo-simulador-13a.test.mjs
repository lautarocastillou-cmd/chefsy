import test from 'node:test'
import assert from 'node:assert/strict'
import { simularEscenario, simularTodosLosEscenarios, ESCENARIOS } from '../scripts/simular-consumo-13a.mjs'

test('13A simulador: determinista y sin NaN en todos los escenarios', () => {
  const a = simularTodosLosEscenarios()
  const b = simularTodosLosEscenarios()
  assert.deepEqual(a, b)
  for (const resultado of Object.values(a)) {
    for (const valor of Object.values(resultado.totales)) assert.ok(Number.isFinite(valor) && valor >= 0)
    for (const c of resultado.componentes) {
      for (const valor of Object.values(c)) {
        if (typeof valor === 'number') assert.ok(Number.isFinite(valor) && valor >= 0, c.componente)
      }
    }
  }
})

test('13A simulador: mas pedidos, mas consumo logico', () => {
  const tranquilo = simularEscenario(ESCENARIOS.turnoTranquilo30.overrides)
  const normal = simularEscenario(ESCENARIOS.turnoNormal100.overrides)
  const extremo = simularEscenario(ESCENARIOS.turnoExtremo400.overrides)
  assert.ok(normal.totales.lecturas > tranquilo.totales.lecturas)
  assert.ok(extremo.totales.lecturas > normal.totales.lecturas)
  assert.ok(extremo.totales.escrituras > normal.totales.escrituras)
  assert.ok(extremo.totales.mensajesPublicados > normal.totales.mensajesPublicados)
})

test('13A simulador: local cerrado casi no genera operaciones', () => {
  const cerrado = simularEscenario(ESCENARIOS.cerrado24h.overrides)
  assert.equal(cerrado.totales.mensajesPublicados, 0)
  const abierto = simularEscenario(ESCENARIOS.panelAbierto8hSinPedidos.overrides)
  assert.ok(abierto.totales.lecturas > cerrado.totales.lecturas)
  assert.ok(abierto.totales.lecturas >= 300, 'el poll de respaldo sigue aunque no haya pedidos')
})

test('13A simulador: mas pestanas multiplican el poll del panel', () => {
  const una = simularEscenario({ pestanasPorOperador: 1 })
  const cinco = simularEscenario({ pestanasPorOperador: 5, pestanasVisiblesPorOperador: 5 })
  const panelUna = una.componentes.find(c => c.componente.startsWith('Panel'))
  const panelCinco = cinco.componentes.find(c => c.componente.startsWith('Panel'))
  assert.equal(panelCinco.lecturas, panelUna.lecturas * 5)
})

test('13A simulador: el GPS manda sobre el presupuesto interno en turnos altos', () => {
  const normal = simularEscenario(ESCENARIOS.turnoNormal100.overrides)
  // Publicado x3 estimado del presupuesto interno, proyectado al mes.
  assert.ok(normal.presupuesto.proyeccionMensualGps > 0)
  const extremo = simularEscenario(ESCENARIOS.turnoExtremo400.overrides)
  assert.equal(extremo.presupuesto.gpsSuperaPresupuesto, true)
  assert.ok(extremo.presupuesto.proyeccionMensualGps > extremo.parametros.presupuestoGpsMes)
})

test('13A simulador: top5 ordenado y acotado', () => {
  const res = simularEscenario()
  for (const lista of Object.values(res.top5)) {
    assert.ok(lista.length <= 5)
    const valores = lista.map(x => Object.values(x)[1])
    assert.deepEqual(valores, [...valores].sort((x, y) => y - x))
  }
})

test('13A simulador: storage va separado del egress Supabase->Vercel', () => {
  const res = simularEscenario()
  assert.ok(res.totales.egressStorageBytes > 0)
  const carta = res.componentes.find(c => c.componente.startsWith('Carta'))
  assert.ok(carta.egressStorageBytes > 0)
  assert.ok(carta.egressStorageBytes > carta.egressSupabaseVercelBytes)
})
test('13A: un aviso de pedido emite dos temas en un POST y descuenta seis unidades', () => {
  const s = simularEscenario({ pedidos:1, eventosEstadoPorPedido:0, cambiosPagoFraccion:0, clientesSiguiendo:0, cadetes:0 })
  assert.equal(s.presupuesto.operacionesEstimadoInterno,6)
  assert.equal(s.totales.mensajesPublicados,2)
  assert.equal(s.totales.mensajesRecibidos,2)
})
test('13A: una sesión de seguimiento recibe su pedido, nunca todos los canales', () => {
  const s = simularEscenario({ pedidos:2, pedidosDeliveryFraccion:1, clientesSiguiendo:1, torresVisibles:1, duracionViajePromedioSeg:60, intervaloGpsSeg:4 })
  const gps=s.componentes.find(c=>c.componente.startsWith('Realtime GPS'))
  assert.equal(gps.mensajesPublicados,60)
  assert.equal(gps.mensajesRecibidos,45)
  assert.equal(s.componentes.find(c=>c.componente.startsWith('Seguimiento')).solicitudesBackend,3)
})
test('13A: panel sin torre no consulta torre ni multiplica el reloj al ocultarse', () => {
  const s=simularEscenario({...ESCENARIOS.panelAbierto8hSinPedidos.overrides,pestanasPorOperador:5,pestanasVisiblesPorOperador:1})
  assert.equal(s.totales.lecturas,320)
})
test('13A: el GPS consulta el cadete por cada POST y respeta la separación de escrituras',()=>{
  const s=simularEscenario({pedidos:1,pedidosDeliveryFraccion:1,duracionViajePromedioSeg:60,intervaloGpsSeg:5})
  const entrada=s.componentes.find(c=>c.componente.startsWith('Entrada GPS'))
  assert.equal(entrada.solicitudesBackend,12)
  assert.ok(entrada.lecturas>=12)
  assert.equal(s.componentes.find(c=>c.componente.startsWith('Escritura GPS')).rpc,6)
})
test('13A: la demanda bruta puede superar el techo, las reservas y descuentos no',()=>{
  const s=simularEscenario({presupuestoGpsMes:8000,instanciasVercel:3})
  assert.ok(s.presupuesto.proyeccionMensualGps>8000)
  assert.ok(s.mesGps.reservado<=8000)
  assert.ok(s.mesGps.usado<=s.mesGps.reservado)
  assert.ok(s.mesGps.evitadas>0)
  assert.ok(s.mesGps.muestras<s.mesGps.muestrasSinModos)
})
test('13A: sin secreto se suprimen puntos pero no los avisos generales de cadetes',()=>{
  const s=simularEscenario({canalVivoConfigurado:false})
  assert.equal(s.componentes.find(c=>c.componente.startsWith('Realtime GPS')).mensajesPublicados,0)
  assert.ok(s.presupuesto.gpsConFactorTema>0)
})
test('13A: rechaza parámetros incoherentes o simulaciones desmedidas',()=>{
  for(const p of [{intervaloGpsSeg:0},{pedidos:1e10},{perdidaGps:1.1},{duracionTurnoSeg:NaN},{desconocido:2}]) {
    assert.throws(()=>simularEscenario(p))
  }
})

test('13A: el saldo se conserva entre reservas, consumo y reciclado de instancias',()=>{
  const r=simularEscenario({instanciasVercel:4,reciclarInstanciasDiario:true})
  const m=r.mesGps
  assert.ok(m.saldoPerdido>0)
  assert.equal(m.reservado,m.saldoDisponible+m.saldoPerdido+m.usado)
  assert.ok(m.reservado<=r.parametros.presupuestoGpsMes)
})
test('13A: tres entregas simultáneas comparten un tema de flota por muestra',()=>{
  const r=simularEscenario({pedidos:3,pedidosDeliveryFraccion:1,pedidosPorViaje:3,clientesSiguiendo:2,duracionViajePromedioSeg:60,intervaloGpsSeg:5})
  const c=r.componentes.find(c=>c.componente.startsWith('Realtime GPS'))
  assert.equal(c.mensajesPublicados,12*4)
  assert.equal(c.mensajesRecibidos,12*3)
})
test('13A: sin posiciones, el respaldo corto sigue aunque la reserva no se use',()=>{
  const r=simularEscenario({perdidaGps:1,clientesSiguiendo:1,duracionViajePromedioSeg:60})
  assert.equal(r.mesGps.reservado,0)
  assert.equal(r.componentes.find(c=>c.componente.startsWith('Seguimiento')).lecturas,6)
})
