#!/usr/bin/env node
// Prepara geometrías privadas por estrategia de recalculo (0/1/3/5) usando
// exclusivamente el dataset local existente y OSRM en loopback. Cada evento
// guarda solicitud, activacion simulada y puntos; sin Supabase ni red externa.

import { registerHooks } from 'node:module'
registerHooks({ resolve(s, c, n) { try { return n(s, c) } catch (e) { if (e?.code === 'ERR_MODULE_NOT_FOUND' && s.startsWith('.')) return n(s + '.ts', c); throw e } } })

import { readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { parsearDatasetHistorial, TAMANO_MAXIMO_IMPORTACION_BYTES } = await import('../lib/historial-recorridos.ts')
const { crearAjusteCalles } = await import('../lib/ajuste-calles.ts')
const { crearCoordinadorRecalculo } = await import('../lib/coordinador-recalculo.ts')
const { firmaCalendarioHistorial } = await import('../lib/reproductor-historial.ts')
const { FORMATO_GEOMETRIAS_RECALCULO, VERSION_GEOMETRIAS_RECALCULO, TAMANO_MAXIMO_RECALCULO_BYTES } = await import('../lib/geometrias-recalculo.ts')

const args = process.argv.slice(2)
const opcion = (n, d) => { const p = '--' + n + '='; const a = args.find(x => x.startsWith(p)); return a ? a.slice(p.length) : d }
const RAIZ = path.resolve(fileURLToPath(new URL('../', import.meta.url)))
const DIR = path.join(homedir(), '.chefsy', 'historial-local')
const ARCHIVO_ARG = opcion('archivo', '')
const SALIDA_ARG = opcion('salida', '')
const BASE_ARG = opcion('base', 'http://127.0.0.1:5000')
const LATENCIA_SIMULADA_MS = Math.max(0, Math.min(10000, Number(opcion('latencia', '500')) || 0))
const ESTRATEGIAS = [
  { id: 'fija', maxRecalculos: 0 },
  { id: 'uno', maxRecalculos: 1 },
  { id: 'tres', maxRecalculos: 3 },
  { id: 'cinco', maxRecalculos: 5 },
]

function baseLoopback(raw) {
  let url
  try { url = new URL(raw) } catch { throw new Error('URL base de OSRM invalida') }
  if (url.protocol !== 'http:') throw new Error('La preparacion solo usa HTTP en loopback')
  const host = url.hostname.toLowerCase()
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '[::1]' && host !== '::1') {
    throw new Error('La preparacion solo permite OSRM en 127.0.0.1/localhost: nunca un servidor externo')
  }
  if (url.username || url.password) throw new Error('La URL de OSRM no debe incluir credenciales')
  return url.origin
}

function salidaPrivada(archivo) {
  const abs = path.resolve(archivo)
  const rel = path.relative(RAIZ, abs)
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) throw new Error('El archivo de recalculculo no puede guardarse dentro del repositorio')
  const pub = path.relative(path.join(RAIZ, 'public'), abs)
  if (pub === '' || (!pub.startsWith('..') && !path.isAbsolute(pub))) throw new Error('El archivo de recalculculo no puede guardarse dentro de public/')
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
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new Error('Coordenada OSRM fuera de rango')
    }
    puntos.push([lat, lng])
  }
  return puntos
}

