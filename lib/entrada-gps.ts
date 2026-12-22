import { opcionesMotorGps, type PerfilMotorGps } from './perfil-motor-gps'
import type { OpcionesReproductorGps } from './trayecto-gps'

const numero = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  return null
}

/** Extra por muestra propagado desde el pedido público al reproductor. */
export function extraGpsDesdePedido(pedido?: {
  gps_precision?: number | null
  gps_intervalo?: number | null
} | null) {
  return {
    precision: numero(pedido?.gps_precision),
    intervalo: numero(pedido?.gps_intervalo),
  }
}

/** Extra por muestra propagado desde un punto en vivo o un cadete al reproductor. */
export function extraGpsDesdePunto(punto?: {
  precision?: number | null
  intervalo?: number | null
  accuracy?: number | null
} | null) {
  return {
    precision: numero(punto?.precision ?? punto?.accuracy),
    intervalo: numero(punto?.intervalo),
  }
}

/** Opciones iniciales del reproductor: perfil compartido + intervalo conocido. */
export function opcionesGpsIniciales(
  intervalo?: number | null,
  perfil?: PerfilMotorGps,
): OpcionesReproductorGps {
  const valor = numero(intervalo)
  const opcionesMuestra = valor !== null && valor >= 1000 && valor <= 120000
    ? { intervaloEsperadoMs: Math.round(valor) }
    : {}
  return opcionesMotorGps(perfil, opcionesMuestra)
}
