// Diseño experimental 8B.4: geometría común por cadete y secuencia de paradas.
// No modifica mapas públicos ni producción; separa la vista pública del resto
// de los pedidos de un mismo cadete.

export type PuntoFlota = readonly [number, number]

export type EstadoParadaFlota = 'pendiente' | 'en-curso' | 'entregado' | 'cancelado'

export type ParadaPedidoFlota = {
  pedidoId: string
  punto: PuntoFlota
  estado?: EstadoParadaFlota
  orden?: number
}

export type ParadaOrdenadaFlota = {
  pedidoId: string
  punto: PuntoFlota
  orden: number
}

export type GeometriaComunCadete = {
  cadeteId: string
  origen: PuntoFlota | null
  firmaItinerario: string
  paradas: readonly ParadaOrdenadaFlota[]
  proximaParadaId: string | null
  pedidoFocoId: string | null
  rutaPrincipalUnica: true
}

export type ProyeccionPublicaPedido = {
  pedidoId: string
  destino: PuntoFlota
  esProximaParada: boolean
  pedidosOcultos: number
  rutaPrincipalUnica: true
}

export type CapaRutaComun = {
  firmaTrazado: string
  origen: PuntoFlota | null
  geometria: readonly ParadaOrdenadaFlota[]
  cadetes: string[]
  polilineaUnica: true
}

function puntoValido(punto: PuntoFlota): boolean {
  return Array.isArray(punto) && punto.length >= 2 &&
    Number.isFinite(punto[0]) && Number.isFinite(punto[1]) &&
    Math.abs(punto[0]) <= 90 && Math.abs(punto[1]) <= 180
}

function normalizarPunto(punto: PuntoFlota): [number, number] {
  return [Math.round(punto[0] * 1e5) / 1e5, Math.round(punto[1] * 1e5) / 1e5]
}

function distanciaAproximadaM(a: PuntoFlota, b: PuntoFlota): number {
  const metrosLat = 111_320
  const metrosLng = metrosLat * Math.cos(((a[0] + b[0]) / 2) * Math.PI / 180)
  return Math.hypot((b[0] - a[0]) * metrosLat, (b[1] - a[1]) * metrosLng)
}

export function filtrarParadasActivas(pedidos: readonly ParadaPedidoFlota[]): ParadaPedidoFlota[] {
  const vistos = new Set<string>()
  const activas: ParadaPedidoFlota[] = []
  for (const pedido of pedidos) {
    if (!pedido || typeof pedido.pedidoId !== 'string' || !pedido.pedidoId.trim()) continue
    if (pedido.estado === 'entregado' || pedido.estado === 'cancelado') continue
    if (!puntoValido(pedido.punto)) continue
    if (vistos.has(pedido.pedidoId)) continue
    vistos.add(pedido.pedidoId)
    activas.push({
      pedidoId: pedido.pedidoId,
      punto: [pedido.punto[0], pedido.punto[1]],
      estado: pedido.estado,
      ...(Number.isFinite(pedido.orden) ? { orden: Number(pedido.orden) } : {}),
    })
  }
  return activas
}

export function ordenarSecuenciaParadas(
  origen: PuntoFlota | null,
  pedidos: readonly ParadaPedidoFlota[],
): ParadaOrdenadaFlota[] {
  const activas = filtrarParadasActivas(pedidos)
  const ordenExplicito = activas.every(p => Number.isFinite(p.orden))
  if (ordenExplicito) {
    return activas
      .map((p, indice) => ({ pedidoId: p.pedidoId, punto: p.punto, orden: Number(p.orden), indice }))
      .sort((a, b) => a.orden - b.orden || a.indice - b.indice)
      .map((p, indice) => ({ pedidoId: p.pedidoId, punto: p.punto, orden: indice + 1 }))
  }
  const restantes = [...activas]
  const resultado: ParadaOrdenadaFlota[] = []
  let actual = origen && puntoValido(origen) ? origen : null
  while (restantes.length) {
    let mejor = 0
    let mejorDistancia = Infinity
    for (let i = 0; i < restantes.length; i++) {
      const d = actual ? distanciaAproximadaM(actual, restantes[i].punto) : 0
      if (d < mejorDistancia || (d === mejorDistancia &&
          restantes[i].pedidoId.localeCompare(restantes[mejor].pedidoId) < 0)) {
        mejorDistancia = d
        mejor = i
      }
    }
    const elegido = restantes.splice(mejor, 1)[0]
    resultado.push({ pedidoId: elegido.pedidoId, punto: elegido.punto, orden: resultado.length + 1 })
    actual = elegido.punto
  }
  return resultado
}

