import {
  distanciaMetros,
  resumirRecorrido,
  type DatasetHistorial,
  type RecorridoHistorial,
  type ResumenObservadoRecorrido,
} from './historial-recorridos'
import {
  simularMotorHistorial,
  type MotorHistorial,
} from './reproductor-historial'
import { resumirMotorRuta, type ResumenMotorRutaHistorial } from './analisis-historial'
import {
  compararMotoresLaboratorio,
  ejecutarSimulacionLaboratorio,
} from './laboratorio-gps'
import { crearReproductorGps, type OpcionesReproductorGps } from './trayecto-gps'

export type ClaveSegmentoCalibracion = string

export type GrupoCompartidoCalibracion = {
  id: string
  rutas: string[]
  representantes: string[]
  segmentosTotales: number
  segmentosUnicos: number
}

export type PerspectivaCalibracion = {
  recorridosPedido: RecorridoHistorial[]
  recorridosUnicos: RecorridoHistorial[]
  grupos: GrupoCompartidoCalibracion[]
  foldCalibracion: string[]
  foldValidacion: string[]
  totales: {
    posicionesPedido: number
    posicionesUnicas: number
    posicionesDuplicadas: number
    segmentosPedido: number
    segmentosUnicos: number
    segmentosDuplicados: number
    segundosCompartidosDuplicadosMs: number
    segmentosDuplicadosEnSeleccionUnica: number
  }
}

const claveMuestra = (m: { t: number; lat: number; lng: number }) =>
  m.t + '|' + m.lat + '|' + m.lng

const clavesSegmentos = (recorrido: RecorridoHistorial): ClaveSegmentoCalibracion[] => {
  const claves: ClaveSegmentoCalibracion[] = []
  for (let i = 1; i < recorrido.muestras.length; i++) {
    claves.push(claveMuestra(recorrido.muestras[i - 1]) + '>' + claveMuestra(recorrido.muestras[i]))
  }
  return claves
}

export function construirPerspectivaCalibracion(dataset: DatasetHistorial): PerspectivaCalibracion {
  const recorridos = dataset.recorridos
  const porId = new Map(recorridos.map(r => [r.id, r]))
  const segmentosPorRuta = new Map<string, ClaveSegmentoCalibracion[]>()
  const duracionSegmento = new Map<ClaveSegmentoCalibracion, number>()
  const rutasPorSegmento = new Map<ClaveSegmentoCalibracion, string[]>()
  const posiciones = new Set<string>()
  let posicionesPedido = 0
  let segmentosPedido = 0

  for (const r of recorridos) {
    posicionesPedido += r.muestras.length
    for (const m of r.muestras) posiciones.add(claveMuestra(m))
    const claves = clavesSegmentos(r)
    segmentosPorRuta.set(r.id, claves)
    segmentosPedido += claves.length
    for (let i = 0; i < claves.length; i++) {
      const clave = claves[i]
      const lista = rutasPorSegmento.get(clave)
      if (lista) lista.push(r.id)
      else rutasPorSegmento.set(clave, [r.id])
      duracionSegmento.set(clave, r.muestras[i + 1].t - r.muestras[i].t)
    }
  }

  const padre = new Map<string, string>()
  const encontrar = (x: string): string => {
    let actual = x
    while (padre.get(actual) !== actual) actual = padre.get(actual)!
    let cur = x
    while (padre.get(cur) !== actual) {
      const sig = padre.get(cur)!
      padre.set(cur, actual)
      cur = sig
    }
    return actual
  }
  const unir = (a: string, b: string) => {
    const ra = encontrar(a)
    const rb = encontrar(b)
    if (ra !== rb) padre.set(rb, ra)
  }
  for (const r of recorridos) padre.set(r.id, r.id)
  for (const rutas of rutasPorSegmento.values()) {
    const unicas = [...new Set(rutas)]
    for (let i = 1; i < unicas.length; i++) unir(unicas[0], unicas[i])
  }

  const componentes = new Map<string, string[]>()
  for (const r of recorridos) {
    const raiz = encontrar(r.id)
    const lista = componentes.get(raiz) ?? []
    lista.push(r.id)
    componentes.set(raiz, lista)
  }
  const ordenComponentes = [...componentes.values()].sort((a, b) => a[0].localeCompare(b[0]))

  const grupos: GrupoCompartidoCalibracion[] = []
  const seleccionados = new Set<string>()
  const foldCalibracion: string[] = []
  const foldValidacion: string[] = []
  for (let i = 0; i < ordenComponentes.length; i++) {
    const rutas = ordenComponentes[i]
    const unionSegmentos = new Set<string>()
    for (const id of rutas) for (const s of segmentosPorRuta.get(id) ?? []) unionSegmentos.add(s)
    const restantes = new Set(unionSegmentos)
    const representantes: string[] = []
    while (restantes.size > 0) {
      let mejor: string | null = null
      let mejorGanancia = -1
      let mejorTamano = -1
      for (const id of rutas) {
        if (representantes.includes(id)) continue
        const claves = segmentosPorRuta.get(id) ?? []
        const ganancia = claves.reduce((n, s) => n + (restantes.has(s) ? 1 : 0), 0)
        const tamano = porId.get(id)?.muestras.length ?? 0
        if (ganancia > mejorGanancia || (ganancia === mejorGanancia && tamano > mejorTamano)) {
          mejor = id
          mejorGanancia = ganancia
          mejorTamano = tamano
        }
      }
      if (!mejor) break
      representantes.push(mejor)
      for (const s of segmentosPorRuta.get(mejor) ?? []) restantes.delete(s)
    }
    for (const id of representantes) seleccionados.add(id)
    grupos.push({
      id: 'grupo-' + (i + 1),
      rutas: [...rutas],
      representantes,
      segmentosTotales: rutas.reduce((n, id) => n + (segmentosPorRuta.get(id)?.length ?? 0), 0),
      segmentosUnicos: unionSegmentos.size,
    })
    if (i % 2 === 0) foldCalibracion.push(...rutas)
    else foldValidacion.push(...rutas)
  }

  const segmentosUnicos = rutasPorSegmento.size
  const segmentosDuplicados = segmentosPedido - segmentosUnicos
  let segundosCompartidosDuplicadosMs = 0
  for (const [clave, rutas] of rutasPorSegmento.entries()) {
    const dueños = [...new Set(rutas)].length
    if (dueños > 1) segundosCompartidosDuplicadosMs += (duracionSegmento.get(clave) ?? 0) * (dueños - 1)
  }
  const recorridosUnicos = recorridos.filter(r => seleccionados.has(r.id))
  const segmentosSeleccionados = recorridosUnicos.reduce((n, r) => n + (segmentosPorRuta.get(r.id)?.length ?? 0), 0)

  return {
    recorridosPedido: recorridos,
    recorridosUnicos,
    grupos,
    foldCalibracion: recorridos.filter(r => foldCalibracion.includes(r.id)).map(r => r.id),
    foldValidacion: recorridos.filter(r => foldValidacion.includes(r.id)).map(r => r.id),
    totales: {
      posicionesPedido,
      posicionesUnicas: posiciones.size,
      posicionesDuplicadas: posicionesPedido - posiciones.size,
      segmentosPedido,
      segmentosUnicos,
      segmentosDuplicados,
      segundosCompartidosDuplicadosMs,
      segmentosDuplicadosEnSeleccionUnica: segmentosSeleccionados - segmentosUnicos,
    },
  }
}

