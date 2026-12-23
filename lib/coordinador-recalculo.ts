export type PuntoRuta = readonly [number, number]

export type DatosSolicitudRuta = {
  origen: PuntoRuta
  destino: PuntoRuta
  paradas?: readonly PuntoRuta[]
  firmaItinerario?: string
  motivo?: string
}

export type SolicitudProveedorRuta = {
  clave: string
  viajeId: string
  cadeteId?: string
  pedidoId?: string
  firmaItinerario: string
  origen: PuntoRuta
  destino: PuntoRuta
  paradas: readonly PuntoRuta[]
  motivo?: string
  signal: AbortSignal
}

export type MotivoFalloRecalculo =
  | 'presupuesto'
  | 'timeout'
  | 'circuito'
  | 'error'
  | 'invalida'
  | 'geometria-invalida'

export type ResultadoSolicitudRuta = {
  estado: 'ok' | 'cache' | 'compartida' | 'fallback' | 'descartada'
  puntos: readonly PuntoRuta[]
  clave: string
  generacion: number
  motivoFallo?: MotivoFalloRecalculo
  error?: string
  solicitudEnviada: boolean
  recalculados: number
}

export type ConfiguracionCoordinadorRecalculo = {
  solicitarRuta: (solicitud: SolicitudProveedorRuta) => Promise<readonly PuntoRuta[]>
  limiteConcurrencia?: number
  timeoutMs?: number
  maxCache?: number
  maxPuntosGeometria?: number
  umbralCircuitoFallos?: number
  cooldownCircuitoMs?: number
  maxRecalculosPorViaje?: number
  ahora?: () => number
}

export type MetricasCoordinador = {
  solicitudes: number
  solicitudesRed: number
  cacheHits: number
  deduplicadas: number
  timeouts: number
  errores: number
  circuitoAbierto: number
  presupuestoAgotado: number
  respuestasDescartadas: number
  geometriasEnCache: number
  enVuelo: number
}

export type OpcionesViaje = {
  id: string
  cadeteId?: string
  pedidoId?: string
  firmaItinerario: string
  presupuestoRecalculos?: number
}

export type ViajeCoordinado = {
  readonly id: string
  readonly cadeteId?: string
  readonly pedidoId?: string
  readonly firmaItinerario: string
  readonly generacion: number
  readonly rutaActual: readonly PuntoRuta[] | null
  /** Intentos admitidos, incluso si el proveedor falla. Los duplicados en vuelo cuentan una vez. */
  readonly recalculados: number
  readonly presupuestoRecalculos: number
  solicitarInicial: (datos: DatosSolicitudRuta) => Promise<ResultadoSolicitudRuta>
  solicitarRecalculo: (datos: DatosSolicitudRuta) => Promise<ResultadoSolicitudRuta>
  cambiarItinerario: (firmaItinerario: string) => void
  invalidar: () => void
  geometriaRestanteDesde: (punto: PuntoRuta) => readonly PuntoRuta[]
}

export type CoordinadorRecalculo = {
  crearViaje: (opciones: OpcionesViaje) => ViajeCoordinado
  obtenerViaje: (id: string) => ViajeCoordinado | undefined
  invalidarViaje: (id: string) => void
  invalidarCadete: (cadeteId: string) => void
  invalidarPedido: (pedidoId: string) => void
  metricas: () => MetricasCoordinador
  limpiarCache: () => void
  esperarPendientes: () => Promise<void>
  recortarGeometriaDesdePunto: (ruta: readonly PuntoRuta[], punto: PuntoRuta) => readonly PuntoRuta[]
}

const ESCALA_LAT = 111_320

function validarPunto(punto: PuntoRuta, etiqueta: string): PuntoRuta {
  if (!Array.isArray(punto) || punto.length < 2) throw new Error(etiqueta + ' inválido')
  const lat = Number(punto[0])
  const lng = Number(punto[1])
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new Error(etiqueta + ' fuera de rango')
  }
  return [lat, lng]
}

function redondear(punto: PuntoRuta): [number, number] {
  return [Math.round(punto[0] * 1e5) / 1e5, Math.round(punto[1] * 1e5) / 1e5]
}

