#!/usr/bin/env node
// Bloque 9A experimental: evaluación offline de detección de llegada y ETA.
// Usa escenarios sintéticos claramente identificados y, si existe, un perfil
// descriptivo del dataset histórico local. Sin red, Supabase ni coordenadas.

import { registerHooks } from 'node:module'
registerHooks({ resolve(s, c, n) { try { return n(s, c) } catch (e) { if (e?.code === 'ERR_MODULE_NOT_FOUND' && s.startsWith('.')) return n(s + '.ts', c); throw e } } })

import { readFile, stat, writeFile, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { crearEstimadorEtaReparto } = await import('../lib/eta-reparto.ts')
const { clasificarIntervaloHistorial, distanciaMetros, parsearDatasetHistorial } = await import('../lib/historial-recorridos.ts')

const args = process.argv.slice(2)
const opt = (n, d) => { const p = '--' + n + '='; const a = args.find(x => x.startsWith(p)); return a ? a.slice(p.length) : d }
const JSON_OUT = args.includes('--json')
const RAPIDO = args.includes('--rapido')
const SALIDA_ARG = opt('salida', '')
const ARCHIVO_ARG = opt('archivo', '')
const RAIZ = path.resolve(fileURLToPath(new URL('../', import.meta.url)))
const DIR = path.join(homedir(), '.chefsy', 'historial-local')
const LAT = -28.4628
const LNG = -65.7785

function salidaPrivada(archivo) {
  const abs = path.resolve(archivo)
  const rel = path.relative(RAIZ, abs)
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) throw new Error('El informe no puede guardarse dentro del repositorio')
  const pub = path.relative(path.join(RAIZ, 'public'), abs)
  if (pub === '' || (!pub.startsWith('..') && !path.isAbsolute(pub))) throw new Error('El informe no puede guardarse dentro de public/')
  return abs
}

