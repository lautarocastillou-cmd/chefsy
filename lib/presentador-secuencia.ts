// Bloque 10B/10C experimental: eventos causales y secuencia de presentación al
// cliente para recorridos históricos y escenarios sintéticos. Sólo laboratorio.

import { crearEstimadorEtaReparto, type EstimacionEtaReparto } from './eta-reparto'
import { distanciaEntrePuntosM, type PuntoLlegada } from './deteccion-llegada'
import { crearRelojSinAvance } from './diagnostico-eta'
import {
  simularEscenarioLlegadaCompleto,
  type EscenarioLlegadaGenerado,
} from './escenarios-llegada'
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

export type EventoPresentador = {
  reiniciar?: boolean
  tRelMs: number
  tMs: number
  intervaloEsperadoMs: number
  estimacion: EstimacionParaPresentador | null
  banderas: BanderasPresentador
  entregadoAdministrativamente: boolean
}

export type SecuenciaEventosPresentador = {
  destinoVerificable: boolean
  inicioMs: number | null
  duracionMs: number
  intervaloEsperadoMs: number
  eventos: EventoPresentador[]
}

export type PasoPresentacionRecorrido = {
  evento: EventoPresentador
  estados: Record<VariantePresentador, EstadoPresentadorEta>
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

export function comoEstimacionPresentador(estimacion: EstimacionEtaReparto): EstimacionParaPresentador {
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
      distanciaM: estimacion.llegada.distanciaM,
      muestrasEnZona: estimacion.llegada.muestrasEnZona,
      tiempoEnZonaMs: estimacion.llegada.tiempoEnZonaMs,
    },
  }
}