async function escribirPrivado(contenido, salidaExplicita) {
  const bytes = Buffer.byteLength(contenido)
  if (bytes > TAMANO_MAXIMO_RECALCULO_BYTES) throw new Error('El archivo de recalculculo supera el tamano maximo')
  if (salidaExplicita) {
    const salida = salidaPrivada(salidaExplicita)
    await mkdir(path.dirname(salida), { recursive: true, mode: 0o700 })
    await writeFile(salida, contenido, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    return salida
  }
  const fecha = new Date().toISOString().slice(0, 10)
  await mkdir(DIR, { recursive: true, mode: 0o700 })
  for (let seq = 1; seq <= 999; seq++) {
    const salida = path.join(DIR, 'geometrias-recalculo-' + fecha + '-' + String(seq).padStart(3, '0') + '.json')
    try {
      await writeFile(salida, contenido, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      return salida
    } catch (e) { if (e?.code !== 'EEXIST') throw e }
  }
  throw new Error('No hay nombre disponible para el archivo privado')
}

async function prepararEstrategia(base, recorrido, estrategia) {
  const muestras = recorrido.muestras
  if (muestras.length < 3) return { id: estrategia.id, maxRecalculos: estrategia.maxRecalculos, eventos: [] }
  const inicio = muestras[0], ultimo = muestras[muestras.length - 1]
  const firm = 'ruta:' + recorrido.id
  const coordinador = crearCoordinadorRecalculo({
    solicitarRuta: solicitud => rutaLocal(base, solicitud.origen, solicitud.destino, solicitud.signal),
    limiteConcurrencia: 1,
    timeoutMs: 10000,
    maxCache: 8,
    maxPuntosGeometria: 5000,
    umbralCircuitoFallos: 3,
    cooldownCircuitoMs: 30000,
  })
  const viaje = coordinador.crearViaje({
    id: 'prep-' + estrategia.id + '-' + recorrido.id,
    pedidoId: recorrido.id,
    firmaItinerario: firm,
    presupuestoRecalculos: estrategia.maxRecalculos,
  })
  const inicial = await viaje.solicitarInicial({
    origen: [inicio.lat, inicio.lng],
    destino: [ultimo.lat, ultimo.lng],
    firmaItinerario: firm,
  })
  if (inicial.puntos.length < 2) {
    throw new Error('No se pudo obtener la ruta inicial desde OSRM local (' +
      String(inicial.motivoFallo || inicial.error || 'sin geometria') + ')')
  }
  const eventos = [{ tSolicitudRelMs: 0, tActivacionRelMs: 0, tipo: 'inicial', estado: 'ok', puntos: inicial.puntos }]
  let ajustar = crearAjusteCalles(inicial.puntos)
  let pendientes = []
  ajustar({ lat: inicio.lat, lng: inicio.lng, t: inicio.t, precision: inicio.precision ?? null })
  for (let i = 1; i < muestras.length; i++) {
    const m = muestras[i]
    const rel = m.t - inicio.t
    while (pendientes.length && pendientes[0].tActivacionRelMs <= rel + 1e-9) {
      const ev = pendientes.shift()
      eventos.push(ev)
      if (ev.estado === 'fallback') ajustar = null
      else ajustar = crearAjusteCalles(ev.puntos)
    }
    if (i === muestras.length - 1) continue
    const resultado = ajustar ? ajustar({ lat: m.lat, lng: m.lng, t: m.t, precision: m.precision ?? null }) : null
    if (resultado?.sugerirRecalculo && estrategia.maxRecalculos > 0 && viaje.recalculados < estrategia.maxRecalculos) {
      const rec = await viaje.solicitarRecalculo({
        origen: [m.lat, m.lng],
        destino: [ultimo.lat, ultimo.lng],
        firmaItinerario: firm,
        motivo: 'desviacion',
      })
      const activacion = rel + LATENCIA_SIMULADA_MS
      if (rec.estado === 'ok' || rec.estado === 'cache' || rec.estado === 'compartida') {
        pendientes.push({ tSolicitudRelMs: rel, tActivacionRelMs: activacion, tipo: 'recalculo', estado: 'ok', puntos: rec.puntos })
      } else {
        pendientes.push({ tSolicitudRelMs: rel, tActivacionRelMs: activacion, tipo: 'recalculo', estado: 'fallback', puntos: [] })
      }
      pendientes.sort((a, b) => a.tActivacionRelMs - b.tActivacionRelMs)
    }
  }
  while (pendientes.length) {
    const ev = pendientes.shift()
    eventos.push(ev)
  }
  return { id: estrategia.id, maxRecalculos: estrategia.maxRecalculos, eventos }
}

async function main() {
  const base = baseLoopback(BASE_ARG)
  const archivo = await buscarArchivo()
  const info = await stat(archivo)
  if (info.size > TAMANO_MAXIMO_IMPORTACION_BYTES) throw new Error('El dataset local supera el tamano maximo')
  const dataset = parsearDatasetHistorial(await readFile(archivo, 'utf8'))
  if (!dataset.recorridos.length) throw new Error('El dataset no contiene recorridos')
  const recorridos = []
  let eventosTotal = 0, puntosTotal = 0, fallbacksTotal = 0
  const inicio = performance.now()
  for (const recorrido of dataset.recorridos) {
    const estrategias = []
    for (const estrategia of ESTRATEGIAS) {
      const prep = await prepararEstrategia(base, recorrido, estrategia)
      if (!prep.eventos.length) continue
      estrategias.push(prep)
      eventosTotal += prep.eventos.length
      fallbacksTotal += prep.eventos.filter(e => e.estado === 'fallback').length
      puntosTotal += prep.eventos.reduce((n, e) => n + e.puntos.length, 0)
    }
    if (!estrategias.length) continue
    recorridos.push({
      id: recorrido.id,
      calendario: firmaCalendarioHistorial(recorrido.muestras),
      estrategias,
    })
  }
  if (!recorridos.length) throw new Error('No se pudo preparar ninguna estrategia')
  const documento = {
    formato: FORMATO_GEOMETRIAS_RECALCULO,
    version: VERSION_GEOMETRIAS_RECALCULO,
    generadoEn: new Date().toISOString(),
    origen: 'osrm-local-estrategias-recalculo',
    latenciaSimuladaMs: LATENCIA_SIMULADA_MS,
    recorridos,
  }
  const contenido = JSON.stringify(documento, null, 2) + String.fromCharCode(10)
  const salida = await escribirPrivado(contenido, SALIDA_ARG || '')
  const ms = performance.now() - inicio
  console.log('Estrategias de recalculo escritas en ' + salida + ' (' + recorridos.length + ' recorridos, ' +
    eventosTotal + ' eventos, ' + puntosTotal + ' puntos, ' + fallbacksTotal + ' fallbacks, latencia simulada ' +
    LATENCIA_SIMULADA_MS + ' ms, ' + ms.toFixed(0) + ' ms, ' + Buffer.byteLength(contenido) + ' bytes)')
}
main().catch(error => {
  console.error('Error: ' + String(error?.message || error))
  process.exitCode = 1
})
