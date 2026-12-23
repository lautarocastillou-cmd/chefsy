import {
  UMBRAL_HUECO_OBSERVACION_MS,
  clasificarIntervaloHistorial,
  distanciaMetros,
  resumirRecorrido,
  type ClaseIntervaloHistorial,
  type MuestraHistorial,
  type RecorridoHistorial,
  type ResumenObservadoRecorrido,
} from './historial-recorridos'
import { crearAjusteCalles, type AjusteCalle } from './ajuste-calles'
import { opcionesPerfilMotorGps } from './perfil-motor-gps'
import { crearReproductorGps, type OpcionesReproductorGps } from './trayecto-gps'
import { crearReproductorGpsLegado } from './trayecto-gps-base'

export type MotorHistorial = 'actual' | 'legado'
export type ModoReproductorHistorial =
  | 'observado' | 'actual' | 'legado' | 'calibrado' | 'calibrado-calles'
  | 'estrategia-recalculo' | 'calibrado-vigente'

export const PASO_SIMULACION_HISTORIAL_MS = 64
export const MAX_CUADROS_POR_MOTOR = 50_000
export const MAX_DURACION_SIMULACION_HISTORIAL_MS = 6 * 60 * 60 * 1000
export const MAX_VACIADO_COLA_HISTORIAL_MS = 120_000
export const UMBRAL_INTERRUPCION_HISTORIAL_MS = UMBRAL_HUECO_OBSERVACION_MS

export type CuadroMotorHistorial = {
  /** Tiempo relativo al inicio del recorrido observado. */
  t: number
  lat: number
  lng: number
  rumbo: number
  /** true cuando este cuadro es una discontinuidad de resincronización. */
  resincronizado: boolean
  /**
   * Tiempo relativo efectivo de la muestra que produjo la discontinuidad.
   * Permite conservar el evento aunque el remuestreo visual descarte cuadros.
   */
  tEventoRelMs?: number | null
}

export type OpcionesSimulacionHistorial = {
  pasoMs?: number
  maxCuadros?: number
  maxVaciadoMs?: number
  motor?: OpcionesReproductorGps
}

export type MarcaResyncHistorial = {
  tRelMs: number
  lat: number
  lng: number
}

export type MarcaInterrupcionHistorial = {
  inicioRelMs: number
  finRelMs: number
  duracionMs: number
  desde: [number, number]
  hasta: [number, number]
}

export type MetricasVaciadoColaHistorial = {
  duracionMs: number
  mayorSaltoVisualM: number
  mayorSaltoVisualMps: number
  mayorSaltoSinResyncM: number
  mayorSaltoSinResyncMps: number
  tiempoDetenidoConColaMs: number
  resincronizaciones: number
}

export type MuestraRechazadaHistorial = {
  tRelMs: number
  lat: number
  lng: number
}

export type MetricasMotorHistorial = {
  motor: MotorHistorial
  cuadros: CuadroMotorHistorial[]
  marcasResync: MarcaResyncHistorial[]
  resincronizaciones: number
  recuperaciones: number
  resincronizacionesPorKm: number
  /** Salto visual máximo normalizado por tiempo (m/s); comparable entre pasos. */
  mayorSaltoVisualMps: number
  mayorSaltoSinResyncMps: number
  mayorSaltoVisualM: number
  mayorSaltoSinResyncM: number
  /** Clasificación observada del recorrido (misma para ambos motores). */
  movimientoObservadoMs: number
  detencionObservadaMs: number
  huecoObservacionMs: number
  /** Categorías de tiempo del motor durante el período observado. */
  tiempoEsperaInicialMs: number
  tiempoEsperandoDatosMs: number
  tiempoDetenidoConColaMs: number
  /** Antigüedad media del último dato observado y atraso medio respecto a él. */
  antiguedadPromedioDatoMs: number | null
  atrasoPromedioUltimaObservadaM: number | null
  /** Latencia simulada de reproducción: llegada visual - timestamp de muestra. */
  latenciaEstimadaMs: number | null
  calendarioFirma: string
  eventosCalendario: number
  duracionObservadaMs: number
  duracionVaciadoColaMs: number
  duracionTotalVisualMs: number
  vaciadoTruncado: boolean
  vaciado: MetricasVaciadoColaHistorial
  distanciaPendienteAlCierreObservadoM: number
  distanciaPendienteM: number
  eventosRechazados: number
  ultimaMuestraRechazada: MuestraRechazadaHistorial | null
}

export type ClasificacionObservadaHistorial = {
  duracionMs: number
  movimientoObservadoMs: number
  detencionObservadaMs: number
  huecoObservacionMs: number
}

export type MotivoAjusteHistorial = AjusteCalle['motivo'] | 'ignorado' | 'sin-geometria'

export type ResultadoAjusteMuestraHistorial = {
  indice: number
  tRelMs: number
  original: [number, number]
  ajustado: [number, number]
  motivo: MotivoAjusteHistorial
  distanciaRutaM: number | null
  avanceM: number | null
  sugerirRecalculo: boolean
}