const p = (norte, este = 0) => [
  LAT + norte / 111_320,
  LNG + este / (111_320 * Math.cos(LAT * Math.PI / 180)),
]
const q = (valores, pct) => {
  const a = valores.filter(Number.isFinite).sort((x, y) => x - y)
  if (!a.length) return null
  const i = (a.length - 1) * pct
  const lo = Math.floor(i), hi = Math.ceil(i)
  return lo === hi ? a[lo] : a[lo] + (a[hi] - a[lo]) * (i - lo)
}
const med = v => q(v, 0.5)
const red = (v, d = 2) => v === null || v === undefined || !Number.isFinite(v) ? null : +v.toFixed(d)
const rngDe = semilla => {
  let a = semilla >>> 0
  return () => {
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const gauss = rng => {
  const u = Math.max(1e-9, rng()), v = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

const ESCENARIOS = [
  { id: 'base_5s', velocidadMs: 6, intervaloMs: 5000, distanciaM: 1500, ruidoM: 0, precisionM: null, paradaMs: 0, lateralDestinoM: 0, esperaConfirmacion: true, semillaBase: 11 },
  { id: 'ruido_5s', velocidadMs: 6, intervaloMs: 5000, distanciaM: 1800, ruidoM: 8, precisionM: 15, paradaMs: 30000, lateralDestinoM: 0, esperaConfirmacion: true, semillaBase: 23 },
  { id: 'lento_2_5s', velocidadMs: 4, intervaloMs: 2500, distanciaM: 1200, ruidoM: 4, precisionM: 10, paradaMs: 40000, lateralDestinoM: 0, esperaConfirmacion: true, semillaBase: 37 },
  { id: 'rapido_8s', velocidadMs: 8, intervaloMs: 8000, distanciaM: 2200, ruidoM: 5, precisionM: 12, paradaMs: 0, lateralDestinoM: 0, esperaConfirmacion: true, semillaBase: 41 },
  { id: 'paso_sin_parar', velocidadMs: 10, intervaloMs: 2500, distanciaM: 1200, ruidoM: 2, precisionM: 8, paradaMs: 0, lateralDestinoM: 80, esPaso: true, esperaConfirmacion: false, semillaBase: 53 },
  { id: 'paso_lento', velocidadMs: 4, intervaloMs: 5000, distanciaM: 1200, ruidoM: 2, precisionM: 8, paradaMs: 0, lateralDestinoM: 0, esPaso: true, esperaConfirmacion: false, semillaBase: 71 },
  { id: 'semaforo_80m', velocidadMs: 6, intervaloMs: 5000, distanciaM: 1200, ruidoM: 2, precisionM: 8, paradaMs: 30000, lateralDestinoM: 0, esPaso: true, esperaConfirmacion: false, semillaBase: 73 },
  { id: 'precision_deficiente', velocidadMs: 6, intervaloMs: 5000, distanciaM: 1000, ruidoM: 15, precisionM: 90, paradaMs: 0, lateralDestinoM: 0, esperaConfirmacion: false, semillaBase: 67 },
]

const SIN_LOCAL = args.includes('--sin-local')
const RADIO_ENTRADA = 90
const PERMANENCIA = 15000

function trayectoriaSintetica(esc, semilla) {
  const rng = rngDe(esc.semillaBase * 1000 + semilla)
  const v = esc.velocidadMs
  const D = esc.distanciaM
  const mitad = esc.esPaso ? D - 80 : D / 2
  const t1 = (mitad / v) * 1000
  const tDestino = (D / v) * 1000 + esc.paradaMs
  const tEntrada = esc.esPaso ? null : esc.paradaMs + Math.max(0, (D - RADIO_ENTRADA) / v * 1000)
  const tConfirmacion = tEntrada === null ? null : tDestino + PERMANENCIA
  const norteEn = t => {
    if (t <= t1) return v * t / 1000
    if (t <= t1 + esc.paradaMs) return mitad
    if (esc.esPaso || t <= tDestino) return mitad + v * (t - t1 - esc.paradaMs) / 1000
    return D
  }
  const duracionMs = esc.esPaso ? (D + 500) / v * 1000 + esc.paradaMs : tDestino + PERMANENCIA + 25000
  const muestras = []
  for (let t = 0; t <= duracionMs + 1e-6; t += esc.intervaloMs) {
    const norte = norteEn(t)
    const ruidoN = esc.ruidoM > 0 ? gauss(rng) * esc.ruidoM : 0
    const ruidoE = esc.ruidoM > 0 ? gauss(rng) * esc.ruidoM : 0
    const [lat, lng] = p(norte + ruidoN, ruidoE)
    muestras.push({ t, lat, lng, ...(esc.precisionM !== null ? { precision: esc.precisionM } : {}) })
  }
  const [destLat, destLng] = p(D, esc.lateralDestinoM)
  const ruta = esc.esPaso ? [p(0), p(D + 500)] : [p(0), p(D)]
  return {
    muestras,
    destino: { lat: destLat, lng: destLng },
    ruta: ruta.map(pt => [pt[0], pt[1]]),
    tEntrada,
    tConfirmacion,
    tDestino,
  }
}

function evaluarSemilla(esc, semilla) {
  const tray = trayectoriaSintetica(esc, semilla)
  const estimador = crearEstimadorEtaReparto({
    destino: tray.destino,
    ruta: tray.ruta,
    opciones: { opcionesLlegada: { radioEntradaM: RADIO_ENTRADA, permanenciaMinMs: PERMANENCIA } },
  })
  let confirmadaEnMs = null
  let actualizaciones = 0
  let cpuMs = 0
  let sinDatos = 0
  const erroresLlegada = []
  const erroresConfirmacion = []
  const erroresConfirmacionAbs = []
  let rangoCubierto = 0
  let rangoTotal = 0
  let ultima = null
  for (const muestra of tray.muestras) {
    const t0 = performance.now()
    const est = estimador.actualizar(muestra)
    cpuMs += performance.now() - t0
    actualizaciones++
    ultima = est
    if (est.llegada.confirmada && confirmadaEnMs === null) {
      confirmadaEnMs = est.llegada.confirmadaEnMs
    }
    if (!esc.esPaso && tray.tEntrada !== null && tray.tConfirmacion !== null) {
      if (muestra.t < tray.tEntrada - 500) {
        if (est.etaLlegadaMs !== null) {
          erroresLlegada.push(est.etaLlegadaMs - (tray.tEntrada - muestra.t))
        } else {
          sinDatos++
        }
      }
      if (esc.esperaConfirmacion && muestra.t < tray.tConfirmacion - 500) {
        if (est.etaConfirmacionMs !== null && est.rangoMinMs !== null && est.rangoMaxMs !== null) {
          const real = tray.tConfirmacion - muestra.t
          erroresConfirmacion.push(est.etaConfirmacionMs - real)
          erroresConfirmacionAbs.push(Math.abs(est.etaConfirmacionMs - real))
          rangoTotal++
          if (real >= est.rangoMinMs && real <= est.rangoMaxMs) rangoCubierto++
        }
      }
    }
  }
  return {
    tray,
    confirmadaEnMs,
    ultima,
    actualizaciones,
    cpuMs,
    sinDatos,
    erroresLlegada,
    erroresConfirmacion,
    erroresConfirmacionAbs,
    rangoCubierto,
    rangoTotal,
  }
}

function resumirEscenario(esc, filas) {
  const semillas = filas.length
  const detectadas = filas.filter(f => f.confirmadaEnMs !== null)
  const confirmadas = detectadas.filter(f => esc.esperaConfirmacion && f.confirmadaEnMs >= f.tray.tDestino)
  const retrasosConfirmacion = confirmadas
    .filter(f => f.tray.tConfirmacion !== null)
    .map(f => f.confirmadaEnMs - f.tray.tConfirmacion)
  const retrasosEntrada = confirmadas
    .filter(f => f.tray.tEntrada !== null)
    .map(f => f.confirmadaEnMs - f.tray.tEntrada)
  const confirmadasConReposoCompleto = confirmadas.filter(f => f.confirmadaEnMs >= f.tray.tConfirmacion).length
  const permanenciasFisicas = confirmadas
    .filter(f => f.tray.tDestino !== null)
    .map(f => f.confirmadaEnMs - f.tray.tDestino)
  const anticipaciones = confirmadas
    .filter(f => f.confirmadaEnMs < f.tray.tConfirmacion)
    .map(f => f.tray.tConfirmacion - f.confirmadaEnMs)
  const erroresLlegada = filas.flatMap(f => f.erroresLlegada)
  const erroresConfirmacion = filas.flatMap(f => f.erroresConfirmacion)
  const erroresConfirmacionAbs = filas.flatMap(f => f.erroresConfirmacionAbs)
  const rangoCubierto = filas.reduce((n, f) => n + f.rangoCubierto, 0)
  const rangoTotal = filas.reduce((n, f) => n + f.rangoTotal, 0)
  const actualizaciones = filas.reduce((n, f) => n + f.actualizaciones, 0)
  const cpuMs = filas.reduce((n, f) => n + f.cpuMs, 0)
  const sinDatos = filas.reduce((n, f) => n + f.sinDatos, 0)
  const confirmaciones = confirmadas.length
  return {
    id: esc.id,
    semillas,
    escenario: {
      velocidadMs: esc.velocidadMs, intervaloMs: esc.intervaloMs, distanciaM: esc.distanciaM,
      ruidoM: esc.ruidoM, precisionM: esc.precisionM, paradaMs: esc.paradaMs,
      lateralDestinoM: esc.lateralDestinoM, esperaConfirmacion: esc.esperaConfirmacion,
    },
    confirmacionesEsperadas: esc.esperaConfirmacion ? semillas : 0,
    confirmaciones,
    falsosPositivos: detectadas.length - confirmaciones,
    anticipadas: confirmadas.filter(f => f.confirmadaEnMs < f.tray.tConfirmacion).length,
    confirmacionesPerdidas: esc.esperaConfirmacion ? semillas - confirmaciones : 0,
    retrasoConfirmacionMedianoMs: red(med(retrasosConfirmacion), 0),
    retrasoConfirmacionP90Ms: red(q(retrasosConfirmacion, 0.9), 0),
    retrasoDesdeEntradaMedianoMs: red(med(retrasosEntrada), 0),
    confirmadasConReposoCompleto,
    confirmadasAnticipadas: confirmadas.length - confirmadasConReposoCompleto,
    permanenciaFisicaMedianaMs: red(med(permanenciasFisicas), 0),
    permanenciaFisicaP90Ms: red(q(permanenciasFisicas, 0.9), 0),
    anticipacionRespectoAReposoMedianaMs: red(med(anticipaciones), 0),
    muestrasEtaLlegada: erroresLlegada.length,
    etaLlegadaMaeMs: red(erroresLlegada.length ? erroresLlegada.reduce((n, v) => n + Math.abs(v), 0) / erroresLlegada.length : null, 0),
    etaLlegadaSesgoMs: red(erroresLlegada.length ? erroresLlegada.reduce((n, v) => n + v, 0) / erroresLlegada.length : null, 0),
    etaLlegadaP90AbsMs: red(q(erroresLlegada.map(Math.abs), 0.9), 0),
    etaConfirmacionMaeMs: red(erroresConfirmacionAbs.length ? erroresConfirmacionAbs.reduce((n, v) => n + v, 0) / erroresConfirmacionAbs.length : null, 0),
    etaConfirmacionSesgoMs: red(erroresConfirmacion.length ? erroresConfirmacion.reduce((n, v) => n + v, 0) / erroresConfirmacion.length : null, 0),
    coberturaRangoPct: rangoTotal ? red(rangoCubierto / rangoTotal * 100, 1) : null,
    actualizaciones,
    sinDatos,
    cpuTotalMs: red(cpuMs, 2),
    cpuPromedioMsMuestra: red(actualizaciones ? cpuMs / actualizaciones : null, 4),
  }
}

async function perfilLocal() {
  if (SIN_LOCAL) return { disponible: false, motivo: 'omitido-por-flag' }
  let archivo = ARCHIVO_ARG ? path.resolve(ARCHIVO_ARG) : path.join(DIR, 'recorridos-2026-12-22-001.json')
  try { await stat(archivo) } catch { return { disponible: false, motivo: 'dataset-local-no-encontrado' } }
  const info = await stat(archivo)
  if (info.size > 10_000_000) return { disponible: false, motivo: 'dataset-demasiado-grande' }
  let dataset
  try { dataset = parsearDatasetHistorial(await readFile(archivo, 'utf8')) } catch { return { disponible: false, motivo: 'dataset-no-valido' } }
  const velocidades = []
  let movimientoM = 0, movimientoMs = 0, detencionMs = 0, huecoMs = 0, muestras = 0
  for (const r of dataset.recorridos) {
    muestras += r.muestras.length
    for (let i = 1; i < r.muestras.length; i++) {
      const a = r.muestras[i - 1], b = r.muestras[i]
      const dt = b.t - a.t
      const d = distanciaMetros(a, b)
      const clase = clasificarIntervaloHistorial(a, b)
      if (clase === 'movimiento') {
        movimientoM += d
        movimientoMs += dt
        if (dt > 0) velocidades.push(d / (dt / 1000))
      } else if (clase === 'detencion') detencionMs += dt
      else huecoMs += dt
    }
  }
  return {
    disponible: true,
    archivo: path.basename(archivo),
    recorridos: dataset.recorridos.length,
    muestras,
    distanciaMovimientoM: red(movimientoM, 1),
    tiempoMovimientoMs: Math.round(movimientoMs),
    velocidadMovimientoMedianaMs: red(med(velocidades), 2),
    velocidadMovimientoP90Ms: red(q(velocidades, 0.9), 2),
    tiempoDetencionMs: Math.round(detencionMs),
    tiempoHuecoMs: Math.round(huecoMs),
    nota: 'Perfil descriptivo local; el dataset no tiene destino ni entregado_at verificables para medir error ETA real.',
  }
}

async function main() {
  const inicio = performance.now()
  const semillas = RAPIDO ? 4 : 10
  const escenarios = []
  const perfil = await perfilLocal()
  const todas = escenarios
  const erroresLlegadaTotales = []
  const erroresConfirmacionAbsTotales = []
  let rangoCubierto = 0, rangoTotal = 0, actualizaciones = 0, cpuMs = 0
  for (const esc of ESCENARIOS) {
    const filas = []
    for (let s = 1; s <= semillas; s++) filas.push(evaluarSemilla(esc, s))
    escenarios.push(resumirEscenario(esc, filas))
    const esArrival = !esc.esPaso
    for (const f of filas) {
      if (esArrival) {
        erroresLlegadaTotales.push(...f.erroresLlegada.map(Math.abs))
        erroresConfirmacionAbsTotales.push(...f.erroresConfirmacionAbs)
        rangoCubierto += f.rangoCubierto
        rangoTotal += f.rangoTotal
      }
      actualizaciones += f.actualizaciones
      cpuMs += f.cpuMs
    }
  }
  const confirmacionesEsperadas = todas.reduce((n, e) => n + e.confirmacionesEsperadas, 0)
  const confirmaciones = todas.reduce((n, e) => n + e.confirmaciones, 0)
  const falsosPositivos = todas.reduce((n, e) => n + e.falsosPositivos, 0)
  const perdidas = todas.reduce((n, e) => n + e.confirmacionesPerdidas, 0)
  const duracionMs = performance.now() - inicio
  const reporte = {
    bloque: '9A experimental',
    advertencia: 'Escenarios sintéticos claramente identificados; no representan entregas reales ni activan producción.',
    semillas,
    escenarios,
    historialReal: {
      eta: 'N/D',
      motivo: 'El dataset local no contiene destinos verificables ni entregado_at; no se usa el ultimo GPS como destino ni se calibra contra entregado_at.',
    },
    sintesis: {
      anticipadas: todas.reduce((n, e) => n + e.anticipadas, 0),
      confirmacionesEsperadas,
      confirmaciones,
      falsosPositivos,
      confirmacionesPerdidas: perdidas,
      confirmadasConReposoCompleto: todas.reduce((n, e) => n + e.confirmadasConReposoCompleto, 0),
      confirmadasAnticipadasRespectoAReposo: todas.reduce((n, e) => n + e.confirmadasAnticipadas, 0),
      permanenciaFisicaMedianaMs: red(med(escenarios
        .filter(e => e.confirmadasConReposoCompleto + e.confirmadasAnticipadas > 0)
        .map(e => e.permanenciaFisicaMedianaMs)
        .filter(v => v !== null)), 0),
      etaLlegadaMaeMedioMs: red(erroresLlegadaTotales.length ? erroresLlegadaTotales.reduce((n, v) => n + v, 0) / erroresLlegadaTotales.length : null, 0),
      etaLlegadaP90AbsMs: red(q(erroresLlegadaTotales, 0.9), 0),
      etaConfirmacionMaeMedioMs: red(erroresConfirmacionAbsTotales.length ? erroresConfirmacionAbsTotales.reduce((n, v) => n + v, 0) / erroresConfirmacionAbsTotales.length : null, 0),
      coberturaRangoPct: rangoTotal ? red(rangoCubierto / rangoTotal * 100, 1) : null,
      actualizaciones,
      cpuTotalMs: red(cpuMs, 2),
      cpuPromedioMsMuestra: red(actualizaciones ? cpuMs / actualizaciones : null, 4),
      duracionEvaluacionMs: red(duracionMs, 1),
    },
    perfilLocal: perfil,
  }

  if (JSON_OUT) {
    const contenido = JSON.stringify(reporte, null, 2)
    if (SALIDA_ARG) {
      const salida = salidaPrivada(SALIDA_ARG)
      await mkdir(path.dirname(salida), { recursive: true, mode: 0o700 })
      await writeFile(salida, contenido, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      console.log('Evaluacion JSON escrita en ' + salida)
    } else process.stdout.write(contenido + String.fromCharCode(10))
    return
  }

  const NL = String.fromCharCode(10)
  const lineas = []
  lineas.push('# Evaluacion experimental 9A - deteccion de llegada y ETA')
  lineas.push('')
  lineas.push('- Escenarios sinteticos claramente identificados; no son entregas reales ni cambian produccion.')
  lineas.push('- Semillas por escenario: ' + semillas + '. Sin red, sin Supabase y sin coordenadas en el informe.')
  lineas.push('- Perfil local: ' + (perfil.disponible ? JSON.stringify(perfil) : 'no disponible (' + (perfil.motivo || 'sin datos') + ')'))
  lineas.push('')
  lineas.push('## Deteccion de llegada')
  lineas.push('Entrada al radio de 90 m y parada en destino se miden por separado. Referencia de confirmacion = parada + 15 s. Una deteccion antes de parar cuenta como falso positivo.')
  lineas.push('Confirmaciones despues de parar pero antes de 15 s de reposo: ' + reporte.sintesis.anticipadas +
    ' (con reposo completo: ' + reporte.sintesis.confirmadasConReposoCompleto + ' de ' + reporte.sintesis.confirmaciones + ').')
  lineas.push('')
  lineas.push('| Escenario | Esperadas | Confirmadas | Falsos positivos | Perdidas | Retraso confirmacion med. / P90 (ms) |')
  lineas.push('|' + '---|'.repeat(6))
  for (const e of escenarios) {
    lineas.push('| ' + [
      e.id, e.confirmacionesEsperadas, e.confirmaciones, e.falsosPositivos, e.confirmacionesPerdidas,
      (e.retrasoConfirmacionMedianoMs === null ? 'N/D' : e.retrasoConfirmacionMedianoMs) + ' / ' +
      (e.retrasoConfirmacionP90Ms === null ? 'N/D' : e.retrasoConfirmacionP90Ms),
    ].join(' | ') + ' |')
  }
  lineas.push('')
  lineas.push('## Entrada en zona vs permanencia fisica')
  lineas.push('La entrada al radio de 90 m se registra antes que la parada fisica en destino. La confirmacion referencia la parada fisica + 15 s de reposo; no se modifican esos tiempos de referencia.')
  lineas.push('')
  lineas.push('| Escenario | Confirmadas | Reposo completo | Anticipadas | Permanencia fisica med. / P90 (ms) | Anticipacion med. respecto a reposo (ms) |')
  lineas.push('|' + '---|'.repeat(6))
  for (const e of escenarios) {
    lineas.push('| ' + [
      e.id, e.confirmaciones, e.confirmadasConReposoCompleto, e.confirmadasAnticipadas,
      (e.permanenciaFisicaMedianaMs === null ? 'N/D' : e.permanenciaFisicaMedianaMs) + ' / ' +
      (e.permanenciaFisicaP90Ms === null ? 'N/D' : e.permanenciaFisicaP90Ms),
      e.anticipacionRespectoAReposoMedianaMs === null ? 'N/D' : e.anticipacionRespectoAReposoMedianaMs,
    ].join(' | ') + ' |')
  }
  lineas.push('')
  lineas.push('## Error ETA (solo escenarios con llegada definida)')
  lineas.push('')
  lineas.push('| Escenario | Muestras ETA | ETA llegada MAE / sesgo / P90 abs (ms) | ETA confirmacion MAE / sesgo (ms) | Cobertura rango | CPU prom. (ms/muestra) |')
  lineas.push('|' + '---|'.repeat(2) + '---:|---:|---:|---:|')
  for (const e of escenarios) {
    lineas.push('| ' + [
      e.id, e.muestrasEtaLlegada,
      (e.etaLlegadaMaeMs === null ? 'N/D' : e.etaLlegadaMaeMs) + ' / ' +
      (e.etaLlegadaSesgoMs === null ? 'N/D' : e.etaLlegadaSesgoMs) + ' / ' +
      (e.etaLlegadaP90AbsMs === null ? 'N/D' : e.etaLlegadaP90AbsMs),
      (e.etaConfirmacionMaeMs === null ? 'N/D' : e.etaConfirmacionMaeMs) + ' / ' +
      (e.etaConfirmacionSesgoMs === null ? 'N/D' : e.etaConfirmacionSesgoMs),
      e.coberturaRangoPct === null ? 'N/D' : e.coberturaRangoPct + '%',
      e.cpuPromedioMsMuestra === null ? 'N/D' : e.cpuPromedioMsMuestra,
    ].join(' | ') + ' |')
  }
  lineas.push('')
  lineas.push('## Sintesis')
  lineas.push('- Llegada: ' + reporte.sintesis.confirmaciones + '/' + reporte.sintesis.confirmacionesEsperadas +
    ' confirmaciones esperadas; falsos positivos ' + reporte.sintesis.falsosPositivos +
    '; confirmaciones perdidas ' + reporte.sintesis.confirmacionesPerdidas + '.')
  lineas.push('- Historial real: ETA N/D. ' + reporte.historialReal.motivo)
  lineas.push('- ETA llegada MAE ' + (reporte.sintesis.etaLlegadaMaeMedioMs === null ? 'N/D' : reporte.sintesis.etaLlegadaMaeMedioMs) +
    ' ms, P90 abs ' + (reporte.sintesis.etaLlegadaP90AbsMs === null ? 'N/D' : reporte.sintesis.etaLlegadaP90AbsMs) +
    ' ms; ETA confirmacion MAE ' + (reporte.sintesis.etaConfirmacionMaeMedioMs === null ? 'N/D' : reporte.sintesis.etaConfirmacionMaeMedioMs) +
    ' ms; cobertura rango ' + (reporte.sintesis.coberturaRangoPct === null ? 'N/D' : reporte.sintesis.coberturaRangoPct) + '%.')
  lineas.push('- CPU: ' + reporte.sintesis.actualizaciones + ' actualizaciones, ' + reporte.sintesis.cpuPromedioMsMuestra +
    ' ms/muestra promedio; evaluacion total ' + reporte.sintesis.duracionEvaluacionMs + ' ms.')
  lineas.push('')
  lineas.push('## Limites')
  lineas.push('- Escenarios sinteticos; la trayectoria, ruido y paradas no sustituyen una prueba de campo en iPhone.')
  lineas.push('- El dataset local no tiene destino ni entregado_at verificables; el perfil local es solo descriptivo de velocidades.')
  lineas.push('- No se modifica produccion, ni el perfil 0.80, ni OSRM, ni se realizan consultas a Supabase.')
  lineas.push('')
  const contenido = lineas.join(NL)
  if (SALIDA_ARG) {
    const salida = salidaPrivada(SALIDA_ARG)
    await mkdir(path.dirname(salida), { recursive: true, mode: 0o700 })
    await writeFile(salida, contenido, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    console.log('Evaluacion escrita en ' + salida + ' (' + Buffer.byteLength(contenido) + ' bytes)')
  } else process.stdout.write(contenido + NL)
}

main().catch(error => {
  console.error('Error: ' + String(error?.message || error))
  process.exitCode = 1
})
