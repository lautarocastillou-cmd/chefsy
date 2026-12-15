'use client'

import { useEffect, useRef } from 'react'
import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import pin from 'leaflet/dist/images/marker-icon.png'
import pinRetina from 'leaflet/dist/images/marker-icon-2x.png'
import sombra from 'leaflet/dist/images/marker-shadow.png'
import { Coordenadas } from '@/tipos'
import { CARTO_VOYAGER_URL, CARTO_ATTRIBUTION } from '@/lib/ubicacion'

// Los tres consumidores ya cargan este componente con dynamic y ssr: false.
// En el build de producción el import de PNG devuelve la URL como texto (no
// el objeto con .src): sin esto el pin nace sin iconUrl y Leaflet explota.
const srcImagen = (img: unknown): string => typeof img === 'string' ? img : (img as { src: string }).src
const icono = L.icon({
  iconUrl: srcImagen(pin), iconRetinaUrl: srcImagen(pinRetina), shadowUrl: srcImagen(sombra),
  iconSize: [25, 41], iconAnchor: [12, 41], shadowSize: [41, 41],
})

interface PropsMapaSelector {
  seleccionarCentroInicial?: boolean
  centro: Coordenadas
  coordenadas: Coordenadas | null
  onCoordenadasChange: (coordenadas: Coordenadas) => void
  className?: string
}

export default function MapaSelector({
  centro,
  seleccionarCentroInicial = true,
  coordenadas,
  onCoordenadasChange,
  className = "h-64 w-full rounded-md border border-gray-300 z-0"
}: PropsMapaSelector) {
  const contenedorRef = useRef<HTMLDivElement>(null)
  const mapaRef = useRef<L.Map | null>(null)
  const marcadorRef = useRef<L.Marker | null>(null)
  const alCambiar = useRef(onCoordenadasChange)
  const inicial = useRef({ centro, coordenadas, seleccionarCentroInicial })
  useEffect(() => { alCambiar.current = onCoordenadasChange }, [onCoordenadasChange])

  useEffect(() => {
    const contenedor = contenedorRef.current
    if (!contenedor) return
    const inicio = inicial.current.coordenadas ?? inicial.current.centro
    const punto: L.LatLngTuple = [inicio.latitud, inicio.longitud]
    const mapa = L.map(contenedor, {
      preferCanvas: true, center: punto, zoom: inicial.current.coordenadas ? 17 : 14,
    })
    mapaRef.current = mapa
    L.tileLayer(CARTO_VOYAGER_URL, {
      attribution: CARTO_ATTRIBUTION, maxZoom: 20, keepBuffer: 2,
      updateWhenIdle: true, updateWhenZooming: false,
    }).addTo(mapa)

    const marcador = L.marker(punto, { draggable: true, icon: icono }).addTo(mapa)
    marcadorRef.current = marcador
    const actualizar = () => {
      const pos = marcador.getLatLng()
      alCambiar.current({ latitud: pos.lat, longitud: pos.lng })
    }
    marcador.on('dragend', actualizar)
    mapa.on('click', evento => {
      marcador.setLatLng(evento.latlng)
      actualizar()
    })
    if (!inicial.current.coordenadas && inicial.current.seleccionarCentroInicial) actualizar()

    const observador = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => mapa.invalidateSize({ pan: false })) : null
    observador?.observe(contenedor)
    return () => {
      observador?.disconnect()
      mapa.remove()
      mapaRef.current = null
      marcadorRef.current = null
    }
  }, [])

  // GPS y búsquedas actualizan el mismo mapa. Un clic local ya situó el pin.
  const { latitud, longitud } = coordenadas ?? centro
  useEffect(() => {
    const marcador = marcadorRef.current
    if (!marcador || marcador.getLatLng().equals([latitud, longitud])) return
    marcador.setLatLng([latitud, longitud])
    mapaRef.current?.setView([latitud, longitud], coordenadas ? 17 : 14, { animate: false })
  }, [latitud, longitud, coordenadas])

  return (
    <div
      ref={contenedorRef}
      className={className}
      style={{ contain: 'layout paint' }}
    />
  )
}
