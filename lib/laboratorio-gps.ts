import { umbralesSaludGps } from './consumo'
import { crearReproductorGps, type CalidadSenal, type OpcionesReproductorGps } from './trayecto-gps'
import { crearReproductorGpsLegado } from './trayecto-gps-base'

// Laboratorio GPS puramente local. Genera rutas y trayectorias sintéticas en
// San Fernando del Valle de Catamarca, con semilla determinista. No importa ni
// consulta Supabase, OSRM ni ninguna API productiva: todo el trabajo ocurre en
// memoria y corre en el navegador (o en Node en las pruebas).

export type PuntoLaboratorio = [number, number]

export type ModoPresupuestoLab = 'normal' | 'ahorro' | 'emergencia'
export type MotorLaboratorio = 'nuevo' | 'legado'

export type ConfiguracionLaboratorio = {
  rutasDemo?: PuntoLaboratorio[][]
  velocidadKmh: number
  intervaloGpsMs: number
  jitterRedMs: number
  perdidaPaquetesPct: number
  precisionGpsM: number
  senalIrregular: boolean
  semaforos: boolean
  detencionProlongada: boolean
  recuperacionSenal: boolean
  correccionBrusca: boolean
  desvio: boolean
  fueraDeOrden: boolean
  cambioCadete: boolean
  modoPresupuesto: ModoPresupuestoLab
  cadetes: number
  multiplicadorTiempo: number
  semilla: number
  motor: MotorLaboratorio
}

export const CONFIGURACION_LABORATORIO_DEFECTO: ConfiguracionLaboratorio = {
  velocidadKmh: 40,
  intervaloGpsMs: 5000,
  jitterRedMs: 0,
  perdidaPaquetesPct: 0,
  precisionGpsM: 8,
  senalIrregular: false,
  semaforos: true,
  detencionProlongada: false,
  recuperacionSenal: false,
  correccionBrusca: false,
  desvio: false,
  fueraDeOrden: false,
  cambioCadete: false,
  modoPresupuesto: 'normal',
  cadetes: 1,
  multiplicadorTiempo: 1,
  semilla: 20261220,
  motor: 'nuevo',
}

const LAT_LOCAL = -28.462809031658047
const LNG_LOCAL = -65.77850065400358
const METROS_POR_LAT = 111320
const COS_LOCAL = Math.cos(LAT_LOCAL * Math.PI / 180)
const METROS_POR_LNG = METROS_POR_LAT * COS_LOCAL
const ESCALA_LNG = 111320 * COS_LOCAL
const TIEMPO_BASE = 1_700_000_000_000
const PASO_SIMULACION_MS = 16
const DURACION_MAXIMA_SIMULADA_MS = 420_000
const METRICAS_CADA_PASOS = 16 // ~256 ms simulados

export function normalizarConfiguracionLaboratorio(
  parcial: Partial<ConfiguracionLaboratorio> = {},
): ConfiguracionLaboratorio {
  const base = { ...CONFIGURACION_LABORATORIO_DEFECTO, ...parcial }
  const limite = (v: number, min: number, max: number) =>
    Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : min
  const cadetesPermitidos = [1, 5, 10, 20]
  const multiplicadores = [0.5, 1, 2, 4]
  return {
    ...base,
    velocidadKmh: limite(base.velocidadKmh, 5, 80),
    intervaloGpsMs: limite(base.intervaloGpsMs, 1000, 30000),
    jitterRedMs: limite(base.jitterRedMs, 0, 5000),
    perdidaPaquetesPct: limite(base.perdidaPaquetesPct, 0, 80),
    precisionGpsM: limite(base.precisionGpsM, 3, 80),
    modoPresupuesto: ['normal', 'ahorro', 'emergencia'].includes(base.modoPresupuesto)
      ? base.modoPresupuesto : 'normal',
    cadetes: cadetesPermitidos.includes(base.cadetes) ? base.cadetes : 1,
    multiplicadorTiempo: multiplicadores.includes(base.multiplicadorTiempo) ? base.multiplicadorTiempo : 1,
    semilla: Number.isFinite(base.semilla) ? Math.trunc(base.semilla) : CONFIGURACION_LABORATORIO_DEFECTO.semilla,
    motor: base.motor === 'legado' ? 'legado' : 'nuevo',
  }
}

export function intervaloEfectivoLaboratorio(config: ConfiguracionLaboratorio) {
  const c = normalizarConfiguracionLaboratorio(config)
  if (c.modoPresupuesto === 'ahorro') return Math.max(c.intervaloGpsMs, 8000)
  if (c.modoPresupuesto === 'emergencia') return Math.max(c.intervaloGpsMs, 15000)
  return c.intervaloGpsMs
}