export function firmaItinerarioCadete(
  cadeteId: string,
  origen: PuntoFlota | null,
  paradas: readonly ParadaOrdenadaFlota[],
): string {
  const partes = paradas.map(p => p.pedidoId + '@' + normalizarPunto(p.punto).join(','))
  return JSON.stringify([
    cadeteId,
    origen && puntoValido(origen) ? normalizarPunto(origen) : null,
    partes,
  ])
}

export function construirGeometriaComunCadete(
  cadete: { id: string; origen?: PuntoFlota | null; pedidoEnfocadoId?: string | null },
  pedidos: readonly ParadaPedidoFlota[],
): GeometriaComunCadete {
  const origen = cadete.origen && puntoValido(cadete.origen)
    ? [cadete.origen[0], cadete.origen[1]] as PuntoFlota
    : null
  const paradas = ordenarSecuenciaParadas(origen, pedidos)
  const proximaParadaId = paradas[0]?.pedidoId ?? null
  const focoValido = cadete.pedidoEnfocadoId &&
    paradas.some(p => p.pedidoId === cadete.pedidoEnfocadoId)
    ? cadete.pedidoEnfocadoId
    : null
  return {
    cadeteId: cadete.id,
    origen,
    firmaItinerario: firmaItinerarioCadete(cadete.id, origen, paradas),
    paradas,
    proximaParadaId,
    pedidoFocoId: focoValido ?? proximaParadaId,
    rutaPrincipalUnica: true,
  }
}

/**
 * Una sola polilínea por cadete: agrupa itinerarios idénticos para que el mapa
 * no dibuje líneas superpuestas de distintos cadetes.
 */
export function firmaTrazadoComun(
  origen: PuntoFlota | null,
  paradas: readonly ParadaOrdenadaFlota[],
): string {
  // La firma de trazado agrupa geometrías idénticas aunque los IDs de pedido
  // pertenezcan a clientes distintos; no expone IDs ni datos personales.
  const partes = paradas.map(p => normalizarPunto(p.punto).join(','))
  return JSON.stringify([
    origen && puntoValido(origen) ? normalizarPunto(origen) : null,
    partes,
  ])
}

/**
 * Una sola polilínea por trazado: agrupa itinerarios geométricamente idénticos
 * para que el mapa no dibuje líneas superpuestas de distintos cadetes.
 */
export function agruparPolilineasUnicas(
  geometrias: readonly GeometriaComunCadete[],
): CapaRutaComun[] {
  const porTrazado = new Map<string, CapaRutaComun>()
  for (const geometria of geometrias) {
    if (!geometria.paradas.length) continue
    const clave = firmaTrazadoComun(geometria.origen, geometria.paradas)
    const existente = porTrazado.get(clave)
    if (existente) {
      if (!existente.cadetes.includes(geometria.cadeteId)) existente.cadetes.push(geometria.cadeteId)
      continue
    }
    porTrazado.set(clave, {
      firmaTrazado: clave,
      origen: geometria.origen,
      geometria: geometria.paradas,
      cadetes: [geometria.cadeteId],
      polilineaUnica: true,
    })
  }
  return [...porTrazado.values()]
}

/**
 * Proyección mínima para el mapa público: sólo devuelve la parada del pedido
 * consultado; nunca el resto de paradas, pedidos ni coordenadas de otros clientes.
 */
export function proyectarItinerarioPublico(
  geometria: GeometriaComunCadete,
  pedidoPublicoId: string,
): ProyeccionPublicaPedido | null {
  const parada = geometria.paradas.find(p => p.pedidoId === pedidoPublicoId)
  if (!parada) return null
  return {
    pedidoId: parada.pedidoId,
    destino: [parada.punto[0], parada.punto[1]],
    esProximaParada: geometria.proximaParadaId === parada.pedidoId,
    pedidosOcultos: geometria.paradas.length - 1,
    rutaPrincipalUnica: true,
  }
}