export type ResumenRutaCalibracion = {
  id: string
  etiquetas: string[]
  duracionObservadaMs: number
  distanciaM: number
  observadas: ResumenObservadoRecorrido
  motor: ResumenMotorRutaHistorial
}

export type AgregadoCalibracionHistorial = {
  recorridos: number
  duracionObservadaMs: number
  distanciaM: number
  esperaMovimientoMs: number
  esperaInicialMs: number
  congelamientoColaMs: number
  latenciaPonderadaMs: number | null
  latenciaMedianaPorRecorridoMs: number | null
  atrasoPonderadoM: number | null
  atrasoMedianaPorRecorridoM: number | null
  antiguedadPonderadaMs: number | null
  antiguedadMedianaPorRecorridoMs: number | null
  resincronizaciones: number
  resincronizacionesPorKm: number
  correcciones: number
  correccionDistanciaMedianaM: number | null
  correccionDistanciaMaximaM: number | null
  correccionDistanciaTotalM: number
  mayorSaltoConResyncMedianaMps: number | null
  mayorSaltoConResyncMaxMps: number
  mayorSaltoSinResyncMedianaMps: number | null
  mayorSaltoSinResyncMaxMps: number
  velocidadVisualMaximaMps: number
  tiempoVaciadoMs: number
  distanciaPendienteCierreM: number
  distanciaPendienteFinalM: number
  muestrasRechazadas: number
  recorridosConMuestrasRechazadas: number
  vaciadosTruncados: number
  recorridosConLatenciaEstimada: number
  recorridosSinLatenciaEstimada: number
}

const percentil = (valores: number[], q: number): number | null => {
  if (!valores.length) return null
  const ordenados = [...valores].sort((a, b) => a - b)
  const i = (ordenados.length - 1) * q
  const lo = Math.floor(i)
  const hi = Math.ceil(i)
  return lo === hi ? ordenados[lo] : ordenados[lo] + (ordenados[hi] - ordenados[lo]) * (i - lo)
}
const mediana = (valores: number[]): number | null => percentil(valores, 0.5)
const suma = (valores: number[]) => valores.reduce((t, v) => t + v, 0)

export function evaluarRutasCalibracion(
  recorridos: RecorridoHistorial[],
  opcionesMotor: OpcionesReproductorGps,
  motor: MotorHistorial = 'actual',
): ResumenRutaCalibracion[] {
  return recorridos.map(recorrido => {
    const observadas = resumirRecorrido(recorrido.muestras)
    const metricas = simularMotorHistorial(
      recorrido.muestras,
      motor,
      motor === 'actual' ? { motor: opcionesMotor } : {},
    )
    return {
      id: recorrido.id,
      etiquetas: [...recorrido.etiquetas],
      duracionObservadaMs: observadas.duracionMs,
      distanciaM: observadas.distanciaM,
      observadas,
      motor: resumirMotorRuta(metricas),
    }
  })
}