function mulberry32(semilla: number) {
  let a = semilla >>> 0
  return () => {
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function puntoDesdeMetros(norte: number, este: number): PuntoLaboratorio {
  return [LAT_LOCAL + norte / METROS_POR_LAT, LNG_LOCAL + este / METROS_POR_LNG]
}

export function generarRutaSintetica(semilla: number, indiceCadete = 0): PuntoLaboratorio[] {
  const rng = mulberry32((Math.trunc(semilla) ^ (indiceCadete * 2654435761)) >>> 0)
  const norteInicial = (rng() - 0.5) * 320
  const esteInicial = (rng() - 0.5) * 260
  const puntos: PuntoLaboratorio[] = [puntoDesdeMetros(norteInicial, esteInicial)]
  let norte = norteInicial
  let este = esteInicial
  let vertical = rng() < 0.5
  for (let i = 0; i < 8; i++) {
    const largo = 130 + rng() * 130
    const signo = rng() < 0.5 ? 1 : -1
    if (vertical) norte += largo * signo
    else este += largo * signo
    puntos.push(puntoDesdeMetros(norte, este))
    vertical = !vertical
  }
  return puntos
}

type RutaLab = {
  puntos: PuntoLaboratorio[]
  acumulada: number[]
  total: number
}

function distanciaPuntos(a: PuntoLaboratorio, b: PuntoLaboratorio) {
  return METROS_POR_LAT * Math.hypot(a[0] - b[0], ((a[1] - b[1]) * ESCALA_LNG) / METROS_POR_LAT)
}

function prepararRuta(puntos: PuntoLaboratorio[]): RutaLab {
  const acumulada = [0]
  for (let i = 1; i < puntos.length; i++) {
    acumulada.push(acumulada[i - 1] + distanciaPuntos(puntos[i - 1], puntos[i]))
  }
  return { puntos, acumulada, total: acumulada[acumulada.length - 1] }
}

function puntoEnRuta(ruta: RutaLab, distancia: number) {
  if (distancia <= 0) {
    const a = ruta.puntos[0], b = ruta.puntos[1] ?? ruta.puntos[0]
    return { punto: a, rumbo: rumboEntre(a, b), segmento: 0 }
  }
  if (distancia >= ruta.total) {
    const ultimo = ruta.puntos[ruta.puntos.length - 1]
    const previo = ruta.puntos[ruta.puntos.length - 2] ?? ultimo
    return { punto: ultimo, rumbo: rumboEntre(previo, ultimo), segmento: ruta.puntos.length - 2 }
  }
  let lo = 0, hi = ruta.acumulada.length - 1
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (ruta.acumulada[mid] <= distancia) lo = mid
    else hi = mid
  }
  const a = ruta.puntos[lo], b = ruta.puntos[lo + 1]
  const longitud = ruta.acumulada[lo + 1] - ruta.acumulada[lo] || 1
  const t = (distancia - ruta.acumulada[lo]) / longitud
  return {
    punto: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as PuntoLaboratorio,
    rumbo: rumboEntre(a, b),
    segmento: lo,
  }
}

function rumboEntre(a: PuntoLaboratorio, b: PuntoLaboratorio) {
  const dx = (b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180)
  const dy = b[0] - a[0]
  if (Math.hypot(dx, dy) < 1e-12) return 0
  return (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360
}

type FaseTrayecto = {
  inicioMs: number
  finMs: number
  distanciaInicio: number
  distanciaFin: number
  velocidadMs: number
  detenida: boolean
  prolongada: boolean
}

type ParadaPlan = { distancia: number; duracionMs: number; prolongada: boolean }

function crearPlanTrayecto(ruta: RutaLab, config: ConfiguracionLaboratorio, indice: number, rng: () => number) {
  const velocidadMs = config.velocidadKmh / 3.6
  const paradas: ParadaPlan[] = []
  if (config.semaforos) {
    for (const fraccion of [0.2, 0.52, 0.8]) {
      const desvio = (rng() - 0.5) * 0.04
      const duracion = 8000 + rng() * 6000
      if (ruta.total * (fraccion + desvio) > 40 && ruta.total * (fraccion + desvio) < ruta.total - 40) {
        paradas.push({ distancia: ruta.total * (fraccion + desvio), duracionMs: duracion, prolongada: false })
      }
    }
  }
  if (config.detencionProlongada) {
    const fraccion = indice % 2 === 0 ? 0.34 : 0.62
    paradas.push({ distancia: ruta.total * fraccion, duracionMs: 65_000, prolongada: true })
  }
  paradas.sort((a, b) => a.distancia - b.distancia)
  const fases: FaseTrayecto[] = []
  let tiempo = 0
  let distancia = 0
  for (const parada of paradas) {
    if (parada.distancia > distancia + 1) {
      const duracion = (parada.distancia - distancia) / velocidadMs * 1000
      fases.push({
        inicioMs: tiempo, finMs: tiempo + duracion,
        distanciaInicio: distancia, distanciaFin: parada.distancia,
        velocidadMs, detenida: false, prolongada: false,
      })
      tiempo += duracion
      distancia = parada.distancia
    }
    if (parada.duracionMs > 0) {
      fases.push({
        inicioMs: tiempo, finMs: tiempo + parada.duracionMs,
        distanciaInicio: distancia, distanciaFin: distancia,
        velocidadMs: 0, detenida: true, prolongada: parada.prolongada,
      })
      tiempo += parada.duracionMs
    }
  }
  if (distancia < ruta.total - 1) {
    const duracion = (ruta.total - distancia) / velocidadMs * 1000
    fases.push({
      inicioMs: tiempo, finMs: tiempo + duracion,
      distanciaInicio: distancia, distanciaFin: ruta.total,
      velocidadMs, detenida: false, prolongada: false,
    })
    tiempo += duracion
  }
  return { fases, duracionTotalMs: tiempo, velocidadMs }
}

type VerdadCadete = {
  punto: PuntoLaboratorio
  rumbo: number
  velocidadMs: number
  detenida: boolean
  prolongada: boolean
  distancia: number
}

type PolilineaLab = { puntos: PuntoLaboratorio[]; acumulada: number[]; total: number }

function crearPolilinea(puntos: PuntoLaboratorio[]): PolilineaLab {
  const acumulada = [0]
  for (let i = 1; i < puntos.length; i++) {
    acumulada.push(acumulada[i - 1] + distanciaPuntos(puntos[i - 1], puntos[i]))
  }
  return { puntos, acumulada, total: acumulada[acumulada.length - 1] }
}

function proyectarEnPolilinea(poly: PolilineaLab, p: PuntoLaboratorio) {
  if (poly.puntos.length < 2) {
    return { distancia: distanciaPuntos(poly.puntos[0] ?? p, p), avance: 0 }
  }
  let mejor = Infinity
  let mejorAvance = 0
  for (let i = 0; i < poly.puntos.length - 1; i++) {
    const a = poly.puntos[i], b = poly.puntos[i + 1]
    const cos = Math.cos(a[0] * Math.PI / 180)
    const x = (p[1] - a[1]) * cos, y = p[0] - a[0]
    const dx = (b[1] - a[1]) * cos, dy = b[0] - a[0]
    const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)))
    const q: PuntoLaboratorio = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    const d = distanciaPuntos(p, q)
    if (d < mejor) {
      mejor = d
      mejorAvance = poly.acumulada[i] + METROS_POR_LAT * Math.hypot(dy, dx) * t
    }
  }
  return { distancia: mejor, avance: mejorAvance }
}

type EventoMuestra = {
  tServidor: number
  llegadaMs: number
  tiempoVerdaderoMs: number
  punto: PuntoLaboratorio
  precision: number
  banderas: {
    brusca?: boolean
    recuperacion?: boolean
    fueraDeOrden?: boolean
    irregular?: boolean
  }
}

type ReproductorLaboratorio = {
  agregar: (
    fin: PuntoLaboratorio, t: number, ahora: number, ruta?: PuntoLaboratorio[], indice?: number,
    extra?: { precision?: number | null; intervalo?: number | null },
  ) => boolean
  avanzar: (ahora: number, completar?: boolean) => {
    punto: PuntoLaboratorio; rumbo: number; final: boolean; resincronizado?: boolean
  } | undefined
  pendiente: () => boolean
  metricas: () => { velocidad: number; colchonObjetivoMs: number; calidad: CalidadSenal }
}

type CadeteSimulado = {
  id: string
  indice: number
  rutaPlan: PuntoLaboratorio[]
  ruta: RutaLab
  fases: FaseTrayecto[]
  duracionTotalMs: number
  velocidadNominalMs: number
  eventos: EventoMuestra[]
  siguienteEvento: number
  reproductor: ReproductorLaboratorio
  velocidadVisualMs: number
  velocidadVisualPreviaMs: number
  velocidadMetricaMs: number
  omitirSiguienteVariacion: boolean
  resincronizaciones: number
  detenidaAcumuladaMs: number
  ultimoVisible: PuntoLaboratorio
  rumboVisual: number
  ultimaVerdad: VerdadCadete
  polilineaVerdad: PolilineaLab
  ultimaRecepcionMs: number
  siguienteRespaldoMs: number | null
  cambioRealizado: boolean
  cambioContador: number
  aciertosTrasUltimoCambio: number
  primeraMuestraRecibida: boolean
}

