import {
  UMBRAL_HUECO_OBSERVACION_MS,
  clasificarIntervaloHistorial,
  distanciaMetros,
  resumirRecorrido,
  type DatasetHistorial,
  type MuestraHistorial,
  type ResumenObservadoRecorrido,
} from './historial-recorridos'
import {
  analizarRecorridoHistorial,
  type CuadroMotorHistorial,
  type MetricasMotorHistorial,
  type MotorHistorial,
} from './reproductor-historial'

export const LIMITE_PUNTOS_HISTORIAL_PERSISTIDO = 500
export const UMBRAL_VELOCIDAD_EXTRAORDINARIA_KMH = 80
export const MUESTRA_MINIMA_ORIENTATIVA = 30

export type PercentilesHistorial = {
  p50: number | null
  p75: number | null
  p90: number | null
  p95: number | null
  p99: number | null
}

export type VelocidadExtraordinariaHistorial = {
  tRelMs: number
  dtMs: number
  distanciaM: number
  velocidadKmh: number
  claseIntervalo: 'movimiento' | 'detencion' | 'hueco'
}

export type ResumenPrecisionHistorial = {
  disponible: boolean
  puntosConPrecision: number
  puntosTotales: number
}

export type ResumenCorreccionesHistorial = {
  cantidad: number
  distanciaMedianaM: number | null
  distanciaMaximaM: number | null
  distanciaTotalM: number
}

export type ResumenMotorRutaHistorial = {
  motor: MotorHistorial
  latenciaSimuladaMs: number | null
  atrasoPromedioUltimaObservadaM: number | null
  antiguedadPromedioDatoMs: number | null
  tiempoEsperaInicialMs: number
  tiempoEsperandoDatosMs: number
  tiempoDetenidoConColaMs: number
  resincronizaciones: number
  resincronizacionesPorKm: number
  correcciones: ResumenCorreccionesHistorial
  distanciasCorreccionM: number[]
  mayorSaltoConResyncMps: number
  mayorSaltoSinResyncMps: number
  mayorSaltoConResyncM: number
  mayorSaltoSinResyncM: number
  velocidadVisualMedianaMps: number | null
  velocidadVisualP95Mps: number | null
  velocidadVisualMaximaMps: number | null
  tiempoVaciadoMs: number
  distanciaPendienteCierreObservadoM: number
  distanciaPendienteFinalM: number
  muestrasRechazadas: number
  ultimaMuestraRechazadaTRealMs: number | null
  vaciadoTruncado: boolean
  duracionObservadaMs: number
  duracionTotalVisualMs: number
  eventosCalendario: number
  calendarioFirma: string
}

export type ResumenRutaHistorial = {
  id: string
  etiquetas: string[]
  individual: boolean
  simultaneo: boolean
  posibleTruncadoPorLimite: boolean
  observadas: ResumenObservadoRecorrido
  intervalos: PercentilesHistorial
  mayorHuecoMs: number | null
  velocidadMedianaKmh: number | null
  velocidadP95Kmh: number | null
  velocidadMaximaKmh: number | null
  velocidadesExtraordinarias: {
    cantidad: number
    velocidadMaximaKmh: number | null
    velocidadMedianaKmh: number | null
  }
  precision: ResumenPrecisionHistorial
  actual: ResumenMotorRutaHistorial
  legado: ResumenMotorRutaHistorial
  comparacion: {
    calendarioIgual: boolean
    mismasMuestras: boolean
    eventosCalendario: number
    deltaLatenciaMs: number | null
    deltaAtrasoM: number | null
    deltaResyncPorKm: number
    deltaMayorSaltoSinResyncMps: number
  }
}

export type TiemposObservadosHistorial = {
  duracionTotalMs: number
  movimientoObservadoMs: number
  detencionObservadaMs: number
  huecoObservacionMs: number
  movimientoPct: number | null
  detencionPct: number | null
  huecoPct: number | null
}

export type ResumenMotorGlobalHistorial = {
  resincronizacionesTotal: number
  resincronizacionesPorKmTotal: number
  correcciones: ResumenCorreccionesHistorial
  tiempoEsperaInicialTotalMs: number
  tiempoEsperandoDatosTotalMs: number
  tiempoDetenidoConColaTotalMs: number
  tiempoVaciadoTotalMs: number
  distanciaPendienteCierreObservadoTotalM: number
  distanciaPendienteFinalTotalM: number
  muestrasRechazadasTotal: number
  recorridosConMuestrasRechazadas: number
  vaciadosTruncados: number
  recorridosConLatenciaEstimada: number
  recorridosSinLatenciaEstimada: number
  latenciaMedianaPorRecorridoMs: number | null
  latenciaPonderadaPorDuracionMs: number | null
  atrasoMedianaPorRecorridoM: number | null
  atrasoPonderadoPorDuracionM: number | null
  antiguedadMedianaPorRecorridoMs: number | null
  antiguedadPonderadaPorDuracionMs: number | null
  mayorSaltoConResyncMedianaPorRecorridoMps: number | null
  mayorSaltoSinResyncMedianaPorRecorridoMps: number | null
  mayorSaltoConResyncMaximoMps: number
  mayorSaltoSinResyncMaximoMps: number
  velocidadVisualMedianaPorRecorridoMps: number | null
  velocidadVisualP95MedianaPorRecorridoMps: number | null
  velocidadVisualMaximaMps: number
  medianaPorRecorrido: {
    resincronizaciones: number | null
    resincronizacionesPorKm: number | null
    tiempoEsperaInicialMs: number | null
    tiempoEsperandoDatosMs: number | null
    tiempoDetenidoConColaMs: number | null
    tiempoVaciadoMs: number | null
    distanciaPendienteCierreObservadoM: number | null
    distanciaPendienteFinalM: number | null
    muestrasRechazadas: number | null
  }
}

export type ResumenGrupoHistorial = {
  nombre: string
  recorridos: number
  duracionTotalMs: number
  duracionMedianaMs: number | null
  distanciaTotalM: number
  distanciaMedianaM: number | null
  puntosTotal: number
  intervalos: PercentilesHistorial
  huecos: { mas10s: number; mas15s: number; mas30s: number; mas60s: number; mayorMs: number | null }
  tiempos: TiemposObservadosHistorial
  velocidades: {
    medianaKmh: number | null
    p95Kmh: number | null
    maximaKmh: number | null
    extraordinariasCantidad: number
    extraordinariasMaxKmh: number | null
  }
  precision: { recorridosConPrecision: number; recorridosSinPrecision: number; puntosConPrecision: number; puntosTotales: number }
  actual: ResumenMotorGlobalHistorial
  legado: ResumenMotorGlobalHistorial
}

