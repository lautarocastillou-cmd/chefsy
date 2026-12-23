import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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

const hist = await import('../lib/historial-recorridos.ts')

const correrScript = (args, opciones = {}) => new Promise((resolve) => {
  execFile(process.execPath, args, { encoding: 'utf8', ...opciones }, (error, stdout, stderr) => {
    const status = error ? (typeof error.code === 'number' ? error.code : 1) : 0
    resolve({ status, stdout: String(stdout || ''), stderr: String(stderr || '') })
  })
})

const T0 = Date.UTC(2026, 11, 20, 12, 0, 0)
const latBase = -28.4628
const lngBase = -65.7785
const punto = (norte, este = 0) => [
  latBase + norte / 111_320,
  lngBase + este / (111_320 * Math.cos(latBase * Math.PI / 180)),
]
const muestra = (relMs, norte, este = 0) => ({ t: T0 + relMs, ...{ lat: punto(norte, este)[0], lng: punto(norte, este)[1] } })
const recorrido = (id, baseNorte) => ({
  id, observado: true, reconstruido: false, etiquetas: ['corto'],
  muestras: [
    muestra(0, baseNorte, 0),
    muestra(2500, baseNorte + 25, 100),
    muestra(5000, baseNorte + 50, 100),
    muestra(7500, baseNorte + 75, 50),
    muestra(10000, baseNorte + 100, 0),
  ],
})
const datasetSintetico = {
  formato: hist.FORMATO_HISTORIAL,
  version: hist.VERSION_HISTORIAL,
  generadoEn: '2026-12-22T00:00:00.000Z',
  origen: 'fixture-sintetico',
  advertencias: [...hist.ADVERTENCIAS_HISTORIAL],
  recorridos: [recorrido('local-0001', 0), recorrido('local-0002', 300)],
}

test('8B.3: ensayo CLI de recálculo con OSRM loopback, caché, privacidad y rechazo externo', async () => {
  const peticiones = []
  const servidor = createServer((req, res) => {
    peticiones.push(req.url || '')
    if (req.url.startsWith('/route/v1/driving/')) {
      const crudas = decodeURIComponent(req.url.split('/route/v1/driving/')[1].split('?')[0])
      const coords = crudas.split(';').map(par => par.split(',').map(Number))
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({
        code: 'Ok',
        routes: [{
          distance: 300,
          duration: 30,
          geometry: { type: 'LineString', coordinates: coords },
        }],
      }))
      return
    }
    res.statusCode = 404
    res.end('{}')
  })
  await new Promise(resolve => servidor.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + servidor.address().port
  const dir = await mkdtemp(path.join(tmpdir(), 'chefsy-recalculo-'))
  try {
    const archivo = path.join(dir, 'dataset.json')
    await writeFile(archivo, hist.serializarDatasetHistorial(hist.validarDatasetHistorial(datasetSintetico)), 'utf8')
    const script = fileURLToPath(new URL('../scripts/evaluar-recalculo-inteligente.mjs', import.meta.url))
    const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' }

    const salida = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base, '--json',
    ], { env })
    assert.equal(salida.status, 0, salida.stderr)
    const json = JSON.parse(salida.stdout)
    assert.equal(json.dataset.recorridos, 2)
    assert.equal(json.dataset.puntos, 6)
    assert.equal(json.osrm.baseLoopback, base)
    assert.equal(json.osrm.solicitudesExternas, 0)
    assert.deepEqual(json.estrategias.map(e => e.maxRecalculos), [0, 1, 3, 5])
    const fija = json.estrategias[0]
    assert.equal(fija.puntosIntermedios, 6)
    assert.equal(fija.ajustados, 0)
    assert.equal(fija.descartados, 6)
    assert.equal(fija.recalculadosAplicados, 0)
    assert.ok(fija.sugerenciasRecalculo >= 2)
    assert.equal(fija.solicitudesRed, 2)
    const conUno = json.estrategias[1]
    assert.ok(conUno.recalculadosAplicados >= 2)
    assert.ok(conUno.ajustados >= 2)
    assert.ok(conUno.coberturaPct > 0)
    assert.ok(conUno.solicitudesRed >= 2)
    assert.ok(json.metricasCoordinador.cacheHits >= 6, 'reutiliza geometrías iniciales en caché')
    assert.equal(json.cache, 'compartida')
    const aislada = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base, '--cache=aislada', '--json',
    ], { env })
    assert.equal(aislada.status, 0, aislada.stderr)
    const frio = JSON.parse(aislada.stdout)
    assert.equal(frio.cache, 'aislada')
    assert.equal(frio.metricasCoordinador.cacheHits, 0)
    assert.deepEqual(frio.estrategias.map(e => e.ajustados), json.estrategias.map(e => e.ajustados))
    assert.ok(frio.metricasCoordinador.solicitudesRed > json.metricasCoordinador.solicitudesRed)
    assert.ok(json.metricasCoordinador.geometriasEnCache <= 64)
    assert.equal(json.metricasCoordinador.timeouts, 0)
    assert.equal(json.metricasCoordinador.errores, 0)
    assert.equal(/"lat"\s*:|"lng"\s*:/.test(salida.stdout), false)
    assert.equal(salida.stdout.includes(String(latBase)), false)
    assert.equal(salida.stdout.includes(String(lngBase)), false)

    const mdRun = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base,
    ], { env })
    assert.equal(mdRun.status, 0, mdRun.stderr)
    assert.match(mdRun.stdout, /# Evaluacion experimental 8B\.3/)
    assert.match(mdRun.stdout, /## Comparacion de estrategias/)
    assert.match(mdRun.stdout, /Hasta 5 recalculo\(s\)/)
    assert.equal(mdRun.stdout.includes(String(latBase)), false)
    assert.equal(mdRun.stdout.includes(String(lngBase)), false)

    const mdSalida = path.join(dir, 'recalculo.md')
    const conSalida = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base, '--salida=' + mdSalida,
    ], { env })
    assert.equal(conSalida.status, 0, conSalida.stderr)
    assert.match(await readFile(mdSalida, 'utf8'), /## Notas/)

    const dentroRepo = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base, '--salida=' +
        path.resolve(fileURLToPath(new URL('../', import.meta.url)), 'public', 'recalculo.md'),
    ], { env })
    assert.notEqual(dentroRepo.status, 0)
    assert.match(dentroRepo.stderr, /repositorio|public/i)

    const antesExterno = peticiones.length
    const externo = await correrScript([
      script, '--archivo=' + archivo, '--base=https://router.project-osrm.org', '--json',
    ], { env })
    assert.notEqual(externo.status, 0)
    assert.match(externo.stderr, /loopback|externo/i)
    assert.equal(peticiones.length, antesExterno)

    const fuente = await readFile(script, 'utf8')
    assert.doesNotMatch(fuente, /@supabase\/|createClient|XMLHttpRequest/)
    assert.doesNotMatch(fuente, /router\.project-osrm\.org|routing\.openstreetmap\.de|valhalla/i)
    assert.match(fuente, /redirect: 'error'/)
    assert.match(fuente, /sugerirRecalculo/)
    assert.match(fuente, /crearCoordinadorRecalculo/)
  } finally {
    await new Promise(resolve => servidor.close(resolve))
    await rm(dir, { recursive: true, force: true })
  }
})
