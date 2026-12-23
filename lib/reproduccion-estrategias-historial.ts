import { crearAjusteCalles, type AjusteCalle } from './ajuste-calles'
import type { EventoGeometriaRecalculo, EstrategiaGeometriaRecalculo } from './geometrias-recalculo'
import { distanciaMetros, type MuestraHistorial } from './historial-recorridos'
import { opcionesPerfilMotorGps } from './perfil-motor-gps'
import { simularMotorHistorial, type MetricasMotorHistorial } from './reproductor-historial'

export type MotivoPuntoEstrategiaHistorial =
  | AjusteCalle['motivo']
  | 'ignorado'
  | 'sin-geometria'
  | 'fallback'

export type PuntoEstrategiaHistorial = {
  indice: number
  tRelMs: number
  original: [number, number]
  ajustado: [number, number]
  motivo: MotivoPuntoEstrategiaHistorial
  distanciaRutaM: number | null
  avanceM: number | null
  sugerirRecalculo: boolean
  eventoIndice: number
  tActivacionVigenteRelMs: number | null
}

export type MetricasEstrategiaHistorial = {
  puntosEvaluados: number
  puntosAjustados: number
  puntosConservadosGps: number
  coberturaPct: number
  lateralMedianaM: number | null
  lateralP95M: number | null
  lateralMaxM: number | null
  correccionTotalM: number
  correccionMaximaM: number | null
  motivos: Record<string, number>
  eventosRecalculo: number
  solicitudesAcumuladas: number
  presupuestoRestante: number
  fallbacks: number
  estadoFallback: boolean
  tiempoCalculoMs: number
}

export type ResultadoEstrategiaHistorial = {
  estrategiaId: string
  maxRecalculos: number
  eventos: EventoGeometriaRecalculo[]
  puntos: PuntoEstrategiaHistorial[]
  muestrasAjustadas: MuestraHistorial[]
  motorCalibrado: MetricasMotorHistorial
  metricas: MetricasEstrategiaHistorial
}

const percentil = (valores: number[], q: number): number | null => {
  if (!valores.length) return null
  const ordenados = [...valores].sort((a, b) => a - b)
  const i = (ordenados.length - 1) * q
  const lo = Math.floor(i)
  const hi = Math.ceil(i)
  return lo === hi ? ordenados[lo] : ordenados[lo] + (ordenados[hi] - ordenados[lo]) * (i - lo)
}

export function eventoVigenteEnTiempo(
  eventos: readonly EventoGeometriaRecalculo[],
  tRelMs: number,
): EventoGeometriaRecalculo | null {
  let vigente: EventoGeometriaRecalculo | null = null
  for (const evento of eventos) {
    if (evento.tActivacionRelMs <= tRelMs + 1e-9) vigente = evento
    else break
  }
  return vigente
}

export function geometriaVigenteEnTiempo(
  eventos: readonly EventoGeometriaRecalculo[],
  tRelMs: number,
): EventoGeometriaRecalculo | null {
  let vigente: EventoGeometriaRecalculo | null = null
  for (const evento of eventos) {
    if (evento.tActivacionRelMs > tRelMs + 1e-9) break
    if (evento.estado === 'ok' && evento.puntos.length >= 2) vigente = evento
  }
  return vigente
}

export function posicionEstrategiaEnTiempo(
  resultado: ResultadoEstrategiaHistorial | null,
  tRelMs: number,
): PuntoEstrategiaHistorial | null {
  if (!resultado?.puntos.length) return null
  let elegido = resultado.puntos[0]
  for (const punto of resultado.puntos) {
    if (punto.tRelMs <= tRelMs + 1e-9) elegido = punto
    else break
  }
  return elegido
}

/**
 * Reproduce una estrategia de recálculo de forma estrictamente causal:
 * cada geometría se activa sólo cuando su tActivacionRelMs ya ocurrió y no se
 * interpolan posiciones entre activaciones ni entre huecos de observación.
 */
