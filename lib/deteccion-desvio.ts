// Detector causal y adaptativo de desvíos sobre una geometría de ruta.
// Módulo puro: sin React, Leaflet, MapLibre, red ni relojes globales.
// El estado es independiente por viaje/cadete y se reinicia ante identidad nueva.

export type PuntoRuta = readonly [number, number] // [latitud, longitud]
export type CalidadPrecisionGps = 'confiable' | 'media' | 'deficiente' | 'desconocida'
export type EstadoMovimientoGps = 'moviendose' | 'detenido' | 'incierto'
export type EstadoDeteccionDesvio =
  | 'sin-ruta'
  | 'sobre-ruta'
  | 'posible-desvio'
  | 'desvio-confirmado'
  | 'reincorporado'
  | 'detenido'
  | 'senal-insuficiente'

export type MotivoDeteccionDesvio =
  | 'sin-geometria'
  | 'geometria-invalida'
  | 'sobre-ruta'
  | 'posible-desvio'
  | 'esperando-evidencia'
  | 'evidencia-confirmada'
  | 'giro-incorrecto'
  | 'rumbo-contrario'
  | 'alejamiento'
  | 'reincorporado'
  | 'detenido'
  | 'precision-insuficiente'
  | 'movimiento-incierto'
  | 'muestra-duplicada'
  | 'muestra-atrasada'
  | 'posicion-invalida'
  | 'sin-reloj'
  | 'salto-imposible'
  | 'sin-movimiento'

export type MotivoBloqueoDesvio =
  | 'sin-ruta'
  | 'evidencia-insuficiente'
  | 'precision-insuficiente'
  | 'movimiento-incierto'
  | 'detenido'
  | 'muestra-duplicada'
  | 'muestra-atrasada'
  | 'reincorporado'
  | 'sin-movimiento'
  | null

export type IdentidadDeteccion =
  | string
  | {
      viajeId?: string | null
      cadeteId?: string | null
      pedidoId?: string | null
      destino?: string | null
    }

export type EntradaDeteccionDesvio = {
  identidad?: IdentidadDeteccion
  posicion: readonly [number, number]
  /** Marca de tiempo de la muestra (reloj del servidor/emisor). */
  timestamp?: number | null
  /** Tiempo monotónico local de recepción. Nunca se resta contra timestamp. */
  recibidoEn?: number | null
  precisionM?: number | null
  velocidadMps?: number | null
  rumboGrados?: number | null
  intervaloEsperadoMs?: number | null
  geometria?: readonly PuntoRuta[] | null
  progresoAnteriorM?: number | null
}

export type SalidaDeteccionDesvio = {
  estado: EstadoDeteccionDesvio
  distanciaLateralM: number | null
  progresoM: number | null
  progresoFraccion: number | null
  diferenciaRumboGrados: number | null
  rumboRutaGrados: number | null
  rumboUsadoGrados: number | null
  distanciaRecorridaEvidenciaM: number
  evidencias: number
  umbralEfectivoM: number | null
  confianza: number
  motivo: MotivoDeteccionDesvio
  debeRecalcular: boolean
  motivoBloqueo: MotivoBloqueoDesvio
  puedeReutilizarGeometria: boolean
  calidadPrecision: CalidadPrecisionGps
  movimiento: EstadoMovimientoGps
  giroProximo: boolean
  indiceSegmento: number | null
  puntoProyectado: [number, number] | null
}

export const CONFIG_DETECCION_DESVIO = {
  maxHistorialMuestras: 8,
  maxEvidencias: 8,
  precisionConfiableM: 15,
  precisionMediaM: 35,
  precisionMaximaM: 75,
  umbralSinPrecisionM: 55,
  evidenciasConfiable: 2,
  evidenciasMedia: 3,
  evidenciasDeficiente: 3,
  evidenciasSinPrecision: 2,
  umbralConfiableBaseM: 24,
  umbralConfiablePendiente: 0.55,
  umbralConfiableMaxM: 36,
  umbralMedioBaseM: 40,
  umbralMedioPendiente: 1.1,
  umbralMedioMaxM: 65,
  umbralDeficienteBaseM: 65,
  umbralDeficientePendiente: 1.5,
  umbralDeficienteMaxM: 115,
  factorIncertidumbreM: 1.35,
  multiplicadorVentanaCadencia: 2.5,
  ventanaEvidenciaMinMs: 6000,
  ventanaEvidenciaMaxMs: 150000,
  separacionEvidenciaMinMs: 300,
  separacionEvidenciaMaxMs: 2000,
  umbralQuietudBaseM: 1.5,
  umbralQuietudMaxM: 5,
  velocidadMovimientoMps: 1.5,
  umbralGiroProximoGrados: 40,
  umbralRumboDesviadoGrados: 45,
  umbralRumboContrarioGrados: 120,
  maxPuntosRuta: 5000,
} as const

export type ParametrosDeteccionDesvio = Partial<typeof CONFIG_DETECCION_DESVIO>

type SegmentoRuta = {
  a: PuntoRuta
  b: PuntoRuta
  inicioM: number
  longitudM: number
  rumboGrados: number
}

type IndiceGeometria = {
  ref: readonly PuntoRuta[]
  segmentos: SegmentoRuta[]
  totalM: number
}

type MuestraAceptada = {
  posicion: [number, number]
  timestamp: number | null
  recibidoEn: number | null
  precisionM: number | null
  velocidadMps: number | null
  rumboGrados: number | null
}

type EvidenciaDesvio = {
  posicion: [number, number]
  timestamp: number | null
  recibidoEn: number | null
  distanciaLateralM: number
  diferenciaRumboGrados: number | null
  motivo: MotivoDeteccionDesvio
}

type CandidatoProyeccion = {
  distanciaLateralM: number
  progresoM: number
  indiceSegmento: number
  punto: [number, number]
  puntaje: number
}

const RAD = Math.PI / 180
const METROS_POR_GRADO = 111_320

function esNumeroFinito(valor: unknown): valor is number {
  return typeof valor === 'number' && Number.isFinite(valor)
}

function esPuntoValido(valor: unknown): valor is PuntoRuta {
  return Array.isArray(valor) && valor.length >= 2 &&
    esNumeroFinito(valor[0]) && esNumeroFinito(valor[1]) &&
    Math.abs(valor[0]) <= 90 && Math.abs(valor[1]) <= 180
}

function limitar(valor: number, minimo: number, maximo: number) {
  return Math.max(minimo, Math.min(maximo, valor))
}

export function normalizarGrados(valor: number) {
  return ((valor % 360) + 360) % 360
}

