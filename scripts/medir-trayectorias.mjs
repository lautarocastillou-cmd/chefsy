#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// scripts/medir-trayectorias.mjs
// Reporte de sólo lectura sobre el historial GPS ya guardado en pedidos.
//
// Qué mide, en agregado y sin identificadores:
//   · calidad del historial: puntos por pedido, duración y huecos de señal;
//   · error lateral de cada punto contra el itinerario reconstruido, crudo y suavizado;
//   · desvíos confirmados (≥2 lecturas seguidas a más de 55 m de la ruta);
//   · error de tres estrategias de ETA al compararlas con entregado_at:
//       ruta + velocidad reciente, ruta + 20 km/h, recta×1,3 + 20 km/h.
//
// No escribe en la base. Por defecto las rutas se piden al servidor público de
// OSRM (con 1,1 s entre pedidos, sin garantías). Cuando esté levantado el OSRM
// propio de infra/osrm, se mide contra él con OSRM_BASE_URL=http://127.0.0.1:5000
// y límites mayores de ajuste (--match-chunk=100 --match-radius=100).
//
// Uso:
//   node --env-file=.env.local scripts/medir-trayectorias.mjs --limit=40
//   node --env-file=.env.local scripts/medir-trayectorias.mjs --limit=3 --scan=100
//   node --env-file=.env.local scripts/medir-trayectorias.mjs --no-route
//   ... --out=reposo.json   (sólo agregados, sin coordenadas ni ids)
// ─────────────────────────────────────────────────────────────────────────────

import { createClient } from '@supabase/supabase-js'
import { writeFile } from 'node:fs/promises'

const METRO_GRADO = 111320
// Local Chefsy (mismo valor que lib/ubicacion.ts y la API de rastreo).
const LOCAL = { lat: -28.462809031658047, lng: -65.77850065400358 }
const args = process.argv.slice(2)
const opt = (nombre, defecto) => {
  const a = args.find((x) => x.startsWith('--' + nombre + '='))
  return a ? a.split('=').slice(1).join('=') : defecto
}
const entero = (valor, defecto, min, max) => {
  const n = Number.parseInt(String(valor), 10)
  if (!Number.isFinite(n)) return defecto
  return Math.min(max, Math.max(min, n))
}
const LIMIT = entero(opt('limit', '40'), 40, 1, 200)
const SCAN = Math.max(LIMIT, entero(opt('scan', '400'), 400, LIMIT, 2000))
const MIN_PUNTOS = entero(opt('min-points', '8'), 8, 2, 500)
const DELAY_MS = entero(opt('delay', '1100'), 1100, 0, 5000)
const OUT = opt('out', '')
const CON_RUTA = !args.includes('--no-route')
const CON_TRACKER = CON_RUTA && !args.includes('--no-tracker')
const CON_MATCH = CON_RUTA && !args.includes('--no-match')
const OSRM_BASE = (process.env.OSRM_BASE_URL || 'https://router.project-osrm.org').replace(/\/$/, '')
const MATCH_CHUNK = entero(opt('match-chunk', '10'), 10, 2, 500)
const MATCH_RADIUS = entero(opt('match-radius', '40'), 40, 5, 1000)
const MAX_RECALCULOS = 3
const ESPERA_RECALCULO_MS = 60000

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
const finito = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : v != null && String(v).trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
const coord = (c) => {
  if (!c || typeof c !== 'object') return null
  const lat = finito(c.latitud ?? c.lat)
  const lng = finito(c.longitud ?? c.lng)
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  return { lat, lng }
}
const metros = (a, b) => {
  const cos = Math.cos((a.lat * Math.PI) / 180)
  return METRO_GRADO * Math.hypot(a.lat - b.lat, (a.lng - b.lng) * cos)
}
const medianaDe = (valores) => {
  const a = [...valores].sort((x, y) => x - y)
  if (!a.length) return null
  const m = Math.floor(a.length / 2)
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}
// Mediana de hasta 3 lecturas vecinas: baja el zigzag sin redondear las esquinas.
const suavizar = (puntos) =>
  puntos.map((pt, i) => {
    const ventana = puntos.slice(Math.max(0, i - 1), Math.min(puntos.length, i + 2))
    return { lat: medianaDe(ventana.map((x) => x.lat)), lng: medianaDe(ventana.map((x) => x.lng)), t: pt.t }
  })
const largoTrayecto = (puntos) => {
  let total = 0
  for (let i = 1; i < puntos.length; i++) total += metros(puntos[i - 1], puntos[i])
  return total
}

const resumen = (valores) => {
  const a = valores.filter(Number.isFinite).sort((x, y) => x - y)
  if (!a.length) return { n: 0, media: null, p50: null, p85: null, p95: null, max: null }
  const p = (q) => {
    const i = (a.length - 1) * q
    const lo = Math.floor(i)
    const hi = Math.ceil(i)
    return lo === hi ? a[lo] : a[lo] + (a[hi] - a[lo]) * (i - lo)
  }
  return {
    n: a.length,
    media: +(a.reduce((s, v) => s + v, 0) / a.length).toFixed(2),
    p50: +p(0.5).toFixed(2),
    p85: +p(0.85).toFixed(2),
    p95: +p(0.95).toFixed(2),
    max: +a[a.length - 1].toFixed(2),
  }
}
const pct = (n, d) => (d > 0 ? +((n / d) * 100).toFixed(1) : null)

function proyectar(punto, ruta, acumulada) {
  const cos = Math.cos((punto.lat * Math.PI) / 180)
  let mejor = Infinity
  let avance = 0
  for (let i = 0; i < ruta.length - 1; i++) {
    const a = ruta[i]
    const b = ruta[i + 1]
    const ax = (a.lng - punto.lng) * cos * METRO_GRADO
    const ay = (a.lat - punto.lat) * METRO_GRADO
    const dx = (b.lng - a.lng) * cos * METRO_GRADO
    const dy = (b.lat - a.lat) * METRO_GRADO
    const den = dx * dx + dy * dy || 1
    const t = Math.max(0, Math.min(1, (-ax * dx - ay * dy) / den))
    const px = ax + dx * t
    const py = ay + dy * t
    const d2 = px * px + py * py
    if (d2 < mejor) {
      mejor = d2
      avance = acumulada[i] + (acumulada[i + 1] - acumulada[i]) * t
    }
  }
  return { errorM: Math.sqrt(mejor), avanceM: avance }
}

function indiceEnAvance(acumulada, avance) {
  const ultimo = Math.max(0, acumulada.length - 2)
  if (avance <= acumulada[0]) return 0
  if (avance >= acumulada[acumulada.length - 1]) return ultimo
  let lo = 0
  let hi = ultimo
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2)
    if (acumulada[mid] <= avance) lo = mid
    else hi = mid - 1
  }
  return lo
}

