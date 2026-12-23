// Bloque 9D.3 experimental: evaluación conjunta de error y disponibilidad para
// políticas de confianza causales. Sin cambios en el estimador productivo.

import {
  crearEstimadorEtaReparto,
  type EstimacionEtaReparto,
} from './eta-reparto'
import {
  distanciaEntrePuntosM,
  type MuestraLlegada,
} from './deteccion-llegada'
import {
  HORIZONTES_ETA_MS,
  VENTANA_HORIZONTE_MINIMA_MS,
  bucketCadencia,
  bucketRestante,
  etiquetaHorizonte,
  evaluarRecorridoValidacion,
  resumirObservacionesEta,
  type EvaluacionRecorridoValidacion,
  type MetricasEta,
  type ObservacionEta,
} from './validacion-terreno'
import type { DatasetHistorial, RecorridoHistorial } from './historial-recorridos'
import { evaluarDatasetValidacion, RADIO_ZONA_AMPLIADA_TERRENO_M, type ResultadoValidacionTerreno } from './validacion-terreno'

export const BLOQUE_CONFIANZA_TERRENO = '9D.3 politicas de confianza y disponibilidad'
export const UMBRAL_HUECO_SENAL_CAUSAL_MS = 20_000
export const UMBRAL_DETENCION_PROLONGADA_CAUSAL_MS = 60_000
export const VIGENCIA_HUECO_SENAL_CAUSAL_MS = 60_000
export const PASO_AVANCE_CONFIANZA_M = 30
export const REDUCCION_DISTANCIA_CONFIANZA_M = 25

export type IdPoliticaConfianza =
  | 'base'
  | 'nd_senal'
  | 'nd_detencion'
  | 'nd_orden'
  | 'nd_combinada'
  | 'rangos_amplios'

export type PoliticaConfianza = {
  id: IdPoliticaConfianza
  nombre: string
  descripcion: string
  accion: 'base' | 'ocultar' | 'ampliar'
}

export const POLITICAS_CONFIANZA: readonly PoliticaConfianza[] = [
  {
    id: 'base', nombre: 'Estimador actual', accion: 'base',
    descripcion: 'Todas las predicciones disponibles del estimador 9A.1, sin filtros.',
  },
  {
    id: 'nd_senal', nombre: 'N/D si señal insuficiente', accion: 'ocultar',
    descripcion: 'Devuelve N/D cuando el hueco previo supera 20 s, la precisión declarada supera 60 m o la muestra no es aceptada.',
  },
  {
    id: 'nd_detencion', nombre: 'N/D si detención prolongada', accion: 'ocultar',
    descripcion: 'Devuelve N/D cuando una racha causal de baja movilidad alcanza 60 s.',
  },
  {
    id: 'nd_orden', nombre: 'N/D si orden incierto', accion: 'ocultar',
    descripcion: 'Devuelve N/D en pedidos simultáneos con orden de entrega incierto.',
  },
  {
    id: 'nd_combinada', nombre: 'N/D combinada', accion: 'ocultar',
    descripcion: 'Devuelve N/D si se activa cualquiera de las tres condiciones anteriores.',
  },
  {
    id: 'rangos_amplios', nombre: 'Rangos amplios en casos marcados', accion: 'ampliar',
    descripcion: 'Conserva la predicción puntual, pero amplía el intervalo a [0, 2×ETA] (mínimo 5 min) en casos marcados.',
  },
]

export type ObservacionPolitica = ObservacionEta & {
  tRelMs: number
  etaMs: number
  restanteMs: number
  banderaSenal: boolean
  banderaDetencion: boolean
  banderaOrden: boolean
  rangoBaseCubierto: boolean | null
  rangoAmplioCubierto: boolean | null
  rangoBaseAmplitudMs: number | null
  rangoAmplioAmplitudMs: number | null
}

export type MetricasPolitica = MetricasEta & {
  nBase: number
  pesoBase: number
  nDisponible: number
  pesoDisponible: number
  disponibilidadPct: number | null
  ocultas: number
  pesoOculto: number
  coberturaRangoBasePct: number | null
  coberturaRangoAmplioPct: number | null
  coberturaRangoUsadoPct: number | null
  amplitudRangoBaseMedianaMs: number | null
  amplitudRangoAmplioMedianaMs: number | null
  amplitudRangoUsadaMedianaMs: number | null
}

export type ResultadoPoliticasPorTipo = {
  totalObservacionesBase: number
  pesoBase: number
  politicas: (MetricasPolitica & { politica: PoliticaConfianza })[]
  porHorizonte: {
    horizonteMs: number
    etiqueta: string
    totalObservacionesBase: number
    pesoBase: number
    politicas: (MetricasPolitica & { politica: PoliticaConfianza })[]
  }[]
}

