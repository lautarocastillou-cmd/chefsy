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


/** Señal visual breve cuando una recuperación grande resincroniza el marcador. */
export function senalarResincronizacion(marcador: Pick<Marker, 'getElement'>) {
  const el = marcador.getElement?.() as HTMLElement | null
  if (!el) return
  el.classList.remove('chefsy-gps-resync')
  el.getBoundingClientRect()
  el.classList.add('chefsy-gps-resync')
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
  temporizador?: unknown
  cancelar: (id: unknown) => void
}

const transiciones = new WeakMap<object, EstadoTransicion>()

const programarGlobal = (fn: () => void, ms: number) =>
  typeof window !== 'undefined' ? window.setTimeout(fn, ms) : globalThis.setTimeout(fn, ms)
const cancelarGlobal = (id: unknown) => {
  if (typeof window !== 'undefined') window.clearTimeout(id as number)
  else globalThis.clearTimeout(id as ReturnType<typeof setTimeout>)
}

/**
 * Transición controlada de recuperación: desvanece el marcador, mueve a la
 * posición confirmada cuando ya está oculto y lo reaparece con el halo. Si
 * llega una muestra nueva, otra resincronización o se desmonta el mapa, la
 * transición pendiente se cancela sin aplicar el movimiento viejo.
 */
export function resincronizarMarcador(
  marcador: Pick<Marker, 'getElement'>,
  mover: () => void,
  opciones: OpcionesTransicionResincronizacion = {},
) {
  const el = marcador.getElement?.() as HTMLElement | null
  const reducido = opciones.reducido ?? (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
  if (!el || reducido) {
    cancelarResincronizacion(marcador)
    mover()
    senalarResincronizacion(marcador)
    return
  }
  const previo = transiciones.get(marcador)
  if (previo) {
    previo.token++
    if (previo.temporizador !== undefined) previo.cancelar(previo.temporizador)
  }
  const programar = opciones.programar ?? programarGlobal
  const cancelar = opciones.cancelar ?? cancelarGlobal
  const estado: EstadoTransicion = {
    token: (previo?.token ?? 0) + 1,
    temporizador: undefined,
    cancelar,
  }
  transiciones.set(marcador, estado)
  const token = estado.token
  const salidaMs = opciones.salidaMs ?? 160
  const entradaMs = opciones.entradaMs ?? 280
  el.style.transition = 'opacity ' + salidaMs + 'ms ease-in'
  el.style.opacity = '0'
  estado.temporizador = programar(() => {
    const actual = transiciones.get(marcador)
    if (!actual || actual.token !== token) return
    actual.temporizador = undefined
    mover()
    senalarResincronizacion(marcador)
    el.style.transition = 'opacity ' + entradaMs + 'ms ease-out'
    el.style.opacity = '1'
    actual.temporizador = programar(() => {
      const final = transiciones.get(marcador)
      if (!final || final.token !== token) return
      final.temporizador = undefined
      el.style.transition = ''
      el.style.opacity = ''
    }, entradaMs + 24)
  }, salidaMs)
}

export function cancelarResincronizacion(marcador: Pick<Marker, 'getElement'> | null | undefined) {
  if (!marcador) return
  const estado = transiciones.get(marcador)
  if (!estado) return
  estado.token++
  if (estado.temporizador !== undefined) estado.cancelar(estado.temporizador)
  estado.temporizador = undefined
  transiciones.delete(marcador)
  const el = marcador.getElement?.() as HTMLElement | null
  if (el) {
    el.style.transition = ''
    el.style.opacity = ''
    el.classList.remove('chefsy-gps-resync')
  }
}