export type AnalisisDatasetHistorial = {
  formato: string
  version: number
  generadoEn: string
  origen: string
  advertencias: string[]
  recorridos: ResumenRutaHistorial[]
  recorridosValidos: number
  recorridosDescartados: number
  idsDescartados: string[]
  posiblesTruncados: string[]
  global: ResumenGrupoHistorial
  grupos: {
    individual: ResumenGrupoHistorial
    simultaneo: ResumenGrupoHistorial
  }
  comparacionGlobal: {
    calendarioIgualTodos: boolean
    recorridosConCalendarioIgual: number
    deltaLatenciaMedianaMs: number | null
    deltaResyncPorKmTotal: number
    deltaMayorSaltoSinResyncMedianaMps: number | null
  }
}

const percentil = (ordenados: number[], q: number): number | null => {
  if (!ordenados.length) return null
  const i = (ordenados.length - 1) * q
  const lo = Math.floor(i)
  const hi = Math.ceil(i)
  return lo === hi ? ordenados[lo] : ordenados[lo] + (ordenados[hi] - ordenados[lo]) * (i - lo)
}

const percentilesDe = (valores: number[]): PercentilesHistorial => {
  if (!valores.length) return { p50: null, p75: null, p90: null, p95: null, p99: null }
  const a = [...valores].sort((x, y) => x - y)
  return {
    p50: percentil(a, 0.5),
    p75: percentil(a, 0.75),
    p90: percentil(a, 0.9),
    p95: percentil(a, 0.95),
    p99: percentil(a, 0.99),
  }
}

const mediana = (valores: number[]): number | null => percentil([...valores].sort((a, b) => a - b), 0.5)
const suma = (valores: number[]) => valores.reduce((t, v) => t + v, 0)
const pct = (parte: number, total: number): number | null =>
  total > 0 ? (parte / total) * 100 : null

function intervalosDe(muestras: MuestraHistorial[]): number[] {
  const intervalos: number[] = []
  for (let i = 1; i < muestras.length; i++) {
    const dt = muestras[i].t - muestras[i - 1].t
    if (dt > 0) intervalos.push(dt)
  }
  return intervalos
}

function velocidadesObservadas(
  muestras: MuestraHistorial[],
  inicioMs: number,
): {
  movimientoKmh: number[]
  extraordinarias: VelocidadExtraordinariaHistorial[]
} {
  const movimientoKmh: number[] = []
  const extraordinarias: VelocidadExtraordinariaHistorial[] = []
  for (let i = 1; i < muestras.length; i++) {
    const previa = muestras[i - 1]
    const actual = muestras[i]
    const dtMs = actual.t - previa.t
    if (!(dtMs > 0)) continue
    const distanciaM = distanciaMetros(previa, actual)
    const velocidadKmh = (distanciaM / (dtMs / 1000)) * 3.6
    const clase = clasificarIntervaloHistorial(previa, actual)
    if (velocidadKmh > UMBRAL_VELOCIDAD_EXTRAORDINARIA_KMH) {
      extraordinarias.push({
        tRelMs: actual.t - inicioMs,
        dtMs,
        distanciaM,
        velocidadKmh,
        claseIntervalo: clase,
      })
    } else if (clase === 'movimiento') {
      movimientoKmh.push(velocidadKmh)
    }
  }
  return { movimientoKmh, extraordinarias }
}

function distanciasCorreccionesDe(cuadros: CuadroMotorHistorial[]): number[] {
  const distancias: number[] = []
  for (let i = 1; i < cuadros.length; i++) {
    if (!cuadros[i].resincronizado) continue
    distancias.push(distanciaMetros(cuadros[i - 1], cuadros[i]))
  }
  return distancias
}

function velocidadesVisualesDe(cuadros: CuadroMotorHistorial[]): number[] {
  const velocidades: number[] = []
  for (let i = 1; i < cuadros.length; i++) {
    if (cuadros[i].resincronizado) continue
    const dtMs = cuadros[i].t - cuadros[i - 1].t
    if (!(dtMs > 0)) continue
    const distanciaM = distanciaMetros(cuadros[i - 1], cuadros[i])
    velocidades.push(distanciaM / (dtMs / 1000))
  }
  return velocidades
}

export function resumirMotorRuta(
  metricas: MetricasMotorHistorial,
): ResumenMotorRutaHistorial {
  const correcciones = distanciasCorreccionesDe(metricas.cuadros)
  const velocidadesVisuales = velocidadesVisualesDe(metricas.cuadros)
  const ordenadas = [...velocidadesVisuales].sort((a, b) => a - b)
  return {
    motor: metricas.motor,
    latenciaSimuladaMs: metricas.latenciaEstimadaMs,
    atrasoPromedioUltimaObservadaM: metricas.atrasoPromedioUltimaObservadaM,
    antiguedadPromedioDatoMs: metricas.antiguedadPromedioDatoMs,
    tiempoEsperaInicialMs: metricas.tiempoEsperaInicialMs,
    tiempoEsperandoDatosMs: metricas.tiempoEsperandoDatosMs,
    tiempoDetenidoConColaMs: metricas.tiempoDetenidoConColaMs,
    resincronizaciones: metricas.resincronizaciones,
    resincronizacionesPorKm: metricas.resincronizacionesPorKm,
    correcciones: {
      cantidad: correcciones.length,
      distanciaMedianaM: mediana(correcciones),
      distanciaMaximaM: correcciones.length ? Math.max(...correcciones) : null,
      distanciaTotalM: suma(correcciones),
    },
    distanciasCorreccionM: correcciones,
    mayorSaltoConResyncMps: metricas.mayorSaltoVisualMps,
    mayorSaltoSinResyncMps: metricas.mayorSaltoSinResyncMps,
    mayorSaltoConResyncM: metricas.mayorSaltoVisualM,
    mayorSaltoSinResyncM: metricas.mayorSaltoSinResyncM,
    velocidadVisualMedianaMps: percentil(ordenadas, 0.5),
    velocidadVisualP95Mps: percentil(ordenadas, 0.95),
    velocidadVisualMaximaMps: ordenadas.length ? ordenadas[ordenadas.length - 1] : null,
    tiempoVaciadoMs: metricas.duracionVaciadoColaMs,
    distanciaPendienteCierreObservadoM: metricas.distanciaPendienteAlCierreObservadoM,
    distanciaPendienteFinalM: metricas.distanciaPendienteM,
    muestrasRechazadas: metricas.eventosRechazados,
    ultimaMuestraRechazadaTRealMs: metricas.ultimaMuestraRechazada?.tRelMs ?? null,
    vaciadoTruncado: metricas.vaciadoTruncado,
    duracionObservadaMs: metricas.duracionObservadaMs,
    duracionTotalVisualMs: metricas.duracionTotalVisualMs,
    eventosCalendario: metricas.eventosCalendario,
    calendarioFirma: metricas.calendarioFirma,
  }
}

type AcumuladorMotor = {
  rutas: ResumenMotorRutaHistorial[]
  resincronizacionesTotal: number
  distanciaTotalM: number
  correcciones: number[]
  tiempoEsperaInicialTotalMs: number
  tiempoEsperandoDatosTotalMs: number
  tiempoDetenidoConColaTotalMs: number
  tiempoVaciadoTotalMs: number
  distanciaPendienteCierreTotalM: number
  distanciaPendienteFinalTotalM: number
  muestrasRechazadasTotal: number
  recorridosConMuestrasRechazadas: number
  vaciadosTruncados: number
  latencias: { valor: number; pesoMs: number }[]
  atrasos: { valor: number; pesoMs: number }[]
  antiguedades: { valor: number; pesoMs: number }[]
}