export type ResultadoConfianzaTerreno = {
  bloque: string
  nota: string
  totalRecorridos: number
  recorridosSenalInsuficiente: number
  politicas: readonly PoliticaConfianza[]
  llegada: ResultadoPoliticasPorTipo
  confirmacion: ResultadoPoliticasPorTipo
  recorridos: {
    id: string
    categoria: string
    grupo: 'individual' | 'simultaneo'
    split: 'calibracion' | 'validacion'
    peso: number
    observaciones: ObservacionPolitica[]
  }[]
}

const mediana = (valores: number[]): number | null => {
  if (!valores.length) return null
  const ordenados = [...valores].sort((a, b) => a - b)
  const mitad = Math.floor(ordenados.length / 2)
  return ordenados.length % 2 === 1 ? ordenados[mitad] : (ordenados[mitad - 1] + ordenados[mitad]) / 2
}

const redondear = (valor: number | null, decimales = 2): number | null =>
  valor === null || !Number.isFinite(valor) ? null : Number(valor.toFixed(decimales))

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

const condicionPolitica = (
  politica: PoliticaConfianza,
  observacion: Pick<ObservacionPolitica, 'banderaSenal' | 'banderaDetencion' | 'banderaOrden'>,
): boolean => {
  if (politica.id === 'nd_senal') return observacion.banderaSenal
  if (politica.id === 'nd_detencion') return observacion.banderaDetencion
  if (politica.id === 'nd_orden') return observacion.banderaOrden
  if (politica.id === 'nd_combinada' || politica.id === 'rangos_amplios') {
    return observacion.banderaSenal || observacion.banderaDetencion || observacion.banderaOrden
  }
  return false
}

function resumirPolitica(
  politica: PoliticaConfianza,
  observaciones: ObservacionPolitica[],
): MetricasPolitica & { politica: PoliticaConfianza } {
  const pesoBase = observaciones.reduce((s, o) => s + o.peso, 0)
  const ocultar = politica.accion === 'ocultar'
  const disponibles = ocultar
    ? observaciones.filter(o => !condicionPolitica(politica, o))
    : observaciones
  const ocultas = observaciones.length - disponibles.length
  const pesoDisponible = disponibles.reduce((s, o) => s + o.peso, 0)
  const pesoOculto = pesoBase - pesoDisponible
  const metricas = resumirObservacionesEta(disponibles.map(o => ({
    ...o, cubierto: null,
  })))
  const usarAmplio = politica.id === 'rangos_amplios'
  const conRangoBase = disponibles.filter(o => o.rangoBaseCubierto !== null)
  const pesoRangoBase = conRangoBase.reduce((s, o) => s + o.peso, 0)
  const pesoBaseCubierto = conRangoBase.filter(o => o.rangoBaseCubierto).reduce((s, o) => s + o.peso, 0)
  const conRangoAmplio = disponibles.filter(o => o.rangoAmplioCubierto !== null)
  const pesoRangoAmplio = conRangoAmplio.reduce((s, o) => s + o.peso, 0)
  const pesoAmplioCubierto = conRangoAmplio.filter(o => o.rangoAmplioCubierto).reduce((s, o) => s + o.peso, 0)
  const coberturaBase = pesoRangoBase > 0 ? redondear((pesoBaseCubierto / pesoRangoBase) * 100) : null
  const coberturaAmplia = pesoRangoAmplio > 0 ? redondear((pesoAmplioCubierto / pesoRangoAmplio) * 100) : null
  const amplitudBase = redondear(cuantilPonderado(
    conRangoBase.filter(o => o.rangoBaseAmplitudMs !== null).map(o => ({ valor: o.rangoBaseAmplitudMs!, peso: o.peso })), 0.5,
  ))
  const amplitudAmplia = redondear(cuantilPonderado(
    conRangoAmplio.filter(o => o.rangoAmplioAmplitudMs !== null).map(o => ({ valor: o.rangoAmplioAmplitudMs!, peso: o.peso })), 0.5,
  ))
  return {
    ...metricas,
    politica,
    nBase: observaciones.length,
    pesoBase: redondear(pesoBase, 4)!,
    nDisponible: disponibles.length,
    pesoDisponible: redondear(pesoDisponible, 4)!,
    disponibilidadPct: pesoBase > 0 ? redondear((pesoDisponible / pesoBase) * 100) : null,
    ocultas,
    pesoOculto: redondear(pesoOculto, 4)!,
    coberturaRangoBasePct: coberturaBase,
    coberturaRangoAmplioPct: coberturaAmplia,
    coberturaRangoUsadoPct: usarAmplio ? coberturaAmplia : coberturaBase,
    amplitudRangoBaseMedianaMs: amplitudBase,
    amplitudRangoAmplioMedianaMs: amplitudAmplia,
    amplitudRangoUsadaMedianaMs: usarAmplio ? amplitudAmplia : amplitudBase,
  }
}

