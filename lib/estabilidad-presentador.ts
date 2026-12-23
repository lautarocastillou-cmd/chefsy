// Bloque 10C experimental: métricas de estabilidad y experiencia del presentador
// de ETA. Offline, sin red, sin producción.

import type { EstadoCliente, RangoMinutos, EstadoPresentadorEta } from './presentador-eta'
import { actualizarPresentadorEta } from './presentador-eta'
import {
  construirEventosEscenarioLlegada,
  construirEventosRecorrido,
  VARIANTES_PRESENTADOR,
  type EventoPresentador,
  type SecuenciaEventosPresentador,
  type VariantePresentador,
} from './presentador-secuencia'
import type { EscenarioLlegadaGenerado } from './escenarios-llegada'
import type { EvaluacionRecorridoValidacion } from './validacion-terreno'
import type { DatasetHistorial, RecorridoHistorial } from './historial-recorridos'
import { evaluarRecorridoValidacion } from './validacion-terreno'

export const BLOQUE_ESTABILIDAD_PRESENTADOR = '10C estabilidad y experiencia del presentador'
export const PASO_EVALUACION_ESTABILIDAD_MS = 1000

export type VerdadPresentador = {
  permitirLlegando: boolean
  permitirCercaniaConfirmada: boolean
  entregadoAdministrativoMs?: number | null
}

export type OpcionesEstabilidad = {
  pasoMs?: number
  verdad?: VerdadPresentador
  evaluacion?: EvaluacionRecorridoValidacion
  itinerarios?: readonly RecorridoHistorial[]
}

export type MetricasEstabilidad = {
  variante: VariantePresentador
  duracionMs: number
  cambiosEta: number
  cambiosEtaPorMinuto: number | null
  cambiosEstado: number
  cambiosEstadoPorMinuto: number | null
  incrementosBruscos: number
  mayorIncrementoMinutos: number
  tiempoEtaVisibleMs: number
  tiempoEtaVisiblePct: number | null
  tiempoEtaVencidaMs: number
  tiempoEtaVencidaVisibleMs: number
  tiempoEtaVencidaPct: number | null
  transicionesIncorrectasLlegada: number
  falsasConfirmacionesEntrega: number
  eventosSenalPerdida: number
  recuperacionesSenal: number
  recuperacionesSenalMs: number[]
  tiempoRecuperacionSenalMedianaMs: number | null
  tiempoRecuperacionSenalMaxMs: number | null
  estadoFinal: EstadoCliente
  mensajeFinal: string
  rangoFinal: RangoMinutos | null
}

export type ResultadoEstabilidad = {
  bloque: string
  pasoEvaluacionMs: number
  eventos: number
  variantes: Record<VariantePresentador, MetricasEstabilidad>
}

const redondear = (valor: number | null, decimales = 2): number | null =>
  valor === null || !Number.isFinite(valor) ? null : Number(valor.toFixed(decimales))

const mediana = (valores: number[]): number | null => {
  if (!valores.length) return null
  const ordenados = [...valores].sort((a, b) => a - b)
  const mitad = Math.floor(ordenados.length / 2)
  return ordenados.length % 2 === 1 ? ordenados[mitad] : (ordenados[mitad - 1] + ordenados[mitad]) / 2
}

const claveRango = (rango: RangoMinutos | null): string => rango ? rango.min + '-' + rango.max : 'null'

const VERDAD_PERMISIVA: VerdadPresentador = {
  permitirLlegando: true,
  permitirCercaniaConfirmada: true,
  entregadoAdministrativoMs: null,
}

export function verdadEscenarioLlegada(escenario: EscenarioLlegadaGenerado): VerdadPresentador {
  return {
    permitirLlegando: escenario.verdad.esperaConfirmacion && escenario.verdad.tEntradaRealMs !== null,
    permitirCercaniaConfirmada: escenario.verdad.esperaConfirmacion,
    entregadoAdministrativoMs: null,
  }
}

export function verdadRecorridoHistorial(evaluacion: EvaluacionRecorridoValidacion): VerdadPresentador {
  return {
    permitirLlegando: evaluacion.referencia.entradaRadioMs !== null,
    permitirCercaniaConfirmada: evaluacion.categoria === 'referencia-disponible',
    entregadoAdministrativoMs: evaluacion.entregaAdministrativa.disponible
      ? evaluacion.entregaAdministrativa.entregadoMs !== null
        ? evaluacion.entregaAdministrativa.entregadoMs - evaluacion.inicioMs
        : null
      : null,
  }
}