const crearAcumuladorMotor = (): AcumuladorMotor => ({
  rutas: [], resincronizacionesTotal: 0, distanciaTotalM: 0, correcciones: [],
  tiempoEsperaInicialTotalMs: 0, tiempoEsperandoDatosTotalMs: 0,
  tiempoDetenidoConColaTotalMs: 0, tiempoVaciadoTotalMs: 0,
  distanciaPendienteCierreTotalM: 0, distanciaPendienteFinalTotalM: 0,
  muestrasRechazadasTotal: 0, recorridosConMuestrasRechazadas: 0,
  vaciadosTruncados: 0, latencias: [], atrasos: [], antiguedades: [],
})

type AcumuladorGrupo = {
  nombre: string
  recorridos: number
  duraciones: number[]
  distancias: number[]
  puntosTotal: number
  intervalos: number[]
  velocidades: number[]
  extraordinariasCantidad: number
  extraordinariasVelocidades: number[]
  movimientoMs: number
  detencionMs: number
  huecoMs: number
  huecosMas10s: number
  huecosMas15s: number
  huecosMas30s: number
  huecosMas60s: number
  mayorHuecoMs: number | null
  conPrecision: number
  sinPrecision: number
  puntosConPrecision: number
  motores: Record<MotorHistorial, AcumuladorMotor>
}

const crearAcumulador = (nombre: string): AcumuladorGrupo => ({
  nombre, recorridos: 0, duraciones: [], distancias: [], puntosTotal: 0,
  intervalos: [], velocidades: [], extraordinariasCantidad: 0,
  extraordinariasVelocidades: [], movimientoMs: 0, detencionMs: 0, huecoMs: 0,
  huecosMas10s: 0, huecosMas15s: 0, huecosMas30s: 0, huecosMas60s: 0,
  mayorHuecoMs: null, conPrecision: 0, sinPrecision: 0, puntosConPrecision: 0,
  motores: { actual: crearAcumuladorMotor(), legado: crearAcumuladorMotor() },
})

function sumarRutaAlAcumulador(
  acumulador: AcumuladorGrupo,
  ruta: ResumenRutaHistorial,
  intervalos: number[],
  velocidades: number[],
  extraordinarias: VelocidadExtraordinariaHistorial[],
) {
  acumulador.recorridos++
  acumulador.duraciones.push(ruta.observadas.duracionMs)
  acumulador.distancias.push(ruta.observadas.distanciaM)
  acumulador.puntosTotal += ruta.observadas.puntos
  acumulador.intervalos.push(...intervalos)
  acumulador.velocidades.push(...velocidades)
  acumulador.extraordinariasCantidad += extraordinarias.length
  for (const ex of extraordinarias) acumulador.extraordinariasVelocidades.push(ex.velocidadKmh)
  acumulador.movimientoMs += ruta.observadas.movimientoObservadoMs
  acumulador.detencionMs += ruta.observadas.detencionObservadaMs
  acumulador.huecoMs += ruta.observadas.huecoObservacionMs
  acumulador.huecosMas10s += ruta.observadas.huecosMas10s
  acumulador.huecosMas15s += ruta.observadas.huecosMas15s
  acumulador.huecosMas30s += ruta.observadas.huecosMas30s
  acumulador.huecosMas60s += ruta.observadas.huecosMas60s
  if (ruta.observadas.intervaloMaximoMs !== null &&
      (acumulador.mayorHuecoMs === null || ruta.observadas.intervaloMaximoMs > acumulador.mayorHuecoMs)) {
    acumulador.mayorHuecoMs = ruta.observadas.intervaloMaximoMs
  }
  if (ruta.precision.disponible) acumulador.conPrecision++
  else acumulador.sinPrecision++
  acumulador.puntosConPrecision += ruta.precision.puntosConPrecision

  for (const motor of ['actual', 'legado'] as MotorHistorial[]) {
    const m = ruta[motor]
    const dest = acumulador.motores[motor]
    dest.rutas.push(m)
    dest.resincronizacionesTotal += m.resincronizaciones
    dest.distanciaTotalM += ruta.observadas.distanciaM
    dest.correcciones.push(...m.distanciasCorreccionM)
    dest.tiempoEsperaInicialTotalMs += m.tiempoEsperaInicialMs
    dest.tiempoEsperandoDatosTotalMs += m.tiempoEsperandoDatosMs
    dest.tiempoDetenidoConColaTotalMs += m.tiempoDetenidoConColaMs
    dest.tiempoVaciadoTotalMs += m.tiempoVaciadoMs
    dest.distanciaPendienteCierreTotalM += m.distanciaPendienteCierreObservadoM
    dest.distanciaPendienteFinalTotalM += m.distanciaPendienteFinalM
    dest.muestrasRechazadasTotal += m.muestrasRechazadas
    if (m.muestrasRechazadas > 0) dest.recorridosConMuestrasRechazadas++
    if (m.vaciadoTruncado) dest.vaciadosTruncados++
    const pesoMs = Math.max(1, m.duracionObservadaMs)
    if (m.latenciaSimuladaMs !== null) dest.latencias.push({ valor: m.latenciaSimuladaMs, pesoMs })
    if (m.atrasoPromedioUltimaObservadaM !== null) dest.atrasos.push({ valor: m.atrasoPromedioUltimaObservadaM, pesoMs })
    if (m.antiguedadPromedioDatoMs !== null) dest.antiguedades.push({ valor: m.antiguedadPromedioDatoMs, pesoMs })
  }
}

const ponderado = (pares: { valor: number; pesoMs: number }[]): number | null => {
  if (!pares.length) return null
  const totalPeso = suma(pares.map(p => p.pesoMs))
  if (!(totalPeso > 0)) return null
  return suma(pares.map(p => p.valor * p.pesoMs)) / totalPeso
}

