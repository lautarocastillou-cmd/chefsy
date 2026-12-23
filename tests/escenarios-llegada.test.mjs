import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import fs from 'node:fs/promises'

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

const escenarios = await import('../lib/escenarios-llegada.ts')

test('9B: cambio entre muestras, sin reutilizar posición ni confirmación anterior', () => {
  const esc = escenarios.generarEscenarioLlegada('cambio_destino', { intervaloMs: 8000 })
  const avanzar = escenarios.crearReproduccionLlegada(esc)
  assert.equal(avanzar(29999).ultimaMuestra.t, 24000)
  const cambio = avanzar(30000)
  assert.deepEqual(cambio.destinoFinalActivo, esc.eventos[0].nuevoDestino)
  assert.equal(cambio.ultimaMuestra, null)
  assert.equal(avanzar(31999).ultimaEstimacion, null)
  assert.equal(avanzar(32000).ultimaEstimacion.fuenteVelocidad, 'referencia')
  const previo = escenarios.generarEscenarioLlegada('latidos_45s')
  previo.eventos = [{ ...esc.eventos[0], tRelMs: 100000 }]
  const reproducir = escenarios.crearReproduccionLlegada(previo)
  assert.equal(reproducir(90000).confirmadaEnMs, 90000)
  assert.equal(reproducir(100000).confirmadaEnMs, null)
  assert.equal(escenarios.simularEscenarioLlegadaCompleto(previo).confirmadaEnMs, null)
})

test('9B: en silencio se vence la señal y un duplicado no mueve el marcador', () => {
  const esc = escenarios.generarEscenarioLlegada('perdida_recuperacion', { intervaloMs: 5000 })
  const avanzar = escenarios.crearReproduccionLlegada(esc)
  assert.equal(avanzar(45000).sinSenal, false)
  assert.equal(avanzar(45001).sinSenal, true)
  assert.equal(avanzar(89999).ultimaMuestra.t, 35000)
  assert.equal(avanzar(90000).sinSenal, false)
  const primera = esc.muestras[0]
  esc.muestras = [primera, { ...primera, lat: primera.lat + 1 }]
  const estado = escenarios.crearReproduccionLlegada(esc)(0)
  assert.equal(estado.muestrasDescartadas, 1)
  assert.deepEqual(estado.ultimaMuestra, primera)
  assert.equal(estado.ultimaEstimacion.aceptada, true)
})

test('9B: matriz de escenarios con 20 semillas por cadencia efectiva', () => {
  let casos = 0, confirmadas = 0, anticipadas = 0
  for (const def of escenarios.ESCENARIOS_LLEGADA) {
    for (const intervaloMs of def.cadenciaFijaMs ? [def.cadenciaFijaMs] : escenarios.CADENCIAS_LLEGADA_MS) {
      for (let semilla = 1; semilla <= 20; semilla++) {
        const esc = escenarios.generarEscenarioLlegada(def.id, { intervaloMs, semilla })
        const { confirmadaEnMs } = escenarios.simularEscenarioLlegadaCompleto(esc)
        casos++
        const caso = [def.id, intervaloMs, semilla].join('/')
        assert.equal(confirmadaEnMs !== null, def.esperaConfirmacion, caso)
        if (confirmadaEnMs === null) continue
        assert.ok(confirmadaEnMs >= esc.verdad.tDestinoFisicoMs, caso)
        confirmadas++
        if (confirmadaEnMs < esc.verdad.tConfirmacionFisicaMs) anticipadas++
      }
    }
  }
  assert.equal(casos, 660)
  assert.equal(confirmadas, 420)
  assert.ok(anticipadas <= 126, 'no aumentar las anticipadas de la referencia 9B')
})

test('9B: escenarios sintéticos completos, deterministas y con cadencia configurable', () => {
  assert.deepEqual(escenarios.ESCENARIOS_LLEGADA.map(e => e.id), [
    'normal', 'semaforo_cercano', 'paso_lento', 'pasa_y_regresa', 'parada_intermedia',
    'gps_impreciso', 'perdida_recuperacion', 'latidos_45s', 'cambio_destino',
  ])
  assert.deepEqual([...escenarios.CADENCIAS_LLEGADA_MS], [2500, 5000, 8000, 15000])
  for (const def of escenarios.ESCENARIOS_LLEGADA) {
    const a = escenarios.generarEscenarioLlegada(def.id, { intervaloMs: 5000, semilla: 77 })
    const b = escenarios.generarEscenarioLlegada(def.id, { intervaloMs: 5000, semilla: 77 })
    assert.deepEqual(a, b, def.id + ' determinista')
    assert.ok(a.muestras.length >= 3, def.id + ' muestras')
    assert.equal(a.rutaInicial.length >= 2, true)
    for (let i = 1; i < a.muestras.length; i++) {
      assert.ok(a.muestras[i].t > a.muestras[i - 1].t, def.id + ' tiempos crecientes')
    }
    assert.equal(a.muestras[0].t, 0)
  }
  const normalA = escenarios.generarEscenarioLlegada('normal', { intervaloMs: 2500 })
  const normalB = escenarios.generarEscenarioLlegada('normal', { intervaloMs: 8000 })
  assert.equal(normalA.intervaloMs, 2500)
  assert.equal(normalB.intervaloMs, 8000)
  assert.ok(normalA.muestras.length > normalB.muestras.length)
  const latidos = escenarios.generarEscenarioLlegada('latidos_45s', { intervaloMs: 2500 })
  assert.equal(latidos.intervaloMs, 45000)
  assert.deepEqual(latidos.muestras.map(m => m.t), [0, 45000, 90000, 135000])
})

