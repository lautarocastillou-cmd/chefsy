// Bloque 9D.1 experimental: diagnóstico retrospectivo de permanencia cerca del
// destino sobre recorridos locales. No modifica umbrales ni la referencia 9C.

import {
  distanciaEntrePuntosM,
  type MuestraLlegada,
  type PuntoLlegada,
} from './deteccion-llegada'
import {
  DESPLAZAMIENTO_REFERENCIA_M,
  DISPERSION_REFERENCIA_M,
  HUECO_MAXIMO_REFERENCIA_MS,
  PERMANENCIA_REFERENCIA_MS,
  RADIO_CENTRO_REFERENCIA_M,
  RADIO_ENTRADA_TERRENO_M,
  RADIO_ZONA_AMPLIADA_TERRENO_M,
  VELOCIDAD_QUIETO_REFERENCIA_MS,
  DISTANCIA_PASO_QUIETO_REFERENCIA_M,
  evaluarDatasetValidacion,
  type EvaluacionRecorridoValidacion,
  type ResultadoValidacionTerreno,
} from './validacion-terreno'
import type { DatasetHistorial, RecorridoHistorial } from './historial-recorridos'

export const BLOQUE_DIAGNOSTICO_PERMANENCIA = '9D.1 diagnostico retrospectivo de permanencia'
export const RADIO_QUIETO_DIAGNOSTICO_M = 150

export type ClaseEvidenciaPermanencia =
  | 'permanencia-compatible'
  | 'evidencia-fisica-sin-parada-compatible'
  | 'evidencia-insuficiente'
  | 'ausencia-de-parada-compatible'
  | 'sin-destino'

export type RachaQuietaDiagnostico = {
  muestras: number
  duracionMs: number
  inicioMs: number
  finMs: number
  distanciaCentroDestinoM: number
  dispersionM: number
  desplazamientoNetoM: number
  cumpleMuestras: boolean
  cumpleDuracion: boolean
  cumpleCentro: boolean
  cumpleDispersion: boolean
  cumpleDesplazamiento: boolean
  compatibleConReferencia: boolean
}

export type DiagnosticoPermanenciaRecorrido = {
  id: string
  destinoVerificable: boolean
  categoriaValidacion: EvaluacionRecorridoValidacion['categoria']
  clasificacionEvidencia: ClaseEvidenciaPermanencia
  puntos: number
  distanciaMinimaM: number | null
  tRelDistanciaMinimaMs: number | null
  muestrasDentro150M: number
  muestrasDentro90M: number
  muestrasDentro60M: number
  muestrasDentro30M: number
  rachaDentro150Ms: number
  rachaDentro90Ms: number
  rachaDentro60Ms: number
  huecosCercaDestinoMas15s: number
  mayorHuecoCercaDestinoMs: number | null
  huecosTotalesMas15s: number
  mayorHuecoTotalMs: number | null
  dispersionMuestrasCerca60M: number | null
  desplazamientoNetoCerca60M: number | null
  velocidadAproximacionMedianaMs: number | null
  velocidadAproximacionP90Ms: number | null
  velocidadAlejamientoMedianaMs: number | null
  mejorRachaQuieta: RachaQuietaDiagnostico | null
  motivos: string[]
  revisionManualSugerida: boolean
}

export type ResumenDiagnosticoPermanencia = {
  bloque: string
  totalRecorridos: number
  conDestinoVerificable: number
  sinDestino: number
  permanenciaCompatible: number
  evidenciaFisicaSinParadaCompatible: number
  evidenciaInsuficiente: number
  ausenciaDeParadaCompatible: number
  cercaDestinoSinPermanenciaCompatible: number
  casosRevisionManual: number
  minDistanciaMedianaM: number | null
  minDistanciaP90M: number | null
  muestrasDentro90Total: number
  muestrasDentro60Total: number
  huecosCercaDestinoMas15sTotal: number
  nota: string
  casosRevision: { id: string; categoriaValidacion: string; clasificacionEvidencia: string; motivos: string[] }[]
  recorridos: DiagnosticoPermanenciaRecorrido[]
}

const redondear = (valor: number | null, decimales = 2): number | null =>
  valor === null || !Number.isFinite(valor) ? null : Number(valor.toFixed(decimales))