export type EstadoCadeteLaboratorio = {
  id: string
  visible: PuntoLaboratorio
  rumbo: number
  verdad: PuntoLaboratorio
  velocidadVisualMs: number
  velocidadVerdaderaMs: number
  calidad: CalidadSenal
  bufferMs: number
  pendiente: boolean
  detenido: boolean
  prolongada: boolean
  resincronizaciones: number
}

export type MetricasLaboratorio = {
  tiempoSimuladoMs: number
  pasosSimulados: number
  muestrasProgramadas: number
  paquetesPerdidos: number
  muestrasRecibidas: number
  muestrasDescartadas: number
  correccionesImportantes: number
  correccionesAplicadas: number
  correccionesRetenidas: number
  correccionesImportantesPorCadete: number
  consultasRespaldoSimuladas: number
  cambiosCadete: number
  mayorSaltoVisualM: number
  mayorSaltoNoResyncM: number
  resincronizaciones: number
  resincronizacionesPorCadete: number
  /** Tiempo detenido con verdad en movimiento y cola pendiente (defecto del motor). Por cadete. */
  tiempoDetenidoIncorrectoMs: number
  tiempoDetenidoIncorrectoFlotaMs: number
  porcentajeTiempoDetenidoIncorrecto: number
  /** Tiempo detenido con verdad en movimiento pero sin cola: esperando la próxima muestra. Por cadete. */
  tiempoDetenidoEsperandoDatosMs: number
  tiempoDetenidoEsperandoDatosFlotaMs: number
  porcentajeTiempoDetenidoEsperandoDatos: number
  /** Movimiento visual sin cola pendiente. Por cadete, acumulado de flota y porcentaje. */
  movimientoFicticioMs: number
  movimientoFicticioFlotaMs: number
  porcentajeMovimientoFicticio: number
  desviacionVelocidadKmh: number
  variacionVelocidadKmh: number
  vibracionDetencionMs: number
  vibracionDetencionFlotaMs: number
  porcentajeVibracionDetencion: number
  desviacionTrayectoriaM: number
  /** Latencia visual total y su separación entre cola de animación y espera de datos. */
  latenciaVisualMs: number
  latenciaColaMs: number
  latenciaEsperaDatosMs: number
  bufferPromedioMs: number
  bufferMaximoMs: number
  procesamientoMotorMs: number
  procesamientoMotorPromedioMs: number
  calidadSenal: CalidadSenal
  cadetesActivos: number
  intervaloEfectivoMs: number
}

export type EventoCalendarioLaboratorio = {
  cadeteId: string
  indice: number
  tServidor: number
  llegadaMs: number
  tiempoVerdaderoMs: number
  punto: PuntoLaboratorio
  precision: number
  banderas: {
    brusca?: boolean
    recuperacion?: boolean
    fueraDeOrden?: boolean
    irregular?: boolean
  }
}

export type ResultadoLaboratorio = {
  cadetes: EstadoCadeteLaboratorio[]
  metricas: MetricasLaboratorio
}

export type SimuladorLaboratorio = {
  config: ConfiguracionLaboratorio
  rutas: () => { id: string; puntos: PuntoLaboratorio[] }[]
  avanzarSimulacion: (deltaMs: number) => void
  estado: () => ResultadoLaboratorio
  calendario: () => EventoCalendarioLaboratorio[]
  reiniciar: (config?: Partial<ConfiguracionLaboratorio>) => void
}

const ORDEN_CALIDAD: CalidadSenal[] = ['excelente', 'buena', 'variable', 'irregular', 'sin-senal']
function peorCalidad(a: CalidadSenal, b: CalidadSenal): CalidadSenal {
  return ORDEN_CALIDAD.indexOf(a) >= ORDEN_CALIDAD.indexOf(b) ? a : b
}

export type OpcionesSimuladorLaboratorio = {
  duracionMaximaMs?: number
  opcionesMotor?: OpcionesReproductorGps
}