function resumirPoliticasTipo(
  observaciones: ObservacionPolitica[],
  tipo: 'llegada' | 'confirmacion',
): ResultadoPoliticasPorTipo {
  const delTipo = observaciones.filter(o => o.tipo === tipo)
  const principales = delTipo.filter(o => o.horizonteMs === null)
  const resumir = (lista: ObservacionPolitica[]) => ({
    totalObservacionesBase: lista.length,
    pesoBase: redondear(lista.reduce((s, o) => s + o.peso, 0), 4)!,
    politicas: POLITICAS_CONFIANZA.map(p => resumirPolitica(p, lista)),
  })
  return {
    ...resumir(principales),
    porHorizonte: HORIZONTES_ETA_MS.map(horizonteMs => {
      const lista = delTipo.filter(o => o.horizonteMs === horizonteMs)
      const r = resumir(lista)
      return {
        horizonteMs,
        etiqueta: etiquetaHorizonte(horizonteMs),
        totalObservacionesBase: r.totalObservacionesBase,
        pesoBase: r.pesoBase,
        politicas: r.politicas,
      }
    }),
  }
}

function rangoBase(
  tipo: 'llegada' | 'confirmacion',
  estimacion: EstimacionEtaReparto,
  etaMs: number,
): { minMs: number; maxMs: number } {
  if (tipo === 'confirmacion' && estimacion.rangoMinMs !== null && estimacion.rangoMaxMs !== null) {
    return { minMs: estimacion.rangoMinMs, maxMs: estimacion.rangoMaxMs }
  }
  const margen = Math.max(60_000, Math.abs(etaMs) * 0.35)
  return { minMs: Math.max(0, etaMs - margen), maxMs: etaMs + margen }
}

