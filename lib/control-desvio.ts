// Coordinación entre el detector de desvíos, el recuperador de rutas de 11A
// y el presupuesto de recálculos. Sin React, mapas ni red propia: reutiliza
// la única instancia de RecuperadorRuta del tramo.

import {
  crearDetectorDesvio,
  type DetectorDesvio,
  type EntradaDeteccionDesvio,
  type IdentidadDeteccion,
  type MotivoBloqueoDesvio,
  type ParametrosDeteccionDesvio,
  type SalidaDeteccionDesvio,
} from './deteccion-desvio'
import type { RecuperadorRuta } from './reintento-rutas'

// El calculo de ruta y sus reintentos deben leer el mismo GPS que el detector.
// Una instantanea administrativa nunca reemplaza al punto vivo mas reciente.
export type OrigenRutaGps = { latitud: number; longitud: number; t: number }
export function actualizarOrigenRuta(
  origenes: Record<string, OrigenRutaGps>, id: string, latitud: number, longitud: number, t: number,
): OrigenRutaGps {
  const previo = origenes[id]
  if (previo && previo.t > 0 && !(t > previo.t)) return previo
  return (origenes[id] = { latitud, longitud, t })
}

export const CONFIG_CONTROL_DESVIO = {
  cooldownConfiableMs: 9000,
  cooldownMedioMs: 13000,
  cooldownInciertoMs: 18000,
  factorFalloCooldown: 0.35,
  maxCooldownFalloMs: 30000,
  ventanaPresupuestoMs: 60000,
  maxSolicitudesDesvioPorVentana: 5,
} as const

export type ParametrosControlDesvio = Partial<Record<keyof typeof CONFIG_CONTROL_DESVIO, number>>

export type MotivoBloqueoControl =
  | MotivoBloqueoDesvio
  | 'solicitud-en-vuelo'
  | 'backoff-programado'
  | 'retry-after'
  | 'cooldown'
  | 'presupuesto-temporal'
  | 'sin-disponibilidad'

export type ResultadoControlDesvio = Omit<SalidaDeteccionDesvio, 'motivoBloqueo'> & {
  solicitudIniciada: boolean
  motivoBloqueo: MotivoBloqueoControl
  cooldownMs: number | null
  proximoPermitidoMs: number | null
}

export type ConfiguracionControlDesvio = {
  recuperador: RecuperadorRuta
  identidad?: IdentidadDeteccion
  parametrosDetector?: ParametrosDeteccionDesvio
  parametrosControl?: ParametrosControlDesvio
  ahora?: () => number
}

function fusionarControl(parametros?: ParametrosControlDesvio) {
  return { ...CONFIG_CONTROL_DESVIO, ...(parametros ?? {}) } as Required<ParametrosControlDesvio>
}

