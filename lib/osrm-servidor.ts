import {
  CIRCUITO_RUTAS,
  MAX_PUNTOS_RUTA,
  PRESUPUESTO_RUTAS,
  claveCoordenadasRuta,
  normalizarCoordenadasRuta,
  parsearRetryAfterMs,
  type CoordenadaRuta,
} from './rutas-comun'

export const PROVEEDORES_OSRM = {
  principal: 'https://routing.openstreetmap.de/routed-car',
  respaldo: 'https://router.project-osrm.org',
} as const

export type ProveedorOsrm = keyof typeof PROVEEDORES_OSRM
export type ProveedorUtilizado = ProveedorOsrm | 'cache' | 'ninguno'

export type MotivoFalloProveedor =
  | 'timeout'
  | 'http'
  | 'red'
  | 'json'
  | 'respuesta'
  | 'distancia'
  | 'geometria'

export type EstadoProxyOsrm =
  | 'ok'
  | 'cancelada'
  | 'sin-ruta'
  | 'entrada'
  | 'circuito'
  | 'timeout'
  | 'error'

export type ResultadoProxyOsrm = {
  estado: EstadoProxyOsrm
  proveedor: ProveedorUtilizado
  cache: 'HIT' | 'MISS'
  intentos: number
  duracionMs: number
  distance?: number
  coordinates?: [number, number][]
  permanente?: boolean
  motivo?: string
  falloPrincipal?: string
  retryAfterMs?: number
}

export type RespuestaHttpRuta = {
  ok: boolean
  status: number
  headers?: { get(nombre: string): string | null } | null
  json(): Promise<unknown>
}

export type FetchRuta = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<RespuestaHttpRuta>

export type RelojRutas = {
  ahora: () => number
  setTimeout: (fn: () => void, ms: number) => unknown
  clearTimeout: (id: unknown) => void
}

export type ConfiguracionProxyOsrm = {
  fetch?: FetchRuta
  reloj?: Partial<RelojRutas>
  presupuesto?: Partial<{
    proveedorPrincipalMs: number
    proveedorRespaldoMs: number
    proxyTotalMs: number
  }>
  circuito?: Partial<{
    umbralFallos: number
    aperturaInicialMs: number
    maximoMs: number
  }>
  cache?: {
    maxEntradas?: number
    ttlGeometriaMs?: number
    ttlDistanciaMs?: number
  }
  simplificarGeometria?: (coordenadas: [number, number][]) => [number, number][]
  basePrincipal?: string
  baseRespaldo?: string
}

export type MetricasProxyOsrm = {
  solicitudes: number
  cacheHits: number
  cacheMiss: number
  principalOk: number
  respaldoOk: number
  fallosPrincipal: number
  fallosRespaldo: number
  respuestasInvalidas: number
  timeouts: number
  circuitoAbierto: number
  sinRuta: number
  canceladas: number
  entrada: number
}

type CircuitoProveedor = {
  fallos: number
  abiertoHasta: number
  nivel: number
  sondaEnCurso: boolean
}

type DisponibilidadCircuito = {
  usar: boolean
  sonda: boolean
  esperaMs: number
}

type ResultadoIntento =
  | { tipo: 'ok'; distance: number; coordinates?: [number, number][]; duracionMs: number }
  | { tipo: 'cancelada'; duracionMs: number }
  | { tipo: 'sin-ruta'; duracionMs: number; codigo: string }
  | { tipo: 'entrada'; duracionMs: number; motivo: string }
  | { tipo: 'timeout'; duracionMs: number }
  | {
      tipo: 'proveedor'
      motivo: MotivoFalloProveedor
      duracionMs: number
      status?: number
      retryAfterMs?: number
    }

type EntradaCache = {
  distance: number
  coordinates?: [number, number][]
  timestamp: number
  ttlMs: number
}