export function agregarRutasCalibracion(rutas: ResumenRutaCalibracion[]): AgregadoCalibracionHistorial {
  const duracionTotal = suma(rutas.map(r => r.duracionObservadaMs))
  const distanciaTotal = suma(rutas.map(r => r.distanciaM))
  const km = distanciaTotal / 1000
  const latencias: { valor: number; peso: number }[] = []
  const atrasos: { valor: number; peso: number }[] = []
  const antiguedades: { valor: number; peso: number }[] = []
  const correccionesDistancias: number[] = []
  for (const r of rutas) {
    const m = r.motor
    const peso = Math.max(1, r.duracionObservadaMs)
    if (m.latenciaSimuladaMs !== null) latencias.push({ valor: m.latenciaSimuladaMs, peso })
    if (m.atrasoPromedioUltimaObservadaM !== null) atrasos.push({ valor: m.atrasoPromedioUltimaObservadaM, peso })
    if (m.antiguedadPromedioDatoMs !== null) antiguedades.push({ valor: m.antiguedadPromedioDatoMs, peso })
    correccionesDistancias.push(...m.distanciasCorreccionM)
  }
  const ponderado = (pares: { valor: number; peso: number }[]) => {
    if (!pares.length) return null
    const total = suma(pares.map(p => p.peso))
    return total > 0 ? suma(pares.map(p => p.valor * p.peso)) / total : null
  }
  const noResync = rutas.map(r => r.motor.mayorSaltoSinResyncMps)
  const conResync = rutas.map(r => r.motor.mayorSaltoConResyncMps)
  const resincronizaciones = suma(rutas.map(r => r.motor.resincronizaciones))
  return {
    recorridos: rutas.length,
    duracionObservadaMs: duracionTotal,
    distanciaM: distanciaTotal,
    esperaMovimientoMs: suma(rutas.map(r => r.motor.tiempoEsperandoDatosMs)),
    esperaInicialMs: suma(rutas.map(r => r.motor.tiempoEsperaInicialMs)),
    congelamientoColaMs: suma(rutas.map(r => r.motor.tiempoDetenidoConColaMs)),
    latenciaPonderadaMs: ponderado(latencias),
    latenciaMedianaPorRecorridoMs: mediana(latencias.map(l => l.valor)),
    atrasoPonderadoM: ponderado(atrasos),
    atrasoMedianaPorRecorridoM: mediana(atrasos.map(a => a.valor)),
    antiguedadPonderadaMs: ponderado(antiguedades),
    antiguedadMedianaPorRecorridoMs: mediana(antiguedades.map(a => a.valor)),
    resincronizaciones,
    resincronizacionesPorKm: km > 0 ? resincronizaciones / km : 0,
    correcciones: correccionesDistancias.length,
    correccionDistanciaMedianaM: mediana(correccionesDistancias),
    correccionDistanciaMaximaM: correccionesDistancias.length ? Math.max(...correccionesDistancias) : null,
    correccionDistanciaTotalM: suma(correccionesDistancias),
    mayorSaltoConResyncMedianaMps: mediana(conResync),
    mayorSaltoConResyncMaxMps: conResync.length ? Math.max(...conResync) : 0,
    mayorSaltoSinResyncMedianaMps: mediana(noResync),
    mayorSaltoSinResyncMaxMps: noResync.length ? Math.max(...noResync) : 0,
    velocidadVisualMaximaMps: Math.max(0, ...rutas.map(r => r.motor.velocidadVisualMaximaMps ?? 0)),
    tiempoVaciadoMs: suma(rutas.map(r => r.motor.tiempoVaciadoMs)),
    distanciaPendienteCierreM: suma(rutas.map(r => r.motor.distanciaPendienteCierreObservadoM)),
    distanciaPendienteFinalM: suma(rutas.map(r => r.motor.distanciaPendienteFinalM)),
    muestrasRechazadas: suma(rutas.map(r => r.motor.muestrasRechazadas)),
    recorridosConMuestrasRechazadas: rutas.filter(r => r.motor.muestrasRechazadas > 0).length,
    vaciadosTruncados: rutas.filter(r => r.motor.vaciadoTruncado).length,
    recorridosConLatenciaEstimada: latencias.length,
    recorridosSinLatenciaEstimada: rutas.length - latencias.length,
  }
}

export type EvaluacionCandidatoCalibracion = {
  nombre: string
  opciones: OpcionesReproductorGps
  motor: MotorHistorial
  porRuta: ResumenRutaCalibracion[]
  porPedido: AgregadoCalibracionHistorial
  segmentosUnicos: AgregadoCalibracionHistorial
  folds: {
    calibracion: { porPedido: AgregadoCalibracionHistorial; segmentosUnicos: AgregadoCalibracionHistorial }
    validacion: { porPedido: AgregadoCalibracionHistorial; segmentosUnicos: AgregadoCalibracionHistorial }
  }
  robustezGruposCompartidos: {
    grupoId: string
    rutas: string[]
    porPedido: AgregadoCalibracionHistorial
    segmentosUnicos: AgregadoCalibracionHistorial
  }[]
}

export function evaluarCandidatoCalibracion(
  perspectiva: PerspectivaCalibracion,
  opciones: OpcionesReproductorGps,
  nombre = 'candidato',
  motor: MotorHistorial = 'actual',
): EvaluacionCandidatoCalibracion {
  const porRuta = evaluarRutasCalibracion(perspectiva.recorridosPedido, opciones, motor)
  const unicosIds = new Set(perspectiva.recorridosUnicos.map(r => r.id))
  const porPedido = agregarRutasCalibracion(porRuta)
  const segmentosUnicos = agregarRutasCalibracion(porRuta.filter(r => unicosIds.has(r.id)))
  const evaluarSubconjunto = (ids: string[]) => {
    const set = new Set(ids)
    const rutas = porRuta.filter(r => set.has(r.id))
    return {
      porPedido: agregarRutasCalibracion(rutas),
      segmentosUnicos: agregarRutasCalibracion(rutas.filter(r => unicosIds.has(r.id))),
    }
  }
  const folds = {
    calibracion: evaluarSubconjunto(perspectiva.foldCalibracion),
    validacion: evaluarSubconjunto(perspectiva.foldValidacion),
  }
  const robustezGruposCompartidos = perspectiva.grupos
    .filter(g => g.rutas.length > 1)
    .map(g => {
      const excluidas = new Set(g.rutas)
      const rutas = porRuta.filter(r => !excluidas.has(r.id))
      return {
        grupoId: g.id,
        rutas: [...g.rutas],
        porPedido: agregarRutasCalibracion(rutas),
        segmentosUnicos: agregarRutasCalibracion(rutas.filter(r => unicosIds.has(r.id))),
      }
    })
  return {
    nombre,
    opciones,
    motor,
    porRuta,
    porPedido,
    segmentosUnicos,
    folds,
    robustezGruposCompartidos,
  }
}