const mediana = (valores: number[]): number | null => {
  if (!valores.length) return null
  const ordenados = [...valores].sort((a, b) => a - b)
  const mitad = Math.floor(ordenados.length / 2)
  return ordenados.length % 2 === 1 ? ordenados[mitad] : (ordenados[mitad - 1] + ordenados[mitad]) / 2
}

const cuantil = (valores: number[], q: number): number | null => {
  if (!valores.length) return null
  const ordenados = [...valores].sort((a, b) => a - b)
  const i = (ordenados.length - 1) * q
  const lo = Math.floor(i)
  const hi = Math.ceil(i)
  return lo === hi ? ordenados[lo] : ordenados[lo] + (ordenados[hi] - ordenados[lo]) * (i - lo)
}

function esIntervaloQuietoDiagnostico(a: MuestraLlegada, b: MuestraLlegada): boolean {
  const dt = b.t - a.t
  if (!(dt > 0) || dt > HUECO_MAXIMO_REFERENCIA_MS) return false
  const distancia = distanciaEntrePuntosM(a, b)
  if (distancia > DISTANCIA_PASO_QUIETO_REFERENCIA_M) return false
  return distancia / (dt / 1000) <= VELOCIDAD_QUIETO_REFERENCIA_MS
}

function rachaDentroDeRadio(muestras: MuestraLlegada[], distancias: number[], radioM: number): number {
  let mejor = 0
  let inicio = -1
  for (let i = 0; i < muestras.length; i++) {
    const dentro = distancias[i] <= radioM
    const continuidad = inicio >= 0 && muestras[i].t - muestras[i - 1].t <= HUECO_MAXIMO_REFERENCIA_MS
    if (!dentro || (inicio >= 0 && !continuidad)) {
      if (inicio >= 0) mejor = Math.max(mejor, muestras[i - 1].t - muestras[inicio].t)
      inicio = dentro ? i : -1
    } else if (inicio < 0) {
      inicio = i
    }
  }
  if (inicio >= 0) mejor = Math.max(mejor, muestras[muestras.length - 1].t - muestras[inicio].t)
  return mejor
}

function mejorRachaQuieta(
  muestras: MuestraLlegada[],
  destino: PuntoLlegada,
): RachaQuietaDiagnostico | null {
  let mejor: RachaQuietaDiagnostico | null = null
  let inicioRun = 0
  for (let i = 1; i <= muestras.length; i++) {
    const sigueQuieto = i < muestras.length && esIntervaloQuietoDiagnostico(muestras[i - 1], muestras[i])
    if (sigueQuieto) continue
    const finRun = i - 1
    const cantidad = finRun - inicioRun + 1
    if (cantidad >= 2) {
      const tramo = muestras.slice(inicioRun, finRun + 1)
      const algunaCerca = tramo.some(m => distanciaEntrePuntosM(m, destino) <= RADIO_ZONA_AMPLIADA_TERRENO_M)
      if (algunaCerca) {
        const latMediana = mediana(tramo.map(m => m.lat))
        const lngMediana = mediana(tramo.map(m => m.lng))
        if (latMediana !== null && lngMediana !== null) {
          const centro = { lat: latMediana, lng: lngMediana }
          const dispersion = Math.max(...tramo.map(m => distanciaEntrePuntosM(m, centro)))
          const desplazamiento = distanciaEntrePuntosM(tramo[0], tramo[tramo.length - 1])
          const distanciaCentro = distanciaEntrePuntosM(centro, destino)
          const duracion = tramo[tramo.length - 1].t - tramo[0].t
          const cumpleMuestras = cantidad >= 3
          const cumpleDuracion = duracion >= PERMANENCIA_REFERENCIA_MS
          const cumpleCentro = distanciaCentro <= RADIO_CENTRO_REFERENCIA_M
          const cumpleDispersion = dispersion <= DISPERSION_REFERENCIA_M
          const cumpleDesplazamiento = desplazamiento <= DESPLAZAMIENTO_REFERENCIA_M
          const candidato: RachaQuietaDiagnostico = {
            muestras: cantidad,
            duracionMs: duracion,
            inicioMs: tramo[0].t,
            finMs: tramo[tramo.length - 1].t,
            distanciaCentroDestinoM: redondear(distanciaCentro, 2)!,
            dispersionM: redondear(dispersion, 2)!,
            desplazamientoNetoM: redondear(desplazamiento, 2)!,
            cumpleMuestras,
            cumpleDuracion,
            cumpleCentro,
            cumpleDispersion,
            cumpleDesplazamiento,
            compatibleConReferencia: cumpleMuestras && cumpleDuracion && cumpleCentro &&
              cumpleDispersion && cumpleDesplazamiento,
          }
          if (!mejor || candidato.duracionMs > mejor.duracionMs ||
              (candidato.duracionMs === mejor.duracionMs && candidato.muestras > mejor.muestras)) {
            mejor = candidato
          }
        }
      }
    }
    inicioRun = i
  }
  return mejor
}

