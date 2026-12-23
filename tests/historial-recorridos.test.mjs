import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, writeFile, rm } from 'node:fs/promises'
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

const modulo = await import('../lib/historial-recorridos.ts')
const {
  FORMATO_HISTORIAL,
  VERSION_HISTORIAL,
  VERSION_HISTORIAL_V2,
  ADVERTENCIAS_HISTORIAL,
  normalizarTimestamp,
  normalizarCoordenada,
  normalizarMuestrasHistorial,
  resumirRecorrido,
  clasificarRecorrido,
  prepararDatasetDesdeFilasPedidos,
  validarDatasetHistorial,
  parsearDatasetHistorial,
  serializarDatasetHistorial,
  tamanoJsonBytes,
} = modulo

const T0 = Date.UTC(2026, 11, 20, 12, 0, 0)
const latBase = -28.4628
const lngBase = -65.7785
const punto = (metrosNorte, metrosEste = 0) => ({
  lat: latBase + metrosNorte / 111_320,
  lng: lngBase + metrosEste / (111_320 * Math.cos(latBase * Math.PI / 180)),
})

test('7A: normalización de timestamps y coordenadas', () => {
  assert.equal(normalizarTimestamp('2026-12-20T12:00:00.000Z'), T0)
  assert.equal(normalizarTimestamp(T0), T0)
  assert.equal(normalizarTimestamp(T0 / 1000), T0)
  assert.equal(normalizarTimestamp(String(T0)), T0)
  assert.equal(normalizarTimestamp(''), null)
  assert.equal(normalizarTimestamp('no-es-fecha'), null)
  assert.equal(normalizarTimestamp(null), null)
  assert.equal(normalizarTimestamp(42), null)
  assert.equal(normalizarTimestamp(Date.UTC(1999, 0, 1)), null)

  assert.deepEqual(normalizarCoordenada({ lat: -28.46, lng: -65.78 }), { lat: -28.46, lng: -65.78 })
  assert.deepEqual(normalizarCoordenada({ latitud: '-28.46', longitud: '-65.78' }), { lat: -28.46, lng: -65.78 })
  assert.deepEqual(normalizarCoordenada([-28.46, -65.78]), { lat: -28.46, lng: -65.78 })
  assert.equal(normalizarCoordenada({ lat: 0, lng: 0 }), null)
  assert.equal(normalizarCoordenada({ lat: 95, lng: -65 }), null)
  assert.equal(normalizarCoordenada({ lat: -28, lng: 181 }), null)
  assert.equal(normalizarCoordenada({ lat: NaN, lng: -65 }), null)
  assert.equal(normalizarCoordenada(null), null)
})

test('7A: normaliza muestras desordenadas, duplicados, conflictos y puntos inválidos preservando huecos', () => {
  const crudas = [
    { t: T0 + 20_000, ...punto(200), timestamp: undefined },
    { t: new Date(T0 + 5_000).toISOString(), ...punto(50), precision: 12 },
    { t: T0 + 5_000, ...punto(50), precision: 12 },
    { t: T0 + 5_000, ...punto(999) },
    { t: T0 + 10_000, lat: NaN, lng: -65 },
    { lat: -28, lng: -65 },
    { t: T0 + 10_000, lat: 0, lng: 0 },
  ]
  const r = normalizarMuestrasHistorial(crudas)
  assert.equal(r.muestras.length, 2)
  assert.equal(r.duplicadas, 1)
  assert.equal(r.conflictosTimestamp, 1)
  assert.equal(r.rechazadas, 3)
  assert.ok(r.reordenadas >= 1)
  assert.deepEqual(r.muestras.map(m => m.t), [T0 + 5_000, T0 + 20_000])
  assert.equal(r.muestras[0].precision, 12)
  assert.equal('precision' in r.muestras[1], false, 'no inventa precisión ausente')
  assert.equal(r.muestras[1].t - r.muestras[0].t, 15_000, 'el hueco temporal real se preserva')
})

