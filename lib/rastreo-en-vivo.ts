// Punto que llega por el canal en vivo: validación y nombres de canal.
// Sin dependencias del navegador ni de Supabase, para poder probarlo directo.
//
// Un broadcast lo manda el servidor, pero llega por una conexión que cualquiera
// con el nombre del canal puede abrir. Por eso el punto se valida entero antes
// de tocar el mapa.

/** Lo mismo que lib/gps-viaje.ts publica. Duplicado a propósito: el del servidor importa node:crypto. */
export type PuntoEnVivo = {
  latitud: number
  longitud: number
  t: number
  rumbo: number | null
  velocidad: number | null
  precision: number | null
  cadete_id: string
  /** Cadencia con la que el servidor espera las próximas muestras, en ms. */
  intervalo: number | null
}

const finito = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Devuelve el punto si es válido y descartable si no. Cadete_id llega en minúsculas desde el servidor. */
export function leerPuntoEnVivo(valor: unknown): PuntoEnVivo | null {
  if (!valor || typeof valor !== 'object') return null
  const v = valor as Record<string, unknown>
  const latitud = finito(v.latitud), longitud = finito(v.longitud), t = finito(v.t)
  if (latitud === null || longitud === null || t === null) return null
  if (Math.abs(latitud) > 90 || Math.abs(longitud) > 180) return null
  if (typeof v.cadete_id !== 'string' || !v.cadete_id) return null
  const intervaloCrudo = finito(v.intervalo)
  return {
    latitud, longitud, t,
    rumbo: finito(v.rumbo), velocidad: finito(v.velocidad), precision: finito(v.precision),
    cadete_id: v.cadete_id.toLowerCase(),
    intervalo: intervaloCrudo !== null && intervaloCrudo >= 500 && intervaloCrudo <= 120000 ? intervaloCrudo : null,
  }
}

/**
 * Diferencia entre los canales suscriptos y los vigentes: cuáles agregar y
 * cuáles retirar. Los nombres rotan a diario; sin retirar los vencidos, una
 * pantalla abierta durante días acumula suscripciones muertas. Lista vacía
 * de deseados significa "todavía no se conocen": no se toca nada.
 */
export function sincronizarCanales(vigentes: string[], deseados: string[]): { agregar: string[]; quitar: string[] } {
  const unicos = [...new Set(deseados.filter((n) => typeof n === 'string' && n.length > 0))]
  if (!unicos.length) return { agregar: [], quitar: [] }
  const actuales = new Set(vigentes)
  const queridos = new Set(unicos)
  return {
    agregar: unicos.filter((n) => !actuales.has(n)),
    quitar: vigentes.filter((n) => !queridos.has(n)),
  }
}

/**
 * Canal GPS vigente (el de hoy, el único en el que publica el servidor). Se
 * identifica explícitamente por su cabecera; el respaldo es el primero de la
 * lista hoy/mañana que manda el servidor.
 */
export function leerCanalVigente(cabecera: string | null | undefined, nombres: string[]): string | null {
  const vigentes = leerCanalesEnVivo(cabecera)
  if (vigentes.length) return vigentes[0]
  return nombres[0] ?? null
}

/** Nombres de canal que manda el servidor (X-Canal-Vivo o X-Canal-Flota), separados por coma. */
export function leerCanalesEnVivo(cabecera: string | null | undefined): string[] {
  if (!cabecera) return []
  const vistos = new Set<string>()
  for (const nombre of cabecera.split(',')) {
    const limpio = nombre.trim()
    // El servidor los arma como chefsy-vivo-<22 caracteres base64url>. Cualquier
    // otra cosa no es un nombre nuestro y no se escucha.
    if (/^chefsy-vivo-[A-Za-z0-9_-]{1,32}$/.test(limpio)) vistos.add(limpio)
  }
  return [...vistos]
}
