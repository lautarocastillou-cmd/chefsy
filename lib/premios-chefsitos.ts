/** El catálogo conserva el orden del local dentro de cada grupo. */
export function organizarPremios<T extends { disponible: boolean; precioPuntos: number }>(
  premios: readonly T[], saldo: number, activo: boolean
) {
  const disponibles: T[] = []
  const pendientes: T[] = []
  const agotados: T[] = []
  let proximo: T | null = null
  if (activo) for (const premio of premios) {
    if (!premio.disponible) agotados.push(premio)
    else if (premio.precioPuntos <= saldo) disponibles.push(premio)
    else {
      pendientes.push(premio)
      if (!proximo || premio.precioPuntos < proximo.precioPuntos) proximo = premio
    }
  }
  return {
    ordenados: [...disponibles, ...pendientes, ...agotados],
    listos: disponibles.length,
    proximo,
    progreso: proximo ? Math.max(0, Math.min(99, Math.floor(100 * saldo / proximo.precioPuntos))) : 0,
  }
}