export function crearControlDesvio(configuracion: ConfiguracionControlDesvio) {
  const config = fusionarControl(configuracion.parametrosControl)
  const ahoraDefecto = configuracion.ahora ?? (() => performance.now())
  const detector: DetectorDesvio = crearDetectorDesvio({
    parametros: configuracion.parametrosDetector,
  })

  detector.reiniciar(configuracion.identidad)
  let activo = true
  let geometriaDesviada: EntradaDeteccionDesvio['geometria'] = null
  let ultimaSolicitudMs: number | null = null
  let ultimaSolicitudMotivo: 'inicial' | 'cambio-destino' | 'desvio' | null = null
  let ultimasSolicitudesDesvio: number[] = []
  let solicitudesDesvioTotales = 0
  let ultimaSalida: ResultadoControlDesvio | null = null

  const podarVentana = (ahoraMs: number) => {
    const limite = ahoraMs - config.ventanaPresupuestoMs
    ultimasSolicitudesDesvio = ultimasSolicitudesDesvio.filter(t => t > limite)
  }

  const cooldownPara = (
    salida: SalidaDeteccionDesvio,
    intentosFallidos: number,
  ) => {
    const base = salida.calidadPrecision === 'confiable' && salida.movimiento === 'moviendose'
      ? config.cooldownConfiableMs
      : salida.calidadPrecision === 'media'
        ? config.cooldownMedioMs
        : config.cooldownInciertoMs
    if (intentosFallidos <= 0) return base
    return Math.min(
      config.maxCooldownFalloMs,
      Math.round(base * (1 + Math.min(2, intentosFallidos) * config.factorFalloCooldown)),
    )
  }

  async function solicitarInicial() {
    if (!activo) return
    const ahoraMs = ahoraDefecto()
    ultimaSolicitudMs = ahoraMs
    ultimaSolicitudMotivo = 'inicial'
    await configuracion.recuperador.solicitar()
  }

  async function solicitarCambioDestino() {
    if (!activo) return
    const ahoraMs = ahoraDefecto()
    ultimaSolicitudMs = ahoraMs
    ultimaSolicitudMotivo = 'cambio-destino'
    await configuracion.recuperador.solicitar()
  }

  function procesarMuestra(entrada: EntradaDeteccionDesvio): ResultadoControlDesvio {
    if (!activo) {
      const salida = detector.evaluar(entrada)
      return {
        ...salida,
        motivoBloqueo: 'sin-disponibilidad',
        solicitudIniciada: false,
        cooldownMs: null,
        proximoPermitidoMs: null,
      }
    }
    const ahoraMs = typeof entrada.recibidoEn === 'number' && Number.isFinite(entrada.recibidoEn)
      ? entrada.recibidoEn
      : ahoraDefecto()

    const detectorSalida = detector.evaluar(entrada)
    const descartada = detectorSalida.motivo === 'muestra-duplicada' || detectorSalida.motivo === 'muestra-atrasada'
    if (descartada && ultimaSalida) {
      return { ...ultimaSalida, debeRecalcular: false, solicitudIniciada: false,
        motivo: detectorSalida.motivo, motivoBloqueo: detectorSalida.motivoBloqueo }
    }
    if (geometriaDesviada !== entrada.geometria) geometriaDesviada = null
    if (detectorSalida.estado === 'desvio-confirmado') geometriaDesviada = entrada.geometria
    // Una pausa o una lectura imprecisa puede interponerse antes del regreso.
    if (geometriaDesviada && detectorSalida.estado === 'sobre-ruta' && detectorSalida.distanciaLateralM !== null) {
      detectorSalida.estado = 'reincorporado'
      detectorSalida.motivo = 'reincorporado'
    }
    let motivoBloqueo: MotivoBloqueoControl = detectorSalida.motivoBloqueo
    let solicitudIniciada = false
    let cooldownMs: number | null = null
    let proximoPermitidoMs: number | null = null

    // Al volver a la ruta no disparar primero una recuperacion por NoRoute.
    if (!descartada && detectorSalida.estado !== 'reincorporado') configuracion.recuperador.revisarOrigen()
    if (detectorSalida.estado === 'reincorporado') {
      // Si había un recálculo en vuelo o un reintento programado, la vuelta a
      // la ruta válida lo descarta para que una respuesta tardía no la pise.
      geometriaDesviada = null
      configuracion.recuperador.invalidar(true)
      motivoBloqueo = 'reincorporado'
    } else if (detectorSalida.debeRecalcular) {
      const diagnostico = configuracion.recuperador.diagnostico()
      cooldownMs = cooldownPara(detectorSalida, diagnostico.intentosFallidos)
      podarVentana(ahoraMs)

      if (diagnostico.enVuelo) {
        motivoBloqueo = 'solicitud-en-vuelo'
      } else if (diagnostico.bloqueadoHasta > ahoraMs) {
        motivoBloqueo = 'retry-after'
        proximoPermitidoMs = diagnostico.bloqueadoHasta
      } else if (diagnostico.programado) {
        motivoBloqueo = 'backoff-programado'
      } else if (ultimaSolicitudMs !== null && ahoraMs - ultimaSolicitudMs < cooldownMs) {
        motivoBloqueo = 'cooldown'
        proximoPermitidoMs = ultimaSolicitudMs + cooldownMs
      } else if (ultimasSolicitudesDesvio.length >= config.maxSolicitudesDesvioPorVentana) {
        motivoBloqueo = 'presupuesto-temporal'
        proximoPermitidoMs = ultimasSolicitudesDesvio[0] + config.ventanaPresupuestoMs
      } else {
        const promesa = configuracion.recuperador.solicitar()
        const despues = configuracion.recuperador.diagnostico()
        if (despues.enVuelo && !diagnostico.enVuelo) {
          solicitudIniciada = true
          ultimaSolicitudMs = ahoraMs
          ultimaSolicitudMotivo = 'desvio'
          ultimasSolicitudesDesvio.push(ahoraMs)
          solicitudesDesvioTotales++
          motivoBloqueo = null
        } else {
          motivoBloqueo = 'sin-disponibilidad'
        }
        void promesa.catch(() => {})
      }
    }

    const resultado: ResultadoControlDesvio = {
      ...detectorSalida,
      motivoBloqueo,
      solicitudIniciada,
      cooldownMs,
      proximoPermitidoMs,
    }
    ultimaSalida = resultado
    return resultado
  }

  function reiniciarTramo(identidad?: IdentidadDeteccion) {
    geometriaDesviada = null
    detector.reiniciar(identidad)
    ultimasSolicitudesDesvio = []
    ultimaSolicitudMs = null
    ultimaSolicitudMotivo = null
    solicitudesDesvioTotales = 0
    ultimaSalida = null
  }

  function detener() {
    activo = false
  }

  return {
    procesarMuestra,
    solicitarInicial,
    solicitarCambioDestino,
    reiniciarTramo,
    detener,
    ultimaSalida: () => ultimaSalida,
    diagnostico: () => ({
      activo,
      ultimaSolicitudMs,
      ultimaSolicitudMotivo,
      solicitudesDesvioTotales,
      solicitudesDesvioVentana: ultimasSolicitudesDesvio.length,
      detector: detector.diagnostico(),
    }),
  }
}

export type ControlDesvio = ReturnType<typeof crearControlDesvio>
