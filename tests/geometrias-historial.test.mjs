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
const geom = await import('../lib/geometrias-historial.ts')

const correrScript = (args, opciones = {}) => new Promise((resolve) => {
  execFile(process.execPath, args, { encoding: 'utf8', ...opciones }, (error, stdout, stderr) => {
    const status = error ? (typeof error.code === 'number' ? error.code : 1) : 0
    resolve({ status, stdout: String(stdout || ''), stderr: String(stderr || '') })
  })
})

const T0 = Date.UTC(2026, 11, 20, 12, 0, 0)
const latBase = -28.4628
const lngBase = -65.7785
const muestra = (relMs, norte) => ({
  t: T0 + relMs,
  lat: latBase + norte / 111_320,
  lng: lngBase,
})
const datasetSintetico = {
  formato: hist.FORMATO_HISTORIAL,
  version: hist.VERSION_HISTORIAL,
  generadoEn: '2026-12-22T00:00:00.000Z',
  origen: 'fixture-sintetico',
  advertencias: [...hist.ADVERTENCIAS_HISTORIAL],
  recorridos: [
    { id: 'local-0001', observado: true, reconstruido: false, etiquetas: ['corto'], muestras: [muestra(0, 0), muestra(2500, 25), muestra(5000, 50)] },
    { id: 'local-0002', observado: true, reconstruido: false, etiquetas: ['corto'], muestras: [muestra(0, 100), muestra(2500, 125), muestra(5000, 150)] },
  ],
}

test('8B.2: formato privado de geometrías valida estructura y no expone coordenadas en errores', () => {
  const documento = {
    formato: geom.FORMATO_GEOMETRIAS_HISTORIAL,
    version: geom.VERSION_GEOMETRIAS_HISTORIAL,
    origen: 'osrm-local-route-inicial',
    recorridos: [
      { id: 'local-0001', puntos: [[latBase, lngBase], [latBase + 0.001, lngBase]] },
    ],
  }
  const texto = geom.serializarGeometriasHistorial(documento)
  const parseado = geom.parsearGeometriasHistorial(texto)
  assert.equal(parseado.recorridos.length, 1)
  assert.equal(parseado.recorridos[0].id, 'local-0001')
  const indice = geom.indexarGeometriasHistorial(parseado)
  assert.deepEqual(indice['local-0001'], documento.recorridos[0].puntos)

  const casosInvalidos = [
    ['formato', JSON.stringify({ ...documento, formato: 'otro' })],
    ['version', JSON.stringify({ ...documento, version: 99 })],
    ['sin recorridos', JSON.stringify({ ...documento, recorridos: 'x' })],
    ['duplicado', JSON.stringify({ ...documento, recorridos: [documento.recorridos[0], documento.recorridos[0]] })],
    ['corto', JSON.stringify({ ...documento, recorridos: [{ id: 'local-0001', puntos: [[latBase, lngBase]] }] })],
    ['fuera de rango', JSON.stringify({ ...documento, recorridos: [{ id: 'local-0001', puntos: [[999, lngBase], [latBase, lngBase]] }] })],
  ]
  for (const [nombre, textoInvalido] of casosInvalidos) {
    assert.throws(() => geom.parsearGeometriasHistorial(textoInvalido), undefined, nombre)
    try {
      geom.parsearGeometriasHistorial(textoInvalido)
    } catch (error) {
      assert.equal(String(error.message).includes(String(latBase)), false, 'sin coordenadas en error: ' + nombre)
      assert.equal(String(error.message).includes(String(lngBase)), false, 'sin coordenadas en error: ' + nombre)
    }
  }
})

test('8B.2: script local prepara geometrías privadas con OSRM loopback y bloquea redirecciones', async () => {
  const peticiones = []
  let redirigir = false
  const servidor = createServer((req, res) => {
    peticiones.push(req.url || '')
    if (redirigir && req.url !== '/destino') {
      res.writeHead(307, { Location: '/destino' })
      res.end()
      return
    }
    if (req.url.startsWith('/route/v1/driving/')) {
      const crudas = decodeURIComponent(req.url.split('/route/v1/driving/')[1].split('?')[0])
      const coords = crudas.split(';').map(par => par.split(',').map(Number))
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({
        code: 'Ok',
        routes: [{
          distance: 100,
          duration: 10,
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
  const dir = await mkdtemp(path.join(tmpdir(), 'chefsy-geometrias-'))
  try {
    const archivo = path.join(dir, 'dataset.json')
    const texto = hist.serializarDatasetHistorial(hist.validarDatasetHistorial(datasetSintetico))
    await writeFile(archivo, texto, 'utf8')
    const script = fileURLToPath(new URL('../scripts/preparar-geometrias-historicas.mjs', import.meta.url))
    const salida = path.join(dir, 'geometrias.json')
    const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' }

    const ejecucion = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base, '--salida=' + salida,
    ], { env })
    assert.equal(ejecucion.status, 0, ejecucion.stderr)
    assert.match(ejecucion.stdout, /Geometrías históricas escritas/)
    assert.equal(ejecucion.stdout.includes(String(latBase)), false)
    assert.equal(ejecucion.stdout.includes(String(lngBase)), false)
    const contenido = await readFile(salida, 'utf8')
    const documento = geom.parsearGeometriasHistorial(contenido)
    assert.ok(documento.recorridos.every(r => r.calendario))
    assert.doesNotThrow(() => geom.indexarGeometriasHistorial(documento, datasetSintetico))
    const otro = structuredClone(datasetSintetico)
    otro.recorridos[0].muestras[1].t += 500
    assert.throws(() => geom.indexarGeometriasHistorial(documento, otro), /no corresponden/)
    assert.equal(documento.recorridos.length, 2)
    assert.deepEqual(documento.recorridos.map(r => r.id), ['local-0001', 'local-0002'])
    assert.ok(documento.recorridos.every(r => r.puntos.length === 2))
    assert.equal(peticiones.length, 2)

    const externo = await correrScript([
      script, '--archivo=' + archivo, '--base=https://router.project-osrm.org', '--salida=' + path.join(dir, 'x.json'),
    ], { env })
    assert.notEqual(externo.status, 0)
    assert.match(externo.stderr, /loopback|externo/i)

    const dentroRepo = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base, '--salida=' +
        path.resolve(fileURLToPath(new URL('../', import.meta.url)), 'public', 'geometrias.json'),
    ], { env })
    assert.notEqual(dentroRepo.status, 0)
    assert.match(dentroRepo.stderr, /repositorio|public/i)

    peticiones.length = 0
    redirigir = true
    const redireccion = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base, '--salida=' + path.join(dir, 'redir.json'),
    ], { env })
    assert.notEqual(redireccion.status, 0)
    assert.ok(peticiones.length > 0)
    assert.ok(!peticiones.includes('/destino'), 'no sigue redirecciones HTTP')

    const fuente = await readFile(script, 'utf8')
    assert.doesNotMatch(fuente, /@supabase\/|createClient|XMLHttpRequest/)
    assert.doesNotMatch(fuente, /router\.project-osrm\.org|routing\.openstreetmap\.de|valhalla/i)
    assert.match(fuente, /redirect: 'error'/)
    assert.match(fuente, /127\.0\.0\.1/)
    assert.match(fuente, /flag: 'wx'/)
  } finally {
    await new Promise(resolve => servidor.close(resolve))
    await rm(dir, { recursive: true, force: true })
  }
})