export function diferenciaAngularGrados(a: number, b: number) {
  const diferencia = Math.abs(normalizarGrados(a) - normalizarGrados(b))
  return diferencia > 180 ? 360 - diferencia : diferencia
}

export function distanciaMetrosRuta(a: PuntoRuta, b: PuntoRuta) {
  const latMedia = ((a[0] + b[0]) / 2) * RAD
  const dy = (b[0] - a[0]) * METROS_POR_GRADO
  const dx = (b[1] - a[1]) * METROS_POR_GRADO * Math.cos(latMedia)
  return Math.hypot(dx, dy)
}

export function rumboEntrePuntos(a: PuntoRuta, b: PuntoRuta) {
  const lat1 = a[0] * RAD
  const lat2 = b[0] * RAD
  const dLng = (b[1] - a[1]) * RAD
  const y = Math.sin(dLng) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)
  return normalizarGrados(Math.atan2(y, x) / RAD)
}

function crearIndiceGeometria(ruta: readonly PuntoRuta[] | null | undefined, maxPuntos: number): IndiceGeometria | null {
  if (!Array.isArray(ruta) || ruta.length < 2 || ruta.length > maxPuntos) return null
  for (const punto of ruta) {
    if (!esPuntoValido(punto)) return null
  }
  const segmentos: SegmentoRuta[] = []
  let totalM = 0
  for (let i = 1; i < ruta.length; i++) {
    const a = ruta[i - 1]
    const b = ruta[i]
    const longitudM = distanciaMetrosRuta(a, b)
    if (longitudM < 0.05) continue
    segmentos.push({
      a: [a[0], a[1]],
      b: [b[0], b[1]],
      inicioM: totalM,
      longitudM,
      rumboGrados: rumboEntrePuntos(a, b),
    })
    totalM += longitudM
  }
  if (!segmentos.length) return null
  return { ref: ruta, segmentos, totalM }
}

function puntoEnProgreso(indice: IndiceGeometria, progresoM: number): [number, number] {
  const p = limitar(progresoM, 0, indice.totalM)
  let lo = 0
  let hi = indice.segmentos.length - 1
  while (lo < hi) {
    const medio = (lo + hi) >> 1
    const seg = indice.segmentos[medio]
    if (seg.inicioM + seg.longitudM < p) lo = medio + 1
    else hi = medio
  }
  const seg = indice.segmentos[lo]
  const t = seg.longitudM > 0 ? limitar((p - seg.inicioM) / seg.longitudM, 0, 1) : 0
  return [
    seg.a[0] + (seg.b[0] - seg.a[0]) * t,
    seg.a[1] + (seg.b[1] - seg.a[1]) * t,
  ]
}

function proyectarEnSegmento(
  segmento: SegmentoRuta,
  indiceSegmento: number,
  posicion: PuntoRuta,
): CandidatoProyeccion {
  const cosLat = Math.cos(posicion[0] * RAD)
  const aNorte = (segmento.a[0] - posicion[0]) * METROS_POR_GRADO
  const aEste = (segmento.a[1] - posicion[1]) * METROS_POR_GRADO * cosLat
  const bNorte = (segmento.b[0] - posicion[0]) * METROS_POR_GRADO
  const bEste = (segmento.b[1] - posicion[1]) * METROS_POR_GRADO * cosLat
  const dNorte = bNorte - aNorte
  const dEste = bEste - aEste
  const largo2 = dNorte * dNorte + dEste * dEste
  const t = largo2 > 0 ? limitar(-(aNorte * dNorte + aEste * dEste) / largo2, 0, 1) : 0
  const lateralM = Math.hypot(aNorte + t * dNorte, aEste + t * dEste)
  return {
    distanciaLateralM: lateralM,
    progresoM: segmento.inicioM + t * segmento.longitudM,
    indiceSegmento,
    punto: [
      segmento.a[0] + (segmento.b[0] - segmento.a[0]) * t,
      segmento.a[1] + (segmento.b[1] - segmento.a[1]) * t,
    ],
    puntaje: lateralM,
  }
}

function rangoPorProgreso(segmentos: readonly SegmentoRuta[], desdeM: number, hastaM: number) {
  let lo = 0
  let hi = segmentos.length
  while (lo < hi) {
    const medio = (lo + hi) >> 1
    const seg = segmentos[medio]
    if (seg.inicioM + seg.longitudM < desdeM) lo = medio + 1
    else hi = medio
  }
  const inicio = lo
  lo = 0
  hi = segmentos.length
  while (lo < hi) {
    const medio = (lo + hi) >> 1
    if (segmentos[medio].inicioM <= hastaM) lo = medio + 1
    else hi = medio
  }
  return { inicio, fin: lo }
}

function buscarCandidatoEnRango(
  indice: IndiceGeometria,
  posicion: PuntoRuta,
  desde: number,
  hasta: number,
  progresoPrevio: number | null,
  avanceEsperadoM: number,
): CandidatoProyeccion | null {
  if (hasta <= desde) return null
  let mejor: CandidatoProyeccion | null = null
  for (let i = desde; i < hasta; i++) {
    const candidato = proyectarEnSegmento(indice.segmentos[i], i, posicion)
    let puntaje = candidato.distanciaLateralM
    if (progresoPrevio !== null) {
      const delta = candidato.progresoM - progresoPrevio
      if (delta < 0) puntaje += Math.min(120, Math.abs(delta) * 0.25)
      const exceso = delta - avanceEsperadoM
      if (exceso > 0) puntaje += Math.min(180, exceso * 0.08)
    } else {
      puntaje += candidato.progresoM * 1e-6
    }
    candidato.puntaje = puntaje
    if (!mejor || candidato.puntaje < mejor.puntaje - 1e-9) mejor = candidato
  }
  return mejor
}

