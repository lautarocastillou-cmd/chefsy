// Bloque 9D.2 experimental: diagnóstico causal del ETA en pedidos simultáneos
// y comparación con alternativas causales sencillas. Sin posiciones futuras.

import {
  crearEstimadorEtaReparto,
  type EstimacionEtaReparto,
} from './eta-reparto'
import {
  distanciaEntrePuntosM,
  type MuestraLlegada,
  type PuntoLlegada,
} from './deteccion-llegada'
import {
  HORIZONTES_ETA_MS,
  VENTANA_HORIZONTE_MINIMA_MS,
  bucketCadencia,
  bucketRestante,
  etiquetaHorizonte,
  evaluarDatasetValidacion,
  evaluarRecorridoValidacion,
  resumirObservacionesEta,
  type EvaluacionRecorridoValidacion,
  type MetricasEta,
  type ObservacionEta,
  type ResultadoValidacionTerreno,
} from './validacion-terreno'
import type { DatasetHistorial, RecorridoHistorial } from './historial-recorridos'

export const BLOQUE_DIAGNOSTICO_ETA = '9D.2 diagnostico causal de ETA y simultaneos'
export const VELOCIDAD_REFERENCIA_ALTERNATIVA_MS = 5.2
export const VELOCIDAD_FIJA_ALTERNATIVA_MS = 6
export const PROLONGACION_DETENCION_DIAGNOSTICO_MS = 60_000
export const PASO_AVANCE_DIAGNOSTICO_M = 30
export const REDUCCION_DISTANCIA_AVANCE_DIAGNOSTICO_M = 25

// Medir desde el último avance confirmado para acumular pasos pequeños sin sumar jitter.
export function crearRelojSinAvance() {
  let ancla: MuestraLlegada | undefined
  let distanciaAncla = 0
  return (muestra: MuestraLlegada, distancia: number) => {
    if (!ancla || distanciaEntrePuntosM(ancla, muestra) >= PASO_AVANCE_DIAGNOSTICO_M ||
      distanciaAncla - distancia >= REDUCCION_DISTANCIA_AVANCE_DIAGNOSTICO_M) {
      ancla = muestra
      distanciaAncla = distancia
    }
    return Math.max(0, muestra.t - ancla.t)
  }
}

export type IdAlternativaEta =
  | 'actual'
  | 'directa_6mps'
  | 'ultimo_movimiento_20s'
  | 'mediana_ventana_45s'

export const ALTERNATIVAS_ETA: readonly { id: IdAlternativaEta; nombre: string; descripcion: string }[] = [
  { id: 'actual', nombre: 'Actual 9A.1', descripcion: 'Estimador causal actual con velocidad suavizada y distancia directa x1,4.' },
  { id: 'directa_6mps', nombre: 'Directa 6 m/s', descripcion: 'Distancia directa x1,4 hasta el radio de entrada dividida por 6 m/s fijos.' },
  { id: 'ultimo_movimiento_20s', nombre: 'Último movimiento 20 s', descripcion: 'Última velocidad de un intervalo reciente con desplazamiento mínimo; si no hay, 5,2 m/s.' },
  { id: 'mediana_ventana_45s', nombre: 'Mediana ventana 45 s', descripcion: 'Mediana de velocidades por intervalo en los últimos 45 s; si no hay, 5,2 m/s.' },
]

export type ContextoMuestraEta = {
  distanciaDestinoM: number
  huecoPrevioMs: number | null
  sinProgresoCausalMs: number
  muestrasEnVentana45s: number
  estadoActual: string
  fuenteVelocidadActual: string
  velocidadActualMs: number | null
}

export type MuestraDiagnosticoHorizonte = {
  horizonteMs: number
  etiqueta: string
  tRelMs: number
  restanteReferenciaMs: number
  predicciones: Record<IdAlternativaEta, { etaMs: number | null; errorMs: number | null }>
  contexto: ContextoMuestraEta
}

export type DiagnosticoEtaAlternativasRecorrido = {
  id: string
  categoria: string
  destinoVerificable: boolean
  puntos: number
  entradaReferenciaMs: number | null
  tRelEntradaReferenciaMs: number | null
  peso: number
  metricas: Record<IdAlternativaEta, MetricasEta>
  metricasPorHorizonte: { horizonteMs: number; etiqueta: string; metricas: Record<IdAlternativaEta, MetricasEta> }[]
  muestrasHorizonte: MuestraDiagnosticoHorizonte[]
  contexto: {
    huecosMayores15sAntesDeEntrada: number
    mayorHuecoPrevioMs: number | null
    detencionCausalMaximaAntesDeEntradaMs: number
    sinProgresoMaximoAntesDeEntradaMs: number
    muestrasAntesDeEntrada: number
  }
  observaciones: Record<IdAlternativaEta, ObservacionEta[]>
}

