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

const correr = (script, args, env = {}) => new Promise((resolve) => {
  execFile(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '', ...env },
  }, (error, stdout, stderr) => {
    resolve({ status: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout, stderr })
  })
})

test('9D CLI: diagnóstico offline entrega JSON/markdown sin coordenadas y cubre 9D.1 a 9D.4', async () => {
  const script = fileURLToPath(new URL('../scripts/diagnosticar-terreno.mjs', import.meta.url))
  const dir = await mkdtemp(path.join(tmpdir(), 'chefsy-diagnostico-'))
  try {
    const archivo = path.join(dir, 'recorridos-2026-12-23-001.json')
    await writeFile(archivo, hist.serializarDatasetHistorial(datasetSintetico()), 'utf8')
    const json = await correr(script, [`--archivo=${archivo}`, '--json'])
    assert.equal(json.status, 0, json.stderr)
    const reporte = JSON.parse(json.stdout)
    assert.equal(reporte.bloque, '9D diagnostico offline de terreno')
    assert.equal(reporte.meta.version, 2)
    assert.equal(reporte.meta.recorridos, 10)
    assert.equal(reporte.permanencia.bloque, '9D.1 diagnostico retrospectivo de permanencia')
    assert.equal(reporte.eta.bloque, '9D.2 diagnostico causal de ETA y simultaneos')
    assert.equal(reporte.confianza.bloque, '9D.3 politicas de confianza y disponibilidad')
    assert.equal(reporte.grupos.bloque, '9D.4 evaluacion independiente por grupos')
    assert.equal(reporte.eta.alternativas.length, 4)
    assert.equal(reporte.confianza.politicas.length, 6)
    assert.equal(reporte.confianza.llegada.politicas.length, 6)
    assert.equal(reporte.grupos.totalGrupos >= 1, true)
    assert.equal(json.stdout.includes(String(LAT)), false, 'sin coordenadas en JSON')
    assert.equal(/"lat"|"lng"/.test(json.stdout), false)

    const md = await correr(script, [`--archivo=${archivo}`, '--detalle-id=local-0001'])
    assert.equal(md.status, 0, md.stderr)
    assert.match(md.stdout, /Diagnóstico experimental 9D/)
    assert.match(md.stdout, /## 9D\.1 — Diagnóstico retrospectivo de permanencia/)
    assert.match(md.stdout, /## 9D\.2 — Diagnóstico causal del ETA y pedidos simultáneos/)
    assert.match(md.stdout, /## 9D\.3 — Políticas de confianza: error y disponibilidad/)
    assert.match(md.stdout, /## 9D\.4 — Evaluación por grupos anónimos/)
    assert.match(md.stdout, /Detalle causal — local-0001/)
    assert.doesNotMatch(md.stdout, /min 60 s/)
    assert.equal(md.stdout.includes(String(LAT)), false, 'sin coordenadas en markdown')

    const salida = path.join(dir, 'informe-9d.json')
    const aArchivo = await correr(script, [`--archivo=${archivo}`, '--json', `--salida=${salida}`])
    assert.equal(aArchivo.status, 0, aArchivo.stderr)
    assert.match(aArchivo.stdout, /Informe local escrito/)
    assert.equal(JSON.parse(await readFile(salida, 'utf8')).bloque, '9D diagnostico offline de terreno')
    const repetido = await correr(script, [`--archivo=${archivo}`, '--json', `--salida=${salida}`])
    assert.notEqual(repetido.status, 0, 'no sobrescribe informes existentes')

    const dentroRepo = await correr(script, [`--archivo=${archivo}`, `--salida=${path.resolve(fileURLToPath(new URL('../', import.meta.url)), 'public', 'diag.json')}`])
    assert.notEqual(dentroRepo.status, 0)
    assert.match(dentroRepo.stderr, /fuera del repositorio|public/i)

    const fuente = await readFile(script, 'utf8')
    assert.doesNotMatch(fuente, /@supabase\/|createClient|XMLHttpRequest|\bfetch\s*\(/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})