export function claveRutaCoordinador(
  origen: PuntoRuta,
  destino: PuntoRuta,
  paradas: readonly PuntoRuta[] = [],
): string {
  const o = validarPunto(origen, 'Origen')
  const d = validarPunto(destino, 'Destino')
  const p = paradas.map((punto, i) => validarPunto(punto, 'Parada ' + (i + 1)))
  return JSON.stringify([redondear(o), ...p.map(redondear), redondear(d)])
}

function normalizarGeometria(
  puntos: readonly PuntoRuta[],
  maxPuntosGeometria: number,
): readonly PuntoRuta[] {
  if (!Array.isArray(puntos) || puntos.length < 2) {
    throw new Error('La geometría debe tener al menos dos puntos')
  }
  const validados: PuntoRuta[] = []
  for (let i = 0; i < puntos.length; i++) {
    validados.push(validarPunto(puntos[i], 'Punto ' + (i + 1)))
  }
  if (validados.length <= maxPuntosGeometria) return validados
  const reducidos: PuntoRuta[] = []
  for (let i = 0; i < maxPuntosGeometria; i++) {
    const indice = Math.round(i * (validados.length - 1) / (maxPuntosGeometria - 1))
    const punto = validados[indice]
    const ultimo = reducidos[reducidos.length - 1]
    if (!ultimo || ultimo[0] !== punto[0] || ultimo[1] !== punto[1]) {
      reducidos.push([punto[0], punto[1]])
    }
  }
  return reducidos.length >= 2 ? reducidos : [validados[0], validados[validados.length - 1]]
}

/**
 * Recorta una geometría desde la proyección del punto actual: devuelve el
 * punto proyectado y el resto del camino, reutilizando lo ya recorrido sin
 * volver a pedir esa parte al servidor de rutas.
 */
export function recortarGeometriaDesdePunto(
  ruta: readonly PuntoRuta[],
  punto: PuntoRuta,
): readonly PuntoRuta[] {
  if (!Array.isArray(ruta) || ruta.length < 2) return []
  let p: PuntoRuta
  try {
    p = validarPunto(punto, 'Punto')
  } catch {
    return []
  }
  const metrosLng = ESCALA_LAT * Math.cos(p[0] * Math.PI / 180)
  let mejorDistancia = Infinity
  let mejorSegmento = 0
  let mejorProyeccion: [number, number] = [ruta[0][0], ruta[0][1]]
  for (let i = 1; i < ruta.length; i++) {
    const a = ruta[i - 1]
    const b = ruta[i]
    const ax = (a[1] - p[1]) * metrosLng
    const ay = (a[0] - p[0]) * ESCALA_LAT
    const bx = (b[1] - p[1]) * metrosLng
    const by = (b[0] - p[0]) * ESCALA_LAT
    const dx = bx - ax
    const dy = by - ay
    const largo2 = dx * dx + dy * dy
    let t = 0
    if (largo2 > 0) {
      t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / largo2))
    }
    const d = Math.hypot(ax + t * dx, ay + t * dy)
    if (d < mejorDistancia) {
      mejorDistancia = d
      mejorSegmento = i - 1
      const tLat = (a[0] + (b[0] - a[0]) * t)
      const tLng = (a[1] + (b[1] - a[1]) * t)
      mejorProyeccion = [tLat, tLng]
    }
  }
  const resto = ruta.slice(mejorSegmento + 1).map(q => [q[0], q[1]] as PuntoRuta)
  return [[mejorProyeccion[0], mejorProyeccion[1]], ...resto]
}

type EstadoInternoViaje = {
  id: string
  cadeteId?: string
  pedidoId?: string
  firmaItinerario: string
  generacion: number
  recalculados: number
  presupuestoRecalculos: number
  rutaActual: readonly PuntoRuta[] | null
  claves: Set<string>
}