test('9B: simulación completa reproduce llegadas, falsos positivos y cambio de destino', () => {
  const normal = escenarios.generarEscenarioLlegada('normal', { intervaloMs: 5000 })
  const rNormal = escenarios.simularEscenarioLlegadaCompleto(normal)
  assert.equal(rNormal.confirmadaEnMs, 215000)
  assert.equal(rNormal.ultimaEstimacion?.estado, 'llegada-confirmada')
  assert.equal(rNormal.muestrasValidas + rNormal.muestrasDescartadas, normal.muestras.length)

  for (const id of ['semaforo_cercano', 'paso_lento', 'gps_impreciso']) {
    const esc = escenarios.generarEscenarioLlegada(id, { intervaloMs: 5000 })
    const res = escenarios.simularEscenarioLlegadaCompleto(esc)
    assert.equal(res.confirmadaEnMs, null, id + ' no debe confirmar')
    assert.equal(res.ultimaEstimacion?.llegada.confirmada, false)
  }

  const regresa = escenarios.generarEscenarioLlegada('pasa_y_regresa', { intervaloMs: 5000 })
  const rRegresa = escenarios.simularEscenarioLlegadaCompleto(regresa)
  assert.ok(rRegresa.confirmadaEnMs !== null)
  assert.ok(rRegresa.confirmadaEnMs >= (regresa.verdad.tDestinoFisicoMs ?? Infinity))

  const intermedia = escenarios.generarEscenarioLlegada('parada_intermedia', { intervaloMs: 5000 })
  const rIntermedia = escenarios.simularEscenarioLlegadaCompleto(intermedia)
  assert.ok(rIntermedia.confirmadaEnMs !== null)
  assert.ok(rIntermedia.confirmadaEnMs >= (intermedia.verdad.tDestinoFisicoMs ?? Infinity))

  const perdida = escenarios.generarEscenarioLlegada('perdida_recuperacion', { intervaloMs: 5000 })
  const huecos = perdida.muestras.slice(1).map((m, i) => m.t - perdida.muestras[i].t)
  assert.ok(Math.max(...huecos) > 45000, 'hueco de señal sintético representado')
  assert.ok(escenarios.simularEscenarioLlegadaCompleto(perdida).confirmadaEnMs !== null)

  const latidos = escenarios.generarEscenarioLlegada('latidos_45s')
  const rLatidos = escenarios.simularEscenarioLlegadaCompleto(latidos)
  assert.equal(rLatidos.confirmadaEnMs, 90000)

  const cambio = escenarios.generarEscenarioLlegada('cambio_destino', { intervaloMs: 5000 })
  assert.equal(cambio.eventos.length, 1)
  assert.equal(cambio.eventos[0].tRelMs, 30000)
  const rCambio = escenarios.simularEscenarioLlegadaCompleto(cambio)
  assert.equal(rCambio.confirmadaEnMs !== null, true)
  assert.deepEqual(rCambio.destinoFinalActivo, cambio.verdad.destinoFinal)
  assert.deepEqual(rCambio.rutaFinalActiva, cambio.eventos[0].nuevaRuta)
  const antes = rCambio.pasos.filter(p => p.muestra.t < 30000)
  const despues = rCambio.pasos.filter(p => p.muestra.t >= 30000)
  assert.ok(antes.every(p => p.eventosAplicados === 0))
  assert.ok(despues.every(p => p.eventosAplicados === 1))
})

test('9B: cadencia variable no rompe llegada normal', () => {
  for (const intervaloMs of escenarios.CADENCIAS_LLEGADA_MS) {
    const esc = escenarios.generarEscenarioLlegada('normal', { intervaloMs })
    const res = escenarios.simularEscenarioLlegadaCompleto(esc)
    assert.ok(res.pasos.length === esc.muestras.length)
    assert.ok(res.confirmadaEnMs !== null, 'confirma con cadencia ' + intervaloMs)
  }
})

test('9B: UI de laboratorio de llegada es imperativa, sintética y muestra todos los campos', async () => {
  const ui = await fs.readFile(new URL('../components/maptest/EscenarioLlegadaEta.tsx', import.meta.url), 'utf8')
  const page = await fs.readFile(new URL('../app/maptest/page.tsx', import.meta.url), 'utf8')
  for (const patron of [
    /ESCENARIOS_LLEGADA/,
    /CADENCIAS_LLEGADA_MS/,
    /generarEscenarioLlegada/,
    /crearReproduccionLlegada/,
    /requestAnimationFrame/,
    /setLatLng/,
    /textContent/,
    /data-metrica/,
    /Estado de aproximación/,
    /ETA de entrada/,
    /ETA de confirmación/,
    /Rango estimado/,
    /Confianza/,
    /Distancia restante/,
    /Velocidad estimada/,
    /Permanencia acumulada/,
    /Muestras válidas/,
    /Motivo de descarte/,
    /Fuente de distancia/,
    /Fuente de velocidad/,
    /Confirmación física \/ anticipada/,
    /Salida 180 m/,
    /Zona ampliada 150 m/,
    /Entrada 90 m/,
    /Confirmación 60 m/,
    /L\.circle\(/,
    /Escenario sintético/,
    /md:w-\[410px\]/,
    /Historial real sin destinos verificables/,
    /no confirma entregas automáticamente/,
  ]) assert.match(ui, patron)
  assert.doesNotMatch(ui, /\bfetch\s*\(/)
  assert.doesNotMatch(ui, /XMLHttpRequest|createClient|@supabase\//)
  assert.doesNotMatch(ui, /tileLayer|127\.0\.0\.1:5000|\/route\/v1\/|\/match\/v1\//)
  assert.match(ui, /requestAnimationFrame\(paso\)/)
  assert.match(ui, /data-metrica/)
  assert.match(page, /modo === 'llegada'/)
  assert.match(page, /EscenarioLlegadaEta/)
})