function buscarProyeccion(
  indice: IndiceGeometria,
  posicion: PuntoRuta,
  progresoPrevio: number | null,
  desplazamientoUltimoM: number,
  intervaloMs: number | null,
  umbralEfectivoM: number,
): CandidatoProyeccion | null {
  if (!indice.segmentos.length) return null
  if (progresoPrevio === null) {
    const todos = buscarCandidatoEnRango(indice, posicion, 0, indice.segmentos.length, null, 0)
    return todos
  }
  const avanceEsperadoM = Math.max(60, Math.min(600, desplazamientoUltimoM * 2.5 + 60))
  const ventanaTemporalM = intervaloMs !== null && intervaloMs > 0
    ? (intervaloMs / 1000) * 24
    : 0
  const maxAvanceBusquedaM = Math.max(
    160,
    Math.min(700, Math.max(desplazamientoUltimoM * 4, ventanaTemporalM) + 80),
  )
  const desdeM = Math.max(0, progresoPrevio - 45)
  const hastaM = indice.totalM === 0 ? 0 : Math.min(indice.totalM, progresoPrevio + maxAvanceBusquedaM)
  const rango = rangoPorProgreso(indice.segmentos, desdeM, hastaM)
  const local = buscarCandidatoEnRango(
    indice, posicion, rango.inicio, rango.fin, progresoPrevio, avanceEsperadoM,
  )
  const limiteLocal = Math.max(120, umbralEfectivoM * 3)
  if (local && local.distanciaLateralM <= limiteLocal) return local

  // Recuperación global controlada: sólo acepta una rama compatible, cercana
  // y con avance físicamente plausible (evita saltos en cruces/retornos).
  const globalDesde = Math.max(0, progresoPrevio - 60)
  const globalHasta = Math.min(
    indice.totalM,
    progresoPrevio + Math.max(220, Math.min(900, maxAvanceBusquedaM + desplazamientoUltimoM * 4)),
  )
  const rangoGlobal = rangoPorProgreso(indice.segmentos, globalDesde, globalHasta)
  const global = buscarCandidatoEnRango(
    indice, posicion, rangoGlobal.inicio, rangoGlobal.fin, progresoPrevio, avanceEsperadoM,
  )
  if (
    global &&
    global.distanciaLateralM <= Math.max(umbralEfectivoM * 1.25, 45) &&
    (!local || global.distanciaLateralM < local.distanciaLateralM * 0.6)
  ) {
    return global
  }
  return local ?? global
}

function claveIdentidad(identidad: IdentidadDeteccion | undefined): string {
  if (typeof identidad === 'string') return identidad
  if (!identidad) return 'actual'
  return JSON.stringify([
    identidad.viajeId ?? '',
    identidad.cadeteId ?? '',
    identidad.pedidoId ?? '',
    identidad.destino ?? '',
  ])
}

function validarPrecision(precision: number | null | undefined): number | null {
  if (!esNumeroFinito(precision)) return null
  if (precision < 0 || precision > 1000) return null
  return precision
}

function validarVelocidad(velocidad: number | null | undefined): number | null {
  if (!esNumeroFinito(velocidad)) return null
  if (velocidad < 0 || velocidad > 70) return null
  return velocidad
}

function validarRumbo(rumbo: number | null | undefined): number | null {
  if (!esNumeroFinito(rumbo)) return null
  return normalizarGrados(rumbo)
}

function diferenciaTiempoMuestras(a: MuestraAceptada, b: MuestraAceptada): number | null {
  if (a.timestamp !== null && b.timestamp !== null) return b.timestamp - a.timestamp
  if (a.recibidoEn !== null && b.recibidoEn !== null) return b.recibidoEn - a.recibidoEn
  return null
}

function diferenciaTiempoEvidencia(actual: MuestraAceptada, evidencia: EvidenciaDesvio): number | null {
  if (actual.timestamp !== null && evidencia.timestamp !== null) {
    return actual.timestamp - evidencia.timestamp
  }
  if (actual.recibidoEn !== null && evidencia.recibidoEn !== null) {
    return actual.recibidoEn - evidencia.recibidoEn
  }
  return null
}

function clasificarPrecision(
  precisionM: number | null,
  config: Required<ParametrosDeteccionDesvio>,
): { calidad: CalidadPrecisionGps; umbralM: number; evidenciasRequeridas: number } {
  if (precisionM === null) {
    return {
      calidad: 'desconocida',
      umbralM: config.umbralSinPrecisionM,
      evidenciasRequeridas: config.evidenciasSinPrecision,
    }
  }
  const porIncertidumbre = precisionM * config.factorIncertidumbreM
  if (precisionM <= config.precisionConfiableM) {
    const base = limitar(
      config.umbralConfiableBaseM + precisionM * config.umbralConfiablePendiente,
      config.umbralConfiableBaseM,
      config.umbralConfiableMaxM,
    )
    return {
      calidad: 'confiable',
      umbralM: Math.max(base, porIncertidumbre),
      evidenciasRequeridas: config.evidenciasConfiable,
    }
  }
  if (precisionM <= config.precisionMediaM) {
    const base = limitar(
      config.umbralMedioBaseM + (precisionM - config.precisionConfiableM) * config.umbralMedioPendiente,
      config.umbralMedioBaseM,
      config.umbralMedioMaxM,
    )
    return {
      calidad: 'media',
      umbralM: Math.max(base, porIncertidumbre),
      evidenciasRequeridas: config.evidenciasMedia,
    }
  }
  const base = limitar(
    config.umbralDeficienteBaseM + (precisionM - config.precisionMediaM) * config.umbralDeficientePendiente,
    config.umbralDeficienteBaseM,
    config.umbralDeficienteMaxM,
  )
  return {
    calidad: 'deficiente',
    umbralM: Math.max(base, porIncertidumbre),
    evidenciasRequeridas: config.evidenciasDeficiente,
  }
}

function fusionarParametros(parametros?: ParametrosDeteccionDesvio): Required<ParametrosDeteccionDesvio> {
  return { ...CONFIG_DETECCION_DESVIO, ...(parametros ?? {}) } as Required<ParametrosDeteccionDesvio>
}