export function diagnosticarPermanenciaRecorrido(
  recorrido: RecorridoHistorial,
  evaluacionOpcional?: EvaluacionRecorridoValidacion,
): DiagnosticoPermanenciaRecorrido {
  const evaluacion = evaluacionOpcional ?? null
  const categoria = evaluacion?.categoria ?? (recorrido.destino ? 'indeterminado' : 'sin-destino')
  const muestras: MuestraLlegada[] = recorrido.muestras.map(m => ({
    t: m.t, lat: m.lat, lng: m.lng,
    ...(m.precision !== undefined ? { precision: m.precision } : {}),
  }))
  const inicioMs = muestras[0]?.t ?? 0
  const motivos: string[] = []

  if (!recorrido.destino || !muestras.length) {
    return {
      id: recorrido.id,
      destinoVerificable: false,
      categoriaValidacion: categoria,
      clasificacionEvidencia: 'sin-destino',
      puntos: muestras.length,
      distanciaMinimaM: null,
      tRelDistanciaMinimaMs: null,
      muestrasDentro150M: 0,
      muestrasDentro90M: 0,
      muestrasDentro60M: 0,
      muestrasDentro30M: 0,
      rachaDentro150Ms: 0,
      rachaDentro90Ms: 0,
      rachaDentro60Ms: 0,
      huecosCercaDestinoMas15s: 0,
      mayorHuecoCercaDestinoMs: null,
      huecosTotalesMas15s: 0,
      mayorHuecoTotalMs: null,
      dispersionMuestrasCerca60M: null,
      desplazamientoNetoCerca60M: null,
      velocidadAproximacionMedianaMs: null,
      velocidadAproximacionP90Ms: null,
      velocidadAlejamientoMedianaMs: null,
      mejorRachaQuieta: null,
      motivos: ['sin-destino-verificable'],
      revisionManualSugerida: evaluacion?.revisionManual.sugerida ?? false,
    }
  }

  const destino = recorrido.destino
  const distancias = muestras.map(m => distanciaEntrePuntosM(m, destino))
  let indiceMin = 0
  for (let i = 1; i < distancias.length; i++) {
    if (distancias[i] < distancias[indiceMin]) indiceMin = i
  }
  const distanciaMinimaM = distancias[indiceMin]
  const muestrasDentro150M = distancias.filter(d => d <= RADIO_ZONA_AMPLIADA_TERRENO_M).length
  const muestrasDentro90M = distancias.filter(d => d <= RADIO_ENTRADA_TERRENO_M).length
  const muestrasDentro60M = distancias.filter(d => d <= RADIO_CENTRO_REFERENCIA_M).length
  const muestrasDentro30M = distancias.filter(d => d <= 30).length
  const rachaDentro150Ms = rachaDentroDeRadio(muestras, distancias, RADIO_ZONA_AMPLIADA_TERRENO_M)
  const rachaDentro90Ms = rachaDentroDeRadio(muestras, distancias, RADIO_ENTRADA_TERRENO_M)
  const rachaDentro60Ms = rachaDentroDeRadio(muestras, distancias, RADIO_CENTRO_REFERENCIA_M)

  let huecosCercaDelDestino = 0
  let mayorHuecoCercaDelDestino: number | null = null
  let huecosTotales = 0
  let mayorHuecoTotal: number | null = null
  for (let i = 1; i < muestras.length; i++) {
    const dt = muestras[i].t - muestras[i - 1].t
    if (!(dt > 0)) continue
    if (dt > 15_000) {
      huecosTotales++
      if (mayorHuecoTotal === null || dt > mayorHuecoTotal) mayorHuecoTotal = dt
      if (distancias[i] <= RADIO_QUIETO_DIAGNOSTICO_M || distancias[i - 1] <= RADIO_QUIETO_DIAGNOSTICO_M) {
        huecosCercaDelDestino++
        if (mayorHuecoCercaDelDestino === null || dt > mayorHuecoCercaDelDestino) mayorHuecoCercaDelDestino = dt
      }
    }
  }

  const cercanas60 = muestras.filter((_, i) => distancias[i] <= RADIO_CENTRO_REFERENCIA_M)
  let dispersionCerca60: number | null = null
  let desplazamientoCerca60: number | null = null
  if (cercanas60.length >= 2) {
    const latMediana = mediana(cercanas60.map(m => m.lat))
    const lngMediana = mediana(cercanas60.map(m => m.lng))
    if (latMediana !== null && lngMediana !== null) {
      const centro = { lat: latMediana, lng: lngMediana }
      dispersionCerca60 = Math.max(...cercanas60.map(m => distanciaEntrePuntosM(m, centro)))
      desplazamientoCerca60 = distanciaEntrePuntosM(cercanas60[0], cercanas60[cercanas60.length - 1])
    }
  }

  const velocidadesAproximacion: number[] = []
  const velocidadesAlejamiento: number[] = []
  for (let i = 1; i < muestras.length; i++) {
    const dt = muestras[i].t - muestras[i - 1].t
    if (!(dt > 0)) continue
    const velocidad = distanciaEntrePuntosM(muestras[i - 1], muestras[i]) / (dt / 1000)
    if (!Number.isFinite(velocidad)) continue
    if (distancias[i] < distancias[i - 1] && distancias[i] <= RADIO_ZONA_AMPLIADA_TERRENO_M) {
      velocidadesAproximacion.push(velocidad)
    }
    if (i > indiceMin && distancias[i] > distancias[i - 1]) {
      velocidadesAlejamiento.push(velocidad)
    }
  }

  const rachaQuieta = mejorRachaQuieta(muestras, destino)
  const compatibleReferencia = evaluacion?.referencia.disponible ?? false

  let clasificacion: ClaseEvidenciaPermanencia
  if (!compatibleReferencia) {
    if (categoria === 'senal-insuficiente' || categoria === 'indeterminado') {
      clasificacion = 'evidencia-insuficiente'
      motivos.push('evidencia-insuficiente-para-la-referencia')
    } else if (muestrasDentro90M > 0) {
      clasificacion = 'evidencia-fisica-sin-parada-compatible'
    } else {
      clasificacion = 'ausencia-de-parada-compatible'
      motivos.push('sin-muestras-dentro-del-radio-de-entrada')
    }
    if (rachaQuieta) {
      if (!rachaQuieta.cumpleMuestras) motivos.push('racha-quieta-con-menos-de-3-muestras')
      if (!rachaQuieta.cumpleDuracion) motivos.push('racha-quieta-menor-a-15-s')
      if (!rachaQuieta.cumpleCentro) motivos.push('racha-quieta-fuera-de-60-m-del-destino')
      if (!rachaQuieta.cumpleDispersion) motivos.push('racha-quieta-con-dispersion-mayor-a-28-m')
      if (!rachaQuieta.cumpleDesplazamiento) motivos.push('racha-quieta-con-desplazamiento-mayor-a-18-m')
    } else if (muestrasDentro60M >= 2) {
      motivos.push('sin-intervalos-quietos-cerca-del-destino')
    } else if (muestrasDentro60M < 2) {
      motivos.push('menos-de-2-muestras-dentro-de-60-m')
    }
    if (huecosCercaDelDestino > 0) motivos.push('huecos-mayores-a-15-s-cerca-del-destino')
  } else {
    clasificacion = 'permanencia-compatible'
  }

  return {
    id: recorrido.id,
    destinoVerificable: true,
    categoriaValidacion: categoria,
    clasificacionEvidencia: clasificacion,
    puntos: muestras.length,
    distanciaMinimaM: redondear(distanciaMinimaM, 2),
    tRelDistanciaMinimaMs: muestras[indiceMin].t - inicioMs,
    muestrasDentro150M,
    muestrasDentro90M,
    muestrasDentro60M,
    muestrasDentro30M,
    rachaDentro150Ms,
    rachaDentro90Ms,
    rachaDentro60Ms,
    huecosCercaDestinoMas15s: huecosCercaDelDestino,
    mayorHuecoCercaDestinoMs: mayorHuecoCercaDelDestino,
    huecosTotalesMas15s: huecosTotales,
    mayorHuecoTotalMs: mayorHuecoTotal,
    dispersionMuestrasCerca60M: redondear(dispersionCerca60, 2),
    desplazamientoNetoCerca60M: redondear(desplazamientoCerca60, 2),
    velocidadAproximacionMedianaMs: redondear(mediana(velocidadesAproximacion), 2),
    velocidadAproximacionP90Ms: redondear(cuantil(velocidadesAproximacion, 0.9), 2),
    velocidadAlejamientoMedianaMs: redondear(mediana(velocidadesAlejamiento), 2),
    mejorRachaQuieta: rachaQuieta,
    motivos: [...new Set(motivos)],
    revisionManualSugerida: evaluacion?.revisionManual.sugerida ?? false,
  }
}

