// Bloque 9C.3 experimental: banco offline de validación con recorridos reales.
// Evalúa de forma causal el detector/estimador 9A contra una referencia
// retrospectiva independiente (etiquetada como aproximación). Sin red, sin
// Supabase y sin entregar automáticamente ningún pedido.

import {
  crearEstimadorEtaReparto,
  type EstadoEtaReparto,
  type EstimacionEtaReparto,
} from './eta-reparto'
import {
  distanciaEntrePuntosM,
  type MuestraLlegada,
  type PuntoLlegada,
} from './deteccion-llegada'
import type { DatasetHistorial, RecorridoHistorial } from './historial-recorridos'

export const BLOQUE_VALIDACION_TERRENO = '9C.3 banco offline experimental'

export const RADIO_ENTRADA_TERRENO_M = 90
export const RADIO_ZONA_AMPLIADA_TERRENO_M = 150
export const RADIO_CENTRO_REFERENCIA_M = 60
export const PERMANENCIA_REFERENCIA_MS = 15_000
export const DISPERSION_REFERENCIA_M = 28
export const DESPLAZAMIENTO_REFERENCIA_M = 18
export const VELOCIDAD_QUIETO_REFERENCIA_MS = 1.8
export const DISTANCIA_PASO_QUIETO_REFERENCIA_M = 20
export const HUECO_MAXIMO_REFERENCIA_MS = 60_000
export const MUESTRAS_MINIMAS_REFERENCIA = 3
export const MIN_MUESTRAS_SENAL = 3
export const MAX_HUECO_SENAL_MS = 120_000
export const MAX_CADENCIA_SENAL_MS = 45_000
export const VENTANA_HORIZONTE_MINIMA_MS = 90_000

export const HORIZONTES_ETA_MS = [600_000, 300_000, 180_000, 120_000, 60_000] as const
export type HorizonteEtaMs = (typeof HORIZONTES_ETA_MS)[number]

export function etiquetaHorizonte(ms: number): string {
  switch (ms) {
    case 600_000: return '10 min'
    case 300_000: return '5 min'
    case 180_000: return '3 min'
    case 120_000: return '2 min'
    case 60_000: return '1 min'
    default: return Math.round(ms / 1000) + ' s'
  }
}

export const BUCKETS_RESTANTE = ['mas-5min', '2a5min', '1a2min', 'menos-1min'] as const
export type BucketRestante = (typeof BUCKETS_RESTANTE)[number]

export const BUCKETS_CADENCIA = ['le-3s', '3a6s', '6a12s', 'mas12s', 'sin-cadencia'] as const
export type BucketCadencia = (typeof BUCKETS_CADENCIA)[number]

export type EstadoReferenciaRetrospectiva = 'disponible' | 'sin-parada' | 'indeterminado' | 'sin-destino'
export type CategoriaValidacion =
  | 'sin-destino'
  | 'senal-insuficiente'
  | 'referencia-disponible'
  | 'sin-parada'
  | 'indeterminado'

export type ReferenciaRetrospectiva = {
  estado: EstadoReferenciaRetrospectiva
  disponible: boolean
  centro: PuntoLlegada | null
  entradaRadioMs: number | null
  primeraDetencionCompatibleMs: number | null
  reposo15sMs: number | null
  permanenciaFisicaMs: number | null
  distanciaCentroDestinoM: number | null
  muestrasEnParada: number
  paradasCompatibles: number
  truncadaAlFinal: boolean
  motivo: string
}

export type LlegadaEstimada = {
  entradaEnMs: number | null
  confirmada: boolean
  confirmadaEnMs: number | null
  centroZona: PuntoLlegada | null
  posicionConfirmacion: PuntoLlegada | null
  estadoFinal: EstadoEtaReparto
  motivoFinal: string
  muestrasAceptadas: number
  muestrasRechazadas: number
}

export type EntregaAdministrativa = {
  disponible: boolean
  entregadoMs: number | null
  enCaminoMs: number | null
  ordenEntrega: number | null
  tRelEntregadoMs: number | null
  nota: string
}

export type ObservacionEta = {
  tipo: 'llegada' | 'confirmacion'
  errorMs: number
  cubierto: boolean | null
  horizonteMs: number | null
  bucketRestante: BucketRestante
  cadenciaBucket: BucketCadencia
  grupo: 'individual' | 'simultaneo'
  split: 'calibracion' | 'validacion'
  peso: number
}

export type MetricasEta = {
  n: number
  pesoTotal: number
  maeMs: number | null
  medianaMs: number | null
  p90Ms: number | null
  p95Ms: number | null
  sesgoMedioMs: number | null
  adelantoMedioMs: number | null
  retrasoMedioMs: number | null
  adelantoPct: number | null
  retrasoPct: number | null
  coberturaPct: number | null
  nCobertura: number
}

export type RevisionManual = {
  sugerida: boolean
  motivos: string[]
}

