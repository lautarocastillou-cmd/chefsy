import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { execFile } from 'node:child_process'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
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
const val = await import('../lib/validacion-terreno.ts')

const LAT = -28.4628
const LNG = -65.7785
const T0 = Date.UTC(2026, 11, 23, 12, 0, 0)
const puntoNorte = (norte, este = 0) => ({
  lat: LAT + norte / 111_320,
  lng: LNG + este / (111_320 * Math.cos(LAT * Math.PI / 180)),
})
const muestra = (tRel, norte, extra = {}) => ({ t: T0 + tRel, ...puntoNorte(norte), ...extra })

function recorridoRecto({ id, destinoM, duracionMs, intervaloMs = 5000, velocidad = 6, inicioM = 0, etiquetas = ['mediano', 'individual'], precision, extra = {}, oficial = {} }) {
  const muestras = []
  for (let t = 0; t <= duracionMs; t += intervaloMs) {
    const norte = inicioM + Math.min(destinoM - inicioM, (velocidad * t) / 1000)
    muestras.push(muestra(t, norte, precision !== undefined ? { precision } : {}))
  }
  return {
    id,
    observado: true,
    reconstruido: false,
    etiquetas,
    muestras,
    destino: puntoNorte(destinoM),
    enCaminoMs: T0,
    entregadoMs: T0 + duracionMs + 240_000,
    ordenEntrega: 1,
    grupoTrayectoria: 'grupo-' + id.replace(/[^A-Za-z0-9]/g, ''),
    ...extra,
    ...oficial,
  }
}

const escenarioNormal = () => recorridoRecto({
  id: 'local-0001', destinoM: 600, duracionMs: 170_000, intervaloMs: 5000, velocidad: 6,
})

test('9C.3: cobertura compara el tiempo restante con los límites del estimador, sin volver a sumar la ETA', async () => {
  const { crearEstimadorEtaReparto } = await import('../lib/eta-reparto.ts')
  const recorrido = escenarioNormal()
  const resultado = val.evaluarRecorridoValidacion(recorrido)
  const estimador = crearEstimadorEtaReparto({destino: recorrido.destino, ruta: null})
  const esperadas = []
  for (const muestra of recorrido.muestras) {
    const est = estimador.actualizar(muestra)
    const restante = resultado.referencia.reposo15sMs - muestra.t
    if (restante <= 0 || !est.aceptada || est.etaConfirmacionMs === null) continue
    esperadas.push(restante >= est.rangoMinMs && restante <= est.rangoMaxMs)
  }
  assert.ok(esperadas.includes(true) && esperadas.includes(false))
  assert.deepEqual(resultado.observaciones.filter(o => o.tipo === 'confirmacion' && o.horizonteMs === null)
    .map(o => o.cubierto), esperadas)
})

const escenarioAnticipada = () => {
  const muestras = []
  const norteEn = (t) => {
    if (t <= 85_000) return (6 * t) / 1000
    if (t <= 95_000) return 510 + (7.5 * (t - 85_000)) / 1000
    if (t <= 100_000) return 585 + (3 * (t - 100_000)) / 1000
    return 600
  }
  for (let t = 0; t <= 170_000; t += 5000) muestras.push(muestra(t, norteEn(t)))
  return {
    id: 'local-anticipada', observado: true, reconstruido: false, etiquetas: ['mediano', 'individual'],
    muestras, destino: puntoNorte(600), enCaminoMs: T0, entregadoMs: T0 + 300_000,
    ordenEntrega: 1, grupoTrayectoria: 'grupo-anticipada',
  }
}

const escenarioFalsoPositivo = () => ({
  id: 'local-fp', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
  muestras: [
    muestra(0, 65), muestra(5000, 60), muestra(10_000, 55), muestra(15_000, 50), muestra(20_000, 45),
    muestra(25_000, 150), muestra(30_000, 250), muestra(35_000, 350), muestra(40_000, 450),
  ],
  destino: puntoNorte(0),
  enCaminoMs: T0, entregadoMs: T0 + 300_000, ordenEntrega: 1, grupoTrayectoria: 'grupo-fp',
})