export type ResultadoObjetivoCalibracion = {
  id: string
  descripcion: string
  ok: boolean
  valor: number | string | null
  objetivo: string
}

export const OBJETIVOS_CALIBRACION = {
  esperaMovimientoMs: 150_000,
  resincronizaciones: 2,
  congelamientoColaMs: 0,
  distanciaPendienteFinalM: 0.01,
  latenciaPonderadaMs: 13_200,
}

export function evaluarObjetivosHistoricos(
  candidato: EvaluacionCandidatoCalibracion,
  base: EvaluacionCandidatoCalibracion,
): ResultadoObjetivoCalibracion[] {
  const m = candidato.porPedido
  const b = base.porPedido
  const saltosSinAumentar =
    (m.mayorSaltoSinResyncMaxMps <= b.mayorSaltoSinResyncMaxMps + 0.01) &&
    (m.mayorSaltoSinResyncMedianaMps ?? Infinity) <= (b.mayorSaltoSinResyncMedianaMps ?? Infinity) + 0.01
  const latenciaOk = m.latenciaPonderadaMs !== null &&
    m.latenciaPonderadaMs <= OBJETIVOS_CALIBRACION.latenciaPonderadaMs
  return [
    {
      id: 'espera-movimiento',
      descripcion: 'Espera durante movimiento histórico',
      ok: m.esperaMovimientoMs <= OBJETIVOS_CALIBRACION.esperaMovimientoMs,
      valor: m.esperaMovimientoMs,
      objetivo: '<= ' + OBJETIVOS_CALIBRACION.esperaMovimientoMs + ' ms (base ' + b.esperaMovimientoMs + ')',
    },
    {
      id: 'resyncs',
      descripcion: 'Resincronizaciones históricas',
      ok: m.resincronizaciones <= OBJETIVOS_CALIBRACION.resincronizaciones,
      valor: m.resincronizaciones,
      objetivo: '<= ' + OBJETIVOS_CALIBRACION.resincronizaciones + ' (base ' + b.resincronizaciones + ')',
    },
    {
      id: 'congelamiento-cola',
      descripcion: 'Congelamiento con cola disponible',
      ok: m.congelamientoColaMs <= OBJETIVOS_CALIBRACION.congelamientoColaMs,
      valor: m.congelamientoColaMs,
      objetivo: '0 ms',
    },
    {
      id: 'pendiente-final',
      descripcion: 'Distancia pendiente después del vaciado',
      ok: m.distanciaPendienteFinalM <= OBJETIVOS_CALIBRACION.distanciaPendienteFinalM,
      valor: m.distanciaPendienteFinalM,
      objetivo: '0 m',
    },
    {
      id: 'latencia',
      descripcion: 'Latencia ponderada',
      ok: latenciaOk,
      valor: m.latenciaPonderadaMs,
      objetivo: '<= ' + OBJETIVOS_CALIBRACION.latenciaPonderadaMs + ' ms (base ' + (b.latenciaPonderadaMs === null ? 'N/D' : b.latenciaPonderadaMs.toFixed(2)) + ')',
    },
    {
      id: 'saltos-sin-resync',
      descripcion: 'Sin aumentar saltos no marcados',
      ok: saltosSinAumentar,
      valor: m.mayorSaltoSinResyncMaxMps.toFixed(2) + ' / ' + (m.mayorSaltoSinResyncMedianaMps ?? Number.NaN).toFixed(2) + ' m/s',
      objetivo: '<= base ' + b.mayorSaltoSinResyncMaxMps.toFixed(2) + ' / ' + (b.mayorSaltoSinResyncMedianaMps ?? Number.NaN).toFixed(2) + ' m/s',
    },
  ]
}

// ── Validación sintética ────────────────────────────────────────────────────

const FLAGS_LIMPIO = {
  semaforos: false, detencionProlongada: false, recuperacionSenal: false,
  correccionBrusca: false, desvio: false, fueraDeOrden: false, cambioCadete: false,
}
const FLAGS_ESTRES = {
  semaforos: true, detencionProlongada: true, recuperacionSenal: true,
  correccionBrusca: true, desvio: true, fueraDeOrden: true, cambioCadete: true,
}

export type MetricasSinteticasAgregadas = {
  combinaciones: number
  mismasMuestras: boolean
  calendarioIgual: boolean
  saltoVisualMaxMedioM: number
  saltoNoResyncMaxMedioM: number
  resincronizacionesMedias: number
  latenciaVisualMediaMs: number
  esperaDatosMediaMs: number
  congelamientoColaMediaMs: number
  vibracionDetencionMediaMs: number
  movimientoFicticioTotalMs: number
  desviacionTrayectoriaMediaM: number
  desviacionVelocidadMediaKmh: number
  variacionVelocidadMediaKmh: number
  procesamientoPromedioMsPaso: number
}

