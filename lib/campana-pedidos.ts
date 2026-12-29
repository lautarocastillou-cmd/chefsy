// Campana de cocina única por pedido entre pestañas del mismo navegador.
//
// El panel escucha la señal compartida y cada pestaña abierta reproduce el
// sonido al ver el pedido nuevo: sin coordinación suenan N campanas por el
// mismo alta. Web Locks serializa la lectura y escritura de localStorage
// entre pestañas, con poda a los últimos 250 pedidos,
// igual que el registro de comandas autoimpresas. Si el almacenamiento está
// bloqueado, se suena igual (comportamiento previo) y nunca se rompe el panel.

export interface AlmacenamientoCampana {
  getItem: (clave: string) => string | null
  setItem: (clave: string, valor: string) => void
  removeItem: (clave: string) => void
}

const CLAVE_REGISTRO = 'chefsy_campanas_v1'
const MAX_REGISTROS = 250

export function almacenamientoCampanaSeguro(): AlmacenamientoCampana | null {
  try {
    const almacenamiento = (globalThis as { localStorage?: unknown }).localStorage as AlmacenamientoCampana | undefined
    return almacenamiento && typeof almacenamiento.getItem === 'function' ? almacenamiento : null
  } catch {
    return null
  }
}

function leerRegistro(almacenamiento: AlmacenamientoCampana): Record<string, number> {
  try {
    const guardado = almacenamiento.getItem(CLAVE_REGISTRO)
    if (!guardado) return {}
    const parseado = JSON.parse(guardado) as unknown
    if (!parseado || typeof parseado !== 'object' || Array.isArray(parseado)) return {}
    return parseado as Record<string, number>
  } catch {
    return {}
  }
}

/**
 * True la primera vez que este navegador reclama la campana del pedido.
 * Las pestañas siguientes del mismo navegador obtienen false.
 */
export function reclamarCampanaPedido(
  id: string,
  almacenamiento: AlmacenamientoCampana | null = almacenamientoCampanaSeguro()
): boolean {
  if (!id) return false
  if (!almacenamiento) return true
  try {
    const registro = leerRegistro(almacenamiento)
    if (Object.hasOwn(registro, id)) return false
    const recientes = Object.entries({ [id]: Date.now(), ...registro })
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_REGISTROS)
    almacenamiento.setItem(CLAVE_REGISTRO, JSON.stringify(Object.fromEntries(recientes)))
    return true
  } catch {
    return true
  }
}

// El candado es común a todos los pedidos porque comparten un registro.
// Sin Web Locks sólo queda la deduplicación de mejor esfuerzo.
export async function sonarCampanaPedido(
  id: string,
  sonar: () => void,
  almacenamiento = almacenamientoCampanaSeguro(),
  locks: LockManager | undefined = globalThis.navigator?.locks
): Promise<void> {
  let ejecutado = false
  const reclamar = () => {
    ejecutado = true
    if (reclamarCampanaPedido(id, almacenamiento)) sonar()
  }
  try {
    if (locks) await locks.request(CLAVE_REGISTRO, reclamar)
    else reclamar()
  } catch {
    if (!ejecutado) reclamar()
  }
}

export function detectarAltasPanel<T extends { id: string }>(
  anteriores: readonly T[] | null, actuales: readonly T[]
) {
  if (anteriores === null) return []
  const ids = new Set(anteriores.map(p => p.id))
  return actuales.filter(p => !ids.has(p.id))
}