const escenarioSemaforo = () => {
  const muestras = []
  for (let t = 0; t <= 310_000; t += 5000) {
    let norte
    if (t <= 185_000) norte = (6 * t) / 1000
    else if (t <= 215_000) norte = 1110
    else norte = 1110 + (6 * (t - 215_000)) / 1000
    muestras.push(muestra(t, norte))
  }
  return {
    id: 'local-semaforo', observado: true, reconstruido: false, etiquetas: ['mediano', 'individual'],
    muestras, destino: puntoNorte(1200), enCaminoMs: T0, entregadoMs: T0 + 500_000,
    ordenEntrega: 1, grupoTrayectoria: 'grupo-semaforo',
  }
}

const escenarioPerdida = () => recorridoRecto({
  id: 'local-perdida', destinoM: 600, duracionMs: 170_000, intervaloMs: 5000, velocidad: 6,
  precision: 90, extra: { grupoTrayectoria: 'grupo-perdida' },
})

test('9C: dos salidas del mismo cadete se ponderan por separado y conservan el mismo split', () => {
  const base = escenarioNormal()
  const recorridos = [0, 1, 5, 4, 3].map(i => ({
    ...base, id: 'local-000' + i, etiquetas: ['mediano', 'simultaneo'],
    enCaminoMs: T0 + i * 100_000, entregadoMs: T0 + (i + 2) * 100_000,
    muestras: base.muestras.map(p => ({ ...p, t: p.t + i * 100_000 })),
  }))
  const resultado = val.evaluarDatasetValidacion({ ...datasetSintetico(), recorridos })
  assert.deepEqual(resultado.recorridos.map(r => r.peso), [0.5, 0.5, 1/3, 1/3, 1/3])
  assert.equal(new Set(resultado.recorridos.map(r => r.split)).size, 1)
})

function datasetSintetico() {
  const normal = escenarioNormal()
  normal.etiquetas = ['mediano', 'simultaneo']
  const normal2 = escenarioNormal()
  normal2.id = 'local-0002'
  normal2.etiquetas = ['mediano', 'simultaneo']
  normal2.grupoTrayectoria = normal.grupoTrayectoria
  const sinDestino = {
    id: 'local-0003', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
    muestras: [muestra(0, 0), muestra(5000, 20), muestra(10_000, 40)],
  }
  const cadenciaRapida = recorridoRecto({
    id: 'local-0004', destinoM: 600, duracionMs: 170_000, intervaloMs: 2500, velocidad: 6,
    extra: { grupoTrayectoria: 'grupo-rapida' },
  })
  const cadenciaLenta = recorridoRecto({
    id: 'local-0005', destinoM: 600, duracionMs: 170_000, intervaloMs: 15_000, velocidad: 6,
    extra: { grupoTrayectoria: 'grupo-lenta' },
  })
  const senalCorta = {
    id: 'local-0006', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
    muestras: [muestra(0, 590), muestra(5000, 600)],
    destino: puntoNorte(600), grupoTrayectoria: 'grupo-corta',
  }
  return {
    formato: hist.FORMATO_HISTORIAL,
    version: hist.VERSION_HISTORIAL_V2,
    generadoEn: '2026-12-23T12:00:00.000Z',
    origen: 'fixture-sintetico',
    advertencias: [...hist.ADVERTENCIAS_HISTORIAL],
    recorridos: [
      normal, normal2, sinDestino, cadenciaRapida, cadenciaLenta,
      escenarioAnticipada(), escenarioFalsoPositivo(), escenarioSemaforo(), escenarioPerdida(), senalCorta,
    ],
  }
}

