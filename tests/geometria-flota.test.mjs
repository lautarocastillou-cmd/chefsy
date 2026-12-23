import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

if (!globalThis.__chefsyResolverPruebas) {
  globalThis.__chefsyResolverPruebas = true
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context)
      } catch (error) {
        if (error?.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.')) {
          return nextResolve(specifier + '.ts', context)
        }
        throw error
      }
    },
  })
}

const {
  agruparPolilineasUnicas,
  construirGeometriaComunCadete,
  filtrarParadasActivas,
  ordenarSecuenciaParadas,
  proyectarItinerarioPublico,
} = await import('../lib/geometria-flota.ts')

const p = (norte, este = 0) => [
  -28.4628 + norte / 111_320,
  -65.7785 + este / (111_320 * Math.cos(-28.4628 * Math.PI / 180)),
]

test('8B.4: secuencia de paradas activa, única y determinista', () => {
  const pedidos = [
    { pedidoId: 'ped-a', punto: p(500), estado: 'pendiente', orden: 2 },
    { pedidoId: 'ped-b', punto: p(100), estado: 'en-curso', orden: 1 },
    { pedidoId: 'ped-c', punto: p(300), estado: 'entregado', orden: 0 },
    { pedidoId: 'ped-d', punto: p(400), estado: 'cancelado' },
    { pedidoId: 'ped-b', punto: p(900), estado: 'pendiente', orden: 3 },
    { pedidoId: 'ped-x', punto: [999, 0], estado: 'pendiente' },
  ]
  assert.deepEqual(filtrarParadasActivas(pedidos).map(x => x.pedidoId), ['ped-a', 'ped-b'])
  const ordenadas = ordenarSecuenciaParadas(p(0), pedidos)
  assert.deepEqual(ordenadas.map(x => [x.pedidoId, x.orden]), [['ped-b', 1], ['ped-a', 2]])

  const sinOrden = [
    { pedidoId: 'lejos', punto: p(800) },
    { pedidoId: 'cerca', punto: p(100) },
    { pedidoId: 'medio', punto: p(300) },
  ]
  const vecino = ordenarSecuenciaParadas(p(0), sinOrden)
  assert.deepEqual(vecino.map(x => x.pedidoId), ['cerca', 'medio', 'lejos'])
  assert.deepEqual(vecino.map(x => x.orden), [1, 2, 3])
  assert.deepEqual(ordenarSecuenciaParadas(p(0), sinOrden), vecino, 'determinista')
})

test('8B.4: una geometría principal por cadete y foco único', () => {
  const pedidos = [
    { pedidoId: 'ped-1', punto: p(100) },
    { pedidoId: 'ped-2', punto: p(200) },
    { pedidoId: 'ped-3', punto: p(300) },
  ]
  const g1 = construirGeometriaComunCadete({ id: 'cad-1', origen: p(0) }, pedidos)
  assert.equal(g1.rutaPrincipalUnica, true)
  assert.equal(g1.paradas.length, 3)
  assert.equal(g1.proximaParadaId, 'ped-1')
  assert.equal(g1.pedidoFocoId, 'ped-1')

  const g2 = construirGeometriaComunCadete({ id: 'cad-2', origen: p(0), pedidoEnfocadoId: 'ped-2' }, pedidos)
  assert.equal(g2.pedidoFocoId, 'ped-2')
  assert.equal(g2.proximaParadaId, 'ped-1')
  const g3 = construirGeometriaComunCadete({ id: 'cad-3', origen: p(0), pedidoEnfocadoId: 'ped-inexistente' }, pedidos)
  assert.equal(g3.pedidoFocoId, 'ped-1')
  assert.notEqual(g1.firmaItinerario, g2.firmaItinerario)
})

test('8B.4: agrupa polilíneas idénticas para evitar superposición', () => {
  const pedidos = [{ pedidoId: 'ped-1', punto: p(200) }, { pedidoId: 'ped-2', punto: p(100) }]
  const g1 = construirGeometriaComunCadete({ id: 'cad-1', origen: p(0) }, pedidos)
  const g2 = construirGeometriaComunCadete({ id: 'cad-2', origen: p(0) }, [...pedidos].reverse())
  const g3 = construirGeometriaComunCadete({ id: 'cad-3', origen: p(50) }, pedidos)
  const capas = agruparPolilineasUnicas([g1, g2, g3])
  assert.equal(capas.length, 2)
  const compartida = capas.find(c => c.cadetes.length === 2)
  assert.ok(compartida)
  assert.deepEqual([...compartida.cadetes].sort(), ['cad-1', 'cad-2'])
  assert.equal(compartida.polilineaUnica, true)
  assert.deepEqual(compartida.origen, p(0))
  assert.equal(capas.reduce((n, c) => n + c.geometria.length, 0), 4, 'no duplica la polilínea compartida')
  // Mismos puntos con IDs de pedidos distintos también comparten una sola línea.
  const conOtrosIds = [
    construirGeometriaComunCadete({ id: 'cad-x', origen: p(0) }, pedidos),
    construirGeometriaComunCadete({ id: 'cad-y', origen: p(0) }, [
      { pedidoId: 'otro-pedido-1', punto: p(200) }, { pedidoId: 'otro-pedido-2', punto: p(100) },
    ]),
  ]
  const capasConOtrosIds = agruparPolilineasUnicas(conOtrosIds)
  assert.equal(capasConOtrosIds.length, 1)
  assert.deepEqual(capasConOtrosIds[0].cadetes, ['cad-x', 'cad-y'])
  assert.equal(JSON.stringify(capasConOtrosIds[0]).includes('otro-pedido'), false)
})

test('8B.4: mapa público sólo recibe la parada del pedido consultado', () => {
  const pedidos = [
    { pedidoId: 'ped-publico', punto: p(100) },
    { pedidoId: 'ped-privado-1', punto: p(400) },
    { pedidoId: 'ped-privado-2', punto: p(700) },
  ]
  const g = construirGeometriaComunCadete({ id: 'cad-1', origen: p(0) }, pedidos)
  const proyeccion = proyectarItinerarioPublico(g, 'ped-publico')
  assert.ok(proyeccion)
  assert.equal(proyeccion.pedidoId, 'ped-publico')
  assert.deepEqual(proyeccion.destino, p(100))
  assert.equal(proyeccion.esProximaParada, true)
  assert.equal(proyeccion.pedidosOcultos, 2)
  assert.equal(proyeccion.rutaPrincipalUnica, true)
  const serializado = JSON.stringify(proyeccion)
  assert.equal(serializado.includes('ped-privado'), false)
  assert.equal(serializado.includes(String(p(400)[0])), false)
  assert.equal(serializado.includes(String(p(700)[0])), false)
  assert.equal(proyectarItinerarioPublico(g, 'inexistente'), null)
})