function cerrarMotorGlobal(dest: AcumuladorMotor): ResumenMotorGlobalHistorial {
  const km = dest.distanciaTotalM / 1000
  const valores = (campo: keyof ResumenMotorRutaHistorial) =>
    dest.rutas.map(r => r[campo]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  const latencias = dest.latencias.map(p => p.valor)
  const atrasos = dest.atrasos.map(p => p.valor)
  const antiguedades = dest.antiguedades.map(p => p.valor)
  return {
    resincronizacionesTotal: dest.resincronizacionesTotal,
    resincronizacionesPorKmTotal: km > 0 ? dest.resincronizacionesTotal / km : 0,
    correcciones: {
      cantidad: dest.correcciones.length,
      distanciaMedianaM: mediana(dest.correcciones),
      distanciaMaximaM: dest.correcciones.length ? Math.max(...dest.correcciones) : null,
      distanciaTotalM: suma(dest.correcciones),
    },
    tiempoEsperaInicialTotalMs: dest.tiempoEsperaInicialTotalMs,
    tiempoEsperandoDatosTotalMs: dest.tiempoEsperandoDatosTotalMs,
    tiempoDetenidoConColaTotalMs: dest.tiempoDetenidoConColaTotalMs,
    tiempoVaciadoTotalMs: dest.tiempoVaciadoTotalMs,
    distanciaPendienteCierreObservadoTotalM: dest.distanciaPendienteCierreTotalM,
    distanciaPendienteFinalTotalM: dest.distanciaPendienteFinalTotalM,
    muestrasRechazadasTotal: dest.muestrasRechazadasTotal,
    recorridosConMuestrasRechazadas: dest.recorridosConMuestrasRechazadas,
    vaciadosTruncados: dest.vaciadosTruncados,
    recorridosConLatenciaEstimada: latencias.length,
    recorridosSinLatenciaEstimada: dest.rutas.length - latencias.length,
    latenciaMedianaPorRecorridoMs: mediana(latencias),
    latenciaPonderadaPorDuracionMs: ponderado(dest.latencias),
    atrasoMedianaPorRecorridoM: mediana(atrasos),
    atrasoPonderadoPorDuracionM: ponderado(dest.atrasos),
    antiguedadMedianaPorRecorridoMs: mediana(antiguedades),
    antiguedadPonderadaPorDuracionMs: ponderado(dest.antiguedades),
    mayorSaltoConResyncMedianaPorRecorridoMps: mediana(valores('mayorSaltoConResyncMps')),
    mayorSaltoSinResyncMedianaPorRecorridoMps: mediana(valores('mayorSaltoSinResyncMps')),
    mayorSaltoConResyncMaximoMps: valores('mayorSaltoConResyncMps').length
      ? Math.max(...valores('mayorSaltoConResyncMps')) : 0,
    mayorSaltoSinResyncMaximoMps: valores('mayorSaltoSinResyncMps').length
      ? Math.max(...valores('mayorSaltoSinResyncMps')) : 0,
    velocidadVisualMedianaPorRecorridoMps: mediana(valores('velocidadVisualMedianaMps')),
    velocidadVisualP95MedianaPorRecorridoMps: mediana(valores('velocidadVisualP95Mps')),
    velocidadVisualMaximaMps: valores('velocidadVisualMaximaMps').length
      ? Math.max(...valores('velocidadVisualMaximaMps')) : 0,
    medianaPorRecorrido: {
      resincronizaciones: mediana(valores('resincronizaciones')),
      resincronizacionesPorKm: mediana(valores('resincronizacionesPorKm')),
      tiempoEsperaInicialMs: mediana(valores('tiempoEsperaInicialMs')),
      tiempoEsperandoDatosMs: mediana(valores('tiempoEsperandoDatosMs')),
      tiempoDetenidoConColaMs: mediana(valores('tiempoDetenidoConColaMs')),
      tiempoVaciadoMs: mediana(valores('tiempoVaciadoMs')),
      distanciaPendienteCierreObservadoM: mediana(valores('distanciaPendienteCierreObservadoM')),
      distanciaPendienteFinalM: mediana(valores('distanciaPendienteFinalM')),
      muestrasRechazadas: mediana(valores('muestrasRechazadas')),
    },
  }
}

function cerrarGrupo(acumulador: AcumuladorGrupo): ResumenGrupoHistorial {
  const duracionTotalMs = suma(acumulador.duraciones)
  const distanciaTotalM = suma(acumulador.distancias)
  const ordenadasVel = [...acumulador.velocidades].sort((a, b) => a - b)
  return {
    nombre: acumulador.nombre,
    recorridos: acumulador.recorridos,
    duracionTotalMs,
    duracionMedianaMs: mediana(acumulador.duraciones),
    distanciaTotalM,
    distanciaMedianaM: mediana(acumulador.distancias),
    puntosTotal: acumulador.puntosTotal,
    intervalos: percentilesDe(acumulador.intervalos),
    huecos: {
      mas10s: acumulador.huecosMas10s,
      mas15s: acumulador.huecosMas15s,
      mas30s: acumulador.huecosMas30s,
      mas60s: acumulador.huecosMas60s,
      mayorMs: acumulador.mayorHuecoMs,
    },
    tiempos: {
      duracionTotalMs,
      movimientoObservadoMs: acumulador.movimientoMs,
      detencionObservadaMs: acumulador.detencionMs,
      huecoObservacionMs: acumulador.huecoMs,
      movimientoPct: pct(acumulador.movimientoMs, duracionTotalMs),
      detencionPct: pct(acumulador.detencionMs, duracionTotalMs),
      huecoPct: pct(acumulador.huecoMs, duracionTotalMs),
    },
    velocidades: {
      medianaKmh: percentil(ordenadasVel, 0.5),
      p95Kmh: percentil(ordenadasVel, 0.95),
      maximaKmh: ordenadasVel.length ? ordenadasVel[ordenadasVel.length - 1] : null,
      extraordinariasCantidad: acumulador.extraordinariasCantidad,
      extraordinariasMaxKmh: acumulador.extraordinariasVelocidades.length
        ? Math.max(...acumulador.extraordinariasVelocidades) : null,
    },
    precision: {
      recorridosConPrecision: acumulador.conPrecision,
      recorridosSinPrecision: acumulador.sinPrecision,
      puntosConPrecision: acumulador.puntosConPrecision,
      puntosTotales: acumulador.puntosTotal,
    },
    actual: cerrarMotorGlobal(acumulador.motores.actual),
    legado: cerrarMotorGlobal(acumulador.motores.legado),
  }
}

export function analizarDatasetHistorial(dataset: DatasetHistorial): AnalisisDatasetHistorial {
  const validosOriginales = dataset.recorridos
  const acumuladorGlobal = crearAcumulador('Global')
  const acumuladorIndividual = crearAcumulador('Individual')
  const acumuladorSimultaneo = crearAcumulador('Simultáneo')
  const recorridos: ResumenRutaHistorial[] = []
  const idsDescartados: string[] = []
  const posiblesTruncados: string[] = []
  let recorridosConCalendarioIgual = 0

  for (const recorrido of validosOriginales) {
    try {
      const resumen = resumirRecorrido(recorrido.muestras)
      const analisis = analizarRecorridoHistorial(recorrido)
      const inicioMs = recorrido.muestras[0].t
      const intervalos = intervalosDe(recorrido.muestras)
      const { movimientoKmh, extraordinarias } = velocidadesObservadas(recorrido.muestras, inicioMs)
      const actual = resumirMotorRuta(analisis.actual)
      const legado = resumirMotorRuta(analisis.legado)
      const posibleTruncado = recorrido.muestras.length >= LIMITE_PUNTOS_HISTORIAL_PERSISTIDO
      if (posibleTruncado) posiblesTruncados.push(recorrido.id)
      const resumenRuta: ResumenRutaHistorial = {
        id: recorrido.id,
        etiquetas: [...recorrido.etiquetas],
        individual: recorrido.etiquetas.includes('individual'),
        simultaneo: recorrido.etiquetas.includes('simultaneo'),
        posibleTruncadoPorLimite: posibleTruncado,
        observadas: resumen,
        intervalos: percentilesDe(intervalos),
        mayorHuecoMs: resumen.intervaloMaximoMs,
        velocidadMedianaKmh: percentil([...movimientoKmh].sort((a, b) => a - b), 0.5),
        velocidadP95Kmh: percentil([...movimientoKmh].sort((a, b) => a - b), 0.95),
        velocidadMaximaKmh: movimientoKmh.length ? Math.max(...movimientoKmh) : null,
        velocidadesExtraordinarias: {
          cantidad: extraordinarias.length,
          velocidadMaximaKmh: extraordinarias.length ? Math.max(...extraordinarias.map(e => e.velocidadKmh)) : null,
          velocidadMedianaKmh: mediana(extraordinarias.map(e => e.velocidadKmh)),
        },
        precision: {
          disponible: resumen.tienePrecision,
          puntosConPrecision: recorrido.muestras.filter(m => m.precision !== undefined).length,
          puntosTotales: recorrido.muestras.length,
        },
        actual,
        legado,
        comparacion: {
          calendarioIgual: analisis.comparacion.calendarioIgual,
          mismasMuestras: analisis.comparacion.mismasMuestras,
          eventosCalendario: analisis.comparacion.eventosCalendario,
          deltaLatenciaMs: analisis.comparacion.deltaLatenciaMs,
          deltaAtrasoM: actual.atrasoPromedioUltimaObservadaM !== null && legado.atrasoPromedioUltimaObservadaM !== null
            ? actual.atrasoPromedioUltimaObservadaM - legado.atrasoPromedioUltimaObservadaM
            : null,
          deltaResyncPorKm: actual.resincronizacionesPorKm - legado.resincronizacionesPorKm,
          deltaMayorSaltoSinResyncMps: actual.mayorSaltoSinResyncMps - legado.mayorSaltoSinResyncMps,
        },
      }
      if (analisis.comparacion.calendarioIgual && analisis.comparacion.mismasMuestras) {
        recorridosConCalendarioIgual++
      }
      recorridos.push(resumenRuta)
      sumarRutaAlAcumulador(acumuladorGlobal, resumenRuta, intervalos, movimientoKmh, extraordinarias)
      if (resumenRuta.individual) sumarRutaAlAcumulador(acumuladorIndividual, resumenRuta, intervalos, movimientoKmh, extraordinarias)
      if (resumenRuta.simultaneo) sumarRutaAlAcumulador(acumuladorSimultaneo, resumenRuta, intervalos, movimientoKmh, extraordinarias)
    } catch {
      idsDescartados.push(recorrido.id)
    }
  }

  const global = cerrarGrupo(acumuladorGlobal)
  const individual = cerrarGrupo(acumuladorIndividual)
  const simultaneo = cerrarGrupo(acumuladorSimultaneo)
  const deltasLatencia = recorridos
    .map(r => r.comparacion.deltaLatenciaMs)
    .filter((v): v is number => v !== null && Number.isFinite(v))
  const deltasSalto = recorridos
    .map(r => r.comparacion.deltaMayorSaltoSinResyncMps)
    .filter(Number.isFinite)

  return {
    formato: dataset.formato,
    version: dataset.version,
    generadoEn: dataset.generadoEn,
    origen: dataset.origen,
    advertencias: [...dataset.advertencias],
    recorridos,
    recorridosValidos: recorridos.length,
    recorridosDescartados: idsDescartados.length,
    idsDescartados,
    posiblesTruncados,
    global,
    grupos: { individual, simultaneo },
    comparacionGlobal: {
      calendarioIgualTodos: recorridos.length > 0 && recorridosConCalendarioIgual === recorridos.length,
      recorridosConCalendarioIgual,
      deltaLatenciaMedianaMs: mediana(deltasLatencia),
      deltaResyncPorKmTotal: global.actual.resincronizacionesPorKmTotal - global.legado.resincronizacionesPorKmTotal,
      deltaMayorSaltoSinResyncMedianaMps: mediana(deltasSalto),
    },
  }
}

// ── Presentación reproducible sin coordenadas ni datos personales ───────────

const num = (v: number | null | undefined, dec = 2): string =>
  v === null || v === undefined || !Number.isFinite(v) ? 'N/D' : v.toFixed(dec)

const msASeg = (v: number | null | undefined, dec = 2): string =>
  v === null || v === undefined || !Number.isFinite(v) ? 'N/D' : (v / 1000).toFixed(dec) + ' s'

const pctTexto = (v: number | null): string => v === null ? 'N/D' : v.toFixed(1) + '%'

const etiquetaCorta = (etiquetas: string[]) =>
  etiquetas.length ? etiquetas.join(', ') : 'sin etiqueta'

function filaPorRecorrido(r: ResumenRutaHistorial): string {
  const o = r.observadas
  const iv = r.intervalos
  const ex = r.velocidadesExtraordinarias
  return '| ' + [
    r.id,
    etiquetaCorta(r.etiquetas),
    String(o.puntos),
    msASeg(o.duracionMs, 1),
    num(o.distanciaM, 1) + ' m',
    msASeg(iv.p50, 1),
    msASeg(iv.p75, 1),
    msASeg(iv.p90, 1),
    msASeg(iv.p95, 1),
    msASeg(iv.p99, 1),
    o.huecosMas10s + '/' + o.huecosMas15s + '/' + o.huecosMas30s + '/' + o.huecosMas60s,
    msASeg(r.mayorHuecoMs, 1),
    msASeg(o.movimientoObservadoMs, 1) + ' / ' + msASeg(o.detencionObservadaMs, 1) + ' / ' + msASeg(o.huecoObservacionMs, 1),
    num(r.velocidadMedianaKmh, 1) + ' / ' + num(r.velocidadP95Kmh, 1) + ' / ' + num(r.velocidadMaximaKmh, 1),
    ex.cantidad + (ex.velocidadMaximaKmh === null ? '' : ' (máx ' + num(ex.velocidadMaximaKmh, 1) + ')'),
    r.precision.disponible ? 'sí (' + r.precision.puntosConPrecision + ')' : 'no',
    r.posibleTruncadoPorLimite ? 'posible (≥500)' : 'no',
  ].join(' | ') + ' |'
}

function filaMotorRuta(r: ResumenRutaHistorial, motor: MotorHistorial): string {
  const m = r[motor]
  return '| ' + [
    r.id,
    motor === 'actual' ? 'actual' : 'legado',
    msASeg(m.latenciaSimuladaMs, 1),
    num(m.atrasoPromedioUltimaObservadaM, 2) + ' m',
    msASeg(m.antiguedadPromedioDatoMs, 1),
    msASeg(m.tiempoEsperaInicialMs, 1),
    msASeg(m.tiempoEsperandoDatosMs, 2),
    msASeg(m.tiempoDetenidoConColaMs, 2),
    String(m.resincronizaciones) + ' / ' + num(m.resincronizacionesPorKm, 2) + ' /km',
    m.correcciones.cantidad > 0
      ? m.correcciones.cantidad + ' (máx ' + num(m.correcciones.distanciaMaximaM, 1) + ' m, med ' + num(m.correcciones.distanciaMedianaM, 1) + ' m)'
      : '0',
    num(m.mayorSaltoConResyncMps, 2) + ' / ' + num(m.mayorSaltoSinResyncMps, 2) + ' m/s',
    num(m.mayorSaltoSinResyncM, 2) + ' / ' + num(m.mayorSaltoConResyncM, 2) + ' m',
    num(m.velocidadVisualMedianaMps, 2) + ' / ' + num(m.velocidadVisualP95Mps, 2) + ' / ' + num(m.velocidadVisualMaximaMps, 2) + ' m/s',
    msASeg(m.tiempoVaciadoMs, 1),
    num(m.distanciaPendienteCierreObservadoM, 2) + ' / ' + num(m.distanciaPendienteFinalM, 2) + ' m',
    String(m.muestrasRechazadas) + (m.ultimaMuestraRechazadaTRealMs === null ? '' : ' (@' + msASeg(m.ultimaMuestraRechazadaTRealMs, 1) + ')'),
    m.vaciadoTruncado ? 'sí' : 'no',
  ].join(' | ') + ' |'
}

function bloqueGlobalMotor(g: ResumenGrupoHistorial): string[] {
  const a = g.actual
  const b = g.legado
  const filas: [string, string, string][] = [
    ['Recorridos', String(g.recorridos), String(g.recorridos)],
    ['Duración observada total / mediana', msASeg(g.duracionTotalMs, 1) + ' / ' + msASeg(g.duracionMedianaMs, 1), msASeg(g.duracionTotalMs, 1) + ' / ' + msASeg(g.duracionMedianaMs, 1)],
    ['Distancia total / mediana', num(g.distanciaTotalM, 1) + ' m / ' + num(g.distanciaMedianaM, 1) + ' m', num(g.distanciaTotalM, 1) + ' m / ' + num(g.distanciaMedianaM, 1) + ' m'],
    ['Puntos', String(g.puntosTotal), String(g.puntosTotal)],
    ['Intervalo P50/P75/P90/P95/P99', msASeg(g.intervalos.p50, 2) + ' / ' + msASeg(g.intervalos.p75, 2) + ' / ' + msASeg(g.intervalos.p90, 2) + ' / ' + msASeg(g.intervalos.p95, 2) + ' / ' + msASeg(g.intervalos.p99, 2), '—'],
    ['Huecos >10/>15/>30/>60 s', g.huecos.mas10s + ' / ' + g.huecos.mas15s + ' / ' + g.huecos.mas30s + ' / ' + g.huecos.mas60s + ' · mayor ' + msASeg(g.huecos.mayorMs, 1), '—'],
    ['Observado movimiento / detención / hueco', msASeg(g.tiempos.movimientoObservadoMs, 1) + ' (' + pctTexto(g.tiempos.movimientoPct) + ') / ' + msASeg(g.tiempos.detencionObservadaMs, 1) + ' (' + pctTexto(g.tiempos.detencionPct) + ') / ' + msASeg(g.tiempos.huecoObservacionMs, 1) + ' (' + pctTexto(g.tiempos.huecoPct) + ')', '—'],
    ['Velocidad observada mediana/P95/máx km/h', num(g.velocidades.medianaKmh, 1) + ' / ' + num(g.velocidades.p95Kmh, 1) + ' / ' + num(g.velocidades.maximaKmh, 1), '—'],
    ['Velocidades extraordinarias >' + UMBRAL_VELOCIDAD_EXTRAORDINARIA_KMH + ' km/h', String(g.velocidades.extraordinariasCantidad) + ' · máx ' + num(g.velocidades.extraordinariasMaxKmh, 1) + ' km/h', '—'],
    ['Precisión GPS', g.precision.recorridosConPrecision + ' recorridos con precisión · ' + g.precision.puntosConPrecision + '/' + g.precision.puntosTotales + ' puntos', '—'],
    ['Latencia simulada mediana por recorrido', msASeg(a.latenciaMedianaPorRecorridoMs, 1) + ' (N/D en ' + a.recorridosSinLatenciaEstimada + ')', msASeg(b.latenciaMedianaPorRecorridoMs, 1) + ' (N/D en ' + b.recorridosSinLatenciaEstimada + ')'],
    ['Latencia ponderada por duración', msASeg(a.latenciaPonderadaPorDuracionMs, 1), msASeg(b.latenciaPonderadaPorDuracionMs, 1)],
    ['Atraso medio vs último GPS · mediana / ponderado', num(a.atrasoMedianaPorRecorridoM, 2) + ' m / ' + num(a.atrasoPonderadoPorDuracionM, 2) + ' m', num(b.atrasoMedianaPorRecorridoM, 2) + ' m / ' + num(b.atrasoPonderadoPorDuracionM, 2) + ' m'],
    ['Antigüedad promedio dato · mediana / ponderado', msASeg(a.antiguedadMedianaPorRecorridoMs, 1) + ' / ' + msASeg(a.antiguedadPonderadaPorDuracionMs, 1), msASeg(b.antiguedadMedianaPorRecorridoMs, 1) + ' / ' + msASeg(b.antiguedadPonderadaPorDuracionMs, 1)],
    ['Espera inicial total', msASeg(a.tiempoEsperaInicialTotalMs, 1), msASeg(b.tiempoEsperaInicialTotalMs, 1)],
    ['Esperando datos durante movimiento total', msASeg(a.tiempoEsperandoDatosTotalMs, 1), msASeg(b.tiempoEsperandoDatosTotalMs, 1)],
    ['Congelamiento con cola total', msASeg(a.tiempoDetenidoConColaTotalMs, 1), msASeg(b.tiempoDetenidoConColaTotalMs, 1)],
    ['Resincronizaciones total / por km', String(a.resincronizacionesTotal) + ' / ' + num(a.resincronizacionesPorKmTotal, 2) + ' /km', String(b.resincronizacionesTotal) + ' / ' + num(b.resincronizacionesPorKmTotal, 2) + ' /km'],
    ['Correcciones · cantidad / mediana / máxima distancia', a.correcciones.cantidad + ' / ' + num(a.correcciones.distanciaMedianaM, 1) + ' m / ' + num(a.correcciones.distanciaMaximaM, 1) + ' m', b.correcciones.cantidad + ' / ' + num(b.correcciones.distanciaMedianaM, 1) + ' m / ' + num(b.correcciones.distanciaMaximaM, 1) + ' m'],
    ['Mayor salto con/sin resync · mediana por recorrido', num(a.mayorSaltoConResyncMedianaPorRecorridoMps, 2) + ' / ' + num(a.mayorSaltoSinResyncMedianaPorRecorridoMps, 2) + ' m/s', num(b.mayorSaltoConResyncMedianaPorRecorridoMps, 2) + ' / ' + num(b.mayorSaltoSinResyncMedianaPorRecorridoMps, 2) + ' m/s'],
    ['Mayor salto con/sin resync · máximo', num(a.mayorSaltoConResyncMaximoMps, 2) + ' / ' + num(a.mayorSaltoSinResyncMaximoMps, 2) + ' m/s', num(b.mayorSaltoConResyncMaximoMps, 2) + ' / ' + num(b.mayorSaltoSinResyncMaximoMps, 2) + ' m/s'],
    ['Velocidad visual mediana/P95 por recorrido', num(a.velocidadVisualMedianaPorRecorridoMps, 2) + ' / ' + num(a.velocidadVisualP95MedianaPorRecorridoMps, 2) + ' m/s', num(b.velocidadVisualMedianaPorRecorridoMps, 2) + ' / ' + num(b.velocidadVisualP95MedianaPorRecorridoMps, 2) + ' m/s'],
    ['Velocidad visual máxima normalizada', num(a.velocidadVisualMaximaMps, 2) + ' m/s', num(b.velocidadVisualMaximaMps, 2) + ' m/s'],
    ['Tiempo de vaciado total', msASeg(a.tiempoVaciadoTotalMs, 1), msASeg(b.tiempoVaciadoTotalMs, 1)],
    ['Distancia pendiente cierre/final total', num(a.distanciaPendienteCierreObservadoTotalM, 1) + ' / ' + num(a.distanciaPendienteFinalTotalM, 1) + ' m', num(b.distanciaPendienteCierreObservadoTotalM, 1) + ' / ' + num(b.distanciaPendienteFinalTotalM, 1) + ' m'],
    ['Muestras rechazadas · total / recorridos', a.muestrasRechazadasTotal + ' / ' + a.recorridosConMuestrasRechazadas, b.muestrasRechazadasTotal + ' / ' + b.recorridosConMuestrasRechazadas],
    ['Vaciados truncados', String(a.vaciadosTruncados), String(b.vaciadosTruncados)],
  ]
  return filas.map(f => '| ' + f.join(' | ') + ' |')
}

export function renderizarInformeMarkdown(
  analisis: AnalisisDatasetHistorial,
  meta: { archivo?: string; bytesArchivo?: number; duracionAnalisisMs?: number } = {},
): string {
  const g = analisis.global
  const lineas: string[] = []
  lineas.push('# Informe de campo — recorridos históricos locales')
  lineas.push('')
  lineas.push('- Formato: ' + analisis.formato + ' v' + analisis.version + ' · origen: ' + analisis.origen)
  lineas.push('- Recorridos válidos: ' + analisis.recorridosValidos + ' · descartados: ' + analisis.recorridosDescartados)
  if (meta.bytesArchivo !== undefined) {
    lineas.push('- Tamaño real del archivo JSON local: ' + meta.bytesArchivo + ' bytes (no equivale al egress real de Supabase, que no se mide aquí).')
  }
  if (meta.duracionAnalisisMs !== undefined) {
    lineas.push('- Duración del análisis local: ' + (meta.duracionAnalisisMs / 1000).toFixed(2) + ' s')
  }
  lineas.push('- Sin coordenadas, nombres, teléfonos, direcciones ni identificadores originales. Solo IDs anónimos y agregados.')
  lineas.push('- Las muestras son observadas; el historial persistido tiene menor frecuencia que el flujo Realtime original.')
  lineas.push('')

  lineas.push('## Qué observamos realmente')
  lineas.push('')
  lineas.push('| Métrica | Valor |')
  lineas.push('|---|---|')
  const filasObs: [string, string][] = [
    ['Duración observada total / mediana', msASeg(g.duracionTotalMs, 1) + ' / ' + msASeg(g.duracionMedianaMs, 1)],
    ['Distancia recorrida total / mediana', num(g.distanciaTotalM, 1) + ' m / ' + num(g.distanciaMedianaM, 1) + ' m'],
    ['Cantidad de puntos', String(g.puntosTotal)],
    ['Intervalo P50 / P75 / P90 / P95 / P99', msASeg(g.intervalos.p50, 2) + ' / ' + msASeg(g.intervalos.p75, 2) + ' / ' + msASeg(g.intervalos.p90, 2) + ' / ' + msASeg(g.intervalos.p95, 2) + ' / ' + msASeg(g.intervalos.p99, 2)],
    ['Huecos >10 s / >15 s / >30 s / >60 s', String(g.huecos.mas10s) + ' / ' + String(g.huecos.mas15s) + ' / ' + String(g.huecos.mas30s) + ' / ' + String(g.huecos.mas60s)],
    ['Mayor hueco observado', msASeg(g.huecos.mayorMs, 1)],
    ['Tiempo observado en movimiento', msASeg(g.tiempos.movimientoObservadoMs, 1) + ' (' + pctTexto(g.tiempos.movimientoPct) + ')'],
    ['Tiempo observado en detención', msASeg(g.tiempos.detencionObservadaMs, 1) + ' (' + pctTexto(g.tiempos.detencionPct) + ')'],
    ['Tiempo en hueco de observación', msASeg(g.tiempos.huecoObservacionMs, 1) + ' (' + pctTexto(g.tiempos.huecoPct) + ')'],
    ['Velocidad observada mediana / P95 / máxima', num(g.velocidades.medianaKmh, 1) + ' / ' + num(g.velocidades.p95Kmh, 1) + ' / ' + num(g.velocidades.maximaKmh, 1) + ' km/h'],
    ['Velocidades extraordinarias >' + UMBRAL_VELOCIDAD_EXTRAORDINARIA_KMH + ' km/h', String(g.velocidades.extraordinariasCantidad) + ' · máxima ' + num(g.velocidades.extraordinariasMaxKmh, 1) + ' km/h'],
    ['Precisión GPS disponible', g.precision.recorridosConPrecision + ' recorridos · ' + g.precision.puntosConPrecision + '/' + g.precision.puntosTotales + ' puntos'],
    ['Pedidos individuales / simultáneos', String(analisis.grupos.individual.recorridos) + ' / ' + String(analisis.grupos.simultaneo.recorridos)],
    ['Posibles historiales truncados (≥500 puntos)', analisis.posiblesTruncados.length ? analisis.posiblesTruncados.join(', ') : 'ninguno'],
  ]
  for (const [etiqueta, valor] of filasObs) lineas.push('| ' + etiqueta + ' | ' + valor + ' |')
  lineas.push('')
  lineas.push('Los huecos son **huecos de observación**: no demuestran por sí solos pérdida de señal ni falla de conexión; la persistencia histórica puede filtrar puntos repetidos o cercanos.')
  lineas.push('')
  lineas.push('### Resumen individual por ID anónimo')
  lineas.push('')
  lineas.push('| ID | Etiquetas | Puntos | Duración | Distancia | P50 | P75 | P90 | P95 | P99 | Huecos >10/15/30/60 | Mayor hueco | Mov./Det./Hueco | Vel. med/P95/máx km/h | Extraordinarias | Precisión | Truncado |')
  lineas.push('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|')
  for (const r of analisis.recorridos) lineas.push(filaPorRecorrido(r))
  lineas.push('')

  lineas.push('## Qué resulta de la reconstrucción simulada')
  lineas.push('')
  lineas.push("Todos los valores de motor son una reconstrucción simulada sobre el mismo calendario observado; no son mediciones Realtime. 'N/D' significa que la métrica no se pudo estimar y no se reemplaza por cero.")
  lineas.push('')
  lineas.push('| Métrica | Motor actual | Motor legado |')
  lineas.push('|---|---:|---:|')
  for (const fila of bloqueGlobalMotor(g)) lineas.push(fila)
  lineas.push('')
  lineas.push('### Comparación por recorrido')
  lineas.push('')
  lineas.push('| ID | Motor | Latencia simulada | Atraso prom. | Antigüedad prom. | Espera inicial | Espera datos | Detenido con cola | Resync total / km | Correcciones | Mayor salto con/sin resync (m/s) | Salto bruto con/sin resync (m) | Vel. visual med/P95/máx | Vaciado | Pendiente cierre/final | Rechazadas | Vaciado truncado |')
  lineas.push('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|')
  for (const r of analisis.recorridos) {
    lineas.push(filaMotorRuta(r, 'actual'))
    lineas.push(filaMotorRuta(r, 'legado'))
  }
  lineas.push('')
  lineas.push('Calendarios idénticos en ' + analisis.comparacionGlobal.recorridosConCalendarioIgual + '/' + analisis.recorridosValidos +
    ' recorridos · delta mediano de latencia (actual - legado): ' + msASeg(analisis.comparacionGlobal.deltaLatenciaMedianaMs, 1) +
    ' · delta de resync/km total: ' + num(analisis.comparacionGlobal.deltaResyncPorKmTotal, 2) + ' /km.')
  lineas.push('')

  lineas.push('### Individual vs simultáneo')
  lineas.push('')
  lineas.push('| Grupo | Recorridos | Duración mediana | Distancia mediana | Intervalo P50/P95 | Huecos >15 s | Mov./Det./Hueco | Vel. med/P95 km/h | Resync actual/km | Latencia actual mediana | Vaciado actual total |')
  lineas.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
  for (const grupo of [analisis.grupos.individual, analisis.grupos.simultaneo]) {
    lineas.push('| ' + [
      grupo.nombre,
      String(grupo.recorridos),
      msASeg(grupo.duracionMedianaMs, 1),
      num(grupo.distanciaMedianaM, 1) + ' m',
      msASeg(grupo.intervalos.p50, 1) + ' / ' + msASeg(grupo.intervalos.p95, 1),
      String(grupo.huecos.mas15s),
      msASeg(grupo.tiempos.movimientoObservadoMs, 1) + ' / ' + msASeg(grupo.tiempos.detencionObservadaMs, 1) + ' / ' + msASeg(grupo.tiempos.huecoObservacionMs, 1),
      num(grupo.velocidades.medianaKmh, 1) + ' / ' + num(grupo.velocidades.p95Kmh, 1),
      num(grupo.actual.resincronizacionesPorKmTotal, 2),
      msASeg(grupo.actual.latenciaMedianaPorRecorridoMs, 1),
      msASeg(grupo.actual.tiempoVaciadoTotalMs, 1),
    ].join(' | ') + ' |')
  }
  lineas.push('')

  lineas.push('## Qué todavía no podemos concluir')
  lineas.push('')
  lineas.push('- Los huecos de observación no demuestran automáticamente pérdida de señal: el historial persistido filtra puntos repetidos o cercanos y tiene menor frecuencia que Realtime.')
  lineas.push('- La muestra es piloto/local; no permite generalizar el comportamiento de todos los cadetes ni de todos los turnos.')
  if (analisis.recorridosValidos < MUESTRA_MINIMA_ORIENTATIVA) {
    lineas.push('- La muestra resulta insuficiente para conclusiones generales (orientativo: menos de ' + MUESTRA_MINIMA_ORIENTATIVA + ' recorridos). No se realizó otra extracción; ampliarla sería una decisión separada.')
  }
  lineas.push('- Las métricas de motor son simuladas sobre las muestras observadas; no equivalen al flujo Realtime original ni prueban por sí solas fallas del motor productivo.')
  lineas.push('- La precisión GPS ausente no se inventa; los resultados de precisión solo reflejan los campos realmente presentes.')
  lineas.push('')

  lineas.push('## Qué parámetros convendría evaluar en 7D')
  lineas.push('')
  const resyncKm = g.actual.resincronizacionesPorKmTotal
  const esperaDatos = g.actual.tiempoEsperandoDatosTotalMs
  const congelado = g.actual.tiempoDetenidoConColaTotalMs
  const atraso = g.actual.atrasoPonderadoPorDuracionM
  const latencia = g.actual.latenciaPonderadaPorDuracionMs
  const huecoPct = g.tiempos.huecoPct
  lineas.push('- Evaluar la reserva de movimiento/buffer con los datos reales de espera de datos (' + msASeg(esperaDatos, 1) + ' total), congelamiento con cola (' + msASeg(congelado, 1) + ') y latencia simulada (' + msASeg(latencia, 1) + ').')
  lineas.push('- Revisar el umbral de corrección/resincronización frente a las resincronizaciones reales simuladas (' + num(resyncKm, 2) + ' /km; ' + g.actual.correcciones.cantidad + ' correcciones) y la distancia de corrección máxima (' + num(g.actual.correcciones.distanciaMaximaM, 1) + ' m).')
  lineas.push('- Evaluar el frenado/reapertura tras silencios con el atraso medio frente al último GPS (' + num(atraso, 2) + ' m) y el porcentaje de tiempo en huecos de observación (' + pctTexto(huecoPct) + ').')
  lineas.push('- Evaluar la cadencia de muestreo y la pérdida de puntos con los intervalos P50/P95/P99 y los huecos >15/60 s de esta muestra, sin asumir que todo hueco es caída de conexión.')
  lineas.push('- Estas son hipótesis de trabajo para 7D; no se ajustó ningún parámetro del motor en esta etapa.')
  lineas.push('')

  lineas.push('## Limitaciones y muestra')
  lineas.push('')
  lineas.push('- Datos observados del historial persistido; no se reconstruyeron posiciones, velocidades ni precisión ausentes.')
  lineas.push('- El tamaño del JSON local no es necesariamente igual al egress real de la consulta a Supabase.')
  lineas.push('- Análisis 100 % local: sin Supabase, fetch, OSRM ni tiles externos durante esta etapa.')
  lineas.push('- Si la muestra es pequeña, se informa como insuficiente y no se realiza una extracción adicional automáticamente.')
  lineas.push('')
  return lineas.join('\n')
}

export const CONSTANTES_ANALISIS_HISTORIAL = {
  LIMITE_PUNTOS_HISTORIAL_PERSISTIDO,
  UMBRAL_VELOCIDAD_EXTRAORDINARIA_KMH,
  MUESTRA_MINIMA_ORIENTATIVA,
  UMBRAL_HUECO_OBSERVACION_MS,
}