export type CasoCriticoEta = {
  id: string
  categoria: string
  horizonteMs: number
  etiquetaHorizonte: string
  errorActualMs: number | null
  errorPorAlternativa: Record<IdAlternativaEta, number | null>
  tRelMuestraMs: number
  contexto: ContextoMuestraEta
}

export type ResumenDiagnosticoEta = {
  bloque: string
  nota: string
  totalRecorridos: number
  conDestinoVerificable: number
  conEntradaReferencia: number
  sinDestino: number
  alternativas: readonly { id: IdAlternativaEta; nombre: string; descripcion: string }[]
  metricasGlobales: Record<IdAlternativaEta, MetricasEta>
  metricasPorHorizonte: {
    horizonteMs: number
    etiqueta: string
    metricas: Record<IdAlternativaEta, MetricasEta>
  }[]
  casosCriticos: CasoCriticoEta[]
  recorridos: DiagnosticoEtaAlternativasRecorrido[]
}

const medianaSimple = (valores: number[]): number | null => {
  if (!valores.length) return null
  const ordenados = [...valores].sort((a, b) => a - b)
  const mitad = Math.floor(ordenados.length / 2)
  return ordenados.length % 2 === 1 ? ordenados[mitad] : (ordenados[mitad - 1] + ordenados[mitad]) / 2
}

const limitar = (valor: number, min: number, max: number) => Math.max(min, Math.min(max, valor))

const cadenciaMedianaMuestras = (muestras: MuestraLlegada[]): number | null => {
  if (muestras.length < 2) return null
  const intervalos: number[] = []
  for (let i = 1; i < muestras.length; i++) {
    const dt = muestras[i].t - muestras[i - 1].t
    if (dt > 0) intervalos.push(dt)
  }
  return medianaSimple(intervalos)
}

export function velocidadUltimoMovimiento20s(
  muestras: MuestraLlegada[],
  indice: number,
): number {
  for (let j = indice; j > 0; j--) {
    if (muestras[j - 1].t < muestras[indice].t - 20_000) break
    const dt = muestras[j].t - muestras[j - 1].t
    if (dt <= 0) continue
    if (dt > 20_000) break
    const distancia = distanciaEntrePuntosM(muestras[j - 1], muestras[j])
    if (distancia >= 8) {
      return limitar(distancia / (dt / 1000), 2, 12)
    }
  }
  return VELOCIDAD_REFERENCIA_ALTERNATIVA_MS
}

function velocidadMediana45s(
  muestras: MuestraLlegada[],
  indice: number,
): number {
  const desde = muestras[indice].t - 45_000
  const velocidades: number[] = []
  for (let j = indice; j > 0; j--) {
    const actual = muestras[j]
    const previa = muestras[j - 1]
    if (actual.t - previa.t <= 0) continue
    if (previa.t < desde) break
    const dt = actual.t - previa.t
    if (dt > 20_000) continue
    const distancia = distanciaEntrePuntosM(previa, actual)
    if (distancia < 5) continue
    velocidades.push(limitar(distancia / (dt / 1000), 2, 12))
  }
  const mediana = medianaSimple(velocidades)
  return mediana ?? VELOCIDAD_REFERENCIA_ALTERNATIVA_MS
}

function calcularEtaAlternativa(
  id: IdAlternativaEta,
  muestra: MuestraLlegada,
  indice: number,
  muestras: MuestraLlegada[],
  destino: PuntoLlegada,
  estimacionActual: EstimacionEtaReparto,
): number | null {
  if (id === 'actual') return estimacionActual.etaLlegadaMs
  const distancia = distanciaEntrePuntosM(muestra, destino)
  const restanteHastaZona = Math.max(0, distancia * 1.4 - 90 * 1.4)
  if (restanteHastaZona <= 0) return 0
  let velocidad = VELOCIDAD_FIJA_ALTERNATIVA_MS
  if (id === 'ultimo_movimiento_20s') velocidad = velocidadUltimoMovimiento20s(muestras, indice)
  else if (id === 'mediana_ventana_45s') velocidad = velocidadMediana45s(muestras, indice)
  return Math.round((restanteHastaZona / Math.max(0.5, velocidad)) * 1000)
}