function normalizarGeometriaProveedor(raw: unknown): [number, number][] | null {
  if (!Array.isArray(raw) || raw.length < 2) return null
  const resultado: [number, number][] = []
  for (const punto of raw) {
    if (!Array.isArray(punto) || punto.length < 2) return null
    const [lon, lat] = punto
    if (typeof lon !== 'number' || typeof lat !== 'number') return null
    if (
      !Number.isFinite(lon) || !Number.isFinite(lat) ||
      lon < -180 || lon > 180 || lat < -90 || lat > 90
    ) {
      return null
    }
    resultado.push([lon, lat])
  }
  return resultado
}

function leerRetryAfter(
  respuesta: RespuestaHttpRuta,
  ahoraMs: number,
): number | undefined {
  let valor: string | null = null
  try {
    valor = respuesta.headers?.get?.('Retry-After') ?? respuesta.headers?.get?.('retry-after') ?? null
  } catch {
    valor = null
  }
  const ms = parsearRetryAfterMs(valor, ahoraMs)
  return ms !== null ? ms : undefined
}

function esRespuestaInvalida(motivo: MotivoFalloProveedor | undefined) {
  return motivo === 'json' || motivo === 'respuesta' || motivo === 'distancia' || motivo === 'geometria'
}

/**
 * Proxy OSRM productivo con presupuesto acotado, fallback secuencial,
 * circuit breaker liviano por proveedor y caché en memoria de la instancia.
 *
 * El estado de los circuitos es local al proceso (en Vercel, por instancia).
 * No representa un circuit breaker global entre instancias ni regiones.
 */
