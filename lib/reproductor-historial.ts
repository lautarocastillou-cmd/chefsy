import {
  distanciaMetros,
  resumirRecorrido,
  type MuestraHistorial,
  type RecorridoHistorial,
  type ResumenObservadoRecorrido,
} from './historial-recorridos'
import { crearReproductorGps } from './trayecto-gps'
import { crearReproductorGpsLegado } from './trayecto-gps-base'

export type MotorHistorial = 'actual' | 'legado'
export type ModoReproductorHistorial = 'observado' | 'actual' | 'legado'

export const PASO_SIMULACION_HISTORIAL_MS = 64
export const MAX_CUADROS_POR_MOTOR = 50_000
export const MAX_DURACION_SIMULACION_HISTORIAL_MS = 6 * 60 * 60 * 1000
export const MAX_VACIADO_COLA_HISTORIAL_MS = 120_000
export const UMBRAL_INTERRUPCION_HISTORIAL_MS = 15_000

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
  mayorSaltoSinResyncM: number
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
  resincronizacionesPorKm: number
  mayorSaltoVisualM: number
  mayorSaltoSinResyncM: number
  tiempoEsperandoDatosMs: number
  tiempoDetenidoConColaMs: number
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

export type AnalisisRecorridoHistorial = {
  recorridoId: string
  /** Duración del historial observado (compatibilidad). */
  duracionMs: number
  duracionObservadaMs: number
  /** Máximo entre observado y el vaciado visual de cola de ambos motores. */
  duracionTotalVisualMs: number
  observadas: ResumenObservadoRecorrido
  marcasInterrupciones: MarcaInterrupcionHistorial[]
  actual: MetricasMotorHistorial
  legado: MetricasMotorHistorial
  comparacion: {
    calendarioIgual: boolean
    mismasMuestras: boolean
    eventosCalendario: number
    deltaLatenciaMs: number
    deltaMaxSaltoSinResyncM: number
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
  const actual = crearReproductorGps([origen.lat, origen.lng], origen.t, rumbo)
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

  const baseLocal = performance.now()
  const rumboInicial = rumboEntre(muestras[0], muestras[1])
  const motor = crearMotorHistorial(tipo, muestras[0], rumboInicial)
  const inicial: Punto = [muestras[0].lat, muestras[0].lng]
  let visible: Punto = inicial
  let rumbo = rumboInicial
  const cuadros: CuadroMotorHistorial[] = []
  const marcasResync: MarcaResyncHistorial[] = []
  let indiceEvento = 1
  let tiempoMetricasPrevio = 0
  let mayorSaltoVisualM = 0
  let mayorSaltoSinResyncM = 0
  let resincronizaciones = 0
  let tiempoEsperandoDatosMs = 0
  let tiempoDetenidoConColaMs = 0
  let sumaLatenciaPonderada = 0
  let tiempoLatenciaTotal = 0
  let eventosRechazados = 0
  let ultimaMuestraRechazada: MuestraRechazadaHistorial | null = null

  let ultimaObs: { punto: Punto; tServidor: number } = {
    punto: inicial,
    tServidor: muestras[0].t,
  }
  let velocidadReferenciaMps = 0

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
    return tResync
  }

  // ── Período observado: desde la primera hasta la última muestra ────────────
  while (true) {
    const dt = tObj - tiempoMetricasPrevio
    const pendienteAntes = motor.pendiente()
    eventosEntregadosEstePaso.length = 0
    // Las muestras observadas se entregan en su timestamp relativo real,
    // conservando los huecos; no se generan puntos intermedios.
    while (indiceEvento < muestras.length &&
           muestras[indiceEvento].t - inicioMs <= tObj + 1e-9) {
      const m = muestras[indiceEvento]
      const relMs = m.t - inicioMs
      const ahoraEvento = baseLocal + Math.max(0, relMs)
      const extra = m.precision !== undefined ? { precision: m.precision } : undefined
      const anterior = ultimaObs
      const aceptada = motor.agregar([m.lat, m.lng], m.t, ahoraEvento, [], 0, extra)
      if (!aceptada) {
        eventosRechazados++
        ultimaMuestraRechazada = { tRelMs: relMs, lat: m.lat, lng: m.lng }
      }
      eventosEntregadosEstePaso.push({ relMs, punto: [m.lat, m.lng] })
      const dtObs = (m.t - anterior.tServidor) / 1000
      if (dtObs > 0) {
        const distObs = distanciaMetros(
          { lat: anterior.punto[0], lng: anterior.punto[1] },
          { lat: m.lat, lng: m.lng },
        )
        velocidadReferenciaMps = distObs / dtObs
      }
      ultimaObs = { punto: [m.lat, m.lng], tServidor: m.t }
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
        if (movimiento > mayorSaltoVisualM) mayorSaltoVisualM = movimiento
        if (estado.resincronizado) {
          registrarResync(tObj)
          resyncRegistradoEnIteracion = true
        } else if (movimiento > mayorSaltoSinResyncM) {
          mayorSaltoSinResyncM = movimiento
        }
      }
    }

    if (dt > 0) {
      if (!pendienteAntes && movimiento < 0.001) {
        tiempoEsperandoDatosMs += dt
      } else if (pendienteAntes && movimiento < 0.001) {
        tiempoDetenidoConColaMs += dt
      }
      const distaUltima = distanciaMetros(
        { lat: visible[0], lng: visible[1] },
        { lat: ultimaObs.punto[0], lng: ultimaObs.punto[1] },
      )
      const latencia = distaUltima > 0.5 && velocidadReferenciaMps > 0.1
        ? (distaUltima / velocidadReferenciaMps) * 1000
        : 0
      sumaLatenciaPonderada += latencia * dt
      tiempoLatenciaTotal += dt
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
    { lat: ultimaObs.punto[0], lng: ultimaObs.punto[1] },
  )

  // ── Período de vaciado de cola: sin muestras nuevas ni extrapolación ───────
  const vaciado: MetricasVaciadoColaHistorial = {
    duracionMs: 0,
    mayorSaltoVisualM: 0,
    mayorSaltoSinResyncM: 0,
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
      if (estado.resincronizado) {
        vaciado.resincronizaciones++
        resincronizaciones++
        registrarCuadro(tDrenaje, visible, rumbo, true, tDrenaje)
        if (marcasResync.length < 5000) {
          marcasResync.push({ tRelMs: tDrenaje, lat: visible[0], lng: visible[1] })
        }
        resyncDrenaje = true
      } else if (movimiento > vaciado.mayorSaltoSinResyncM) {
        vaciado.mayorSaltoSinResyncM = movimiento
      }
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
    { lat: ultimaObs.punto[0], lng: ultimaObs.punto[1] },
  )
  const resumen = resumirRecorrido(muestras)
  const km = resumen.distanciaM / 1000
  return {
    motor: tipo,
    cuadros,
    marcasResync,
    resincronizaciones,
    resincronizacionesPorKm: km > 0 ? resincronizaciones / km : 0,
    mayorSaltoVisualM,
    mayorSaltoSinResyncM,
    tiempoEsperandoDatosMs,
    tiempoDetenidoConColaMs,
    latenciaEstimadaMs: tiempoLatenciaTotal > 0
      ? sumaLatenciaPonderada / tiempoLatenciaTotal
      : null,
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

export function analizarRecorridoHistorial(recorrido: RecorridoHistorial): AnalisisRecorridoHistorial {
  const muestras = recorrido.muestras
  if (muestras.length < 2) throw new Error('El recorrido no tiene muestras suficientes')
  const inicioMs = muestras[0].t
  const duracionMs = muestras[muestras.length - 1].t - inicioMs
  const observadas = resumirRecorrido(muestras)
  const marcasInterrupciones = marcasInterrupcionesDe(muestras, inicioMs)
  const actual = simularMotorHistorial(muestras, 'actual')
  const legado = simularMotorHistorial(muestras, 'legado')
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
    marcasInterrupciones,
    actual,
    legado,
    comparacion: {
      calendarioIgual,
      mismasMuestras: calendarioIgual,
      eventosCalendario: muestras.length,
      deltaLatenciaMs: actual.latenciaEstimadaMs !== null && legado.latenciaEstimadaMs !== null
        ? actual.latenciaEstimadaMs - legado.latenciaEstimadaMs
        : 0,
      deltaMaxSaltoSinResyncM: actual.mayorSaltoSinResyncM - legado.mayorSaltoSinResyncM,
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

/** Duración visual a utilizar por el reproductor según el modo elegido. */
export function duracionReproduccionHistorial(
  analisis: AnalisisRecorridoHistorial | null,
  modo: ModoReproductorHistorial,
  duracionObservadaMs: number,
): number {
  if (!analisis || modo === 'observado') return Math.max(0, duracionObservadaMs)
  return Math.max(duracionObservadaMs, analisis.duracionTotalVisualMs)
}

export const VELOCIDADES_HISTORIAL = [0.5, 1, 2, 4, 8] as const
