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
  void el.offsetWidth
  el.classList.add('chefsy-gps-resync')
}
