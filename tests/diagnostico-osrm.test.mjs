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

const T0 = Date.UTC(2026, 11, 20, 12, 0, 0)
const latBase = -28.4628
const lngBase = -65.7785
const punto = (norte) => ({ lat: latBase + norte / 111_320, lng: lngBase })
const muestra = (relMs, norte) => ({ t: T0 + relMs, ...punto(norte) })
const recorrido = (id, muestras) => ({
  id, observado: true, reconstruido: false, etiquetas: ['corto'], muestras,
})

function datasetSintetico() {
  return {
    formato: hist.FORMATO_HISTORIAL,
    version: hist.VERSION_HISTORIAL,
    generadoEn: '2026-12-22T00:00:00.000Z',
    origen: 'fixture-sintetico',
    advertencias: [...hist.ADVERTENCIAS_HISTORIAL],
    recorridos: [
      recorrido('local-0001', [muestra(0, 0), muestra(2500, 25), muestra(5000, 50)]),
      recorrido('local-0002', [muestra(0, 100), muestra(2500, 125), muestra(5000, 150)]),
    ],
  }
}

const correrScript = (args, opciones = {}) => new Promise((resolve) => {
  execFile(process.execPath, args, { encoding: 'utf8', ...opciones }, (error, stdout, stderr) => {
    const status = error ? (typeof error.code === 'number' ? error.code : 1) : 0
    resolve({ status, stdout: String(stdout || ''), stderr: String(stderr || '') })
  })
})