test('7A: métricas observadas, huecos y etiquetas del recorrido', () => {
  const muestras = [
    { t: T0, ...punto(0) },
    { t: T0 + 2_500, ...punto(25) },
    { t: T0 + 5_000, ...punto(50) },
    { t: T0 + 5_000 + 16_000, ...punto(210) },
    { t: T0 + 5_000 + 16_000 + 61_000, ...punto(210) },
  ]
  const r = resumirRecorrido(muestras)
  assert.equal(r.puntos, 5)
  assert.equal(r.duracionMs, 5_000 + 16_000 + 61_000)
  assert.equal(r.intervaloMedianoMs, 9_250)
  assert.ok(r.intervaloP95Ms >= 5_000)
  assert.equal(r.huecosMas10s, 2)
  assert.equal(r.huecosMas15s, 2)
  assert.equal(r.huecosMas30s, 1)
  assert.equal(r.huecosMas60s, 1)
  assert.equal(r.tienePrecision, false)
  assert.ok(r.distanciaM > 200)
  const etiquetas = clasificarRecorrido(muestras)
  assert.ok(etiquetas.includes('corto'))
  assert.ok(etiquetas.includes('con-interrupciones'))
  assert.ok(etiquetas.includes('detenido-prolongado'))
})

test('7A: prepara dataset desde filas de pedidos sin PII y con etiquetas de simultaneidad', () => {
  const filas = [
    {
      id: 'PEDIDO-SECRETO-1', cadete_id: 'CADETE-SECRETO-0', cliente: 'Ana Pérez',
      telefono: '3834225445', direccion: 'Calle Falsa 123', total: 9500,
      en_camino_at: new Date(T0).toISOString(), entregado_at: new Date(T0 + 30_000).toISOString(),
      ruta_historial: [
        { t: T0, ...punto(0) },
        { t: T0 + 10_000, ...punto(40) },
        { t: T0 + 25_000, ...punto(120) },
      ],
    },
    {
      id: 'PEDIDO-SECRETO-2', cadete_id: 'CADETE-SECRETO-A', cliente: 'Beto',
      telefono: '3834000000', direccion: 'Otra 456', total: 12000,
      en_camino_at: new Date(T0 + 10_000).toISOString(), entregado_at: new Date(T0 + 60_000).toISOString(),
      ruta_historial: [
        { t: T0 + 15_000, ...punto(100) },
        { t: T0 + 30_000, ...punto(1520), speed: 99 },
        { t: T0 + 50_000, ...punto(2100) },
        { timestamp: 'sin-fecha', ...punto(2150) },
      ],
    },
    {
      id: 'PEDIDO-SECRETO-3', cadete_id: 'CADETE-SECRETO-A', cliente: 'Carla',
      telefono: '3834111111', direccion: 'Tercera 789', total: 15000,
      en_camino_at: new Date(T0 + 20_000).toISOString(), entregado_at: new Date(T0 + 70_000).toISOString(),
      ruta_historial: [
        { t: T0 + 20_000, ...punto(200) },
        { t: T0 + 35_000, ...punto(1800) },
        { t: T0 + 70_000, ...punto(5200) },
      ],
    },
    {
      id: 'PEDIDO-SIN-DATOS', cadete_id: 'CADETE-SECRETO-B', ruta_historial: [{ t: T0, lat: 0, lng: 0 }],
    },
  ]
  const { dataset, resumen } = prepararDatasetDesdeFilasPedidos(filas, {
    limite: 10, ahora: new Date('2026-12-22T00:00:00.000Z'), origen: 'fixture-sintetico',
  })
  assert.equal(dataset.formato, FORMATO_HISTORIAL)
  assert.equal(dataset.version, VERSION_HISTORIAL)
  assert.equal(dataset.origen, 'fixture-sintetico')
  assert.equal(dataset.recorridos.length, 3)
  assert.equal(resumen.rutasDescartadas, 1)
  assert.equal(resumen.duplicadosEliminados, 0)
  assert.equal(resumen.puntosInvalidos, 2)
  assert.equal(resumen.duracionTotalObservadaMs, 110_000)
  assert.equal(resumen.huecosObservacion15s, 2)
  const ids = dataset.recorridos.map(r => r.id)
  assert.deepEqual(ids, ['local-0001', 'local-0002', 'local-0003'])
  for (const r of dataset.recorridos) {
    assert.equal(r.observado, true)
    assert.equal(r.reconstruido, false)
    assert.equal('cliente' in r, false)
    assert.equal('cadete_id' in r, false)
    for (const m of r.muestras) {
      assert.deepEqual(Object.keys(m).sort(), ['lat', 'lng', 't'])
      assert.equal('speed' in m, false)
    }
  }
  const serializado = serializarDatasetHistorial(dataset)
  for (const prohibido of [
    'Ana Pérez', 'Beto', 'Carla', '3834225445', '3834000000', 'Calle Falsa',
    'PEDIDO-SECRETO', 'CADETE-SECRETO', 'cliente', 'telefono', 'direccion', 'total', 'speed',
  ]) {
    assert.equal(serializado.includes(prohibido), false, 'no debe filtrar ' + prohibido)
  }
  assert.ok(dataset.recorridos[0].etiquetas.includes('individual'))
  assert.ok(dataset.recorridos[1].etiquetas.includes('simultaneo'))
  assert.ok(dataset.recorridos[2].etiquetas.includes('simultaneo'))
  assert.ok(dataset.recorridos[0].etiquetas.includes('corto'))
  const conRecorte = prepararDatasetDesdeFilasPedidos(filas, { limite: 2, origen: 'fixture-sintetico' })
  assert.equal(conRecorte.dataset.recorridos.length, 2)
})

