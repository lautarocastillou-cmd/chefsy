import type { Map as Mapa, Marker } from 'leaflet'

// Leaflet redondea el marcador a píxeles enteros. La interpolación conserva
// toda su precisión aunque el último cuadro todavía caiga en el mismo píxel.
const ultimoPixel = new WeakMap<Marker, { x: number; y: number; zoom: number }>()

export function moverMarcador(
  mapa: Mapa, marcador: Marker, lat: number, lng: number, seguir: boolean, final: boolean, subpixel = false,
) {
  const punto: [number, number] = [lat, lng]
  const proyectado = mapa.project(punto)
  const pixel = proyectado.round()
  if (subpixel) {
    // Leaflet posiciona el contenedor en píxeles enteros. Desplazar sólo su contenido.
    const contenido = marcador.getElement()?.firstElementChild as HTMLElement | null
    if (contenido) contenido.style.translate =
      (proyectado.x - pixel.x).toFixed(3) + 'px ' + (proyectado.y - pixel.y).toFixed(3) + 'px'
  }
  const zoom = mapa.getZoom()
  const previo = ultimoPixel.get(marcador)
  if (!final && previo?.zoom === zoom && previo.x === pixel.x && previo.y === pixel.y) return
  ultimoPixel.set(marcador, { x: pixel.x, y: pixel.y, zoom })
  marcador.setLatLng(punto)
  if (seguir) {
    // panTo también dispara moveend, actualiza el canvas y revisa los tiles.
    const centro = mapa.project(mapa.getCenter())
    const tolerancia = final ? 0.5 : 1.5
    if (Math.abs(centro.x - pixel.x) > tolerancia || Math.abs(centro.y - pixel.y) > tolerancia) {
      mapa.panTo(punto, { animate: false })
    }
  }
}

// Sólo recalcular la geometría en los cuadros que van a dibujarla.
export function tocaActualizarRuta(ahora: number, ultimo: number, ligero: boolean, final: boolean) {
  return final || ahora - ultimo >= (ligero ? 500 : 250)
}


export type MarcadorResincronizable = {
  getElement?: () => Element | null | undefined
  setStyle?: (estilo: Record<string, unknown>) => unknown
  getRadius?: () => number
  setRadius?: (radio: number) => unknown
  options?: Record<string, unknown>
}

type EstiloBaseCircle = {
  opacity: number
  fillOpacity: number
  color: unknown
  weight: number
  fillColor: unknown
  radius: number
}

const estiloBaseCircle = new WeakMap<object, EstiloBaseCircle>()

const obtenerEstiloBaseCircle = (marcador: MarcadorResincronizable): EstiloBaseCircle => {
  const clave = marcador as object
  const previo = estiloBaseCircle.get(clave)
  if (previo) return previo
  const opciones = marcador.options ?? {}
  const radio = typeof marcador.getRadius === 'function'
    ? marcador.getRadius()
    : Number(opciones.radius ?? 6)
  const base: EstiloBaseCircle = {
    opacity: typeof opciones.opacity === 'number' ? opciones.opacity : 1,
    fillOpacity: typeof opciones.fillOpacity === 'number' ? opciones.fillOpacity : 1,
    color: opciones.color ?? '#ffffff',
    weight: typeof opciones.weight === 'number' ? opciones.weight : 2,
    fillColor: opciones.fillColor,
    radius: Number.isFinite(radio) ? radio : 6,
  }
  estiloBaseCircle.set(clave, base)
  return base
}

const restaurarEstiloCircle = (marcador: MarcadorResincronizable) => {
  const base = obtenerEstiloBaseCircle(marcador)
  marcador.setStyle?.({
    opacity: base.opacity,
    fillOpacity: base.fillOpacity,
    color: base.color,
    weight: base.weight,
    ...(base.fillColor !== undefined ? { fillColor: base.fillColor } : {}),
  })
  marcador.setRadius?.(base.radius)
}

const esCircleVisual = (marcador: MarcadorResincronizable) =>
  typeof marcador.setStyle === 'function' &&
  typeof marcador.setRadius === 'function'

export function prefiereMovimientoReducido() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

const programarGlobal = (fn: () => void, ms: number) =>
  typeof window !== 'undefined' && typeof window.setTimeout === 'function'
    ? window.setTimeout(fn, ms)
    : globalThis.setTimeout(fn, ms)