export function crearSimuladorLaboratorio(
  configEntrada: Partial<ConfiguracionLaboratorio> = {},
  opciones: OpcionesSimuladorLaboratorio = {},
): SimuladorLaboratorio {
  let config = normalizarConfiguracionLaboratorio(configEntrada)
  const duracionMaxSimuladaMs = Math.max(5000, Math.min(
    DURACION_MAXIMA_SIMULADA_MS, opciones.duracionMaximaMs ?? DURACION_MAXIMA_SIMULADA_MS,
  ))
  let cadetes: CadeteSimulado[] = []
  let tiempoSimuladoMs = 0
  let restanteAcumuladorMs = 0
  let pasosSimulados = 0
  let pasosDesdeMetricas = 0
  let procesamientoMotorMs = 0

  const metricas: MetricasLaboratorio = {
    tiempoSimuladoMs: 0,
    pasosSimulados: 0,
    muestrasProgramadas: 0,
    paquetesPerdidos: 0,
    muestrasRecibidas: 0,
    muestrasDescartadas: 0,
    correccionesImportantes: 0,
    correccionesAplicadas: 0,
    correccionesRetenidas: 0,
    correccionesImportantesPorCadete: 0,
    consultasRespaldoSimuladas: 0,
    cambiosCadete: 0,
    mayorSaltoVisualM: 0,
    mayorSaltoNoResyncM: 0,
    resincronizaciones: 0,
    resincronizacionesPorCadete: 0,
    tiempoDetenidoIncorrectoMs: 0,
    tiempoDetenidoIncorrectoFlotaMs: 0,
    porcentajeTiempoDetenidoIncorrecto: 0,
    tiempoDetenidoEsperandoDatosMs: 0,
    tiempoDetenidoEsperandoDatosFlotaMs: 0,
    porcentajeTiempoDetenidoEsperandoDatos: 0,
    movimientoFicticioMs: 0,
    movimientoFicticioFlotaMs: 0,
    porcentajeMovimientoFicticio: 0,
    desviacionVelocidadKmh: 0,
    variacionVelocidadKmh: 0,
    vibracionDetencionMs: 0,
    vibracionDetencionFlotaMs: 0,
    porcentajeVibracionDetencion: 0,
    desviacionTrayectoriaM: 0,
    latenciaVisualMs: 0,
    latenciaColaMs: 0,
    latenciaEsperaDatosMs: 0,
    bufferPromedioMs: 0,
    bufferMaximoMs: 0,
    procesamientoMotorMs: 0,
    procesamientoMotorPromedioMs: 0,
    calidadSenal: 'excelente',
    cadetesActivos: 0,
    intervaloEfectivoMs: 5000,
  }
  const acumuladores = {
    sumaDesviacionVelocidad: 0,
    sumaVariacionVelocidad: 0,
    cuentaVariacionVelocidad: 0,
    sumaDesviacionTrayectoria: 0,
    sumaLatencia: 0,
    sumaLatenciaCola: 0,
    sumaLatenciaDatos: 0,
    sumasBuffer: 0,
    estrellasMetricas: 0,
    sumaSaltoPorPasos: 0,
    detenidoIncorrectoMs: 0,
    detenidoEsperandoDatosMs: 0,
    movimientoFicticioMs: 0,
    vibracionDetencionMs: 0,
  }

  const crearMotor = (origen: PuntoLaboratorio, marca: number, rumbo: number): ReproductorLaboratorio => {
    if (config.motor === 'legado') {
      const legado = crearReproductorGpsLegado(origen, marca, rumbo)
      return {
        agregar: (fin, t, ahora, ruta = [], indice = 0) => legado.agregar(fin, t, ahora, ruta, indice),
        avanzar: (ahora, completar = false) => {
          const estado = legado.avanzar(ahora, completar)
          if (!estado) return
          return { ...estado, resincronizado: false }
        },
        pendiente: () => legado.pendiente(),
        metricas: () => ({ velocidad: 0, colchonObjetivoMs: 0, calidad: 'excelente' }),
      }
    }
    const nuevo = crearReproductorGps(origen, marca, rumbo, {
      intervaloEsperadoMs: intervaloEfectivoLaboratorio(config),
      ...opciones.opcionesMotor,
    })
    return {
      agregar: (fin, t, ahora, ruta = [], indice = 0, extra) =>
        nuevo.agregar(fin, t, ahora, ruta, indice, extra),
      avanzar: (ahora, completar = false) => nuevo.avanzar(ahora, completar),
      pendiente: () => nuevo.pendiente(),
      metricas: () => {
        const met = nuevo.metricas()
        return { velocidad: met.velocidad, colchonObjetivoMs: met.colchonObjetivoMs, calidad: met.calidad }
      },
    }
  }

  const verdadEn = (cadete: CadeteSimulado, tiempoMs: number): VerdadCadete => {
    if (tiempoMs >= cadete.duracionTotalMs) {
      const final = puntoEnRuta(cadete.ruta, cadete.ruta.total)
      return {
        punto: final.punto, rumbo: final.rumbo, velocidadMs: 0,
        detenida: true, prolongada: false, distancia: cadete.ruta.total,
      }
    }
    const fase = cadete.fases.find(f => tiempoMs >= f.inicioMs && tiempoMs < f.finMs) ?? cadete.fases[cadete.fases.length - 1]
    if (!fase) {
      const final = puntoEnRuta(cadete.ruta, cadete.ruta.total)
      return { punto: final.punto, rumbo: final.rumbo, velocidadMs: 0, detenida: true, prolongada: false, distancia: cadete.ruta.total }
    }
    if (fase.detenida) {
      const base = puntoEnRuta(cadete.ruta, fase.distanciaFin)
      return {
        punto: aplicarDesvio(cadete, base.punto, fase.distanciaFin),
        rumbo: base.rumbo, velocidadMs: 0,
        detenida: true, prolongada: fase.prolongada, distancia: fase.distanciaFin,
      }
    }
    const fraccion = (tiempoMs - fase.inicioMs) / Math.max(1, fase.finMs - fase.inicioMs)
    const distancia = fase.distanciaInicio + (fase.distanciaFin - fase.distanciaInicio) * fraccion
    const base = puntoEnRuta(cadete.ruta, distancia)
    return {
      punto: aplicarDesvio(cadete, base.punto, distancia),
      rumbo: base.rumbo, velocidadMs: fase.velocidadMs,
      detenida: false, prolongada: false, distancia,
    }
  }

  const aplicarDesvio = (cadete: CadeteSimulado, punto: PuntoLaboratorio, distancia: number): PuntoLaboratorio => {
    if (!config.desvio) return punto
    const inicio = cadete.ruta.total * 0.34
    const fin = cadete.ruta.total * 0.58
    if (distancia <= inicio || distancia >= fin) return punto
    const u = (distancia - inicio) / (fin - inicio)
    const metros = Math.sin(Math.PI * u) * 95
    return [punto[0], punto[1] + metros / METROS_POR_LNG]
  }

  const crearEventos = (cadete: CadeteSimulado, rng: () => number, intervalo: number) => {
    const eventos: EventoMuestra[] = []
    const faseInicial = rng() * intervalo
    let indiceMuestra = 0
    let bruscaPuesta = false
    let recuperacionPuesta = false
    for (let t = faseInicial + intervalo; t <= duracionMaxSimuladaMs; t += intervalo) {
      metricas.muestrasProgramadas++
      const i = indiceMuestra++
      const verdad = verdadEn(cadete, t)
      let perdido = false
      if (config.perdidaPaquetesPct > 0 && rng() * 100 < config.perdidaPaquetesPct) perdido = true
      if (config.recuperacionSenal && t >= 45_000 && t < 65_000) perdido = true
      let irregular = false
      if (config.senalIrregular && i % 9 === 4) perdido = true
      if (config.senalIrregular && i % 6 === 3) irregular = true
      if (perdido) {
        metricas.paquetesPerdidos++
        continue
      }
      const precision = config.precisionGpsM
      let ruidoLat = 0
      let ruidoLng = 0
      if (precision > 15) {
        const radio = precision * 0.35
        ruidoLat = (rng() * 2 - 1) * radio / METROS_POR_LAT
        ruidoLng = (rng() * 2 - 1) * radio / METROS_POR_LNG
      }
      let punto: PuntoLaboratorio = [verdad.punto[0] + ruidoLat, verdad.punto[1] + ruidoLng]
      const banderas: EventoMuestra['banderas'] = {}
      if (irregular) banderas.irregular = true
      if (config.correccionBrusca && !bruscaPuesta && t >= 28_000 && verdad.velocidadMs > 1) {
        bruscaPuesta = true
        banderas.brusca = true
        punto = [punto[0] + 900 / METROS_POR_LAT, punto[1] + 300 / METROS_POR_LNG]
      }
      if (config.recuperacionSenal && !recuperacionPuesta && t >= 65_000) {
        recuperacionPuesta = true
        banderas.recuperacion = true
      }
      // Retraso causal: la red sólo puede añadir latencia; una muestra nunca
      // llega antes del instante en que se generó la posición GPS.
      const jitterAleatorio = config.jitterRedMs > 0 ? rng() * config.jitterRedMs : 0
      let llegada = t + Math.max(0, jitterAleatorio)
      if (irregular) llegada += Math.min(3000, intervalo * 0.8)
      if (config.fueraDeOrden && i > 0 && i % 11 === 0) {
        banderas.fueraDeOrden = true
        llegada += intervalo * 2 + config.jitterRedMs * 2 + (config.senalIrregular ? 3000 : 0)
      }
      if (llegada < t) llegada = t
      eventos.push({
        tServidor: TIEMPO_BASE + t,
        llegadaMs: llegada,
        tiempoVerdaderoMs: t,
        punto,
        precision,
        banderas,
      })
    }
    eventos.sort((a, b) => a.llegadaMs - b.llegadaMs)
    return eventos
  }

  const reiniciarCadete = (cadete: CadeteSimulado, tiempoMs: number) => {
    const verdad = verdadEn(cadete, tiempoMs)
    cadete.reproductor = crearMotor(verdad.punto, TIEMPO_BASE + tiempoMs, verdad.rumbo)
    cadete.ultimoVisible = [...verdad.punto] as PuntoLaboratorio
    cadete.rumboVisual = verdad.rumbo
    cadete.velocidadVisualMs = 0
    cadete.velocidadVisualPreviaMs = 0
    cadete.velocidadMetricaMs = 0
    cadete.omitirSiguienteVariacion = false
    cadete.ultimaVerdad = verdad
    cadete.ultimaRecepcionMs = tiempoMs
    cadete.siguienteRespaldoMs = tiempoMs + umbralesSaludGps(intervaloEfectivoLaboratorio(config), verdad.detenida).respaldoMs
    cadete.cambioContador++
  }

  const construirCadetes = () => {
    const intervalo = intervaloEfectivoLaboratorio(config)
    metricas.cadetesActivos = config.cadetes
    metricas.intervaloEfectivoMs = intervalo
    cadetes = []
    for (let i = 0; i < config.cadetes; i++) {
      const rng = mulberry32((config.semilla + i * 7919) >>> 0)
      const demo = config.rutasDemo?.[i]
      const rutaPlan = demo && demo.length > 1 ? demo : generarRutaSintetica(config.semilla, i)
      const ruta = prepararRuta(rutaPlan)
      const plan = crearPlanTrayecto(ruta, config, i, rng)
      const id = 'cadete-' + (i + 1)
      const polilineaVerdad = crearPolilinea([[LAT_LOCAL, LNG_LOCAL] as PuntoLaboratorio])
      const cadete: CadeteSimulado = {
        id, indice: i, rutaPlan, ruta, fases: plan.fases,
        duracionTotalMs: plan.duracionTotalMs, velocidadNominalMs: plan.velocidadMs,
        eventos: [], siguienteEvento: 0,
        reproductor: crearMotor(ruta.puntos[0], TIEMPO_BASE, rumboEntre(ruta.puntos[0], ruta.puntos[1] ?? ruta.puntos[0])),
        velocidadVisualMs: 0,
        velocidadVisualPreviaMs: 0,
        velocidadMetricaMs: 0,
        omitirSiguienteVariacion: false,
        resincronizaciones: 0,
        detenidaAcumuladaMs: 0,
        ultimoVisible: ruta.puntos[0], rumboVisual: 0,
        ultimaVerdad: { punto: ruta.puntos[0], rumbo: 0, velocidadMs: 0, detenida: true, prolongada: false, distancia: 0 },
        polilineaVerdad,
        ultimaRecepcionMs: 0,
        siguienteRespaldoMs: umbralesSaludGps(intervalo, false).respaldoMs,
        cambioRealizado: false, cambioContador: 0, aciertosTrasUltimoCambio: 0,
        primeraMuestraRecibida: false,
      }
      cadete.eventos = crearEventos(cadete, rng, intervalo)
      // Polilínea verdadera usada para desviación y latencia (1 muestra por segundo).
      const puntosVerdad: PuntoLaboratorio[] = []
      for (let t = 0; t <= duracionMaxSimuladaMs; t += 1000) {
        puntosVerdad.push(verdadEn(cadete, t).punto)
      }
      cadete.polilineaVerdad = crearPolilinea(puntosVerdad)
      cadete.ultimaVerdad = verdadEn(cadete, 0)
      cadete.rumboVisual = cadete.ultimaVerdad.rumbo
      cadetes.push(cadete)
    }
  }

  const reiniciarMetricas = () => {
    tiempoSimuladoMs = 0
    restanteAcumuladorMs = 0
    pasosSimulados = 0
    pasosDesdeMetricas = 0
    procesamientoMotorMs = 0
    Object.assign(metricas, {
      tiempoSimuladoMs: 0, pasosSimulados: 0, muestrasProgramadas: 0, paquetesPerdidos: 0,
      muestrasRecibidas: 0, muestrasDescartadas: 0, correccionesImportantes: 0,
      correccionesAplicadas: 0, correccionesRetenidas: 0, correccionesImportantesPorCadete: 0,
      consultasRespaldoSimuladas: 0, cambiosCadete: 0, mayorSaltoVisualM: 0,
      mayorSaltoNoResyncM: 0, resincronizaciones: 0, resincronizacionesPorCadete: 0,
      tiempoDetenidoIncorrectoMs: 0, tiempoDetenidoIncorrectoFlotaMs: 0,
      porcentajeTiempoDetenidoIncorrecto: 0,
      tiempoDetenidoEsperandoDatosMs: 0, tiempoDetenidoEsperandoDatosFlotaMs: 0,
      porcentajeTiempoDetenidoEsperandoDatos: 0,
      movimientoFicticioMs: 0, movimientoFicticioFlotaMs: 0, porcentajeMovimientoFicticio: 0,
      desviacionVelocidadKmh: 0, variacionVelocidadKmh: 0,
      vibracionDetencionMs: 0, vibracionDetencionFlotaMs: 0, porcentajeVibracionDetencion: 0,
      desviacionTrayectoriaM: 0, latenciaVisualMs: 0, latenciaColaMs: 0,
      latenciaEsperaDatosMs: 0, bufferPromedioMs: 0,
      bufferMaximoMs: 0, procesamientoMotorMs: 0, procesamientoMotorPromedioMs: 0,
      calidadSenal: 'excelente', cadetesActivos: config.cadetes,
      intervaloEfectivoMs: intervaloEfectivoLaboratorio(config),
    })
    for (const key of Object.keys(acumuladores) as (keyof typeof acumuladores)[]) acumuladores[key] = 0
  }

  const actualizarMetricasDerivadas = () => {
    const nCadetes = Math.max(1, cadetes.length)
    const tiempo = Math.max(0, tiempoSimuladoMs)
    const tiempoFlota = tiempo * nCadetes
    const pct = (valor: number) => tiempoFlota > 0
      ? Math.min(100, Math.max(0, valor / tiempoFlota * 100))
      : 0
    const estrellas = Math.max(0, acumuladores.estrellasMetricas)
    const promedio = (valor: number) => estrellas > 0 ? valor / estrellas : 0

    metricas.tiempoDetenidoIncorrectoFlotaMs = acumuladores.detenidoIncorrectoMs
    metricas.tiempoDetenidoIncorrectoMs = acumuladores.detenidoIncorrectoMs / nCadetes
    metricas.porcentajeTiempoDetenidoIncorrecto = pct(acumuladores.detenidoIncorrectoMs)

    metricas.tiempoDetenidoEsperandoDatosFlotaMs = acumuladores.detenidoEsperandoDatosMs
    metricas.tiempoDetenidoEsperandoDatosMs = acumuladores.detenidoEsperandoDatosMs / nCadetes
    metricas.porcentajeTiempoDetenidoEsperandoDatos = pct(acumuladores.detenidoEsperandoDatosMs)

    metricas.movimientoFicticioFlotaMs = acumuladores.movimientoFicticioMs
    metricas.movimientoFicticioMs = acumuladores.movimientoFicticioMs / nCadetes
    metricas.porcentajeMovimientoFicticio = pct(acumuladores.movimientoFicticioMs)

    metricas.vibracionDetencionFlotaMs = acumuladores.vibracionDetencionMs
    metricas.vibracionDetencionMs = acumuladores.vibracionDetencionMs / nCadetes
    metricas.porcentajeVibracionDetencion = pct(acumuladores.vibracionDetencionMs)

    metricas.resincronizacionesPorCadete = metricas.resincronizaciones / nCadetes
    metricas.correccionesImportantesPorCadete = metricas.correccionesImportantes / nCadetes

    metricas.latenciaVisualMs = promedio(acumuladores.sumaLatencia)
    metricas.latenciaColaMs = promedio(acumuladores.sumaLatenciaCola)
    metricas.latenciaEsperaDatosMs = promedio(acumuladores.sumaLatenciaDatos)
  }

  const pasoSimulacion = (dt: number) => {
    tiempoSimuladoMs += dt
    pasosSimulados++
    pasosDesdeMetricas++
    const intervalo = intervaloEfectivoLaboratorio(config)
    const medirMetricas = pasosDesdeMetricas >= METRICAS_CADA_PASOS

    for (const cadete of cadetes) {
      if (config.cambioCadete && cadete.indice % Math.max(1, config.cadetes) === 0 &&
          !cadete.cambioRealizado && tiempoSimuladoMs >= 30_000) {
        cadete.cambioRealizado = true
        reiniciarCadete(cadete, tiempoSimuladoMs)
        metricas.cambiosCadete++
        acumuladores.sumaSaltoPorPasos += 0
      }

      while (cadete.siguienteEvento < cadete.eventos.length &&
             cadete.eventos[cadete.siguienteEvento].llegadaMs <= tiempoSimuladoMs) {
        const ev = cadete.eventos[cadete.siguienteEvento++]
        metricas.muestrasRecibidas++
        cadete.primeraMuestraRecibida = true
        const ok = cadete.reproductor.agregar(
          ev.punto, ev.tServidor, tiempoSimuladoMs, cadete.rutaPlan, 0,
          { intervalo, precision: ev.precision },
        )
        if (!ok) metricas.muestrasDescartadas++
        if (ev.banderas.brusca || ev.banderas.recuperacion) {
          metricas.correccionesImportantes++
          if (ok) metricas.correccionesAplicadas++
          else metricas.correccionesRetenidas++
        }
        const verdadEvento = verdadEn(cadete, ev.tiempoVerdaderoMs)
        cadete.ultimaRecepcionMs = tiempoSimuladoMs
        cadete.siguienteRespaldoMs = tiempoSimuladoMs +
          umbralesSaludGps(intervalo, verdadEvento.detenida).respaldoMs
      }

      if (cadete.siguienteRespaldoMs !== null && tiempoSimuladoMs >= cadete.siguienteRespaldoMs) {
        metricas.consultasRespaldoSimuladas++
        cadete.siguienteRespaldoMs = tiempoSimuladoMs + 10_000
      }

      const estadoAnterior = cadete.ultimoVisible
      const teniaPendiente = cadete.reproductor.pendiente()
      const estado = cadete.reproductor.avanzar(tiempoSimuladoMs)
      let movimientoVisual = 0
      let resincronizadoEstePaso = false
      if (estado) {
        movimientoVisual = distanciaPuntos(estadoAnterior, estado.punto)
        if (movimientoVisual > metricas.mayorSaltoVisualM) metricas.mayorSaltoVisualM = movimientoVisual
        if (estado.resincronizado) {
          resincronizadoEstePaso = true
          metricas.resincronizaciones++
          cadete.resincronizaciones++
        } else if (movimientoVisual > metricas.mayorSaltoNoResyncM) {
          metricas.mayorSaltoNoResyncM = movimientoVisual
        }
        cadete.ultimoVisible = estado.punto
        cadete.rumboVisual = estado.rumbo
      }
      if (resincronizadoEstePaso) {
        // Una resincronización es un salto de posición corregido, no velocidad
        // de la moto: no contamina desviación ni variación de velocidad.
        cadete.velocidadVisualMs = 0
        cadete.velocidadVisualPreviaMs = 0
        cadete.omitirSiguienteVariacion = true
      } else {
        cadete.velocidadVisualMs = movimientoVisual * 1000 / Math.max(1, dt)
        if (cadete.omitirSiguienteVariacion) {
          cadete.omitirSiguienteVariacion = false
          cadete.velocidadVisualPreviaMs = cadete.velocidadVisualMs
        } else {
          const aceleracion = Math.abs(cadete.velocidadVisualMs - cadete.velocidadVisualPreviaMs) /
            (dt / 1000) * 3.6
          acumuladores.sumaVariacionVelocidad += aceleracion
          acumuladores.cuentaVariacionVelocidad++
          cadete.velocidadVisualPreviaMs = cadete.velocidadVisualMs
        }
        cadete.velocidadMetricaMs = cadete.velocidadVisualMs
      }
      const verdad = verdadEn(cadete, tiempoSimuladoMs)
      cadete.ultimaVerdad = verdad

      const met = cadete.reproductor.metricas()
      if (cadete.primeraMuestraRecibida && verdad.velocidadMs > 1 &&
          cadete.velocidadVisualMs < 0.05 && !resincronizadoEstePaso &&
          tiempoSimuladoMs - cadete.ultimaRecepcionMs > 250) {
        if (cadete.reproductor.pendiente()) {
          acumuladores.detenidoIncorrectoMs += dt
        } else {
          acumuladores.detenidoEsperandoDatosMs += dt
        }
      }
      if (verdad.detenida) cadete.detenidaAcumuladaMs += dt
      else cadete.detenidaAcumuladaMs = 0
      if (verdad.detenida && cadete.detenidaAcumuladaMs > 2000 && cadete.velocidadVisualMs > 0.15) {
        acumuladores.vibracionDetencionMs += dt
      }
      if (!teniaPendiente && movimientoVisual > 0.0001 && !resincronizadoEstePaso) {
        acumuladores.movimientoFicticioMs += dt
      }

      if (medirMetricas) {
        const proyeccion = proyectarEnPolilinea(cadete.polilineaVerdad, cadete.ultimoVisible)
        const indiceTiempo = Math.min(
          cadete.polilineaVerdad.puntos.length - 1,
          Math.floor(tiempoSimuladoMs / 1000),
        )
        const siguienteIndice = Math.min(cadete.polilineaVerdad.puntos.length - 1, indiceTiempo + 1)
        const fraccionTiempo = (tiempoSimuladoMs % 1000) / 1000
        const avanceVerdad = (cadete.polilineaVerdad.acumulada[indiceTiempo] ?? 0) +
          ((cadete.polilineaVerdad.acumulada[siguienteIndice] ?? 0) - (cadete.polilineaVerdad.acumulada[indiceTiempo] ?? 0)) * fraccionTiempo
        const latenciaMs = Math.max(0, avanceVerdad - proyeccion.avance) /
          Math.max(1, cadete.velocidadNominalMs) * 1000
        acumuladores.sumaDesviacionTrayectoria += proyeccion.distancia
        acumuladores.sumaLatencia += latenciaMs
        if (cadete.reproductor.pendiente()) acumuladores.sumaLatenciaCola += latenciaMs
        else acumuladores.sumaLatenciaDatos += latenciaMs
        acumuladores.sumaDesviacionVelocidad +=
          Math.abs(cadete.velocidadMetricaMs * 3.6 - verdad.velocidadMs * 3.6)
        acumuladores.sumasBuffer += met.colchonObjetivoMs
        acumuladores.estrellasMetricas++
        if (met.colchonObjetivoMs > metricas.bufferMaximoMs) metricas.bufferMaximoMs = met.colchonObjetivoMs
      }
    }
    if (medirMetricas) {
      pasosDesdeMetricas = 0
      // La calidad agregada se suaviza: recuperar el estado actual en la próxima ronda.
      metricas.calidadSenal = cadetes.reduce<CalidadSenal>(
        (peor, cadete) => peorCalidad(peor, cadete.reproductor.metricas().calidad),
        'excelente',
      )
      const estrellas = Math.max(1, acumuladores.estrellasMetricas)
      metricas.bufferPromedioMs = acumuladores.sumasBuffer / estrellas
      metricas.desviacionTrayectoriaM = acumuladores.sumaDesviacionTrayectoria / estrellas
      metricas.desviacionVelocidadKmh = acumuladores.sumaDesviacionVelocidad / estrellas
      metricas.variacionVelocidadKmh = acumuladores.cuentaVariacionVelocidad
        ? acumuladores.sumaVariacionVelocidad / acumuladores.cuentaVariacionVelocidad
        : 0
      metricas.tiempoSimuladoMs = tiempoSimuladoMs
      metricas.pasosSimulados = pasosSimulados
      metricas.procesamientoMotorMs = procesamientoMotorMs
      metricas.procesamientoMotorPromedioMs = pasosSimulados ? procesamientoMotorMs / pasosSimulados : 0
      actualizarMetricasDerivadas()
    }
  }

  const avanzarSimulacion = (deltaMs: number) => {
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) return
    const inicioProceso = performance.now()
    restanteAcumuladorMs += Math.min(250, deltaMs)
    while (restanteAcumuladorMs >= PASO_SIMULACION_MS) {
      restanteAcumuladorMs -= PASO_SIMULACION_MS
      pasoSimulacion(PASO_SIMULACION_MS)
    }
    procesamientoMotorMs += performance.now() - inicioProceso
    metricas.procesamientoMotorMs = procesamientoMotorMs
    metricas.procesamientoMotorPromedioMs = pasosSimulados ? procesamientoMotorMs / pasosSimulados : 0
    metricas.tiempoSimuladoMs = tiempoSimuladoMs
    metricas.pasosSimulados = pasosSimulados
    actualizarMetricasDerivadas()
  }

  const estado = (): ResultadoLaboratorio => ({
    cadetes: cadetes.map(cadete => {
      const met = cadete.reproductor.metricas()
      return {
        id: cadete.id,
        visible: cadete.ultimoVisible,
        rumbo: cadete.rumboVisual,
        verdad: cadete.ultimaVerdad.punto,
        velocidadVisualMs: cadete.velocidadVisualMs,
        velocidadVerdaderaMs: cadete.ultimaVerdad.velocidadMs,
        calidad: met.calidad,
        bufferMs: met.colchonObjetivoMs,
        pendiente: cadete.reproductor.pendiente(),
        detenido: cadete.ultimaVerdad.detenida,
        prolongada: cadete.ultimaVerdad.prolongada,
        resincronizaciones: cadete.resincronizaciones,
      }
    }),
    metricas: { ...metricas },
  })

  const calendario = (): EventoCalendarioLaboratorio[] => cadetes.flatMap(cadete =>
    cadete.eventos.map((ev, indice) => ({
      cadeteId: cadete.id,
      indice,
      tServidor: ev.tServidor,
      llegadaMs: ev.llegadaMs,
      tiempoVerdaderoMs: ev.tiempoVerdaderoMs,
      punto: [ev.punto[0], ev.punto[1]] as PuntoLaboratorio,
      precision: ev.precision,
      banderas: { ...ev.banderas },
    })),
  )

  const aplicarConfig = (parcial?: Partial<ConfiguracionLaboratorio>) => {
    config = normalizarConfiguracionLaboratorio({ ...config, ...(parcial ?? {}) })
    reiniciarMetricas()
    construirCadetes()
  }
  aplicarConfig(configEntrada)

  return {
    config,
    rutas: () => cadetes.map(c => ({ id: c.id, puntos: c.rutaPlan })),
    avanzarSimulacion,
    estado,
    calendario,
    reiniciar: (parcial) => aplicarConfig(parcial),
  }
}

