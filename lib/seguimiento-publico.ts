import {
  detectarMovimiento,
  esperaRastreo,
  esperaSeguimiento,
  intervaloEsperadoGps,
  vencimientoRespaldo,
  type MuestraMovimiento,
} from './consumo'
import {
  leerCanalVigente,
  leerCanalesEnVivo,
  leerPuntoEnVivo,
  sincronizarCanales,
  type PuntoEnVivo,
} from './rastreo-en-vivo'

// Controlador del seguimiento público. Concentra las decisiones que antes
// vivían dentro del efecto de la página y las deja inyectables para probar
// temporizadores, red y canales con escenarios deterministas.
//
// Relojes separados a propósito:
//   - los tiempos del servidor (punto.t / gps_t) ordenan muestras y miden
//     cadencia;
//   - el reloj monotónico local (ahora) mide recepciones, umbrales y esperas.
// Nunca se compara una marca del servidor contra Date.now() del dispositivo.

export type RespuestaHttp = {
  status: number
  ok: boolean
  headers: { get(nombre: string): string | null }
  json(): Promise<any>
}

export type Temporizadores = {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(id: unknown): void
  setInterval(fn: () => void, ms: number): unknown
  clearInterval(id: unknown): void
}

export type CanalSeguimiento = {
  alPosicion(cb: (payload: unknown) => void): void
  alCambio(cb: () => void): void
  suscribir(cb: (estado: string) => void): void
  cerrar(): void
}

export type ClienteSeguimiento = {
  abrirCanal(nombre: string): CanalSeguimiento
}

export type DatosSeguimiento = Record<string, any>

export type DiagnosticoSeguimiento = {
  estado: string
  proxima: boolean
  fallos: number
  canalPedidoConectado: boolean
  canalGpsVigente: string | null
  canalGpsVigenteConectado: boolean | null
  canalGpsFuturo: string | null
  canalGpsFuturoConectado: boolean | null
  ultimoPunto: number
  ultimoPuntoRealtime: number
  ultimaRecepcionRealtime: number | null
  ultimaRecepcionHttp: number | null
  ultimaPosicionGpsValida: number | null
  edadRealtimeMs: number | null
  edadHttpMs: number | null
  edadGpsMs: number | null
  intervaloEsperadoGpsMs: number
  diferenciasRealtime: number[]
  movimientoRealtime: boolean | null
  movimientoHttp: boolean | null
  cadeteAsignado: string | null
  respaldoConsultadoPara: number
  esperaProgramada: number
  consultaEnCurso: boolean
  pendiente: boolean
}

export type OpcionesSeguimientoPublico = {
  pedidoId: string
  fetch: (url: string, init: RequestInit) => Promise<RespuestaHttp>
  crearCliente?: () => ClienteSeguimiento | null
  canalPedido: string
  ahora?: () => number
  visible?: () => boolean
  temporizadores?: Temporizadores
  avisarEscucha?: () => void
  alPedido?: (datos: DatosSeguimiento, contexto: { conservarPunto: boolean; marcaGps: number }) => void
  alPuntoEnVivo?: (punto: PuntoEnVivo) => void
  alLimpiarPedido?: () => void
  alError?: (mensaje: string | null) => void
  alReconectando?: (activo: boolean) => void
  alCargando?: (cargando: boolean) => void
  alFinalizarPedido?: (datos: DatosSeguimiento) => void
}

export type ControlSeguimiento = {
  reanudar: () => void
  cerrar: () => void
  diagnostico: () => DiagnosticoSeguimiento
}

const temporizadoresGlobales: Temporizadores = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms) as unknown as number,
  clearTimeout: (id) => globalThis.clearTimeout(id as number),
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms) as unknown as number,
  clearInterval: (id) => globalThis.clearInterval(id as number),
}

function relojMonotonico() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

function coordenadasValidas(raw: unknown): { latitud: number; longitud: number } | null {
  if (!raw || typeof raw !== 'object') return null
  const valor = raw as { latitud?: unknown; longitud?: unknown }
  if (valor.latitud === null || valor.latitud === undefined || valor.latitud === '') return null
  if (valor.longitud === null || valor.longitud === undefined || valor.longitud === '') return null
  if (typeof valor.latitud === 'boolean' || typeof valor.longitud === 'boolean') return null
  const latitud = Number(valor.latitud)
  const longitud = Number(valor.longitud)
  if (!Number.isFinite(latitud) || !Number.isFinite(longitud)) return null
  if (Math.abs(latitud) > 90 || Math.abs(longitud) > 180) return null
  return { latitud, longitud }
}