export type ResumenAjusteCallesHistorial = {
  disponible: boolean
  geometriaPuntos: number
  total: number
  ajustados: number
  descartados: number
  sugerenciasRecalculo: number
  motivos: Record<string, number>
  desplazamientoMedianoM: number | null
  desplazamientoP95M: number | null
  desplazamientoMaximoM: number | null
  puntos: ResultadoAjusteMuestraHistorial[]
}

export function ajustarMuestrasHistorial(
  muestras: MuestraHistorial[],
  geometria?: readonly (readonly [number, number])[] | null,
): { muestrasAjustadas: MuestraHistorial[]; resumen: ResumenAjusteCallesHistorial } {
  if (muestras.length < 2) throw new Error('El recorrido necesita al menos dos muestras')
  const disponible = Array.isArray(geometria) && geometria.length >= 2
  const ajustar = crearAjusteCalles(disponible && geometria ? geometria : [])
  const inicioMs = muestras[0].t
  const muestrasAjustadas: MuestraHistorial[] = []
  const puntos: ResultadoAjusteMuestraHistorial[] = []
  const motivos: Record<string, number> = {}
  const desplazamientos: number[] = []
  let sugerenciasRecalculo = 0
  let ajustados = 0

  for (let i = 0; i < muestras.length; i++) {
    const m = muestras[i]
    const original: [number, number] = [m.lat, m.lng]
    const resultado = disponible
      ? ajustar({ lat: m.lat, lng: m.lng, t: m.t, precision: m.precision ?? null })
      : null
    const motivo: MotivoAjusteHistorial = !disponible
      ? 'sin-geometria'
      : resultado ? resultado.motivo : 'ignorado'
    const ajustado: [number, number] =
      resultado && resultado.motivo === 'ajustado'
        ? [resultado.punto[0], resultado.punto[1]]
        : [m.lat, m.lng]
    if (motivo === 'ajustado') {
      ajustados++
      desplazamientos.push(distanciaMetros(
        { lat: original[0], lng: original[1] },
        { lat: ajustado[0], lng: ajustado[1] },
      ))
    }
    const sugerirRecalculo = Boolean(resultado?.sugerirRecalculo)
    if (sugerirRecalculo) sugerenciasRecalculo++
    motivos[motivo] = (motivos[motivo] ?? 0) + 1
    puntos.push({
      indice: i,
      tRelMs: m.t - inicioMs,
      original,
      ajustado,
      motivo,
      distanciaRutaM: resultado?.distanciaRutaM ?? null,
      avanceM: resultado?.avanceM ?? null,
      sugerirRecalculo,
    })
    muestrasAjustadas.push({ ...m, lat: ajustado[0], lng: ajustado[1] })
  }

  const ordenados = [...desplazamientos].sort((a, b) => a - b)
  const percentil = (q: number): number | null => {
    if (!ordenados.length) return null
    const i = (ordenados.length - 1) * q
    const lo = Math.floor(i)
    const hi = Math.ceil(i)
    return lo === hi ? ordenados[lo] : ordenados[lo] + (ordenados[hi] - ordenados[lo]) * (i - lo)
  }
  return {
    muestrasAjustadas,
    resumen: {
      disponible,
      geometriaPuntos: disponible && geometria ? geometria.length : 0,
      total: puntos.length,
      ajustados,
      descartados: puntos.length - ajustados,
      sugerenciasRecalculo,
      motivos,
      desplazamientoMedianoM: percentil(0.5),
      desplazamientoP95M: percentil(0.95),
      desplazamientoMaximoM: ordenados.length ? ordenados[ordenados.length - 1] : null,
      puntos,
    },
  }
}

export type AnalisisRecorridoHistorial = {
  recorridoId: string
  /** Duración del historial observado (compatibilidad). */
  duracionMs: number
  duracionObservadaMs: number
  /** Máximo entre observado y el vaciado visual de cola de ambos motores. */
  duracionTotalVisualMs: number
  observadas: ResumenObservadoRecorrido
  clasificacionObservada: ClasificacionObservadaHistorial
  marcasInterrupciones: MarcaInterrupcionHistorial[]
  actual: MetricasMotorHistorial
  legado: MetricasMotorHistorial
  calibrado: MetricasMotorHistorial
  calibradoCalles: MetricasMotorHistorial | null
  ajusteCalles: ResumenAjusteCallesHistorial
  comparacion: {
    calendarioIgual: boolean
    mismasMuestras: boolean
    eventosCalendario: number
    deltaLatenciaMs: number | null
    deltaMaxSaltoSinResyncM: number
    deltaMaxSaltoSinResyncMps: number
  }
}

type Punto = [number, number]
type ReproductorMinimo = {
  agregar: (
    fin: Punto, t: number, ahora: number, ruta?: Punto[], indice?: number,
    extra?: { precision?: number | null; intervalo?: number | null },
  ) => boolean
  avanzar: (ahora: number, completar?: boolean) => {
    punto: Punto; rumbo: number; final: boolean; resincronizado?: boolean
  } | undefined
  pendiente: () => boolean
}