export function reproducirEstrategiaHistorial(
  muestras: MuestraHistorial[],
  estrategia: EstrategiaGeometriaRecalculo,
): ResultadoEstrategiaHistorial {
  if (muestras.length < 2) throw new Error('El recorrido necesita al menos dos muestras')
  if (!estrategia.eventos.length) throw new Error('La estrategia no tiene eventos de geometría')
  const primero = estrategia.eventos[0]
  if (primero.tipo !== 'inicial' || primero.tActivacionRelMs > 0 || primero.estado !== 'ok' ||
      primero.puntos.length < 2) {
    throw new Error('La estrategia requiere un evento inicial válido en el instante cero')
  }
  const inicioMs = muestras[0].t
  const eventos = estrategia.eventos
  let indiceEvento = -1
  let ajustar: ReturnType<typeof crearAjusteCalles> | null = null
  let activacionVigente: number | null = null
  let estadoGeometria: 'ok' | 'fallback' | 'sin-geometria' = 'sin-geometria'
  const puntos: PuntoEstrategiaHistorial[] = []
  const muestrasAjustadas: MuestraHistorial[] = []
  let tiempoCalculoMs = 0

  for (let i = 0; i < muestras.length; i++) {
    const m = muestras[i]
    const tRelMs = m.t - inicioMs
    while (indiceEvento + 1 < eventos.length &&
           eventos[indiceEvento + 1].tActivacionRelMs <= tRelMs + 1e-9) {
      const evento = eventos[++indiceEvento]
      if (evento.estado === 'fallback') {
        estadoGeometria = 'fallback'
        ajustar = null
        activacionVigente = evento.tActivacionRelMs
        continue
      }
      if (evento.puntos.length >= 2) {
        ajustar = crearAjusteCalles(evento.puntos)
        estadoGeometria = 'ok'
        activacionVigente = evento.tActivacionRelMs
      }
    }

    const original: [number, number] = [m.lat, m.lng]
    let resultado: AjusteCalle | null = null
    if (ajustar) {
      const t0 = performance.now()
      resultado = ajustar({ lat: m.lat, lng: m.lng, t: m.t, precision: m.precision ?? null })
      tiempoCalculoMs += performance.now() - t0
    }
    let motivo: MotivoPuntoEstrategiaHistorial
    if (estadoGeometria === 'fallback') motivo = 'fallback'
    else if (estadoGeometria === 'sin-geometria') motivo = 'sin-geometria'
    else motivo = resultado ? resultado.motivo : 'ignorado'
    const ajustado: [number, number] = resultado && resultado.motivo === 'ajustado'
      ? [resultado.punto[0], resultado.punto[1]]
      : [m.lat, m.lng]
    puntos.push({
      indice: i,
      tRelMs,
      original,
      ajustado,
      motivo,
      distanciaRutaM: resultado?.distanciaRutaM ?? null,
      avanceM: resultado?.avanceM ?? null,
      sugerirRecalculo: Boolean(resultado?.sugerirRecalculo),
      eventoIndice: indiceEvento,
      tActivacionVigenteRelMs: activacionVigente,
    })
    muestrasAjustadas.push({ ...m, lat: ajustado[0], lng: ajustado[1] })
  }

  const intermedios = puntos.length >= 3 ? puntos.slice(1, -1) : []
  const motivos: Record<string, number> = {}
  const laterales: number[] = []
  const correcciones: number[] = []
  let ajustados = 0
  for (const punto of intermedios) {
    motivos[punto.motivo] = (motivos[punto.motivo] ?? 0) + 1
    if (typeof punto.distanciaRutaM === 'number') laterales.push(punto.distanciaRutaM)
    if (punto.motivo === 'ajustado') {
      ajustados++
      correcciones.push(distanciaMetros(
        { lat: punto.original[0], lng: punto.original[1] },
        { lat: punto.ajustado[0], lng: punto.ajustado[1] },
      ))
    }
  }
  const eventosRecalculo = eventos.filter(e => e.tipo === 'recalculo').length
  const fallbacks = eventos.filter(e => e.estado === 'fallback').length
  const motorCalibrado = simularMotorHistorial(muestrasAjustadas, 'actual', {
    motor: opcionesPerfilMotorGps('calibrado'),
  })
  return {
    estrategiaId: estrategia.id,
    maxRecalculos: estrategia.maxRecalculos,
    eventos,
    puntos,
    muestrasAjustadas,
    motorCalibrado,
    metricas: {
      puntosEvaluados: intermedios.length,
      puntosAjustados: ajustados,
      puntosConservadosGps: intermedios.length - ajustados,
      coberturaPct: intermedios.length ? ajustados / intermedios.length * 100 : 0,
      lateralMedianaM: percentil(laterales, 0.5),
      lateralP95M: percentil(laterales, 0.95),
      lateralMaxM: laterales.length ? Math.max(...laterales) : null,
      correccionTotalM: correcciones.reduce((t, v) => t + v, 0),
      correccionMaximaM: correcciones.length ? Math.max(...correcciones) : null,
      motivos,
      eventosRecalculo,
      solicitudesAcumuladas: eventos.length,
      presupuestoRestante: Math.max(0, estrategia.maxRecalculos - eventosRecalculo),
      fallbacks,
      estadoFallback: fallbacks > 0,
      tiempoCalculoMs,
    },
  }
}