export function crearDetectorDesvio(opciones: { parametros?: ParametrosDeteccionDesvio } = {}) {
  const config = fusionarParametros(opciones.parametros)

  let identidadActual = 'actual'
  let indice: IndiceGeometria | null = null
  let ultimaGeometriaRef: readonly PuntoRuta[] | null | undefined = undefined
  let ultimaMuestra: MuestraAceptada | null = null
  let historial: MuestraAceptada[] = []
  let evidencias: EvidenciaDesvio[] = []
  let estadoConfirmado = false
  let estadoPrevio: EstadoDeteccionDesvio = 'sin-ruta'
  let progresoM: number | null = null
  let indiceSegmento: number | null = null
  let lateralAnteriorM: number | null = null
  let distanciaRecorridaEvidenciaM = 0
  let inicioQuietud: MuestraAceptada | null = null
  let intervaloObservadoMs: number | null = null
  let ultimaSalida: SalidaDeteccionDesvio | null = null

  const cadenciaEstimada = (esperado: number | null | undefined) => {
    if (esNumeroFinito(esperado) && esperado >= 1000 && esperado <= 120000) return esperado
    if (intervaloObservadoMs !== null && intervaloObservadoMs >= 800 && intervaloObservadoMs <= 120000) {
      return intervaloObservadoMs
    }
    return 5000
  }

  const ventanaEvidencia = (esperado: number | null | undefined) => {
    const cadencia = cadenciaEstimada(esperado)
    return limitar(
      cadencia * config.multiplicadorVentanaCadencia,
      config.ventanaEvidenciaMinMs,
      config.ventanaEvidenciaMaxMs,
    )
  }

  const limpiarEvidencias = () => {
    evidencias = []
    estadoConfirmado = false
    distanciaRecorridaEvidenciaM = 0
  }

  function reiniciar(identidad?: IdentidadDeteccion) {
    if (identidad !== undefined) identidadActual = claveIdentidad(identidad)
    indice = null
    ultimaGeometriaRef = undefined
    ultimaMuestra = null
    historial = []
    limpiarEvidencias()
    estadoPrevio = 'sin-ruta'
    progresoM = null
    indiceSegmento = null
    lateralAnteriorM = null
    inicioQuietud = null
    intervaloObservadoMs = null
    ultimaSalida = null
  }

  function salidaBase(estado: EstadoDeteccionDesvio, extra: Partial<SalidaDeteccionDesvio> = {}): SalidaDeteccionDesvio {
    return {
      estado,
      distanciaLateralM: null,
      progresoM,
      progresoFraccion: indice && indice.totalM > 0 && progresoM !== null ? limitar(progresoM / indice.totalM, 0, 1) : null,
      diferenciaRumboGrados: null,
      rumboRutaGrados: null,
      rumboUsadoGrados: null,
      distanciaRecorridaEvidenciaM,
      evidencias: evidencias.length,
      umbralEfectivoM: null,
      confianza: 0,
      motivo: 'sobre-ruta',
      debeRecalcular: false,
      motivoBloqueo: null,
      puedeReutilizarGeometria: false,
      calidadPrecision: 'desconocida',
      movimiento: 'incierto',
      giroProximo: false,
      indiceSegmento,
      puntoProyectado: null,
      ...extra,
    }
  }

  function evaluar(entrada: EntradaDeteccionDesvio): SalidaDeteccionDesvio {
    const identidadEntrada = claveIdentidad(entrada.identidad ?? identidadActual)
    if (identidadEntrada !== identidadActual) {
      identidadActual = identidadEntrada
      reiniciar()
    }

    if (entrada.geometria !== ultimaGeometriaRef) {
      ultimaGeometriaRef = entrada.geometria
      indice = crearIndiceGeometria(entrada.geometria, config.maxPuntosRuta)
      progresoM = null
      indiceSegmento = null
      lateralAnteriorM = null
      limpiarEvidencias()
      estadoPrevio = 'sin-ruta'
      inicioQuietud = null
    }

    const posicionCruda = entrada.posicion
    if (!esPuntoValido(posicionCruda)) {
      const salida = salidaBase('senal-insuficiente', {
        motivo: 'posicion-invalida',
        motivoBloqueo: 'precision-insuficiente',
      })
      ultimaSalida = salida
      return salida
    }
    const posicion: [number, number] = [posicionCruda[0], posicionCruda[1]]
    const timestamp = esNumeroFinito(entrada.timestamp) ? entrada.timestamp : null
    const recibidoEn = esNumeroFinito(entrada.recibidoEn) ? entrada.recibidoEn : null
    const precisionM = validarPrecision(entrada.precisionM)
    const velocidadMps = validarVelocidad(entrada.velocidadMps)
    const rumboGrados = validarRumbo(entrada.rumboGrados)
    const intervaloEsperadoMs = esNumeroFinito(entrada.intervaloEsperadoMs) ? entrada.intervaloEsperadoMs : null
    const clasificacion = clasificarPrecision(precisionM, config)

    if (!indice) {
      const salida = salidaBase('sin-ruta', {
        motivo: entrada.geometria ? 'geometria-invalida' : 'sin-geometria',
        motivoBloqueo: 'sin-ruta',
        umbralEfectivoM: clasificacion.umbralM,
        calidadPrecision: clasificacion.calidad,
      })
      ultimaSalida = salida
      estadoPrevio = 'sin-ruta'
      return salida
    }

    if (precisionM !== null && precisionM > config.precisionMaximaM) {
      const salida = salidaBase('senal-insuficiente', {
        motivo: 'precision-insuficiente',
        motivoBloqueo: 'precision-insuficiente',
        umbralEfectivoM: clasificacion.umbralM,
        calidadPrecision: clasificacion.calidad,
        movimiento: 'incierto',
      })
      ultimaSalida = salida
      return salida
    }

    const muestraActual: MuestraAceptada = {
      posicion,
      timestamp,
      recibidoEn,
      precisionM,
      velocidadMps,
      rumboGrados,
    }

    // Orden estricto y deduplicación por reloj homogéneo (timestamp o recepción local).
    if (ultimaMuestra) {
      const deltaConUltima = diferenciaTiempoMuestras(ultimaMuestra, muestraActual)
      if (deltaConUltima === null) {
        const salida = salidaBase('senal-insuficiente', {
          motivo: 'sin-reloj',
          motivoBloqueo: 'movimiento-incierto',
          umbralEfectivoM: clasificacion.umbralM,
          calidadPrecision: clasificacion.calidad,
        })
        ultimaSalida = salida
        return salida
      }
      if (deltaConUltima < 0) {
        const salida = salidaBase('senal-insuficiente', {
          motivo: 'muestra-atrasada',
          motivoBloqueo: 'muestra-atrasada',
          umbralEfectivoM: clasificacion.umbralM,
          calidadPrecision: clasificacion.calidad,
          evidencias: evidencias.length,
        })
        ultimaSalida = salida
        return salida
      }
      if (deltaConUltima === 0) {
        const salida = salidaBase(estadoPrevio === 'desvio-confirmado' ? 'desvio-confirmado' : 'senal-insuficiente', {
          motivo: 'muestra-duplicada',
          motivoBloqueo: 'muestra-duplicada',
          umbralEfectivoM: clasificacion.umbralM,
          calidadPrecision: clasificacion.calidad,
          evidencias: evidencias.length,
        })
        ultimaSalida = salida
        return salida
      }
      const distanciaDesdeUltima = distanciaMetrosRuta(ultimaMuestra.posicion, posicion)
      const umbralDuplicadoMs = limitar(
        cadenciaEstimada(intervaloEsperadoMs) * 0.3,
        config.separacionEvidenciaMinMs,
        config.separacionEvidenciaMaxMs,
      )
      if (distanciaDesdeUltima <= 0.35 && deltaConUltima <= umbralDuplicadoMs) {
        const salida = salidaBase(estadoPrevio === 'desvio-confirmado' ? 'desvio-confirmado' : 'senal-insuficiente', {
          motivo: 'muestra-duplicada',
          motivoBloqueo: 'muestra-duplicada',
          umbralEfectivoM: clasificacion.umbralM,
          calidadPrecision: clasificacion.calidad,
          evidencias: evidencias.length,
        })
        ultimaSalida = salida
        return salida
      }
    } else if (timestamp === null && recibidoEn === null) {
      const salida = salidaBase('senal-insuficiente', {
        motivo: 'sin-reloj',
        motivoBloqueo: 'movimiento-incierto',
        umbralEfectivoM: clasificacion.umbralM,
        calidadPrecision: clasificacion.calidad,
      })
      ultimaSalida = salida
      return salida
    }

    const muestraPrevia = ultimaMuestra
    const intervaloMuestrasMs = muestraPrevia ? diferenciaTiempoMuestras(muestraPrevia, muestraActual) : null
    if (intervaloMuestrasMs !== null && intervaloMuestrasMs >= 800 && intervaloMuestrasMs <= 120000) {
      intervaloObservadoMs = intervaloMuestrasMs
    }
    const distanciaUltimoM = muestraPrevia ? distanciaMetrosRuta(muestraPrevia.posicion, posicion) : 0
    const segundosIntervalo = intervaloMuestrasMs !== null && intervaloMuestrasMs > 0
      ? intervaloMuestrasMs / 1000
      : null
    const velocidadInferidaMps = segundosIntervalo !== null
      ? distanciaUltimoM / segundosIntervalo
      : null
    const ventanaMs = ventanaEvidencia(intervaloEsperadoMs)

    let saltoInconsistente = velocidadInferidaMps !== null && velocidadInferidaMps > 55
    if (!saltoInconsistente && muestraPrevia && segundosIntervalo !== null && segundosIntervalo > 0 &&
      velocidadMps !== null && velocidadMps >= 0.5) {
      const pasoEsperadoM = velocidadMps * segundosIntervalo
      const precisiones = (muestraPrevia.precisionM ?? 0) + (precisionM ?? 0)
      const pasoMaximoM = Math.max(50, pasoEsperadoM * 2.2 + precisiones * 0.6 + 20)
      if (distanciaUltimoM > pasoMaximoM) saltoInconsistente = true
      if (!saltoInconsistente && rumboGrados !== null && velocidadMps >= 1.5 &&
        distanciaUltimoM >= Math.max(12, (precisionM ?? 0) * 1.5)) {
        const rumboPaso = rumboEntrePuntos(muestraPrevia.posicion, posicion)
        if (diferenciaAngularGrados(rumboGrados, rumboPaso) > 100) saltoInconsistente = true
      }
    }
    if (saltoInconsistente) {
      const salida = salidaBase(estadoPrevio === 'desvio-confirmado' ? 'desvio-confirmado' : 'senal-insuficiente', {
        motivo: 'salto-imposible',
        motivoBloqueo: 'movimiento-incierto',
        umbralEfectivoM: clasificacion.umbralM,
        calidadPrecision: clasificacion.calidad,
        movimiento: 'incierto',
        evidencias: evidencias.length,
      })
      ultimaSalida = salida
      return salida
    }

    // Evidencia caducada por interrupción prolongada.
    if (evidencias.length && muestraPrevia) {
      const ultimaEvidencia = evidencias[evidencias.length - 1]
      const desfasaje = diferenciaTiempoEvidencia(muestraActual, ultimaEvidencia)
      if (desfasaje === null || desfasaje > ventanaMs) {
        limpiarEvidencias()
        estadoPrevio = 'sobre-ruta'
      }
    }

    const ventanaMovimientoMs = Math.max(1500, Math.min(6000, cadenciaEstimada(intervaloEsperadoMs) * 0.9))
    const ejeTimestamp = timestamp !== null
    const tiempoMuestra = (m: MuestraAceptada) => ejeTimestamp ? m.timestamp : m.recibidoEn
    const tiempoActual = tiempoMuestra(muestraActual)
    let inicioVentanaHistorial = 0
    if (tiempoActual !== null) {
      while (
        inicioVentanaHistorial < historial.length - 1 &&
        (tiempoMuestra(historial[inicioVentanaHistorial + 1]) ?? tiempoActual) >= tiempoActual - ventanaMovimientoMs
      ) {
        inicioVentanaHistorial++
      }
    }
    const muestrasVentana = [...historial.slice(inicioVentanaHistorial), muestraActual]
    let distanciaNetaVentanaM = 0
    if (muestrasVentana.length >= 2) {
      const primera = muestrasVentana[0]
      distanciaNetaVentanaM = distanciaMetrosRuta(primera.posicion, posicion)
    }
    const tiempoVentanaMs = muestrasVentana.length >= 2
      ? (() => {
          const t0 = tiempoMuestra(muestrasVentana[0])
          return t0 !== null && tiempoActual !== null ? Math.max(0, tiempoActual - t0) : null
        })()
      : null
    const umbralQuietudM = limitar(
      config.umbralQuietudBaseM + (precisionM ?? 10) * 0.1,
      config.umbralQuietudBaseM,
      config.umbralQuietudMaxM,
    )
    const movimientoPorDesplazamiento = Boolean(
      (muestraPrevia && distanciaUltimoM >= Math.max(2.5, umbralQuietudM * 1.5)) ||
      (tiempoVentanaMs !== null && tiempoVentanaMs >= 1000 &&
        distanciaNetaVentanaM >= Math.max(4, Math.min(12, (precisionM ?? 10) * 0.25))),
    )
    const enMovimiento = movimientoPorDesplazamiento ||
      (muestraPrevia === null && velocidadMps !== null && velocidadMps >= config.velocidadMovimientoMps) ||
      (velocidadMps !== null && velocidadMps >= config.velocidadMovimientoMps && distanciaUltimoM >= 2) ||
      (velocidadInferidaMps !== null && velocidadInferidaMps >= config.velocidadMovimientoMps && distanciaUltimoM >= 2)

    let movimiento: EstadoMovimientoGps = enMovimiento ? 'moviendose' : 'incierto'
    let tiempoQuietoMs = 0
    if (!enMovimiento) {
      if (!muestraPrevia) {
        if (velocidadMps !== null && velocidadMps <= 0.5) inicioQuietud = muestraActual
      } else if (distanciaUltimoM <= umbralQuietudM) {
        if (!inicioQuietud) inicioQuietud = muestraPrevia
        const dt = diferenciaTiempoMuestras(inicioQuietud, muestraActual)
        tiempoQuietoMs = dt !== null ? Math.max(0, dt) : 0
        const paradaRequeridaMs = velocidadMps !== null && velocidadMps <= 0.5
          ? Math.max(1200, Math.min(3000, cadenciaEstimada(intervaloEsperadoMs) * 0.8))
          : Math.max(3000, Math.min(10000, cadenciaEstimada(intervaloEsperadoMs) * 1.5))
        if (tiempoQuietoMs >= paradaRequeridaMs) movimiento = 'detenido'
      } else {
        inicioQuietud = null
      }
    } else {
      inicioQuietud = null
    }
    const quietudIncierta = movimiento === 'incierto' && muestraPrevia !== null &&
      distanciaUltimoM <= umbralQuietudM

    if (quietudIncierta || movimiento === 'detenido') {
      limpiarEvidencias()
      const estado: EstadoDeteccionDesvio = movimiento === 'detenido' ? 'detenido' : 'senal-insuficiente'
      const salida = salidaBase(estado, {
        motivo: movimiento === 'detenido' ? 'detenido' : 'movimiento-incierto',
        motivoBloqueo: movimiento === 'detenido' ? 'detenido' : 'movimiento-incierto',
        umbralEfectivoM: clasificacion.umbralM,
        calidadPrecision: clasificacion.calidad,
        movimiento,
        puedeReutilizarGeometria: true,
        evidencias: 0,
      })
      ultimaMuestra = muestraActual
      historial = [...historial, muestraActual].slice(-config.maxHistorialMuestras)
      estadoPrevio = estado
      ultimaSalida = salida
      return salida
    }

    const precAnterior = muestraPrevia?.precisionM ?? null
    const distMinInferirRumbo = Math.max(
      6,
      0.5 * ((precAnterior ?? 12) + (precisionM ?? 12)) + 4,
    )
    let rumboUsado: number | null = null
    const rumboObservadoConfiable = rumboGrados !== null &&
      (precisionM === null || precisionM <= config.precisionMediaM) &&
      (velocidadMps === null || velocidadMps >= 1)
    if (rumboObservadoConfiable) {
      rumboUsado = rumboGrados
    } else if (
      muestraPrevia &&
      distanciaUltimoM >= distMinInferirRumbo &&
      (velocidadInferidaMps === null || velocidadInferidaMps >= config.velocidadMovimientoMps)
    ) {
      rumboUsado = rumboEntrePuntos(muestraPrevia.posicion, posicion)
    }

    const progresoPrevioCalculo = esNumeroFinito(entrada.progresoAnteriorM)
      ? entrada.progresoAnteriorM
      : progresoM
    const candidato = buscarProyeccion(
      indice,
      posicion,
      progresoPrevioCalculo,
      distanciaUltimoM,
      intervaloMuestrasMs,
      clasificacion.umbralM,
    )
    if (!candidato) {
      const salida = salidaBase('sin-ruta', {
        motivo: 'geometria-invalida',
        motivoBloqueo: 'sin-ruta',
        umbralEfectivoM: clasificacion.umbralM,
        calidadPrecision: clasificacion.calidad,
        movimiento,
      })
      ultimaMuestra = muestraActual
      ultimaSalida = salida
      estadoPrevio = 'sin-ruta'
      return salida
    }

    const progresoDelta = progresoPrevioCalculo !== null ? candidato.progresoM - progresoPrevioCalculo : null
    const segmentoActual = indice.segmentos[candidato.indiceSegmento]
    const punto0 = puntoEnProgreso(indice, candidato.progresoM)
    const punto15 = puntoEnProgreso(indice, Math.min(indice.totalM, candidato.progresoM + 18))
    const rumboRuta = distanciaMetrosRuta(punto0, punto15) > 3
      ? rumboEntrePuntos(punto0, punto15)
      : segmentoActual.rumboGrados
    const punto30 = puntoEnProgreso(indice, Math.min(indice.totalM, candidato.progresoM + 30))
    const rumbo30 = distanciaMetrosRuta(punto0, punto30) > 4
      ? rumboEntrePuntos(punto0, punto30)
      : rumboRuta
    let giroProximo = diferenciaAngularGrados(segmentoActual.rumboGrados, rumbo30) >= config.umbralGiroProximoGrados
    if (!giroProximo) {
      const finGiro = candidato.progresoM + 28
      const rangoGiro = rangoPorProgreso(indice.segmentos, candidato.progresoM + 0.01, finGiro)
      for (let i = rangoGiro.inicio; i < rangoGiro.fin; i++) {
        const seg = indice.segmentos[i]
        if (seg.inicioM <= candidato.progresoM) continue
        if (diferenciaAngularGrados(segmentoActual.rumboGrados, seg.rumboGrados) >= config.umbralGiroProximoGrados) {
          giroProximo = true
          break
        }
      }
    }
    const diferenciaRumbo = rumboUsado !== null
      ? diferenciaAngularGrados(rumboUsado, rumboRuta)
      : null
    const rumboDesviado = diferenciaRumbo !== null &&
      diferenciaRumbo >= config.umbralRumboDesviadoGrados && !giroProximo
    const rumboContrario = diferenciaRumbo !== null &&
      diferenciaRumbo >= config.umbralRumboContrarioGrados && !giroProximo
    const retroceso = progresoDelta !== null && progresoDelta < -Math.max(2, Math.min(15, distanciaUltimoM * 0.25))
    const alejandose = lateralAnteriorM !== null &&
      candidato.distanciaLateralM - lateralAnteriorM > Math.max(1.5, (precisionM ?? 5) * 0.25)

    const factorTemprano = clasificacion.calidad === 'confiable' ? 0.55 : 0.6
    const direccionDesviadaEnGiro = diferenciaRumbo !== null &&
      diferenciaRumbo >= config.umbralRumboDesviadoGrados &&
      giroProximo &&
      candidato.distanciaLateralM > clasificacion.umbralM * 0.65
    const evidenciaTemprana = movimiento === 'moviendose' &&
      (clasificacion.calidad === 'confiable' || clasificacion.calidad === 'media') &&
      candidato.distanciaLateralM > clasificacion.umbralM * factorTemprano &&
      (rumboDesviado || direccionDesviadaEnGiro || (alejandose && !giroProximo))
    const evidenciaContraria = movimiento === 'moviendose' && rumboContrario && !giroProximo &&
      (retroceso || candidato.distanciaLateralM > Math.max(8, (precisionM ?? 8) * 0.8))
    const fueraDeUmbral = candidato.distanciaLateralM > clasificacion.umbralM
    const condicionDesvio = fueraDeUmbral || evidenciaTemprana || evidenciaContraria

    const motivoEvidencia: MotivoDeteccionDesvio = evidenciaContraria || rumboContrario
      ? 'rumbo-contrario'
      : rumboDesviado || evidenciaTemprana
        ? 'giro-incorrecto'
        : alejandose
          ? 'alejamiento'
          : 'posible-desvio'

    const movimientoValidoParaEvidencia = movimiento === 'moviendose' || !muestraPrevia
    if (!condicionDesvio) {
      const eraSospecha = estadoPrevio === 'posible-desvio' || estadoPrevio === 'desvio-confirmado'
      limpiarEvidencias()
      const estado: EstadoDeteccionDesvio = eraSospecha ? 'reincorporado' : 'sobre-ruta'
      const salida = salidaBase(estado, {
        distanciaLateralM: candidato.distanciaLateralM,
        progresoM: candidato.progresoM,
        progresoFraccion: indice.totalM > 0 ? limitar(candidato.progresoM / indice.totalM, 0, 1) : null,
        diferenciaRumboGrados: diferenciaRumbo,
        rumboRutaGrados: rumboRuta,
        rumboUsadoGrados: rumboUsado,
        umbralEfectivoM: clasificacion.umbralM,
        motivo: eraSospecha ? 'reincorporado' : 'sobre-ruta',
        motivoBloqueo: eraSospecha ? 'reincorporado' : null,
        puedeReutilizarGeometria: true,
        calidadPrecision: clasificacion.calidad,
        movimiento,
        giroProximo,
        indiceSegmento: candidato.indiceSegmento,
        puntoProyectado: candidato.punto,
        confianza: 0,
      })
      progresoM = candidato.progresoM
      indiceSegmento = candidato.indiceSegmento
      lateralAnteriorM = candidato.distanciaLateralM
      ultimaMuestra = muestraActual
      historial = [...historial, muestraActual].slice(-config.maxHistorialMuestras)
      estadoPrevio = estado
      ultimaSalida = salida
      return salida
    }

    if (!movimientoValidoParaEvidencia) {
      limpiarEvidencias()
      const salida = salidaBase('senal-insuficiente', {
        distanciaLateralM: candidato.distanciaLateralM,
        progresoM: candidato.progresoM,
        progresoFraccion: indice.totalM > 0 ? limitar(candidato.progresoM / indice.totalM, 0, 1) : null,
        diferenciaRumboGrados: diferenciaRumbo,
        rumboRutaGrados: rumboRuta,
        rumboUsadoGrados: rumboUsado,
        umbralEfectivoM: clasificacion.umbralM,
        motivo: 'movimiento-incierto',
        motivoBloqueo: 'movimiento-incierto',
        puedeReutilizarGeometria: true,
        calidadPrecision: clasificacion.calidad,
        movimiento,
        giroProximo,
        indiceSegmento: candidato.indiceSegmento,
        puntoProyectado: candidato.punto,
      })
      progresoM = candidato.progresoM
      indiceSegmento = candidato.indiceSegmento
      lateralAnteriorM = candidato.distanciaLateralM
      ultimaMuestra = muestraActual
      historial = [...historial, muestraActual].slice(-config.maxHistorialMuestras)
      estadoPrevio = 'senal-insuficiente'
      ultimaSalida = salida
      return salida
    }

    const ultimaEvidencia = evidencias[evidencias.length - 1] ?? null
    const separacionMinimaMs = limitar(
      cadenciaEstimada(intervaloEsperadoMs) * 0.35,
      config.separacionEvidenciaMinMs,
      config.separacionEvidenciaMaxMs,
    )
    let evidenciaAgregada = false
    let evidenciaIncoherente = false
    if (ultimaEvidencia) {
      const separacion = diferenciaTiempoEvidencia(muestraActual, ultimaEvidencia)
      if (separacion !== null && separacion >= separacionMinimaMs) {
        const dtEvidencia = Math.max(0.5, separacion / 1000)
        const distanciaEvidencia = distanciaMetrosRuta(ultimaEvidencia.posicion, posicion)
        let coherente = true
        if (velocidadMps !== null && velocidadMps >= 0.5) {
          const precisiones = (precisionM ?? 0) + (muestraPrevia?.precisionM ?? precisionM ?? 0)
          const pasoMaximoEvidencia = Math.max(
            60,
            velocidadMps * dtEvidencia * 1.8 + precisiones * 0.5 + 20,
          )
          if (distanciaEvidencia > pasoMaximoEvidencia) coherente = false
          if (coherente && rumboGrados !== null && velocidadMps >= 1.5 &&
            distanciaEvidencia >= Math.max(12, (precisionM ?? 0) * 1.5)) {
            const rumboEvidencia = rumboEntrePuntos(ultimaEvidencia.posicion, posicion)
            if (diferenciaAngularGrados(rumboGrados, rumboEvidencia) > 110) coherente = false
          }
        }
        if (coherente) evidenciaAgregada = true
        else evidenciaIncoherente = true
      }
    } else {
      evidenciaAgregada = true
    }

    if (evidenciaIncoherente) {
      limpiarEvidencias()
      const salida = salidaBase('senal-insuficiente', {
        distanciaLateralM: candidato.distanciaLateralM,
        progresoM: candidato.progresoM,
        progresoFraccion: indice.totalM > 0 ? limitar(candidato.progresoM / indice.totalM, 0, 1) : null,
        diferenciaRumboGrados: diferenciaRumbo,
        rumboRutaGrados: rumboRuta,
        rumboUsadoGrados: rumboUsado,
        umbralEfectivoM: clasificacion.umbralM,
        motivo: 'movimiento-incierto',
        motivoBloqueo: 'movimiento-incierto',
        puedeReutilizarGeometria: true,
        calidadPrecision: clasificacion.calidad,
        movimiento,
        giroProximo,
        indiceSegmento: candidato.indiceSegmento,
        puntoProyectado: candidato.punto,
        evidencias: 0,
      })
      progresoM = candidato.progresoM
      indiceSegmento = candidato.indiceSegmento
      lateralAnteriorM = candidato.distanciaLateralM
      ultimaMuestra = muestraActual
      historial = [...historial, muestraActual].slice(-config.maxHistorialMuestras)
      estadoPrevio = 'senal-insuficiente'
      ultimaSalida = salida
      return salida
    }

    if (evidenciaAgregada) {
      if (evidencias.length === 0) {
        distanciaRecorridaEvidenciaM = 0
      } else {
        distanciaRecorridaEvidenciaM += distanciaUltimoM
      }
      evidencias.push({
        posicion,
        timestamp,
        recibidoEn,
        distanciaLateralM: candidato.distanciaLateralM,
        diferenciaRumboGrados: diferenciaRumbo,
        motivo: motivoEvidencia,
      })
      if (evidencias.length > config.maxEvidencias) {
        evidencias = evidencias.slice(-config.maxEvidencias)
      }
    } else if (evidencias.length > 0) {
      distanciaRecorridaEvidenciaM += distanciaUltimoM
    }

    const factorMargen = clasificacion.calidad === 'confiable'
      ? 1.45
      : clasificacion.calidad === 'media'
        ? 1.25
        : clasificacion.calidad === 'deficiente'
          ? 1.15
          : 1
    const requiereEvidenciaExtra = clasificacion.calidad !== 'desconocida' &&
      candidato.distanciaLateralM <= clasificacion.umbralM * factorMargen
    const requeridas = clasificacion.evidenciasRequeridas + (requiereEvidenciaExtra ? 1 : 0)
    const confirmadoAhora = estadoConfirmado || evidencias.length >= requeridas
    if (confirmadoAhora) estadoConfirmado = true
    const estado: EstadoDeteccionDesvio = confirmadoAhora ? 'desvio-confirmado' : 'posible-desvio'
    const motivo: MotivoDeteccionDesvio = confirmadoAhora
      ? (evidencias[evidencias.length - 1]?.motivo ?? 'evidencia-confirmada')
      : 'esperando-evidencia'
    const confianza = confirmadoAhora
      ? limitar(0.75 + 0.06 * Math.min(4, evidencias.length) + (clasificacion.calidad === 'confiable' ? 0.08 : clasificacion.calidad === 'media' ? 0.04 : 0), 0.75, 0.99)
      : limitar(0.15 + 0.15 * Math.min(2, evidencias.length) + (clasificacion.calidad === 'confiable' ? 0.15 : 0.05) + (rumboDesviado ? 0.05 : 0), 0.1, 0.55)
    const salida = salidaBase(estado, {
      distanciaLateralM: candidato.distanciaLateralM,
      progresoM: candidato.progresoM,
      progresoFraccion: indice.totalM > 0 ? limitar(candidato.progresoM / indice.totalM, 0, 1) : null,
      diferenciaRumboGrados: diferenciaRumbo,
      rumboRutaGrados: rumboRuta,
      rumboUsadoGrados: rumboUsado,
      distanciaRecorridaEvidenciaM,
      evidencias: evidencias.length,
      umbralEfectivoM: clasificacion.umbralM,
      confianza,
      motivo,
      debeRecalcular: confirmadoAhora && evidenciaAgregada,
      motivoBloqueo: confirmadoAhora ? null : 'evidencia-insuficiente',
      puedeReutilizarGeometria: !confirmadoAhora,
      calidadPrecision: clasificacion.calidad,
      movimiento,
      giroProximo,
      indiceSegmento: candidato.indiceSegmento,
      puntoProyectado: candidato.punto,
    })

    progresoM = candidato.progresoM
    indiceSegmento = candidato.indiceSegmento
    lateralAnteriorM = candidato.distanciaLateralM
    ultimaMuestra = muestraActual
    historial = [...historial, muestraActual].slice(-config.maxHistorialMuestras)
    estadoPrevio = estado
    ultimaSalida = salida
    return salida
  }

  function geometriaRestante(margenM = 0): readonly PuntoRuta[] {
    if (!indice || progresoM === null) return indice ? indice.segmentos.map(s => s.a).concat([indice.segmentos[indice.segmentos.length - 1].b]) : []
    const desde = limitar(progresoM - Math.max(0, margenM), 0, indice.totalM)
    const inicioPunto = puntoEnProgreso(indice, desde)
    const resto: PuntoRuta[] = [inicioPunto]
    let encontrado = false
    for (const seg of indice.segmentos) {
      const finSeg = seg.inicioM + seg.longitudM
      if (finSeg <= desde) continue
      if (!encontrado) {
        encontrado = true
        if (seg.inicioM < desde) {
          // El primer punto ya es la proyección sobre este segmento; sigue con su extremo final.
          resto.push(seg.b)
          continue
        }
      }
      if (seg.a[0] !== resto[resto.length - 1][0] || seg.a[1] !== resto[resto.length - 1][1]) {
        resto.push(seg.a)
      }
      resto.push(seg.b)
    }
    return resto.length >= 2 ? resto : []
  }

  return {
    evaluar,
    reiniciar,
    geometriaRestante,
    ultimaSalida: () => ultimaSalida,
    diagnostico: () => ({
      identidad: identidadActual,
      segmentos: indice?.segmentos.length ?? 0,
      progresoM,
      indiceSegmento,
      evidencias: evidencias.length,
      estadoConfirmado,
      muestrasHistorial: historial.length,
      geometriaRestantePuntos: indice ? geometriaRestante().length : 0,
    }),
  }
}