export type ResultadoMatrizSintetica = {
  limpio: MetricasSinteticasAgregadas
  estres: MetricasSinteticasAgregadas
}

export function evaluarMatrizSintetica(
  opcionesMotor: OpcionesReproductorGps,
  duracionMs = 90_000,
): ResultadoMatrizSintetica {
  const intervalos = [2500, 5000, 8000, 15_000]
  const jitters = [0, 1000, 3000, 5000]
  const perdidas = [0, 10, 30, 60]
  const cadetes = [1, 20]
  const evaluarEscenario = (flags: typeof FLAGS_LIMPIO): MetricasSinteticasAgregadas => {
    const claves = [
      'mayorSaltoVisualM', 'mayorSaltoNoResyncM', 'resincronizaciones', 'latenciaVisualMs',
      'tiempoDetenidoEsperandoDatosMs', 'tiempoDetenidoIncorrectoMs', 'vibracionDetencionMs',
      'movimientoFicticioMs', 'desviacionTrayectoriaM', 'desviacionVelocidadKmh',
      'variacionVelocidadKmh', 'procesamientoMotorPromedioMs',
    ] as const
    const sumas: Record<string, number> = Object.fromEntries(claves.map(k => [k, 0]))
    let combinaciones = 0
    let mismasMuestras = true
    let calendarioIgual = true
    for (const intervaloGpsMs of intervalos) {
      for (const jitterRedMs of jitters) {
        for (const perdidaPaquetesPct of perdidas) {
          for (const nCadetes of cadetes) {
            const comp = compararMotoresLaboratorio({
              ...flags,
              intervaloGpsMs, jitterRedMs, perdidaPaquetesPct, cadetes: nCadetes,
              velocidadKmh: 40, semilla: 20261220,
            }, duracionMs, { opcionesMotor })
            if (!comp.mismasMuestras) mismasMuestras = false
            if (!comp.calendarioIgual) calendarioIgual = false
            combinaciones++
            for (const k of claves) sumas[k] += Number((comp.nuevo as unknown as Record<string, number>)[k] ?? 0)
          }
        }
      }
    }
    const prom = (k: string) => combinaciones > 0 ? sumas[k] / combinaciones : 0
    return {
      combinaciones,
      mismasMuestras,
      calendarioIgual,
      saltoVisualMaxMedioM: prom('mayorSaltoVisualM'),
      saltoNoResyncMaxMedioM: prom('mayorSaltoNoResyncM'),
      resincronizacionesMedias: prom('resincronizaciones'),
      latenciaVisualMediaMs: prom('latenciaVisualMs'),
      esperaDatosMediaMs: prom('tiempoDetenidoEsperandoDatosMs'),
      congelamientoColaMediaMs: prom('tiempoDetenidoIncorrectoMs'),
      vibracionDetencionMediaMs: prom('vibracionDetencionMs'),
      movimientoFicticioTotalMs: prom('movimientoFicticioMs'),
      desviacionTrayectoriaMediaM: prom('desviacionTrayectoriaM'),
      desviacionVelocidadMediaKmh: prom('desviacionVelocidadKmh'),
      variacionVelocidadMediaKmh: prom('variacionVelocidadKmh'),
      procesamientoPromedioMsPaso: prom('procesamientoMotorPromedioMs'),
    }
  }
  return {
    limpio: evaluarEscenario(FLAGS_LIMPIO),
    estres: evaluarEscenario(FLAGS_ESTRES),
  }
}

export type ResultadoBaselineSintetico = {
  intervalos: {
    intervaloGpsMs: number
    mayorSaltoM: number
    latenciaMs: number
    resincronizaciones: number
    tiempoDetenidoIncorrectoMs: number
    movimientoFicticioMs: number
  }[]
  cumpleReferencia: boolean
  maxDeltaLatenciaMs: number
  maxDeltaSaltoM: number
}

export function evaluarBaselineSintetico(opcionesMotor: OpcionesReproductorGps): ResultadoBaselineSintetico {
  const esperado = [
    { intervaloGpsMs: 2500, salto: 0.22, latenciaMs: 2740 },
    { intervaloGpsMs: 5000, salto: 0.26, latenciaMs: 5130 },
    { intervaloGpsMs: 8000, salto: 0.26, latenciaMs: 7910 },
    { intervaloGpsMs: 15_000, salto: 0.26, latenciaMs: 14_130 },
  ]
  const intervalos = esperado.map(e => {
    const r = ejecutarSimulacionLaboratorio({
      cadetes: 1, velocidadKmh: 40, intervaloGpsMs: e.intervaloGpsMs,
      jitterRedMs: 0, perdidaPaquetesPct: 0, semilla: 20261220,
      ...FLAGS_LIMPIO,
    }, 90_000, { opcionesMotor })
    const m = r.metricas
    return {
      intervaloGpsMs: e.intervaloGpsMs,
      mayorSaltoM: m.mayorSaltoVisualM,
      latenciaMs: m.latenciaVisualMs,
      resincronizaciones: m.resincronizaciones,
      tiempoDetenidoIncorrectoMs: m.tiempoDetenidoIncorrectoMs,
      movimientoFicticioMs: m.movimientoFicticioMs,
    }
  })
  const maxDeltaLatenciaMs = Math.max(...intervalos.map((v, i) => Math.abs(v.latenciaMs - esperado[i].latenciaMs)))
  const maxDeltaSaltoM = Math.max(...intervalos.map((v, i) => Math.abs(v.mayorSaltoM - esperado[i].salto)))
  const cumpleReferencia = maxDeltaLatenciaMs <= 20 && maxDeltaSaltoM <= 0.02 &&
    intervalos.every(v => v.resincronizaciones === 0 && v.movimientoFicticioMs === 0)
  return { intervalos, cumpleReferencia, maxDeltaLatenciaMs, maxDeltaSaltoM }
}