export function crearProxyOsrm(configuracion: ConfiguracionProxyOsrm = {}) {
  const reloj: RelojRutas = {
    ahora: configuracion.reloj?.ahora ?? (() => Date.now()),
    setTimeout: configuracion.reloj?.setTimeout ?? ((fn, ms) => setTimeout(fn, ms)),
    clearTimeout: configuracion.reloj?.clearTimeout ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>)),
  }
  const fetchFn: FetchRuta = configuracion.fetch ?? ((url, init) => fetch(url, init) as unknown as Promise<RespuestaHttpRuta>)
  const presupuesto = {
    proveedorPrincipalMs: Math.max(1, Math.floor(configuracion.presupuesto?.proveedorPrincipalMs ?? PRESUPUESTO_RUTAS.proveedorPrincipalMs)),
    proveedorRespaldoMs: Math.max(1, Math.floor(configuracion.presupuesto?.proveedorRespaldoMs ?? PRESUPUESTO_RUTAS.proveedorRespaldoMs)),
    proxyTotalMs: Math.max(1, Math.floor(configuracion.presupuesto?.proxyTotalMs ?? PRESUPUESTO_RUTAS.proxyTotalMs)),
  }
  const circuitoConfig = {
    umbralFallos: Math.max(1, Math.floor(configuracion.circuito?.umbralFallos ?? CIRCUITO_RUTAS.umbralFallos)),
    aperturaInicialMs: Math.max(0, Math.floor(configuracion.circuito?.aperturaInicialMs ?? CIRCUITO_RUTAS.aperturaInicialMs)),
    maximoMs: Math.max(0, Math.floor(configuracion.circuito?.maximoMs ?? CIRCUITO_RUTAS.maximoMs)),
  }
  const maxCache = Math.max(1, Math.floor(configuracion.cache?.maxEntradas ?? 200))
  const ttlGeometriaMs = Math.max(1, Math.floor(configuracion.cache?.ttlGeometriaMs ?? 300_000))
  const ttlDistanciaMs = Math.max(1, Math.floor(configuracion.cache?.ttlDistanciaMs ?? 86_400_000))
  const bases: Record<ProveedorOsrm, string> = {
    principal: (configuracion.basePrincipal ?? PROVEEDORES_OSRM.principal).replace(/\/$/, ''),
    respaldo: (configuracion.baseRespaldo ?? PROVEEDORES_OSRM.respaldo).replace(/\/$/, ''),
  }
  const simplificarGeometria = configuracion.simplificarGeometria

  const circuitos: Record<ProveedorOsrm, CircuitoProveedor> = {
    principal: { fallos: 0, abiertoHasta: 0, nivel: 0, sondaEnCurso: false },
    respaldo: { fallos: 0, abiertoHasta: 0, nivel: 0, sondaEnCurso: false },
  }
  const cache = new Map<string, EntradaCache>()
  const metricas: MetricasProxyOsrm = {
    solicitudes: 0,
    cacheHits: 0,
    cacheMiss: 0,
    principalOk: 0,
    respaldoOk: 0,
    fallosPrincipal: 0,
    fallosRespaldo: 0,
    respuestasInvalidas: 0,
    timeouts: 0,
    circuitoAbierto: 0,
    sinRuta: 0,
    canceladas: 0,
    entrada: 0,
  }

  function evaluarCircuito(proveedor: ProveedorOsrm, ahoraMs: number): DisponibilidadCircuito {
    const estado = circuitos[proveedor]
    if (estado.abiertoHasta === 0) return { usar: true, sonda: false, esperaMs: 0 }
    if (ahoraMs < estado.abiertoHasta) {
      return { usar: false, sonda: false, esperaMs: estado.abiertoHasta - ahoraMs }
    }
    if (estado.sondaEnCurso) return { usar: false, sonda: false, esperaMs: 0 }
    return { usar: true, sonda: true, esperaMs: 0 }
  }

  function cerrarCircuito(proveedor: ProveedorOsrm, sonda: boolean) {
    // Un exito anterior al bloqueo no puede anular un Retry-After concurrente.
    if (!sonda && circuitos[proveedor].abiertoHasta !== 0) return
    circuitos[proveedor] = { fallos: 0, abiertoHasta: 0, nivel: 0, sondaEnCurso: false }
  }

  function liberarSonda(proveedor: ProveedorOsrm) {
    circuitos[proveedor].sondaEnCurso = false
  }

  function registrarFalloProveedor(
    proveedor: ProveedorOsrm,
    opciones: { sonda: boolean; retryAfterMs?: number; ahoraMs: number },
  ) {
    const estado = circuitos[proveedor]
    if (!opciones.sonda && estado.abiertoHasta !== 0) {
      if (opciones.retryAfterMs) estado.abiertoHasta = Math.max(estado.abiertoHasta, opciones.ahoraMs + opciones.retryAfterMs)
      return
    }
    estado.sondaEnCurso = false
    estado.fallos += 1
    if (opciones.sonda) {
      // Un fallo en la sonda confirma que el proveedor sigue caído:
      // el enfriamiento crece hasta el máximo configurado.
      estado.nivel = Math.min(2, estado.nivel + 1)
    }
    const cooldownBase = Math.min(
      circuitoConfig.maximoMs,
      circuitoConfig.aperturaInicialMs * (2 ** estado.nivel),
    )
    if (opciones.retryAfterMs !== undefined && opciones.retryAfterMs > 0) {
      const espera = Math.max(cooldownBase, opciones.retryAfterMs)
      estado.abiertoHasta = opciones.ahoraMs + espera
      estado.fallos = 0
      return
    }
    if (opciones.sonda || estado.fallos >= circuitoConfig.umbralFallos) {
      estado.abiertoHasta = opciones.ahoraMs + cooldownBase
      estado.fallos = 0
    }
  }

  function esperaMinimaCircuitos(ahoraMs: number): number | undefined {
    const esperas = (Object.keys(circuitos) as ProveedorOsrm[])
      .map((id) => circuitos[id].abiertoHasta - ahoraMs)
    if (esperas.some(ms => ms <= 0)) return undefined
    return Math.min(...esperas)
  }

  function leerCache(clave: string, ahoraMs: number): EntradaCache | null {
    const entrada = cache.get(clave)
    if (!entrada) return null
    if (ahoraMs - entrada.timestamp > entrada.ttlMs) {
      cache.delete(clave)
      return null
    }
    cache.delete(clave)
    cache.set(clave, entrada)
    return entrada
  }

  function guardarCache(
    clave: string,
    distance: number,
    coordinates: [number, number][] | undefined,
    conGeometria: boolean,
    ahoraMs: number,
  ) {
    if (conGeometria && !coordinates) return
    cache.delete(clave)
    cache.set(clave, {
      distance,
      ...(coordinates ? { coordinates } : {}),
      timestamp: ahoraMs,
      ttlMs: conGeometria ? ttlGeometriaMs : ttlDistanciaMs,
    })
    while (cache.size > maxCache) {
      const primera = cache.keys().next().value
      if (primera === undefined) break
      cache.delete(primera)
    }
  }

  async function consultarProveedor(
    proveedor: ProveedorOsrm,
    coordenadas: readonly CoordenadaRuta[],
    conGeometria: boolean,
    presupuestoMs: number,
    signalExterna: AbortSignal | undefined,
  ): Promise<ResultadoIntento> {
    const inicio = reloj.ahora()
    const duracion = () => Math.max(0, reloj.ahora() - inicio)
    if (signalExterna?.aborted) return { tipo: 'cancelada', duracionMs: duracion() }
    const cadena = coordenadas.map(([lon, lat]) => `${lon},${lat}`).join(';')
    const query = conGeometria ? 'overview=full&geometries=geojson' : 'overview=false'
    const url = `${bases[proveedor]}/route/v1/driving/${cadena}?${query}`

    const control = new AbortController()
    let abortadoPor: 'timeout' | 'cancelada' | null = null
    let temporizador: unknown = null
    const alCancelar = () => {
      abortadoPor = 'cancelada'
      control.abort()
    }
    signalExterna?.addEventListener('abort', alCancelar, { once: true })
    try {
      temporizador = reloj.setTimeout(() => {
        abortadoPor = 'timeout'
        control.abort()
      }, Math.max(1, Math.ceil(presupuestoMs)))

      const respuesta = await fetchFn(url, {
        headers: { 'User-Agent': 'ChefsyApp/1.0' },
        signal: control.signal,
      })

      if (control.signal.aborted) {
        const tipo = abortadoPor === 'cancelada' ? 'cancelada' : 'timeout'
        return { tipo, duracionMs: duracion() }
      }

      if (!respuesta.ok) {
        const retryAfterMs = leerRetryAfter(respuesta, reloj.ahora())
        if (respuesta.status === 400 || respuesta.status === 422) {
          // OSRM tambien devuelve NoSegment y NoRoute con HTTP 400.
          const error = await respuesta.json().catch(() => null) as { code?: string } | null
          if (control.signal.aborted) return { tipo: signalExterna?.aborted ? 'cancelada' : 'timeout', duracionMs: duracion() }
          if (error?.code === 'NoSegment' || error?.code === 'NoRoute') {
            return { tipo: 'sin-ruta', codigo: error.code, duracionMs: duracion() }
          }
          return { tipo: 'entrada', motivo: `http-${respuesta.status}`, duracionMs: duracion() }
        }
        return {
          tipo: 'proveedor',
          motivo: 'http',
          status: respuesta.status,
          retryAfterMs,
          duracionMs: duracion(),
        }
      }

      let datos: unknown
      try {
        datos = await respuesta.json()
      } catch (error) {
        if (control.signal.aborted || (error as { name?: string })?.name === 'AbortError') {
          const tipo = signalExterna?.aborted || abortadoPor === 'cancelada' ? 'cancelada' : 'timeout'
          return { tipo, duracionMs: duracion() }
        }
        return { tipo: 'proveedor', motivo: 'json', duracionMs: duracion() }
      }

      if (control.signal.aborted) {
        const tipo = signalExterna?.aborted || abortadoPor === 'cancelada' ? 'cancelada' : 'timeout'
        return { tipo, duracionMs: duracion() }
      }

      if (!datos || typeof datos !== 'object') {
        return { tipo: 'proveedor', motivo: 'respuesta', duracionMs: duracion() }
      }
      const cuerpo = datos as {
        code?: unknown
        routes?: Array<{
          distance?: unknown
          geometry?: { coordinates?: unknown }
        }>
      }
      const codigo = typeof cuerpo.code === 'string' ? cuerpo.code : null
      if (codigo === 'NoRoute' || codigo === 'NoSegment') {
        return { tipo: 'sin-ruta', codigo, duracionMs: duracion() }
      }
      if (
        codigo === 'InvalidQuery' ||
        codigo === 'InvalidUrl' ||
        codigo === 'InvalidOptions' ||
        codigo === 'InvalidValue'
      ) {
        return { tipo: 'entrada', motivo: codigo, duracionMs: duracion() }
      }
      if (codigo !== null && codigo !== 'Ok') {
        return { tipo: 'proveedor', motivo: 'respuesta', duracionMs: duracion() }
      }

      const ruta = Array.isArray(cuerpo.routes) ? cuerpo.routes[0] : null
      if (!ruta || typeof ruta !== 'object') {
        return { tipo: 'proveedor', motivo: 'respuesta', duracionMs: duracion() }
      }
      if (typeof ruta.distance !== 'number' || !Number.isFinite(ruta.distance) || ruta.distance < 0) {
        return { tipo: 'proveedor', motivo: 'distancia', duracionMs: duracion() }
      }

      let coordinates: [number, number][] | undefined
      if (conGeometria) {
        const crudas = normalizarGeometriaProveedor(ruta.geometry?.coordinates)
        if (!crudas) {
          return { tipo: 'proveedor', motivo: 'geometria', duracionMs: duracion() }
        }
        let preparadas: [number, number][] = crudas
        if (simplificarGeometria) {
          try {
            preparadas = simplificarGeometria(crudas)
          } catch {
            return { tipo: 'proveedor', motivo: 'geometria', duracionMs: duracion() }
          }
        }
        if (!Array.isArray(preparadas) || preparadas.length < 2) {
          return { tipo: 'proveedor', motivo: 'geometria', duracionMs: duracion() }
        }
        coordinates = preparadas
      }

      if (duracion() >= presupuestoMs) return { tipo: 'timeout', duracionMs: duracion() }
      return {
        tipo: 'ok',
        distance: ruta.distance / 1000,
        ...(coordinates ? { coordinates } : {}),
        duracionMs: duracion(),
      }
    } catch (error) {
      if (signalExterna?.aborted || abortadoPor === 'cancelada') {
        return { tipo: 'cancelada', duracionMs: duracion() }
      }
      if (abortadoPor === 'timeout') {
        return { tipo: 'timeout', duracionMs: duracion() }
      }
      if ((error as { name?: string })?.name === 'TimeoutError') {
        return { tipo: 'timeout', duracionMs: duracion() }
      }
      return { tipo: 'proveedor', motivo: 'red', duracionMs: duracion() }
    } finally {
      if (temporizador !== null) reloj.clearTimeout(temporizador)
      signalExterna?.removeEventListener('abort', alCancelar)
    }
  }

  async function resolverRuta(datos: {
    coordenadas: readonly CoordenadaRuta[]
    conGeometria: boolean
    signal?: AbortSignal
  }): Promise<ResultadoProxyOsrm> {
    const inicio = reloj.ahora()
    const duracion = () => Math.max(0, reloj.ahora() - inicio)
    const resultadoBase = (estado: EstadoProxyOsrm, extra: Partial<ResultadoProxyOsrm> = {}): ResultadoProxyOsrm => ({
      estado,
      proveedor: 'ninguno',
      cache: 'MISS',
      intentos: 0,
      duracionMs: duracion(),
      ...extra,
    })

    metricas.solicitudes++
    if (datos.signal?.aborted) {
      metricas.canceladas++
      return resultadoBase('cancelada', { permanente: true, motivo: 'cancelada' })
    }

    const coordenadas = normalizarCoordenadasRuta(datos.coordenadas, MAX_PUNTOS_RUTA)
    if (!coordenadas) {
      metricas.entrada++
      return resultadoBase('entrada', { permanente: true, motivo: 'coordenadas' })
    }

    const conGeometria = Boolean(datos.conGeometria)
    const clave = `${conGeometria ? 'g' : 'd'}:${claveCoordenadasRuta(coordenadas)}`
    const cacheado = leerCache(clave, inicio)
    if (cacheado) {
      metricas.cacheHits++
      return resultadoBase('ok', {
        proveedor: 'cache',
        cache: 'HIT',
        distance: cacheado.distance,
        ...(conGeometria && cacheado.coordinates ? { coordinates: cacheado.coordinates } : {}),
      })
    }
    metricas.cacheMiss++

    const deadline = inicio + presupuesto.proxyTotalMs
    let intentos = 0
    let falloPrincipal: string | undefined

    const dispPrincipal = evaluarCircuito('principal', reloj.ahora())
    if (dispPrincipal.usar) {
      const restante = deadline - reloj.ahora()
      if (restante <= 0) {
        metricas.timeouts++
        return resultadoBase('timeout', { motivo: 'presupuesto', falloPrincipal: 'timeout' })
      }
      const intentoPresupuesto = Math.min(presupuesto.proveedorPrincipalMs, restante)
      if (dispPrincipal.sonda) circuitos.principal.sondaEnCurso = true
      const respuesta = await consultarProveedor(
        'principal', coordenadas, conGeometria, intentoPresupuesto, datos.signal,
      )
      intentos++
      if (respuesta.tipo === 'ok') {
        cerrarCircuito('principal', dispPrincipal.sonda)
        metricas.principalOk++
        guardarCache(clave, respuesta.distance, respuesta.coordinates, conGeometria, reloj.ahora())
        return resultadoBase('ok', {
          proveedor: 'principal',
          distance: respuesta.distance,
          ...(respuesta.coordinates ? { coordinates: respuesta.coordinates } : {}),
          intentos,
        })
      }
      if (respuesta.tipo === 'cancelada') {
        if (dispPrincipal.sonda) liberarSonda('principal')
        metricas.canceladas++
        return resultadoBase('cancelada', { permanente: true, motivo: 'cancelada', intentos })
      }
      if (respuesta.tipo === 'sin-ruta') {
        cerrarCircuito('principal', dispPrincipal.sonda)
        metricas.sinRuta++
        return resultadoBase('sin-ruta', {
          permanente: true, motivo: respuesta.codigo, intentos, falloPrincipal: 'sin-ruta',
        })
      }
      if (respuesta.tipo === 'entrada') {
        cerrarCircuito('principal', dispPrincipal.sonda)
        metricas.entrada++
        return resultadoBase('entrada', {
          permanente: true, motivo: respuesta.motivo, intentos, falloPrincipal: 'entrada',
        })
      }

      falloPrincipal = respuesta.tipo === 'timeout' ? 'timeout' : respuesta.motivo
      if (respuesta.tipo === 'timeout') {
        metricas.timeouts++
      } else {
        metricas.fallosPrincipal++
        if (esRespuestaInvalida(respuesta.motivo)) metricas.respuestasInvalidas++
      }
      registrarFalloProveedor('principal', {
        sonda: dispPrincipal.sonda,
        retryAfterMs: respuesta.tipo === 'proveedor' ? respuesta.retryAfterMs : undefined,
        ahoraMs: reloj.ahora(),
      })
    } else {
      metricas.circuitoAbierto++
      falloPrincipal = 'circuito'
    }

    if (datos.signal?.aborted) {
      metricas.canceladas++
      return resultadoBase('cancelada', { permanente: true, motivo: 'cancelada', intentos, falloPrincipal })
    }

    const dispRespaldo = evaluarCircuito('respaldo', reloj.ahora())
    if (dispRespaldo.usar) {
      const restante = deadline - reloj.ahora()
      if (restante <= 0) {
        metricas.timeouts++
        return resultadoBase('timeout', { motivo: 'presupuesto', intentos, falloPrincipal })
      }
      const intentoPresupuesto = Math.min(presupuesto.proveedorRespaldoMs, restante)
      if (dispRespaldo.sonda) circuitos.respaldo.sondaEnCurso = true
      const respuesta = await consultarProveedor(
        'respaldo', coordenadas, conGeometria, intentoPresupuesto, datos.signal,
      )
      intentos++
      if (respuesta.tipo === 'ok') {
        cerrarCircuito('respaldo', dispRespaldo.sonda)
        metricas.respaldoOk++
        guardarCache(clave, respuesta.distance, respuesta.coordinates, conGeometria, reloj.ahora())
        return resultadoBase('ok', {
          proveedor: 'respaldo',
          distance: respuesta.distance,
          ...(respuesta.coordinates ? { coordinates: respuesta.coordinates } : {}),
          intentos,
          ...(falloPrincipal ? { falloPrincipal } : {}),
        })
      }
      if (respuesta.tipo === 'cancelada') {
        if (dispRespaldo.sonda) liberarSonda('respaldo')
        metricas.canceladas++
        return resultadoBase('cancelada', { permanente: true, motivo: 'cancelada', intentos, falloPrincipal })
      }
      if (respuesta.tipo === 'sin-ruta') {
        cerrarCircuito('respaldo', dispRespaldo.sonda)
        metricas.sinRuta++
        return resultadoBase('sin-ruta', {
          permanente: true, motivo: respuesta.codigo, intentos, falloPrincipal,
        })
      }
      if (respuesta.tipo === 'entrada') {
        cerrarCircuito('respaldo', dispRespaldo.sonda)
        metricas.entrada++
        return resultadoBase('entrada', {
          permanente: true, motivo: respuesta.motivo, intentos, falloPrincipal,
        })
      }

      if (respuesta.tipo === 'timeout') {
        metricas.timeouts++
      } else {
        metricas.fallosRespaldo++
        if (esRespuestaInvalida(respuesta.motivo)) metricas.respuestasInvalidas++
      }
      registrarFalloProveedor('respaldo', {
        sonda: dispRespaldo.sonda,
        retryAfterMs: respuesta.tipo === 'proveedor' ? respuesta.retryAfterMs : undefined,
        ahoraMs: reloj.ahora(),
      })
      const estado: EstadoProxyOsrm = respuesta.tipo === 'timeout' ? 'timeout' : 'error'
      return resultadoBase(estado, {
        retryAfterMs: esperaMinimaCircuitos(reloj.ahora()),
        motivo: respuesta.tipo === 'timeout' ? 'timeout' : respuesta.motivo,
        intentos,
        falloPrincipal,
      })
    }

    metricas.circuitoAbierto++
    const ambosAbiertos = !dispPrincipal.usar && !dispRespaldo.usar
    if (falloPrincipal === 'circuito' || ambosAbiertos) {
      return resultadoBase('circuito', {
        motivo: 'circuito',
        intentos,
        falloPrincipal,
        retryAfterMs: esperaMinimaCircuitos(reloj.ahora()),
      })
    }
    return resultadoBase('circuito', {
      motivo: 'circuito-respaldo',
      intentos,
      falloPrincipal,
      retryAfterMs: esperaMinimaCircuitos(reloj.ahora()),
    })
  }

  return {
    resolverRuta,
    metricas: (): MetricasProxyOsrm => ({ ...metricas }),
    estadoCircuitos: () => ({
      principal: { ...circuitos.principal },
      respaldo: { ...circuitos.respaldo },
    }),
  }
}

export type ProxyOsrm = ReturnType<typeof crearProxyOsrm>