export type DetectorDesvio = ReturnType<typeof crearDetectorDesvio>

export function distanciaLateralRuta(
  posicion: PuntoRuta,
  geometria: readonly PuntoRuta[] | null | undefined,
): number | null {
  const indice = crearIndiceGeometria(geometria, CONFIG_DETECCION_DESVIO.maxPuntosRuta)
  if (!indice) return null
  let mejor = Infinity
  for (let i = 0; i < indice.segmentos.length; i++) {
    const cand = proyectarEnSegmento(indice.segmentos[i], i, posicion)
    if (cand.distanciaLateralM < mejor) mejor = cand.distanciaLateralM
  }
  return Number.isFinite(mejor) ? mejor : null
}

export function recortarGeometriaDesdeProgreso(
  geometria: readonly PuntoRuta[] | null | undefined,
  progresoM: number,
  margenM = 0,
): readonly PuntoRuta[] {
  const indice = crearIndiceGeometria(geometria, CONFIG_DETECCION_DESVIO.maxPuntosRuta)
  if (!indice) return []
  const desde = limitar(progresoM - Math.max(0, margenM), 0, indice.totalM)
  const inicio = puntoEnProgreso(indice, desde)
  const resto: PuntoRuta[] = [inicio]
  for (const seg of indice.segmentos) {
    const finSeg = seg.inicioM + seg.longitudM
    if (finSeg <= desde) continue
    if (seg.inicioM < desde) {
      resto.push(seg.b)
      continue
    }
    resto.push(seg.b)
  }
  return resto.length >= 2 ? resto : []
}
