// Bloque 9A experimental: estimación causal del tiempo restante de entrega.
// Usa detección de llegada, geometría opcional y velocidad reciente derivada de
// posiciones (no confía en la velocidad instantánea del teléfono). Sin red.

import {
  crearDetectorLlegada,
  distanciaEntrePuntosM,
  type DetectorLlegada,
  type MuestraLlegada,
  type OpcionesDetectorLlegada,
  type PuntoLlegada,
  type ResultadoLlegada,
} from './deteccion-llegada'
import { proyectarGps } from './trayecto-gps'

export type OpcionesEtaReparto = {
  velocidadReferenciaMs?: number
  velocidadMinimaMs?: number
  velocidadMaximaMs?: number
  ventanaVelocidadMs?: number
  tiempoMinimoVelocidadMs?: number
  minimoMovimientoM?: number
  factorDesvioDirecto?: number
  errorMaxProyeccionM?: number
  margenIncertidumbre?: number
  precisionBajaM?: number
  maxMuestras?: number
  opcionesLlegada?: OpcionesDetectorLlegada
}

export type EstadoEtaReparto = 'sin-datos' | 'en-camino' | 'llegando' | 'llegada-confirmada'

export type EstimacionEtaReparto = {
  aceptada: boolean
  estado: EstadoEtaReparto
  /** Tiempo estimado hasta ingresar al radio de llegada (0 si ya está dentro o confirmado). */
  etaLlegadaMs: number | null
  /** Tiempo estimado hasta completar la permanencia que confirma la llegada. */
  etaConfirmacionMs: number | null
  rangoMinMs: number | null
  rangoMaxMs: number | null
  distanciaRestanteM: number | null
  velocidadEstimadaMs: number | null
  fuenteDistancia: 'ruta' | 'directa' | 'llegada' | 'sin-datos'
  fuenteVelocidad: 'reciente' | 'suavizada' | 'referencia'
  confianza: 'alta' | 'media' | 'baja'
  precisionM: number | null
  llegada: ResultadoLlegada
  motivo: string
}

export type EstimadorEtaReparto = {
  actualizar: (muestra: MuestraLlegada) => EstimacionEtaReparto
  estado: () => EstimacionEtaReparto | null
  reiniciar: () => void
  detectorLlegada: DetectorLlegada
}

const limitar = (valor: number, minimo: number, maximo: number) =>
  Math.max(minimo, Math.min(maximo, valor))