export function ejecutarSimulacionLaboratorio(
  config: Partial<ConfiguracionLaboratorio>,
  duracionMs: number,
  opciones: OpcionesSimuladorLaboratorio = {},
) {
  const duracion = Math.max(16, Math.ceil(duracionMs / 16) * 16)
  const simulador = crearSimuladorLaboratorio(config, {
    duracionMaximaMs: duracion,
    opcionesMotor: opciones.opcionesMotor,
  })
  let transcurrido = 0
  while (transcurrido < duracion) {
    simulador.avanzarSimulacion(16)
    transcurrido += 16
  }
  return simulador.estado()
}

export type ComparacionMotoresLaboratorio = {
  config: ConfiguracionLaboratorio
  duracionMs: number
  nuevo: MetricasLaboratorio
  legado: MetricasLaboratorio
  mismasMuestras: boolean
  calendarioIgual: boolean
  eventosCalendario: number
}

export type OpcionesComparacionAsincrona = {
  alProgreso?: (progreso: number) => void
  cancelado?: () => boolean
  pasosPorLote?: number
  opcionesMotor?: OpcionesReproductorGps
}

const mismoEventoCalendario = (a: EventoCalendarioLaboratorio, b: EventoCalendarioLaboratorio) =>
  a.cadeteId === b.cadeteId &&
  a.indice === b.indice &&
  a.tServidor === b.tServidor &&
  a.llegadaMs === b.llegadaMs &&
  a.tiempoVerdaderoMs === b.tiempoVerdaderoMs &&
  a.punto[0] === b.punto[0] &&
  a.punto[1] === b.punto[1] &&
  a.precision === b.precision &&
  Boolean(a.banderas.brusca) === Boolean(b.banderas.brusca) &&
  Boolean(a.banderas.recuperacion) === Boolean(b.banderas.recuperacion) &&
  Boolean(a.banderas.fueraDeOrden) === Boolean(b.banderas.fueraDeOrden) &&
  Boolean(a.banderas.irregular) === Boolean(b.banderas.irregular)