function proyectarMonotono(punto, ruta, acumulada, desde, avanceMinimo, avanceMaximo) {
  const cos = Math.cos((punto.lat * Math.PI) / 180)
  let mejor = Infinity
  let avance = Math.min(avanceMinimo, acumulada[acumulada.length - 1] || 0)
  let indice = Math.max(0, desde)
  let respaldo = null
  for (let i = Math.max(0, desde - 1); i < ruta.length - 1; i++) {
    const a = ruta[i]
    const b = ruta[i + 1]
    const ax = (a.lng - punto.lng) * cos * METRO_GRADO
    const ay = (a.lat - punto.lat) * METRO_GRADO
    const dx = (b.lng - a.lng) * cos * METRO_GRADO
    const dy = (b.lat - a.lat) * METRO_GRADO
    const den = dx * dx + dy * dy || 1
    const tt = Math.max(0, Math.min(1, (-ax * dx - ay * dy) / den))
    const cand = acumulada[i] + (acumulada[i + 1] - acumulada[i]) * tt
    if (i === Math.max(0, desde - 1) && respaldo === null) {
      const px0 = ax + dx * tt
      const py0 = ay + dy * tt
      respaldo = { errorM: Math.sqrt(px0 * px0 + py0 * py0), avanceM: cand, indice: i }
    }
    if (cand < avanceMinimo || cand > avanceMaximo) continue
    const px = ax + dx * tt
    const py = ay + dy * tt
    const d2 = px * px + py * py
    if (d2 < mejor) {
      mejor = d2
      avance = cand
      indice = i
    }
  }
  if (!Number.isFinite(mejor)) return respaldo || { errorM: Infinity, avanceM: avance, indice }
  return { errorM: Math.sqrt(mejor), avanceM: avance, indice }
}

// Llegada = entrar a 90 m y quedarse cerca al menos 20 s (no un paso de largo).
function llegadaRobusta(puntos, destino) {
  for (let i = 0; i < puntos.length; i++) {
    if (metros(puntos[i], destino) > 90) continue
    const ventana = puntos.filter((pt) => pt.t >= puntos[i].t && pt.t <= puntos[i].t + 30000)
    if (ventana.length < 3) continue
    const dentro = ventana.filter((pt) => metros(pt, destino) <= 150)
    if (dentro.length < 3) continue
    const primeroDentro = dentro[0]
    const ultimoDentro = dentro[dentro.length - 1]
    if (ultimoDentro.t - puntos[i].t < 15000) continue
    if (metros(primeroDentro, ultimoDentro) > 120) continue
    const cluster = puntos.filter((pt) => pt.t >= puntos[i].t && pt.t <= puntos[i].t + 60000 && metros(pt, destino) <= 150)
    const centro = {
      lat: medianaDe(cluster.map((pt) => pt.lat)),
      lng: medianaDe(cluster.map((pt) => pt.lng)),
    }
    return {
      entrada: puntos[i],
      confirmacion: dentro.find((pt) => pt.t >= puntos[i].t + 15000) || dentro[dentro.length - 1],
      centroAlPinM: centro.lat === null || centro.lng === null ? null : metros(centro, destino),
    }
  }
  return null
}

function prepararViaje(fila) {
  const destino = coord(fila.coordenadas)
  const inicio = Date.parse(fila.en_camino_at || fila.created_at || '')
  const fin = Date.parse(fila.entregado_at || '')
  if (!destino || !Number.isFinite(inicio) || !Number.isFinite(fin) || fin <= inicio) return null
  const crudos = Array.isArray(fila.ruta_historial) ? fila.ruta_historial : []
  const puntos = []
  for (const p of crudos) {
    const c = coord(p)
    const t = Date.parse(p?.t || p?.timestamp || p?.time || '')
    if (!c || !Number.isFinite(t)) continue
    if (t < inicio - 30000 || t > fin + 10000) continue
    const prev = puntos[puntos.length - 1]
    if (prev && prev.t === t && Math.abs(prev.lat - c.lat) < 1e-9 && Math.abs(prev.lng - c.lng) < 1e-9) continue
    puntos.push({ ...c, t, velocidad: finito(p?.speed) })
  }
  puntos.sort((a, b) => a.t - b.t)
  if (puntos.length < MIN_PUNTOS) return null
  const acumulado = [0]
  for (let i = 1; i < puntos.length; i++) acumulado.push(acumulado[i - 1] + metros(puntos[i - 1], puntos[i]))
  return { id: fila.id || null, cadete_id: fila.cadete_id || null, destino, inicio, fin, puntos, acumulado, solape: null }
}

function itinerarioDe(viaje, ventanas) {
  const previas = ventanas
    .filter((v) =>
      v.cadete_id === viaje.cadete_id &&
      v.id !== viaje.id &&
      v.destino &&
      v.fin <= viaje.fin &&
      v.fin >= viaje.inicio &&
      v.inicio <= viaje.fin)
    .sort((a, b) => a.fin - b.fin || a.orden - b.orden)
  return [...previas.map((v) => v.destino), viaje.destino]
}

async function pedirRuta(desde, hasta) {
  const coords = `${desde.lng},${desde.lat};${hasta.lng},${hasta.lat}`
  const url = `${OSRM_BASE}/route/v1/driving/${coords}?overview=simplified&geometries=geojson&steps=false`
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Chefsy-medicion-trayectorias/1.0 (medicion interna de solo lectura)' },
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) throw new Error('OSRM respondio ' + res.status)
  const data = await res.json()
  const ruta = data?.routes?.[0]
  const geometria = Array.isArray(ruta?.geometry?.coordinates) ? ruta.geometry.coordinates : []
  if (!ruta || geometria.length < 2) throw new Error('OSRM sin geometria util')
  const puntos = geometria
    .map(([lng, lat]) => coord({ lat, lng }))
    .filter(Boolean)
  if (puntos.length < 2) throw new Error('OSRM sin geometria util')
  const acumulada = [0]
  for (let i = 1; i < puntos.length; i++) acumulada.push(acumulada[i - 1] + metros(puntos[i - 1], puntos[i]))
  return { puntos, acumulada, totalM: acumulada[acumulada.length - 1] }
}

function submuestrearPorTiempo(puntos, intervaloMs = 20000) {
  const salida = []
  let ultimo = -Infinity
  for (const pt of puntos) {
    if (salida.length === 0 || pt.t - ultimo >= intervaloMs) {
      salida.push(pt)
      ultimo = pt.t
    }
  }
  const ultimoReal = puntos[puntos.length - 1]
  if (ultimoReal && salida[salida.length - 1] !== ultimoReal) salida.push(ultimoReal)
  return salida
}

