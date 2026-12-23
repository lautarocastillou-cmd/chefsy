import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'

if (!globalThis.__chefsyResolverPruebas) {
  globalThis.__chefsyResolverPruebas = true
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try { return nextResolve(specifier, context) } catch (error) {
        if (error?.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.')) return nextResolve(specifier + '.ts', context)
        throw error
      }
    },
  })
}

const val = await import('../lib/validacion-terreno.ts')
const seq = await import('../lib/presentador-secuencia.ts')
const { LAT, T0, escenarioNormal, datasetSintetico } = await import('./ayudas-terreno.mjs')

test('10B: el reloj del historial respeta vencimiento, pérdida, entrega y retroceso sin inventar GPS', () => {
  const evento = {
    tRelMs: 0, tMs: T0, intervaloEsperadoMs: 45_000, entregadoAdministrativamente: false,
    estimacion: {etaLlegadaMs: 5000, distanciaRestanteM: 400, confianza: 'alta', estado: 'en-camino'},
    banderas: {senal: false, detencion: false, otroPedidoActivo: false},
  }
  const pasos = seq.presentarSecuenciaEventos({ eventos: [evento] })
  const ver = t => seq.tarjetasEnTiempo(pasos, t, T0 + 200_000).actual
  assert.equal(ver(0).mostrarEta, true)
  assert.equal(ver(40000).etaVencida, true)
  assert.equal(ver(40000).mostrarEta, false)
  assert.equal(ver(190000).estado, 'senal-perdida')
  assert.equal(ver(200000).estado, 'entregado-administrativamente')
  assert.equal(ver(1000).mostrarEta, true)
})

test('10B: secuencia del presentador genera tres variantes deterministas y sin coordenadas', () => {
  const normal = escenarioNormal()
  const ev = val.evaluarRecorridoValidacion(normal)
  const presentacion = seq.presentarRecorridoHistorial(normal, { evaluacion: ev, itinerarios: [normal] })
  assert.equal(presentacion.destinoVerificable, true)
  assert.equal(presentacion.pasos.length, normal.muestras.length)
  assert.ok(presentacion.pasos.some(p => p.actual.mostrarEta))
  assert.ok(presentacion.pasos.some(p => !p.conservadora.mostrarEta), 'conservadora exige confianza alta')
  for (const paso of presentacion.pasos) {
    assert.ok(paso.actual.mensaje.length > 0)
    assert.doesNotMatch(paso.actual.mensaje, /\d+\s*s\b|segundo/i)
    assert.equal(paso.banderas.otroPedidoActivo, false)
  }
  const a = seq.presentarRecorridoHistorial(normal, { evaluacion: ev, itinerarios: [normal] })
  assert.deepEqual(presentacion, a)
  assert.equal(JSON.stringify(presentacion).includes(String(LAT)), false)
  assert.equal(/"lat"|"lng"/.test(JSON.stringify(presentacion)), false)
})

test('10B: otro pedido activo se detecta sólo en su ventana administrativa y oculta ETA combinada', () => {
  const a = escenarioNormal()
  a.id = 'local-0001'
  a.etiquetas = ['mediano', 'simultaneo']
  a.grupoTrayectoria = 'grupo-001'
  const b = {
    ...escenarioNormal(), id: 'local-0002', etiquetas: ['mediano', 'simultaneo'],
    grupoTrayectoria: 'grupo-001', enCaminoMs: T0 + 30_000, entregadoMs: T0 + 60_000,
    muestras: escenarioNormal().muestras.map(m => ({ ...m, t: m.t + 30_000 })),
  }
  const presentacion = seq.presentarRecorridoHistorial(a, { itinerarios: [a, b] })
  const marcadas = presentacion.pasos.filter(p => p.banderas.otroPedidoActivo)
  assert.ok(marcadas.length > 0)
  assert.ok(presentacion.pasos.filter(p => p.tRelMs < 30_000).every(p => !p.banderas.otroPedidoActivo))
  assert.ok(presentacion.pasos.filter(p => p.tRelMs >= 60_000).every(p => !p.banderas.otroPedidoActivo))
  assert.ok(marcadas.every(p => !p.combinada.mostrarEta))
  assert.ok(presentacion.pasos.some(p => p.actual.mostrarEta), 'actual no usa la política combinada')
})

test('10B: historial sin destino verificable mantiene ETA N/D', () => {
  const dataset = datasetSintetico()
  const sinDestino = dataset.recorridos.find(r => !r.destino)
  const presentacion = seq.presentarRecorridoHistorial(sinDestino)
  assert.equal(presentacion.destinoVerificable, false)
  assert.deepEqual(presentacion.pasos, [])
})

test('10B: laboratorio de llegada e historial integran tarjeta cliente y comparación de políticas', async () => {
  const [llegada, historial, tarjetas] = await Promise.all([
    readFile(new URL('../components/maptest/EscenarioLlegadaEta.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../components/maptest/ReproductorHistorial.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../components/maptest/TarjetasSeguimientoCliente.tsx', import.meta.url), 'utf8'),
  ])
  for (const patron of [
    /TarjetasSeguimientoCliente/, /actualizarTarjetaSeguimiento/, /actualizarPresentadorEta/,
    /exigirConfianzaAlta/, /forzarSinEta/, /presentadoresRef/, /sin renders React por cuadro|sin renders/i,
  ]) assert.match(llegada, patron)
  assert.match(historial, /presentarRecorridoHistorial/)
  assert.match(historial, /TarjetasSeguimientoCliente/)
  assert.match(historial, /actualizarTarjetasHistorial/)
  assert.match(historial, /tarjetasEnTiempo\(pasos, tRelMs/)
  for (const patron of [/data-tarjeta/, /data-campo="mensaje"/, /data-campo="estado"/, /data-campo="rango"/, /actualizarTarjetaSeguimiento/]) {
    assert.match(tarjetas, patron)
  }
  for (const fuente of [llegada, historial, tarjetas]) {
    assert.doesNotMatch(fuente, /\bfetch\s*\(/)
    assert.doesNotMatch(fuente, /XMLHttpRequest|createClient|@supabase\//)
  }
  for (const fuente of [llegada, tarjetas]) assert.doesNotMatch(fuente, /tileLayer/)
  assert.match(tarjetas, /Nunca confirma entrega por GPS/i)
})