export function calendariosLaboratorioIguales(
  a: EventoCalendarioLaboratorio[],
  b: EventoCalendarioLaboratorio[],
) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (!mismoEventoCalendario(a[i], b[i])) return false
  }
  return true
}

function construirComparacion(
  base: ConfiguracionLaboratorio,
  duracionMs: number,
  simuladorNuevo: SimuladorLaboratorio,
  simuladorLegado: SimuladorLaboratorio,
): ComparacionMotoresLaboratorio {
  const nuevo = simuladorNuevo.estado().metricas
  const legado = simuladorLegado.estado().metricas
  const calendarioNuevo = simuladorNuevo.calendario()
  const calendarioLegado = simuladorLegado.calendario()
  const calendarioIgual = calendariosLaboratorioIguales(calendarioNuevo, calendarioLegado)
  const mismasMuestras = calendarioIgual &&
    nuevo.muestrasProgramadas === legado.muestrasProgramadas &&
    nuevo.muestrasRecibidas === legado.muestrasRecibidas &&
    nuevo.paquetesPerdidos === legado.paquetesPerdidos
  return {
    config: base,
    duracionMs,
    nuevo,
    legado,
    mismasMuestras,
    calendarioIgual,
    eventosCalendario: calendarioNuevo.length,
  }
}