test('9C.3: referencia retrospectiva independiente separa entrada, parada, reposo y sin parada', () => {
  const destino = puntoNorte(600)
  const normal = escenarioNormal()
  const ref = val.construirReferenciaRetrospectiva(normal.muestras, destino)
  assert.equal(ref.estado, 'disponible')
  assert.equal(ref.disponible, true)
  assert.equal(ref.entradaRadioMs, T0 + 85_000)
  assert.equal(ref.primeraDetencionCompatibleMs, T0 + 100_000)
  assert.equal(ref.reposo15sMs, T0 + 115_000)
  assert.ok((ref.permanenciaFisicaMs ?? 0) >= 15_000)
  assert.ok((ref.distanciaCentroDestinoM ?? 999) < 5)

  const semaforo = escenarioSemaforo()
  const refSemaforo = val.construirReferenciaRetrospectiva(semaforo.muestras, semaforo.destino)
  assert.equal(refSemaforo.estado, 'sin-parada')
  assert.equal(refSemaforo.disponible, false)
  assert.equal(refSemaforo.primeraDetencionCompatibleMs, null)
  assert.equal(refSemaforo.reposo15sMs, null)

  const sinDestino = val.construirReferenciaRetrospectiva(normal.muestras, null)
  assert.equal(sinDestino.estado, 'sin-destino')
  assert.equal(sinDestino.disponible, false)

  const corto = val.construirReferenciaRetrospectiva(normal.muestras.slice(0, 2), destino)
  assert.equal(corto.estado, 'indeterminado')
})

test('9C.3: banco causal evalúa normal, anticipación, falso positivo, llegada perdida y señal insuficiente', () => {
  const normal = val.evaluarRecorridoValidacion(escenarioNormal())
  assert.equal(normal.categoria, 'referencia-disponible')
  assert.ok(normal.llegadaEstimada.confirmada)
  assert.ok(normal.llegadaEstimada.confirmadaEnMs !== null)
  assert.equal(normal.falsosPositivos, 0)
  assert.equal(normal.llegadaPerdida, false)
  assert.equal(normal.entregaAdministrativa.disponible, true)
  assert.ok((normal.entregaAdministrativa.tRelEntregadoMs ?? 0) > 200_000)
  assert.ok(normal.observaciones.length > 0)
  const refNormal = val.resumirObservacionesEta(normal.observaciones.filter(o => o.tipo === 'llegada' && o.horizonteMs === null))
  assert.ok(refNormal.maeMs !== null && refNormal.maeMs >= 0)
  assert.ok(refNormal.medianaMs !== null && refNormal.p90Ms !== null && refNormal.p95Ms !== null)
  const refConfirmacion = val.resumirObservacionesEta(normal.observaciones.filter(o => o.tipo === 'confirmacion' && o.horizonteMs === null))
  assert.ok(refConfirmacion.coberturaPct !== null, 'la cobertura usa el rango de ETA de confirmación')

  const anticipada = val.evaluarRecorridoValidacion(escenarioAnticipada())
  assert.equal(anticipada.categoria, 'referencia-disponible')
  assert.ok(anticipada.llegadaEstimada.confirmada)
  assert.ok(anticipada.confirmacionAnticipada, 'confirma antes de completar 15 s de reposo retrospectivo')
  assert.ok((anticipada.anticipacionMs ?? 0) > 0, 'anticipación positiva = confirma antes del reposo')

  const fp = val.evaluarRecorridoValidacion(escenarioFalsoPositivo())
  assert.equal(fp.categoria, 'sin-parada')
  assert.ok(fp.llegadaEstimada.confirmada)
  assert.equal(fp.falsosPositivos, 1)
  assert.ok(fp.revisionManual.sugerida)

  const perdida = val.evaluarRecorridoValidacion(escenarioPerdida())
  assert.equal(perdida.categoria, 'referencia-disponible')
  assert.equal(perdida.llegadaEstimada.confirmada, false)
  assert.equal(perdida.llegadaPerdida, true)
  assert.ok(perdida.revisionManual.sugerida)

  const corto = val.evaluarRecorridoValidacion({
    id: 'local-corta', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
    muestras: [muestra(0, 590), muestra(5000, 600)], destino: puntoNorte(600),
  })
  assert.equal(corto.categoria, 'senal-insuficiente')
  assert.equal(corto.observaciones.length, 0)
  assert.equal(corto.llegadaEstimada.confirmada, false)
  assert.ok(corto.revisionManual.sugerida)

  const sinDestino = val.evaluarRecorridoValidacion({
    id: 'local-sin-destino', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
    muestras: [muestra(0, 0), muestra(5000, 20), muestra(10_000, 40)],
  })
  assert.equal(sinDestino.categoria, 'sin-destino')
  assert.equal(sinDestino.observaciones.length, 0)
  assert.equal(sinDestino.llegadaEstimada.estadoFinal, 'sin-datos')
})

