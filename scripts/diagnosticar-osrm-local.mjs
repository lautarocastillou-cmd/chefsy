#!/usr/bin/env node
// Diagnóstico OSRM local — Bloque 8A.
// Usa exclusivamente el dataset histórico local ya existente y un servidor OSRM
// en loopback. No consulta Supabase, no descarga mapas, no usa demo público ni
// servicios externos y no imprime coordenadas ni nombres de calles.

import { registerHooks } from 'node:module'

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

import { readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { parsearDatasetHistorial, distanciaMetros } = await import('../lib/historial-recorridos.ts')

const argumentos = process.argv.slice(2)
const opcion = (nombre, defecto) => {
  const prefijo = '--' + nombre + '='
  const encontrado = argumentos.find(a => a.startsWith(prefijo))
  return encontrado ? encontrado.slice(prefijo.length) : defecto
}
const RAIZ_REPO = path.resolve(fileURLToPath(new URL('../', import.meta.url)))
const DIRECTORIO_PRIVADO = path.join(homedir(), '.chefsy', 'historial-local')
const ARCHIVO_ARG = opcion('archivo', '')
const SALIDA_ARG = opcion('salida', '')
const BASE_ARG = opcion('base', 'http://127.0.0.1:5000')
const RADIO_M = Math.max(1, Math.min(100, Number(opcion('radio', '100')) || 100))
const MAX_MUESTRAS_MATCH = Math.max(2, Math.min(500, Number(opcion('max-match', '500')) || 500))
const SALIDA_JSON = argumentos.includes('--json')

function validarBaseLoopback(raw) {
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new Error('URL base de OSRM inválida')
  }
  if (url.protocol !== 'http:') throw new Error('El diagnóstico 8A sólo usa HTTP local (loopback)')
  const host = url.hostname.toLowerCase()
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '[::1]' && host !== '::1') {
    throw new Error('El diagnóstico 8A sólo permite OSRM en 127.0.0.1/localhost: nunca un servidor externo')
  }
  if (url.username || url.password) throw new Error('La URL de OSRM no debe incluir credenciales')
  return url.origin
}

function validarSalidaPrivada(archivo) {
  const abs = path.resolve(archivo)
  const relRepo = path.relative(RAIZ_REPO, abs)
  if (relRepo === '' || (!relRepo.startsWith('..') && !path.isAbsolute(relRepo))) {
    throw new Error('El informe no puede guardarse dentro del repositorio')
  }
  const publico = path.join(RAIZ_REPO, 'public')
  const relPublic = path.relative(publico, abs)
  if (relPublic === '' || (!relPublic.startsWith('..') && !path.isAbsolute(relPublic))) {
    throw new Error('El informe no puede guardarse dentro de public/')
  }
  return abs
}

async function buscarArchivoLocal() {
  if (ARCHIVO_ARG) return path.resolve(ARCHIVO_ARG)
  let nombres = []
  try {
    nombres = await readdir(DIRECTORIO_PRIVADO)
  } catch {
    throw new Error('No existe el directorio local de historiales')
  }
  const candidatos = nombres
    .filter(n => /^recorridos-\d{4}-\d{2}-\d{2}-\d{3}\.json$/.test(n))
    .sort()
    .reverse()
  if (!candidatos.length) throw new Error('No hay datasets históricos locales preparados')
  return path.join(DIRECTORIO_PRIVADO, candidatos[0])
}

const percentil = (valores, q) => {
  if (!valores.length) return null
  const orden = [...valores].sort((a, b) => a - b)
  const i = (orden.length - 1) * q
  const lo = Math.floor(i)
  const hi = Math.ceil(i)
  return lo === hi ? orden[lo] : orden[lo] + (orden[hi] - orden[lo]) * (i - lo)
}
const mediana = valores => percentil(valores, 0.5)
const fmtNum = (v, dec = 2) => v === null || v === undefined || !Number.isFinite(v) ? 'N/D' : v.toFixed(dec)
const fmtPct = (v, dec = 1) => v === null || v === undefined || !Number.isFinite(v) ? 'N/D' : v.toFixed(dec) + '%'

