import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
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
  extraGpsDesdePedido,
  extraGpsDesdePunto,
  opcionesGpsIniciales,
} = await import('../lib/entrada-gps.ts')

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


test('7D cierre: perfil centralizado compartido y preview calibrado en maptest', async () => {
  const [entrada, publico, lab, historial, pagina, perfil] = await Promise.all([
    leer('../lib/entrada-gps.ts'),
    leer('../components/cadeteria/MapaSeguimientoCadetePublico.tsx'),
    leer('../components/maptest/LaboratorioSimulacion.tsx'),
    leer('../components/maptest/ReproductorHistorial.tsx'),
    leer('../app/maptest/page.tsx'),
    leer('../lib/perfil-motor-gps.ts'),
  ])
  assert.match(entrada, /from '\.\/perfil-motor-gps'/)
  assert.match(entrada, /return opcionesMotorGps\(perfil, opcionesMuestra\)/)
  assert.match(publico, /import \{ opcionesGpsIniciales \} from '@\/lib\/entrada-gps'/)
  assert.match(publico, /crearReproductorGps\([\s\S]*opcionesGpsIniciales\(\)\)/)
  assert.match(lab, /PERFILES_MOTOR_GPS_PRUEBA/)
  assert.match(lab, /crearSimuladorLaboratorio\(nuevaConfig, \{[\s\S]{0,120}opcionesMotor: opcionesPerfilMotorGps\(perfil\)/)
  assert.match(lab, /compararMotoresLaboratorioAsync\([\s\S]{0,260}opcionesMotor: opcionesPerfilMotorGps\(perfil\)/)
  assert.match(historial, /analizarRecorridoHistorial\(ruta, \{[\s\S]{0,120}geometria:/)
  assert.match(historial, /if \(perfilInicial === 'calibrado'\) setModo\('calibrado'\)/)
  assert.match(pagina, /normalizarPerfilMotorGps\(searchParams\.get\('perfil'\)/)
  assert.match(pagina, /<LaboratorioSimulacion perfilInicial=\{perfilInicial\} \/>/)
  assert.match(pagina, /<ReproductorHistorial perfilInicial=\{perfilInicial\} \/>/)
  assert.match(perfil, /NEXT_PUBLIC_CHEFSY_PERFIL_GPS/)
  assert.match(perfil, /PERFIL_MOTOR_GPS_PRODUCCION: PerfilMotorGps = 'actual'/)
  assert.match(perfil, /factorVelocidadMin: 0\.8/)
})
