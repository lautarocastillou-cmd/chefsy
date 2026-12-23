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
const geo = await import('../lib/geometrias-recalculo.ts')
const replay = await import('../lib/reproduccion-estrategias-historial.ts')
const { firmaCalendarioHistorial } = await import('../lib/reproductor-historial.ts')

const correrScript = (args, opciones = {}) => new Promise((resolve) => {
  execFile(process.execPath, args, { encoding: 'utf8', ...opciones }, (error, stdout, stderr) => {
    const status = error ? (typeof error.code === 'number' ? error.code : 1) : 0
    resolve({ status, stdout: String(stdout || ''), stderr: String(stderr || '') })
  })
})

const T0 = Date.UTC(2026, 11, 20, 12, 0, 0)
const latBase = -28.4628
const lngBase = -65.7785
const p = (norte, este = 0) => [
  latBase + norte / 111_320,
  lngBase + este / (111_320 * Math.cos(latBase * Math.PI / 180)),
]
const muestra = (relMs, norte, este = 0) => ({ t: T0 + relMs, ...{ lat: p(norte, este)[0], lng: p(norte, este)[1] } })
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
const dataset = {
  formato: hist.FORMATO_HISTORIAL,
  version: hist.VERSION_HISTORIAL,
  generadoEn: '2026-12-22T00:00:00.000Z',
  origen: 'fixture-sintetico',
  advertencias: [...hist.ADVERTENCIAS_HISTORIAL],
  recorridos: [recorrido('local-0001', 0), recorrido('local-0002', 300)],
}

function documentoValido() {
  return {
    formato: geo.FORMATO_GEOMETRIAS_RECALCULO,
    version: geo.VERSION_GEOMETRIAS_RECALCULO,
    latenciaSimuladaMs: 500,
    recorridos: [{
      id: 'local-0001',
      calendario: firmaCalendarioHistorial(dataset.recorridos[0].muestras),
      estrategias: [{
        id: 'fija',
        maxRecalculos: 0,
        eventos: [{
          tSolicitudRelMs: 0, tActivacionRelMs: 0, tipo: 'inicial', estado: 'ok',
          puntos: [p(0), p(200)],
        }],
      }, {
        id: 'tres',
        maxRecalculos: 3,
        eventos: [
          { tSolicitudRelMs: 0, tActivacionRelMs: 0, tipo: 'inicial', estado: 'ok', puntos: [p(0), p(200)] },
          { tSolicitudRelMs: 4500, tActivacionRelMs: 5000, tipo: 'recalculo', estado: 'ok', puntos: [p(40, 100), p(200)] },
          { tSolicitudRelMs: 6000, tActivacionRelMs: 6500, tipo: 'recalculo', estado: 'fallback', puntos: [] },
        ],
      }],
    }],
  }
}

test('8B cierre: formato de estrategias valida calendario, eventos y correspondencia', () => {
  const doc = geo.parsearGeometriasRecalculo(geo.serializarGeometriasRecalculo(documentoValido()))
  assert.equal(doc.recorridos.length, 1)
  assert.equal(doc.recorridos[0].estrategias.length, 2)
  const indice = geo.indexarEstrategiasRecalculo(doc, dataset)
  assert.equal(indice['local-0001'].length, 2)
  assert.equal(indice['local-0001'][1].eventos.length, 3)

  const otroHistorial = structuredClone(dataset)
  otroHistorial.recorridos[0].muestras[1].t += 500
  assert.throws(() => geo.indexarEstrategiasRecalculo(doc, otroHistorial), /no corresponden/)
  const sinCalendario = structuredClone(documentoValido())
  delete sinCalendario.recorridos[0].calendario
  assert.doesNotThrow(() => geo.indexarEstrategiasRecalculo(geo.parsearGeometriasRecalculo(JSON.stringify(sinCalendario)), dataset))

  const invalidos = []
  const malFormato = documentoValido(); malFormato.formato = 'otro'; invalidos.push(malFormato)
  const duplicado = documentoValido(); duplicado.recorridos[0].estrategias.push(duplicado.recorridos[0].estrategias[0]); invalidos.push(duplicado)
  const orden = documentoValido(); orden.recorridos[0].estrategias[1].eventos[2].tActivacionRelMs = 4000; invalidos.push(orden)
  const inicialTarde = documentoValido(); inicialTarde.recorridos[0].estrategias[0].eventos[0].tActivacionRelMs = 100; invalidos.push(inicialTarde)
  const afinidad = documentoValido(); afinidad.recorridos[0].estrategias[1].eventos[1].tActivacionRelMs = 4000; invalidos.push(afinidad)
  const calendario = documentoValido(); calendario.recorridos[0].calendario = 'mal'; invalidos.push(calendario)
  for (const invalido of invalidos) {
    assert.throws(() => geo.parsearGeometriasRecalculo(JSON.stringify(invalido)))
  }
})