function rutaNormalizada(
  ruta: readonly (readonly [number, number])[] | null | undefined,
): [number, number][] | null {
  if (!Array.isArray(ruta) || ruta.length < 2) return null
  const puntos: [number, number][] = []
  for (const punto of ruta) {
    if (!Array.isArray(punto) || punto.length < 2) return null
    const lat = Number(punto[0])
    const lng = Number(punto[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return null
    }
    puntos.push([lat, lng])
  }
  return puntos
}

export function crearEstimadorEtaReparto(opciones: {
  destino: PuntoLlegada | null | undefined
  ruta?: readonly (readonly [number, number])[] | null
  opciones?: OpcionesEtaReparto
}): EstimadorEtaReparto {
  const config = opciones.opciones ?? {}
  const destino = opciones.destino &&
    Number.isFinite(opciones.destino.lat) && Number.isFinite(opciones.destino.lng) &&
    Math.abs(opciones.destino.lat) <= 90 && Math.abs(opciones.destino.lng) <= 180
    ? { lat: opciones.destino.lat, lng: opciones.destino.lng }
    : null
  const ruta = rutaNormalizada(opciones.ruta)
  const velocidadReferenciaMs = Math.max(0.5, config.velocidadReferenciaMs ?? 5.2)
  const velocidadMinimaMs = Math.max(0.5, config.velocidadMinimaMs ?? 1.5)
  const velocidadMaximaMs = Math.max(velocidadMinimaMs, config.velocidadMaximaMs ?? 12)
  const ventanaVelocidadMs = Math.max(1000, config.ventanaVelocidadMs ?? 45_000)
  const tiempoMinimoVelocidadMs = Math.max(0, config.tiempoMinimoVelocidadMs ?? 5000)
  const minimoMovimientoM = Math.max(0, config.minimoMovimientoM ?? 15)
  const factorDesvioDirecto = Math.max(1, config.factorDesvioDirecto ?? 1.4)
  const errorMaxProyeccionM = Math.max(1, config.errorMaxProyeccionM ?? 100)
  const margenIncertidumbre = Math.max(0, config.margenIncertidumbre ?? 0.3)
  const precisionBajaM = Math.max(0, config.precisionBajaM ?? 80)
  const maxMuestras = Math.max(2, Math.floor(config.maxMuestras ?? 64))
  const detectorLlegada = crearDetectorLlegada(destino, config.opcionesLlegada)
  const radioEntradaM = Math.max(1, config.opcionesLlegada?.radioEntradaM ?? 90)
  const permanenciaMinMs = Math.max(0, config.opcionesLlegada?.permanenciaMinMs ?? 15_000)

  let historial: MuestraLlegada[] = []
  let velocidadEma: number | null = null
  let ultimaEstimacion: EstimacionEtaReparto | null = null

  const sumaAcumuladaRuta = (): number[] => {
    if (!ruta) return []
    const acumulada = [0]
    for (let i = 1; i < ruta.length; i++) {
      acumulada.push(acumulada[i - 1] + distanciaEntrePuntosM(
        { lat: ruta[i - 1][0], lng: ruta[i - 1][1] },
        { lat: ruta[i][0], lng: ruta[i][1] },
      ))
    }
    return acumulada
  }
  const acumulada = sumaAcumuladaRuta()
  const totalRutaM = acumulada.length ? acumulada[acumulada.length - 1] : 0
  const avanceEnRuta = (muestra: MuestraLlegada): number | null => {
    if (!ruta || ruta.length < 2 || totalRutaM <= 0) return null
    const proyeccion = proyectarGps([muestra.lat, muestra.lng], ruta, 0)
    if (!Number.isFinite(proyeccion.error) || proyeccion.error > errorMaxProyeccionM) return null
    const indice = limitar(Math.floor(proyeccion.avance), 0, ruta.length - 2)
    const fraccion = limitar(proyeccion.avance - indice, 0, 1)
    return acumulada[indice] + (acumulada[indice + 1] - acumulada[indice]) * fraccion
  }

  const sinDatos = (aceptada: boolean, motivo: string, llegada: ResultadoLlegada): EstimacionEtaReparto => ({
    aceptada,
    estado: 'sin-datos',
    etaLlegadaMs: null,
    etaConfirmacionMs: null,
    rangoMinMs: null,
    rangoMaxMs: null,
    distanciaRestanteM: null,
    velocidadEstimadaMs: null,
    fuenteDistancia: 'sin-datos',
    fuenteVelocidad: 'referencia',
    confianza: 'baja',
    precisionM: null,
    llegada,
    motivo,
  })

  const actualizar = (m: MuestraLlegada): EstimacionEtaReparto => {
    const llegada = detectorLlegada.procesar(m)
    if (!llegada.aceptada) {
      if (ultimaEstimacion) {
        return { ...ultimaEstimacion, aceptada: false, motivo: llegada.motivo, llegada }
      }
      return sinDatos(false, llegada.motivo, llegada)
    }
    if (!destino || !Number.isFinite(m.lat) || !Number.isFinite(m.lng) || !Number.isFinite(m.t)) {
      ultimaEstimacion = sinDatos(true, 'sin-destino', llegada)
      return ultimaEstimacion
    }

    const precisa = llegada.motivo !== 'precision-insuficiente'
    const previa = historial[historial.length - 1]
    if (!precisa || (previa && m.t - previa.t > ventanaVelocidadMs)) {
      historial = []
      velocidadEma = null
    }
    if (precisa) historial.push({ lat: m.lat, lng: m.lng, t: m.t, precision: m.precision })
    historial = historial
      .filter(pt => pt.t >= m.t - ventanaVelocidadMs && pt.t <= m.t)
      .slice(-maxMuestras)

    let fuenteVelocidad: EstimacionEtaReparto['fuenteVelocidad'] = velocidadEma !== null ? 'suavizada' : 'referencia'
    if (historial.length >= 2) {
      const primero = historial[0]
      const ultimo = historial[historial.length - 1]
      const dtMs = ultimo.t - primero.t
      if (dtMs >= tiempoMinimoVelocidadMs) {
        // Sobre ruta conocida se mide el avance proyectado entre extremos de la
        // ventana; así el zigzag GPS no infla la velocidad. Sin ruta se usa el
        // desplazamiento neto, no la suma de microsegmentos ruidosos.
        const avancePrimero = avanceEnRuta(primero)
        const avanceUltimo = avanceEnRuta(ultimo)
        const avanceRuta = avancePrimero !== null && avanceUltimo !== null
          ? avanceUltimo - avancePrimero
          : null
        const distanciaVentana = avanceRuta !== null && avanceRuta >= 0
          ? avanceRuta
          : distanciaEntrePuntosM(
              { lat: primero.lat, lng: primero.lng },
              { lat: ultimo.lat, lng: ultimo.lng },
            )
        if (distanciaVentana >= minimoMovimientoM) {
          const observada = limitar(distanciaVentana / (dtMs / 1000), velocidadMinimaMs, velocidadMaximaMs)
          velocidadEma = velocidadEma === null
            ? observada
            : velocidadEma + 0.35 * (observada - velocidadEma)
          fuenteVelocidad = 'reciente'
        }
      }
    }
    const velocidadEstimadaMs = velocidadEma ?? velocidadReferenciaMs
    const precisionM = typeof m.precision === 'number' && Number.isFinite(m.precision) && m.precision >= 0
      ? m.precision
      : null
    const precisionBaja = !precisa || (precisionM !== null && precisionM > precisionBajaM)
      || (m.precision !== null && m.precision !== undefined &&
          (typeof m.precision !== 'number' || !Number.isFinite(m.precision) || m.precision < 0))

    let distanciaRestanteM: number | null = null
    let fuenteDistancia: EstimacionEtaReparto['fuenteDistancia'] = 'sin-datos'
    if (llegada.confirmada) {
      distanciaRestanteM = 0
      fuenteDistancia = 'llegada'
    } else if (ruta && ruta.length >= 2 && totalRutaM > 0) {
      const avanceM = avanceEnRuta(m)
      if (avanceM !== null && totalRutaM - avanceM + 1 >= (llegada.distanciaM ?? 0)) {
        distanciaRestanteM = Math.max(0, totalRutaM - avanceM)
        fuenteDistancia = 'ruta'
      }
    }
    if (distanciaRestanteM === null) {
      distanciaRestanteM = distanciaEntrePuntosM(m, destino) * factorDesvioDirecto
      fuenteDistancia = 'directa'
    }

    let confianza: EstimacionEtaReparto['confianza'] = 'alta'
    if (fuenteVelocidad !== 'reciente') confianza = 'media'
    if (fuenteDistancia !== 'ruta') confianza = confianza === 'alta' ? 'media' : 'baja'
    if (precisionBaja) confianza = 'baja'
    if (precisionM !== null && precisionM > 30 && confianza === 'alta') confianza = 'media'

    let etaLlegadaMs: number | null = null
    let etaConfirmacionMs: number | null = null
    let rangoMinMs: number | null = null
    let rangoMaxMs: number | null = null
    let estado: EstadoEtaReparto = 'en-camino'
    let motivo = 'ok'

    if (llegada.confirmada) {
      etaLlegadaMs = 0
      etaConfirmacionMs = 0
      rangoMinMs = 0
      rangoMaxMs = 0
      estado = 'llegada-confirmada'
      motivo = 'llegada-confirmada'
    } else {
      const distanciaHastaZonaM = Math.max(0, distanciaRestanteM -
        radioEntradaM * (fuenteDistancia === 'directa' ? factorDesvioDirecto : 1))
      const tiempoViajeMs = Math.round((distanciaHastaZonaM / Math.max(0.1, velocidadEstimadaMs)) * 1000)
      etaLlegadaMs = llegada.dentroRadioEntrada ? 0 : Math.max(0, tiempoViajeMs)
      const permanenciaRestanteMs = llegada.dentroRadioEntrada && llegada.entradaEnMs !== null
        ? Math.max(0, permanenciaMinMs - llegada.tiempoEnZonaMs)
        : permanenciaMinMs
      etaConfirmacionMs = llegada.dentroRadioEntrada
        ? permanenciaRestanteMs
        : Math.round(distanciaRestanteM / velocidadEstimadaMs * 1000) + permanenciaMinMs
      // Cero es exclusivo de una confirmación efectiva. Pueden faltar
      // lecturas independientes aunque el mínimo temporal ya se cumplió.
      if (etaConfirmacionMs === 0) etaConfirmacionMs = null
      const margen = confianza === 'alta'
        ? margenIncertidumbre
        : confianza === 'media'
          ? Math.min(0.65, margenIncertidumbre * 1.35)
          : Math.min(0.9, margenIncertidumbre * 1.8)
      const incertidumbre = Math.round((etaConfirmacionMs ?? 0) * margen) +
        (confianza === 'alta' ? 5000 : confianza === 'media' ? 10_000 : 20_000)
      rangoMinMs = etaConfirmacionMs === null ? null : Math.max(0, etaConfirmacionMs - incertidumbre)
      rangoMaxMs = etaConfirmacionMs === null ? null : etaConfirmacionMs + incertidumbre
      if (llegada.dentroRadioEntrada || distanciaRestanteM <= Math.max(radioEntradaM * 2, 250)) {
        estado = 'llegando'
      }
      if (precisionBaja) motivo = 'precision-baja'
      else if (fuenteDistancia === 'directa') motivo = 'sin-ruta'
      else if (fuenteVelocidad === 'referencia') motivo = 'velocidad-referencia'
    }

    ultimaEstimacion = {
      aceptada: true,
      estado,
      etaLlegadaMs,
      etaConfirmacionMs,
      rangoMinMs,
      rangoMaxMs,
      distanciaRestanteM: Math.round(distanciaRestanteM),
      velocidadEstimadaMs: Number(velocidadEstimadaMs.toFixed(2)),
      fuenteDistancia,
      fuenteVelocidad,
      confianza,
      precisionM,
      llegada,
      motivo,
    }
    return ultimaEstimacion
  }

  return {
    actualizar,
    estado: () => ultimaEstimacion,
    reiniciar: () => {
      historial = []
      velocidadEma = null
      ultimaEstimacion = null
      detectorLlegada.reiniciar()
    },
    detectorLlegada,
  }
}