export type EvaluacionRecorridoValidacion = {
  id: string
  categoria: CategoriaValidacion
  destinoVerificable: boolean
  destino: PuntoLlegada | null
  inicioMs: number
  finMs: number
  duracionMs: number
  puntos: number
  cadenciaMedianaMs: number | null
  bucketCadencia: BucketCadencia
  senalInsuficiente: boolean
  referencia: ReferenciaRetrospectiva
  llegadaEstimada: LlegadaEstimada
  entregaAdministrativa: EntregaAdministrativa
  falsosPositivos: number
  llegadaPerdida: boolean
  confirmacionAnticipada: boolean
  reposoFisicoCompleto: boolean
  anticipacionMs: number | null
  anticipacionRespectoAReposoMs: number | null
  revisionManual: RevisionManual
  grupoTrayectoria: string | null
  etiquetas: string[]
  peso: number
  split: 'calibracion' | 'validacion'
  observaciones: ObservacionEta[]
}

export type GrupoMetricasEta = {
  llegada: MetricasEta
  confirmacion: MetricasEta
}

export type ResultadoValidacionTerreno = {
  bloque: string
  notaReferencia: string
  totalRecorridos: number
  conDestinoVerificable: number
  sinDestino: number
  referenciasDisponibles: number
  sinParada: number
  indeterminados: number
  senalInsuficiente: number
  falsosPositivos: number
  llegadasPerdidas: number
  confirmacionesAnticipadas: number
  confirmacionesReposoCompleto: number
  anticipacionRespectoAReposoMedianaMs: number | null
  revisionManual: number
  metricas: {
    llegada: MetricasEta
    confirmacion: MetricasEta
    horizontes: (GrupoMetricasEta & { horizonteMs: HorizonteEtaMs; etiqueta: string })[]
    porTiempoRestante: (GrupoMetricasEta & { bucket: BucketRestante })[]
    porCadencia: (GrupoMetricasEta & { bucket: BucketCadencia })[]
    individual: GrupoMetricasEta
    simultaneo: GrupoMetricasEta
    calibracion: GrupoMetricasEta
    validacion: GrupoMetricasEta
  }
  recorridos: EvaluacionRecorridoValidacion[]
}

const redondear = (valor: number | null, decimales = 2): number | null =>
  valor === null || !Number.isFinite(valor) ? null : Number(valor.toFixed(decimales))

const mediana = (valores: number[]): number | null => {
  if (!valores.length) return null
  const ordenados = [...valores].sort((a, b) => a - b)
  const mitad = Math.floor(ordenados.length / 2)
  return ordenados.length % 2 === 1
    ? ordenados[mitad]
    : (ordenados[mitad - 1] + ordenados[mitad]) / 2
}

const cuantilPonderado = (valores: { valor: number; peso: number }[], q: number): number | null => {
  const validos = valores.filter(v => Number.isFinite(v.valor) && Number.isFinite(v.peso) && v.peso > 0)
  if (!validos.length) return null
  const ordenados = [...validos].sort((a, b) => a.valor - b.valor)
  const total = ordenados.reduce((s, v) => s + v.peso, 0)
  if (!(total > 0)) return null
  const objetivo = q * total
  let acumulado = 0
  for (const item of ordenados) {
    acumulado += item.peso
    if (acumulado >= objetivo) return item.valor
  }
  return ordenados[ordenados.length - 1].valor
}

const promedioPonderado = (valores: { valor: number; peso: number }[]): number | null => {
  const validos = valores.filter(v => Number.isFinite(v.valor) && Number.isFinite(v.peso) && v.peso > 0)
  if (!validos.length) return null
  const total = validos.reduce((s, v) => s + v.peso, 0)
  return total > 0 ? validos.reduce((s, v) => s + v.valor * v.peso, 0) / total : null
}