function observacion(
  tipo: 'llegada',
  errorMs: number,
  horizonteMs: number | null,
  restanteMs: number,
  cadenciaBucket: ObservacionEta['cadenciaBucket'],
  grupo: ObservacionEta['grupo'],
  split: ObservacionEta['split'],
  peso: number,
): ObservacionEta {
  return {
    tipo,
    errorMs,
    cubierto: null,
    horizonteMs,
    bucketRestante: bucketRestante(restanteMs),
    cadenciaBucket,
    grupo,
    split,
    peso,
  }
}

export function evaluarAlternativasEtaRecorrido(
  recorrido: RecorridoHistorial,
  opciones: { evaluacion?: EvaluacionRecorridoValidacion; peso?: number } = {},
): DiagnosticoEtaAlternativasRecorrido {
  const evaluacion = opciones.evaluacion ?? evaluarRecorridoValidacion(recorrido)
  const peso = opciones.peso ?? evaluacion.peso ?? 1
  const grupo: ObservacionEta['grupo'] = recorrido.etiquetas.includes('simultaneo') ? 'simultaneo' : 'individual'
  const split: ObservacionEta['split'] = evaluacion.split ?? 'calibracion'
  const muestras: MuestraLlegada[] = recorrido.muestras.map(m => ({
    t: m.t, lat: m.lat, lng: m.lng,
    ...(m.precision !== undefined ? { precision: m.precision } : {}),
  }))
  const inicioMs = muestras[0]?.t ?? 0
  const destino = recorrido.destino ?? null
  const observaciones = Object.fromEntries(
    ALTERNATIVAS_ETA.map(a => [a.id, [] as ObservacionEta[]]),
  ) as Record<IdAlternativaEta, ObservacionEta[]>
  const metricasVacias = () => resumirObservacionesEta([])
  const crearMetricasVacias = (): Record<IdAlternativaEta, MetricasEta> => Object.fromEntries(
    ALTERNATIVAS_ETA.map(a => [a.id, metricasVacias()]),
  ) as Record<IdAlternativaEta, MetricasEta>

  if (!destino || !muestras.length) {
    return {
      id: recorrido.id,
      categoria: 'sin-destino',
      destinoVerificable: false,
      puntos: muestras.length,
      entradaReferenciaMs: null,
      tRelEntradaReferenciaMs: null,
      peso,
      metricas: crearMetricasVacias(),
      metricasPorHorizonte: HORIZONTES_ETA_MS.map(horizonteMs => ({
        horizonteMs,
        etiqueta: etiquetaHorizonte(horizonteMs),
        metricas: crearMetricasVacias(),
      })),
      muestrasHorizonte: [],
      contexto: {
        huecosMayores15sAntesDeEntrada: 0,
        mayorHuecoPrevioMs: null,
        detencionCausalMaximaAntesDeEntradaMs: 0,
        sinProgresoMaximoAntesDeEntradaMs: 0,
        muestrasAntesDeEntrada: 0,
      },
      observaciones,
    }
  }

  const referencia = evaluacion.referencia
  const entradaReferenciaMs = referencia?.entradaRadioMs ?? null
  if (entradaReferenciaMs === null) {
    return {
      id: recorrido.id,
      categoria: evaluacion.categoria ?? 'sin-entrada-referencia',
      destinoVerificable: true,
      puntos: muestras.length,
      entradaReferenciaMs: null,
      tRelEntradaReferenciaMs: null,
      peso,
      metricas: crearMetricasVacias(),
      metricasPorHorizonte: HORIZONTES_ETA_MS.map(horizonteMs => ({
        horizonteMs,
        etiqueta: etiquetaHorizonte(horizonteMs),
        metricas: crearMetricasVacias(),
      })),
      muestrasHorizonte: [],
      contexto: {
        huecosMayores15sAntesDeEntrada: 0,
        mayorHuecoPrevioMs: null,
        detencionCausalMaximaAntesDeEntradaMs: 0,
        sinProgresoMaximoAntesDeEntradaMs: 0,
        muestrasAntesDeEntrada: 0,
      },
      observaciones,
    }
  }

  const cadenciaMs = cadenciaMedianaMuestras(muestras)
  const cadenciaBucketValor = bucketCadencia(cadenciaMs)
  const ventanaHorizonte = Math.max(VENTANA_HORIZONTE_MINIMA_MS, (cadenciaMs ?? 0) * 2)
  const estimador = crearEstimadorEtaReparto({ destino, ruta: null })
  const candidatosHorizonte = new Map<number, MuestraDiagnosticoHorizonte>()
  let huecosAntesEntrada = 0
  let mayorHuecoPrevio: number | null = null
  let sinProgresoCausalMs = 0
  let sinProgresoMaximoPrevio = 0
  let muestrasAntesEntrada = 0
  const sinAvance = crearRelojSinAvance()

  for (let i = 0; i < muestras.length; i++) {
    const muestra = muestras[i]
    const estimacion = estimador.actualizar(muestra)
    const anterior = i > 0 ? muestras[i - 1] : null
    const huecoPrevio = anterior && muestra.t > anterior.t ? muestra.t - anterior.t : null
    const distanciaActual = distanciaEntrePuntosM(muestra, destino)
    sinProgresoCausalMs = sinAvance(muestra, distanciaActual)
    if (entradaReferenciaMs !== null && muestra.t < entradaReferenciaMs) {
      muestrasAntesEntrada++
      if (huecoPrevio !== null && huecoPrevio > 15_000) {
        huecosAntesEntrada++
        if (mayorHuecoPrevio === null || huecoPrevio > mayorHuecoPrevio) mayorHuecoPrevio = huecoPrevio
      }
      if (sinProgresoCausalMs > sinProgresoMaximoPrevio) sinProgresoMaximoPrevio = sinProgresoCausalMs
    }
    if (evaluacion.senalInsuficiente || !estimacion.aceptada) continue
    if (entradaReferenciaMs === null) continue
    const restante = entradaReferenciaMs - muestra.t
    if (restante <= 0) continue

    const ventanaMuestras = muestras.slice(0, i + 1).filter(m => m.t >= muestra.t - 45_000).length
    const contexto: ContextoMuestraEta = {
      distanciaDestinoM: Number(distanciaActual.toFixed(2)),
      huecoPrevioMs: huecoPrevio,
      sinProgresoCausalMs,
      muestrasEnVentana45s: ventanaMuestras,
      estadoActual: estimacion.estado,
      fuenteVelocidadActual: estimacion.fuenteVelocidad,
      velocidadActualMs: estimacion.velocidadEstimadaMs,
    }

    const predicciones: MuestraDiagnosticoHorizonte['predicciones'] = {} as MuestraDiagnosticoHorizonte['predicciones']
    for (const alternativa of ALTERNATIVAS_ETA) {
      const etaMs = calcularEtaAlternativa(alternativa.id, muestra, i, muestras, destino, estimacion)
      const errorMs = etaMs === null ? null : (muestra.t + etaMs) - entradaReferenciaMs
      predicciones[alternativa.id] = { etaMs, errorMs }
      if (errorMs !== null) {
        observaciones[alternativa.id].push(observacion(
          'llegada', errorMs, null, restante, cadenciaBucketValor, grupo, split, peso,
        ))
      }
      if (alternativa.id === 'actual') {
        for (const horizonteMs of HORIZONTES_ETA_MS) {
          if (restante < horizonteMs || restante > horizonteMs + ventanaHorizonte) continue
          candidatosHorizonte.set(horizonteMs, {
            horizonteMs,
            etiqueta: etiquetaHorizonte(horizonteMs),
            tRelMs: muestra.t - inicioMs,
            restanteReferenciaMs: restante,
            predicciones,
            contexto,
          })
        }
      } else {
        for (const horizonteMs of HORIZONTES_ETA_MS) {
          if (restante < horizonteMs || restante > horizonteMs + ventanaHorizonte) continue
          const candidato = candidatosHorizonte.get(horizonteMs)
          if (candidato && candidato.tRelMs === muestra.t - inicioMs) {
            candidato.predicciones = { ...candidato.predicciones, [alternativa.id]: predicciones[alternativa.id] }
          }
        }
      }
    }
  }
  for (const [horizonteMs, candidato] of candidatosHorizonte) {
    for (const alternativa of ALTERNATIVAS_ETA) {
      const errorMs = candidato.predicciones[alternativa.id]?.errorMs
      if (errorMs === null || errorMs === undefined) continue
      observaciones[alternativa.id].push(observacion(
        'llegada', errorMs, horizonteMs, candidato.restanteReferenciaMs,
        cadenciaBucketValor, grupo, split, peso,
      ))
    }
  }

  const metricas = Object.fromEntries(
    ALTERNATIVAS_ETA.map(a => [a.id, resumirObservacionesEta(observaciones[a.id].filter(o => o.horizonteMs === null))]),
  ) as Record<IdAlternativaEta, MetricasEta>
  const metricasPorHorizonte = HORIZONTES_ETA_MS.map(horizonteMs => ({
    horizonteMs,
    etiqueta: etiquetaHorizonte(horizonteMs),
    metricas: Object.fromEntries(
      ALTERNATIVAS_ETA.map(a => [a.id, resumirObservacionesEta(
        observaciones[a.id].filter(o => o.horizonteMs === horizonteMs),
      )]),
    ) as Record<IdAlternativaEta, MetricasEta>,
  }))

  return {
    id: recorrido.id,
    categoria: evaluacion.categoria ?? 'sin-evaluacion',
    destinoVerificable: true,
    puntos: muestras.length,
    entradaReferenciaMs,
    tRelEntradaReferenciaMs: entradaReferenciaMs - inicioMs,
    peso,
    metricas,
    metricasPorHorizonte,
    muestrasHorizonte: [...candidatosHorizonte.values()].sort((a, b) => b.horizonteMs - a.horizonteMs),
    contexto: {
      huecosMayores15sAntesDeEntrada: huecosAntesEntrada,
      mayorHuecoPrevioMs: mayorHuecoPrevio,
      detencionCausalMaximaAntesDeEntradaMs: sinProgresoMaximoPrevio,
      sinProgresoMaximoAntesDeEntradaMs: sinProgresoMaximoPrevio,
      muestrasAntesDeEntrada: muestrasAntesEntrada,
    },
    observaciones,
  }
}