function construirTiempos(secuencia: SecuenciaEventosPresentador, pasoMs: number): number[] {
  const paso = Math.max(250, Math.floor(pasoMs))
  const duracion = Math.max(0, secuencia.duracionMs)
  const tiempos = new Set<number>([0, duracion])
  for (let t = paso; t < duracion; t += paso) tiempos.add(t)
  for (const evento of secuencia.eventos) {
    if (evento.tRelMs >= 0 && evento.tRelMs <= duracion) tiempos.add(evento.tRelMs)
  }
  return [...tiempos].sort((a, b) => a - b)
}

export function evaluarEstabilidadSecuencia(
  secuencia: SecuenciaEventosPresentador,
  opciones: OpcionesEstabilidad = {},
): ResultadoEstabilidad {
  const pasoMs = opciones.pasoMs ?? PASO_EVALUACION_ESTABILIDAD_MS
  const verdad = opciones.verdad ?? VERDAD_PERMISIVA
  const duracionMs = Math.max(0, secuencia.duracionMs)
  const inicioMs = secuencia.inicioMs ?? 0
  const tiempos = construirTiempos(secuencia, pasoMs)
  const eventos = secuencia.eventos
  const variantes = {} as Record<VariantePresentador, MetricasEstabilidad>

  for (const variante of VARIANTES_PRESENTADOR) {
    let estadoPresentador: EstadoPresentadorEta | null = null
    let prevEstado: EstadoCliente | null = null
    let prevRango: RangoMinutos | null = null
    let prevRangoClave: string | null = null
    let cambiosEta = 0
    let cambiosEstado = 0
    let incrementosBruscos = 0
    let mayorIncrementoMinutos = 0
    let tiempoVisibleMs = 0
    let tiempoVencidaMs = 0
    let tiempoVencidaVisibleMs = 0
    let transicionesIncorrectas = 0
    let falsasConfirmaciones = 0
    let eventosSenalPerdida = 0
    let inicioRecuperacion: number | null = null
    const recuperacionesMs: number[] = []
    let indiceEvento = -1
    let ultimoEvento: EventoPresentador | null = null
    let ultimaSalida = null as ReturnType<typeof actualizarPresentadorEta>['salida'] | null

    for (let i = 0; i < tiempos.length; i++) {
      const t = tiempos[i]
      while (indiceEvento + 1 < eventos.length && eventos[indiceEvento + 1].tRelMs <= t) {
        indiceEvento++
        ultimoEvento = eventos[indiceEvento]
        if (ultimoEvento.reiniciar) {
          estadoPresentador = null
          prevRango = null
          prevRangoClave = null
          inicioRecuperacion = null
        }
      }
      const intervaloEsperado = ultimoEvento?.intervaloEsperadoMs ?? secuencia.intervaloEsperadoMs
      const ultimaMuestraMs = ultimoEvento ? inicioMs + ultimoEvento.tRelMs : null
      const admin = Boolean(ultimoEvento?.entregadoAdministrativamente) ||
        (verdad.entregadoAdministrativoMs !== null && verdad.entregadoAdministrativoMs !== undefined &&
          t >= verdad.entregadoAdministrativoMs)
      const base = {
        ahoraMs: inicioMs + t,
        ultimaMuestraMs,
        intervaloEsperadoMs: intervaloEsperado,
        entregadoAdministrativamente: admin,
        estimacion: ultimoEvento?.estimacion ?? null,
      }
      const forzar = Boolean(ultimoEvento && (ultimoEvento.banderas.senal ||
        ultimoEvento.banderas.detencion || ultimoEvento.banderas.otroPedidoActivo))
      const entrada = variante === 'actual'
        ? base
        : variante === 'combinada'
          ? { ...base, forzarSinEta: forzar }
          : { ...base, forzarSinEta: forzar, exigirConfianzaAlta: true }
      const actualizado = actualizarPresentadorEta(entrada, estadoPresentador)
      estadoPresentador = actualizado.estado
      const salida = actualizado.salida
      ultimaSalida = salida

      if (salida.estado !== prevEstado) {
        if (prevEstado !== null) cambiosEstado++
        if (salida.estado === 'cercania-confirmada' && !verdad.permitirCercaniaConfirmada) {
          transicionesIncorrectas++
        }
        if (salida.estado === 'llegando' && !verdad.permitirLlegando) {
          transicionesIncorrectas++
        }
        if (salida.estado === 'entregado-administrativamente' && !admin) {
          falsasConfirmaciones++
        }
        if (salida.estado === 'senal-perdida') eventosSenalPerdida++
      }
      if (inicioRecuperacion !== null && salida.estado !== 'senal-perdida' && salida.estado !== 'senal-atrasada') {
        recuperacionesMs.push(t - inicioRecuperacion)
        inicioRecuperacion = null
      }
      if (salida.estado === 'senal-perdida' && prevEstado !== 'senal-perdida') {
        inicioRecuperacion = t
      }

      const clave = claveRango(salida.rangoMinutos)
      if (prevRango !== null && salida.rangoMinutos !== null && prevRangoClave !== null &&
          prevRangoClave !== 'null' && clave !== prevRangoClave) {
        cambiosEta++
        const delta = Math.max(
          salida.rangoMinutos.min - prevRango.min,
          salida.rangoMinutos.max - prevRango.max,
        )
        if (delta > mayorIncrementoMinutos) mayorIncrementoMinutos = delta
        if (delta > 2) incrementosBruscos++
      }
      if (prevRangoClave !== null && clave !== prevRangoClave && clave !== 'null' && prevRangoClave !== 'null') {
        // Los cambios de visibilidad se contabilizan en cambiosEstado.
      }
      prevRango = salida.rangoMinutos
      prevRangoClave = clave
      prevEstado = salida.estado

      const siguiente = i + 1 < tiempos.length ? tiempos[i + 1] : duracionMs
      const dt = Math.max(0, Math.min(duracionMs, siguiente) - t)
      if (salida.mostrarEta) tiempoVisibleMs += dt
      if (salida.etaVencida) tiempoVencidaMs += dt
      if (salida.etaVencida && salida.mostrarEta) tiempoVencidaVisibleMs += dt
      if (i === tiempos.length - 1) break
    }

    const minutos = duracionMs / 60_000
    variantes[variante] = {
      variante,
      duracionMs,
      cambiosEta,
      cambiosEtaPorMinuto: minutos > 0 ? redondear(cambiosEta / minutos, 2) : null,
      cambiosEstado,
      cambiosEstadoPorMinuto: minutos > 0 ? redondear(cambiosEstado / minutos, 2) : null,
      incrementosBruscos,
      mayorIncrementoMinutos: redondear(mayorIncrementoMinutos, 2) ?? 0,
      tiempoEtaVisibleMs: Math.round(tiempoVisibleMs),
      tiempoEtaVisiblePct: duracionMs > 0 ? redondear((tiempoVisibleMs / duracionMs) * 100, 2) : null,
      tiempoEtaVencidaMs: Math.round(tiempoVencidaMs),
      tiempoEtaVencidaVisibleMs: Math.round(tiempoVencidaVisibleMs),
      tiempoEtaVencidaPct: duracionMs > 0 ? redondear((tiempoVencidaMs / duracionMs) * 100, 2) : null,
      transicionesIncorrectasLlegada: transicionesIncorrectas,
      falsasConfirmacionesEntrega: falsasConfirmaciones,
      eventosSenalPerdida,
      recuperacionesSenal: recuperacionesMs.length,
      recuperacionesSenalMs: recuperacionesMs.map(ms => Math.round(ms)),
      tiempoRecuperacionSenalMedianaMs: redondear(mediana(recuperacionesMs), 0),
      tiempoRecuperacionSenalMaxMs: recuperacionesMs.length ? Math.round(Math.max(...recuperacionesMs)) : null,
      estadoFinal: ultimaSalida?.estado ?? 'sin-informacion',
      mensajeFinal: ultimaSalida?.mensaje ?? 'Sin datos suficientes para estimar.',
      rangoFinal: ultimaSalida?.rangoMinutos ?? null,
    }
  }
  return {
    bloque: BLOQUE_ESTABILIDAD_PRESENTADOR,
    pasoEvaluacionMs: pasoMs,
    eventos: secuencia.eventos.length,
    variantes,
  }
}