function simularHasta(
  config: ConfiguracionLaboratorio,
  duracion: number,
  opciones: OpcionesSimuladorLaboratorio = {},
) {
  const simulador = crearSimuladorLaboratorio(config, {
    duracionMaximaMs: duracion,
    opcionesMotor: opciones.opcionesMotor,
  })
  let transcurrido = 0
  while (transcurrido < duracion) {
    simulador.avanzarSimulacion(PASO_SIMULACION_MS)
    transcurrido += PASO_SIMULACION_MS
  }
  return simulador
}

export function compararMotoresLaboratorio(
  configEntrada: Partial<ConfiguracionLaboratorio>,
  duracionMs: number,
  opciones: OpcionesSimuladorLaboratorio = {},
): ComparacionMotoresLaboratorio {
  const base = normalizarConfiguracionLaboratorio({ ...configEntrada, motor: 'nuevo' })
  const duracion = Math.max(16, Math.ceil(duracionMs / PASO_SIMULACION_MS) * PASO_SIMULACION_MS)
  const nuevo = simularHasta({ ...base, motor: 'nuevo' }, duracion, opciones)
  const legado = simularHasta({ ...base, motor: 'legado' }, duracion)
  return construirComparacion(base, duracionMs, nuevo, legado)
}

const cederTurno = () => new Promise<void>((resolve) => {
  setTimeout(resolve, 0)
})