export function diagnosticarEtaDataset(
  dataset: DatasetHistorial,
  evaluacion?: ResultadoValidacionTerreno,
): ResumenDiagnosticoEta {
  const resultado = evaluacion ?? evaluarDatasetValidacion(dataset)
  const evaluacionesPorId = new Map(resultado.recorridos.map(r => [r.id, r]))
  const recorridos = dataset.recorridos.map(rec => {
    const ev = evaluacionesPorId.get(rec.id)
    return evaluarAlternativasEtaRecorrido(rec, { evaluacion: ev, peso: ev?.peso ?? 1 })
  })
  const metricasGlobales = Object.fromEntries(
    ALTERNATIVAS_ETA.map(a => [a.id, resumirObservacionesEta(
      recorridos.flatMap(r => r.observaciones[a.id].filter(o => o.horizonteMs === null)),
    )]),
  ) as Record<IdAlternativaEta, MetricasEta>
  const metricasPorHorizonte = HORIZONTES_ETA_MS.map(horizonteMs => ({
    horizonteMs,
    etiqueta: etiquetaHorizonte(horizonteMs),
    metricas: Object.fromEntries(
      ALTERNATIVAS_ETA.map(a => [a.id, resumirObservacionesEta(
        recorridos.flatMap(r => r.observaciones[a.id].filter(o => o.horizonteMs === horizonteMs)),
      )]),
    ) as Record<IdAlternativaEta, MetricasEta>,
  }))

  const casosCriticos: CasoCriticoEta[] = []
  for (const recorrido of recorridos) {
    for (const muestra of recorrido.muestrasHorizonte) {
      const errorActual = muestra.predicciones.actual?.errorMs ?? null
      if (errorActual === null || Math.abs(errorActual) < 300_000) continue
      casosCriticos.push({
        id: recorrido.id,
        categoria: recorrido.categoria,
        horizonteMs: muestra.horizonteMs,
        etiquetaHorizonte: muestra.etiqueta,
        errorActualMs: errorActual,
        errorPorAlternativa: Object.fromEntries(
          ALTERNATIVAS_ETA.map(a => [a.id, muestra.predicciones[a.id]?.errorMs ?? null]),
        ) as Record<IdAlternativaEta, number | null>,
        tRelMuestraMs: muestra.tRelMs,
        contexto: muestra.contexto,
      })
    }
  }
  casosCriticos.sort((a, b) => Math.abs(b.errorActualMs ?? 0) - Math.abs(a.errorActualMs ?? 0))

  return {
    bloque: BLOQUE_DIAGNOSTICO_ETA,
    nota: 'Diagnóstico causal: cada alternativa usa solamente muestras presentes hasta el instante evaluado. No se recalibra el estimador productivo ni se cambian umbrales; las alternativas son exploratorias.',
    totalRecorridos: recorridos.length,
    conDestinoVerificable: recorridos.filter(r => r.destinoVerificable).length,
    conEntradaReferencia: recorridos.filter(r => r.entradaReferenciaMs !== null).length,
    sinDestino: recorridos.filter(r => !r.destinoVerificable).length,
    alternativas: ALTERNATIVAS_ETA,
    metricasGlobales,
    metricasPorHorizonte,
    casosCriticos: casosCriticos.slice(0, 12),
    recorridos,
  }
}
