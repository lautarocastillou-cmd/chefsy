import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const correrScript = (args, opciones = {}) => new Promise((resolve) => {
  execFile(process.execPath, args, { encoding: 'utf8', ...opciones }, (error, stdout, stderr) => {
    const status = error ? (typeof error.code === 'number' ? error.code : 1) : 0
    resolve({ status, stdout: String(stdout || ''), stderr: String(stderr || '') })
  })
})

test('9A: evaluación CLI offline entrega JSON/markdown sintéticos sin red ni coordenadas', async () => {
  const script = fileURLToPath(new URL('../scripts/evaluar-llegada-eta.mjs', import.meta.url))
  const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' }
  const jsonRun = await correrScript([script, '--sin-local', '--json'], { env })
  assert.equal(jsonRun.status, 0, jsonRun.stderr)
  const json = JSON.parse(jsonRun.stdout)
  assert.equal(json.bloque, '9A experimental')
  assert.equal(json.semillas, 10)
  assert.deepEqual(json.escenarios.map(e => e.id), [
    'base_5s', 'ruido_5s', 'lento_2_5s', 'rapido_8s', 'paso_sin_parar', 'paso_lento', 'semaforo_80m', 'precision_deficiente',
  ])
  assert.equal(json.sintesis.confirmacionesEsperadas, 40)
  assert.equal(json.sintesis.confirmaciones, 40)
  assert.equal(json.sintesis.falsosPositivos, 0)
  assert.equal(json.sintesis.confirmacionesPerdidas, 0)
  assert.equal(json.sintesis.confirmadasAnticipadasRespectoAReposo, 13)
  assert.equal(json.sintesis.confirmadasConReposoCompleto, 27)
  assert.equal(json.historialReal.eta, 'N/D')
  assert.match(json.historialReal.motivo, /destinos verificables/)
  assert.equal(json.escenarios[0].retrasoConfirmacionMedianoMs, 0)
  assert.equal(json.escenarios.at(-1).etaConfirmacionMaeMs, null)
  assert.ok(json.sintesis.actualizaciones > 5000)
  assert.ok(json.sintesis.cpuPromedioMsMuestra > 0)
  assert.ok(json.sintesis.coberturaRangoPct > 50)
  assert.equal(json.perfilLocal.disponible, false)
  assert.equal(/"lat"\s*:|"lng"\s*:/.test(jsonRun.stdout), false)
  assert.equal(jsonRun.stdout.includes('recorridos-2026-12-22-001.json'), false)

  const mdRun = await correrScript([script, '--sin-local'], { env })
  assert.equal(mdRun.status, 0, mdRun.stderr)
  assert.match(mdRun.stdout, /# Evaluacion experimental 9A/)
  assert.match(mdRun.stdout, /## Deteccion de llegada/)
  assert.match(mdRun.stdout, /## Entrada en zona vs permanencia fisica/)
  assert.match(mdRun.stdout, /## Error ETA/)
  assert.match(mdRun.stdout, /Historial real: ETA N\/D/)
  assert.match(mdRun.stdout, /## Limites/)
  assert.match(mdRun.stdout, /Escenarios sinteticos claramente identificados/)
  assert.match(mdRun.stdout, /paso_sin_parar/)
  assert.equal(/"lat"\s*:|"lng"\s*:/.test(mdRun.stdout), false)

  const dir = await mkdtemp(path.join(tmpdir(), 'chefsy-eta-'))
  try {
    const salida = path.join(dir, 'eta.md')
    const conSalida = await correrScript([script, '--rapido', '--sin-local', '--salida=' + salida], { env })
    assert.equal(conSalida.status, 0, conSalida.stderr)
    assert.match(conSalida.stdout, /Evaluacion escrita en/)
    assert.match(await readFile(salida, 'utf8'), /## Sintesis/)

    const dentroRepo = await correrScript([
      script, '--rapido', '--sin-local', '--salida=' +
        path.resolve(fileURLToPath(new URL('../', import.meta.url)), 'public', 'eta.md'),
    ], { env })
    assert.notEqual(dentroRepo.status, 0)
    assert.match(dentroRepo.stderr, /repositorio|public/i)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }

  const fuente = await readFile(script, 'utf8')
  assert.match(fuente, /crearEstimadorEtaReparto/)
  assert.match(fuente, /Escenarios sinteticos claramente identificados/)
  assert.doesNotMatch(fuente, /@supabase\/|createClient|XMLHttpRequest|\bfetch\s*\(/)
})