/**
 * Comparación A/B cooperativa para la interfaz: avanza ambos motores por lotes
 * y cede el hilo entre lotes para que el navegador siga pintando y midiendo
 * cuadros incluso con 20 cadetes. No usa red ni estado productivo.
 */
export async function compararMotoresLaboratorioAsync(
  configEntrada: Partial<ConfiguracionLaboratorio>,
  duracionMs: number,
  opciones: OpcionesComparacionAsincrona = {},
): Promise<ComparacionMotoresLaboratorio | null> {
  const base = normalizarConfiguracionLaboratorio({ ...configEntrada, motor: 'nuevo' })
  const duracion = Math.max(16, Math.ceil(duracionMs / PASO_SIMULACION_MS) * PASO_SIMULACION_MS)
  const totalPasos = Math.max(1, Math.floor(duracion / PASO_SIMULACION_MS))
  const lotePorDefecto = Math.max(16, Math.min(512, Math.floor(2400 / Math.max(1, base.cadetes))))
  const pasosPorLote = Math.max(1, Math.min(totalPasos, Math.floor(
    Number.isFinite(opciones.pasosPorLote) ? opciones.pasosPorLote! : lotePorDefecto,
  ) || lotePorDefecto))
  const simuladorNuevo = crearSimuladorLaboratorio(
    { ...base, motor: 'nuevo' },
    { duracionMaximaMs: duracion, opcionesMotor: opciones.opcionesMotor },
  )
  const simuladorLegado = crearSimuladorLaboratorio(
    { ...base, motor: 'legado' }, { duracionMaximaMs: duracion },
  )

  await cederTurno()
  if (opciones.cancelado?.()) return null
  opciones.alProgreso?.(0)

  for (let inicio = 0; inicio < totalPasos; inicio += pasosPorLote) {
    const fin = Math.min(totalPasos, inicio + pasosPorLote)
    for (let paso = inicio; paso < fin; paso++) {
      simuladorNuevo.avanzarSimulacion(PASO_SIMULACION_MS)
      simuladorLegado.avanzarSimulacion(PASO_SIMULACION_MS)
    }
    opciones.alProgreso?.(fin / totalPasos)
    if (fin < totalPasos) {
      await cederTurno()
      if (opciones.cancelado?.()) return null
    }
  }

  return construirComparacion(base, duracionMs, simuladorNuevo, simuladorLegado)
}

export const CONSTANTES_LABORATORIO = {
  LAT_LOCAL,
  LNG_LOCAL,
  PASO_SIMULACION_MS,
  DURACION_MAXIMA_SIMULADA_MS,
}
