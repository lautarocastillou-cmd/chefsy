import test from 'node:test'
import assert from 'node:assert/strict'
import { crearColaRutas } from '../lib/cola-rutas.ts'
import { moverMarcador, tocaActualizarRuta } from '../lib/movimiento-mapa.ts'
import { prepararSugerenciasCRMDetallado } from '../lib/motor-clientes.ts'

test('dos mapas comparten la ruta y cerrar uno conserva la consulta del otro', async () => {
  const consultar = crearColaRutas(1)
  const mapa = new AbortController()
  let llamadas = 0
  let solicitud
  const cargar = async signal => {
    llamadas++
    solicitud = signal
    return 'ruta'
  }
  const primero = consultar('tramo', mapa.signal, 1000, cargar)
  const segundo = consultar('tramo', undefined, 1000, cargar)
  mapa.abort()
  await assert.rejects(primero, { name: 'AbortError' })
  assert.equal(await segundo, 'ruta')
  assert.equal(llamadas, 1)
  assert.equal(solicitud.aborted, false)
})

test('al cerrar el último mapa se cancela el trabajo en curso y se salta el que abandonó la cola', async () => {
  const consultar = crearColaRutas(1)
  const a = new AbortController()
  const b = new AbortController()
  const eventos = []
  const primera = consultar('a', a.signal, 1000, signal => new Promise(resolve => {
    eventos.push('inicio a')
    signal.addEventListener('abort', () => {
      eventos.push('fin a')
      resolve(null)
    })
  }))
  const espera = consultar('b', b.signal, 1000, async () => eventos.push('b'))
  const ultima = consultar('c', undefined, 1000, async () => eventos.push('c'))
  await Promise.resolve()
  assert.deepEqual(eventos, ['inicio a'])
  b.abort()
  a.abort()
  await Promise.all([primera, espera].map(p => assert.rejects(p, { name: 'AbortError' })))
  await ultima
  assert.deepEqual(eventos, ['inicio a', 'fin a', 'c'])
  assert.equal(await consultar('a', undefined, 1000, async () => 'nueva'), 'nueva')
})

test('un error de red libera el turno y permite reintentar la misma ruta', async () => {
  const consultar = crearColaRutas(1)
  const error = consultar('a', undefined, 1000, async () => { throw new Error('red') })
  const siguiente = consultar('b', undefined, 1000, async () => 'otra')
  await assert.rejects(error, /red/)
  assert.equal(await siguiente, 'otra')
  assert.equal(await consultar('a', undefined, 1000, async () => 'ok'), 'ok')
})

test('Leaflet evita escrituras subpíxel, respeta el zoom y termina en la posición GPS exacta', () => {
  const posiciones = []
  const camara = []
  let zoom = 16
  const mapa = {
    getZoom: () => zoom,
    getCenter: () => [0, 0],
    project: ([x, y]) => ({ x, y, round: () => ({ x: Math.round(x), y: Math.round(y) }) }),
    panTo: punto => camara.push(punto),
  }
  const marcador = { setLatLng: punto => posiciones.push(punto) }
  for (let i = 0; i < 40; i++) moverMarcador(mapa, marcador, i / 100, 0, true, false)
  assert.equal(posiciones.length, 1)
  assert.equal(camara.length, 0)
  zoom++
  moverMarcador(mapa, marcador, 0.4, 0, true, false)
  moverMarcador(mapa, marcador, 1, 0, true, false)
  moverMarcador(mapa, marcador, 1.1, 0, true, true)
  assert.deepEqual(posiciones, [[0, 0], [0.4, 0], [1, 0], [1.1, 0]])
  assert.deepEqual(camara, [[1.1, 0]])
  moverMarcador(mapa, marcador, 30, 0, false, true)
  assert.equal(camara.length, 1)
})

test('la polilínea reduce la frecuencia en modo ligero y siempre dibuja el último cuadro', () => {
  assert.equal(tocaActualizarRuta(349, 100, false, false), false)
  assert.equal(tocaActualizarRuta(350, 100, false, false), true)
  assert.equal(tocaActualizarRuta(350, 100, true, false), false)
  assert.equal(tocaActualizarRuta(600, 100, true, false), true)
  assert.equal(tocaActualizarRuta(601, 600, true, true), true)
})

test('las sugerencias limitadas preservan orden y empates aun con acentos y errores de tipeo', () => {
  const clientes = Array.from({ length: 96 }, (_, i) => ({
    id: String(i), nombre: i % 2 ? 'Lautaro Pérez' : 'Lautaro Díaz',
    telefono: '381555' + String(1000 + i), telefonoNormalizado: '381555' + String(1000 + i),
    totalPedidos: i % 6, direccion: i % 3 ? 'San Martín 150' : 'Belgrano 125',
  }))
  for (const filtro of [{ nombre: 'Lautrao' }, { nombre: 'lautaro perez' }, { telefono: '3815' }, { direccion: 'San Martin' }]) {
    const todos = prepararSugerenciasCRMDetallado(clientes, filtro, { limite: clientes.length })
    assert.ok(todos.length > 20)
    for (const limite of [0, 1, 5, 20]) {
      assert.deepEqual(prepararSugerenciasCRMDetallado(clientes, filtro, { limite }), todos.slice(0, limite))
    }
  }
})

test('editar una ficha invalida el nombre y la dirección normalizados', () => {
  const cliente = { nombre: 'Agustín', direccion: 'Belgrano 100', telefono: '', telefonoNormalizado: '' }
  const buscar = filtro => prepararSugerenciasCRMDetallado([cliente], filtro).length
  assert.equal(buscar({ nombre: 'agustin' }), 1)
  cliente.nombre = 'Susana'
  assert.equal(buscar({ nombre: 'agustin' }), 0)
  assert.equal(buscar({ nombre: 'susana' }), 1)
  cliente.direccion = 'San Martín 250'
  assert.equal(buscar({ direccion: 'belgrano' }), 0)
  assert.equal(buscar({ direccion: 'san martin' }), 1)
})