export function diagnosticarPermanenciaDataset(
  dataset: DatasetHistorial,
  evaluacion?: ResultadoValidacionTerreno,
): ResumenDiagnosticoPermanencia {
  const resultado = evaluacion ?? evaluarDatasetValidacion(dataset)
  const evaluacionesPorId = new Map(resultado.recorridos.map(r => [r.id, r]))
  const recorridos = dataset.recorridos.map(rec =>
    diagnosticarPermanenciaRecorrido(rec, evaluacionesPorId.get(rec.id)),
  )
  const conDestino = recorridos.filter(r => r.destinoVerificable)
  const distanciasMinimas = conDestino
    .map(r => r.distanciaMinimaM)
    .filter((v): v is number => v !== null && Number.isFinite(v))
  const casosRevision = recorridos
    .filter(r => r.revisionManualSugerida)
    .map(r => ({
      id: r.id,
      categoriaValidacion: r.categoriaValidacion,
      clasificacionEvidencia: r.clasificacionEvidencia,
      motivos: r.motivos,
    }))
  const conteo = (clase: ClaseEvidenciaPermanencia) =>
    recorridos.filter(r => r.clasificacionEvidencia === clase).length
  return {
    bloque: BLOQUE_DIAGNOSTICO_PERMANENCIA,
    totalRecorridos: recorridos.length,
    conDestinoVerificable: conDestino.length,
    sinDestino: conteo('sin-destino'),
    permanenciaCompatible: conteo('permanencia-compatible'),
    evidenciaFisicaSinParadaCompatible: conteo('evidencia-fisica-sin-parada-compatible'),
    evidenciaInsuficiente: conteo('evidencia-insuficiente'),
    ausenciaDeParadaCompatible: conteo('ausencia-de-parada-compatible'),
    cercaDestinoSinPermanenciaCompatible: conDestino.filter(r =>
      r.clasificacionEvidencia !== 'permanencia-compatible' &&
      (r.distanciaMinimaM ?? Infinity) <= RADIO_ENTRADA_TERRENO_M).length,
    casosRevisionManual: casosRevision.length,
    minDistanciaMedianaM: redondear(mediana(distanciasMinimas), 2),
    minDistanciaP90M: redondear(cuantil(distanciasMinimas, 0.9), 2),
    muestrasDentro90Total: conDestino.reduce((n, r) => n + r.muestrasDentro90M, 0),
    muestrasDentro60Total: conDestino.reduce((n, r) => n + r.muestrasDentro60M, 0),
    huecosCercaDestinoMas15sTotal: conDestino.reduce((n, r) => n + r.huecosCercaDestinoMas15s, 0),
    nota: 'Diagnóstico retrospectivo sobre la evidencia existente. No cambia umbrales ni la referencia 9C; distingue permanencia compatible, evidencia física cerca del destino sin permanencia compatible, evidencia insuficiente y ausencia de parada compatible.',
    casosRevision,
    recorridos,
  }
}