test('8B cierre: reproducción causal aplica geometría sólo tras su activación y fallback conserva GPS', () => {
  const doc = geo.parsearGeometriasRecalculo(JSON.stringify(documentoValido()))
  const estrategia = doc.recorridos[0].estrategias[1]
  const resultado = replay.reproducirEstrategiaHistorial(dataset.recorridos[0].muestras, estrategia)
  assert.equal(resultado.puntos.length, 5)
  assert.equal(resultado.metricas.eventosRecalculo, 2)
  assert.equal(resultado.metricas.solicitudesAcumuladas, 3)
  assert.equal(resultado.metricas.fallbacks, 1)
  assert.equal(resultado.metricas.estadoFallback, true)
  assert.equal(resultado.metricas.presupuestoRestante, 1)
  assert.ok(resultado.metricas.tiempoCalculoMs >= 0)
  assert.ok(resultado.motorCalibrado.cuadros.length > 1)

  // Antes de 5000 ms no puede aplicarse la segunda geometría.
  const puntoTemprano = replay.posicionEstrategiaEnTiempo(resultado, 4999)
  assert.equal(puntoTemprano.tActivacionVigenteRelMs, 0)
  const puntoActivo = replay.posicionEstrategiaEnTiempo(resultado, 5000)
  assert.equal(puntoActivo.tActivacionVigenteRelMs, 5000)
  assert.equal(replay.geometriaVigenteEnTiempo(estrategia.eventos, 5100).tActivacionRelMs, 5000)
  assert.equal(replay.geometriaVigenteEnTiempo(estrategia.eventos, 7000).tActivacionRelMs, 5000)
  assert.equal(replay.eventoVigenteEnTiempo(estrategia.eventos, 7000).estado, 'fallback')

  // Causalidad: el prefijo de muestras no cambia por conocer muestras futuras.
  const prefijo = replay.reproducirEstrategiaHistorial(dataset.recorridos[0].muestras.slice(0, 3), estrategia)
  assert.deepEqual(prefijo.puntos, resultado.puntos.slice(0, 3))
  // En fallback se conserva el GPS original.
  assert.equal(resultado.puntos[4].motivo, 'fallback')
  assert.deepEqual(resultado.puntos[4].ajustado, resultado.puntos[4].original)
})