test('9C.3: dataset sintético separa N/D, horizontes, cadencia, simultáneos y splits sin duplicar peso', () => {
  const dataset = datasetSintetico()
  const resultado = val.evaluarDatasetValidacion(dataset)
  assert.equal(resultado.bloque, '9C.3 banco offline experimental')
  assert.equal(resultado.totalRecorridos, 10)
  assert.equal(resultado.sinDestino, 1)
  assert.equal(resultado.senalInsuficiente, 1)
  assert.equal(resultado.referenciasDisponibles, 6)
  assert.equal(resultado.sinParada, 2)
  assert.equal(resultado.falsosPositivos, 1)
  assert.equal(resultado.llegadasPerdidas, 1)
  assert.ok(resultado.confirmacionesAnticipadas >= 1)
  assert.ok(resultado.confirmacionesReposoCompleto >= 1)
  assert.ok(resultado.revisionManual >= 2)
  assert.ok(resultado.metricas.llegada.n > 0)
  assert.ok(resultado.metricas.confirmacion.n > 0)
  assert.ok(resultado.metricas.llegada.maeMs !== null)

  // Los horizontes se evalúan sólo cuando hay muestras suficientes en la ventana.
  assert.equal(resultado.metricas.horizontes.length, 5)
  assert.deepEqual(resultado.metricas.horizontes.map(h => h.etiqueta), ['10 min', '5 min', '3 min', '2 min', '1 min'])
  const h1 = resultado.metricas.horizontes.find(h => h.etiqueta === '1 min')
  assert.ok(h1.llegada.n > 0, 'hay muestras para el horizonte de 1 minuto')
  const h10 = resultado.metricas.horizontes.find(h => h.etiqueta === '10 min')
  assert.equal(h10.llegada.n, 0, 'sin muestras suficientes a 10 min')

  // Cadencia: 2.5 s y 15 s caen en buckets distintos; los 5 s en 3a6s.
  const bucket25 = resultado.metricas.porCadencia.find(b => b.bucket === 'le-3s')
  const bucket5 = resultado.metricas.porCadencia.find(b => b.bucket === '3a6s')
  const bucket15 = resultado.metricas.porCadencia.find(b => b.bucket === 'mas12s')
  assert.ok(bucket25.confirmacion.n > 0)
  assert.ok(bucket5.confirmacion.n > 0)
  assert.ok(bucket15.confirmacion.n > 0)

  // Tiempo restante: hay muestras tanto con >5 min como con <1 min en la ruta normal.
  assert.ok(resultado.metricas.porTiempoRestante.some(b => b.confirmacion.n > 0))

  // Individual vs simultáneo: dos pedidos simultáneos del mismo grupo pesan 0.5 cada uno.
  const simultaneos = resultado.recorridos.filter(r => r.grupoTrayectoria === 'grupo-local0001')
  assert.equal(simultaneos.length, 2)
  assert.ok(simultaneos.every(r => r.peso === 0.5))
  assert.equal(simultaneos[0].split, simultaneos[1].split, 'el grupo no se parte entre calibración y validación')
  assert.ok(resultado.metricas.simultaneo.confirmacion.pesoTotal > 0)
  assert.ok(resultado.metricas.individual.confirmacion.pesoTotal > 0)
  assert.ok(resultado.metricas.calibracion.confirmacion.pesoTotal + resultado.metricas.validacion.confirmacion.pesoTotal >
    resultado.metricas.simultaneo.confirmacion.pesoTotal)

  // La referencia no usa entregado_at como verdad física: cambiarlo no altera la categoría.
  const copia = JSON.parse(JSON.stringify(dataset))
  for (const r of copia.recorridos) if (r.entregadoMs) r.entregadoMs += 1_800_000
  const resultado2 = val.evaluarDatasetValidacion(copia)
  assert.equal(resultado2.recorridos[0].categoria, resultado.recorridos[0].categoria)
  assert.equal(resultado2.confirmacionesAnticipadas, resultado.confirmacionesAnticipadas)
})