export type ResultadoIntegridadCalibracion = { nombre: string; ok: boolean }

export function verificarIntegridadSintetica(opcionesMotor: OpcionesReproductorGps): ResultadoIntegridadCalibracion[] {
  const latBase = -28.46
  const lngBase = -65.79
  const p = (n: number): [number, number] => [latBase + n / 111_320, lngBase]
  const resultados: ResultadoIntegridadCalibracion[] = []
  {
    const g = crearReproductorGps(p(0), 1000, 0, opcionesMotor)
    const r1 = g.agregar(p(1000), 5000, 5000)
    const r2 = g.agregar(p(1000), 5000, 5016)
    resultados.push({ nombre: 'duplicado-mismo-timestamp', ok: !r1 && !r2 && g.metricas().resincronizaciones === 0 && !g.pendiente() })
  }
  {
    const g = crearReproductorGps(p(0), 1000, 0, opcionesMotor)
    g.agregar(p(1000), 5000, 5000)
    const r = g.agregar(p(1001), 4000, 6000)
    resultados.push({ nombre: 'timestamp-anterior', ok: !r && g.metricas().resincronizaciones === 0 && !g.pendiente() })
  }
  {
    const g = crearReproductorGps(p(0), 1000, 0, opcionesMotor)
    g.agregar(p(1000), 5000, 5000)
    g.agregar(p(0), 10_000, 10_000)
    const r = g.agregar(p(1000), 15_000, 15_000)
    resultados.push({ nombre: 'latido-invalida-sospecha', ok: !r && g.metricas().resincronizaciones === 0 && !g.pendiente() })
  }
  {
    const g = crearReproductorGps(p(0), 1000, 0, opcionesMotor)
    g.agregar(p(50), 5000, 5000)
    for (let t = 5016; t <= 10_000; t += 16) g.avanzar(t)
    const a = g.agregar(p(300), 30_000, 30_000)
    const b = g.agregar(p(350), 35_000, 30_001)
    const resync = g.avanzar(30_016)
    let final = resync
    for (let t = 30_032; t <= 60_000; t += 16) {
      const paso = g.avanzar(t)
      if (!paso) break
      final = paso
      if (paso.final) break
    }
    resultados.push({
      nombre: 'cola-preservada-resync',
      ok: a && b && Boolean(resync?.resincronizado) && !resync?.final && final?.final === true &&
        distanciaMetros({ lat: final.punto[0], lng: final.punto[1] }, { lat: p(350)[0], lng: p(350)[1] }) < 0.5,
    })
  }
  {
    const g = crearReproductorGps(p(0), 1000, 0, opcionesMotor)
    g.agregar(p(50), 5000, 5000)
    for (let t = 5016; t <= 10_000; t += 16) g.avanzar(t)
    g.agregar(p(300), 30_000, 30_000)
    g.agregar(p(350), 35_000, 30_001)
    const oculto = g.avanzar(30_016, true)
    resultados.push({
      nombre: 'pestana-oculta-ultima-posicion',
      ok: Boolean(oculto?.final) && Boolean(oculto?.resincronizado) &&
        distanciaMetros({ lat: oculto!.punto[0], lng: oculto!.punto[1] }, { lat: p(350)[0], lng: p(350)[1] }) < 0.5,
    })
  }
  {
    // 6F.4: ráfaga de muestras antes de que empiece el vaciado; no retrocede
    // y termina exactamente en la última muestra aceptada.
    const g = crearReproductorGps(p(0), 1000, 0, opcionesMotor)
    let todasAceptadas = true
    for (let i = 1; i <= 6; i++) {
      if (!g.agregar(p(i * 50), 1000 + i * 5000, 5000 + i, [], 0, { intervalo: 5000 })) {
        todasAceptadas = false
      }
    }
    let anterior = p(0)[0]
    let finalRafaga: { punto: [number, number]; final: boolean } | null = null
    for (let t = 5016; t <= 45_000; t += 16) {
      const paso = g.avanzar(t)
      if (!paso) break
      if (paso.punto[0] < anterior - 1e-9) todasAceptadas = false
      anterior = paso.punto[0]
      finalRafaga = paso
      if (paso.final) break
    }
    resultados.push({
      nombre: 'rafaga-conserva-ultima-sin-retroceder',
      ok: todasAceptadas && Boolean(finalRafaga?.final) && !g.pendiente() &&
        distanciaMetros(
          { lat: finalRafaga!.punto[0], lng: finalRafaga!.punto[1] },
          { lat: p(300)[0], lng: p(300)[1] },
        ) < 0.05,
    })
  }
  {
    // 6F.4: duplicados y timestamps atrasados no confirman saltos ni duplican
    // la cola; con resync y cola simultánea prevalece la última muestra válida.
    const g = crearReproductorGps(p(0), 1000, 0, opcionesMotor)
    g.agregar(p(50), 5000, 5000)
    for (let t = 5016; t <= 10_000; t += 16) g.avanzar(t)
    const resyncAceptado = g.agregar(p(300), 30_000, 30_000)
    const siguienteAceptado = g.agregar(p(350), 35_000, 30_001)
    const duplicadoRechazado = g.agregar(p(350), 35_000, 30_002) === false
    const posteriorAceptado = g.agregar(p(400), 40_000, 30_003)
    const atrasadoRechazado = g.agregar(p(380), 39_000, 30_004) === false
    const resync = g.avanzar(30_016)
    let ultimo = resync?.punto ?? p(0)
    let finalCola = resync
    let monotona = true
    for (let t = 30_032; t <= 60_000; t += 16) {
      const paso = g.avanzar(t)
      if (!paso) break
      if (paso.punto[0] < ultimo[0] - 1e-9 || paso.punto[1] < ultimo[1] - 1e-9) monotona = false
      ultimo = paso.punto
      finalCola = paso
      if (paso.final) break
    }
    resultados.push({
      nombre: 'duplicados-y-atrasos-no-duplican-cola',
      ok: resyncAceptado && siguienteAceptado && duplicadoRechazado && posteriorAceptado &&
        atrasadoRechazado && Boolean(resync?.resincronizado) && !resync?.final &&
        Boolean(finalCola?.final) && monotona &&
        distanciaMetros(
          { lat: finalCola!.punto[0], lng: finalCola!.punto[1] },
          { lat: p(400)[0], lng: p(400)[1] },
        ) < 0.5,
    })
  }
  return resultados
}