const cancelarGlobal = (id: unknown) => {
  if (typeof window !== 'undefined' && typeof window.clearTimeout === 'function') {
    window.clearTimeout(id as number)
  } else {
    globalThis.clearTimeout(id as ReturnType<typeof setTimeout>)
  }
}

export type OpcionesSenalResincronizacion = {
  reducido?: boolean
  duracionMs?: number
  programar?: (fn: () => void, ms: number) => unknown
  cancelar?: (id: unknown) => void
}

type EstadoSenal = {
  token: number
  temporizador?: unknown
  cancelar: (id: unknown) => void
}

const senales = new WeakMap<object, EstadoSenal>()

/**
 * Señal visual breve cuando una recuperación grande resincroniza el marcador.
 * En DOM usa una animación CSS; con reduced-motion usa una marca estática sin
 * animación. En CircleMarker (canvas) aplica un halo estático temporal.
 */
export function senalarResincronizacion(
  marcador: MarcadorResincronizable,
  opciones: OpcionesSenalResincronizacion = {},
) {
  const clave = marcador as object
  const previa = senales.get(clave)
  if (previa) {
    previa.token++
    if (previa.temporizador !== undefined) previa.cancelar(previa.temporizador)
    senales.delete(clave)
  }
  const reducido = opciones.reducido ?? prefiereMovimientoReducido()
  const programar = opciones.programar ?? programarGlobal
  const cancelar = opciones.cancelar ?? cancelarGlobal
  const duracionMs = Math.max(16, opciones.duracionMs ?? 560)
  const el = marcador.getElement?.() as HTMLElement | null | undefined

  if (el && el.classList) {
    el.classList.remove('chefsy-gps-resync', 'chefsy-gps-resync-quieto')
    if (typeof el.getBoundingClientRect === 'function') el.getBoundingClientRect()
    el.classList.add(reducido ? 'chefsy-gps-resync-quieto' : 'chefsy-gps-resync')
  } else if (esCircleVisual(marcador)) {
    const base = obtenerEstiloBaseCircle(marcador)
    marcador.setStyle?.({
      opacity: base.opacity,
      fillOpacity: base.fillOpacity,
      color: '#fbbf24',
      weight: base.weight + 2,
    })
    marcador.setRadius?.(base.radius + 4)
  } else {
    return
  }

  const estado: EstadoSenal = { token: 1, temporizador: undefined, cancelar }
  senales.set(clave, estado)
  estado.temporizador = programar(() => {
    if (senales.get(clave) !== estado) return
    estado.temporizador = undefined
    senales.delete(clave)
    const actual = marcador.getElement?.() as HTMLElement | null | undefined
    if (actual && actual.classList) {
      actual.classList.remove('chefsy-gps-resync', 'chefsy-gps-resync-quieto')
    } else if (esCircleVisual(marcador)) {
      restaurarEstiloCircle(marcador)
    }
  }, duracionMs)
}

export type OpcionesTransicionResincronizacion = {
  reducido?: boolean
  salidaMs?: number
  entradaMs?: number
  programar?: (fn: () => void, ms: number) => unknown
  cancelar?: (id: unknown) => void
}

type EstadoTransicion = {
  token: number
  fase: 'salida' | 'entrada'
  temporizador?: unknown
  cancelar: (id: unknown) => void
  programar: (fn: () => void, ms: number) => unknown
  moverPendiente: () => void
}

const transiciones = new WeakMap<object, EstadoTransicion>()

/**
 * Transición controlada de recuperación compartida por los mapas reales
 * (Marker DOM) y el laboratorio (CircleMarker en canvas): desvanece el
 * marcador, mueve a la última posición confirmada cuando ya está oculto y lo
 * reaparece con el halo. Mientras dura la salida, las actualizaciones de
 * destino se acumulan en el movimiento pendiente sin cancelar ni reiniciar el
 * temporizador; al quedar oculto se aplica la última posición válida.
 */
