#!/usr/bin/env node
// Ensayo experimental 8B.3: recalculo inteligente con OSRM local.
// No consulta Supabase, no usa proveedores externos ni sigue redirecciones.
import { registerHooks } from 'node:module'
registerHooks({ resolve(s, c, n) { try { return n(s, c) } catch (e) { if (e?.code === 'ERR_MODULE_NOT_FOUND' && s.startsWith('.')) return n(s + '.ts', c); throw e } } })

import { readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { parsearDatasetHistorial, distanciaMetros, TAMANO_MAXIMO_IMPORTACION_BYTES } = await import('../lib/historial-recorridos.ts')
const { crearAjusteCalles } = await import('../lib/ajuste-calles.ts')
const { crearCoordinadorRecalculo } = await import('../lib/coordinador-recalculo.ts')

const args = process.argv.slice(2)
const opcion = (n, d) => { const p = '--' + n + '='; const a = args.find(x => x.startsWith(p)); return a ? a.slice(p.length) : d }
const RAIZ = path.resolve(fileURLToPath(new URL('../', import.meta.url)))
const DIR = path.join(homedir(), '.chefsy', 'historial-local')
const ARCHIVO_ARG = opcion('archivo', '')
const SALIDA_ARG = opcion('salida', '')
const BASE_ARG = opcion('base', 'http://127.0.0.1:5000')
const JSON_OUT = args.includes('--json')
const ESTRATEGIAS = [0, 1, 3, 5]
const CACHE = opcion('cache', 'compartida')

function baseLoopback(raw) {
  let url
  try { url = new URL(raw) } catch { throw new Error('URL base de OSRM invalida') }
  if (url.protocol !== 'http:') throw new Error('El ensayo solo usa HTTP en loopback')
  const host = url.hostname.toLowerCase()
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '[::1]' && host !== '::1') {
    throw new Error('El ensayo solo permite OSRM en 127.0.0.1/localhost: nunca un servidor externo')
  }
  if (url.username || url.password) throw new Error('La URL de OSRM no debe incluir credenciales')
  return url.origin
}

function salidaPrivada(archivo) {
  const abs = path.resolve(archivo)
  const rel = path.relative(RAIZ, abs)
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) throw new Error('El informe no puede guardarse dentro del repositorio')
  const pub = path.relative(path.join(RAIZ, 'public'), abs)
  if (pub === '' || (!pub.startsWith('..') && !path.isAbsolute(pub))) throw new Error('El informe no puede guardarse dentro de public/')
  return abs
}

async function buscarArchivo() {
  if (ARCHIVO_ARG) return path.resolve(ARCHIVO_ARG)
  let nombres = []
  try { nombres = await readdir(DIR) } catch { throw new Error('No existe el directorio local de historiales') }
  const c = nombres.filter(n => /^recorridos-\d{4}-\d{2}-\d{2}-\d{3}\.json$/.test(n)).sort().reverse()
  if (!c.length) throw new Error('No hay datasets historicos locales preparados')
  return path.join(DIR, c[0])
}

const pct = (v, q) => {
  if (!v.length) return null
  const o = [...v].sort((a, b) => a - b)
  const i = (o.length - 1) * q
  const lo = Math.floor(i), hi = Math.ceil(i)
  return lo === hi ? o[lo] : o[lo] + (o[hi] - o[lo]) * (i - lo)
}
const med = v => pct(v, 0.5)
const num = (v, d = 2) => v === null || v === undefined || !Number.isFinite(v) ? 'N/D' : v.toFixed(d)