test('8A: diagnóstico OSRM local con mock loopback, privacidad y rechazo de servidor externo', async () => {
  const peticiones = []
  let redirigir = false
  const servidor = createServer((req, res) => {
    peticiones.push(req.url || '')
    if (redirigir && req.url !== '/destino') {
      res.writeHead(307, { Location: '/destino' })
      res.end()
      return
    }
    res.setHeader('Content-Type', 'application/json')
    if (req.url.startsWith('/route/v1/')) {
      res.end(JSON.stringify({ code: 'Ok', routes: [{ distance: 100, duration: 10 }] }))
      return
    }
    if (req.url.startsWith('/table/v1/')) {
      res.end(JSON.stringify({ code: 'Ok', distances: [[0, 100], [100, 0]], durations: [[0, 10], [10, 0]] }))
      return
    }
    if (req.url.startsWith('/match/v1/driving/')) {
      const crudas = decodeURIComponent(req.url.split('/match/v1/driving/')[1].split('?')[0])
      const coords = crudas.split(';').map(par => par.split(',').map(Number))
      res.end(JSON.stringify({
        code: 'Ok',
        tracepoints: coords.map((_, i) => ({ matchings_index: 0, waypoint_index: i, alternatives_count: 0 })),
        matchings: [{
          distance: 100,
          duration: 10,
          confidence: 0.9,
          geometry: { type: 'LineString', coordinates: coords },
        }],
      }))
      return
    }
    res.statusCode = 404
    res.end(JSON.stringify({ code: 'NoRoute' }))
  })
  await new Promise(resolve => servidor.listen(0, '127.0.0.1', resolve))
  const puerto = servidor.address().port
  const base = 'http://127.0.0.1:' + puerto

  const dir = await mkdtemp(path.join(tmpdir(), 'chefsy-osrm-'))
  try {
    const archivo = path.join(dir, 'dataset.json')
    const texto = hist.serializarDatasetHistorial(hist.validarDatasetHistorial(datasetSintetico()))
    await writeFile(archivo, texto, 'utf8')
    const script = fileURLToPath(new URL('../scripts/diagnosticar-osrm-local.mjs', import.meta.url))
    const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' }

    const jsonRun = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base, '--json',
    ], { env })
    assert.equal(jsonRun.status, 0, jsonRun.stderr)
    const jsonTexto = jsonRun.stdout
    const json = JSON.parse(jsonTexto)
    assert.equal(json.dataset.recorridos, 2)
    assert.equal(json.dataset.muestras, 6)
    assert.equal(json.osrm.baseLoopback, base)
    assert.equal(json.osrm.smoke.route.ok, true)
    assert.equal(json.osrm.smoke.table.ok, true)
    assert.equal(json.osrm.smoke.match.ok, true)
    assert.equal(json.resumen.puntos, 6)
    assert.equal(json.resumen.puntosAjustados, 6)
    assert.equal(json.resumen.puntosDescartados, 0)
    assert.equal(json.resumen.coberturaPct, 100)
    assert.ok(Math.abs(json.resumen.lateralMedianaM) < 0.5)
    assert.ok(Math.abs(json.resumen.lateralP95M) < 0.5)
    assert.ok(Math.abs(json.resumen.correccionMaximaM) < 0.5)
    assert.equal(json.resumen.tramos, 2)
    assert.equal(json.resumen.segmentosDiscontinuos, 0)
    assert.equal(json.resumen.confianzaMedia, 0.9)
    assert.equal(json.resumen.confianzaMinima, 0.9)
    assert.equal(json.resumen.solicitudesMatch, 2)
    assert.equal(json.resumen.solicitudesDiagnostico, 5)
    assert.equal(json.resumen.errores.length, 0)
    assert.equal(json.rutas.length, 2)
    assert.equal(json.metodo.soloGeometria, true)
    assert.equal(json.metodo.motorVisualNoModificado, true)
    assert.equal('laterales' in json.rutas[0], false)
    assert.equal(/"lat"\s*:|"lng"\s*:/.test(jsonTexto), false)
    assert.equal(jsonTexto.includes(String(latBase)), false)
    assert.equal(jsonTexto.includes(String(lngBase)), false)
    assert.equal(peticiones.length, 5)
    assert.ok(peticiones.every(u => u.startsWith('/route/v1/') || u.startsWith('/table/v1/') || u.startsWith('/match/v1/')))

    peticiones.length = 0
    const mdRun = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base,
    ], { env })
    assert.equal(mdRun.status, 0, mdRun.stderr)
    const md = mdRun.stdout
    assert.match(md, /# Diagnóstico OSRM local — Bloque 8A/)
    assert.match(md, /Pruebas de servicios: route OK · table OK · match OK/)
    assert.match(md, /## Resumen agregado/)
    assert.match(md, /## Detalle por recorrido/)
    assert.match(md, /100\.0%/)
    assert.equal(md.includes(String(latBase)), false)
    assert.equal(md.includes(String(lngBase)), false)
    assert.equal(md.includes(dir), false)

    const salida = path.join(dir, 'osrm.md')
    const salidaRun = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base, '--salida=' + salida,
    ], { env })
    assert.equal(salidaRun.status, 0, salidaRun.stderr)
    assert.match(salidaRun.stdout, /Diagnóstico OSRM escrito/)
    assert.match(await readFile(salida, 'utf8'), /# Diagnóstico OSRM local/)

    const dentroRepo = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base, '--salida=' +
        path.resolve(fileURLToPath(new URL('../', import.meta.url)), 'public', 'osrm.md'),
    ], { env })
    assert.notEqual(dentroRepo.status, 0)
    assert.match(dentroRepo.stderr, /repositorio|public/i)

    peticiones.length = 0
    const externo = await correrScript([
      script, '--archivo=' + archivo, '--base=https://router.project-osrm.org',
    ], { env })
    assert.notEqual(externo.status, 0)
    assert.match(externo.stderr, /loopback|externo/i)
    assert.equal(peticiones.length, 0, 'rechaza servidor externo antes de cualquier solicitud')
    redirigir = true
    const redireccion = await correrScript([script, '--archivo=' + archivo, '--base=' + base], { env })
    assert.notEqual(redireccion.status, 0)
    assert.ok(peticiones.length > 0)
    assert.ok(!peticiones.includes('/destino'), 'el diagnóstico no sigue redirecciones')

    const fuente = await readFile(script, 'utf8')
    assert.doesNotMatch(fuente, /@supabase\/|createClient|XMLHttpRequest/)
    assert.doesNotMatch(fuente, /router\.project-osrm\.org|routing\.openstreetmap\.de|valhalla/i)
    assert.match(fuente, /127\.0\.0\.1/)
    assert.match(fuente, /\/match\/v1\/driving\//)
    assert.match(fuente, /\/route\/v1\/driving\//)
    assert.match(fuente, /\/table\/v1\/driving\//)
  } finally {
    await new Promise(resolve => servidor.close(resolve))
    await rm(dir, { recursive: true, force: true })
  }
})