export type ResultadoCadenciaSintetica = {
  intervalos: { intervaloGpsMs: number; esperaDatosMs: number; latenciaMs: number; saltoNoResyncM: number; procesamientoMsPaso: number }[]
}

export function evaluarCadenciasSinteticas(opcionesMotor: OpcionesReproductorGps): ResultadoCadenciaSintetica {
  const intervalos = [3000, 10_000, 12_000].map(intervaloGpsMs => {
    const r = ejecutarSimulacionLaboratorio({
      cadetes: 5, intervaloGpsMs, jitterRedMs: 1200, perdidaPaquetesPct: 10,
      velocidadKmh: 40, semilla: 20261220, ...FLAGS_ESTRES,
    }, 60_000, { opcionesMotor })
    const m = r.metricas
    return {
      intervaloGpsMs,
      esperaDatosMs: m.tiempoDetenidoEsperandoDatosMs,
      latenciaMs: m.latenciaVisualMs,
      saltoNoResyncM: m.mayorSaltoNoResyncM,
      procesamientoMsPaso: m.procesamientoMotorPromedioMs,
    }
  })
  return { intervalos }
}

// ── Señal adversa y selección reproducible de cierre 7D ────────────────────

export type ConfiguracionSenalAdversa = {
  semillas?: number[]
  intervalosGpsMs?: number[]
  duracionMs?: number
  velocidadKmh?: number
  jitterRedMs?: number
  perdidaPaquetesPct?: number
}

export const SENAL_ADVERSA_DEFECTO = {
  semillas: [10, 11, 12, 13, 14, 15],
  intervalosGpsMs: [2500, 5000, 8000],
  duracionMs: 90_000,
  velocidadKmh: 40,
  jitterRedMs: 3000,
  perdidaPaquetesPct: 30,
} as const

export type ResultadoSenalAdversaIntervalo = {
  intervaloGpsMs: number
  esperaDatosMediaMs: number
  latenciaMediaMs: number
  resincronizacionesMedias: number
  movimientoFicticioMedioMs: number
}

export type ResultadoSenalAdversa = {
  semillas: number[]
  duracionMs: number
  intervalos: ResultadoSenalAdversaIntervalo[]
  esperaDatosMediaGlobalMs: number
  latenciaMediaGlobalMs: number
  resincronizacionesMediaGlobal: number
  movimientoFicticioMedioGlobalMs: number
}

export function evaluarSenalAdversa(
  opcionesMotor: OpcionesReproductorGps,
  configuracion: ConfiguracionSenalAdversa = {},
): ResultadoSenalAdversa {
  const semillas = configuracion.semillas ?? [...SENAL_ADVERSA_DEFECTO.semillas]
  const intervalosGpsMs = configuracion.intervalosGpsMs ?? [...SENAL_ADVERSA_DEFECTO.intervalosGpsMs]
  const duracionMs = configuracion.duracionMs ?? SENAL_ADVERSA_DEFECTO.duracionMs
  const velocidadKmh = configuracion.velocidadKmh ?? SENAL_ADVERSA_DEFECTO.velocidadKmh
  const jitterRedMs = configuracion.jitterRedMs ?? SENAL_ADVERSA_DEFECTO.jitterRedMs
  const perdidaPaquetesPct = configuracion.perdidaPaquetesPct ??
    SENAL_ADVERSA_DEFECTO.perdidaPaquetesPct
  const avg = (valores: number[]) =>
    valores.length ? valores.reduce((total, valor) => total + valor, 0) / valores.length : 0

  const intervalos: ResultadoSenalAdversaIntervalo[] = intervalosGpsMs.map(intervaloGpsMs => {
    const esperas: number[] = []
    const latencias: number[] = []
    const resincronizaciones: number[] = []
    const ficticios: number[] = []
    for (const semilla of semillas) {
      const resultado = ejecutarSimulacionLaboratorio({
        cadetes: 1,
        velocidadKmh,
        intervaloGpsMs,
        jitterRedMs,
        perdidaPaquetesPct,
        semilla,
        ...FLAGS_LIMPIO,
      }, duracionMs, { opcionesMotor })
      const m = resultado.metricas
      esperas.push(m.tiempoDetenidoEsperandoDatosMs)
      latencias.push(m.latenciaVisualMs)
      resincronizaciones.push(m.resincronizaciones)
      ficticios.push(m.movimientoFicticioMs)
    }
    return {
      intervaloGpsMs,
      esperaDatosMediaMs: avg(esperas),
      latenciaMediaMs: avg(latencias),
      resincronizacionesMedias: avg(resincronizaciones),
      movimientoFicticioMedioMs: avg(ficticios),
    }
  })

  return {
    semillas: [...semillas],
    duracionMs,
    intervalos,
    esperaDatosMediaGlobalMs: avg(intervalos.map(i => i.esperaDatosMediaMs)),
    latenciaMediaGlobalMs: avg(intervalos.map(i => i.latenciaMediaMs)),
    resincronizacionesMediaGlobal: avg(intervalos.map(i => i.resincronizacionesMedias)),
    movimientoFicticioMedioGlobalMs: avg(intervalos.map(i => i.movimientoFicticioMedioMs)),
  }
}