function distanciaLateralMetros(punto, coordenadas) {
  if (!coordenadas.length) return null
  const metrosLat = 111_320
  const metrosLng = metrosLat * Math.cos(punto.lat * Math.PI / 180)
  let mejor = Infinity
  for (let i = 1; i < coordenadas.length; i++) {
    const a = coordenadas[i - 1]
    const b = coordenadas[i]
    const ax = (a[0] - punto.lng) * metrosLng
    const ay = (a[1] - punto.lat) * metrosLat
    const bx = (b[0] - punto.lng) * metrosLng
    const by = (b[1] - punto.lat) * metrosLat
    const dx = bx - ax
    const dy = by - ay
    const largo2 = dx * dx + dy * dy
    let t = 0
    if (largo2 > 0) {
      t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / largo2))
    }
    const d = Math.hypot(ax + t * dx, ay + t * dy)
    if (d < mejor) mejor = d
  }
  return Number.isFinite(mejor) ? mejor : null
}

function distanciaObservadaMetros(muestras) {
  let total = 0
  for (let i = 1; i < muestras.length; i++) total += distanciaMetros(muestras[i - 1], muestras[i])
  return total
}

async function pedirJson(url) {
  const inicio = performance.now()
  let res
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'error' })
  } catch (error) {
    throw new Error('OSRM local no respondió: ' + String(error?.message || error))
  }
  let data
  try {
    data = await res.json()
  } catch {
    throw new Error('OSRM local devolvió una respuesta no JSON (HTTP ' + res.status + ')')
  }
  return { status: res.status, ok: res.ok, data, tiempoMs: performance.now() - inicio }
}

function coordenadasOrm(muestras) {
  return muestras.map(m => m.lng.toFixed(6) + ',' + m.lat.toFixed(6)).join(';')
}

async function evaluarRuta(base, recorrido) {
  const inicio = performance.now()
  const muestras = recorrido.muestras
  const porciones = []
  for (let i = 0; i < muestras.length; i += MAX_MUESTRAS_MATCH) {
    porciones.push(muestras.slice(i, i + MAX_MUESTRAS_MATCH))
  }
  const solicitadoEnRuta = []
  const coordenadasGeometria = []
  const confianzas = []
  let tramos = 0
  let distanciaAjustadaM = 0
  let puntosAjustados = 0
  let puntosDescartados = 0
  const laterales = []
  let errorRuta = null

  for (const porcion of porciones) {
    const coords = coordenadasOrm(porcion)
    const radiuses = porcion.map(() => String(RADIO_M)).join(';')
    const url = base + '/match/v1/driving/' + coords +
      '?geometries=geojson&overview=full&radiuses=' + radiuses
    solicitadoEnRuta.push(url)
    const { status, ok, data, tiempoMs } = await pedirJson(url)
    if (!ok || data?.code !== 'Ok' || !Array.isArray(data?.matchings)) {
      errorRuta = 'HTTP ' + status + ' · ' + String(data?.code || 'sin code')
      break
    }
    const tracepoints = Array.isArray(data.tracepoints) ? data.tracepoints : []
    const matchings = data.matchings
    tramos += matchings.length
    for (const matching of matchings) {
      if (typeof matching.distance === 'number') distanciaAjustadaM += matching.distance
      if (typeof matching.confidence === 'number') confianzas.push(matching.confidence)
      const coordsMatching = matching?.geometry?.coordinates
      if (Array.isArray(coordsMatching)) {
        for (const c of coordsMatching) {
          if (Array.isArray(c) && c.length >= 2) coordenadasGeometria.push([Number(c[0]), Number(c[1])])
        }
      }
    }
    for (let j = 0; j < porcion.length; j++) {
      const tp = tracepoints[j]
      if (tp) puntosAjustados++
      else puntosDescartados++
      if (tp && coordenadasGeometria.length) {
        const d = distanciaLateralMetros(porcion[j], coordenadasGeometria)
        if (d !== null) laterales.push(d)
      }
    }
    // El tiempo por solicitud se registra aparte; el total se mide abajo.
    void tiempoMs
  }

  const observadaM = distanciaObservadaMetros(muestras)
  const tiempoTotalMs = performance.now() - inicio
  return {
    id: recorrido.id,
    puntos: muestras.length,
    puntosAjustados,
    puntosDescartados,
    coberturaPct: muestras.length ? puntosAjustados / muestras.length * 100 : 0,
    lateralMedianaM: mediana(laterales),
    lateralP95M: percentil(laterales, 0.95),
    lateralMaxM: laterales.length ? Math.max(...laterales) : null,
    tramos,
    segmentosDiscontinuos: Math.max(0, tramos - 1),
    confianzaMedia: confianzas.length ? confianzas.reduce((t, v) => t + v, 0) / confianzas.length : null,
    confianzaMinima: confianzas.length ? Math.min(...confianzas) : null,
    distanciaObservadaM: observadaM,
    distanciaAjustadaM,
    diferenciaDistanciaM: distanciaAjustadaM - observadaM,
    diferenciaDistanciaPct: observadaM > 0 ? (distanciaAjustadaM - observadaM) / observadaM * 100 : null,
    solicitudes: solicitadoEnRuta.length,
    tiempoProcesamientoMs: tiempoTotalMs,
    error: errorRuta,
    laterales,
  }
}