export function crearCoordinadorRecalculo(
  configuracion: ConfiguracionCoordinadorRecalculo,
): CoordinadorRecalculo {
  if (typeof configuracion.solicitarRuta !== 'function') {
    throw new Error('Coordinador requiere solicitarRuta')
  }
  const limiteConcurrencia = Math.max(1, Math.floor(configuracion.limiteConcurrencia ?? 2))
  const timeoutMs = Math.max(1, Math.floor(configuracion.timeoutMs ?? 5000))
  const maxCache = Math.max(1, Math.floor(configuracion.maxCache ?? 64))
  const maxPuntosGeometria = Math.max(2, Math.floor(configuracion.maxPuntosGeometria ?? 5000))
  const umbralCircuitoFallos = Math.max(1, Math.floor(configuracion.umbralCircuitoFallos ?? 3))
  const cooldownCircuitoMs = Math.max(0, Math.floor(configuracion.cooldownCircuitoMs ?? 30_000))
  const maxRecalculosPorViaje = Math.max(0, Math.floor(configuracion.maxRecalculosPorViaje ?? 3))
  const ahora = configuracion.ahora ?? (() => Date.now())

  const objetosViaje = new Map<string, ViajeCoordinado>()
  const cache = new Map<string, readonly PuntoRuta[]>()
  const enVuelo = new Map<string, Promise<{ ok: boolean; puntos: readonly PuntoRuta[]; motivoFallo?: MotivoFalloRecalculo; error?: string }>>()
  const cola: (() => void)[] = []
  let activas = 0
  let fallosConsecutivos = 0
  let circuitoAbiertoHasta = 0

  const metricas: MetricasCoordinador = {
    solicitudes: 0,
    solicitudesRed: 0,
    cacheHits: 0,
    deduplicadas: 0,
    timeouts: 0,
    errores: 0,
    circuitoAbierto: 0,
    presupuestoAgotado: 0,
    respuestasDescartadas: 0,
    geometriasEnCache: 0,
    enVuelo: 0,
  }

  const actualizarMetricas = () => {
    metricas.geometriasEnCache = cache.size
    metricas.enVuelo = enVuelo.size
  }

  const leerCache = (clave: string): readonly PuntoRuta[] | null => {
    const valor = cache.get(clave)
    if (!valor) return null
    cache.delete(clave)
    cache.set(clave, valor)
    return valor
  }
  const guardarCache = (clave: string, puntos: readonly PuntoRuta[]) => {
    if (cache.has(clave)) cache.delete(clave)
    cache.set(clave, puntos)
    while (cache.size > maxCache) {
      const primera = cache.keys().next().value
      if (primera === undefined) break
      cache.delete(primera)
    }
    actualizarMetricas()
  }
  const borrarClavesViaje = (viaje: EstadoInternoViaje) => {
    for (const clave of viaje.claves) cache.delete(clave)
    viaje.claves.clear()
    actualizarMetricas()
  }

  const programar = <T>(tarea: () => Promise<T>): Promise<T> => new Promise<T>((resolve, reject) => {
    const ejecutar = () => {
      activas++
      Promise.resolve().then(tarea).then(resolve, reject).finally(() => {
        activas--
        const siguiente = cola.shift()
        if (siguiente) siguiente()
      })
    }
    if (activas < limiteConcurrencia) ejecutar()
    else cola.push(ejecutar)
  })

  const ejecutarSolicitudRed = async (
    solicitud: SolicitudProveedorRuta,
  ): Promise<{ ok: boolean; puntos: readonly PuntoRuta[]; motivoFallo?: MotivoFalloRecalculo; error?: string }> => {
    if (ahora() < circuitoAbiertoHasta) {
      metricas.circuitoAbierto++
      return { ok: false, puntos: [], motivoFallo: 'circuito', error: 'Circuito abierto' }
    }
    return programar(async () => {
      if (ahora() < circuitoAbiertoHasta) {
        metricas.circuitoAbierto++
        return { ok: false, puntos: [], motivoFallo: 'circuito', error: 'Circuito abierto' }
      }
      metricas.solicitudesRed++
      actualizarMetricas()
      const control = new AbortController()
      let temporizador: ReturnType<typeof setTimeout> | null = null
      const promesaTimeout = new Promise<never>((_, reject) => {
        temporizador = setTimeout(() => {
          control.abort()
          reject({ motivoFallo: 'timeout' as const })
        }, timeoutMs)
      })
      try {
        const crudos = await Promise.race([
          Promise.resolve().then(() => configuracion.solicitarRuta({ ...solicitud, signal: control.signal })),
          promesaTimeout,
        ])
        if (temporizador) clearTimeout(temporizador)
        let puntos: readonly PuntoRuta[]
        try {
          puntos = normalizarGeometria(crudos, maxPuntosGeometria)
        } catch (error) {
          metricas.errores++
          fallosConsecutivos++
          if (fallosConsecutivos >= umbralCircuitoFallos) circuitoAbiertoHasta = ahora() + cooldownCircuitoMs
          return {
            ok: false,
            puntos: [],
            motivoFallo: 'geometria-invalida',
            error: String((error as Error)?.message || error),
          }
        }
        fallosConsecutivos = 0
        return { ok: true, puntos }
      } catch (error: unknown) {
        if (temporizador) clearTimeout(temporizador)
        const motivo = (error as { motivoFallo?: MotivoFalloRecalculo })?.motivoFallo === 'timeout'
          ? 'timeout'
          : 'error'
        if (motivo === 'timeout') metricas.timeouts++
        else metricas.errores++
        fallosConsecutivos++
        if (fallosConsecutivos >= umbralCircuitoFallos) circuitoAbiertoHasta = ahora() + cooldownCircuitoMs
        return {
          ok: false,
          puntos: [],
          motivoFallo: motivo,
          error: motivo === 'timeout' ? 'Timeout de solicitud de ruta' : String((error as Error)?.message || error),
        }
      } finally {
        actualizarMetricas()
      }
    })
  }

  const obtenerGeometria = (
    clave: string,
    solicitud: SolicitudProveedorRuta,
  ): { promesa: ReturnType<typeof ejecutarSolicitudRed>; compartida: boolean } => {
    const existente = enVuelo.get(clave)
    if (existente) {
      metricas.deduplicadas++
      actualizarMetricas()
      return { promesa: existente, compartida: true }
    }
    const promesaBase = ejecutarSolicitudRed(solicitud)
    const promesa: ReturnType<typeof ejecutarSolicitudRed> = promesaBase.finally(() => {
      if (enVuelo.get(clave) === promesa) enVuelo.delete(clave)
      actualizarMetricas()
    })
    enVuelo.set(clave, promesa)
    actualizarMetricas()
    return { promesa, compartida: false }
  }

  const crearViaje = (opciones: OpcionesViaje): ViajeCoordinado => {
    if (!opciones.id) throw new Error('El viaje requiere id')
    const existenteObjeto = objetosViaje.get(opciones.id)
    if (existenteObjeto) return existenteObjeto
    const firmaInicial = opciones.firmaItinerario || 'sin-firma'
    const estado: EstadoInternoViaje = {
      id: opciones.id,
      cadeteId: opciones.cadeteId,
      pedidoId: opciones.pedidoId,
      firmaItinerario: firmaInicial,
      generacion: 0,
      recalculados: 0,
      presupuestoRecalculos: Math.max(
        0,
        Math.floor(opciones.presupuestoRecalculos ?? maxRecalculosPorViaje),
      ),
      rutaActual: null,
      claves: new Set(),
    }
    let ultimaClave = ''
    let secuencia = 0

    const invalidarInterno = () => {
      ultimaClave = ''
      estado.generacion++
      estado.rutaActual = null
      borrarClavesViaje(estado)
    }

    const solicitar = async (
      datos: DatosSolicitudRuta,
      esRecalculo: boolean,
    ): Promise<ResultadoSolicitudRuta> => {
      metricas.solicitudes++
      if (datos.firmaItinerario && datos.firmaItinerario !== estado.firmaItinerario) {
        estado.firmaItinerario = datos.firmaItinerario
        invalidarInterno()
      }
      const gen = estado.generacion
      const fallback = (motivoFallo: MotivoFalloRecalculo, error?: string): ResultadoSolicitudRuta => ({
        estado: 'fallback',
        puntos: [],
        clave: '',
        generacion: gen,
        motivoFallo,
        error,
        solicitudEnviada: false,
        recalculados: estado.recalculados,
      })
      let clave: string
      let origen: PuntoRuta
      let destino: PuntoRuta
      let paradas: PuntoRuta[]
      try {
        origen = validarPunto(datos.origen, 'Origen')
        destino = validarPunto(datos.destino, 'Destino')
        paradas = (datos.paradas ?? []).map((p, i) => validarPunto(p, 'Parada ' + (i + 1)))
        clave = claveRutaCoordinador(origen, destino, paradas)
      } catch (error) {
        return fallback('invalida', String((error as Error)?.message || error))
      }

      // Reservar antes de ceder el control. Un intento rechazado no invalida
      // la respuesta de una solicitud que sí fue admitida.
      const repetida = ultimaClave === clave && enVuelo.has(clave)
      if (esRecalculo && !repetida) {
        if (estado.recalculados >= estado.presupuestoRecalculos) {
          metricas.presupuestoAgotado++
          return fallback('presupuesto', 'Presupuesto de recálculos agotado')
        }
        estado.recalculados++
      }
      if (!repetida) secuencia++
      const turno = secuencia
      ultimaClave = clave
      const enCache = leerCache(clave)
      if (enCache) {
        metricas.cacheHits++
        actualizarMetricas()
        estado.rutaActual = enCache
        estado.claves.add(clave)
        return {
          estado: 'cache',
          puntos: enCache,
          clave,
          generacion: gen,
          solicitudEnviada: false,
          recalculados: estado.recalculados,
        }
      }

      const { promesa, compartida } = obtenerGeometria(clave, {
        clave,
        viajeId: estado.id,
        cadeteId: estado.cadeteId,
        pedidoId: estado.pedidoId,
        firmaItinerario: estado.firmaItinerario,
        origen,
        destino,
        paradas,
        motivo: datos.motivo,
        signal: new AbortController().signal,
      })
      const resultado = await promesa
      if (estado.generacion !== gen || turno !== secuencia) {
        actualizarMetricas()
        metricas.respuestasDescartadas++
        return {
          estado: 'descartada',
          puntos: [],
          clave,
          generacion: gen,
          motivoFallo: 'invalida',
          solicitudEnviada: false,
          recalculados: estado.recalculados,
        }
      }
      if (!resultado.ok) {
        return {
          estado: 'fallback',
          puntos: [],
          clave,
          generacion: gen,
          motivoFallo: resultado.motivoFallo ?? 'error',
          error: resultado.error,
          solicitudEnviada: !compartida,
          recalculados: estado.recalculados,
        }
      }
      // Sólo un consumidor vigente puede incorporar la respuesta a la caché.
      guardarCache(clave, resultado.puntos)
      estado.rutaActual = resultado.puntos
      estado.claves.add(clave)
      return {
        estado: compartida ? 'compartida' : 'ok',
        puntos: resultado.puntos,
        clave,
        generacion: gen,
        solicitudEnviada: !compartida,
        recalculados: estado.recalculados,
      }
    }

    const viaje: ViajeCoordinado = {
      id: estado.id,
      cadeteId: estado.cadeteId,
      pedidoId: estado.pedidoId,
      get firmaItinerario() { return estado.firmaItinerario },
      get generacion() { return estado.generacion },
      get rutaActual() { return estado.rutaActual },
      get recalculados() { return estado.recalculados },
      get presupuestoRecalculos() { return estado.presupuestoRecalculos },
      solicitarInicial: datos => solicitar(datos, false),
      solicitarRecalculo: datos => solicitar(datos, true),
      cambiarItinerario: nuevaFirma => {
        if (nuevaFirma === estado.firmaItinerario) return
        estado.firmaItinerario = nuevaFirma
        invalidarInterno()
      },
      invalidar: invalidarInterno,
      geometriaRestanteDesde: punto => estado.rutaActual
        ? recortarGeometriaDesdePunto(estado.rutaActual, punto)
        : [],
    }
    objetosViaje.set(opciones.id, viaje)
    return viaje
  }

  const invalidarViaje = (id: string) => {
    objetosViaje.get(id)?.invalidar()
  }
  const invalidarCadete = (cadeteId: string) => {
    for (const viaje of objetosViaje.values()) {
      if (viaje.cadeteId === cadeteId) viaje.invalidar()
    }
  }
  const invalidarPedido = (pedidoId: string) => {
    for (const viaje of objetosViaje.values()) {
      if (viaje.pedidoId === pedidoId) viaje.invalidar()
    }
  }

  return {
    crearViaje,
    obtenerViaje: id => objetosViaje.get(id),
    invalidarViaje,
    invalidarCadete,
    invalidarPedido,
    metricas: () => {
      actualizarMetricas()
      return { ...metricas }
    },
    limpiarCache: () => {
      cache.clear()
      actualizarMetricas()
    },
    esperarPendientes: async () => {
      while (enVuelo.size > 0) {
        await Promise.allSettled([...enVuelo.values()])
        await new Promise(resolve => setTimeout(resolve, 0))
      }
    },
    recortarGeometriaDesdePunto,
  }
}
