import { REINTENTOS_RUTA } from './rutas-comun'

export type ResultadoIntentoRuta<T> =
  | { ok: true; valor: T }
  | { ok: false; permanente?: boolean; retryAfterMs?: number; cambioOrigen?: () => boolean }

export type EntornoSchedulerRuta = {
  ahora?: () => number
  esVisible?: () => boolean
  estaEnLinea?: () => boolean
  setTimeout?: (fn: () => void, ms: number) => unknown
  clearTimeout?: (id: unknown) => void
  rng?: () => number
  suscribirEventos?: (oyentes: {
    alCambiarVisibilidad: () => void
    alCambiarConexion: () => void
  }) => () => void
}

export type ConfiguracionRecuperadorRuta<T> = {
  solicitar: (signal: AbortSignal, meta: { intento: number }) => Promise<ResultadoIntentoRuta<T>>
  alExito: (valor: T, meta: { intento: number }) => void
  alFallar?: (resultado: { permanente?: boolean; retryAfterMs?: number }, meta: { intento: number; proximoMs: number | null }) => void
  alDescartar?: () => void
  entorno?: EntornoSchedulerRuta
}

export type DiagnosticoRecuperadorRuta = {
  activo: boolean
  necesitaRuta: boolean
  enVuelo: boolean
  programado: boolean
  intentosFallidos: number
  bloqueadoHasta: number
  generacion: number
}

export type RecuperadorRuta = {
  solicitar: () => Promise<void>
  revisarOrigen: () => void
  invalidar: (conservarBloqueo?: boolean) => void
  detener: () => void
  diagnostico: () => DiagnosticoRecuperadorRuta
}

/**
 * Espera acotada para reintentar una ruta sin geometría válida:
 * 3 s, 8 s, 20 s y luego 45-60 s sostenidos. El jitter moderado evita
 * que varias pestañas reintenten exactamente en el mismo instante.
 */
export function esperaReintentoRuta(
  intento: number,
  rng: () => number = Math.random,
): number {
  const numero = Math.max(0, Math.floor(intento))
  const aleatorio = Math.max(0, Math.min(1, rng()))
  if (numero >= REINTENTOS_RUTA.inicialesMs.length) {
    const rango = REINTENTOS_RUTA.sostenidoMaxMs - REINTENTOS_RUTA.sostenidoMinMs
    return Math.round(REINTENTOS_RUTA.sostenidoMinMs + aleatorio * rango)
  }
  const base = REINTENTOS_RUTA.inicialesMs[numero]
  const factor = 1 - REINTENTOS_RUTA.jitter / 2 + aleatorio * REINTENTOS_RUTA.jitter
  return Math.max(1000, Math.min(REINTENTOS_RUTA.sostenidoMaxMs, Math.round(base * factor)))
}

function entornoPorDefecto(): Required<Omit<EntornoSchedulerRuta, 'suscribirEventos'>> {
  return {
    ahora: () => performance.now(),
    esVisible: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
    estaEnLinea: () => typeof navigator === 'undefined' || navigator.onLine !== false,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
    rng: Math.random,
  }
}

function suscribirEventosNavegador(oyentes: {
  alCambiarVisibilidad: () => void
  alCambiarConexion: () => void
}): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return () => {}
  const visibilidad = () => oyentes.alCambiarVisibilidad()
  const conexion = () => oyentes.alCambiarConexion()
  document.addEventListener('visibilitychange', visibilidad)
  window.addEventListener('online', conexion)
  window.addEventListener('offline', conexion)
  return () => {
    document.removeEventListener('visibilitychange', visibilidad)
    window.removeEventListener('online', conexion)
    window.removeEventListener('offline', conexion)
  }
}

/**
 * Controlador compartido de recuperación de rutas:
 * - una única solicitud lógica en vuelo;
 * - backoff con jitter acotado;
 * - suspensión en pestaña oculta o sin conexión;
 * - reintento al recuperar visibilidad/conexión si aún falta la ruta;
 * - invalidación por generación para descartar respuestas tardías;
 * - cancelación real mediante AbortController.
 */