export function resumirObservacionesEta(observaciones: ObservacionEta[]): MetricasEta {
  const n = observaciones.length
  const pesoTotal = observaciones.reduce((s, o) => s + (Number.isFinite(o.peso) && o.peso > 0 ? o.peso : 0), 0)
  if (!n || !(pesoTotal > 0)) {
    return {
      n: 0, pesoTotal: 0, maeMs: null, medianaMs: null, p90Ms: null, p95Ms: null,
      sesgoMedioMs: null, adelantoMedioMs: null, retrasoMedioMs: null,
      adelantoPct: null, retrasoPct: null, coberturaPct: null, nCobertura: 0,
    }
  }
  const valores = observaciones.map(o => ({ valor: o.errorMs, peso: o.peso }))
  const absolutos = observaciones.map(o => ({ valor: Math.abs(o.errorMs), peso: o.peso }))
  const adelantos = observaciones.filter(o => o.errorMs < 0).map(o => ({ valor: Math.abs(o.errorMs), peso: o.peso }))
  const retrasos = observaciones.filter(o => o.errorMs > 0).map(o => ({ valor: o.errorMs, peso: o.peso }))
  const pesoAdelanto = adelantos.reduce((s, v) => s + v.peso, 0)
  const pesoRetraso = retrasos.reduce((s, v) => s + v.peso, 0)
  const conCobertura = observaciones.filter(o => o.cubierto !== null)
  const pesoCobertura = conCobertura.reduce((s, o) => s + o.peso, 0)
  const pesoCubierto = conCobertura.filter(o => o.cubierto === true).reduce((s, o) => s + o.peso, 0)
  return {
    n,
    pesoTotal: redondear(pesoTotal, 4)!,
    maeMs: redondear(promedioPonderado(absolutos)),
    medianaMs: redondear(cuantilPonderado(absolutos, 0.5)),
    p90Ms: redondear(cuantilPonderado(absolutos, 0.9)),
    p95Ms: redondear(cuantilPonderado(absolutos, 0.95)),
    sesgoMedioMs: redondear(promedioPonderado(valores)),
    adelantoMedioMs: redondear(promedioPonderado(adelantos)),
    retrasoMedioMs: redondear(promedioPonderado(retrasos)),
    adelantoPct: redondear((pesoAdelanto / pesoTotal) * 100),
    retrasoPct: redondear((pesoRetraso / pesoTotal) * 100),
    coberturaPct: pesoCobertura > 0 ? redondear((pesoCubierto / pesoCobertura) * 100) : null,
    nCobertura: conCobertura.length,
  }
}

export function bucketRestante(ms: number): BucketRestante {
  if (ms > 300_000) return 'mas-5min'
  if (ms > 120_000) return '2a5min'
  if (ms > 60_000) return '1a2min'
  return 'menos-1min'
}

export function bucketCadencia(ms: number | null): BucketCadencia {
  if (ms === null || !Number.isFinite(ms)) return 'sin-cadencia'
  if (ms <= 3_000) return 'le-3s'
  if (ms <= 6_000) return '3a6s'
  if (ms <= 12_000) return '6a12s'
  return 'mas12s'
}

