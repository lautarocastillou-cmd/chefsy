import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const correr = () => new Promise(resolve => {
  execFile(
    process.execPath,
    [fileURLToPath(new URL('../scripts/comparar-deteccion-desvios.mjs', import.meta.url)), '--json', '--semilla=20261225'],
    { encoding: 'utf8', env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' } },
    (error, stdout, stderr) => {
      resolve({
        status: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
      })
    },
  )
})

test('11B.10: comparación A/B offline, determinista y con métricas completas', async () => {
  const primero = await correr()
  assert.equal(primero.status, 0, primero.stderr)
  const json = JSON.parse(primero.stdout)
  assert.equal(json.formato, 'chefsy-comparacion-deteccion-desvios-v1')
  assert.equal(json.redExterna, false)
  assert.ok(Array.isArray(json.escenarios) && json.escenarios.length >= 15)
  for (const escenario of json.escenarios) {
    assert.ok(escenario.A && escenario.B, escenario.id)
    for (const politica of ['A', 'B']) {
      const m = escenario[politica]
      assert.equal(typeof m.detectado, 'boolean')
      assert.equal(typeof m.falsoPositivo, 'boolean')
      assert.equal(typeof m.desvioNoDetectado, 'boolean')
      assert.equal(typeof m.solicitudesLogicas, 'number')
      assert.equal(typeof m.solicitudesRed, 'number')
      assert.equal(typeof m.maxSolicitudesPorMinuto, 'number')
      assert.ok(m.tiempoDeteccionMs === null || Number.isFinite(m.tiempoDeteccionMs))
      assert.ok(m.tiempoGeometriaValidaMs === null || Number.isFinite(m.tiempoGeometriaValidaMs))
      assert.ok(m.distanciaFueraM === null || Number.isFinite(m.distanciaFueraM))
    }
  }
  assert.ok(json.agregados && json.agregados.A && json.agregados.B)
  assert.equal(json.agregados.B.falsosPositivos, 0)
  assert.equal(json.agregados.B.recalculospInnecesarios, 0)
  assert.ok(json.agregados.B.maxSolicitudesPorMinuto <= 5)
  assert.equal(json.agregados.B.reincorporacionesSinConsulta, json.agregados.B.reincorporacionesEvaluadas)

  const giro = json.escenarios.find(e => e.id === 'giro-incorrecto-2500')
  assert.ok(giro.B.detectado)
  assert.ok(giro.A.detectado)
  assert.ok(giro.B.tiempoDeteccionMs <= giro.A.tiempoDeteccionMs * 0.75)
  assert.ok(giro.B.distanciaFueraM <= giro.A.distanciaFueraM * 0.75)
  assert.ok(json.agregados.mejoraGiroConfiable.tiempoPct >= 25)

  for (const id of ['recto-limpio', 'giro-correcto', 'detencion-semaforo', 'ruido-5', 'ruido-15', 'ruido-30', 'ruido-60', 'pico-aislado', 'duplicado-http-realtime', 'rumbo-359-1']) {
    const escenario = json.escenarios.find(e => e.id === id)
    assert.ok(escenario, id)
    assert.equal(escenario.B.solicitudesRed, 0, id)
    assert.equal(escenario.B.solicitudesLogicas, 0, id)
    assert.equal(escenario.B.falsoPositivo, false, id)
  }
  const reinc = json.escenarios.find(e => e.id === 'reincorporacion-antes')
  assert.equal(reinc.B.solicitudesRed, 0)
  assert.equal(reinc.B.reincorporacionSinConsulta, true)

  const retry = json.escenarios.find(e => e.id === 'proveedor-retry-after')
  assert.ok(retry.B.detectado)
  assert.ok(retry.B.tiempoGeometriaValidaMs !== null)
  assert.ok(retry.B.tiempoGeometriaValidaMs >= retry.B.tiempoDeteccionMs + 15_000)
  assert.ok(retry.B.solicitudesRed >= 2)
  assert.equal(retry.B.tiempoPrimeraSolicitudMs, retry.B.tiempoDeteccionMs)
  assert.ok(retry.B.solicitudesLogicas >= 1)
  const sinPrecision = json.escenarios.find(e => e.id === 'sin-precision-giro')
  assert.equal(sinPrecision.B.tiempoDeteccionMs, sinPrecision.A.tiempoDeteccionMs)
  const giro5 = json.escenarios.find(e => e.id === 'giro-incorrecto-5000')
  assert.ok(Math.abs(giro5.B.distanciaFueraM - 60) < 1)
  assert.ok(giro5.B.solicitudesRed > 1, 'una ruta que no sigue al GPS exige nuevos calculos')

  const caido = json.escenarios.find(e => e.id === 'proveedor-caido')
  assert.ok(caido.B.detectado)
  assert.equal(caido.B.tiempoGeometriaValidaMs, null)
  assert.ok(caido.B.solicitudesRed <= 8)

  assert.deepEqual(json.cpuDetector.map(c => c.cadetes), [1, 5, 10, 20])
  for (const cpu of json.cpuDetector) {
    assert.ok(cpu.muestras > 0)
    assert.ok(cpu.mediaMs >= 0 && cpu.p95Ms >= 0)
    assert.ok(cpu.p95Ms < 20, 'CPU P95 razonable: ' + cpu.p95Ms)
  }
  assert.ok(json.porCadencia['2500'] && json.porCadencia['5000'] && json.porCadencia['8000'] && json.porCadencia['15000'])

  const segundo = await correr()
  assert.equal(segundo.status, 0, segundo.stderr)
  const json2 = JSON.parse(segundo.stdout)
  assert.deepEqual(json2.escenarios, json.escenarios, 'resultados deterministas con la misma semilla')
  assert.deepEqual(json2.agregados, json.agregados)
})
