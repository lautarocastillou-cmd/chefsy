/**
 * In-memory TTL Cache for Next.js Server / API Routes
 * Prevents redundant round-trips to Supabase for frequently polled data,
 * saving bandwidth (egress) and database query quotas.
 */

interface CacheEntry<T> {
  data: T
  expiraEn: number
}

// Global in-memory map persisted across requests in warm serverless / Node process
const cacheGlobal = new Map<string, CacheEntry<any>>()
const cargas = new Map<string, Promise<unknown>>()

/** Compartir lecturas concurrentes. Una invalidación también descarta la carga en curso. */
export async function leerConCache<T>(
  clave: string, segundos: number, cargar: () => Promise<T>, guardar: (valor: T) => boolean = () => true,
): Promise<T> {
  const previa = obtenerDeCache<T>(clave)
  if (previa !== null) return previa
  const enCurso = cargas.get(clave)
  if (enCurso) return enCurso as Promise<T>
  const lectura = Promise.resolve().then(cargar)
  cargas.set(clave, lectura)
  try {
    const valor = await lectura
    if (segundos > 0 && cargas.get(clave) === lectura && guardar(valor)) guardarEnCache(clave, valor, segundos)
    return valor
  } finally {
    if (cargas.get(clave) === lectura) cargas.delete(clave)
  }
}

/**
 * Retrieves a cached value if it exists and has not expired.
 */
export function obtenerDeCache<T>(clave: string): T | null {
  const entry = cacheGlobal.get(clave)
  if (!entry) return null
  if (Date.now() > entry.expiraEn) {
    cacheGlobal.delete(clave)
    return null
  }
  return entry.data as T
}

/**
 * Stores a value in memory with a given Time-To-Live (in seconds).
 */
export function guardarEnCache<T>(clave: string, data: T, ttlSegundos: number): void {
  // Housekeeping: prevent memory leaks if map grows large
  if (cacheGlobal.size >= 1000) {
    const ahora = Date.now()
    for (const [k, v] of cacheGlobal.entries()) {
      if (ahora > v.expiraEn) {
        cacheGlobal.delete(k)
      }
    }
  }

  if (cacheGlobal.size>=1000 && !cacheGlobal.has(clave)) {
    const primera=cacheGlobal.keys().next().value
    if (primera!==undefined) cacheGlobal.delete(primera)
  }
  cacheGlobal.set(clave, {
    data,
    expiraEn: Date.now() + ttlSegundos * 1000,
  })
}

/** Borra una sola clave exacta (sin arrastrar claves con ese prefijo). */
export function invalidarCacheExacta(clave: string): void {
  cargas.delete(clave)
  cacheGlobal.delete(clave)
}

/**
 * Invalidates a specific key or all keys matching a prefix.
 */
export function invalidarCache(claveOPrefijo: string): void {
  for (const k of cargas.keys()) {
    if (k.startsWith(claveOPrefijo)) cargas.delete(k)
  }
  for (const k of cacheGlobal.keys()) {
    if (k === claveOPrefijo || k.startsWith(claveOPrefijo)) {
      cacheGlobal.delete(k)
    }
  }
}