export function resincronizarMarcador(
  marcador: MarcadorResincronizable,
  mover: () => void,
  opciones: OpcionesTransicionResincronizacion = {},
) {
  const clave = marcador as object
  const el = marcador.getElement?.() as HTMLElement | null | undefined
  const circle = !el && esCircleVisual(marcador) ? marcador : null
  const reducido = opciones.reducido ?? prefiereMovimientoReducido()
  const programar = opciones.programar ?? programarGlobal
  const cancelar = opciones.cancelar ?? cancelarGlobal

  if (!el && !circle) {
    cancelarResincronizacion(marcador)
    mover()
    senalarResincronizacion(marcador, { reducido, programar, cancelar })
    return
  }

  if (reducido) {
    cancelarResincronizacion(marcador)
    mover()
    senalarResincronizacion(marcador, { reducido: true, programar, cancelar })
    return
  }

  const existente = transiciones.get(clave)
  if (existente && existente.fase === 'salida') {
    // Otra resincronización durante la salida actualiza el destino pendiente
    // sin reiniciar el desvanecimiento ya iniciado.
    existente.moverPendiente = mover
    return
  }

  cancelarResincronizacion(marcador)
  const estado: EstadoTransicion = {
    token: 1,
    fase: 'salida',
    temporizador: undefined,
    cancelar,
    programar,
    moverPendiente: mover,
  }
  transiciones.set(clave, estado)
  const salidaMs = Math.max(0, opciones.salidaMs ?? 160)
  const entradaMs = Math.max(0, opciones.entradaMs ?? 280)

  if (el) {
    el.style.transition = 'opacity ' + salidaMs + 'ms ease-in'
    el.style.opacity = '0'
  } else if (circle) {
    obtenerEstiloBaseCircle(circle)
    circle.setStyle?.({ opacity: 0, fillOpacity: 0 })
  }

  estado.temporizador = programar(() => {
    if (transiciones.get(clave) !== estado) return
    estado.temporizador = undefined
    const moverOculto = estado.moverPendiente
    estado.fase = 'entrada'
    estado.moverPendiente = () => {}
    moverOculto()
    senalarResincronizacion(marcador, {
      reducido: false,
      programar,
      cancelar,
      ...(circle ? { duracionMs: entradaMs + 24 } : {}),
    })
    if (el) {
      el.style.transition = 'opacity ' + entradaMs + 'ms ease-out'
      el.style.opacity = '1'
    } else if (circle) {
      const base = obtenerEstiloBaseCircle(circle)
      circle.setStyle?.({ opacity: base.opacity, fillOpacity: base.fillOpacity })
    }
    estado.temporizador = programar(() => {
      if (transiciones.get(clave) !== estado) return
      estado.temporizador = undefined
      transiciones.delete(clave)
      if (el) {
        el.style.transition = ''
        el.style.opacity = ''
      } else if (circle) {
        restaurarEstiloCircle(circle)
      }
    }, entradaMs + 24)
  }, salidaMs)
}

/**
 * Consume un cuadro normal del marcador sin cancelar una transición en curso.
 * Durante la salida actualiza el destino pendiente (se moverá cuando el
 * marcador ya esté oculto); durante la entrada continúa el movimiento normal
 * conservando la opacidad y el halo. Devuelve true si la transición se hizo
 * cargo del movimiento.
 */
export function actualizarDestinoResincronizacion(
  marcador: MarcadorResincronizable | null | undefined,
  mover: () => void,
): boolean {
  if (!marcador) return false
  const estado = transiciones.get(marcador as object)
  if (!estado) return false
  if (estado.fase === 'salida') {
    estado.moverPendiente = mover
    return true
  }
  mover()
  return true
}

export function cancelarResincronizacion(
  marcador: MarcadorResincronizable | null | undefined,
) {
  if (!marcador) return
  const clave = marcador as object
  let hubo = false
  const transicion = transiciones.get(clave)
  if (transicion) {
    transicion.token++
    if (transicion.temporizador !== undefined) transicion.cancelar(transicion.temporizador)
    transicion.temporizador = undefined
    transiciones.delete(clave)
    hubo = true
  }
  const senal = senales.get(clave)
  if (senal) {
    senal.token++
    if (senal.temporizador !== undefined) senal.cancelar(senal.temporizador)
    senal.temporizador = undefined
    senales.delete(clave)
    hubo = true
  }
  if (!hubo) return
  const el = marcador.getElement?.() as HTMLElement | null | undefined
  if (el) {
    if (el.style) {
      el.style.transition = ''
      el.style.opacity = ''
    }
    el.classList?.remove('chefsy-gps-resync', 'chefsy-gps-resync-quieto')
  } else if (esCircleVisual(marcador)) {
    restaurarEstiloCircle(marcador)
  }
}
