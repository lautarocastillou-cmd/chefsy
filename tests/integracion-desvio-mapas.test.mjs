import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'

const leer = (ruta) => fs.readFile(new URL(ruta, import.meta.url), 'utf8')

test('11B.7/11B.8: los mapas reales usan el detector compartido y no un umbral fijo duplicado', async () => {
  const [seguimiento, leaflet, maplibre, detector, control, publico] = await Promise.all([
    leer('../components/ubicacion/MapaSeguimiento.tsx'),
    leer('../components/torre-control/MapaGlobalLeaflet.tsx'),
    leer('../components/torre-control/MapaGlobalMapLibre.tsx'),
    leer('../lib/deteccion-desvio.ts'),
    leer('../lib/control-desvio.ts'),
    leer('../components/cadeteria/MapaSeguimientoCadetePublico.tsx'),
  ])
  for (const fuente of [seguimiento, leaflet, maplibre]) {
    assert.match(fuente, /crearControlDesvio/)
    assert.match(fuente, /procesarMuestra\(/)
    assert.doesNotMatch(fuente, /THRESHOLD_DESVIO_M\s*=\s*55/)
    assert.doesNotMatch(fuente, /conteoDesviosRef/)
  }
  assert.match(seguimiento, /posicion: \[targetLat, targetLng\]/)
  assert.match(seguimiento, /puntosPolilinea\(/)
  assert.doesNotMatch(seguimiento, /distanciaMinAPolilinea/)
  assert.match(leaflet, /puntosEnVivo/)
  assert.match(leaflet, /procesarMuestra\(/) 
  assert.match(leaflet, /puntosRutaCadete/)
  assert.doesNotMatch(leaflet, /distanciaMinAPolilinea/)
  assert.doesNotMatch(leaflet, /tiempoDesdeUltimaSolicitud>=30000/)
  assert.match(maplibre, /procesarMuestra/)
  assert.match(maplibre, /geometriaLatLngRutaRef/)
  assert.doesNotMatch(maplibre, /puedeRecalcularPorAvance/)
  assert.doesNotMatch(maplibre, /calcularDistanciaKm/)
  // El mapa público del cadete no consume geometría OSRM y preserva su motor de movimiento.
  assert.doesNotMatch(publico, /crearControlDesvio|deteccion-desvio|obtenerRutaConduccion/)
  assert.match(publico, /crearReproductorGps/)

  assert.doesNotMatch(detector, /\bfetch\s*\(|requestAnimationFrame|setInterval|setTimeout|window\.|document\./)
  assert.doesNotMatch(control, /\bfetch\s*\(|requestAnimationFrame|setInterval|setTimeout|window\.|document\./)
})

test('11B.4/11B.5: no hay consultas OSRM directas en los consumidores', async () => {
  const fuentes = await Promise.all([
    leer('../components/ubicacion/MapaSeguimiento.tsx'),
    leer('../components/torre-control/MapaGlobalLeaflet.tsx'),
    leer('../components/torre-control/MapaGlobalMapLibre.tsx'),
  ])
  for (const fuente of fuentes) {
    assert.doesNotMatch(fuente, /routing\.openstreetmap\.de|router\.project-osrm\.org|127\.0\.0\.1:5000/)
  }
})