export function crearSeguimientoPublico(opciones: OpcionesSeguimientoPublico): ControlSeguimiento {
  const {
    pedidoId,
    fetch: pedirHttp,
    crearCliente,
    canalPedido,
    avisarEscucha,
  } = opciones
  const timers = opciones.temporizadores ?? temporizadoresGlobales
  const ahora = opciones.ahora ?? relojMonotonico
  const visible = opciones.visible ?? (() => typeof document === 'undefined' || !document.hidden)

  let activo = true
  let ocupado = false
  let pendiente = false
  let canalPedidoConectado = false
  let canalGpsVigente: string | null = null
  let canalGpsVigenteConectado: boolean | null = null
  let canalGpsFuturo: string | null = null
  let canalGpsFuturoConectado: boolean | null = null
  let estado = ''
  let proxima = false
  let fallos = 0
  let ultimo = -Infinity
  // Marca temporal del servidor de la última coordenada aceptada (cualquier
  // fuente). Evita retrocesos y respuestas HTTP atrasadas.
  let ultimoPunto = 0
  let ultimoPuntoRealtime = 0
  // Recepciones monotónicas locales, separadas por fuente.
  let ultimaRecepcionRealtime: number | null = null
  let ultimaRecepcionHttp: number | null = null
  let intervaloEsperadoGpsMs = 5000
  let diferenciasRealtime: number[] = []
  let movimientoRealtime: boolean | null = null
  let movimientoHttp: boolean | null = null
  let ultimoCrudoRealtime: MuestraMovimiento | null = null
  let ultimoCrudoHttp: MuestraMovimiento | null = null
  let cadeteAsignado: string | null = null
  let generacionSeguimiento = 0
  let respaldoConsultadoPara = -1
  let inicioEpisodio = ahora()
  let ultimoAvisoEscucha = -Infinity
  let esperaProgramada = 0
  let etag: string | null = null

  let reloj: unknown
  let relojVigilancia: unknown
  let relojEscucha: unknown
  let controladorConsulta: AbortController | undefined
  let cliente: ClienteSeguimiento | null = null
  let canalPedidoAbierto: CanalSeguimiento | undefined
  const vivos = new Map<string, CanalSeguimiento>()
  const estadosGps = new Map<string, boolean>()

  const avisar = () => {
    if (!visible() || estado !== 'en_camino') return
    const t = ahora()
    if (t - ultimoAvisoEscucha < 55_000) return
    ultimoAvisoEscucha = t
    avisarEscucha?.()
  }

  const cerrarVivos = () => {
    for (const canal of vivos.values()) canal.cerrar()
    vivos.clear()
    estadosGps.clear()
    canalGpsVigente = null
    canalGpsVigenteConectado = null
    canalGpsFuturo = null
    canalGpsFuturoConectado = null
  }

  const recalcularCanalGps = () => {
    const estadoDe = (nombre: string | null) => {
      if (!nombre) return null
      if (!vivos.has(nombre)) return false
      return estadosGps.get(nombre) ?? null
    }
    canalGpsVigenteConectado = estadoDe(canalGpsVigente)
    canalGpsFuturoConectado = estadoDe(canalGpsFuturo)
  }

  const programar = (ms: number) => {
    timers.clearTimeout(reloj)
    reloj = undefined
    esperaProgramada = Number.isFinite(ms) && ms > 0 ? ms : 0
    if (!activo || !visible() || !(ms > 0)) return
    reloj = timers.setTimeout(() => {
      reloj = undefined
      esperaProgramada = 0
      void consultar()
    }, ms)
  }

  const programarVigilancia = () => {
    timers.clearTimeout(relojVigilancia)
    relojVigilancia = undefined
    if (!activo || !visible() || estado !== 'en_camino') return
    // Sin una recepción real por Realtime no hay modo económico que vigilar:
    // el respaldo ya corre en cadencia corta (5/10 s).
    if (ultimaRecepcionRealtime === null) return
    const base = ultimaRecepcionRealtime
    if (respaldoConsultadoPara === base) return
    const falta = vencimientoRespaldo(
      base, ahora(), intervaloEsperadoGpsMs, movimientoRealtime === false,
    )
    relojVigilancia = timers.setTimeout(() => {
      relojVigilancia = undefined
      dispararVigilancia()
    }, falta)
  }

  const dispararVigilancia = () => {
    if (!activo || !visible() || estado !== 'en_camino' || ocupado) return
    if (ultimaRecepcionRealtime === null) return
    const base = ultimaRecepcionRealtime
    if (respaldoConsultadoPara === base) return
    respaldoConsultadoPara = base
    timers.clearTimeout(reloj)
    reloj = undefined
    esperaProgramada = 0
    void consultar()
  }

  const dibujarPunto = (punto: PuntoEnVivo) => {
    if (
      !activo || !visible() || estado !== 'en_camino' || !cadeteAsignado ||
      punto.cadete_id !== cadeteAsignado || punto.t <= ultimoPunto
    ) return
    if (ultimoPuntoRealtime > 0 && punto.t > ultimoPuntoRealtime) {
      const diferencia = punto.t - ultimoPuntoRealtime
      if (diferencia <= 120_000) {
        diferenciasRealtime = [...diferenciasRealtime.slice(-4), diferencia]
      }
    }
    ultimoPuntoRealtime = Math.max(ultimoPuntoRealtime, punto.t)
    ultimoPunto = Math.max(ultimoPunto, punto.t)
    ultimaRecepcionRealtime = ahora()
    respaldoConsultadoPara = -1
    intervaloEsperadoGpsMs = intervaloEsperadoGps(punto.intervalo, diferenciasRealtime)
    movimientoRealtime = detectarMovimiento(ultimoCrudoRealtime, punto)
    ultimoCrudoRealtime = {
      latitud: punto.latitud,
      longitud: punto.longitud,
      velocidad: punto.velocidad,
    }
    // Si el respaldo había dejado un reloj corto (5/10 s) y Realtime volvió,
    // se recupera de inmediato la cadencia económica sin consultas extra.
    if (!ocupado && !pendiente) {
      const economica = proxima ? 30000 : 45000
      if (esperaProgramada > 0 && esperaProgramada < economica) {
        programar(economica)
      }
    }
    opciones.alPuntoEnVivo?.(punto)
    programarVigilancia()
  }

  const sincronizarCanalesGps = (nombres: string[], vigenteCabecera: string | null) => {
    if (!cliente) return
    const vigente = leerCanalVigente(vigenteCabecera, nombres)
    if (vigente) canalGpsVigente = vigente
    if (nombres.length) {
      canalGpsFuturo = nombres.find((n) => n !== canalGpsVigente) ?? null
    }
    if (relojEscucha === undefined && nombres.length) {
      relojEscucha = timers.setInterval(avisar, 60_000)
    }
    avisar()
    const { agregar, quitar } = sincronizarCanales([...vivos.keys()], nombres)
    for (const nombre of quitar) {
      const canalVivo = vivos.get(nombre)
      if (canalVivo) {
        vivos.delete(nombre)
        canalVivo.cerrar()
      }
      estadosGps.delete(nombre)
    }
    for (const nombre of agregar) {
      const canalVivo = cliente.abrirCanal(nombre)
      vivos.set(nombre, canalVivo)
      canalVivo.alPosicion((payload) => {
        if (vivos.get(nombre) !== canalVivo) return
        const punto = leerPuntoEnVivo(payload)
        if (punto) dibujarPunto(punto)
      })
      canalVivo.alCambio(() => {
        if (!activo || vivos.get(nombre) !== canalVivo) return
        pendiente = true
        if (!ocupado) programar(Math.max(150, 3200 - (ahora() - ultimo)))
      })
      canalVivo.suscribir((evento) => {
        if (vivos.get(nombre) !== canalVivo) return
        if (evento === 'SUBSCRIBED') estadosGps.set(nombre, true)
        else if (evento === 'CHANNEL_ERROR' || evento === 'TIMED_OUT' || evento === 'CLOSED') {
          estadosGps.set(nombre, false)
        } else return
        recalcularCanalGps()
        if (canalGpsVigenteConectado === false && !ocupado) {
          programar(esperaRastreo(estado, proxima, canalPedidoConectado, fallos))
        }
        programarVigilancia()
      })
    }
    recalcularCanalGps()
  }

  const detener = () => {
    timers.clearTimeout(reloj)
    reloj = undefined
    esperaProgramada = 0
    timers.clearTimeout(relojVigilancia)
    relojVigilancia = undefined
    if (relojEscucha !== undefined) timers.clearInterval(relojEscucha)
    relojEscucha = undefined
    canalPedidoAbierto?.cerrar()
    canalPedidoAbierto = undefined
    canalPedidoConectado = false
  }

  const nuevaSesion = () => {
    generacionSeguimiento++
    controladorConsulta?.abort()
    controladorConsulta = undefined
    ocupado = false
    timers.clearTimeout(reloj)
    reloj = undefined
    esperaProgramada = 0
    timers.clearTimeout(relojVigilancia)
    relojVigilancia = undefined
  }

  const resetearCadete = () => {
    ultimoPunto = 0
    ultimoPuntoRealtime = 0
    ultimaRecepcionRealtime = null
    ultimaRecepcionHttp = null
    diferenciasRealtime = []
    ultimoCrudoRealtime = null
    ultimoCrudoHttp = null
    movimientoRealtime = null
    movimientoHttp = null
    intervaloEsperadoGpsMs = 5000
    respaldoConsultadoPara = -1
    inicioEpisodio = ahora()
    ultimoAvisoEscucha = -Infinity
  }

  async function consultar() {
    if (
      !activo || !visible() || ocupado ||
      !esperaRastreo(estado, proxima, canalPedidoConectado)
    ) return
    const generacion = generacionSeguimiento
    const ctrl = new AbortController()
    controladorConsulta = ctrl
    const corte = timers.setTimeout(() => ctrl.abort(), 15000)
    pendiente = false
    ocupado = true
    ultimo = ahora()
    try {
      const res = await pedirHttp(
        '/api/public/rastreo?id=' + encodeURIComponent(pedidoId) + '&vista=seguimiento',
        {
          cache: 'no-store',
          signal: ctrl.signal,
          headers: etag ? { 'If-None-Match': etag } : undefined,
        },
      )
      if (!activo || generacion !== generacionSeguimiento) return
      const nombresCanal = leerCanalesEnVivo(res.headers.get('X-Canal-Vivo'))
      sincronizarCanalesGps(
        nombresCanal,
        leerCanalVigente(res.headers.get('X-Canal-Vivo-Vigente'), nombresCanal),
      )
      if (res.status === 304 && etag) {
        opciones.alReconectando?.(false)
        fallos = 0
        opciones.alError?.(null)
        return
      }
      const data = await res.json()
      if (!activo || generacion !== generacionSeguimiento) return
      if (!res.ok) {
        if ([401, 403, 404, 410].includes(res.status)) {
          etag = null
          estado = ''
          opciones.alLimpiarPedido?.()
        }
        throw new Error(data?.error || 'Error al obtener el pedido')
      }
      opciones.alReconectando?.(false)
      etag = res.headers.get('ETag')
      estado = data.estado
      const cadeteNuevo = data.cadete_id == null ? null : String(data.cadete_id).trim().toLowerCase()
      const gpsT = Number(data.gps_t)
      const gpsTValido = Number.isFinite(gpsT) && gpsT > 0
      const coords = coordenadasValidas(data.cadete_coordenadas)
      const posicionHttpValida = gpsTValido && coords !== null
      const conservarPunto =
        estado === 'en_camino' && Boolean(data.cadete_gps_activo) &&
        cadeteAsignado === cadeteNuevo &&
        (
          ultimoPunto > (Number.isFinite(gpsT) ? gpsT : Number.POSITIVE_INFINITY) ||
          !posicionHttpValida
        )
      if (cadeteAsignado && cadeteAsignado !== cadeteNuevo) resetearCadete()
      cadeteAsignado = cadeteNuevo
      if (coords && posicionHttpValida && gpsT > ultimoPunto) {
        registrarMuestraHttp(gpsT, coords)
      }
      proxima = Boolean(data.es_proxima_entrega)
      fallos = 0
      opciones.alError?.(null)
      opciones.alPedido?.(data, { conservarPunto, marcaGps: ultimoPunto })
      if (estado === 'entregado' || estado === 'cancelado') {
        cerrarVivos()
        detener()
        opciones.alFinalizarPedido?.(data)
      }
    } catch (err) {
      if (generacion !== generacionSeguimiento || !activo) return
      fallos++
      if (estado === 'en_camino') opciones.alReconectando?.(true)
      else opciones.alError?.(err instanceof Error ? err.message : 'No se pudo actualizar el seguimiento.')
    } finally {
      timers.clearTimeout(corte)
      if (controladorConsulta === ctrl) controladorConsulta = undefined
      if (generacion === generacionSeguimiento && activo) {
        ocupado = false
        opciones.alCargando?.(false)
        const ahoraMono = ahora()
        const baseVigia = ultimaRecepcionRealtime ?? inicioEpisodio
        if (
          estado === 'en_camino' &&
          vencimientoRespaldo(baseVigia, ahoraMono, intervaloEsperadoGpsMs, movimientoRealtime === false) === 0
        ) {
          respaldoConsultadoPara = baseVigia
        }
        const espera = esperaSeguimiento(
          estado, proxima, canalPedidoConectado, fallos,
          ultimaRecepcionRealtime ?? 0, ahoraMono,
          {
            intervaloEsperadoMs: intervaloEsperadoGpsMs,
            canalGpsVigenteConectado,
            detenido: movimientoRealtime === false,
          },
        )
        const demora = pendiente && espera
          ? Math.max(200, 3200 - (ahoraMono - ultimo))
          : espera
        programar(demora)
        programarVigilancia()
      }
    }
  }

  function registrarMuestraHttp(
    tServidor: number,
    muestra: { latitud: number; longitud: number; velocidad?: number | null },
  ) {
    ultimoPunto = Math.max(ultimoPunto, tServidor)
    ultimaRecepcionHttp = ahora()
    movimientoHttp = detectarMovimiento(ultimoCrudoHttp, muestra)
    ultimoCrudoHttp = {
      latitud: muestra.latitud,
      longitud: muestra.longitud,
      velocidad: muestra.velocidad ?? null,
    }
  }

  function reanudar() {
    if (!activo) return
    if (!visible()) {
      nuevaSesion()
      detener()
      cerrarVivos()
      return
    }
    if (!esperaRastreo(estado, proxima, canalPedidoConectado)) return
    nuevaSesion()
    if (!canalPedidoAbierto && cliente) {
      const nuevo = cliente.abrirCanal(canalPedido)
      canalPedidoAbierto = nuevo
      nuevo.alCambio(() => {
        if (canalPedidoAbierto !== nuevo) return
        pendiente = true
        if (!ocupado) programar(Math.max(150, 3200 - (ahora() - ultimo)))
      })
      nuevo.suscribir((evento) => {
        if (canalPedidoAbierto !== nuevo) return
        canalPedidoConectado = evento === 'SUBSCRIBED'
        if (!canalPedidoConectado && !ocupado) {
          programar(esperaRastreo(estado, proxima, false, fallos))
        }
      })
    }
    if (!ocupado) void consultar()
  }

  // El cliente se crea una sola vez; si el entorno no tiene configuración de
  // Supabase queda null y el seguimiento sigue por su reloj de respaldo.
  cliente = crearCliente ? crearCliente() : null
  reanudar()

  return {
    reanudar,
    cerrar: () => {
      activo = false
      generacionSeguimiento++
      controladorConsulta?.abort()
      controladorConsulta = undefined
      detener()
      cerrarVivos()
      timers.clearTimeout(reloj)
      timers.clearTimeout(relojVigilancia)
      if (relojEscucha !== undefined) timers.clearInterval(relojEscucha)
      reloj = undefined
      relojVigilancia = undefined
      relojEscucha = undefined
    },
    diagnostico: () => {
      const t = ahora()
      const recepcionesValidas = [ultimaRecepcionRealtime, ultimaRecepcionHttp].filter(
        (valor): valor is number => valor !== null,
      )
      const ultimaPosicionGpsValida = recepcionesValidas.length ? Math.max(...recepcionesValidas) : null
      return {
        estado,
        proxima,
        fallos,
        canalPedidoConectado,
        canalGpsVigente,
        canalGpsVigenteConectado,
        canalGpsFuturo,
        canalGpsFuturoConectado,
        ultimoPunto,
        ultimoPuntoRealtime,
        ultimaRecepcionRealtime,
        ultimaRecepcionHttp,
        ultimaPosicionGpsValida,
        edadRealtimeMs: ultimaRecepcionRealtime === null ? null : t - ultimaRecepcionRealtime,
        edadHttpMs: ultimaRecepcionHttp === null ? null : t - ultimaRecepcionHttp,
        edadGpsMs: ultimaPosicionGpsValida === null ? null : t - ultimaPosicionGpsValida,
        intervaloEsperadoGpsMs,
        diferenciasRealtime: [...diferenciasRealtime],
        movimientoRealtime,
        movimientoHttp,
        cadeteAsignado,
        respaldoConsultadoPara,
        esperaProgramada,
        consultaEnCurso: ocupado,
        pendiente,
      }
    },
  }
}