export const CRITERIOS_SELECCION_CIERRE_7D = {
  incrementoLatenciaHistoricaMaxMs: 250,
  regresionEsperaAdversaMaxPct: 15,
} as const

export type VarianteCierre7D = {
  id: string
  opciones: OpcionesReproductorGps
  esperaMovimientoMs: number
  latenciaPonderadaMs: number | null
  resincronizaciones: number
  objetivosCumplidos: number
  objetivosTotal: number
  baselineOk: boolean
  integridadOk: boolean
  matrizOk: boolean
  regresionesCriticas: string[]
  senalAdversaEsperaGlobalMs: number
}

export type MotivoSeleccionCierre7D = {
  id: string
  elegible: boolean
  razones: string[]
}

export type ResultadoSeleccionCierre7D = {
  id: string | null
  criterios: typeof CRITERIOS_SELECCION_CIERRE_7D
  motivos: MotivoSeleccionCierre7D[]
}

/**
 * Selección reproducible de cierre: no depende del ID de la variante. Primero
 * exige objetivos históricos, baseline sin ruido, integridad 6F/6F.5 y matriz
 * sin regresiones críticas; después acota el incremento de latencia histórica
 * y la regresión media de espera ante señal adversa. Entre elegibles prioriza
 * menor espera adversa, luego menor latencia histórica y luego menor espera.
 */
export function seleccionarPerfilCalibrado(
  referencia: {
    latenciaPonderadaMs: number | null
    senalAdversaEsperaGlobalMs: number
  },
  variantes: VarianteCierre7D[],
): ResultadoSeleccionCierre7D {
  const motivos: MotivoSeleccionCierre7D[] = []
  const elegibles: VarianteCierre7D[] = []

  for (const variante of variantes) {
    const razones: string[] = []
    if (variante.objetivosCumplidos !== variante.objetivosTotal) {
      razones.push('no cumple todos los objetivos históricos (' +
        variante.objetivosCumplidos + '/' + variante.objetivosTotal + ')')
    }
    if (!variante.baselineOk) razones.push('baseline sintético sin ruido alterado')
    if (!variante.integridadOk) razones.push('falla integridad sintética 6F/6F.5')
    if (!variante.matrizOk) razones.push('matriz sintética con regresión crítica o sin evaluar')
    if (variante.regresionesCriticas.length) {
      razones.push('regresiones críticas: ' + variante.regresionesCriticas.join('; '))
    }
    const latenciaBase = referencia.latenciaPonderadaMs
    if (variante.latenciaPonderadaMs === null || latenciaBase === null) {
      razones.push('latencia histórica N/D')
    } else {
      const incremento = variante.latenciaPonderadaMs - latenciaBase
      if (incremento > CRITERIOS_SELECCION_CIERRE_7D.incrementoLatenciaHistoricaMaxMs) {
        razones.push('incremento de latencia histórica +' + incremento.toFixed(0) +
          ' ms supera presupuesto de ' +
          CRITERIOS_SELECCION_CIERRE_7D.incrementoLatenciaHistoricaMaxMs + ' ms')
      }
    }
    const esperaAdversaBase = referencia.senalAdversaEsperaGlobalMs
    if (esperaAdversaBase <= 0) {
      razones.push('referencia de espera adversa inválida')
    } else {
      const regresionPct = (variante.senalAdversaEsperaGlobalMs / esperaAdversaBase - 1) * 100
      if (regresionPct > CRITERIOS_SELECCION_CIERRE_7D.regresionEsperaAdversaMaxPct) {
        razones.push('regresión media de espera ante señal adversa +' +
          regresionPct.toFixed(1) + '% supera ' +
          CRITERIOS_SELECCION_CIERRE_7D.regresionEsperaAdversaMaxPct + '%')
      }
    }
    const elegible = razones.length === 0
    motivos.push({ id: variante.id, elegible, razones })
    if (elegible) elegibles.push(variante)
  }

  if (!elegibles.length) return { id: null, criterios: CRITERIOS_SELECCION_CIERRE_7D, motivos }
  elegibles.sort((a, b) =>
    a.senalAdversaEsperaGlobalMs - b.senalAdversaEsperaGlobalMs ||
    (a.latenciaPonderadaMs ?? Infinity) - (b.latenciaPonderadaMs ?? Infinity) ||
    a.esperaMovimientoMs - b.esperaMovimientoMs ||
    a.id.localeCompare(b.id),
  )
  return { id: elegibles[0].id, criterios: CRITERIOS_SELECCION_CIERRE_7D, motivos }
}