export function evaluarEstabilidadEscenarioLlegada(
  escenario: EscenarioLlegadaGenerado,
  opciones: OpcionesEstabilidad = {},
): ResultadoEstabilidad {
  return evaluarEstabilidadSecuencia(construirEventosEscenarioLlegada(escenario), {
    ...opciones,
    verdad: opciones.verdad ?? verdadEscenarioLlegada(escenario),
  })
}

export function evaluarEstabilidadRecorrido(
  recorrido: RecorridoHistorial,
  opciones: OpcionesEstabilidad = {},
): ResultadoEstabilidad {
  const evaluacion = opciones.evaluacion ?? evaluarRecorridoValidacion(recorrido)
  return evaluarEstabilidadSecuencia(construirEventosRecorrido(recorrido, {
    evaluacion, itinerarios: opciones.itinerarios,
  }), {
    ...opciones,
    verdad: opciones.verdad ?? verdadRecorridoHistorial(evaluacion),
  })
}

export type MetricasEstabilidadAgregadas = {
  recorridos: number
  duracionMs: number
  cambiosEta: number
  cambiosEtaPorMinuto: number | null
  cambiosEstado: number
  cambiosEstadoPorMinuto: number | null
  incrementosBruscos: number
  mayorIncrementoMinutos: number
  tiempoEtaVisibleMs: number
  tiempoEtaVisiblePct: number | null
  tiempoEtaVencidaMs: number
  tiempoEtaVencidaVisibleMs: number
  tiempoEtaVencidaPct: number | null
  transicionesIncorrectasLlegada: number
  falsasConfirmacionesEntrega: number
  eventosSenalPerdida: number
  recuperacionesSenal: number
  tiempoRecuperacionSenalMedianaMs: number | null
  tiempoRecuperacionSenalMaxMs: number | null
}