function hashEstable(texto: string): number {
  let h = 2166136261
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function splitValidacion(clave: string): 'calibracion' | 'validacion' {
  return hashEstable(clave) % 2 === 0 ? 'calibracion' : 'validacion'
}

function intervaloQuieto(a: MuestraLlegada, b: MuestraLlegada): boolean {
  const dt = b.t - a.t
  if (!(dt > 0) || dt > HUECO_MAXIMO_REFERENCIA_MS) return false
  const distancia = distanciaEntrePuntosM(a, b)
  if (distancia > DISTANCIA_PASO_QUIETO_REFERENCIA_M) return false
  return distancia / (dt / 1000) <= VELOCIDAD_QUIETO_REFERENCIA_MS
}

export function construirReferenciaRetrospectiva(
  muestras: MuestraLlegada[],
  destino: PuntoLlegada | null,
): ReferenciaRetrospectiva {
  if (!destino) {
    return {
      estado: 'sin-destino', disponible: false, centro: null, entradaRadioMs: null,
      primeraDetencionCompatibleMs: null, reposo15sMs: null, permanenciaFisicaMs: null,
      distanciaCentroDestinoM: null, muestrasEnParada: 0, paradasCompatibles: 0,
      truncadaAlFinal: false, motivo: 'Sin destino verificable; ETA N/D.',
    }
  }
  if (muestras.length < MUESTRAS_MINIMAS_REFERENCIA) {
    return {
      estado: 'indeterminado', disponible: false, centro: null, entradaRadioMs: null,
      primeraDetencionCompatibleMs: null, reposo15sMs: null, permanenciaFisicaMs: null,
      distanciaCentroDestinoM: null, muestrasEnParada: 0, paradasCompatibles: 0,
      truncadaAlFinal: false, motivo: 'Menos de ' + MUESTRAS_MINIMAS_REFERENCIA + ' muestras: evidencia insuficiente.',
    }
  }
  const distancias = muestras.map(m => distanciaEntrePuntosM(m, destino))
  let entradaIdx = -1
  for (let i = 0; i < muestras.length; i++) {
    if (distancias[i] <= RADIO_ENTRADA_TERRENO_M) {
      entradaIdx = i
      break
    }
  }
  const entradaRadioMs = entradaIdx >= 0 ? muestras[entradaIdx].t : null

  type ParadaCandidata = {
    inicioIdx: number
    finIdx: number
    inicioMs: number
    finMs: number
    muestras: number
    centro: PuntoLlegada
    distanciaCentroM: number
    dispersionM: number
    desplazamientoNetoM: number
  }
  const candidatas: ParadaCandidata[] = []
  let inicioRun = 0
  for (let i = 1; i <= muestras.length; i++) {
    const sigueQuieto = i < muestras.length && intervaloQuieto(muestras[i - 1], muestras[i])
    if (sigueQuieto) continue
    const finRun = i - 1
    const cantidad = finRun - inicioRun + 1
    const inicio = muestras[inicioRun]
    const fin = muestras[finRun]
    if (cantidad >= MUESTRAS_MINIMAS_REFERENCIA &&
        fin.t - inicio.t >= PERMANENCIA_REFERENCIA_MS) {
      const tramo = muestras.slice(inicioRun, finRun + 1)
      const latMediana = mediana(tramo.map(m => m.lat))
      const lngMediana = mediana(tramo.map(m => m.lng))
      if (latMediana !== null && lngMediana !== null) {
        const centro: PuntoLlegada = { lat: latMediana, lng: lngMediana }
        const dispersion = Math.max(...tramo.map(m => distanciaEntrePuntosM(m, centro)))
        const desplazamiento = distanciaEntrePuntosM(inicio, fin)
        const distanciaCentro = distanciaEntrePuntosM(centro, destino)
        if (dispersion <= DISPERSION_REFERENCIA_M &&
            desplazamiento <= DESPLAZAMIENTO_REFERENCIA_M &&
            distanciaCentro <= RADIO_CENTRO_REFERENCIA_M) {
          candidatas.push({
            inicioIdx: inicioRun,
            finIdx: finRun,
            inicioMs: inicio.t,
            finMs: fin.t,
            muestras: cantidad,
            centro,
            distanciaCentroM: distanciaCentro,
            dispersionM: dispersion,
            desplazamientoNetoM: desplazamiento,
          })
        }
      }
    }
    inicioRun = i
  }

  if (candidatas.length) {
    const elegida = candidatas[0]
    const permanencia = elegida.finMs - elegida.inicioMs
    return {
      estado: 'disponible',
      disponible: true,
      centro: elegida.centro,
      entradaRadioMs,
      primeraDetencionCompatibleMs: elegida.inicioMs,
      reposo15sMs: elegida.inicioMs + PERMANENCIA_REFERENCIA_MS,
      permanenciaFisicaMs: permanencia,
      distanciaCentroDestinoM: redondear(elegida.distanciaCentroM, 2),
      muestrasEnParada: elegida.muestras,
      paradasCompatibles: candidatas.length,
      truncadaAlFinal: elegida.finIdx === muestras.length - 1,
      motivo: 'Parada retrospectiva aproximada (dispersión ' + redondear(elegida.dispersionM, 1) +
        ' m, desplazamiento ' + redondear(elegida.desplazamientoNetoM, 1) + ' m).',
    }
  }

  const posteriores = entradaIdx >= 0 ? muestras.slice(entradaIdx) : muestras
  const evidenciaSuficiente = posteriores.length >= MUESTRAS_MINIMAS_REFERENCIA &&
    posteriores[posteriores.length - 1].t - posteriores[0].t >= 30_000
  return {
    estado: evidenciaSuficiente ? 'sin-parada' : 'indeterminado',
    disponible: false,
    centro: null,
    entradaRadioMs,
    primeraDetencionCompatibleMs: null,
    reposo15sMs: null,
    permanenciaFisicaMs: null,
    distanciaCentroDestinoM: null,
    muestrasEnParada: 0,
    paradasCompatibles: 0,
    truncadaAlFinal: false,
    motivo: evidenciaSuficiente
      ? 'Evidencia posterior sin parada compatible dentro de 60 m del destino.'
      : 'Evidencia insuficiente para decidir si hubo parada en destino.',
  }
}

function metricasCadencia(muestras: MuestraLlegada[]): { medianaMs: number | null; maxMs: number | null } {
  if (muestras.length < 2) return { medianaMs: null, maxMs: null }
  const intervalos: number[] = []
  let maxMs = 0
  for (let i = 1; i < muestras.length; i++) {
    const dt = muestras[i].t - muestras[i - 1].t
    if (dt > 0) {
      intervalos.push(dt)
      if (dt > maxMs) maxMs = dt
    }
  }
  return { medianaMs: mediana(intervalos), maxMs: intervalos.length ? maxMs : null }
}

type CandidatoHorizonte = {
  errorMs: number
  cubierto: boolean | null
}

export function evaluarRecorridoValidacion(
  recorrido: RecorridoHistorial,
  opciones: { peso?: number } = {},
): EvaluacionRecorridoValidacion {
  const muestras: MuestraLlegada[] = recorrido.muestras.map(m => ({
    t: m.t, lat: m.lat, lng: m.lng,
    ...(m.precision !== undefined ? { precision: m.precision } : {}),
  }))
  const inicioMs = muestras[0]?.t ?? 0
  const finMs = muestras[muestras.length - 1]?.t ?? inicioMs
  const duracionMs = Math.max(0, finMs - inicioMs)
  const destino = recorrido.destino ? { ...recorrido.destino } : null
  const { medianaMs: cadenciaMedianaMs, maxMs: maxGapMs } = metricasCadencia(muestras)
  const senalInsuficiente = muestras.length < MIN_MUESTRAS_SENAL ||
    (maxGapMs !== null && maxGapMs > MAX_HUECO_SENAL_MS) ||
    (cadenciaMedianaMs !== null && cadenciaMedianaMs > MAX_CADENCIA_SENAL_MS)
  const bucketCad = bucketCadencia(cadenciaMedianaMs)
  const peso = Number.isFinite(opciones.peso) && (opciones.peso ?? 0) > 0 ? opciones.peso! : 1
  const grupo: 'individual' | 'simultaneo' = recorrido.etiquetas.includes('simultaneo') ? 'simultaneo' : 'individual'
  const grupoTrayectoria = recorrido.grupoTrayectoria ?? null
  const split = splitValidacion(grupoTrayectoria ?? recorrido.id)

  const referencia = senalInsuficiente && destino
    ? {
        ...construirReferenciaRetrospectiva(muestras, destino),
        estado: 'indeterminado' as const,
        disponible: false,
        motivo: 'Señal insuficiente: menos de ' + MIN_MUESTRAS_SENAL + ' muestras, cadencia > ' +
          MAX_CADENCIA_SENAL_MS / 1000 + ' s o hueco > ' + MAX_HUECO_SENAL_MS / 1000 + ' s.',
      }
    : construirReferenciaRetrospectiva(muestras, destino)

  const entregaAdministrativa: EntregaAdministrativa = {
    disponible: typeof recorrido.entregadoMs === 'number' && Number.isFinite(recorrido.entregadoMs),
    entregadoMs: typeof recorrido.entregadoMs === 'number' ? recorrido.entregadoMs : null,
    enCaminoMs: typeof recorrido.enCaminoMs === 'number' ? recorrido.enCaminoMs : null,
    ordenEntrega: typeof recorrido.ordenEntrega === 'number' ? recorrido.ordenEntrega : null,
    tRelEntregadoMs: typeof recorrido.entregadoMs === 'number' && Number.isFinite(recorrido.entregadoMs)
      ? recorrido.entregadoMs - inicioMs
      : null,
    nota: 'Hora administrativa observada; se muestra por separado y no se usa como verdad física ni para calibrar.',
  }

  if (!destino) {
    return {
      id: recorrido.id,
      categoria: 'sin-destino',
      destinoVerificable: false,
      destino: null,
      inicioMs, finMs, duracionMs,
      puntos: muestras.length,
      cadenciaMedianaMs,
      bucketCadencia: bucketCad,
      senalInsuficiente,
      referencia,
      llegadaEstimada: {
        entradaEnMs: null, confirmada: false, confirmadaEnMs: null, centroZona: null,
        posicionConfirmacion: null, estadoFinal: 'sin-datos', motivoFinal: 'sin-destino',
        muestrasAceptadas: 0, muestrasRechazadas: 0,
      },
      entregaAdministrativa,
      falsosPositivos: 0,
      llegadaPerdida: false,
      confirmacionAnticipada: false,
      reposoFisicoCompleto: false,
      anticipacionMs: null,
      anticipacionRespectoAReposoMs: null,
      revisionManual: { sugerida: false, motivos: [] },
      grupoTrayectoria,
      etiquetas: [...recorrido.etiquetas],
      peso,
      split,
      observaciones: [],
    }
  }

  const estimador = crearEstimadorEtaReparto({ destino, ruta: null })
  let entradaEnMs: number | null = null
  let confirmadaEnMs: number | null = null
  let centroZona: PuntoLlegada | null = null
  let posicionConfirmacion: PuntoLlegada | null = null
  let estadoFinal: EstadoEtaReparto = 'sin-datos'
  let motivoFinal = 'sin-datos'
  let muestrasAceptadas = 0
  let muestrasRechazadas = 0
  const observaciones: ObservacionEta[] = []
  const candidatosHorizonte = new Map<string, CandidatoHorizonte>()
  const ventanaHorizonte = Math.max(VENTANA_HORIZONTE_MINIMA_MS, (cadenciaMedianaMs ?? 0) * 2)
  const registrarObservacion = (
    tipo: 'llegada' | 'confirmacion',
    errorMs: number,
    cubierto: boolean | null,
    horizonteMs: number | null,
    restanteMs: number,
  ) => {
    if (!Number.isFinite(errorMs)) return
    observaciones.push({
      tipo,
      errorMs,
      cubierto,
      horizonteMs,
      bucketRestante: bucketRestante(restanteMs),
      cadenciaBucket: bucketCad,
      grupo,
      split,
      peso,
    })
  }

  for (const muestra of muestras) {
    const estimacion: EstimacionEtaReparto = estimador.actualizar(muestra)
    if (estimacion.aceptada) muestrasAceptadas++
    else muestrasRechazadas++
    estadoFinal = estimacion.estado
    motivoFinal = estimacion.motivo
    if (estimacion.llegada.entradaEnMs !== null && entradaEnMs === null) {
      entradaEnMs = estimacion.llegada.entradaEnMs
    }
    if (estimacion.llegada.confirmada && confirmadaEnMs === null) {
      confirmadaEnMs = estimacion.llegada.confirmadaEnMs ?? muestra.t
      centroZona = estimacion.llegada.centroZona
      posicionConfirmacion = { lat: muestra.lat, lng: muestra.lng }
    }
    if (!estimacion.aceptada || senalInsuficiente) continue

    const objetivos: { tipo: 'llegada' | 'confirmacion'; ms: number | null }[] = [
      { tipo: 'llegada', ms: referencia.entradaRadioMs },
      { tipo: 'confirmacion', ms: referencia.reposo15sMs },
    ]
    for (const objetivo of objetivos) {
      if (objetivo.ms === null) continue
      const restante = objetivo.ms - muestra.t
      if (restante <= 0) continue
      const eta = objetivo.tipo === 'llegada' ? estimacion.etaLlegadaMs : estimacion.etaConfirmacionMs
      if (eta === null || !Number.isFinite(eta)) continue
      const errorMs = (muestra.t + eta) - objetivo.ms
      let cubierto: boolean | null = null
      if (objetivo.tipo === 'confirmacion' && estimacion.rangoMinMs !== null && estimacion.rangoMaxMs !== null) {
        // Los dos límites ya son duraciones desde la muestra, como en el banco 9A.
        cubierto = restante >= estimacion.rangoMinMs && restante <= estimacion.rangoMaxMs
      }
      registrarObservacion(objetivo.tipo, errorMs, cubierto, null, restante)

      for (const horizonteMs of HORIZONTES_ETA_MS) {
        if (restante < horizonteMs || restante > horizonteMs + ventanaHorizonte) continue
        const clave = objetivo.tipo + ':' + horizonteMs
        candidatosHorizonte.set(clave, { errorMs, cubierto })
      }
    }
  }

  for (const [clave, candidato] of candidatosHorizonte) {
    const [tipo, horizonteTexto] = clave.split(':')
    const horizonteMs = Number(horizonteTexto) as HorizonteEtaMs
    registrarObservacion(
      tipo as 'llegada' | 'confirmacion',
      candidato.errorMs,
      candidato.cubierto,
      horizonteMs,
      horizonteMs,
    )
  }

  let categoria: CategoriaValidacion
  if (senalInsuficiente) categoria = 'senal-insuficiente'
  else if (referencia.disponible) categoria = 'referencia-disponible'
  else if (referencia.estado === 'sin-parada') categoria = 'sin-parada'
  else categoria = 'indeterminado'

  const falsosPositivos = categoria === 'sin-parada' && confirmadaEnMs !== null ? 1 : 0
  const llegadaPerdida = categoria === 'referencia-disponible' && confirmadaEnMs === null
  const confirmacionAnticipada = referencia.disponible && confirmadaEnMs !== null &&
    referencia.reposo15sMs !== null && confirmadaEnMs < referencia.reposo15sMs
  const reposoFisicoCompleto = referencia.disponible && confirmadaEnMs !== null &&
    referencia.reposo15sMs !== null && confirmadaEnMs >= referencia.reposo15sMs
  const anticipacionRespectoAReposoMs = referencia.disponible && confirmadaEnMs !== null &&
    referencia.reposo15sMs !== null
    ? referencia.reposo15sMs - confirmadaEnMs
    : null
  const motivosRevision: string[] = []
  if (categoria === 'senal-insuficiente') motivosRevision.push('Señal insuficiente para evaluar llegada/ETA.')
  if (categoria === 'indeterminado') motivosRevision.push('Evidencia insuficiente para referencia retrospectiva.')
  if (falsosPositivos > 0) motivosRevision.push('Posible falso positivo: detector confirma sin parada retrospectiva compatible.')
  if (llegadaPerdida) motivosRevision.push('Posible llegada perdida: referencia compatible sin confirmación del detector.')
  if (referencia.disponible && referencia.paradasCompatibles > 1) {
    motivosRevision.push('Múltiples paradas compatibles; revisar cuál corresponde a la entrega.')
  }
  if (referencia.disponible && referencia.truncadaAlFinal) {
    motivosRevision.push('La parada llega hasta la última muestra; permanencia física puede ser un mínimo.')
  }
  if (referencia.disponible && referencia.permanenciaFisicaMs !== null && referencia.permanenciaFisicaMs < 20_000) {
    motivosRevision.push('Permanencia física cercana al umbral de 15 s; revisar manualmente.')
  }
  if (referencia.disponible && referencia.primeraDetencionCompatibleMs !== null &&
      confirmadaEnMs !== null && confirmadaEnMs < referencia.primeraDetencionCompatibleMs) {
    motivosRevision.push('Confirmación anterior al inicio de la detención retrospectiva.')
  }

  return {
    id: recorrido.id,
    categoria,
    destinoVerificable: true,
    destino,
    inicioMs, finMs, duracionMs,
    puntos: muestras.length,
    cadenciaMedianaMs,
    bucketCadencia: bucketCad,
    senalInsuficiente,
    referencia,
    llegadaEstimada: {
      entradaEnMs,
      confirmada: confirmadaEnMs !== null,
      confirmadaEnMs,
      centroZona,
      posicionConfirmacion,
      estadoFinal,
      motivoFinal,
      muestrasAceptadas,
      muestrasRechazadas,
    },
    entregaAdministrativa,
    falsosPositivos,
    llegadaPerdida,
    confirmacionAnticipada,
    reposoFisicoCompleto,
    anticipacionMs: anticipacionRespectoAReposoMs,
    anticipacionRespectoAReposoMs,
    revisionManual: { sugerida: motivosRevision.length > 0, motivos: motivosRevision },
    grupoTrayectoria,
    etiquetas: [...recorrido.etiquetas],
    peso,
    split,
    observaciones,
  }
}

const filtroGrupo = (observaciones: ObservacionEta[], tipo: 'llegada' | 'confirmacion', extra: {
  horizonteMs?: number | null
  bucketRestante?: BucketRestante
  cadenciaBucket?: BucketCadencia
  grupo?: 'individual' | 'simultaneo'
  split?: 'calibracion' | 'validacion'
}) => observaciones.filter(o => {
  if (o.tipo !== tipo) return false
  if (extra.horizonteMs !== undefined && o.horizonteMs !== extra.horizonteMs) return false
  if (extra.horizonteMs === undefined && o.horizonteMs !== null) return false
  if (extra.bucketRestante !== undefined && o.bucketRestante !== extra.bucketRestante) return false
  if (extra.cadenciaBucket !== undefined && o.cadenciaBucket !== extra.cadenciaBucket) return false
  if (extra.grupo !== undefined && o.grupo !== extra.grupo) return false
  if (extra.split !== undefined && o.split !== extra.split) return false
  return true
})

const grupoMetricas = (observaciones: ObservacionEta[], opciones: {
  horizonteMs?: number | null
  bucketRestante?: BucketRestante
  cadenciaBucket?: BucketCadencia
  grupo?: 'individual' | 'simultaneo'
  split?: 'calibracion' | 'validacion'
}): GrupoMetricasEta => ({
  llegada: resumirObservacionesEta(filtroGrupo(observaciones, 'llegada', opciones)),
  confirmacion: resumirObservacionesEta(filtroGrupo(observaciones, 'confirmacion', opciones)),
})

export function evaluarDatasetValidacion(dataset: DatasetHistorial): ResultadoValidacionTerreno {
  // El identificador anónimo agrupa al cadete para el split, pero puede
  // contener varias salidas independientes. Ponderar por ventanas solapadas.
  const porCadete = new Map<string, RecorridoHistorial[]>()
  for (const recorrido of dataset.recorridos) {
    if (!recorrido.grupoTrayectoria || !recorrido.etiquetas.includes('simultaneo')) continue
    const grupo = porCadete.get(recorrido.grupoTrayectoria) ?? []
    grupo.push(recorrido)
    porCadete.set(recorrido.grupoTrayectoria, grupo)
  }
  const pesos = new Map<RecorridoHistorial, number>()
  for (const grupo of porCadete.values()) {
    const ventanas = grupo.map(r => ({
      r, inicio: r.enCaminoMs ?? r.muestras[0].t, fin: r.entregadoMs ?? r.muestras[r.muestras.length - 1].t,
    })).sort((a, b) => a.inicio - b.inicio)
    for (let i = 0; i < ventanas.length;) {
      let fin = ventanas[i].fin
      let j = i + 1
      while (j < ventanas.length && ventanas[j].inicio < fin) {
        fin = Math.max(fin, ventanas[j].fin)
        j++
      }
      const peso = 1 / (j - i)
      while (i < j) pesos.set(ventanas[i++].r, peso)
    }
  }
  const recorridos = dataset.recorridos.map(r => evaluarRecorridoValidacion(r, { peso: pesos.get(r) ?? 1 }))
  const observaciones = recorridos.flatMap(r => r.observaciones)
  const referenciasConfirmadas = recorridos
    .map(r => r.anticipacionRespectoAReposoMs)
    .filter((v): v is number => v !== null && Number.isFinite(v))
  const redondearMediana = (v: number[]): number | null => redondear(mediana(v), 2)

  return {
    bloque: BLOQUE_VALIDACION_TERRENO,
    notaReferencia: 'Referencia retrospectiva independiente y aproximada; no es verdad de terreno. entregado_at es administrativo y no se usa como verdad física ni para calibrar. El detector evaluado no se usa como referencia de sí mismo.',
    totalRecorridos: recorridos.length,
    conDestinoVerificable: recorridos.filter(r => r.destinoVerificable).length,
    sinDestino: recorridos.filter(r => r.categoria === 'sin-destino').length,
    referenciasDisponibles: recorridos.filter(r => r.categoria === 'referencia-disponible').length,
    sinParada: recorridos.filter(r => r.categoria === 'sin-parada').length,
    indeterminados: recorridos.filter(r => r.categoria === 'indeterminado').length,
    senalInsuficiente: recorridos.filter(r => r.categoria === 'senal-insuficiente').length,
    falsosPositivos: recorridos.reduce((n, r) => n + r.falsosPositivos, 0),
    llegadasPerdidas: recorridos.filter(r => r.llegadaPerdida).length,
    confirmacionesAnticipadas: recorridos.filter(r => r.confirmacionAnticipada).length,
    confirmacionesReposoCompleto: recorridos.filter(r => r.reposoFisicoCompleto).length,
    anticipacionRespectoAReposoMedianaMs: redondearMediana(referenciasConfirmadas),
    revisionManual: recorridos.filter(r => r.revisionManual.sugerida).length,
    metricas: {
      llegada: resumirObservacionesEta(filtroGrupo(observaciones, 'llegada', {})),
      confirmacion: resumirObservacionesEta(filtroGrupo(observaciones, 'confirmacion', {})),
      horizontes: HORIZONTES_ETA_MS.map(horizonteMs => ({
        horizonteMs,
        etiqueta: etiquetaHorizonte(horizonteMs),
        ...grupoMetricas(observaciones, { horizonteMs }),
      })),
      porTiempoRestante: BUCKETS_RESTANTE.map(bucket => ({
        bucket,
        ...grupoMetricas(observaciones, { bucketRestante: bucket }),
      })),
      porCadencia: BUCKETS_CADENCIA.map(bucket => ({
        bucket,
        ...grupoMetricas(observaciones, { cadenciaBucket: bucket }),
      })),
      individual: grupoMetricas(observaciones, { grupo: 'individual' }),
      simultaneo: grupoMetricas(observaciones, { grupo: 'simultaneo' }),
      calibracion: grupoMetricas(observaciones, { split: 'calibracion' }),
      validacion: grupoMetricas(observaciones, { split: 'validacion' }),
    },
    recorridos,
  }
}

export type EvaluacionGrupoIndependiente = {
  grupo: string
  recorridos: number
  recorridosConDestino: number
  recorridosEvaluables: number
  splits: ('calibracion' | 'validacion')[]
  evaluacionGrupo: GrupoMetricasEta
  evaluacionResto: GrupoMetricasEta
}

export type ResultadoEvaluacionPorGrupos = {
  bloque: string
  nota: string
  totalGrupos: number
  grupos: EvaluacionGrupoIndependiente[]
  limitaciones: string[]
}

export function evaluarPorGruposIndependientes(
  dataset: DatasetHistorial,
  resultado?: ResultadoValidacionTerreno,
): ResultadoEvaluacionPorGrupos {
  const evaluacion = resultado ?? evaluarDatasetValidacion(dataset)
  const gruposMap = new Map<string, EvaluacionRecorridoValidacion[]>()
  for (const recorrido of evaluacion.recorridos) {
    const clave = recorrido.grupoTrayectoria ?? 'sin-grupo'
    const lista = gruposMap.get(clave) ?? []
    lista.push(recorrido)
    gruposMap.set(clave, lista)
  }
  const grupos: EvaluacionGrupoIndependiente[] = []
  for (const [grupo, recorridosGrupo] of [...gruposMap.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const delGrupo = new Set(recorridosGrupo.map(r => r.id))
    const resto = evaluacion.recorridos.filter(r => !delGrupo.has(r.id))
    const observacionesGrupo = recorridosGrupo.flatMap(r => r.observaciones)
    const observacionesResto = resto.flatMap(r => r.observaciones)
    const splits = [...new Set(recorridosGrupo.map(r => r.split))].sort() as ('calibracion' | 'validacion')[]
    grupos.push({
      grupo,
      recorridos: recorridosGrupo.length,
      recorridosConDestino: recorridosGrupo.filter(r => r.destinoVerificable).length,
      recorridosEvaluables: recorridosGrupo.filter(r => r.observaciones.length > 0).length,
      splits,
      evaluacionGrupo: grupoMetricas(observacionesGrupo, {}),
      evaluacionResto: grupoMetricas(observacionesResto, {}),
    })
  }
  const limitaciones: string[] = [
    'Sólo hay ' + grupos.length + ' grupo(s) anónimo(s) de cadetes en el dataset: se deja fuera un grupo por vez con fines exploratorios y no constituye validación definitiva.',
    'No hay calibración ni reentrenamiento: se evalúan las predicciones causales del estimador actual; los pliegues describen generalización, no una verdad independiente.',
    'Se conserva el split original por grupo (hash estable); las métricas de calibración y validación no se recalculan ni se mezclan.',
  ]
  if (evaluacion.metricas.validacion.llegada.n === 0 && evaluacion.metricas.validacion.confirmacion.n === 0) {
    limitaciones.push('El conjunto de validación original no contiene predicciones disponibles; todavía no existe validación independiente de campo.')
  }
  return {
    bloque: '9D.4 evaluacion independiente por grupos',
    nota: 'Evaluación adicional exploratoria dejando fuera un grupo anónimo de cadetes por vez. Conserva el split original y el peso por salida independiente.',
    totalGrupos: grupos.length,
    grupos,
    limitaciones,
  }
}