test('9C.3: CLI offline entrega JSON/markdown sin coordenadas y mantiene ETA N/D sin destino', async () => {
  const script = fileURLToPath(new URL('../scripts/evaluar-validacion-terreno.mjs', import.meta.url))
  const dir = await mkdtemp(path.join(tmpdir(), 'chefsy-validacion-'))
  try {
    const archivoV2 = path.join(dir, 'recorridos-2026-12-23-001.json')
    await writeFile(archivoV2, hist.serializarDatasetHistorial(datasetSintetico()), 'utf8')
    const correr = (args) => new Promise((resolve) => {
      execFile(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' } }, (error, stdout, stderr) => {
        resolve({ status: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout, stderr })
      })
    })
    const json = await correr([`--archivo=${archivoV2}`, '--json'])
    assert.equal(json.status, 0, json.stderr)
    const reporte = JSON.parse(json.stdout)
    assert.equal(reporte.bloque, '9C.3 banco offline experimental')
    assert.equal(reporte.meta.version, 2)
    assert.equal(reporte.totalRecorridos, 10)
    assert.equal(reporte.sinDestino, 1)
    assert.equal(reporte.falsosPositivos, 1)
    assert.equal(reporte.llegadasPerdidas, 1)
    assert.equal(reporte.metricas.horizontes.length, 5)
    assert.equal(json.stdout.includes(String(LAT)), false, 'sin coordenadas en JSON')
    assert.doesNotMatch(json.stdout, /"lat"|"lng"/)

    const md = await correr([`--archivo=${archivoV2}`])
    assert.equal(md.status, 0, md.stderr)
    assert.match(md.stdout, /Evaluación experimental 9C\.3/)
    assert.match(md.stdout, /Referencia retrospectiva independiente y aproximada/)
    assert.match(md.stdout, /## Horizontes/)
    assert.match(md.stdout, /Las muestras no son viajes independientes/)
    assert.doesNotMatch(md.stdout, /min 60 s/)
    assert.match(md.stdout, /Según cadencia GPS/)
    assert.match(md.stdout, /Individual vs simultáneo/)
    assert.match(md.stdout, /calibración \/ validación/)
    assert.match(md.stdout, /Detalle por recorrido/)
    assert.equal(md.stdout.includes(String(LAT)), false, 'sin coordenadas en markdown')

    // v1 sin destinos: ETA N/D explícito y ninguna métrica inventada.
    const v1 = hist.prepararDatasetDesdeFilasPedidos([{
      ruta_historial: [{ t: T0, ...puntoNorte(0) }, { t: T0 + 5000, ...puntoNorte(30) }, { t: T0 + 10_000, ...puntoNorte(60) }],
    }], { origen: 'archivo-local' }).dataset
    const archivoV1 = path.join(dir, 'recorridos-2026-12-22-001.json')
    await writeFile(archivoV1, hist.serializarDatasetHistorial(v1), 'utf8')
    const jsonV1 = await correr([`--archivo=${archivoV1}`, '--json'])
    assert.equal(jsonV1.status, 0, jsonV1.stderr)
    const reporteV1 = JSON.parse(jsonV1.stdout)
    assert.equal(reporteV1.sinDestino, 1)
    assert.equal(reporteV1.metricas.llegada.n, 0)
    assert.equal(reporteV1.metricas.llegada.maeMs, null)
    const mdV1 = await correr([`--archivo=${archivoV1}`])
    assert.equal(mdV1.status, 0, mdV1.stderr)
    assert.match(mdV1.stdout, /ETA N\/D/)
    assert.match(mdV1.stdout, /No se usa el último GPS como destino ni entregado_at para calibrar/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
