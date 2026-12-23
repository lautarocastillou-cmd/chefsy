// Bloque 9B experimental: escenarios sintéticos reproducibles para el laboratorio
// de llegada y ETA. Todos los datos son ficticios y se generan en memoria.

import {
  distanciaEntrePuntosM,
  type MuestraLlegada,
  type PuntoLlegada,
} from './deteccion-llegada'
import {
  crearEstimadorEtaReparto,
  type EstimacionEtaReparto,
} from './eta-reparto'

export const CADENCIAS_LLEGADA_MS = [2500, 5000, 8000, 15000] as const
export type CadenciaLlegadaMs = typeof CADENCIAS_LLEGADA_MS[number]

export type EscenarioLlegadaId =
  | 'normal'
  | 'semaforo_cercano'
  | 'paso_lento'
  | 'pasa_y_regresa'
  | 'parada_intermedia'
  | 'gps_impreciso'
  | 'perdida_recuperacion'
  | 'latidos_45s'
  | 'cambio_destino'

export type DefinicionEscenarioLlegada = {
  id: EscenarioLlegadaId
  nombre: string
  descripcion: string
  esperaConfirmacion: boolean
  cadenciaFijaMs?: number
}

export const ESCENARIOS_LLEGADA: readonly DefinicionEscenarioLlegada[] = Object.freeze([
  {
    id: 'normal', nombre: 'Entrega normal',
    descripcion: 'Aproximación a destino y parada con GPS moderadamente preciso.',
    esperaConfirmacion: true,
  },
  {
    id: 'semaforo_cercano', nombre: 'Semáforo próximo al domicilio',
    descripcion: 'Detención de 30 s a 80 m del domicilio y luego continúa. No debe confirmar.',
    esperaConfirmacion: false,
  },
  {
    id: 'paso_lento', nombre: 'Paso lento sin detenerse',
    descripcion: 'Cruza el domicilio a 4 m/s sin parar. No debe confirmar.',
    esperaConfirmacion: false,
  },
  {
    id: 'pasa_y_regresa', nombre: 'Pasa de largo y regresa',
    descripcion: 'Pasa 150 m de largo, vuelve y se detiene en destino. Debe confirmar recién al final.',
    esperaConfirmacion: true,
  },
  {
    id: 'parada_intermedia', nombre: 'Parada intermedia por otro pedido',
    descripcion: 'Detención de 30 s en la mitad del recorrido y luego llega a destino.',
    esperaConfirmacion: true,
  },
  {
    id: 'gps_impreciso', nombre: 'GPS impreciso',
    descripcion: 'Precisión declarada de 90 m durante todo el recorrido. No debe confirmar.',
    esperaConfirmacion: false,
  },
  {
    id: 'perdida_recuperacion', nombre: 'Pérdida y recuperación de señal',
    descripcion: 'Hueco sintético de 50 s sin muestras durante el viaje y luego recuperación.',
    esperaConfirmacion: true,
  },
  {
    id: 'latidos_45s', nombre: 'Latidos cada 45 segundos',
    descripcion: 'Tres reportes estacionarios separados 45 s en destino.',
    esperaConfirmacion: true,
    cadenciaFijaMs: 45_000,
  },
  {
    id: 'cambio_destino', nombre: 'Cambio de destino y reasignación',
    descripcion: 'A los 30 s cambia el destino y la ruta por una reasignación sintética.',
    esperaConfirmacion: true,
  },
])

export type EventoEscenarioLlegada = {
  tRelMs: number
  tipo: 'cambio-destino'
  nuevoDestino: PuntoLlegada
  nuevaRuta: [number, number][]
  nuevoPedidoId: string
  motivo: string
}

export type VerdadEscenarioLlegada = {
  esperaConfirmacion: boolean
  tEntradaRealMs: number | null
  tDestinoFisicoMs: number | null
  tConfirmacionFisicaMs: number | null
  destinoFinal: PuntoLlegada
  nota: string
}

export type EscenarioLlegadaGenerado = {
  id: EscenarioLlegadaId
  nombre: string
  descripcion: string
  intervaloMs: number
  semilla: number
  destinoInicial: PuntoLlegada
  rutaInicial: [number, number][]
  muestras: MuestraLlegada[]
  eventos: EventoEscenarioLlegada[]
  verdad: VerdadEscenarioLlegada
}