export type PosicionMotorHistorial = {
  lat: number
  lng: number
  rumbo: number
  resincronizado: boolean
}

const rumboEntre = (a: MuestraHistorial, b: MuestraHistorial) => {
  const dx = (b.lng - a.lng) * Math.cos((a.lat * Math.PI) / 180)
  const dy = b.lat - a.lat
  if (Math.hypot(dx, dy) < 1e-12) return 0
  return (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360
}

const crearMotorHistorial = (
  tipo: MotorHistorial,
  origen: MuestraHistorial,
  rumbo: number,
  opcionesMotor?: OpcionesReproductorGps,
): ReproductorMinimo => {
  if (tipo === 'legado') {
    const legado = crearReproductorGpsLegado([origen.lat, origen.lng], origen.t, rumbo)
    return {
      agregar: (fin, t, ahora, ruta = [], indice = 0) => legado.agregar(fin, t, ahora, ruta, indice),
      avanzar: (ahora, completar = false) => {
        const estado = legado.avanzar(ahora, completar)
        if (!estado) return
        return { ...estado, resincronizado: false }
      },
      pendiente: () => legado.pendiente(),
    }
  }
  const actual = crearReproductorGps([origen.lat, origen.lng], origen.t, rumbo, opcionesMotor)
  return {
    agregar: (fin, t, ahora, ruta = [], indice = 0, extra) =>
      actual.agregar(fin, t, ahora, ruta, indice, extra),
    avanzar: (ahora, completar = false) => actual.avanzar(ahora, completar),
    pendiente: () => actual.pendiente(),
  }
}

export function firmaCalendarioHistorial(muestras: MuestraHistorial[]): string {
  let h1 = 2166136261 >>> 0
  let h2 = 2246822519 >>> 0
  for (const m of muestras) {
    const partes = [m.t, m.lat, m.lng, m.precision ?? 0]
    for (const valor of partes) {
      const texto = String(valor)
      for (let i = 0; i < texto.length; i++) {
        h1 = Math.imul(h1 ^ texto.charCodeAt(i), 16777619) >>> 0
        h2 = Math.imul(h2 + texto.charCodeAt(i) + ((h1 << 6) >>> 0) + (h1 >>> 2), 2654435761) >>> 0
      }
      h1 = Math.imul(h1 ^ 44, 16777619) >>> 0
    }
  }
  return muestras.length + ':' + h1.toString(16) + h2.toString(16)
}

function marcasInterrupcionesDe(muestras: MuestraHistorial[], inicioMs: number): MarcaInterrupcionHistorial[] {
  const marcas: MarcaInterrupcionHistorial[] = []
  for (let i = 1; i < muestras.length; i++) {
    const gap = muestras[i].t - muestras[i - 1].t
    if (gap > UMBRAL_INTERRUPCION_HISTORIAL_MS && marcas.length < 5000) {
      marcas.push({
        inicioRelMs: muestras[i - 1].t - inicioMs,
        finRelMs: muestras[i].t - inicioMs,
        duracionMs: gap,
        desde: [muestras[i - 1].lat, muestras[i - 1].lng],
        hasta: [muestras[i].lat, muestras[i].lng],
      })
    }
  }
  return marcas
}

export function simularMotorHistorial(
  muestras: MuestraHistorial[],
  tipo: MotorHistorial,
  opciones: OpcionesSimulacionHistorial = {},
): MetricasMotorHistorial {
  if (muestras.length < 2) throw new Error('El recorrido necesita al menos dos muestras')
  const inicioMs = muestras[0].t
  const duracionObservadaMs = muestras[muestras.length - 1].t - inicioMs
  if (duracionObservadaMs <= 0) throw new Error('La duración del recorrido debe ser positiva')
  if (duracionObservadaMs > MAX_DURACION_SIMULACION_HISTORIAL_MS) {
    throw new Error('El recorrido supera la duración máxima permitida para el análisis local')
  }

  const resumenObservado = resumirRecorrido(muestras)
  const clasesIntervalo: ClaseIntervaloHistorial[] = []
  for (let i = 1; i < muestras.length; i++) {
    clasesIntervalo.push(clasificarIntervaloHistorial(muestras[i - 1], muestras[i]))
  }
  const intervaloEnTiempo = (tRelMs: number): { clase: ClaseIntervaloHistorial; indice: number } => {
    if (!clasesIntervalo.length) return { clase: 'detencion', indice: 0 }
    let lo = 0
    let hi = muestras.length - 1
    let idx = 0
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (muestras[mid].t - inicioMs <= tRelMs) {
        idx = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    const indice = Math.max(0, Math.min(clasesIntervalo.length - 1, idx))
    return { clase: clasesIntervalo[indice], indice }
  }

  const baseLocal = performance.now()
  const rumboInicial = rumboEntre(muestras[0], muestras[1])
  const motor = crearMotorHistorial(tipo, muestras[0], rumboInicial, opciones.motor)
  const inicial: Punto = [muestras[0].lat, muestras[0].lng]
  let visible: Punto = inicial
  let rumbo = rumboInicial
  const cuadros: CuadroMotorHistorial[] = []
  const marcasResync: MarcaResyncHistorial[] = []
  let indiceEvento = 1
  let tiempoMetricasPrevio = 0
  let mayorSaltoVisualM = 0
  let mayorSaltoSinResyncM = 0
  let mayorSaltoVisualMps = 0
  let mayorSaltoSinResyncMps = 0
  let resincronizaciones = 0
  let tiempoEsperaInicialMs = 0
  let tiempoEsperandoDatosMs = 0
  let tiempoDetenidoConColaMs = 0
  let sumaAtrasoPonderado = 0
  let sumaAntiguedadPonderada = 0
  let latenciaTotalMs = 0
  let latenciaCuentas = 0
  let eventosRechazados = 0
  let ultimaMuestraRechazada: MuestraRechazadaHistorial | null = null

  let ultimaObsPunto: Punto = inicial
  let ultimaObsRelMs = 0
  let ultimoPuntoAceptado: Punto = inicial
  let muestrasPendientesLatencia: { relMs: number; punto: Punto }[] = []

  const pasoMs = Math.max(1, Math.min(1000, Math.floor(opciones.pasoMs ?? PASO_SIMULACION_HISTORIAL_MS)))
  const maxCuadros = Math.max(2, Math.floor(opciones.maxCuadros ?? MAX_CUADROS_POR_MOTOR))
  const maxVaciadoMs = Math.max(0, Math.min(
    MAX_VACIADO_COLA_HISTORIAL_MS,
    Math.floor(opciones.maxVaciadoMs ?? MAX_VACIADO_COLA_HISTORIAL_MS),
  ))
  const pasosTotales = Math.max(1, Math.ceil(duracionObservadaMs / pasoMs))
  const cadaCuadro = Math.max(1, Math.ceil(pasosTotales / maxCuadros))
  let iteracion = 0
  let tObj = 0
  let ultimoCuadroRegistrado = 0
  const eventosEntregadosEstePaso: { relMs: number; punto: Punto }[] = []

  const registrarCuadro = (
    t: number,
    pos: Punto,
    rumboCuadro: number,
    resincronizado = false,
    tEventoRelMs: number | null = null,
  ) => {
    const ultimo = cuadros[cuadros.length - 1]
    if (ultimo && t <= ultimo.t) {
      if (resincronizado && ultimo.t === t) {
        ultimo.lat = pos[0]
        ultimo.lng = pos[1]
        ultimo.rumbo = rumboCuadro
        ultimo.resincronizado = true
        ultimo.tEventoRelMs = tEventoRelMs ?? ultimo.tEventoRelMs ?? t
      }
      return
    }
    cuadros.push({
      t,
      lat: pos[0],
      lng: pos[1],
      rumbo: rumboCuadro,
      resincronizado,
      tEventoRelMs,
    })
  }

  const registrarResync = (tObjActual: number) => {
    resincronizaciones++
    const eventoCoincidente = [...eventosEntregadosEstePaso].reverse().find(ev =>
      distanciaMetros(
        { lat: ev.punto[0], lng: ev.punto[1] },
        { lat: visible[0], lng: visible[1] },
      ) < 1,
    )
    const eventoRel = eventoCoincidente?.relMs ??
      eventosEntregadosEstePaso[eventosEntregadosEstePaso.length - 1]?.relMs ??
      tObjActual
    let tResync = Math.min(tObjActual, Math.max(0, eventoRel))
    const ultimoCuadro = cuadros[cuadros.length - 1]
    if (ultimoCuadro && tResync <= ultimoCuadro.t) {
      tResync = Math.min(tObjActual > ultimoCuadro.t ? tObjActual : ultimoCuadro.t + 1, ultimoCuadro.t + 1)
    }
    registrarCuadro(tResync, visible, rumbo, true, tResync)
    if (marcasResync.length < 5000) {
      marcasResync.push({ tRelMs: tResync, lat: visible[0], lng: visible[1] })
    }
    // Las muestras anteriores que el resync saltó ya no se alcanzarán;
    // conservar sólo las cercanas al nuevo punto o las posteriores al evento.
    muestrasPendientesLatencia = muestrasPendientesLatencia.filter(item =>
      item.relMs >= tResync ||
      distanciaMetros(
        { lat: item.punto[0], lng: item.punto[1] },
        { lat: visible[0], lng: visible[1] },
      ) < 0.5,
    )
    return tResync
  }

  const revisarLatencia = (tActual: number) => {
    if (!muestrasPendientesLatencia.length) return
    const restantes: { relMs: number; punto: Punto }[] = []
    for (const item of muestrasPendientesLatencia) {
      if (distanciaMetros(
        { lat: visible[0], lng: visible[1] },
        { lat: item.punto[0], lng: item.punto[1] },
      ) < 0.5) {
        latenciaTotalMs += Math.max(0, tActual - item.relMs)
        latenciaCuentas++
      } else {
        restantes.push(item)
      }
    }
    muestrasPendientesLatencia = restantes
  }

  // ── Período observado ───────────────────────────────────────────────────────
  while (true) {
    const dt = tObj - tiempoMetricasPrevio
    const pendienteAntes = motor.pendiente()
    eventosEntregadosEstePaso.length = 0
    while (indiceEvento < muestras.length &&
           muestras[indiceEvento].t - inicioMs <= tObj + 1e-9) {
      const m = muestras[indiceEvento]
      const relMs = m.t - inicioMs
      const ahoraEvento = baseLocal + Math.max(0, relMs)
      const extra = m.precision !== undefined ? { precision: m.precision } : undefined
      const aceptada = motor.agregar([m.lat, m.lng], m.t, ahoraEvento, [], 0, extra)
      if (aceptada) {
        ultimoPuntoAceptado = [m.lat, m.lng]
        muestrasPendientesLatencia.push({ relMs, punto: [m.lat, m.lng] })
      } else {
        const esLatidoCercano = distanciaMetros(
          { lat: ultimoPuntoAceptado[0], lng: ultimoPuntoAceptado[1] },
          { lat: m.lat, lng: m.lng },
        ) < 1.5
        if (!esLatidoCercano) {
          eventosRechazados++
          ultimaMuestraRechazada = { tRelMs: relMs, lat: m.lat, lng: m.lng }
        }
      }
      eventosEntregadosEstePaso.push({ relMs, punto: [m.lat, m.lng] })
      ultimaObsPunto = [m.lat, m.lng]
      ultimaObsRelMs = relMs
      indiceEvento++
    }

    let movimiento = 0
    let resyncRegistradoEnIteracion = false
    if (tObj > 0) {
      const estado = motor.avanzar(baseLocal + tObj)
      if (estado) {
        movimiento = distanciaMetros(
          { lat: visible[0], lng: visible[1] },
          { lat: estado.punto[0], lng: estado.punto[1] },
        )
        visible = estado.punto
        rumbo = estado.rumbo
        if (dt > 0) {
          const dtSeg = dt / 1000
          const saltoMps = movimiento / dtSeg
          if (saltoMps > mayorSaltoVisualMps) mayorSaltoVisualMps = saltoMps
          if (!estado.resincronizado && saltoMps > mayorSaltoSinResyncMps) {
            mayorSaltoSinResyncMps = saltoMps
          }
        }
        if (movimiento > mayorSaltoVisualM) mayorSaltoVisualM = movimiento
        if (estado.resincronizado) {
          registrarResync(tObj)
          resyncRegistradoEnIteracion = true
        } else if (movimiento > mayorSaltoSinResyncM) {
          mayorSaltoSinResyncM = movimiento
        }
        revisarLatencia(tObj)
      }
    }

    if (dt > 0) {
      const { clase, indice: indiceIntervalo } = intervaloEnTiempo(tiempoMetricasPrevio)
      if (clase === 'movimiento' && !pendienteAntes && movimiento < 0.001) {
        if (indiceIntervalo === 0) tiempoEsperaInicialMs += dt
        else tiempoEsperandoDatosMs += dt
      } else if (pendienteAntes && movimiento < 0.001) {
        tiempoDetenidoConColaMs += dt
      }
      const distaUltima = distanciaMetros(
        { lat: visible[0], lng: visible[1] },
        { lat: ultimaObsPunto[0], lng: ultimaObsPunto[1] },
      )
      sumaAtrasoPonderado += distaUltima * dt
      sumaAntiguedadPonderada += Math.max(0, tObj - ultimaObsRelMs) * dt
    }

    tiempoMetricasPrevio = tObj
    const debeRegistrar = tObj === 0 || tObj === duracionObservadaMs ||
      (iteracion % cadaCuadro === 0 && tObj - ultimoCuadroRegistrado >= pasoMs)
    if (debeRegistrar && !resyncRegistradoEnIteracion) {
      registrarCuadro(tObj, visible, rumbo)
      ultimoCuadroRegistrado = tObj
    } else if (resyncRegistradoEnIteracion) {
      const ultimoCuadro = cuadros[cuadros.length - 1]
      if (ultimoCuadro) ultimoCuadroRegistrado = ultimoCuadro.t
    }
    if (tObj >= duracionObservadaMs) break
    iteracion++
    tObj = Math.min(duracionObservadaMs, iteracion * pasoMs)
  }

  const distanciaPendienteAlCierreObservadoM = distanciaMetros(
    { lat: visible[0], lng: visible[1] },
    { lat: ultimaObsPunto[0], lng: ultimaObsPunto[1] },
  )

  // ── Período de vaciado de cola: sin muestras nuevas ni extrapolación ────────
  const vaciado: MetricasVaciadoColaHistorial = {
    duracionMs: 0,
    mayorSaltoVisualM: 0,
    mayorSaltoVisualMps: 0,
    mayorSaltoSinResyncM: 0,
    mayorSaltoSinResyncMps: 0,
    tiempoDetenidoConColaMs: 0,
    resincronizaciones: 0,
  }
  let duracionVaciadoColaMs = 0
  let vaciadoTruncado = false
  let iteracionDrenaje = 0
  let tiempoDrenajePrevio = duracionObservadaMs
  let tDrenaje = duracionObservadaMs
  while (motor.pendiente() && duracionVaciadoColaMs < maxVaciadoMs) {
    const avance = Math.min(pasoMs, maxVaciadoMs - duracionVaciadoColaMs)
    if (avance <= 0) break
    tDrenaje += avance
    duracionVaciadoColaMs += avance
    iteracionDrenaje++
    const dt = tDrenaje - tiempoDrenajePrevio
    tiempoDrenajePrevio = tDrenaje
    const pendienteAntes = motor.pendiente()
    const estado = motor.avanzar(baseLocal + tDrenaje)
    let movimiento = 0
    let resyncDrenaje = false
    if (estado) {
      movimiento = distanciaMetros(
        { lat: visible[0], lng: visible[1] },
        { lat: estado.punto[0], lng: estado.punto[1] },
      )
      visible = estado.punto
      rumbo = estado.rumbo
      if (movimiento > vaciado.mayorSaltoVisualM) vaciado.mayorSaltoVisualM = movimiento
      if (dt > 0) {
        const saltoMps = movimiento / (dt / 1000)
        if (saltoMps > vaciado.mayorSaltoVisualMps) vaciado.mayorSaltoVisualMps = saltoMps
        if (!estado.resincronizado && saltoMps > vaciado.mayorSaltoSinResyncMps) {
          vaciado.mayorSaltoSinResyncMps = saltoMps
        }
      }
      if (estado.resincronizado) {
        vaciado.resincronizaciones++
        resincronizaciones++
        registrarCuadro(tDrenaje, visible, rumbo, true, tDrenaje)
        if (marcasResync.length < 5000) {
          marcasResync.push({ tRelMs: tDrenaje, lat: visible[0], lng: visible[1] })
        }
        resyncDrenaje = true
        muestrasPendientesLatencia = muestrasPendientesLatencia.filter(item =>
          distanciaMetros(
            { lat: item.punto[0], lng: item.punto[1] },
            { lat: visible[0], lng: visible[1] },
          ) < 0.5,
        )
      } else if (movimiento > vaciado.mayorSaltoSinResyncM) {
        vaciado.mayorSaltoSinResyncM = movimiento
      }
      revisarLatencia(tDrenaje)
    }
    if (pendienteAntes && movimiento < 0.001) {
      vaciado.tiempoDetenidoConColaMs += dt
    }
    const esFinal = !motor.pendiente() || duracionVaciadoColaMs >= maxVaciadoMs
    if (!resyncDrenaje && (iteracionDrenaje % cadaCuadro === 0 || esFinal)) {
      registrarCuadro(tDrenaje, visible, rumbo)
      ultimoCuadroRegistrado = tDrenaje
    }
  }
  if (motor.pendiente() && duracionVaciadoColaMs >= maxVaciadoMs) vaciadoTruncado = true
  vaciado.duracionMs = duracionVaciadoColaMs
  const duracionTotalVisualMs = duracionObservadaMs + duracionVaciadoColaMs
  const ultimoCuadro = cuadros[cuadros.length - 1]
  if (!ultimoCuadro || ultimoCuadro.t < duracionTotalVisualMs) {
    registrarCuadro(duracionTotalVisualMs, visible, rumbo)
  } else if (ultimoCuadro.t === duracionTotalVisualMs && !ultimoCuadro.resincronizado) {
    ultimoCuadro.lat = visible[0]
    ultimoCuadro.lng = visible[1]
    ultimoCuadro.rumbo = rumbo
  }

  const distanciaPendienteM = distanciaMetros(
    { lat: visible[0], lng: visible[1] },
    { lat: ultimaObsPunto[0], lng: ultimaObsPunto[1] },
  )
  const km = resumenObservado.distanciaM / 1000
  return {
    motor: tipo,
    cuadros,
    marcasResync,
    resincronizaciones,
    recuperaciones: resincronizaciones,
    resincronizacionesPorKm: km > 0 ? resincronizaciones / km : 0,
    mayorSaltoVisualMps,
    mayorSaltoSinResyncMps,
    mayorSaltoVisualM,
    mayorSaltoSinResyncM,
    movimientoObservadoMs: resumenObservado.movimientoObservadoMs,
    detencionObservadaMs: resumenObservado.detencionObservadaMs,
    huecoObservacionMs: resumenObservado.huecoObservacionMs,
    tiempoEsperaInicialMs,
    tiempoEsperandoDatosMs,
    tiempoDetenidoConColaMs,
    antiguedadPromedioDatoMs: tiempoMetricasPrevio > 0
      ? sumaAntiguedadPonderada / tiempoMetricasPrevio
      : null,
    atrasoPromedioUltimaObservadaM: tiempoMetricasPrevio > 0
      ? sumaAtrasoPonderado / tiempoMetricasPrevio
      : null,
    latenciaEstimadaMs: latenciaCuentas > 0 ? latenciaTotalMs / latenciaCuentas : null,
    calendarioFirma: firmaCalendarioHistorial(muestras),
    eventosCalendario: muestras.length,
    duracionObservadaMs,
    duracionVaciadoColaMs,
    duracionTotalVisualMs,
    vaciadoTruncado,
    vaciado,
    distanciaPendienteAlCierreObservadoM,
    distanciaPendienteM,
    eventosRechazados,
    ultimaMuestraRechazada,
  }
}

export type OpcionesAnalisisRecorridoHistorial = {
  motor?: OpcionesReproductorGps
  motorCalibrado?: OpcionesReproductorGps
  geometria?: readonly (readonly [number, number])[] | null
  pasoMs?: number
  maxVaciadoMs?: number
}

export function analizarRecorridoHistorial(
  recorrido: RecorridoHistorial,
  opciones: OpcionesAnalisisRecorridoHistorial = {},
): AnalisisRecorridoHistorial {
  const muestras = recorrido.muestras
  if (muestras.length < 2) throw new Error('El recorrido no tiene muestras suficientes')
  const inicioMs = muestras[0].t
  const duracionMs = muestras[muestras.length - 1].t - inicioMs
  const observadas = resumirRecorrido(muestras)
  const marcasInterrupciones = marcasInterrupcionesDe(muestras, inicioMs)
  const actual = simularMotorHistorial(muestras, 'actual', {
    motor: opciones.motor,
    pasoMs: opciones.pasoMs,
    maxVaciadoMs: opciones.maxVaciadoMs,
  })
  const legado = simularMotorHistorial(muestras, 'legado', {
    pasoMs: opciones.pasoMs,
    maxVaciadoMs: opciones.maxVaciadoMs,
  })
  const opcionesCalibradas = opciones.motorCalibrado ?? opcionesPerfilMotorGps('calibrado')
  const calibrado = simularMotorHistorial(muestras, 'actual', {
    motor: opcionesCalibradas,
    pasoMs: opciones.pasoMs,
    maxVaciadoMs: opciones.maxVaciadoMs,
  })
  const ajuste = ajustarMuestrasHistorial(muestras, opciones.geometria ?? null)
  const calibradoCalles = ajuste.resumen.disponible
    ? simularMotorHistorial(ajuste.muestrasAjustadas, 'actual', {
        motor: opcionesCalibradas,
        pasoMs: opciones.pasoMs,
        maxVaciadoMs: opciones.maxVaciadoMs,
      })
    : null
  const calendarioIgual = actual.calendarioFirma === legado.calendarioFirma &&
    actual.eventosCalendario === legado.eventosCalendario
  const duracionTotalVisualMs = Math.max(
    duracionMs, actual.duracionTotalVisualMs, legado.duracionTotalVisualMs,
  )
  return {
    recorridoId: recorrido.id,
    duracionMs,
    duracionObservadaMs: duracionMs,
    duracionTotalVisualMs,
    observadas,
    clasificacionObservada: {
      duracionMs,
      movimientoObservadoMs: observadas.movimientoObservadoMs,
      detencionObservadaMs: observadas.detencionObservadaMs,
      huecoObservacionMs: observadas.huecoObservacionMs,
    },
    marcasInterrupciones,
    actual,
    legado,
    calibrado,
    calibradoCalles,
    ajusteCalles: ajuste.resumen,
    comparacion: {
      calendarioIgual,
      mismasMuestras: calendarioIgual,
      eventosCalendario: muestras.length,
      deltaLatenciaMs: actual.latenciaEstimadaMs !== null && legado.latenciaEstimadaMs !== null
        ? actual.latenciaEstimadaMs - legado.latenciaEstimadaMs
        : null,
      deltaMaxSaltoSinResyncM: actual.mayorSaltoSinResyncM - legado.mayorSaltoSinResyncM,
      deltaMaxSaltoSinResyncMps: actual.mayorSaltoSinResyncMps - legado.mayorSaltoSinResyncMps,
    },
  }
}

export function indiceMuestraEnTiempo(
  muestras: MuestraHistorial[],
  inicioMs: number,
  tRelMs: number,
): number {
  if (!muestras.length) return 0
  let lo = 0
  let hi = muestras.length - 1
  let mejor = 0
  const objetivo = inicioMs + Math.max(0, tRelMs)
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (muestras[mid].t <= objetivo) {
      mejor = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return mejor
}

export type PosicionObservadaHistorial = {
  lat: number
  lng: number
  rumbo: number
  indice: number
  tRelMuestraMs: number
}

export function posicionObservadaEnTiempo(
  muestras: MuestraHistorial[],
  tRelMs: number,
): PosicionObservadaHistorial {
  if (!muestras.length) throw new Error('Sin muestras observadas')
  const inicioMs = muestras[0].t
  const indice = indiceMuestraEnTiempo(muestras, inicioMs, tRelMs)
  const muestra = muestras[indice]
  const siguiente = muestras[Math.min(muestras.length - 1, indice + 1)]
  return {
    lat: muestra.lat,
    lng: muestra.lng,
    rumbo: siguiente.t > muestra.t ? rumboEntre(muestra, siguiente) : 0,
    indice,
    tRelMuestraMs: muestra.t - inicioMs,
  }
}

export function indiceCuadroEnTiempo(cuadros: CuadroMotorHistorial[], tRelMs: number): number {
  if (!cuadros.length) return 0
  let lo = 0
  let hi = cuadros.length - 1
  let mejor = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cuadros[mid].t <= tRelMs) {
      mejor = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return mejor
}

export function posicionMotorEnTiempo(
  cuadros: CuadroMotorHistorial[],
  tRelMs: number,
): PosicionMotorHistorial {
  if (!cuadros.length) throw new Error('Sin cuadros del motor')
  const indice = indiceCuadroEnTiempo(cuadros, tRelMs)
  const actual = cuadros[indice]
  const siguiente = cuadros[indice + 1]
  if (!siguiente) {
    return { lat: actual.lat, lng: actual.lng, rumbo: actual.rumbo, resincronizado: Boolean(actual.resincronizado) }
  }
  // Una discontinuidad de resincronización no se interpola: antes del
  // instante efectivo se conserva la última posición realmente disponible.
  if (siguiente.resincronizado) {
    return { lat: actual.lat, lng: actual.lng, rumbo: actual.rumbo, resincronizado: Boolean(actual.resincronizado) }
  }
  const dt = siguiente.t - actual.t
  const fraccion = dt > 0 ? Math.max(0, Math.min(1, (tRelMs - actual.t) / dt)) : 0
  const delta = ((siguiente.rumbo - actual.rumbo + 540) % 360) - 180
  return {
    lat: actual.lat + (siguiente.lat - actual.lat) * fraccion,
    lng: actual.lng + (siguiente.lng - actual.lng) * fraccion,
    rumbo: (actual.rumbo + delta * fraccion + 360) % 360,
    resincronizado: Boolean(actual.resincronizado),
  }
}

/** true si hay un cuadro de resincronización en (desde, hasta]. */
export function hayResyncEnRango(
  cuadros: CuadroMotorHistorial[],
  desdeExclusivo: number,
  hastaInclusivo: number,
): boolean {
  if (!cuadros.length || hastaInclusivo <= desdeExclusivo) return false
  let lo = 0
  let hi = cuadros.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (cuadros[mid].t <= desdeExclusivo) lo = mid + 1
    else hi = mid
  }
  for (let i = lo; i < cuadros.length && cuadros[i].t <= hastaInclusivo; i++) {
    if (cuadros[i].resincronizado) return true
  }
  return false
}

export function siguienteTiempoReproductor(
  tiempoMs: number,
  deltaMs: number,
  velocidad: number,
  duracionMs: number,
): number {
  if (!Number.isFinite(tiempoMs) || !Number.isFinite(deltaMs) || !Number.isFinite(velocidad)) return tiempoMs
  if (deltaMs <= 0 || velocidad <= 0) return Math.max(0, Math.min(duracionMs, tiempoMs))
  return Math.max(0, Math.min(duracionMs, tiempoMs + deltaMs * velocidad))
}

export function metricasMotorPorModo(
  analisis: AnalisisRecorridoHistorial | null,
  modo: ModoReproductorHistorial,
): MetricasMotorHistorial | null {
  if (!analisis) return null
  if (modo === 'actual') return analisis.actual
  if (modo === 'legado') return analisis.legado
  if (modo === 'calibrado') return analisis.calibrado
  if (modo === 'calibrado-calles') return analisis.calibradoCalles
  return null
}

/** Duración visual a utilizar por el reproductor según el modo elegido. */
export function duracionReproduccionHistorial(
  analisis: AnalisisRecorridoHistorial | null,
  modo: ModoReproductorHistorial,
  duracionObservadaMs: number,
  duracionEstrategiaMs = 0,
): number {
  if (modo === 'observado') return Math.max(0, duracionObservadaMs)
  if (modo === 'estrategia-recalculo') return Math.max(0, duracionObservadaMs)
  if (modo === 'calibrado-vigente') {
    return Math.max(duracionObservadaMs, duracionEstrategiaMs || 0)
  }
  if (!analisis) return Math.max(0, duracionObservadaMs)
  if (modo === 'actual' || modo === 'legado') {
    return Math.max(duracionObservadaMs, analisis.duracionTotalVisualMs)
  }
  const metricas = modo === 'calibrado' ? analisis.calibrado : analisis.calibradoCalles ?? analisis.calibrado
  return Math.max(duracionObservadaMs, metricas.duracionTotalVisualMs)
}

export const VELOCIDADES_HISTORIAL = [0.5, 1, 2, 4, 8] as const