// El demo de OSRM acepta hasta 10 coordenadas por llamada: trozos solapados.
function trocearPuntos(puntos, tamano = 10, solape = 2) {
  const trozos = []
  if (!puntos.length) return trozos
  let inicio = 0
  while (inicio < puntos.length) {
    trozos.push(puntos.slice(inicio, inicio + tamano))
    if (inicio + tamano >= puntos.length) break
    inicio += Math.max(1, tamano - solape)
  }
  return trozos
}

async function pedirAjuste(puntos) {
  const coords = puntos.map((pt) => pt.lng.toFixed(6) + ',' + pt.lat.toFixed(6)).join(';')
  const timestamps = puntos.map((pt) => Math.round(pt.t / 1000)).join(';')
  const radiuses = puntos.map(() => String(MATCH_RADIUS)).join(';')
  const url = OSRM_BASE + '/match/v1/driving/' + coords +
    '?timestamps=' + timestamps + '&radiuses=' + radiuses + '&geometries=geojson&overview=full'
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Chefsy-medicion-trayectorias/1.0 (medicion interna de solo lectura)' },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) {
    const txt = await res.text().catch(() => '')
    let msg = ''
    try { msg = JSON.parse(txt)?.message || '' } catch { msg = '' }
    throw new Error('OSRM match ' + res.status + (msg ? ': ' + msg : ''))
  }
  const data = await res.json()
  if (data?.code !== 'Ok' || !Array.isArray(data.tracepoints)) throw new Error('OSRM match ' + (data?.code || 'sin codigo'))
  return data
}

function velocidadReciente(viaje, i) {
  const { puntos, acumulado } = viaje
  const desde = puntos[i].t - 60000
  let j = i
  while (j > 0 && puntos[j - 1].t >= desde) j--
  if (i - j < 2 && i >= 2) j = 0
  const dt = (puntos[i].t - puntos[j].t) / 1000
  if (dt < 5) return null
  const v = (acumulado[i] - acumulado[j]) / dt
  if (!Number.isFinite(v) || v <= 0) return null
  return Math.min(17, Math.max(2.5, v))
}