export function agregarMetricasEstabilidad(
  resultados: ResultadoEstabilidad[],
): Record<VariantePresentador, MetricasEstabilidadAgregadas> {
  const salida = {} as Record<VariantePresentador, MetricasEstabilidadAgregadas>
  for (const variante of VARIANTES_PRESENTADOR) {
    const lista = resultados.map(r => r.variantes[variante])
    const recuperaciones = lista.flatMap(m => m.recuperacionesSenalMs)
    const duracionMs = lista.reduce((n, m) => n + m.duracionMs, 0)
    const cambiosEta = lista.reduce((n, m) => n + m.cambiosEta, 0)
    const cambiosEstado = lista.reduce((n, m) => n + m.cambiosEstado, 0)
    const tiempoEtaVisibleMs = lista.reduce((n, m) => n + m.tiempoEtaVisibleMs, 0)
    const tiempoEtaVencidaMs = lista.reduce((n, m) => n + m.tiempoEtaVencidaMs, 0)
    const minutos = duracionMs / 60_000
    salida[variante] = {
      recorridos: lista.length,
      duracionMs,
      cambiosEta,
      cambiosEtaPorMinuto: minutos > 0 ? redondear(cambiosEta / minutos, 2) : null,
      cambiosEstado,
      cambiosEstadoPorMinuto: minutos > 0 ? redondear(cambiosEstado / minutos, 2) : null,
      incrementosBruscos: lista.reduce((n, m) => n + m.incrementosBruscos, 0),
      mayorIncrementoMinutos: lista.length ? Math.max(...lista.map(m => m.mayorIncrementoMinutos)) : 0,
      tiempoEtaVisibleMs,
      tiempoEtaVisiblePct: duracionMs > 0 ? redondear((tiempoEtaVisibleMs / duracionMs) * 100, 2) : null,
      tiempoEtaVencidaMs,
      tiempoEtaVencidaVisibleMs: lista.reduce((n, m) => n + m.tiempoEtaVencidaVisibleMs, 0),
      tiempoEtaVencidaPct: duracionMs > 0 ? redondear((tiempoEtaVencidaMs / duracionMs) * 100, 2) : null,
      transicionesIncorrectasLlegada: lista.reduce((n, m) => n + m.transicionesIncorrectasLlegada, 0),
      falsasConfirmacionesEntrega: lista.reduce((n, m) => n + m.falsasConfirmacionesEntrega, 0),
      eventosSenalPerdida: lista.reduce((n, m) => n + m.eventosSenalPerdida, 0),
      recuperacionesSenal: recuperaciones.length,
      tiempoRecuperacionSenalMedianaMs: redondear(mediana(recuperaciones), 0),
      tiempoRecuperacionSenalMaxMs: recuperaciones.length ? Math.round(Math.max(...recuperaciones)) : null,
    }
  }
  return salida
}

export function evaluarEstabilidadDataset(
  dataset: DatasetHistorial,
  opciones: Omit<OpcionesEstabilidad, 'evaluacion' | 'itinerarios'> = {},
): { bloque: string; evaluables: number; registros: { id: string; resultado: ResultadoEstabilidad }[]; agregado: Record<VariantePresentador, MetricasEstabilidadAgregadas> } {
  const registros: { id: string; resultado: ResultadoEstabilidad }[] = []
  for (const recorrido of dataset.recorridos) {
    if (!recorrido.destino) continue
    const evaluacion = evaluarRecorridoValidacion(recorrido)
    registros.push({
      id: recorrido.id,
      resultado: evaluarEstabilidadRecorrido(recorrido, {
        ...opciones, evaluacion, itinerarios: dataset.recorridos,
      }),
    })
  }
  return {
    bloque: BLOQUE_ESTABILIDAD_PRESENTADOR,
    evaluables: registros.length,
    registros,
    agregado: agregarMetricasEstabilidad(registros.map(r => r.resultado)),
  }
}