test('8B cierre: CLI prepara estrategias privadas por estrategia con activación y bloquea externos', async () => {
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
        routes: [{ distance: 300, duration: 30, geometry: { type: 'LineString', coordinates: coords } }],
      }))
      return
    }
    res.statusCode = 404
    res.end('{}')
  })
  await new Promise(resolve => servidor.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + servidor.address().port
  const dir = await mkdtemp(path.join(tmpdir(), 'chefsy-estrategias-'))
  try {
    const archivo = path.join(dir, 'dataset.json')
    await writeFile(archivo, hist.serializarDatasetHistorial(hist.validarDatasetHistorial(dataset)), 'utf8')
    const script = fileURLToPath(new URL('../scripts/preparar-geometrias-recalculo.mjs', import.meta.url))
    const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' }
    const salida = path.join(dir, 'estrategias.json')
    const ejecucion = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base, '--salida=' + salida, '--latencia=500',
    ], { env })
    assert.equal(ejecucion.status, 0, ejecucion.stderr)
    assert.match(ejecucion.stdout, /Estrategias de recalculo escritas/)
    assert.equal(ejecucion.stdout.includes(String(latBase)), false)
    assert.equal(ejecucion.stdout.includes(String(lngBase)), false)
    const documento = geo.parsearGeometriasRecalculo(await readFile(salida, 'utf8'))
    assert.equal(documento.recorridos.length, 2)
    assert.equal(documento.latenciaSimuladaMs, 500)
    assert.ok(documento.recorridos.every(r => r.calendario))
    for (const r of documento.recorridos) {
      assert.deepEqual(r.estrategias.map(e => e.id), ['fija', 'uno', 'tres', 'cinco'])
      for (const est of r.estrategias) {
        assert.ok(est.eventos.length >= 1)
        assert.equal(est.eventos[0].tipo, 'inicial')
        assert.equal(est.eventos[0].tActivacionRelMs, 0)
        for (const ev of est.eventos) {
          assert.ok(ev.tActivacionRelMs >= ev.tSolicitudRelMs)
          if (ev.estado === 'ok') assert.ok(ev.puntos.length >= 2)
        }
      }
    }
    // La estrategia fija no solicita recálculos; las demás pueden solicitarlos.
    assert.equal(documento.recorridos[0].estrategias[0].eventos.length, 1)
    const idx = geo.indexarEstrategiasRecalculo(documento, dataset)
    for (const est of idx['local-0001']) {
      const rep = replay.reproducirEstrategiaHistorial(dataset.recorridos[0].muestras, est)
      assert.ok(Number.isFinite(rep.metricas.coberturaPct))
    }
    assert.ok(peticiones.length >= 8)
    assert.ok(peticiones.every(u => u.startsWith('/route/v1/driving/')))

    const antesExterno = peticiones.length
    const externo = await correrScript([
      script, '--archivo=' + archivo, '--base=https://router.project-osrm.org', '--salida=' + path.join(dir, 'x.json'),
    ], { env })
    assert.notEqual(externo.status, 0)
    assert.match(externo.stderr, /loopback|externo/i)
    assert.equal(peticiones.length, antesExterno)

    const dentroRepo = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base, '--salida=' +
        path.resolve(fileURLToPath(new URL('../', import.meta.url)), 'public', 'estrategias.json'),
    ], { env })
    assert.notEqual(dentroRepo.status, 0)
    assert.match(dentroRepo.stderr, /repositorio|public/i)

    peticiones.length = 0
    redirigir = true
    const redir = await correrScript([
      script, '--archivo=' + archivo, '--base=' + base, '--salida=' + path.join(dir, 'redir.json'),
    ], { env })
    assert.notEqual(redir.status, 0)
    assert.ok(peticiones.length > 0)
    assert.ok(!peticiones.includes('/destino'))

    const fuente = await readFile(script, 'utf8')
    assert.doesNotMatch(fuente, /@supabase\/|createClient|XMLHttpRequest/)
    assert.doesNotMatch(fuente, /router\.project-osrm\.org|routing\.openstreetmap\.de|valhalla/i)
    assert.match(fuente, /redirect: 'error'/)
    assert.match(fuente, /crearCoordinadorRecalculo/)
    assert.match(fuente, /crearAjusteCalles/)
    assert.match(fuente, /flag: 'wx'/)
  } finally {
    await new Promise(resolve => servidor.close(resolve))
    await rm(dir, { recursive: true, force: true })
  }
})