export function evaluarConfianzaRecorrido(
  recorrido: RecorridoHistorial,
  evaluacionOpcional?: EvaluacionRecorridoValidacion,
): ResultadoConfianzaTerreno['recorridos'][number] {
  const evaluacion = evaluacionOpcional ?? evaluarRecorridoValidacion(recorrido)
  const peso = evaluacion.peso
  const grupo = recorrido.etiquetas.includes('simultaneo') ? 'simultaneo' as const : 'individual' as const
  const split = evaluacion.split
  const muestras: MuestraLlegada[] = recorrido.muestras.map(m => ({
    t: m.t, lat: m.lat, lng: m.lng,
    ...(m.precision !== undefined ? { precision: m.precision } : {}),
  }))
  const inicioMs = muestras[0]?.t ?? 0
  const observaciones: ObservacionPolitica[] = []
  const destino = recorrido.destino ?? null
  if (!destino || !evaluacion.referencia.entradaRadioMs) {
    return {
      id: recorrido.id,
      categoria: evaluacion.categoria,
      grupo,
      split,
      peso,
      observaciones,
    }
  }
  const cadenciaMs = (() => {
    if (muestras.length < 2) return null
    const intervalos: number[] = []
    for (let i = 1; i < muestras.length; i++) {
      const dt = muestras[i].t - muestras[i - 1].t
      if (dt > 0) intervalos.push(dt)
    }
    return mediana(intervalos)
  })()
  const cadenciaBucketValor = bucketCadencia(cadenciaMs)
  const ventanaHorizonte = Math.max(VENTANA_HORIZONTE_MINIMA_MS, (cadenciaMs ?? 0) * 2)
  const estimador = crearEstimadorEtaReparto({ destino, ruta: null })
  const candidatosHorizonte = new Map<string, ObservacionPolitica>()
  let anterior: MuestraLlegada | null = null
  let ultimoAvanceT = inicioMs
  let ultimaDistancia: number | null = null
  let ultimoHuecoMayorFinT: number | null = null

  for (const muestra of muestras) {
    const estimacion = estimador.actualizar(muestra)
    const huecoPrevio = anterior && muestra.t > anterior.t ? muestra.t - anterior.t : null
    if (huecoPrevio !== null && huecoPrevio > UMBRAL_HUECO_SENAL_CAUSAL_MS) {
      ultimoHuecoMayorFinT = muestra.t
    }
    const distanciaActual = distanciaEntrePuntosM(muestra, destino)
    if (anterior) {
      const distanciaPaso = distanciaEntrePuntosM(anterior, muestra)
      const reduccion = ultimaDistancia !== null ? ultimaDistancia - distanciaActual : 0
      if (distanciaPaso >= PASO_AVANCE_CONFIANZA_M || reduccion >= REDUCCION_DISTANCIA_CONFIANZA_M) {
        ultimoAvanceT = muestra.t
      }
    }
    ultimaDistancia = distanciaActual
    anterior = muestra
    if (evaluacion.senalInsuficiente || !estimacion.aceptada) continue

    const precisionBaja = typeof muestra.precision === 'number' && Number.isFinite(muestra.precision) &&
      muestra.precision > 60
    const huecoReciente = ultimoHuecoMayorFinT !== null &&
      muestra.t - ultimoHuecoMayorFinT <= VIGENCIA_HUECO_SENAL_CAUSAL_MS
    const banderaSenal = (huecoPrevio !== null && huecoPrevio > UMBRAL_HUECO_SENAL_CAUSAL_MS) ||
      huecoReciente || precisionBaja
    const sinProgresoCausalMs = Math.max(0, muestra.t - ultimoAvanceT)
    const banderaDetencion = sinProgresoCausalMs >= UMBRAL_DETENCION_PROLONGADA_CAUSAL_MS &&
      distanciaActual > RADIO_ZONA_AMPLIADA_TERRENO_M
    const banderaOrden = recorrido.etiquetas.includes('simultaneo')

    const objetivos: { tipo: 'llegada' | 'confirmacion'; ms: number | null; eta: number | null }[] = [
      { tipo: 'llegada', ms: evaluacion.referencia.entradaRadioMs, eta: estimacion.etaLlegadaMs },
      { tipo: 'confirmacion', ms: evaluacion.referencia.reposo15sMs, eta: estimacion.etaConfirmacionMs },
    ]
    for (const objetivo of objetivos) {
      if (objetivo.ms === null || objetivo.eta === null || !Number.isFinite(objetivo.eta)) continue
      const restante = objetivo.ms - muestra.t
      if (restante <= 0) continue
      const errorMs = (muestra.t + objetivo.eta) - objetivo.ms
      const base = rangoBase(objetivo.tipo, estimacion, objetivo.eta)
      const marcado = banderaSenal || banderaDetencion || banderaOrden
      const amplio = marcado
        ? { minMs: 0, maxMs: Math.max(300_000, objetivo.eta * 2) }
        : base
      const observacion: ObservacionPolitica = {
        tipo: objetivo.tipo,
        errorMs,
        cubierto: null,
        horizonteMs: null,
        bucketRestante: bucketRestante(restante),
        cadenciaBucket: cadenciaBucketValor,
        grupo,
        split,
        peso,
        tRelMs: muestra.t - inicioMs,
        etaMs: objetivo.eta,
        restanteMs: restante,
        banderaSenal,
        banderaDetencion,
        banderaOrden,
        rangoBaseCubierto: restante >= base.minMs && restante <= base.maxMs,
        rangoAmplioCubierto: restante >= amplio.minMs && restante <= amplio.maxMs,
        rangoBaseAmplitudMs: base.maxMs - base.minMs,
        rangoAmplioAmplitudMs: amplio.maxMs - amplio.minMs,
      }
      observaciones.push(observacion)
      for (const horizonteMs of HORIZONTES_ETA_MS) {
        if (restante < horizonteMs || restante > horizonteMs + ventanaHorizonte) continue
        candidatosHorizonte.set(objetivo.tipo + ':' + horizonteMs, { ...observacion, horizonteMs })
      }
    }
  }
  observaciones.push(...candidatosHorizonte.values())

  return {
    id: recorrido.id,
    categoria: evaluacion.categoria,
    grupo,
    split,
    peso,
    observaciones,
  }
}

export function evaluarConfianzaDataset(
  dataset: DatasetHistorial,
  evaluacion?: ResultadoValidacionTerreno,
): ResultadoConfianzaTerreno {
  const resultado = evaluacion ?? evaluarDatasetValidacion(dataset)
  const evaluacionesPorId = new Map(resultado.recorridos.map(r => [r.id, r]))
  const recorridos = dataset.recorridos.map(rec =>
    evaluarConfianzaRecorrido(rec, evaluacionesPorId.get(rec.id)),
  )
  const todas = recorridos.flatMap(r => r.observaciones)
  return {
    bloque: BLOQUE_CONFIANZA_TERRENO,
    nota: 'Comparación conjunta de error y disponibilidad. Las políticas devuelven N/D o amplían rangos en forma experimental; no son producción. La disponibilidad se pondera igual que las métricas y se expresa respecto de las predicciones base del estimador.',
    totalRecorridos: recorridos.length,
    recorridosSenalInsuficiente: resultado.senalInsuficiente,
    politicas: POLITICAS_CONFIANZA,
    llegada: resumirPoliticasTipo(todas, 'llegada'),
    confirmacion: resumirPoliticasTipo(todas, 'confirmacion'),
    recorridos,
  }
}