const nuevoError = () => ({ sesgo: [], porHorizonte: { menos500: [], de500a1500: [], mas1500: [] } })
const registrarError = (grupo, restanteM, errorSeg) => {
  grupo.sesgo.push(errorSeg)
  if (restanteM < 500) grupo.porHorizonte.menos500.push(errorSeg)
  else if (restanteM <= 1500) grupo.porHorizonte.de500a1500.push(errorSeg)
  else grupo.porHorizonte.mas1500.push(errorSeg)
}
const resumirError = (errores) => {
  if (!errores.length) return { n: 0, sesgoSeg: null, maeSeg: null, rmseSeg: null, dentro2minPct: null, dentro5minPct: null }
  const mae = errores.reduce((s, e) => s + Math.abs(e), 0) / errores.length
  const rmse = Math.sqrt(errores.reduce((s, e) => s + e * e, 0) / errores.length)
  return {
    n: errores.length,
    sesgoSeg: +((errores.reduce((s, e) => s + e, 0) / errores.length).toFixed(1)),
    maeSeg: +mae.toFixed(1),
    rmseSeg: +rmse.toFixed(1),
    dentro2minPct: pct(errores.filter((e) => Math.abs(e) <= 120).length, errores.length),
    dentro5minPct: pct(errores.filter((e) => Math.abs(e) <= 300).length, errores.length),
  }
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !clave) throw new Error('Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY (usar --env-file=.env.local)')

  const supabase = createClient(url, clave, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await supabase
    .from('pedidos')
    .select('id,cadete_id,coordenadas,ruta_historial,en_camino_at,entregado_at,created_at')
    .eq('estado', 'entregado')
    .eq('tipoEntrega', 'delivery')
    .not('entregado_at', 'is', null)
    .order('entregado_at', { ascending: false })
    .limit(SCAN)
  if (error) throw error

  const elegibles = []
  let sinHistorialUtil = 0
  for (const fila of data || []) {
    const viaje = prepararViaje(fila)
    if (viaje) elegibles.push(viaje)
    else sinHistorialUtil++
  }
  const muestra = elegibles.slice(0, LIMIT)

  // El historial de un pedido se comparte con las demás entregas simultáneas del
  // cadete. Para no mezclar eso con el error del GPS, se clasifica cada viaje
  // según haya otra entrega entregada con ventana solapada. Queda sólo adentro
  // del proceso: no se imprime ningún id.
  let ventanas = []
  if (CON_RUTA) {
    const idsCadetes = [...new Set(muestra.map((v) => v.cadete_id).filter(Boolean))]
    if (idsCadetes.length) {
      const { data: filasVentana, error: errorVentana } = await supabase
        .from('pedidos')
        .select('id,cadete_id,en_camino_at,entregado_at,coordenadas,orden_entrega')
        .in('cadete_id', idsCadetes)
        .eq('tipoEntrega', 'delivery')
        .not('en_camino_at', 'is', null)
        .not('entregado_at', 'is', null)
        .order('entregado_at', { ascending: false })
        .limit(2000)
      if (!errorVentana) {
        ventanas = (filasVentana || []).map((f) => ({
          id: f.id || null,
          cadete_id: f.cadete_id || null,
          inicio: Date.parse(f.en_camino_at || ''),
          fin: Date.parse(f.entregado_at || ''),
          destino: coord(f.coordenadas),
          orden: finito(f.orden_entrega) ?? 9999,
        })).filter((v) => v.cadete_id && Number.isFinite(v.inicio) && Number.isFinite(v.fin) && v.fin > v.inicio)
      }
    }
    for (const viaje of muestra) {
      if (!viaje.cadete_id) { viaje.solape = null; continue }
      viaje.solape = ventanas.some((v) =>
        v.cadete_id === viaje.cadete_id && v.id !== viaje.id && v.inicio < viaje.fin && v.fin > viaje.inicio)
    }
  }
  const clasificacion = (v) => (v.solape === null || v.solape === undefined ? 'desconocida' : v.solape ? 'conSolape' : 'sinSolape')

  const calidad = { puntosPorPedido: [], duracionMin: [], huecosSeg: [], velocidadesKmh: [] }
  let huecos30 = 0
  let huecos120 = 0
  let huecosTotal = 0
  let pasosSobre60 = 0
  let pasosSobre80 = 0
  let puntosConRetroceso = 0
  const laterales = []
  const largosRutaKm = []
  const relacionesRuta = []
  let pedidosConDesvio = 0
  let analizadosConRuta = 0
  let fallosRuta = 0
  const eta = { rutaReciente: nuevoError(), rutaConstante20: nuevoError(), rectaConstante20: nuevoError() }
  const recorridosKm = []
  const relacionesRecorridoRuta = []
  const relacionesItinerarioRecta = []
  const paradasPreviasPorPedido = []
  const diagnostico = {
    primerAlLocalM: [],
    primerAlDestinoM: [],
    ultimoAlDestinoM: [],
    minimaAlDestinoM: [],
    ultimos3AlDestinoM: [],
    demoraCierreMin: [],
    confirmacionLlegadaSeg: [],
    centroLlegadaAlPinM: [],
    retrocesoMaximoPorPedidoM: [],
  }
  const lateralesSuavizados = []
  const relacionesRecorridoSuavizado = []
  const lateralesMonotonos = []
  const lateralesMonotonosSuavizados = []
  const retrocesosMonotonosPorPedido = []
  let puntosConRetrocesoMono = 0
  const lateralesRecalculados = []
  const recalcsPorPedido = []
  const retrocesosTrackerPorPedido = []
  let puntosConRetrocesoTracker = 0
  let fallosRecalculo = 0
  let intentosAjuste = 0
  let llamadasAjuste = 0
  let fallosAjuste = 0
  let ultimoErrorAjuste = null
  const distanciasPegado = []
  const coberturasAjuste = []
  const largosAjustadosKm = []
  const subtrazosPorPedido = []
  let origenCercaLocal = 0
  let origenIntermedio = 0
  let origenCercaDestino = 0
  const cacheTramos = new Map()
  let tramosPedidosReales = 0
  const claveTramo = (desde, hasta) =>
    desde.lat.toFixed(5) + ',' + desde.lng.toFixed(5) + '>' + hasta.lat.toFixed(5) + ',' + hasta.lng.toFixed(5)
  const pedirTramo = async (desde, hasta) => {
    const clave = claveTramo(desde, hasta)
    const previo = cacheTramos.get(clave)
    if (previo) return previo
    if (tramosPedidosReales > 0 && DELAY_MS > 0) await dormir(DELAY_MS)
    tramosPedidosReales++
    const tramo = await pedirRuta(desde, hasta)
    cacheTramos.set(clave, tramo)
    return tramo
  }
  const construirRuta = async (desde, destinos) => {
    const puntosRuta = []
    for (let s = 0; s < destinos.length; s++) {
      const a = s === 0 ? desde : destinos[s - 1]
      const b = destinos[s]
      if (metros(a, b) < 1) continue
      const tramo = await pedirTramo(a, b)
      puntosRuta.push(...(puntosRuta.length ? tramo.puntos.slice(1) : tramo.puntos))
    }
    if (puntosRuta.length < 2) throw new Error('ruta sin geometria')
    const acumuladaRuta = [0]
    for (let i = 1; i < puntosRuta.length; i++) {
      acumuladaRuta.push(acumuladaRuta[i - 1] + metros(puntosRuta[i - 1], puntosRuta[i]))
    }
    return { puntos: puntosRuta, acumulada: acumuladaRuta, totalM: acumuladaRuta[acumuladaRuta.length - 1] }
  }
  const nuevoGrupoMedicion = () => ({
    pedidos: 0,
    conDesvio: 0,
    laterales: [],
    eta: { rutaReciente: nuevoError(), rutaConstante20: nuevoError(), rectaConstante20: nuevoError() },
  })
  const gruposMedicion = {
    todos: nuevoGrupoMedicion(),
    sinSolape: nuevoGrupoMedicion(),
    conSolape: nuevoGrupoMedicion(),
    desconocida: nuevoGrupoMedicion(),
  }

  for (let indice = 0; indice < muestra.length; indice++) {
    const viaje = muestra[indice]
    const { puntos, destino, inicio, fin, acumulado } = viaje
    recorridosKm.push((acumulado[acumulado.length - 1] || 0) / 1000)
    calidad.puntosPorPedido.push(puntos.length)
    calidad.duracionMin.push((fin - inicio) / 60000)
    for (let i = 1; i < puntos.length; i++) {
      const dt = (puntos[i].t - puntos[i - 1].t) / 1000
      if (dt <= 0 || dt > 3600) continue
      huecosTotal++
      calidad.huecosSeg.push(dt)
      if (dt > 30) huecos30++
      if (dt > 120) huecos120++
      if (dt >= 1 && dt <= 120) {
        const kmh = metros(puntos[i - 1], puntos[i]) / dt * 3.6
        calidad.velocidadesKmh.push(kmh)
        if (kmh > 60) pasosSobre60++
        if (kmh > 80) pasosSobre80++
      }
    }

    if (!CON_RUTA) continue
    const origenItinerario = puntos.find((p) => p.t >= inicio) || puntos[0]
    const paradas = itinerarioDe(viaje, ventanas)
    let ruta
    try {
      const puntosRuta = []
      for (let s = 0; s < paradas.length; s++) {
        const desde = s === 0 ? origenItinerario : paradas[s - 1]
        const hasta = paradas[s]
        if (metros(desde, hasta) < 1) continue
        const tramo = await pedirTramo(desde, hasta)
        puntosRuta.push(...(puntosRuta.length ? tramo.puntos.slice(1) : tramo.puntos))
      }
      if (puntosRuta.length < 2) throw new Error('itinerario sin geometria')
      const acumuladaRuta = [0]
      for (let i = 1; i < puntosRuta.length; i++) acumuladaRuta.push(acumuladaRuta[i - 1] + metros(puntosRuta[i - 1], puntosRuta[i]))
      ruta = { puntos: puntosRuta, acumulada: acumuladaRuta, totalM: acumuladaRuta[acumuladaRuta.length - 1] }
    } catch {
      fallosRuta++
      continue
    }
    analizadosConRuta++
    gruposMedicion.todos.pedidos++
    gruposMedicion[clasificacion(viaje)].pedidos++
    paradasPreviasPorPedido.push(paradas.length - 1)
    if (ruta.totalM > 0) relacionesRecorridoRuta.push((acumulado[acumulado.length - 1] || 0) / ruta.totalM)
    largosRutaKm.push(ruta.totalM / 1000)
    const recta = metros(origenItinerario, destino)
    if (recta > 0) relacionesItinerarioRecta.push(ruta.totalM / recta)

    if (CON_MATCH) {
      intentosAjuste++
      const utiles = puntos.filter((pt) => pt.t >= inicio && pt.t <= fin)
      const trozos = trocearPuntos(submuestrearPorTiempo(utiles), MATCH_CHUNK, MATCH_CHUNK > 10 ? 5 : 2)
      let enviados = 0
      let pegados = 0
      let largoAjustadoM = 0
      let subtrazos = 0
      let exitos = 0
      for (const trozo of trozos) {
        if (trozo.length < 2) continue
        try {
          if (llamadasAjuste > 0 && DELAY_MS > 0) await dormir(DELAY_MS)
          llamadasAjuste++
          const ajuste = await pedirAjuste(trozo)
          exitos++
          enviados += ajuste.tracepoints.length
          for (const tp of ajuste.tracepoints) {
            if (tp && Number.isFinite(tp.distance)) {
              pegados++
              distanciasPegado.push(tp.distance)
            }
          }
          largoAjustadoM += (ajuste.matchings || []).reduce((s, m) => s + (Number.isFinite(m.distance) ? m.distance : 0), 0)
          subtrazos += (ajuste.matchings || []).length
        } catch (e) {
          fallosAjuste++
          ultimoErrorAjuste = String(e?.message || e).slice(0, 160)
        }
      }
      if (exitos > 0) {
        coberturasAjuste.push(pct(pegados, enviados) ?? 0)
        largosAjustadosKm.push(largoAjustadoM / 1000)
        subtrazosPorPedido.push(subtrazos)
      }
    }
    const indiceInicio = Math.max(0, puntos.findIndex((pt) => pt.t >= inicio))
    const primerPunto = puntos[indiceInicio] || puntos[0]
    const ultimoPunto = puntos[puntos.length - 1]
    const distPrimerLocal = metros(primerPunto, LOCAL)
    const distPrimerDestino = metros(primerPunto, destino)
    diagnostico.primerAlLocalM.push(distPrimerLocal)
    diagnostico.primerAlDestinoM.push(distPrimerDestino)
    diagnostico.ultimoAlDestinoM.push(metros(ultimoPunto, destino))
    diagnostico.minimaAlDestinoM.push(Math.min(...puntos.map((pt) => metros(pt, destino))))
    const llegada = llegadaRobusta(puntos, destino)
    diagnostico.demoraCierreMin.push(llegada ? (fin - llegada.entrada.t) / 60000 : Number.NaN)
    diagnostico.confirmacionLlegadaSeg.push(llegada ? (llegada.confirmacion.t - llegada.entrada.t) / 1000 : Number.NaN)
    diagnostico.centroLlegadaAlPinM.push(llegada?.centroAlPinM ?? Number.NaN)
    diagnostico.ultimos3AlDestinoM.push(
      medianaDe(puntos.slice(-3).map((pt) => metros(pt, destino))) ?? Infinity)
    if (distPrimerLocal <= 150) origenCercaLocal++
    else if (distPrimerDestino <= 500) origenCercaDestino++
    else origenIntermedio++
    const puntosSuavizados = suavizar(puntos)
    if (ruta.totalM > 0) {
      relacionesRecorridoSuavizado.push(largoTrayecto(puntosSuavizados) / ruta.totalM)
    }
    let avancePrevio = null
    let avanceMonoPrevio = null
    let retrocesoMonoMaximo = 0
    let avanceMonoSuavPrevio = null
    let tiempoMonoPrevio = null
    let retrocesoMaximo = 0
    let rutaTracker = ruta
    let destinoTrackerIdx = 0
    let avanceTrackerPrevio = null
    let tiempoTrackerPrevio = null
    let rachaTracker = 0
    let recalcs = 0
    let ultimoRecalculoT = inicio
    let retrocesoTrackerMaximo = 0
    let rachaDesvio = 0
    let tuvoDesvio = false
    let ultimoMuestreoEta = 0
    for (let i = 0; i < puntos.length; i++) {
      const p = puntos[i]
      const proy = proyectar(p, ruta.puntos, ruta.acumulada)
      laterales.push(proy.errorM)
      gruposMedicion.todos.laterales.push(proy.errorM)
      gruposMedicion[clasificacion(viaje)].laterales.push(proy.errorM)
      const proySuav = proyectar(puntosSuavizados[i], ruta.puntos, ruta.acumulada)
      lateralesSuavizados.push(proySuav.errorM)
      if (avancePrevio !== null && proy.avanceM < avancePrevio - 10) {
        puntosConRetroceso++
        retrocesoMaximo = Math.max(retrocesoMaximo, avancePrevio - proy.avanceM)
      }
      avancePrevio = proy.avanceM
      const dtMono = tiempoMonoPrevio === null ? 30 : Math.max(1, (p.t - tiempoMonoPrevio) / 1000)
      const objetivoMono = avanceMonoPrevio === null
        ? proy.avanceM
        : Math.min(Math.max(proy.avanceM, avanceMonoPrevio - 10), avanceMonoPrevio + Math.max(200, dtMono * 30))
      const idxMono = indiceEnAvance(ruta.acumulada, objetivoMono)
      const proyMono = proyectarMonotono(p, ruta.puntos, ruta.acumulada, idxMono,
        ruta.acumulada[idxMono] ?? 0, ruta.acumulada[idxMono + 1] ?? ruta.totalM)
      lateralesMonotonos.push(proyMono.errorM)
      if (avanceMonoPrevio !== null && proyMono.avanceM < avanceMonoPrevio - 10) {
        puntosConRetrocesoMono++
        retrocesoMonoMaximo = Math.max(retrocesoMonoMaximo, avanceMonoPrevio - proyMono.avanceM)
      }
      avanceMonoPrevio = proyMono.avanceM
      tiempoMonoPrevio = p.t
      const objetivoMonoSuav = avanceMonoSuavPrevio === null
        ? proySuav.avanceM
        : Math.min(Math.max(proySuav.avanceM, avanceMonoSuavPrevio - 10), avanceMonoSuavPrevio + Math.max(200, dtMono * 30))
      const idxMonoSuav = indiceEnAvance(ruta.acumulada, objetivoMonoSuav)
      const proyMonoSuav = proyectarMonotono(puntosSuavizados[i], ruta.puntos, ruta.acumulada, idxMonoSuav,
        ruta.acumulada[idxMonoSuav] ?? 0, ruta.acumulada[idxMonoSuav + 1] ?? ruta.totalM)
      lateralesMonotonosSuavizados.push(proyMonoSuav.errorM)
      avanceMonoSuavPrevio = proyMonoSuav.avanceM
      if (CON_TRACKER) {
        while (destinoTrackerIdx < paradas.length - 1 && metros(p, paradas[destinoTrackerIdx]) <= 90) {
          destinoTrackerIdx++
        }
        const proyTGlobal = proyectar(p, rutaTracker.puntos, rutaTracker.acumulada)
        const dtTracker = tiempoTrackerPrevio === null ? 30 : Math.max(1, (p.t - tiempoTrackerPrevio) / 1000)
        const objetivoTracker = avanceTrackerPrevio === null
          ? proyTGlobal.avanceM
          : Math.min(Math.max(proyTGlobal.avanceM, avanceTrackerPrevio - 10), avanceTrackerPrevio + Math.max(200, dtTracker * 30))
        const idxTracker = indiceEnAvance(rutaTracker.acumulada, objetivoTracker)
        const proyTracker = proyectarMonotono(p, rutaTracker.puntos, rutaTracker.acumulada, idxTracker,
          rutaTracker.acumulada[idxTracker] ?? 0, rutaTracker.acumulada[idxTracker + 1] ?? rutaTracker.totalM)
        lateralesRecalculados.push(proyTracker.errorM)
        if (avanceTrackerPrevio !== null && proyTracker.avanceM < avanceTrackerPrevio - 10) {
          puntosConRetrocesoTracker++
          retrocesoTrackerMaximo = Math.max(retrocesoTrackerMaximo, avanceTrackerPrevio - proyTracker.avanceM)
        }
        avanceTrackerPrevio = proyTracker.avanceM
        tiempoTrackerPrevio = p.t
        if (proyTracker.errorM > 55) rachaTracker++
        else rachaTracker = 0
        if (rachaTracker >= 2 && recalcs < MAX_RECALCULOS && p.t - ultimoRecalculoT >= ESPERA_RECALCULO_MS &&
            destinoTrackerIdx < paradas.length) {
          try {
            const nuevaRuta = await construirRuta(p, paradas.slice(destinoTrackerIdx))
            if (nuevaRuta.puntos.length >= 2) {
              rutaTracker = nuevaRuta
              recalcs++
              ultimoRecalculoT = p.t
              rachaTracker = 0
              avanceTrackerPrevio = null
              tiempoTrackerPrevio = null
            }
          } catch {
            fallosRecalculo++
          }
        }
      }
      if (proy.errorM > 55) {
        rachaDesvio++
        if (rachaDesvio >= 2) tuvoDesvio = true
      } else {
        rachaDesvio = 0
      }

      if (p.t < inicio + 30000 || p.t >= fin) continue
      if (ultimoMuestreoEta && p.t - ultimoMuestreoEta < 30000) continue
      const restante = Math.max(0, ruta.totalM - proy.avanceM)
      if (restante < 300) continue
      ultimoMuestreoEta = p.t
      const vReciente = velocidadReciente(viaje, i) ?? (20 / 3.6)
      const errReciente = (p.t + restante / vReciente * 1000 - fin) / 1000
      const errConstante = (p.t + restante / (20 / 3.6) * 1000 - fin) / 1000
      const restanteRecto = metros(p, destino) * 1.3
      const errRecto = (p.t + restanteRecto / (20 / 3.6) * 1000 - fin) / 1000
      registrarError(eta.rutaReciente, restante, errReciente)
      registrarError(eta.rutaConstante20, restante, errConstante)
      registrarError(eta.rectaConstante20, restante, errRecto)
      for (const g of [gruposMedicion.todos, gruposMedicion[clasificacion(viaje)]]) {
        registrarError(g.eta.rutaReciente, restante, errReciente)
        registrarError(g.eta.rutaConstante20, restante, errConstante)
        registrarError(g.eta.rectaConstante20, restante, errRecto)
      }
    }
    diagnostico.retrocesoMaximoPorPedidoM.push(retrocesoMaximo)
    retrocesosMonotonosPorPedido.push(retrocesoMonoMaximo)
    recalcsPorPedido.push(recalcs)
    retrocesosTrackerPorPedido.push(retrocesoTrackerMaximo)
    if (tuvoDesvio) {
      pedidosConDesvio++
      gruposMedicion.todos.conDesvio++
      gruposMedicion[clasificacion(viaje)].conDesvio++
    }
  }

  const etaResumen = (grupo) => ({
    ...resumirError(grupo.sesgo),
    porHorizonte: {
      menos500m: resumirError(grupo.porHorizonte.menos500),
      de500a1500m: resumirError(grupo.porHorizonte.de500a1500),
      mas1500m: resumirError(grupo.porHorizonte.mas1500),
    },
  })

  const resumirGrupo = (g) => ({
    pedidos: g.pedidos,
    conDesvio: g.conDesvio,
    desvioPct: pct(g.conDesvio, g.pedidos),
    errorLateralM: {
      ...resumen(g.laterales),
      sobre15mPct: pct(g.laterales.filter((v) => v > 15).length, g.laterales.length),
      sobre55mPct: pct(g.laterales.filter((v) => v > 55).length, g.laterales.length),
    },
    etaContraEntregadoAt: {
      rutaMasVelocidadReciente: resumirError(g.eta.rutaReciente.sesgo),
      rutaMas20kmh: resumirError(g.eta.rutaConstante20.sesgo),
      rectaPor13Mas20kmh: resumirError(g.eta.rectaConstante20.sesgo),
    },
  })

  const reporte = {
    generado: new Date().toISOString(),
    modo: CON_RUTA ? 'con-ruta-osrm' : 'sin-ruta',
    osrm: { base: OSRM_BASE, matchChunk: MATCH_CHUNK, matchRadius: MATCH_RADIUS },
    muestra: {
      escaneados: (data || []).length,
      elegibles: elegibles.length,
      sinHistorialUtil,
      analizados: muestra.length,
      analizadosConRuta,
      fallosRuta,
    },
    calidad: {
      puntosPorPedido: resumen(calidad.puntosPorPedido),
      duracionMin: resumen(calidad.duracionMin),
      huecosSeg: resumen(calidad.huecosSeg),
      huecosMas30sPct: pct(huecos30, huecosTotal),
      huecosMas120sPct: pct(huecos120, huecosTotal),
      velocidadImplicadaKmh: resumen(calidad.velocidadesKmh),
      pasosSobre60KmhPct: pct(pasosSobre60, calidad.velocidadesKmh.length),
      pasosSobre80KmhPct: pct(pasosSobre80, calidad.velocidadesKmh.length),
    },
    ruta: {
      longitudItinerarioKm: resumen(largosRutaKm),
      relacionItinerarioContraRecta:
        resumen(relacionesItinerarioRecta.length ? relacionesItinerarioRecta : relacionesRuta),
      recorridoRealKm: resumen(recorridosKm),
      relacionRecorridoContraItinerario: resumen(relacionesRecorridoRuta),
      paradasPreviasPorPedido: resumen(paradasPreviasPorPedido),
      tramosOsrmReales: tramosPedidosReales,
    },
    diagnosticoOrigenDestino: {
      primerPuntoAlLocalM: resumen(diagnostico.primerAlLocalM),
      primerPuntoAlDestinoM: resumen(diagnostico.primerAlDestinoM),
      ultimoPuntoAlDestinoM: resumen(diagnostico.ultimoAlDestinoM),
      minimaDistanciaAlDestinoM: resumen(diagnostico.minimaAlDestinoM),
      ultimos3PuntosAlDestinoM: resumen(diagnostico.ultimos3AlDestinoM),
      origen: { cercaDelLocal: origenCercaLocal, intermedio: origenIntermedio, cercaDelDestino: origenCercaDestino },
      cierreTrasLlegadaConfirmadaMin: resumen(diagnostico.demoraCierreMin),
      llegadasConfirmadas: diagnostico.demoraCierreMin.filter(Number.isFinite).length,
      confirmacionLlegadaSeg: resumen(diagnostico.confirmacionLlegadaSeg),
      centroLlegadaAlPinM: resumen(diagnostico.centroLlegadaAlPinM),
      avance: {
        retrocesoMaximoPorPedidoM: resumen(diagnostico.retrocesoMaximoPorPedidoM),
        puntosConRetrocesoPct: pct(puntosConRetroceso, laterales.length),
      },
    },
    suavizado: {
      errorLateralM: {
        ...resumen(lateralesSuavizados),
        sobre15mPct: pct(lateralesSuavizados.filter((v) => v > 15).length, lateralesSuavizados.length),
        sobre55mPct: pct(lateralesSuavizados.filter((v) => v > 55).length, lateralesSuavizados.length),
      },
      relacionRecorridoSuavizadoContraItinerario: resumen(relacionesRecorridoSuavizado),
    },
    progresoMonotono: {
      errorLateralM: {
        ...resumen(lateralesMonotonos),
        sobre15mPct: pct(lateralesMonotonos.filter((v) => v > 15).length, lateralesMonotonos.length),
        sobre55mPct: pct(lateralesMonotonos.filter((v) => v > 55).length, lateralesMonotonos.length),
      },
      errorLateralSuavizadoM: {
        ...resumen(lateralesMonotonosSuavizados),
        sobre15mPct: pct(lateralesMonotonosSuavizados.filter((v) => v > 15).length, lateralesMonotonosSuavizados.length),
        sobre55mPct: pct(lateralesMonotonosSuavizados.filter((v) => v > 55).length, lateralesMonotonosSuavizados.length),
      },
      retrocesoMaximoPorPedidoM: resumen(retrocesosMonotonosPorPedido),
      puntosConRetrocesoPct: pct(puntosConRetrocesoMono, lateralesMonotonos.length),
    },
    trackerConRecalculo: {
      errorLateralM: {
        ...resumen(lateralesRecalculados),
        sobre15mPct: pct(lateralesRecalculados.filter((v) => v > 15).length, lateralesRecalculados.length),
        sobre55mPct: pct(lateralesRecalculados.filter((v) => v > 55).length, lateralesRecalculados.length),
      },
      recalculosPorPedido: resumen(recalcsPorPedido),
      pedidosConRecalculo: recalcsPorPedido.filter((n) => n > 0).length,
      fallosRecalculo,
      retrocesoMaximoPorPedidoM: resumen(retrocesosTrackerPorPedido),
      puntosConRetrocesoPct: pct(puntosConRetrocesoTracker, lateralesRecalculados.length),
    },
    ajusteCallesOsrm: {
      pedidosIntentados: intentosAjuste,
      fallos: fallosAjuste,
      llamadas: llamadasAjuste,
      ultimoError: ultimoErrorAjuste,
      coberturaPct: resumen(coberturasAjuste),
      distanciaPegadoM: resumen(distanciasPegado),
      largoAjustadoKm: resumen(largosAjustadosKm),
      subtrazosPorPedido: resumen(subtrazosPorPedido),
    },
    clasificacion: {
      sinSolape: muestra.filter((v) => clasificacion(v) === 'sinSolape').length,
      conSolape: muestra.filter((v) => clasificacion(v) === 'conSolape').length,
      desconocida: muestra.filter((v) => clasificacion(v) === 'desconocida').length,
    },
    porSolape: {
      sinSolape: resumirGrupo(gruposMedicion.sinSolape),
      conSolape: resumirGrupo(gruposMedicion.conSolape),
      desconocida: resumirGrupo(gruposMedicion.desconocida),
    },
    errorLateralM: {
      ...resumen(laterales),
      sobre15mPct: pct(laterales.filter((v) => v > 15).length, laterales.length),
      sobre55mPct: pct(laterales.filter((v) => v > 55).length, laterales.length),
    },
    desvios: {
      pedidosConDesvioConfirmado: pedidosConDesvio,
      porcentaje: pct(pedidosConDesvio, analizadosConRuta),
    },
    etaContraEntregadoAt: {
      rutaMasVelocidadReciente: etaResumen(eta.rutaReciente),
      rutaMas20kmh: etaResumen(eta.rutaConstante20),
      rectaPor13Mas20kmh: etaResumen(eta.rectaConstante20),
    },
    advertencias: [
      'entregado_at marca el cierre administrativo: incluye el tiempo en la puerta y la espera hasta tocar entregar.',
      'La referencia se reconstruye como itinerario: origen en el primer punto desde el despacho y paradas previas entregadas dentro de la ventana, en orden real de cierre. Si el cadete hizo una parada que no figura como pedido entregado en esa ventana, la referencia sigue siendo imperfecta.',
      'El error lateral se mide contra el itinerario reconstruido, no contra la ruta exacta que vio el cadete en pantalla.',
      'La suma de segmentos del GPS crudo infla el recorrido por el zigzag entre lecturas: comparar siempre contra el recorrido suavizado.',
    ],
  }

  if (OUT) await writeFile(OUT, JSON.stringify(reporte, null, 2) + '\n', 'utf8')

  const fmt = (v, sufijo = '') => (v === null || v === undefined ? 'sin datos' : `${v}${sufijo}`)
  const lineaErr = (etiqueta, e) => console.log(`${etiqueta}: n=${e.n} sesgo=${fmt(e.sesgoSeg, ' s')} MAE=${fmt(e.maeSeg, ' s')} RMSE=${fmt(e.rmseSeg, ' s')} dentro2min=${fmt(e.dentro2minPct, '%')} dentro5min=${fmt(e.dentro5minPct, '%')}`)
  console.log('Medición de trayectorias (sólo lectura)')
  console.log(`Escaneados ${reporte.muestra.escaneados} · elegibles ${reporte.muestra.elegibles} · analizados ${reporte.muestra.analizados} · con ruta ${reporte.muestra.analizadosConRuta} · fallos de ruta ${reporte.muestra.fallosRuta}`)
  console.log(`Puntos/pedido p50=${fmt(calidad.puntosPorPedido.length ? resumen(calidad.puntosPorPedido).p50 : null)} · duración p50=${fmt(resumen(calidad.duracionMin).p50, ' min')} · hueco p95=${fmt(resumen(calidad.huecosSeg).p95, ' s')} · huecos>30s=${fmt(reporte.calidad.huecosMas30sPct, '%')} · huecos>120s=${fmt(reporte.calidad.huecosMas120sPct, '%')}`)
  console.log(`Velocidad implicada p50=${fmt(resumen(calidad.velocidadesKmh).p50, ' km/h')} p95=${fmt(resumen(calidad.velocidadesKmh).p95, ' km/h')}`)
  console.log(`Error lateral p50=${fmt(reporte.errorLateralM.p50, ' m')} p85=${fmt(reporte.errorLateralM.p85, ' m')} p95=${fmt(reporte.errorLateralM.p95, ' m')} max=${fmt(reporte.errorLateralM.max, ' m')} · >15m=${fmt(reporte.errorLateralM.sobre15mPct, '%')} · >55m=${fmt(reporte.errorLateralM.sobre55mPct, '%')}`)
  console.log(`Desvíos confirmados: ${pedidosConDesvio}/${analizadosConRuta} pedidos (${fmt(reporte.desvios.porcentaje, '%')})`)
  console.log('Origen/destino: primer punto al local p50=' + fmt(reporte.diagnosticoOrigenDestino.primerPuntoAlLocalM.p50, ' m') + ' · último al destino p50=' + fmt(reporte.diagnosticoOrigenDestino.ultimoPuntoAlDestinoM.p50, ' m') + ' p95=' + fmt(reporte.diagnosticoOrigenDestino.ultimoPuntoAlDestinoM.p95, ' m') + ' · mínima al destino p50=' + fmt(reporte.diagnosticoOrigenDestino.minimaDistanciaAlDestinoM.p50, ' m') + ' · cierre tras llegada confirmada p50=' + fmt(reporte.diagnosticoOrigenDestino.cierreTrasLlegadaConfirmadaMin.p50, ' min') + ' n=' + reporte.diagnosticoOrigenDestino.cierreTrasLlegadaConfirmadaMin.n + ' · origen cerca del local=' + reporte.diagnosticoOrigenDestino.origen.cercaDelLocal + '/' + analizadosConRuta + ' intermedio=' + reporte.diagnosticoOrigenDestino.origen.intermedio + ' cerca del destino=' + reporte.diagnosticoOrigenDestino.origen.cercaDelDestino)
  console.log('Suavizado (mediana de 3): lateral p50=' + fmt(reporte.suavizado.errorLateralM.p50, ' m') + ' p95=' + fmt(reporte.suavizado.errorLateralM.p95, ' m') + ' · >55m=' + fmt(reporte.suavizado.errorLateralM.sobre55mPct, '%') + ' · recorrido suavizado/itinerario p50=' + fmt(reporte.suavizado.relacionRecorridoSuavizadoContraItinerario.p50))
  console.log('Llegada/monótono: confirmación p50=' + fmt(reporte.diagnosticoOrigenDestino.confirmacionLlegadaSeg.p50, ' s') + ' · centro de llegada al pin p50=' + fmt(reporte.diagnosticoOrigenDestino.centroLlegadaAlPinM.p50, ' m') + ' · lateral monótono p50=' + fmt(reporte.progresoMonotono.errorLateralM.p50, ' m') + ' p95=' + fmt(reporte.progresoMonotono.errorLateralM.p95, ' m') + ' · monótono suavizado p50=' + fmt(reporte.progresoMonotono.errorLateralSuavizadoM.p50, ' m') + ' · retrocesos monótonos=' + fmt(reporte.progresoMonotono.puntosConRetrocesoPct, '%'))
  console.log('Tracker con recálculo: lateral p50=' + fmt(reporte.trackerConRecalculo.errorLateralM.p50, ' m') + ' p95=' + fmt(reporte.trackerConRecalculo.errorLateralM.p95, ' m') + ' · >55m=' + fmt(reporte.trackerConRecalculo.errorLateralM.sobre55mPct, '%') + ' · recálculos/pedido p50=' + fmt(reporte.trackerConRecalculo.recalculosPorPedido.p50) + ' pedidos con recálculo=' + reporte.trackerConRecalculo.pedidosConRecalculo + '/' + analizadosConRuta + ' retrocesos=' + fmt(reporte.trackerConRecalculo.puntosConRetrocesoPct, '%'))
  console.log('Ajuste a calles (OSRM match): cobertura p50=' + fmt(reporte.ajusteCallesOsrm.coberturaPct.p50, '%') + ' · pegado p50=' + fmt(reporte.ajusteCallesOsrm.distanciaPegadoM.p50, ' m') + ' p95=' + fmt(reporte.ajusteCallesOsrm.distanciaPegadoM.p95, ' m') + ' · subtrazos/pedido p50=' + fmt(reporte.ajusteCallesOsrm.subtrazosPorPedido.p50) + ' · fallos=' + reporte.ajusteCallesOsrm.fallos)
  console.log('Avance: retroceso máximo por pedido p50=' + fmt(reporte.diagnosticoOrigenDestino.avance.retrocesoMaximoPorPedidoM.p50, ' m') + ' · puntos con retroceso>10m=' + fmt(reporte.diagnosticoOrigenDestino.avance.puntosConRetrocesoPct, '%') + ' · pasos >60km/h=' + fmt(reporte.calidad.pasosSobre60KmhPct, '%') + ' >80km/h=' + fmt(reporte.calidad.pasosSobre80KmhPct, '%'))
  console.log('ETA contra entregado_at, sobre el itinerario reconstruido (error positivo = llegó más tarde de lo previsto):')
  lineaErr('  ruta + velocidad reciente', reporte.etaContraEntregadoAt.rutaMasVelocidadReciente)
  lineaErr('  ruta + 20 km/h          ', reporte.etaContraEntregadoAt.rutaMas20kmh)
  lineaErr('  recta×1,3 + 20 km/h     ', reporte.etaContraEntregadoAt.rectaPor13Mas20kmh)
  console.log('Por solape de entregas (sin solape = itinerario de un solo destino):')
  for (const clave of ['sinSolape', 'conSolape', 'desconocida']) {
    const g = reporte.porSolape[clave]
    const nombre = clave === 'sinSolape' ? 'sin solape  ' : clave === 'conSolape' ? 'con solape  ' : 'desconocida '
    console.log(`  ${nombre}: pedidos=${g.pedidos} lateral p50=${fmt(g.errorLateralM.p50, ' m')} p95=${fmt(g.errorLateralM.p95, ' m')} desvíos=${g.conDesvio} (${fmt(g.desvioPct, '%')}) ETA ruta+reciente MAE=${fmt(g.etaContraEntregadoAt.rutaMasVelocidadReciente.maeSeg, ' s')} sesgo=${fmt(g.etaContraEntregadoAt.rutaMasVelocidadReciente.sesgoSeg, ' s')}`)
  }
  console.log(`Itinerario p50=${fmt(reporte.ruta.longitudItinerarioKm.p50, ' km')} · recorrido real p50=${fmt(reporte.ruta.recorridoRealKm.p50, ' km')} · recorrido/itinerario p50=${fmt(reporte.ruta.relacionRecorridoContraItinerario.p50)} p95=${fmt(reporte.ruta.relacionRecorridoContraItinerario.p95)} · paradas previas p50=${fmt(reporte.ruta.paradasPreviasPorPedido.p50)}`)
  if (OUT) console.log(`Reporte JSON en ${OUT}`)
}

main().catch((error) => {
  console.error('Error en la medición:', error?.message || error)
  process.exitCode = 1
})