async function main() {
  const inicio = performance.now()
  const base = validarBaseLoopback(BASE_ARG)
  const archivo = await buscarArchivoLocal()
  const datosArchivo = await stat(archivo)
  const dataset = parsearDatasetHistorial(await readFile(archivo, 'utf8'))
  if (!dataset.recorridos.length) throw new Error('El dataset no contiene recorridos')
  const recorridos = dataset.recorridos

  // Pruebas mínimas de los tres servicios, siempre contra el mismo loopback.
  const primera = recorridos[0].muestras
  const dos = primera.slice(0, 2)
  const tres = primera.slice(0, Math.min(3, primera.length))
  const smokeRoute = await pedirJson(base + '/route/v1/driving/' + coordenadasOrm(dos) + '?overview=false&steps=false')
  const smokeTable = await pedirJson(base + '/table/v1/driving/' + coordenadasOrm(tres) + '?annotations=distance,duration')
  const smokeMatch = await pedirJson(base + '/match/v1/driving/' + coordenadasOrm(tres) +
    '?geometries=geojson&overview=full&radiuses=' + tres.map(() => String(RADIO_M)).join(';'))

  const rutas = []
  for (let i = 0; i < recorridos.length; i++) {
    rutas.push(await evaluarRuta(base, recorridos[i]))
  }

  const lateralesTodos = rutas.flatMap(r => r.laterales)
  const errores = rutas.filter(r => r.error)
  const totalPuntos = rutas.reduce((n, r) => n + r.puntos, 0)
  const totalAjustados = rutas.reduce((n, r) => n + r.puntosAjustados, 0)
  const totalDescartados = rutas.reduce((n, r) => n + r.puntosDescartados, 0)
  const totalTramos = rutas.reduce((n, r) => n + r.tramos, 0)
  const totalDiscontinuos = rutas.reduce((n, r) => n + r.segmentosDiscontinuos, 0)
  const confianzas = rutas.map(r => r.confianzaMedia).filter(v => v !== null)
  const confianzasMin = rutas.map(r => r.confianzaMinima).filter(v => v !== null)
  const distanciaObservadaTotalM = rutas.reduce((n, r) => n + r.distanciaObservadaM, 0)
  const distanciaAjustadaTotalM = rutas.reduce((n, r) => n + r.distanciaAjustadaM, 0)
  const solicitudesMatch = rutas.reduce((n, r) => n + r.solicitudes, 0)
  const tiempos = rutas.map(r => r.tiempoProcesamientoMs)
  const duracionTotalMs = performance.now() - inicio

  const resumen = {
    puntos: totalPuntos,
    puntosAjustados: totalAjustados,
    puntosDescartados: totalDescartados,
    coberturaPct: totalPuntos ? totalAjustados / totalPuntos * 100 : 0,
    lateralMedianaM: mediana(lateralesTodos),
    lateralP95M: percentil(lateralesTodos, 0.95),
    correccionMaximaM: lateralesTodos.length ? Math.max(...lateralesTodos) : null,
    tramos: totalTramos,
    segmentosDiscontinuos: totalDiscontinuos,
    confianzaMedia: confianzas.length ? confianzas.reduce((t, v) => t + v, 0) / confianzas.length : null,
    confianzaMinima: confianzasMin.length ? Math.min(...confianzasMin) : null,
    distanciaObservadaM: distanciaObservadaTotalM,
    distanciaAjustadaM: distanciaAjustadaTotalM,
    diferenciaDistanciaM: distanciaAjustadaTotalM - distanciaObservadaTotalM,
    diferenciaDistanciaPct: distanciaObservadaTotalM > 0
      ? (distanciaAjustadaTotalM - distanciaObservadaTotalM) / distanciaObservadaTotalM * 100
      : null,
    tiempoMedianoRutaMs: mediana(tiempos),
    tiempoP95RutaMs: percentil(tiempos, 0.95),
    tiempoTotalRutasMs: tiempos.reduce((t, v) => t + v, 0),
    solicitudesMatch,
    solicitudesDiagnostico: solicitudesMatch + 3,
    duracionTotalMs,
    errores: errores.map(r => ({ id: r.id, error: r.error })),
  }

  const reporte = {
    dataset: {
      archivo: path.basename(archivo),
      bytesArchivo: datosArchivo.size,
      recorridos: recorridos.length,
      muestras: totalPuntos,
    },
    osrm: {
      baseLoopback: base,
      radioM: RADIO_M,
      maxMuestrasMatch: MAX_MUESTRAS_MATCH,
      smoke: {
        route: { ok: smokeRoute.ok && smokeRoute.data?.code === 'Ok', status: smokeRoute.status, tiempoMs: smokeRoute.tiempoMs },
        table: { ok: smokeTable.ok && smokeTable.data?.code === 'Ok', status: smokeTable.status, tiempoMs: smokeTable.tiempoMs },
        match: { ok: smokeMatch.ok && smokeMatch.data?.code === 'Ok', status: smokeMatch.status, tiempoMs: smokeMatch.tiempoMs },
      },
    },
    resumen,
    rutas: rutas.map(r => {
      const { laterales: _laterales, ...resto } = r
      return resto
    }),
    metodo: {
      soloGeometria: true,
      motorVisualNoModificado: true,
      sinCoordenadasEnInforme: true,
      sinConsultasSupabase: true,
      sinProveedoresExternos: true,
    },
  }

  if (SALIDA_JSON) {
    const contenido = JSON.stringify(reporte, null, 2) + '\n'
    if (SALIDA_ARG) {
      const salida = validarSalidaPrivada(SALIDA_ARG)
      await mkdir(path.dirname(salida), { recursive: true, mode: 0o700 })
      await writeFile(salida, contenido, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      console.log('Diagnóstico OSRM JSON escrito en ' + salida)
    } else process.stdout.write(contenido)
    return
  }

  const lineas = []
  lineas.push('# Diagnóstico OSRM local — Bloque 8A')
  lineas.push('')
  lineas.push('- Dataset local: ' + path.basename(archivo) + ' (' + datosArchivo.size + ' bytes, ' +
    recorridos.length + ' recorridos, ' + totalPuntos + ' muestras). Sin extracción adicional ni Supabase.')
  lineas.push('- Servidor: OSRM exclusivamente en loopback (' + base + '), radio ' + RADIO_M +
    ' m, máximo ' + MAX_MUESTRAS_MATCH + ' muestras por solicitud de match.')
  lineas.push('- Pruebas de servicios: route ' + (reporte.osrm.smoke.route.ok ? 'OK' : 'FALLO') +
    ' · table ' + (reporte.osrm.smoke.table.ok ? 'OK' : 'FALLO') +
    ' · match ' + (reporte.osrm.smoke.match.ok ? 'OK' : 'FALLO') + '.')
  lineas.push('- Este informe separa geometría de motor visual: no se modificó el motor GPS ni se implementó OSRM/ETA en producción.')
  lineas.push('- Sin coordenadas, calles, personas ni datos privados en la salida. Duración del diagnóstico: ' +
    (duracionTotalMs / 1000).toFixed(2) + ' s.')
  lineas.push('')
  lineas.push('## Resumen agregado')
  lineas.push('')
  lineas.push('| Puntos | Ajustados | Descartados | Cobertura | Lateral mediana / P95 / máx. (m) | Tramos / discontinuos | Confianza media / mín. | Dist. observada / ajustada (m) | Diferencia | Solicitudes match | Tiempo total rutas (ms) |')
  lineas.push('|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
  lineas.push('| ' + [
    totalPuntos,
    totalAjustados,
    totalDescartados,
    fmtPct(resumen.coberturaPct),
    fmtNum(resumen.lateralMedianaM, 1) + ' / ' + fmtNum(resumen.lateralP95M, 1) + ' / ' + fmtNum(resumen.correccionMaximaM, 1),
    String(totalTramos) + ' / ' + String(totalDiscontinuos),
    fmtNum(resumen.confianzaMedia, 3) + ' / ' + fmtNum(resumen.confianzaMinima, 3),
    fmtNum(resumen.distanciaObservadaM, 1) + ' / ' + fmtNum(resumen.distanciaAjustadaM, 1),
    fmtNum(resumen.diferenciaDistanciaM, 1) + ' m (' + fmtPct(resumen.diferenciaDistanciaPct) + ')',
    String(resumen.solicitudesMatch) + ' (+3 smoke = ' + resumen.solicitudesDiagnostico + ')',
    fmtNum(resumen.tiempoTotalRutasMs, 0),
  ].join(' | ') + ' |')
  lineas.push('')
  lineas.push('Tiempo por ruta: mediana ' + fmtNum(resumen.tiempoMedianoRutaMs, 1) + ' ms · P95 ' +
    fmtNum(resumen.tiempoP95RutaMs, 1) + ' ms · total ' + fmtNum(resumen.tiempoTotalRutasMs, 1) + ' ms.')
  if (errores.length) {
    lineas.push('')
    lineas.push('Errores por recorrido: ' + errores.map(e => e.id + ' (' + e.error + ')').join('; '))
  }
  lineas.push('')
  lineas.push('## Detalle por recorrido')
  lineas.push('')
  lineas.push('| Recorrido | Puntos | Ajustados | Descartados | Cobertura | Lateral mediana / P95 / máx. (m) | Tramos / discontinuos | Confianza media / mín. | Dist. observada / ajustada (m) | Diferencia | Solicitudes | Tiempo (ms) |')
  lineas.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
  for (const r of rutas) {
    lineas.push('| ' + [
      r.id,
      r.puntos,
      r.puntosAjustados,
      r.puntosDescartados,
      fmtPct(r.coberturaPct),
      fmtNum(r.lateralMedianaM, 1) + ' / ' + fmtNum(r.lateralP95M, 1) + ' / ' + fmtNum(r.lateralMaxM, 1),
      String(r.tramos) + ' / ' + String(r.segmentosDiscontinuos),
      fmtNum(r.confianzaMedia, 3) + ' / ' + fmtNum(r.confianzaMinima, 3),
      fmtNum(r.distanciaObservadaM, 1) + ' / ' + fmtNum(r.distanciaAjustadaM, 1),
      fmtNum(r.diferenciaDistanciaM, 1) + ' m (' + fmtPct(r.diferenciaDistanciaPct) + ')',
      r.error ? 'FALLO' : String(r.solicitudes),
      fmtNum(r.tiempoProcesamientoMs, 1),
    ].join(' | ') + ' |')
  }
  lineas.push('')
  lineas.push('## Notas metodológicas')
  lineas.push('')
  lineas.push('- Cobertura = tracepoints no nulos del endpoint `match`; puntos descartados son muestras sin ajuste.')
  lineas.push('- Distancia lateral = distancia local punto GPS a la polilínea ajustada; mediana y P95 se calculan sobre puntos ajustados.')
  lineas.push('- Tramos = cantidad de `matchings` devueltos; discontinuos = tramos - 1 (incluye cortes por huecos o por tamaño máximo de solicitud).')
  lineas.push('- Distancia ajustada = suma de `matchings[].distance`; diferencia = ajustada - observada (valores negativos indican acortamiento por ajuste a calles).')
  lineas.push('- El diagnóstico es solo geométrico y no cambia el motor visual, el polling, Supabase ni Realtime.')
  lineas.push('')

  const contenido = lineas.join('\n')
  if (SALIDA_ARG) {
    const salida = validarSalidaPrivada(SALIDA_ARG)
    await mkdir(path.dirname(salida), { recursive: true, mode: 0o700 })
    await writeFile(salida, contenido, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    console.log('Diagnóstico OSRM escrito en ' + salida + ' (' + Buffer.byteLength(contenido) + ' bytes)')
  } else process.stdout.write(contenido)
}

main().catch((error) => {
  console.error('Error: ' + String(error?.message || error))
  process.exitCode = 1
})
