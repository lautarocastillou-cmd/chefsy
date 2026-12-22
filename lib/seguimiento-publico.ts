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
  ultimoSelloGps: number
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
  gpsActivoConfirmado: boolean | null
  detencionFase: 'ninguna' | 'candidata' | 'confirmada'
  confirmacionesDetencion: number
  detencionProlongada: boolean
  respaldoConsultadoPara: number
  esperaProgramada: number
  consultaEnCurso: boolean
  pendiente: boolean
}

export type ContextoPedido = {
  conservarPunto: boolean
  conservarEstadoGps: boolean
  marcaGps: number
  cadeteCambio: boolean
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
  alPedido?: (datos: DatosSeguimiento, contexto: ContextoPedido) => void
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
  // Última posición válida aceptada (marca del servidor) y último sello GPS
  // conocido (incluye cambios de activación aunque no traigan coordenadas).
  let ultimoPunto = 0
  let ultimoSelloGps = 0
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
  let gpsActivoConfirmado: boolean | null = null
  let gpsInactivoDesde: number | null = null
  let detencionFase: 'ninguna' | 'candidata' | 'confirmada' = 'ninguna'
  let detencionInicio: number | null = null
  let confirmacionesDetencion = 0
  let cicloEconomicoDetencion = false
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

  const cancelarDetencion = () => {
    detencionFase = 'ninguna'
    detencionInicio = null
    confirmacionesDetencion = 0
    cicloEconomicoDetencion = false
  }

  const iniciarCandidataDetencion = () => {
    detencionFase = 'candidata'
    detencionInicio = ahora()
    confirmacionesDetencion = 1
    cicloEconomicoDetencion = false
    // La evidencia HTTP se compara entre respuestas posteriores a la detención.
    ultimoCrudoHttp = null
    movimientoHttp = null
  }

  const confirmarDetencion = () => {
    if (detencionFase === 'ninguna') return
    confirmacionesDetencion = Math.min(99, confirmacionesDetencion + 1)
    if (detencionFase === 'candidata' && confirmacionesDetencion >= 2) {
      detencionFase = 'confirmada'
    }
  }

  const detencionProlongada = () => {
    if (detencionFase !== 'confirmada') return false
    return confirmacionesDetencion >= 3 ||
      (detencionInicio !== null && ahora() - detencionInicio >= 90_000)
  }

  const esperaGpsInactivo = (transcurridoMs: number) => {
    if (!Number.isFinite(transcurridoMs) || transcurridoMs < 120_000) return 10_000
    if (transcurridoMs < 600_000) return 30_000
    return 60_000
  }

  const avisar = () => {
    if (
      !visible() || estado !== 'en_camino' || !cadeteAsignado ||
      canalGpsVigenteConectado !== true || gpsActivoConfirmado === false
    ) return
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
    cancelarDetencion()
  }

  const suspenderGps = () => {
    cerrarVivos()
    if (relojEscucha !== undefined) timers.clearInterval(relojEscucha)
    relojEscucha = undefined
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
    if (
      !activo || !visible() || estado !== 'en_camino' || !cadeteAsignado ||
      gpsActivoConfirmado === false || detencionFase !== 'ninguna'
    ) return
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

  const dibujarPunto = (punto: PuntoEnVivo, nombreOrigen: string) => {
    if (
      !activo || !visible() || estado !== 'en_camino' || !cadeteAsignado ||
      punto.cadete_id !== cadeteAsignado || punto.t <= ultimoSelloGps
    ) return
    if (nombreOrigen !== canalGpsVigente) {
      // Un punto del canal de mañana sólo puede promoverlo si el canal vigente
      // está sano (cambio de día normal). Si el vigente falló, el futuro no lo
      // rescata: sigue siendo un respaldo degradado.
      if (nombreOrigen !== canalGpsFuturo || canalGpsVigenteConectado !== true) return
      canalGpsVigente = nombreOrigen
      canalGpsFuturo = null
      recalcularCanalGps()
    }
    if (ultimoPuntoRealtime > 0 && punto.t > ultimoPuntoRealtime) {
      const diferencia = punto.t - ultimoPuntoRealtime
      if (diferencia <= 120_000) {
        diferenciasRealtime = [...diferenciasRealtime.slice(-4), diferencia]
      }
    }
    ultimoPuntoRealtime = Math.max(ultimoPuntoRealtime, punto.t)
    ultimoPunto = Math.max(ultimoPunto, punto.t)
    ultimoSelloGps = Math.max(ultimoSelloGps, punto.t)
    ultimaRecepcionRealtime = ahora()
    respaldoConsultadoPara = -1
    gpsActivoConfirmado = true
    gpsInactivoDesde = null
    intervaloEsperadoGpsMs = intervaloEsperadoGps(punto.intervalo, diferenciasRealtime)
    const movimiento = detectarMovimiento(ultimoCrudoRealtime, punto)
    movimientoRealtime = movimiento
    ultimoCrudoRealtime = {
      latitud: punto.latitud,
      longitud: punto.longitud,
      velocidad: punto.velocidad,
    }
    if (movimiento === true) {
      cancelarDetencion()
    } else if (movimiento === false) {
      if (detencionFase === 'ninguna') iniciarCandidataDetencion()
      else confirmarDetencion()
    }
    // Sólo se recupera la cadencia económica si el canal del pedido sigue sano
    // y el GPS vigente no está marcado como caído.
    if (canalPedidoConectado && canalGpsVigenteConectado !== false && !ocupado && !pendiente) {
      const economica = proxima ? 30000 : 45000
      if (detencionFase === 'candidata') {
        if (!cicloEconomicoDetencion) {
          if (esperaProgramada === 0 || esperaProgramada < economica) programar(economica)
          cicloEconomicoDetencion = true
        }
      } else if (detencionFase === 'confirmada') {
        const objetivo = detencionProlongada() ? 60000 : 45000
        if (esperaProgramada > 0 && esperaProgramada < objetivo) programar(objetivo)
      } else if (esperaProgramada > 0 && esperaProgramada !== economica) {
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
        if (punto) dibujarPunto(punto, nombre)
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
        } else if (canalGpsVigenteConectado === true) {
          avisar()
        }
        programarVigilancia()
      })
    }
    recalcularCanalGps()
    avisar()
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
    ultimoSelloGps = 0
    ultimoPuntoRealtime = 0
    ultimaRecepcionRealtime = null
    ultimaRecepcionHttp = null
    diferenciasRealtime = []
    ultimoCrudoRealtime = null
    ultimoCrudoHttp = null
    movimientoRealtime = null
    movimientoHttp = null
    gpsActivoConfirmado = null
    gpsInactivoDesde = null
    cancelarDetencion()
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
        if (estado === 'en_camino' && detencionFase !== 'ninguna' && gpsActivoConfirmado !== false) {
          // El servidor confirma que la representación no cambió: sin nueva
          // posición, es evidencia consistente de detención.
          confirmarDetencion()
        }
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
      // El reinicio por cambio de cadete ocurre ANTES de comparar sellos: el
      // cadete nuevo puede traer un updated_at más viejo que el anterior y aun
      // así su estado y coordenadas deben aplicarse como nueva asignación.
      const cadeteCambio = Boolean(cadeteAsignado && cadeteAsignado !== cadeteNuevo)
      if (cadeteCambio) resetearCadete()
      cadeteAsignado = cadeteNuevo
      const gpsT = Number(data.gps_t)
      const gpsTValido = Number.isFinite(gpsT) && gpsT > 0
      const coords = coordenadasValidas(data.cadete_coordenadas)
      const activoInformado = Boolean(data.cadete_gps_activo)
      const haySelloPrevio = ultimoSelloGps > 0
      const gpsMasNuevo = !haySelloPrevio || (gpsTValido && gpsT > ultimoSelloGps)
      const conservarEstadoGps = haySelloPrevio && !gpsMasNuevo
      if (gpsMasNuevo && gpsTValido) ultimoSelloGps = Math.max(ultimoSelloGps, gpsT)
      if (gpsMasNuevo) {
        if (!cadeteAsignado) {
          gpsActivoConfirmado = null
          gpsInactivoDesde = null
          cancelarDetencion()
        } else if (activoInformado) {
          gpsActivoConfirmado = true
          gpsInactivoDesde = null
        } else {
          if (gpsActivoConfirmado !== false) gpsInactivoDesde = ahora()
          gpsActivoConfirmado = false
          cancelarDetencion()
        }
      }
      const posicionHttpFresca = gpsMasNuevo && gpsTValido && activoInformado && coords !== null
      if (posicionHttpFresca && coords) {
        ultimaRecepcionHttp = ahora()
        movimientoHttp = detectarMovimiento(ultimoCrudoHttp, coords)
        ultimoCrudoHttp = coords
        if (detencionFase !== 'ninguna') {
          if (movimientoHttp === true) cancelarDetencion()
          else if (movimientoHttp === false) confirmarDetencion()
        }
      }
      const hayPosicionPrevia = ultimoPunto > 0
      const conservarPunto =
        hayPosicionPrevia && (
          !gpsMasNuevo || !gpsTValido || !activoInformado || coords === null ||
          detencionFase !== 'ninguna'
        )
      if (!conservarPunto && posicionHttpFresca && coords && gpsT > ultimoPunto) {
        ultimoPunto = gpsT
      }
      proxima = Boolean(data.es_proxima_entrega)
      fallos = 0
      opciones.alError?.(null)
      const requiereGps =
        estado === 'en_camino' && Boolean(cadeteAsignado) &&
        (data.tipoEntrega ?? 'delivery') === 'delivery'
      if (!requiereGps) suspenderGps()
      avisar()
      opciones.alPedido?.(data, { conservarPunto, conservarEstadoGps, marcaGps: ultimoPunto, cadeteCambio })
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
        let espera = esperaSeguimiento(
          estado, proxima, canalPedidoConectado, fallos,
          ultimaRecepcionRealtime ?? 0, ahoraMono,
          {
            intervaloEsperadoMs: intervaloEsperadoGpsMs,
            canalGpsVigenteConectado,
            detenido: movimientoRealtime === false,
          },
        )
        if (
          fallos === 0 && estado === 'en_camino' &&
          canalPedidoConectado && canalGpsVigenteConectado !== false
        ) {
          if (!cadeteAsignado) {
            // Sin cadete confirmado no hay GPS que seguir; el canal de cambios
            // del pedido avisa apenas se produzca una asignación.
            espera = 30000
          } else if (gpsActivoConfirmado === false) {
            espera = esperaGpsInactivo(ahoraMono - (gpsInactivoDesde ?? ahoraMono))
          } else if (detencionFase === 'confirmada') {
            espera = detencionProlongada() ? 60000 : 45000
          } else if (detencionFase === 'candidata') {
            if (!cicloEconomicoDetencion) {
              espera = proxima ? 30000 : 45000
              cicloEconomicoDetencion = true
            }
          }
        }
        const demora = pendiente && espera
          ? Math.max(200, 3200 - (ahoraMono - ultimo))
          : espera
        programar(demora)
        programarVigilancia()
      }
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
        ultimoSelloGps,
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
        gpsActivoConfirmado,
        detencionFase,
        confirmacionesDetencion,
        detencionProlongada: detencionProlongada(),
        respaldoConsultadoPara,
        esperaProgramada,
        consultaEnCurso: ocupado,
        pendiente,
      }
    },
  }
}