export function crearRecuperadorRuta<T>(
  configuracion: ConfiguracionRecuperadorRuta<T>,
): RecuperadorRuta {
  const base = entornoPorDefecto()
  const entorno = configuracion.entorno ?? {}
  const ahora = entorno.ahora ?? base.ahora
  const esVisible = entorno.esVisible ?? base.esVisible
  const estaEnLinea = entorno.estaEnLinea ?? base.estaEnLinea
  const programarTiempo = entorno.setTimeout ?? base.setTimeout
  const cancelarTiempo = entorno.clearTimeout ?? base.clearTimeout
  const rng = entorno.rng ?? base.rng
  const suscribir = entorno.suscribirEventos ?? suscribirEventosNavegador

  let activo = true
  let generacion = 0
  let necesitaRuta = false
  let intentosFallidos = 0
  let bloqueadoHasta = 0
  let cambioOrigen: (() => boolean) | undefined
  let bloqueoPermanente = false
  let temporizador: unknown | null = null
  let controlador: AbortController | null = null
  let promesaActual: Promise<void> | null = null

  const limpiarTemporizador = () => {
    if (temporizador !== null) {
      cancelarTiempo(temporizador)
      temporizador = null
    }
  }

  const abortarVuelo = () => {
    generacion++
    limpiarTemporizador()
    const vuelo = controlador
    controlador = null
    promesaActual = null
    if (vuelo) vuelo.abort()
  }

  function programar(ms: number) {
    limpiarTemporizador()
    if (!activo || !necesitaRuta) return
    if (!esVisible() || !estaEnLinea()) return
    temporizador = programarTiempo(() => {
      temporizador = null
      if (!activo || !necesitaRuta) return
      if (!esVisible() || !estaEnLinea()) return
      const restanteBloqueo = bloqueadoHasta - ahora()
      if (restanteBloqueo > 0) {
        programar(restanteBloqueo)
        return
      }
      void iniciarIntento()
    }, Math.max(0, Math.min(2_147_483_647, Math.ceil(ms))))
  }

  function iniciarIntento(): Promise<void> {
    if (!activo || !necesitaRuta) return Promise.resolve()
    if (promesaActual) return promesaActual
    if (!esVisible() || !estaEnLinea()) return Promise.resolve()
    const restanteBloqueo = bloqueadoHasta - ahora()
    if (restanteBloqueo > 0) {
      programar(restanteBloqueo)
      return Promise.resolve()
    }
    limpiarTemporizador()

    const gen = generacion
    const ctrl = new AbortController()
    controlador = ctrl
    const intento = intentosFallidos
    const titular: { promesa?: Promise<void> } = {}

    titular.promesa = (async () => {
      try {
        const resultado = await configuracion.solicitar(ctrl.signal, { intento })
        if (!activo || gen !== generacion || ctrl.signal.aborted) {
          configuracion.alDescartar?.()
          return
        }
        if (resultado.ok) {
          intentosFallidos = 0
          bloqueadoHasta = 0
          bloqueoPermanente = false
          necesitaRuta = false
          limpiarTemporizador()
          configuracion.alExito(resultado.valor, { intento })
          return
        }
        const retryAfter = typeof resultado.retryAfterMs === 'number' &&
          Number.isFinite(resultado.retryAfterMs) && resultado.retryAfterMs > 0
          ? resultado.retryAfterMs
          : 0
        if (retryAfter > 0) {
          bloqueadoHasta = Math.max(bloqueadoHasta, ahora() + retryAfter)
        }
        if (resultado.permanente) {
          cambioOrigen = resultado.cambioOrigen
          bloqueoPermanente = true
          necesitaRuta = false
          limpiarTemporizador()
          configuracion.alFallar?.(resultado, { intento, proximoMs: null })
          return
        }
        const esperaBase = esperaReintentoRuta(intentosFallidos, rng)
        intentosFallidos += 1
        const restante = Math.max(0, bloqueadoHasta - ahora())
        const proximoMs = Math.max(esperaBase, restante)
        configuracion.alFallar?.(resultado, { intento, proximoMs })
        programar(proximoMs)
      } catch {
        if (
          gen !== generacion || !activo || ctrl.signal.aborted
        ) {
          if (ctrl.signal.aborted && gen === generacion && activo) {
            configuracion.alDescartar?.()
          }
          return
        }
        const esperaBase = esperaReintentoRuta(intentosFallidos, rng)
        intentosFallidos += 1
        const restante = Math.max(0, bloqueadoHasta - ahora())
        const proximoMs = Math.max(esperaBase, restante)
        configuracion.alFallar?.({}, { intento, proximoMs })
        programar(proximoMs)
      }
    })().finally(() => {
      if (controlador === ctrl) controlador = null
      if (promesaActual === titular.promesa) promesaActual = null
    })

    promesaActual = titular.promesa
    return titular.promesa
  }

  function reintentarAhora() {
    if (!activo || !necesitaRuta) return
    if (!esVisible() || !estaEnLinea()) return
    if (controlador || promesaActual) return
    limpiarTemporizador()
    const restante = bloqueadoHasta - ahora()
    if (restante > 0) {
      programar(restante)
      return
    }
    void iniciarIntento()
  }

  const desuscribir = suscribir({
    alCambiarVisibilidad: () => {
      if (esVisible()) {
        reintentarAhora()
      } else {
        abortarVuelo()
      }
    },
    alCambiarConexion: () => {
      if (estaEnLinea()) {
        reintentarAhora()
      } else {
        abortarVuelo()
      }
    },
  })

  const solicitar = (): Promise<void> => {
    if (!activo || bloqueoPermanente) return Promise.resolve()
    if (promesaActual) return promesaActual
    if (necesitaRuta && temporizador !== null) return Promise.resolve()
    necesitaRuta = true
    const restanteBloqueo = bloqueadoHasta - ahora()
    if (restanteBloqueo > 0) {
      programar(restanteBloqueo)
      return Promise.resolve()
    }
    if (!esVisible() || !estaEnLinea()) {
      limpiarTemporizador()
      return Promise.resolve()
    }
    return iniciarIntento()
  }

  const invalidar = (conservarBloqueo = false) => {
    generacion++
    limpiarTemporizador()
    const vuelo = controlador
    controlador = null
    promesaActual = null
    if (vuelo) vuelo.abort()
    necesitaRuta = false
    intentosFallidos = 0
    if (!conservarBloqueo) bloqueadoHasta = 0
    bloqueoPermanente = false
    cambioOrigen = undefined
  }

  let detenido = false
  const detener = () => {
    if (detenido) return
    detenido = true
    activo = false
    invalidar()
    desuscribir()
  }

  return {
    solicitar,
    revisarOrigen: () => {
      if (!activo || !bloqueoPermanente || !cambioOrigen?.()) return
      bloqueoPermanente = false
      void solicitar()
    },
    invalidar,
    detener,
    diagnostico: () => ({
      activo,
      necesitaRuta,
      enVuelo: Boolean(controlador || promesaActual),
      programado: temporizador !== null,
      intentosFallidos,
      bloqueadoHasta,
      generacion,
    }),
  }
}