async function rutaLocal(base, origen, destino, signal) {
  const par = p => p[1].toFixed(6) + ',' + p[0].toFixed(6)
  const url = base + '/route/v1/driving/' + par(origen) + ';' + par(destino) + '?overview=full&geometries=geojson&steps=false'
  let res
  try { res = await fetch(url, { signal, redirect: 'error' }) }
  catch (e) { throw new Error('OSRM local no respondio: ' + String(e?.message || e)) }
  if (!res.ok) throw new Error('OSRM local devolvio HTTP ' + res.status)
  const data = await res.json()
  if (data?.code !== 'Ok') throw new Error('OSRM local sin ruta (' + String(data?.code || 'sin code') + ')')
  const coords = data.routes?.[0]?.geometry?.coordinates
  if (!Array.isArray(coords) || coords.length < 2) throw new Error('Geometria OSRM invalida')
  const puntos = []
  for (const c of coords) {
    if (!Array.isArray(c) || c.length < 2) throw new Error('Punto OSRM invalido')
    const lng = Number(c[0]), lat = Number(c[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('Coordenada OSRM fuera de rango')
    puntos.push([lat, lng])
  }
  return puntos
}

async function evaluarEstrategia(maxRecalcs, recorridos, coordinador) {
  const r = { puntos: 0, ajustados: 0, descartados: 0, sugerencias: 0, sugerenciasSinPresupuesto: 0,
    recalculadosAplicados: 0, fallbacks: 0, rutas: 0, rutasFallidas: 0, motivos: {},
    laterales: [], correcciones: [], cpuMsTotal: 0 }
  const antes = coordinador.metricas()
  for (const recorrido of recorridos) {
    const muestras = recorrido.muestras
    if (muestras.length < 3) continue
    const primero = muestras[0], ultimo = muestras[muestras.length - 1]
    const viaje = coordinador.crearViaje({
      id: 'e8b3-' + maxRecalcs + '-' + recorrido.id,
      cadeteId: 'local',
      pedidoId: recorrido.id,
      firmaItinerario: 'ruta:' + recorrido.id,
      presupuestoRecalculos: maxRecalcs,
    })
    const inicial = await viaje.solicitarInicial({
      origen: [primero.lat, primero.lng],
      destino: [ultimo.lat, ultimo.lng],
      firmaItinerario: 'ruta:' + recorrido.id,
    })
    if (inicial.puntos.length < 2) {
      r.rutasFallidas++
      r.fallbacks++
      continue
    }
    r.rutas++
    let ajustar = crearAjusteCalles(inicial.puntos)
    ajustar({ lat: primero.lat, lng: primero.lng, t: primero.t, precision: primero.precision ?? null })
    let soloGps = false
    for (let i = 1; i < muestras.length - 1; i++) {
      const m = muestras[i]
      r.puntos++
      let resultado = null
      let motivo = 'fallback-gps'
      if (!soloGps) {
        const t0 = performance.now()
        resultado = ajustar(m)
        r.cpuMsTotal += performance.now() - t0
        motivo = resultado?.motivo ?? 'ignorado'
        if (typeof resultado?.distanciaRutaM === 'number') r.laterales.push(resultado.distanciaRutaM)
        if (motivo === 'ajustado' && resultado) {
          r.ajustados++
          const d = distanciaMetros(
            { lat: m.lat, lng: m.lng },
            { lat: resultado.punto[0], lng: resultado.punto[1] },
          )
          r.correcciones.push(d)
        }
      }
      r.motivos[motivo] = (r.motivos[motivo] ?? 0) + 1
      if (resultado?.sugerirRecalculo) {
        r.sugerencias++
        if (maxRecalcs > 0 && viaje.recalculados < maxRecalcs) {
          const rec = await viaje.solicitarRecalculo({
            origen: [m.lat, m.lng],
            destino: [ultimo.lat, ultimo.lng],
            firmaItinerario: 'ruta:' + recorrido.id,
            motivo: 'desviacion',
          })
          if (rec.estado === 'ok' || rec.estado === 'cache' || rec.estado === 'compartida') {
            r.recalculadosAplicados++
            ajustar = crearAjusteCalles(rec.puntos)
            ajustar({ lat: m.lat, lng: m.lng, t: m.t, precision: m.precision ?? null })
          } else {
            r.fallbacks++
            soloGps = true
          }
        } else {
          r.sugerenciasSinPresupuesto++
        }
      }
    }
  }
  const despues = coordinador.metricas()
  const delta = k => despues[k] - antes[k]
  const laterales = r.laterales
  const correcciones = r.correcciones
  return {
    maxRecalculos: maxRecalcs,
    rutas: r.rutas,
    rutasFallidas: r.rutasFallidas,
    puntosIntermedios: r.puntos,
    ajustados: r.ajustados,
    descartados: r.puntos - r.ajustados,
    coberturaPct: r.puntos ? r.ajustados / r.puntos * 100 : 0,
    motivos: r.motivos,
    sugerenciasRecalculo: r.sugerencias,
    sugerenciasSinPresupuesto: r.sugerenciasSinPresupuesto,
    recalculadosAplicados: r.recalculadosAplicados,
    fallbacks: r.fallbacks,
    lateralMedianaM: med(laterales),
    lateralP95M: pct(laterales, 0.95),
    lateralMaxM: laterales.length ? Math.max(...laterales) : null,
    correccionTotalM: correcciones.reduce((t, v) => t + v, 0),
    correccionMedianaM: med(correcciones),
    correccionMaxM: correcciones.length ? Math.max(...correcciones) : null,
    cpuMsTotal: r.cpuMsTotal,
    cpuMsPorMuestra: r.puntos ? r.cpuMsTotal / r.puntos : 0,
    solicitudes: delta('solicitudes'),
    solicitudesRed: delta('solicitudesRed'),
    cacheHits: delta('cacheHits'),
    deduplicadas: delta('deduplicadas'),
    timeouts: delta('timeouts'),
    errores: delta('errores'),
    circuitoAbierto: delta('circuitoAbierto'),
    presupuestoAgotado: delta('presupuestoAgotado'),
    respuestasDescartadas: delta('respuestasDescartadas'),
  }
}

const NL = String.fromCharCode(10)
async function main() {
  if (!['aislada', 'compartida'].includes(CACHE)) throw new Error('Usar --cache=aislada o --cache=compartida')
  const inicio = performance.now()
  const base = baseLoopback(BASE_ARG)
  const archivo = await buscarArchivo()
  const info = await stat(archivo)
  if (info.size > TAMANO_MAXIMO_IMPORTACION_BYTES) throw new Error('El dataset local supera el tamano maximo permitido')
  const dataset = parsearDatasetHistorial(await readFile(archivo, 'utf8'))
  const recorridos = dataset.recorridos.slice(0, 10)
  if (!recorridos.length) throw new Error('El dataset no contiene recorridos')
  const nuevoCoordinador = () => crearCoordinadorRecalculo({
    solicitarRuta: solicitud => rutaLocal(base, solicitud.origen, solicitud.destino, solicitud.signal),
    limiteConcurrencia: 2,
    timeoutMs: 10000,
    maxCache: 64,
    maxPuntosGeometria: 5000,
    umbralCircuitoFallos: 3,
    cooldownCircuitoMs: 30000,
  })
  const estrategias = []
  const coordinadores = []
  for (const max of ESTRATEGIAS) {
    if (!coordinadores.length || CACHE === 'aislada') coordinadores.push(nuevoCoordinador())
    estrategias.push(await evaluarEstrategia(max, recorridos, coordinadores.at(-1)))
  }
  const metricas = {}
  for (const coord of coordinadores) {
    for (const [campo, valor] of Object.entries(coord.metricas())) {
      metricas[campo] = (metricas[campo] ?? 0) + valor
    }
  }
  const nota = 'Ultimo registro como destino aproximado, sin paradas intermedias reales. ' +
    (CACHE === 'aislada'
      ? 'Cache y circuito independientes por estrategia. Totales sumados entre coordinadores.'
      : 'Cache compartida entre estrategias. Red incremental, no costo independiente de cada estrategia.')
  const duracionMs = performance.now() - inicio
  const reporte = {
    dataset: { archivo: path.basename(archivo), bytes: info.size, recorridos: recorridos.length, puntos: estrategias[0]?.puntosIntermedios ?? 0 },
    osrm: { baseLoopback: base, solicitudesExternas: 0, redirecciones: 'error' },
    nota,
    cache: CACHE,
    estrategias,
    metricasCoordinador: metricas,
    duracionMs,
  }
  if (JSON_OUT) {
    const contenido = JSON.stringify(reporte, null, 2) + NL
    if (SALIDA_ARG) {
      const salida = salidaPrivada(SALIDA_ARG)
      await mkdir(path.dirname(salida), { recursive: true, mode: 0o700 })
      await writeFile(salida, contenido, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      console.log('Evaluacion de recalculo JSON escrita en ' + salida)
    } else process.stdout.write(contenido)
    return
  }
  const lineas = []
  lineas.push('# Evaluacion experimental 8B.3 - recalculo inteligente')
  lineas.push('')
  lineas.push('- Dataset local: ' + path.basename(archivo) + ' (' + info.size + ' bytes, ' + recorridos.length + ' recorridos, ' + reporte.dataset.puntos + ' posiciones intermedias). Sin extraccion Supabase.')
  lineas.push('- OSRM exclusivamente en loopback (' + base + '), sin fallback externo, sin redirecciones y sin coordenadas en el informe.')
  lineas.push('- ' + nota)
  lineas.push('- El recalculo solo se solicita cuando el ajuste local devuelve sugerirRecalculo; no se piden rutas por muestra. Duracion total: ' + (duracionMs / 1000).toFixed(2) + ' s.')
  lineas.push('')
  lineas.push('## Comparacion de estrategias')
  lineas.push('')
  lineas.push('| Recalculos max. | Rutas | Puntos | Ajustados | Descartados | Cobertura | Lateral med. / P95 / max (m) | Correccion total / med. / max (m) | Sugerencias | Recalculos aplicados | Sin presupuesto | Fallbacks | Solicitudes coord. / red | Cache hits | CPU total / por muestra |')
  lineas.push('|' + '---:|'.repeat(15))
  for (const e of estrategias) {
    lineas.push('| ' + [
      e.maxRecalculos, e.rutas, e.puntosIntermedios, e.ajustados, e.descartados,
      e.coberturaPct.toFixed(1) + '%',
      num(e.lateralMedianaM, 1) + ' / ' + num(e.lateralP95M, 1) + ' / ' + num(e.lateralMaxM, 1),
      num(e.correccionTotalM, 1) + ' / ' + num(e.correccionMedianaM, 1) + ' / ' + num(e.correccionMaxM, 1),
      e.sugerenciasRecalculo, e.recalculadosAplicados, e.sugerenciasSinPresupuesto, e.fallbacks,
      e.solicitudes + ' / ' + e.solicitudesRed, e.cacheHits,
      num(e.cpuMsTotal, 2) + ' / ' + num(e.cpuMsPorMuestra, 4),
    ].join(' | ') + ' |')
  }
  lineas.push('')
  lineas.push('## Detalle por estrategia')
  for (const e of estrategias) {
    lineas.push('')
    lineas.push('### Hasta ' + e.maxRecalculos + ' recalculo(s)')
    lineas.push('- Motivos de ajuste: ' + JSON.stringify(e.motivos))
    lineas.push('- Coordinador: solicitudes ' + e.solicitudes + ', red ' + e.solicitudesRed + ', cache ' + e.cacheHits + ', deduplicadas ' + e.deduplicadas + ', timeouts ' + e.timeouts + ', errores ' + e.errores + ', circuito ' + e.circuitoAbierto + ', respuestas descartadas ' + e.respuestasDescartadas + '.')
  }
  lineas.push('')
  lineas.push('## Metricas acumuladas del coordinador')
  lineas.push('- Solicitudes totales: ' + metricas.solicitudes + ' · red: ' + metricas.solicitudesRed + ' · cache: ' + metricas.cacheHits + ' · deduplicadas: ' + metricas.deduplicadas + ' · timeouts: ' + metricas.timeouts + ' · errores: ' + metricas.errores + ' · circuito: ' + metricas.circuitoAbierto + ' · presupuesto agotado: ' + metricas.presupuestoAgotado + ' · descartadas: ' + metricas.respuestasDescartadas + ' · geometrias en cache: ' + metricas.geometriasEnCache + '.')
  lineas.push('')
  lineas.push('## Notas')
  lineas.push('- La cobertura es el porcentaje de posiciones intermedias aceptadas por el ajuste local (no la cobertura de OSRM match historico).')
  lineas.push('- El error lateral usa la distancia a la ruta vigente devuelta por el ajuste local; los descartados incluyen fuera de ruta, retrocesos, ambiguedades, saltos, imprecisos e ignorados.')
  lineas.push('- No se selecciona configuracion productiva: el ensayo solo compara estrategias experimentales en laboratorio.')
  lineas.push('')
  const contenido = lineas.join(NL)
  if (SALIDA_ARG) {
    const salida = salidaPrivada(SALIDA_ARG)
    await mkdir(path.dirname(salida), { recursive: true, mode: 0o700 })
    await writeFile(salida, contenido, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    console.log('Evaluacion de recalculo escrita en ' + salida + ' (' + Buffer.byteLength(contenido) + ' bytes)')
  } else process.stdout.write(contenido)
}
main().catch(error => {
  console.error('Error: ' + String(error?.message || error))
  process.exitCode = 1
})