test('7A: validación estricta del formato versionado y rechazo de PII/datos reconstruidos', () => {
  const base = {
    formato: FORMATO_HISTORIAL,
    version: VERSION_HISTORIAL,
    generadoEn: '2026-12-22T00:00:00.000Z',
    origen: 'fixture-sintetico',
    advertencias: [...ADVERTENCIAS_HISTORIAL],
    recorridos: [{
      id: 'local-0001', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
      muestras: [{ t: T0, lat: latBase, lng: lngBase }, { t: T0 + 5_000, ...punto(50) }],
    }],
  }
  const valido = validarDatasetHistorial(base)
  assert.equal(valido.recorridos.length, 1)
  assert.deepEqual(parsearDatasetHistorial(JSON.stringify(base)), valido)
  assert.equal(tamanoJsonBytes(valido) > 0, true)

  const invalidos = [
    [{ ...base, formato: 'otro' }, 'formato'],
    [{ ...base, version: 99 }, 'versión'],
    [{ ...base, origen: 'nube-publica' }, 'origen'],
    [{ ...base, recorridos: [{ ...base.recorridos[0], id: 'PEDIDO-REAL-99' }] }, 'anónimo'],
    [{ ...base, recorridos: [{ ...base.recorridos[0], observado: false }] }, 'observado'],
    [{ ...base, recorridos: [{ ...base.recorridos[0], reconstruido: true }] }, 'reconstrucción'],
    [{ ...base, recorridos: [{ ...base.recorridos[0], muestras: [{ t: T0 + 5_000, lat: latBase, lng: lngBase }, { t: T0, lat: latBase, lng: lngBase }] }] }, 'ordenadas'],
    [{ ...base, recorridos: [{ ...base.recorridos[0], muestras: [{ lat: latBase, lng: lngBase }, { t: T0 + 5, lat: latBase, lng: lngBase }] }] }, 'timestamp'],
    [{ ...base, recorridos: [{ ...base.recorridos[0], muestras: [{ t: T0, lat: 0, lng: 0 }, { t: T0 + 5, lat: latBase, lng: lngBase }] }] }, 'coordenadas'],
    [{ ...base, cliente: 'Persona' }, 'personales'],
    [{ ...base, recorridos: [{ ...base.recorridos[0], muestras: [{ t: T0, lat: latBase, lng: lngBase, telefono: '3834' }, { t: T0 + 5, lat: latBase, lng: lngBase }] }] }, 'personales'],
    [{ ...base, advertencias: 'no-array' }, 'advertencias'],
  ]
  for (const [valor, fragmento] of invalidos) {
    assert.throws(() => validarDatasetHistorial(valor), new RegExp(fragmento, 'i'))
  }
  assert.throws(() => parsearDatasetHistorial('{no-json'), /JSON/i)
  assert.throws(() => validarDatasetHistorial({ ...base, recorridos: [{ ...base.recorridos[0], muestras: [] }] }), /muestras/i)
  assert.throws(() => validarDatasetHistorial({ ...base, recorridos: [{ ...base.recorridos[0], muestras: [{ t: T0, lat: latBase, lng: lngBase, precision: -2 }, { t: T0 + 5, lat: latBase, lng: lngBase }] }] }), /precisión/i)
})

