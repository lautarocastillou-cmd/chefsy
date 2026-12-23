// Bloque 10B experimental: secuencia de presentación al cliente para un
// recorrido histórico observado. Sólo laboratorio; no producción.

import { crearEstimadorEtaReparto, type EstimacionEtaReparto } from './eta-reparto'
import { distanciaEntrePuntosM } from './deteccion-llegada'
import { crearRelojSinAvance } from './diagnostico-eta'
import { evaluarRecorridoValidacion, type EvaluacionRecorridoValidacion } from './validacion-terreno'
import {
  actualizarPresentadorEta,
  type EstadoPresentadorEta,
  type EstimacionParaPresentador,
  type SalidaPresentadorEta,
} from './presentador-eta'
import type { RecorridoHistorial } from './historial-recorridos'

export const BLOQUE_PRESENTADOR_SECUENCIA = '10B secuencia experimental de presentacion'
export const UMBRAL_HUECO_SENAL_PRESENTADOR_MS = 20_000
export const VIGENCIA_HUECO_SENAL_PRESENTADOR_MS = 60_000
export const UMBRAL_DETENCION_PRESENTADOR_MS = 60_000

export const VARIANTES_PRESENTADOR = ['actual', 'combinada', 'conservadora'] as const
export type VariantePresentador = (typeof VARIANTES_PRESENTADOR)[number]

export type BanderasPresentador = {
  senal: boolean
  detencion: boolean
  otroPedidoActivo: boolean
}

export type PasoPresentacionRecorrido = {
  tRelMs: number
  tMs: number
  actual: SalidaPresentadorEta
  combinada: SalidaPresentadorEta
  conservadora: SalidaPresentadorEta
  banderas: BanderasPresentador
}

export type PresentacionRecorridoHistorial = {
  id: string
  destinoVerificable: boolean
  inicioMs: number | null
  pasos: PasoPresentacionRecorrido[]
}

function comoEstimacionPresentador(estimacion: EstimacionEtaReparto): EstimacionParaPresentador {
  return {
    estado: estimacion.estado,
    etaLlegadaMs: estimacion.etaLlegadaMs,
    distanciaRestanteM: estimacion.distanciaRestanteM,
    confianza: estimacion.confianza,
    motivo: estimacion.motivo,
    llegada: {
      confirmada: estimacion.llegada.confirmada,
      dentroRadioEntrada: estimacion.llegada.dentroRadioEntrada,
      estado: estimacion.llegada.estado,
      confirmadaEnMs: estimacion.llegada.confirmadaEnMs,
    },
  }
}

function cadenciaMediana(muestras: RecorridoHistorial['muestras']): number {
  if (muestras.length < 2) return 10_000
  const intervalos: number[] = []
  for (let i = 1; i < muestras.length; i++) {
    const dt = muestras[i].t - muestras[i - 1].t
    if (dt > 0) intervalos.push(dt)
  }
  if (!intervalos.length) return 10_000
  const ordenados = [...intervalos].sort((a, b) => a - b)
  const mitad = Math.floor(ordenados.length / 2)
  return ordenados.length % 2 === 1 ? ordenados[mitad] : (ordenados[mitad - 1] + ordenados[mitad]) / 2
}

export function presentarRecorridoHistorial(
  recorrido: RecorridoHistorial,
  opciones: {
    evaluacion?: EvaluacionRecorridoValidacion
    itinerarios?: readonly RecorridoHistorial[]
  } = {},
): PresentacionRecorridoHistorial {
  const inicioMs = recorrido.muestras[0]?.t ?? null
  const destino = recorrido.destino ?? null
  if (!destino || !inicioMs) {
    return { id: recorrido.id, destinoVerificable: false, inicioMs, pasos: [] }
  }
  const evaluacion = opciones.evaluacion ?? evaluarRecorridoValidacion(recorrido)
  const itinerarios = opciones.itinerarios ?? []
  const otros = itinerarios.filter(r =>
    r.id !== recorrido.id &&
    Boolean(recorrido.grupoTrayectoria) &&
    r.grupoTrayectoria === recorrido.grupoTrayectoria &&
    r.enCaminoMs !== undefined)
  const estimador = crearEstimadorEtaReparto({ destino, ruta: null })
  const sinAvance = crearRelojSinAvance()
  const pasoIntervalo = evaluacion.cadenciaMedianaMs ?? cadenciaMediana(recorrido.muestras)
  let anterior = null as RecorridoHistorial['muestras'][number] | null
  let ultimoHuecoMayorFinT: number | null = null
  let estadoActual: EstadoPresentadorEta | null = null
  let estadoCombinada: EstadoPresentadorEta | null = null
  let estadoConservadora: EstadoPresentadorEta | null = null
  const pasos: PasoPresentacionRecorrido[] = []

  for (const muestra of recorrido.muestras) {
    const estimacion = estimador.actualizar({
      t: muestra.t, lat: muestra.lat, lng: muestra.lng,
      ...(muestra.precision !== undefined ? { precision: muestra.precision } : {}),
    })
    const huecoPrevio = anterior && muestra.t > anterior.t ? muestra.t - anterior.t : null
    if (huecoPrevio !== null && huecoPrevio > UMBRAL_HUECO_SENAL_PRESENTADOR_MS) {
      ultimoHuecoMayorFinT = muestra.t
    }
    anterior = muestra
    const distancia = distanciaEntrePuntosM(muestra, destino)
    const sinProgresoCausalMs = sinAvance(muestra, distancia)
    const precisionBaja = typeof muestra.precision === 'number' && Number.isFinite(muestra.precision) &&
      muestra.precision > 60
    const senal = (huecoPrevio !== null && huecoPrevio > UMBRAL_HUECO_SENAL_PRESENTADOR_MS) ||
      (ultimoHuecoMayorFinT !== null && muestra.t - ultimoHuecoMayorFinT <= VIGENCIA_HUECO_SENAL_PRESENTADOR_MS) ||
      precisionBaja
    const detencion = sinProgresoCausalMs >= UMBRAL_DETENCION_PRESENTADOR_MS && distancia > 150
    const otroPedidoActivo = otros.some(r => r.enCaminoMs! <= muestra.t &&
      (r.entregadoMs === undefined || muestra.t < r.entregadoMs))
    const banderas: BanderasPresentador = { senal, detencion, otroPedidoActivo }
    const entregadoAdministrativamente = typeof recorrido.entregadoMs === 'number' &&
      muestra.t >= recorrido.entregadoMs
    const base = {
      ahoraMs: muestra.t,
      ultimaMuestraMs: muestra.t,
      intervaloEsperadoMs: pasoIntervalo,
      entregadoAdministrativamente,
      estimacion: comoEstimacionPresentador(estimacion),
    }
    const forzar = senal || detencion || otroPedidoActivo
    const pasoActual = actualizarPresentadorEta(base, estadoActual)
    estadoActual = pasoActual.estado
    const pasoCombinada = actualizarPresentadorEta({ ...base, forzarSinEta: forzar }, estadoCombinada)
    estadoCombinada = pasoCombinada.estado
    const pasoConservadora = actualizarPresentadorEta({
      ...base, forzarSinEta: forzar, exigirConfianzaAlta: true,
    }, estadoConservadora)
    estadoConservadora = pasoConservadora.estado
    pasos.push({
      tRelMs: muestra.t - inicioMs,
      tMs: muestra.t,
      actual: pasoActual.salida,
      combinada: pasoCombinada.salida,
      conservadora: pasoConservadora.salida,
      banderas,
    })
  }
  return { id: recorrido.id, destinoVerificable: true, inicioMs, pasos }
}