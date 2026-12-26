// Configuración compartida y utilidades puras para las rutas OSRM (bloque 11A).
// No contiene secretos, acceso a red ni dependencias de framework: puede
// importarse tanto desde el proxy de servidor como desde componentes cliente.

export type CoordenadaRuta = readonly [number, number] // [longitud, latitud]

export const PRESUPUESTO_RUTAS = {
  proveedorPrincipalMs: 2500,
  proveedorRespaldoMs: 2500,
  proxyTotalMs: 5500,
  clienteIndividualMs: 7000,
  clienteMultiparadaMs: 8000,
  clienteDistanciaMs: 7000,
} as const

export const CIRCUITO_RUTAS = {
  umbralFallos: 3,
  aperturaInicialMs: 30_000,
  maximoMs: 120_000,
} as const

export const REINTENTOS_RUTA = {
  inicialesMs: [3000, 8000, 20_000] as const,
  sostenidoMinMs: 45_000,
  sostenidoMaxMs: 60_000,
  jitter: 0.3,
} as const

export const MAX_PUNTOS_RUTA = 25
/** El servidor agrupa coordenadas con 5 decimales (~1,1 m). */
export const PRECISION_SERVIDOR = 5
/** El navegador agrupa orígenes/destinos con 4 decimales (~11 m). */
export const PRECISION_CLIENTE = 4

function redondear(valor: number, decimales: number) {
  const factor = 10 ** decimales
  return Math.round(valor * factor) / factor
}

/**
 * Valida y normaliza una lista de waypoints [lon, lat] para OSRM.
 * Devuelve null ante cualquier entrada inválida, sin tocar la red.
 */
export function normalizarCoordenadasRuta(
  valor: unknown,
  maxPuntos: number = MAX_PUNTOS_RUTA,
): [number, number][] | null {
  if (!Array.isArray(valor) || valor.length < 2 || valor.length > maxPuntos) return null
  const resultado: [number, number][] = []
  for (const item of valor) {
    if (!Array.isArray(item) || item.length < 2) return null
    const [lon, lat] = item
    if (typeof lon !== 'number' || typeof lat !== 'number') return null
    if (
      !Number.isFinite(lon) || !Number.isFinite(lat) ||
      lon < -180 || lon > 180 || lat < -90 || lat > 90
    ) {
      return null
    }
    resultado.push([
      redondear(lon, PRECISION_SERVIDOR),
      redondear(lat, PRECISION_SERVIDOR),
    ])
  }
  return resultado
}

export function claveCoordenadasRuta(coordenadas: readonly CoordenadaRuta[]): string {
  return coordenadas
    .map(([lon, lat]) => `${lon.toFixed(PRECISION_SERVIDOR)},${lat.toFixed(PRECISION_SERVIDOR)}`)
    .join(';')
}

/**
 * Interpreta Retry-After como segundos o fecha HTTP.
 * Devuelve milisegundos válidos (>= 0) o null si el encabezado no es válido.
 */
export function parsearRetryAfterMs(
  valor: string | null | undefined,
  ahoraMs: number = Date.now(),
): number | null {
  if (typeof valor !== 'string') return null
  const limpio = valor.trim()
  if (!limpio) return null
  if (/^\d+(?:\.\d+)?$/.test(limpio)) {
    const segundos = Number(limpio)
    if (!Number.isFinite(segundos) || segundos < 0) return null
    const ms = Math.round(segundos * 1000)
    return Number.isSafeInteger(ms) ? ms : null
  }
  const fecha = Date.parse(limpio)
  if (!Number.isFinite(fecha)) return null
  return Math.max(0, fecha - ahoraMs)
}