test('7A: script local offline prepara archivos privados fechados sin sobrescribir y sin red', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'chefsy-historial-'))
  try {
    const entrada = path.join(dir, 'filas.json')
    const salida = path.join(dir, 'privado')
    const filas = [{
      id: 'NO-GUARDAR', cadete_id: 'NO-GUARDAR', cliente: 'Privado',
      ruta_historial: [
        { t: T0, ...punto(0) }, { t: T0 + 10_000, ...punto(50) },
        { t: T0 + 45_000, ...punto(100) },
      ],
    }]
    await writeFile(entrada, JSON.stringify(filas), 'utf8')
    const script = fileURLToPath(new URL('../scripts/preparar-recorridos-historicos.mjs', import.meta.url))
    const args = [script, '--entrada=' + entrada, '--salida=' + salida, '--limite=5', '--fecha=2026-12-22']
    const salidaConsola = execFileSync(process.execPath, args, { encoding: 'utf8' })
    assert.match(salidaConsola, /Dataset histórico local preparado/)
    assert.match(salidaConsola, /Tamaño estimado/)
    assert.match(salidaConsola, /tamaño real escrito/)
    assert.match(salidaConsola, /Archivo local privado/)
    assert.match(salidaConsola, /Cantidad de muestras/)
    assert.match(salidaConsola, /Duración observada total: 45\.0 s/)
    assert.match(salidaConsola, /huecos de observación > 15 s: 1/)
    assert.doesNotMatch(salidaConsola, /-28\.46|-65\.77|NO-GUARDAR|Privado/)
    const archivos1 = await readdir(salida)
    assert.deepEqual(archivos1, ['recorridos-2026-12-22-001.json'])
    const archivo1 = path.join(salida, archivos1[0])
    const texto1 = await readFile(archivo1, 'utf8')
    assert.equal(texto1.includes('NO-GUARDAR'), false)
    assert.equal(texto1.includes('Privado'), false)
    const dataset = parsearDatasetHistorial(texto1)
    assert.equal(dataset.origen, 'archivo-local')
    assert.equal(dataset.recorridos.length, 1)
    assert.equal(dataset.recorridos[0].id, 'local-0001')

    // Una segunda ejecución crea un archivo nuevo y no sobrescribe el primero.
    const salidaConsola2 = execFileSync(process.execPath, args, { encoding: 'utf8' })
    assert.match(salidaConsola2, /recorridos-2026-12-22-002\.json/)
    const archivos2 = (await readdir(salida)).sort()
    assert.deepEqual(archivos2, [
      'recorridos-2026-12-22-001.json',
      'recorridos-2026-12-22-002.json',
    ])
    assert.equal(await readFile(archivo1, 'utf8'), texto1, 'el archivo previo no se modificó')

    const sinArgs = spawnSync(process.execPath, [script], { encoding: 'utf8' })
    assert.equal(sinArgs.status, 0)
    assert.match(sinArgs.stdout, /Uso offline/)
    assert.match(sinArgs.stdout, /--extraer --limite=10/)
    const dentroRepo = spawnSync(process.execPath, [
      script, '--entrada=' + entrada, '--salida=' + path.resolve(fileURLToPath(new URL('../', import.meta.url)), 'public', 'historial'),
    ], { encoding: 'utf8' })
    assert.notEqual(dentroRepo.status, 0)
    assert.match(dentroRepo.stderr, /fuera del repositorio|public/i)

    // La extracción no se ejecuta sola: sin credenciales falla antes de consultar.
    const sinCredenciales = spawnSync(process.execPath, [script, '--extraer'], {
      encoding: 'utf8',
      env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' },
    })
    assert.notEqual(sinCredenciales.status, 0)
    assert.match(sinCredenciales.stderr, /Faltan NEXT_PUBLIC_SUPABASE_URL/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('7A/7B.1D: extracción piloto mínima preparada sin SELECT * ni sobrescritura', async () => {
  const script = await readFile(new URL('../scripts/preparar-recorridos-historicos.mjs', import.meta.url), 'utf8')
  assert.match(script, /const LIMITE_DEFECTO = EXTRAER \? 10 : LIMITE_EXTRACCION_DEFECTO/)
  assert.match(script, /\.select\('cadete_id,ruta_historial,en_camino_at,entregado_at'\)/)
  assert.doesNotMatch(script, /\.select\(['"]\*['"]\)/)
  assert.match(script, /\.limit\(LIMITE\)/)
  assert.match(script, /flag: 'wx'/)
  assert.match(script, /recorridos-' \+ fecha \+ '-' \+ String\(n\)\.padStart\(3, '0'\) \+ '\.json'/)
  assert.doesNotMatch(script, /NOMBRE_ARCHIVO/)
})

test('9C.2: formato v2 conserva datos observados de destino y agrupa cadetes sin exponer identidad', () => {
  const filasV2 = [
    {
      id: 'PEDIDO-REAL-A', cadete_id: 'CADETE-ALFA', cliente: 'Persona Uno',
      telefono: '3834111111', direccion: 'Calle Privada 100', total: 9999,
      coordenadas: { latitud: punto(800).lat, longitud: punto(800).lng },
      en_camino_at: new Date(T0).toISOString(), entregado_at: new Date(T0 + 60_000).toISOString(),
      orden_entrega: 1,
      ruta_historial: [
        { t: T0, ...punto(0) }, { t: T0 + 10_000, ...punto(200) },
        { t: T0 + 30_000, ...punto(800) }, { t: T0 + 50_000, ...punto(802) },
      ],
    },
    {
      id: 'PEDIDO-REAL-B', cadete_id: 'CADETE-ALFA', cliente: 'Persona Dos',
      coordenadas: { latitud: punto(1200).lat, longitud: punto(1200).lng },
      en_camino_at: new Date(T0 + 5_000).toISOString(), entregado_at: new Date(T0 + 80_000).toISOString(),
      orden_entrega: 2,
      ruta_historial: [
        { t: T0 + 5_000, ...punto(100) }, { t: T0 + 40_000, ...punto(900) },
        { t: T0 + 75_000, ...punto(1200) }, { t: T0 + 79_000, ...punto(1201) },
      ],
    },
    { id: 'PRUEBA', es_prueba: true, ruta_historial: [{ t: T0, ...punto(0) }, { t: T0 + 5000, ...punto(20) }] },
  ]
  const { dataset, resumen } = prepararDatasetDesdeFilasPedidos(filasV2, {
    limite: 10, ahora: new Date('2026-12-23T00:00:00.000Z'),
    origen: 'extraccion-supabase', version: VERSION_HISTORIAL_V2,
  })
  assert.equal(dataset.version, 2)
  assert.equal(VERSION_HISTORIAL_V2, 2)
  assert.equal(dataset.recorridos.length, 2, 'excluye pedidos de prueba en v2')
  assert.equal(resumen.recorridosConDestino, 2)
  assert.equal(resumen.recorridosConEnCamino, 2)
  assert.equal(resumen.recorridosConEntregado, 2)
  assert.equal(resumen.recorridosConGrupo, 2)
  assert.equal(dataset.recorridos[0].destino?.lat, punto(800).lat)
  assert.equal(dataset.recorridos[0].enCaminoMs, T0)
  assert.equal(dataset.recorridos[0].entregadoMs, T0 + 60_000)
  assert.equal(dataset.recorridos[0].ordenEntrega, 1)
  assert.match(dataset.recorridos[0].grupoTrayectoria || '', /^grupo-/i)
  assert.equal(dataset.recorridos[0].grupoTrayectoria, dataset.recorridos[1].grupoTrayectoria)
  assert.ok(dataset.recorridos[0].etiquetas.includes('simultaneo'))
  assert.equal(dataset.recorridos[1].etiquetas.includes('individual'), false)
  const serializado = serializarDatasetHistorial(dataset)
  for (const prohibido of ['PEDIDO-REAL', 'CADETE-ALFA', 'Persona Uno', 'Calle Privada', '9999']) {
    assert.equal(serializado.includes(prohibido), false, 'v2 no debe filtrar ' + prohibido)
  }
  const leido = parsearDatasetHistorial(serializado)
  assert.equal(leido.version, 2)
  assert.deepEqual(leido.recorridos[0].destino, dataset.recorridos[0].destino)
  assert.deepEqual(leido.recorridos.map(r => r.grupoTrayectoria), ['grupo-001', 'grupo-001'])

  // v1 sigue siendo compatible y no incorpora metadatos v2 al preparar por defecto.
  const v1 = prepararDatasetDesdeFilasPedidos(filasV2, { limite: 10, origen: 'fixture-sintetico' })
  assert.equal(v1.dataset.version, 1)
  assert.equal('destino' in v1.dataset.recorridos[0], false)
  assert.equal(v1.dataset.recorridos.length, 3, 'v1 mantiene su comportamiento previo')

  // Un v2 sin destino sigue siendo válido para ETA N/D (historial local existente).
  const sinDestino = validarDatasetHistorial({
    formato: FORMATO_HISTORIAL, version: VERSION_HISTORIAL_V2,
    generadoEn: '2026-12-23T00:00:00.000Z', origen: 'archivo-local',
    advertencias: [...ADVERTENCIAS_HISTORIAL],
    recorridos: [{
      id: 'local-0001', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
      enCaminoMs: T0, grupoTrayectoria: 'grupo-001',
      muestras: [{ t: T0, lat: latBase, lng: lngBase }, { t: T0 + 5_000, ...punto(50) }],
    }],
  })
  assert.equal(sinDestino.recorridos[0].destino, undefined)
  assert.equal(sinDestino.recorridos[0].enCaminoMs, T0)

  const invalidosV2 = [
    [{ ...sinDestino, recorridos: [{ ...sinDestino.recorridos[0], destino: { lat: 0, lng: 0 } }] }, /destino/i],
    [{ ...sinDestino, recorridos: [{ ...sinDestino.recorridos[0], grupoTrayectoria: 'CADETE-REAL' }] }, /grupoTrayectoria/i],
    [{ ...sinDestino, recorridos: [{ ...sinDestino.recorridos[0], ordenEntrega: -1 }] }, /ordenEntrega/i],
    [{ ...sinDestino, recorridos: [{ ...sinDestino.recorridos[0], entregadoMs: 'no-fecha' }] }, /entregadoMs/i],
  ]
  for (const [valor, fragmento] of invalidosV2) {
    assert.throws(() => validarDatasetHistorial(valor), fragmento)
  }
})

test('9C.2: CLI v2 prepara archivo privado fechado y planifica extracción piloto sin red', async () => {
  const script = fileURLToPath(new URL('../scripts/preparar-recorridos-historicos.mjs', import.meta.url))
  const plan = spawnSync(process.execPath, [script, '--version=2', '--planificar-extraccion', '--limite=50'], {
    encoding: 'utf8',
    env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' },
  })
  assert.equal(plan.status, 0, plan.stderr)
  assert.match(plan.stdout, /Plan de extracción piloto/)
  assert.match(plan.stdout, /Consultas de lectura: 1/)
  assert.match(plan.stdout, /Límite máximo de filas: 20/)
  assert.match(plan.stdout, /coordenadas,en_camino_at,entregado_at,orden_entrega/)
  assert.match(plan.stdout, /Tamaño previsto orientativo/)
  assert.doesNotMatch(plan.stdout, /Faltan NEXT_PUBLIC_SUPABASE_URL/)
  const fuente = await readFile(script, 'utf8')
  assert.match(fuente, /\.select\('cadete_id,ruta_historial,coordenadas,en_camino_at,entregado_at,orden_entrega'\)/)
  assert.match(fuente, /--planificar-extraccion/)

  const dir = await mkdtemp(path.join(tmpdir(), 'chefsy-historial-v2-'))
  try {
    const entrada = path.join(dir, 'filas-v2.json')
    const salida = path.join(dir, 'privado')
    const filas = [{
      id: 'NO-GUARDAR', cadete_id: 'NO-GUARDAR', cliente: 'Privado',
      coordenadas: punto(500), en_camino_at: new Date(T0).toISOString(),
      entregado_at: new Date(T0 + 20_000).toISOString(), orden_entrega: 1,
      ruta_historial: [
        { t: T0, ...punto(0) }, { t: T0 + 10_000, ...punto(450) },
        { t: T0 + 20_000, ...punto(500) },
      ],
    }]
    await writeFile(entrada, JSON.stringify(filas), 'utf8')
    const args = [script, '--entrada=' + entrada, '--salida=' + salida, '--version=2', '--limite=5', '--fecha=2026-12-23']
    const consola = execFileSync(process.execPath, args, { encoding: 'utf8' })
    assert.match(consola, /versión 2/)
    assert.match(consola, /Metadatos v2: destinos=1/)
    assert.doesNotMatch(consola, /-28\.46|-65\.77|NO-GUARDAR|Privado/)
    const archivos = await readdir(salida)
    assert.deepEqual(archivos, ['recorridos-2026-12-23-001.json'])
    const dataset = parsearDatasetHistorial(await readFile(path.join(salida, archivos[0]), 'utf8'))
    assert.equal(dataset.version, 2)
    assert.equal(dataset.recorridos[0].destino.lat, punto(500).lat)
    assert.equal(dataset.recorridos[0].enCaminoMs, T0)
    assert.equal(dataset.recorridos[0].entregadoMs, T0 + 20_000)
    assert.equal(dataset.recorridos[0].grupoTrayectoria, 'grupo-001')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
