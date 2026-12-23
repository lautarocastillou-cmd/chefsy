import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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

const hist = await import('../lib/historial-recorridos.ts')
const { LAT, datasetSintetico } = await import('./ayudas-terreno.mjs')

const correr = (script, args) => new Promise((resolve) => {
  execFile(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' },
  }, (error, stdout, stderr) => {
    resolve({ status: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout, stderr })
  })
})

test('10C CLI: evalúa escenarios sintéticos y dataset privado sin coordenadas', async () => {
  const script = fileURLToPath(new URL('../scripts/evaluar-presentador-eta.mjs', import.meta.url))
  const dir = await mkdtemp(path.join(tmpdir(), 'chefsy-estabilidad-'))
  try {
    const archivo = path.join(dir, 'recorridos-2026-12-23-001.json')
    await writeFile(archivo, hist.serializarDatasetHistorial(datasetSintetico()), 'utf8')
    const json = await correr(script, [`--archivo=${archivo}`, '--json', '--paso-ms=2000'])
    assert.equal(json.status, 0, json.stderr)
    const reporte = JSON.parse(json.stdout)
    assert.equal(reporte.bloque, '10C estabilidad del presentador experimental')
    assert.equal(reporte.meta.pasoEvaluacionMs, 2000)
    assert.ok(reporte.sintetico.escenarios.some(e => e.id === 'normal_2500'))
    assert.ok(reporte.sintetico.escenarios.some(e => e.id === 'normal_5000'))
    assert.ok(reporte.sintetico.escenarios.some(e => e.id === 'normal_8000'))
    assert.ok(reporte.sintetico.escenarios.some(e => e.id === 'normal_15000'))
    assert.ok(reporte.sintetico.escenarios.some(e => e.id === 'latidos_45s'))
    assert.ok(reporte.sintetico.escenarios.some(e => e.id === 'cambio_destino'))
    for (const variante of ['actual', 'combinada', 'conservadora']) {
      assert.ok(reporte.sintetico.agregado[variante])
      assert.ok(reporte.dataset.agregado[variante].duracionMs > 0)
      assert.equal(reporte.dataset.agregado[variante].falsasConfirmacionesEntrega, 0)
    }
    assert.equal(reporte.dataset.evaluables, 9)
    assert.equal(json.stdout.includes(String(LAT)), false, 'sin coordenadas en JSON')
    assert.equal(/"lat"|"lng"/.test(json.stdout), false)

    const md = await correr(script, [`--archivo=${archivo}`, '--paso-ms=2000'])
    assert.equal(md.status, 0, md.stderr)
    assert.match(md.stdout, /Evaluación experimental 10C/)
    assert.match(md.stdout, /Agregado de escenarios sintéticos/)
    assert.match(md.stdout, /Dataset v2 privado local/)
    assert.match(md.stdout, /Cambios ETA\/min/)
    assert.match(md.stdout, /Recup\. mediana/)
    assert.doesNotMatch(md.stdout, /min 60 s/)
    assert.equal(md.stdout.includes(String(LAT)), false, 'sin coordenadas en markdown')

    const salida = path.join(dir, 'estabilidad.json')
    const aArchivo = await correr(script, [`--archivo=${archivo}`, '--json', `--salida=${salida}`, '--paso-ms=2000'])
    assert.equal(aArchivo.status, 0, aArchivo.stderr)
    assert.equal(JSON.parse(await readFile(salida, 'utf8')).bloque, '10C estabilidad del presentador experimental')
    const repetido = await correr(script, [`--archivo=${archivo}`, '--json', `--salida=${salida}`])
    assert.notEqual(repetido.status, 0, 'no sobrescribe informes existentes')
    const fuente = await readFile(script, 'utf8')
    assert.doesNotMatch(fuente, /@supabase\/|createClient|XMLHttpRequest|\bfetch\s*\(/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})