function cadenciaMediana(muestras: { t: number }[]): number {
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

export function construirEventosRecorrido(
  recorrido: RecorridoHistorial,
  opciones: {
    evaluacion?: EvaluacionRecorridoValidacion
    itinerarios?: readonly RecorridoHistorial[]
  } = {},
): SecuenciaEventosPresentador {
  const inicioMs = recorrido.muestras[0]?.t ?? null
  const destino = recorrido.destino ?? null
  if (!destino || !inicioMs) {
    return { destinoVerificable: false, inicioMs, duracionMs: 0, intervaloEsperadoMs: 10_000, eventos: [] }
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
  const intervalo = evaluacion.cadenciaMedianaMs ?? cadenciaMediana(recorrido.muestras)
  let anterior = null as RecorridoHistorial['muestras'][number] | null
  let ultimoHuecoMayorFinT: number | null = null
  const eventos: EventoPresentador[] = []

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
    const entregadoAdministrativamente = typeof recorrido.entregadoMs === 'number' &&
      muestra.t >= recorrido.entregadoMs
    eventos.push({
      tRelMs: muestra.t - inicioMs,
      tMs: muestra.t,
      intervaloEsperadoMs: intervalo,
      estimacion: comoEstimacionPresentador(estimacion),
      banderas: { senal, detencion, otroPedidoActivo },
      entregadoAdministrativamente,
    })
  }
  const finMs = recorrido.muestras[recorrido.muestras.length - 1].t
  return {
    destinoVerificable: true,
    inicioMs,
    duracionMs: Math.max(0, finMs - inicioMs),
    intervaloEsperadoMs: intervalo,
    eventos,
  }
}

export function construirEventosEscenarioLlegada(
  escenario: EscenarioLlegadaGenerado,
): SecuenciaEventosPresentador {
  const pasos = simularEscenarioLlegadaCompleto(escenario).pasos
  const inicioMs = escenario.muestras[0]?.t ?? 0
  const intervalo = escenario.intervaloMs
  let ultimoEventoAplicado = 0
  let anterior: { t: number } | null = null
  let ultimoHuecoMayorFinT: number | null = null
  let reloj = crearRelojSinAvance()
  const eventos: EventoPresentador[] = []

  for (const paso of pasos) {
    const reiniciar = paso.eventosAplicados !== ultimoEventoAplicado
    if (reiniciar) {
      ultimoEventoAplicado = paso.eventosAplicados
      anterior = null
      ultimoHuecoMayorFinT = null
      reloj = crearRelojSinAvance()
    }
    let destino: PuntoLlegada = escenario.destinoInicial
    for (let i = 0; i < paso.eventosAplicados; i++) destino = escenario.eventos[i].nuevoDestino
    const muestra = paso.muestra
    const huecoPrevio = anterior ? muestra.t - anterior.t : null
    if (huecoPrevio !== null && huecoPrevio > UMBRAL_HUECO_SENAL_PRESENTADOR_MS) {
      ultimoHuecoMayorFinT = muestra.t
    }
    anterior = muestra
    const distancia = distanciaEntrePuntosM(muestra, destino)
    const sinProgreso = reloj(muestra, distancia)
    const precisionBaja = typeof muestra.precision === 'number' && Number.isFinite(muestra.precision) &&
      muestra.precision > 60
    const senal = (huecoPrevio !== null && huecoPrevio > UMBRAL_HUECO_SENAL_PRESENTADOR_MS) ||
      (ultimoHuecoMayorFinT !== null && muestra.t - ultimoHuecoMayorFinT <= VIGENCIA_HUECO_SENAL_PRESENTADOR_MS) ||
      precisionBaja
    const detencion = sinProgreso >= UMBRAL_DETENCION_PRESENTADOR_MS && distancia > 150
    eventos.push({
      tRelMs: muestra.t - inicioMs,
      tMs: muestra.t,
      intervaloEsperadoMs: intervalo,
      estimacion: comoEstimacionPresentador(paso.estimacion),
      reiniciar,
      banderas: { senal, detencion, otroPedidoActivo: false },
      entregadoAdministrativamente: false,
    })
  }
  const finMuestra = escenario.muestras[escenario.muestras.length - 1]?.t ?? inicioMs
  const finEvento = escenario.eventos[escenario.eventos.length - 1]?.tRelMs ?? inicioMs
  const duracionMs = Math.max(0, Math.max(finMuestra, finEvento) - inicioMs)
  return {
    destinoVerificable: true,
    inicioMs,
    duracionMs,
    intervaloEsperadoMs: intervalo,
    eventos,
  }
}

export function presentarSecuenciaEventos(
  secuencia: SecuenciaEventosPresentador,
): PasoPresentacionRecorrido[] {
  let estadoActual: EstadoPresentadorEta | null = null
  let estadoCombinada: EstadoPresentadorEta | null = null
  let estadoConservadora: EstadoPresentadorEta | null = null
  const pasos: PasoPresentacionRecorrido[] = []
  for (const evento of secuencia.eventos) {
    if (evento.reiniciar) estadoActual = estadoCombinada = estadoConservadora = null
    const base = {
      ahoraMs: evento.tMs,
      ultimaMuestraMs: evento.tMs,
      intervaloEsperadoMs: evento.intervaloEsperadoMs,
      entregadoAdministrativamente: evento.entregadoAdministrativamente,
      estimacion: evento.estimacion,
    }
    const forzar = evento.banderas.senal || evento.banderas.detencion || evento.banderas.otroPedidoActivo
    const pasoActual = actualizarPresentadorEta(base, estadoActual)
    estadoActual = pasoActual.estado
    const pasoCombinada = actualizarPresentadorEta({ ...base, forzarSinEta: forzar }, estadoCombinada)
    estadoCombinada = pasoCombinada.estado
    const pasoConservadora = actualizarPresentadorEta({
      ...base, forzarSinEta: forzar, exigirConfianzaAlta: true,
    }, estadoConservadora)
    estadoConservadora = pasoConservadora.estado
    pasos.push({
      evento,
      estados: { actual: estadoActual, combinada: estadoCombinada, conservadora: estadoConservadora },
      tRelMs: evento.tRelMs,
      tMs: evento.tMs,
      actual: pasoActual.salida,
      combinada: pasoCombinada.salida,
      conservadora: pasoConservadora.salida,
      banderas: evento.banderas,
    })
  }
  return pasos
}

// Buscar desde el reloj del reproductor. Nunca avanzar el último sello GPS al hacer seek.
export function tarjetasEnTiempo(pasos: PasoPresentacionRecorrido[], tRelMs: number, entregaMs?: number) {
  let inicio = 0, fin = pasos.length
  while (inicio < fin) {
    const medio = Math.floor((inicio + fin) / 2)
    if (pasos[medio].tRelMs <= tRelMs) inicio = medio + 1
    else fin = medio
  }
  const paso = pasos[inicio - 1]
  if (!paso) return null
  const { evento, banderas } = paso
  const ahoraMs = evento.tMs + (tRelMs - evento.tRelMs)
  const forzar = banderas.senal || banderas.detencion || banderas.otroPedidoActivo
  const salida = (variante: VariantePresentador) => actualizarPresentadorEta({
    ahoraMs, ultimaMuestraMs: evento.tMs, intervaloEsperadoMs: evento.intervaloEsperadoMs,
    estimacion: evento.estimacion,
    entregadoAdministrativamente: evento.entregadoAdministrativamente || (entregaMs !== undefined && ahoraMs >= entregaMs),
    forzarSinEta: variante !== 'actual' && forzar,
    exigirConfianzaAlta: variante === 'conservadora',
  }, paso.estados[variante]).salida
  return { actual: salida('actual'), combinada: salida('combinada'), conservadora: salida('conservadora') }
}

export function presentarRecorridoHistorial(
  recorrido: RecorridoHistorial,
  opciones: {
    evaluacion?: EvaluacionRecorridoValidacion
    itinerarios?: readonly RecorridoHistorial[]
  } = {},
): PresentacionRecorridoHistorial {
  const secuencia = construirEventosRecorrido(recorrido, opciones)
  return {
    id: recorrido.id,
    destinoVerificable: secuencia.destinoVerificable,
    inicioMs: secuencia.inicioMs,
    pasos: presentarSecuenciaEventos(secuencia),
  }
}
