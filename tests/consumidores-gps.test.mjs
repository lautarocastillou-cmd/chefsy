import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {
  extraGpsDesdePedido,
  extraGpsDesdePunto,
  opcionesGpsIniciales,
} from '../lib/entrada-gps.ts'

const leer = (ruta) => fs.readFile(new URL(ruta, import.meta.url), 'utf8')

test('6E.1: helpers de entrada GPS propagan precisión e intervalo por muestra', () => {
  assert.deepEqual(extraGpsDesdePedido({ gps_precision: 12, gps_intervalo: 8000 }), {
    precision: 12, intervalo: 8000,
  })
  assert.deepEqual(extraGpsDesdePedido(null), { precision: null, intervalo: null })
  assert.deepEqual(extraGpsDesdePunto({ precision: 45, intervalo: 15000 }), {
    precision: 45, intervalo: 15000,
  })
  assert.deepEqual(extraGpsDesdePunto({ accuracy: 20, intervalo: null }), {
    precision: 20, intervalo: null,
  })
  assert.deepEqual(extraGpsDesdePunto({ precision: NaN, intervalo: 50 }), {
    precision: null, intervalo: 50,
  })
  assert.deepEqual(opcionesGpsIniciales(8000), { intervaloEsperadoMs: 8000 })
  assert.deepEqual(opcionesGpsIniciales(null), {})
  assert.deepEqual(opcionesGpsIniciales(500), {})
  assert.deepEqual(opcionesGpsIniciales(999999), {})
})

test('6E.1: MapaSeguimiento público conecta extra GPS, intervalo inicial y resincronización', async () => {
  const fuente = await leer('../components/ubicacion/MapaSeguimiento.tsx')
  assert.match(fuente, /extraGpsDesdePedido, opcionesGpsIniciales/)
  assert.match(fuente, /reproductorRef.current = crearReproductorGps\([\s\S]*opcionesGpsIniciales\(pedido\.gps_intervalo\)/)
  assert.match(fuente, /reproductor\.agregar\(\[[^\]]+\], pedido\.gps_t \?\? 0, ahora,[\s\S]*extraGpsDesdePedido\(pedido\)\)\) return/)
  assert.match(fuente, /\.reproducir\(\(latActual, lngActual, rumbo, final, timestamp, resincronizado\) =>/)
  assert.match(fuente, /if \(resincronizado\) \{\s*resincronizarMarcador\(marcador, moverVisual\)/)
  assert.match(fuente, /actualizarDestinoResincronizacion\(marcador, moverVisual\)/)
  assert.match(fuente, /cancelarResincronizacion\(markersRef\.current\.cadete\)/)
})

test('6E.1: MapaGlobalLeaflet conecta Realtime y respaldo con extra y resincronización', async () => {
  const fuente = await leer('../components/torre-control/MapaGlobalLeaflet.tsx')
  assert.match(fuente, /extraGpsDesdePunto, opcionesGpsIniciales/)
  assert.match(fuente, /intervalosRef = useRef/)
  assert.match(fuente, /opcionesGpsIniciales\(intervalosRef\.current\[idCadete\]\)/)
  assert.match(fuente, /extraGpsDesdePunto\(punto\)\)\) \{/)
  assert.match(fuente, /extraGpsDesdePunto\(\{\s*accuracy: cadete\.accuracy \?\? null,\s*intervalo: intervalosRef\.current\[idCadete\] \?\? null,/)
  assert.match(fuente, /if \(estado\.resincronizado\) \{\s*resincronizarMarcador\(marker, moverVisual\)/)
  assert.match(fuente, /actualizarDestinoResincronizacion\(marker, moverVisual\)/)
  assert.match(fuente, /cancelarResincronizacion\(markersRef\.current\.cadetes\[id\]\)/)
  assert.match(fuente, /delete intervalosRef\.current\[id\]/)
})

test('6E.1: el mapa público de seguimiento de cadete conecta la resincronización', async () => {
  const fuente = await leer('../components/cadeteria/MapaSeguimientoCadetePublico.tsx')
  assert.match(fuente, /if \(resincronizado\) \{\s*resincronizarMarcador\(marcador, moverVisual\)/)
  assert.match(fuente, /reproducir\(\(lat, lng, rumbo, final, _ahora, resincronizado\) =>/)
})

test('6E.1: cambio de cadete no hereda intervalo ni precisión del anterior', async () => {
  const controlador = await leer('../lib/seguimiento-publico.ts')
  const pagina = await leer('../app/cadete-en-vivo/[id]/page.tsx')
  assert.match(controlador, /cadeteCambio = Boolean\(cadeteAsignado && cadeteAsignado !== cadeteNuevo\)/)
  assert.match(controlador, /alPedido\?\.\(data, \{[^}]*cadeteCambio \}\)/)
  assert.match(pagina, /gps_intervalo: cadeteCambio\s*\? null/)
})

test('6F.5: los mapas reales y el laboratorio actualizan destino durante la salida', async () => {
  const fuentes = await Promise.all([
    leer('../components/ubicacion/MapaSeguimiento.tsx'),
    leer('../components/torre-control/MapaGlobalLeaflet.tsx'),
    leer('../components/cadeteria/MapaSeguimientoCadetePublico.tsx'),
    leer('../components/maptest/LaboratorioSimulacion.tsx'),
  ])
  for (const fuente of fuentes) {
    assert.match(fuente, /actualizarDestinoResincronizacion/)
    assert.doesNotMatch(fuente, /else \{\s*cancelarResincronizacion/)
  }
  // La cancelación completa sigue reservada a limpieza, desmontaje o cambio de cadete.
  assert.match(fuentes[0], /cancelarResincronizacion\(markersRef\.current\.cadete\)/)
  assert.match(fuentes[1], /cancelarResincronizacion\(markersRef\.current\.cadetes\[id\]\)/)
  assert.match(fuentes[2], /cancelarResincronizacion\(motoMarkerRef\.current\)/)
  assert.match(fuentes[3], /cancelarResincronizacion\(marcador\)/)
})