const LAT = -28.4628
const LNG = -65.7785
const RADIO_ENTRADA = 90
const PERMANENCIA_MS = 15_000

const sintetico = (norte: number, este = 0): [number, number] => [
  LAT + norte / 111_320,
  LNG + este / (111_320 * Math.cos(LAT * Math.PI / 180)),
]
const punto = (norte: number, este = 0): PuntoLlegada => {
  const [lat, lng] = sintetico(norte, este)
  return { lat, lng }
}
const rutaEntre = (a: PuntoLlegada, b: PuntoLlegada): [number, number][] => [
  [a.lat, a.lng], [b.lat, b.lng],
]

const rngDe = (semilla: number) => {
  let a = semilla >>> 0
  return () => {
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const gauss = (rng: () => number) => {
  const u = Math.max(1e-9, rng()), v = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

type PuntoMovil = { norte: number; este: number }

function muestrear(
  duracionMs: number,
  intervaloMs: number,
  posicion: (t: number) => PuntoMovil,
  ruidoM: number,
  precisionM: number | null,
  semilla: number,
  omitir?: (t: number) => boolean,
): MuestraLlegada[] {
  const rng = rngDe(semilla)
  const muestras: MuestraLlegada[] = []
  for (let t = 0; t <= duracionMs + 1e-6; t += intervaloMs) {
    if (omitir?.(t)) continue
    const base = posicion(t)
    const ruidoN = ruidoM > 0 ? gauss(rng) * ruidoM : 0
    const ruidoE = ruidoM > 0 ? gauss(rng) * ruidoM : 0
    const [lat, lng] = sintetico(base.norte + ruidoN, base.este + ruidoE)
    muestras.push({
      t,
      lat,
      lng,
      ...(precisionM !== null ? { precision: precisionM } : {}),
    })
  }
  return muestras
}

export function generarEscenarioLlegada(
  id: EscenarioLlegadaId,
  opciones: { intervaloMs?: number; semilla?: number } = {},
): EscenarioLlegadaGenerado {
  const definicion = ESCENARIOS_LLEGADA.find(e => e.id === id)
  if (!definicion) throw new Error('Escenario de llegada desconocido')
  const intervaloBase = Number.isFinite(opciones.intervaloMs) ? Number(opciones.intervaloMs) : 5000
  const intervaloMs = definicion.cadenciaFijaMs ??
    (CADENCIAS_LLEGADA_MS.includes(intervaloBase as CadenciaLlegadaMs) ? intervaloBase : 5000)
  const semilla = Number.isFinite(opciones.semilla) ? Number(opciones.semilla) : 9100 + id.length * 17

  if (id === 'latidos_45s') {
    const destino = punto(500)
    const ruta = [sintetico(0), sintetico(500)] as [number, number][]
    // Cada latido usa una semilla propia para mantener el ruido independiente.
    const limpias: MuestraLlegada[] = []
    for (let i = 0; i < 4; i++) {
      const base = muestrear(0, 1, () => ({ norte: 500, este: 0 }), 3, 10, semilla + i)[0]
      limpias.push({ ...base, t: i * 45_000 })
    }
    return {
      id, nombre: definicion.nombre, descripcion: definicion.descripcion, intervaloMs, semilla,
      destinoInicial: destino, rutaInicial: ruta, muestras: limpias, eventos: [],
      verdad: {
        esperaConfirmacion: true,
        tEntradaRealMs: 0,
        tDestinoFisicoMs: 0,
        tConfirmacionFisicaMs: PERMANENCIA_MS,
        destinoFinal: destino,
        nota: 'Ya estacionado en destino; los reportes llegan cada 45 s.',
      },
    }
  }

  if (id === 'cambio_destino') {
    const destinoA = punto(600, 0)
    const destinoB = punto(400, 500)
    const rutaA: [number, number][] = [sintetico(0), sintetico(600)]
    const tCambio = 30_000
    const posicionCambio = { norte: 180, este: 0 }
    const rutaB = rutaEntre(punto(180, 0), destinoB)
    const distanciaB = distanciaEntrePuntosM(punto(180, 0), destinoB)
    const velocidad = 6
    const tiempoFase2 = (distanciaB / velocidad) * 1000
    const tDestinoFisico = tCambio + tiempoFase2
    const duracion = tDestinoFisico + 50_000
    const posicion = (t: number): PuntoMovil => {
      if (t <= tCambio) return { norte: velocidad * t / 1000, este: 0 }
      if (t <= tDestinoFisico) {
        const f = (t - tCambio) / tiempoFase2
        return {
          norte: posicionCambio.norte + (400 - posicionCambio.norte) * f,
          este: 0 + (500 - 0) * f,
        }
      }
      return { norte: 400, este: 500 }
    }
    const muestras = muestrear(duracion, intervaloMs, posicion, 3, 10, semilla)
    const eventos: EventoEscenarioLlegada[] = [{
      tRelMs: tCambio,
      tipo: 'cambio-destino',
      nuevoDestino: destinoB,
      nuevaRuta: rutaB,
      nuevoPedidoId: 'sintetico-reasignado-2',
      motivo: 'Reasignación sintética de destino',
    }]
    return {
      id, nombre: definicion.nombre, descripcion: definicion.descripcion, intervaloMs, semilla,
      destinoInicial: destinoA, rutaInicial: rutaA, muestras, eventos,
      verdad: {
        esperaConfirmacion: true,
        tEntradaRealMs: tCambio + Math.max(0, (distanciaB - RADIO_ENTRADA) / velocidad * 1000),
        tDestinoFisicoMs: tDestinoFisico,
        tConfirmacionFisicaMs: tDestinoFisico + PERMANENCIA_MS,
        destinoFinal: destinoB,
        nota: 'El destino cambia a los 30 s; el estimador debe reiniciarse con la nueva ruta.',
      },
    }
  }

  if (id === 'semaforo_cercano') {
    const D = 1200, v = 6
    const tLlegadaSemaforo = ((D - 80) / v) * 1000
    const paradaMs = 30_000
    const duracion = tLlegadaSemaforo + paradaMs + (480 / v) * 1000
    const posicion = (t: number): PuntoMovil => {
      if (t <= tLlegadaSemaforo) return { norte: v * t / 1000, este: 0 }
      if (t <= tLlegadaSemaforo + paradaMs) return { norte: D - 80, este: 0 }
      return { norte: D - 80 + v * (t - tLlegadaSemaforo - paradaMs) / 1000, este: 0 }
    }
    const destino = punto(D)
    return {
      id, nombre: definicion.nombre, descripcion: definicion.descripcion, intervaloMs, semilla,
      destinoInicial: destino, rutaInicial: [sintetico(0), sintetico(D)],
      muestras: muestrear(duracion, intervaloMs, posicion, 2, 8, semilla), eventos: [],
      verdad: {
        esperaConfirmacion: false, tEntradaRealMs: null, tDestinoFisicoMs: null,
        tConfirmacionFisicaMs: null, destinoFinal: destino,
        nota: 'Semáforo a 80 m del domicilio: no es una parada de entrega.',
      },
    }
  }

  if (id === 'paso_lento') {
    const D = 1200, v = 4
    const duracion = (D + 450) / v * 1000
    const posicion = (t: number): PuntoMovil => ({ norte: v * t / 1000, este: 0 })
    const destino = punto(D)
    return {
      id, nombre: definicion.nombre, descripcion: definicion.descripcion, intervaloMs, semilla,
      destinoInicial: destino, rutaInicial: [sintetico(0), sintetico(D + 450)],
      muestras: muestrear(duracion, intervaloMs, posicion, 2, 8, semilla), eventos: [],
      verdad: {
        esperaConfirmacion: false, tEntradaRealMs: null, tDestinoFisicoMs: null,
        tConfirmacionFisicaMs: null, destinoFinal: destino,
        nota: 'Cruza el destino sin detenerse.',
      },
    }
  }

  if (id === 'pasa_y_regresa') {
    const D = 900, v = 6, exceso = 150
    const tMax = (D + exceso) / v * 1000
    const tRegreso = tMax + exceso / v * 1000
    const duracion = tRegreso + 50_000
    const posicion = (t: number): PuntoMovil => {
      if (t <= tMax) return { norte: v * t / 1000, este: 0 }
      if (t <= tRegreso) return { norte: D + exceso - v * (t - tMax) / 1000, este: 0 }
      return { norte: D, este: 0 }
    }
    const destino = punto(D)
    return {
      id, nombre: definicion.nombre, descripcion: definicion.descripcion, intervaloMs, semilla,
      destinoInicial: destino, rutaInicial: [sintetico(0), sintetico(D)],
      muestras: muestrear(duracion, intervaloMs, posicion, 3, 10, semilla), eventos: [],
      verdad: {
        esperaConfirmacion: true,
        tEntradaRealMs: tMax + ((exceso - RADIO_ENTRADA) / v) * 1000,
        tDestinoFisicoMs: tRegreso,
        tConfirmacionFisicaMs: tRegreso + PERMANENCIA_MS,
        destinoFinal: destino,
        nota: 'Pasa de largo y vuelve; la confirmación debe ocurrir tras el regreso.',
      },
    }
  }

  if (id === 'parada_intermedia') {
    const D = 1200, v = 6, paradaMs = 30_000
    const mitad = D / 2
    const t1 = (mitad / v) * 1000
    const tDestino = (D / v) * 1000 + paradaMs
    const duracion = tDestino + 50_000
    const posicion = (t: number): PuntoMovil => {
      if (t <= t1) return { norte: v * t / 1000, este: 0 }
      if (t <= t1 + paradaMs) return { norte: mitad, este: 0 }
      if (t <= tDestino) return { norte: mitad + v * (t - t1 - paradaMs) / 1000, este: 0 }
      return { norte: D, este: 0 }
    }
    const destino = punto(D)
    return {
      id, nombre: definicion.nombre, descripcion: definicion.descripcion, intervaloMs, semilla,
      destinoInicial: destino, rutaInicial: [sintetico(0), sintetico(D)],
      muestras: muestrear(duracion, intervaloMs, posicion, 4, 15, semilla), eventos: [],
      verdad: {
        esperaConfirmacion: true,
        tEntradaRealMs: paradaMs + Math.max(0, (D - RADIO_ENTRADA) / v * 1000),
        tDestinoFisicoMs: tDestino,
        tConfirmacionFisicaMs: tDestino + PERMANENCIA_MS,
        destinoFinal: destino,
        nota: 'La parada intermedia no es el destino final.',
      },
    }
  }

  if (id === 'gps_impreciso') {
    const D = 1000, v = 6
    const tDestino = D / v * 1000
    const duracion = tDestino + 50_000
    const posicion = (t: number): PuntoMovil => ({ norte: Math.min(D, v * t / 1000), este: 0 })
    const destino = punto(D)
    return {
      id, nombre: definicion.nombre, descripcion: definicion.descripcion, intervaloMs, semilla,
      destinoInicial: destino, rutaInicial: [sintetico(0), sintetico(D)],
      muestras: muestrear(duracion, intervaloMs, posicion, 15, 90, semilla), eventos: [],
      verdad: {
        esperaConfirmacion: false,
        tEntradaRealMs: Math.max(0, (D - RADIO_ENTRADA) / v * 1000),
        tDestinoFisicoMs: tDestino,
        tConfirmacionFisicaMs: tDestino + PERMANENCIA_MS,
        destinoFinal: destino,
        nota: 'Precisión declarada de 90 m: no debe confirmar llegada.',
      },
    }
  }

  if (id === 'perdida_recuperacion') {
    const D = 1200, v = 6
    const tDestino = D / v * 1000
    const duracion = tDestino + 50_000
    const posicion = (t: number): PuntoMovil => ({ norte: Math.min(D, v * t / 1000), este: 0 })
    const destino = punto(D)
    const omitir = (t: number) => t > 35_000 && t <= 85_000
    return {
      id, nombre: definicion.nombre, descripcion: definicion.descripcion, intervaloMs, semilla,
      destinoInicial: destino, rutaInicial: [sintetico(0), sintetico(D)],
      muestras: muestrear(duracion, intervaloMs, posicion, 3, 10, semilla, omitir), eventos: [],
      verdad: {
        esperaConfirmacion: true,
        tEntradaRealMs: (D - RADIO_ENTRADA) / v * 1000,
        tDestinoFisicoMs: tDestino,
        tConfirmacionFisicaMs: tDestino + PERMANENCIA_MS,
        destinoFinal: destino,
        nota: 'Hueco sintético de 50 s entre las 35 s y 85 s; luego se recupera.',
      },
    }
  }

  // Entrega normal.
  const D = 1200, v = 6
  const tDestino = D / v * 1000
  const duracion = tDestino + 50_000
  const posicion = (t: number): PuntoMovil => ({ norte: Math.min(D, v * t / 1000), este: 0 })
  const destino = punto(D)
  return {
    id: 'normal', nombre: definicion.nombre, descripcion: definicion.descripcion, intervaloMs, semilla,
    destinoInicial: destino, rutaInicial: [sintetico(0), sintetico(D)],
    muestras: muestrear(duracion, intervaloMs, posicion, 3, 15, semilla), eventos: [],
    verdad: {
      esperaConfirmacion: true,
      tEntradaRealMs: (D - RADIO_ENTRADA) / v * 1000,
      tDestinoFisicoMs: tDestino,
      tConfirmacionFisicaMs: tDestino + PERMANENCIA_MS,
      destinoFinal: destino,
      nota: 'Aproximación y parada en destino.',
    },
  }
}

export type PasoSimulacionLlegada = {
  indice: number
  muestra: MuestraLlegada
  estimacion: EstimacionEtaReparto
  eventosAplicados: number
}

export type ResultadoSimulacionLlegada = {
  pasos: PasoSimulacionLlegada[]
  destinoFinalActivo: PuntoLlegada
  rutaFinalActiva: readonly [number, number][]
  ultimaEstimacion: EstimacionEtaReparto | null
  confirmadaEnMs: number | null
  muestrasValidas: number
  muestrasDescartadas: number
}

/** Reloj compartido del banco y del mapa. Los eventos no esperan al GPS. */
export function crearReproduccionLlegada(escenario: EscenarioLlegadaGenerado) {
  let destino = escenario.destinoInicial
  let ruta = escenario.rutaInicial
  let estimador = crearEstimadorEtaReparto({ destino, ruta })
  let indice = 0, eventosAplicados = 0
  let ultimaMuestra: MuestraLlegada | null = null
  let ultimoDescarte = '-'
  let muestrasValidas = 0, muestrasDescartadas = 0

  return (tiempo: number, registrar?: (paso: PasoSimulacionLlegada) => void) => {
    while (true) {
      const evento = escenario.eventos[eventosAplicados]
      const muestra = escenario.muestras[indice]
      if (evento && evento.tRelMs <= tiempo && (!muestra || evento.tRelMs <= muestra.t)) {
        eventosAplicados++
        destino = evento.nuevoDestino
        ruta = evento.nuevaRuta
        estimador = crearEstimadorEtaReparto({ destino, ruta })
        ultimaMuestra = null
        ultimoDescarte = '-'
        continue
      }
      if (!muestra || muestra.t > tiempo) break
      const estimacion = estimador.actualizar(muestra)
      if (estimacion.aceptada) {
        muestrasValidas++
        ultimaMuestra = muestra
        if (estimacion.llegada.motivo === 'precision-insuficiente') ultimoDescarte = estimacion.llegada.motivo
      } else {
        muestrasDescartadas++
        ultimoDescarte = estimacion.motivo
      }
      registrar?.({ indice, muestra, estimacion, eventosAplicados })
      indice++
    }
    const ultimaEstimacion = estimador.estado()
    const confirmadaEnMs = ultimaEstimacion?.llegada.confirmadaEnMs ?? null
    // Una lectura vencida sigue visible como última posición conocida.
    const sinSenal = ultimaMuestra !== null && tiempo - ultimaMuestra.t > 2 * escenario.intervaloMs
    return {
      destinoFinalActivo: destino, rutaFinalActiva: ruta, ultimaEstimacion, confirmadaEnMs,
      muestrasValidas, muestrasDescartadas, ultimaMuestra, ultimoDescarte, eventosAplicados, sinSenal,
    }
  }
}

export function simularEscenarioLlegadaCompleto(
  escenario: EscenarioLlegadaGenerado,
): ResultadoSimulacionLlegada {
  const pasos: PasoSimulacionLlegada[] = []
  const avanzar = crearReproduccionLlegada(escenario)
  const fin = Math.max(escenario.muestras.at(-1)?.t ?? 0, escenario.eventos.at(-1)?.tRelMs ?? 0)
  const { destinoFinalActivo, rutaFinalActiva, ultimaEstimacion, confirmadaEnMs, muestrasValidas, muestrasDescartadas } =
    avanzar(fin, paso => pasos.push(paso))
  return { pasos, destinoFinalActivo, rutaFinalActiva, ultimaEstimacion, confirmadaEnMs, muestrasValidas, muestrasDescartadas }
}
