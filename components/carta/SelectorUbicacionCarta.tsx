'use client'

import React, { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { Check, MapPin, X } from 'lucide-react'
import {
  MAPA_ATTRIBUTION,
  MAPA_TILES_URL,
  UBICACION_LOCAL,
  buscarDireccionPorCoordenadas,
  calcularDistanciaKm,
  type Coordenadas,
} from '@/lib/ubicacion'

interface Props {
  coordenadasIniciales: Coordenadas
  onCerrar: () => void
  onConfirmar: (coords: Coordenadas, direccion: string, distanciaKm: number) => void
}

function crearIconoPinChefsy() {
  return L.divIcon({
    className: 'pin-chefsy-carta',
    html: '<div style="width:42px;height:42px;display:grid;place-items:center;border:3px solid #ffffff;border-radius:50%;background:#2A6348;color:#ffffff;box-shadow:0 6px 18px rgba(20,60,40,.35);font:800 15px system-ui;cursor:grab">★</div><div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:9px solid #2A6348;margin:-3px auto 0"></div>',
    iconSize: [42, 54],
    iconAnchor: [21, 52],
  })
}

export default function SelectorUbicacionCarta({ coordenadasIniciales, onCerrar, onConfirmar }: Props) {
  const contenedorRef = useRef<HTMLDivElement | null>(null)
  const mapaRef = useRef<L.Map | null>(null)
  const marcadorRef = useRef<L.Marker | null>(null)
  const [coords, setCoords] = useState<Coordenadas>(coordenadasIniciales)
  const [direccion, setDireccion] = useState('Buscando dirección…')
  const [buscando, setBuscando] = useState(false)
  const [errorMapa, setErrorMapa] = useState<string | null>(null)

  const resolverDireccion = async (c: Coordenadas) => {
    setBuscando(true)
    try {
      const texto = await buscarDireccionPorCoordenadas(c)
      setDireccion(texto?.trim() || 'Ubicación seleccionada en el mapa')
    } catch {
      setDireccion('Ubicación seleccionada en el mapa')
    } finally {
      setBuscando(false)
    }
  }

  // Bloquear scroll de fondo mientras el selector está abierto (celu).
  useEffect(() => {
    const html = document.documentElement
    const body = document.body
    const overflowHtml = html.style.overflow
    const overflowBody = body.style.overflow
    const positionBody = body.style.position
    const topBody = body.style.top
    const scrollY = window.scrollY
    html.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.width = '100%'
    return () => {
      html.style.overflow = overflowHtml
      body.style.overflow = overflowBody
      body.style.position = positionBody
      body.style.top = topBody
      body.style.width = ''
      window.scrollTo(0, scrollY)
    }
  }, [])

  useEffect(() => {
    if (!contenedorRef.current || mapaRef.current) return
    let mapa: L.Map | null = null
    let cancelado = false

    try {
      mapa = L.map(contenedorRef.current, {
        center: [coordenadasIniciales.latitud, coordenadasIniciales.longitud],
        zoom: 16,
        zoomControl: true,
        attributionControl: true,
      })

      L.tileLayer(MAPA_TILES_URL, {
        attribution: MAPA_ATTRIBUTION,
        maxZoom: 19,
      }).addTo(mapa)

      // Filtro verde Chefsy sobre los tiles (mismo criterio visual que flota-web).
      const panelTiles = contenedorRef.current.querySelector('.leaflet-tile-pane') as HTMLElement | null
      if (panelTiles) {
        panelTiles.style.filter = 'sepia(0.35) saturate(0.85) hue-rotate(55deg) brightness(1.02)'
      }

      mapaRef.current = mapa

      const marcador = L.marker(
        [coordenadasIniciales.latitud, coordenadasIniciales.longitud],
        { icon: crearIconoPinChefsy(), draggable: true, keyboard: false }
      ).addTo(mapa)
      marcadorRef.current = marcador

      const alSoltarPin = () => {
        const ll = marcador.getLatLng()
        const nuevas = { latitud: ll.lat, longitud: ll.lng }
        setCoords(nuevas)
        void resolverDireccion(nuevas)
      }
      marcador.on('dragend', alSoltarPin)

      mapa.on('click', (e: L.LeafletMouseEvent) => {
        marcador.setLatLng(e.latlng)
        const nuevas = { latitud: e.latlng.lat, longitud: e.latlng.lng }
        setCoords(nuevas)
        void resolverDireccion(nuevas)
      })

      mapa.whenReady(() => {
        if (cancelado) return
        mapa?.invalidateSize()
      })

      void resolverDireccion(coordenadasIniciales)
    } catch (err) {
      console.warn('[Carta Ubicación] No se pudo inicializar Leaflet:', err)
      if (!cancelado) setErrorMapa('No se pudo cargar el mapa. Podés seguir con la dirección escrita.')
    }

    return () => {
      cancelado = true
      marcadorRef.current?.remove()
      mapa?.remove()
      mapaRef.current = null
      marcadorRef.current = null
    }
    // Solo al abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const distanciaKm = Math.round(calcularDistanciaKm(UBICACION_LOCAL, coords) * 1.25 * 100) / 100

  const confirmar = () => {
    onConfirmar(coords, direccion, distanciaKm)
    onCerrar()
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 p-3 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Corregir ubicación" onClick={onCerrar}>
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-black text-stone-900">Tocá o arrastrá el pin</p>
            <p className="truncate text-[11px] font-semibold text-stone-500">{direccion}</p>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className="shrink-0 rounded-full p-2 text-stone-400 hover:bg-stone-100 cursor-pointer">
            <X size={17} />
          </button>
        </div>

        <div className="relative h-72 w-full touch-none overflow-hidden bg-[#eaf6ee]">
          <div ref={contenedorRef} className="absolute inset-0 touch-none" style={{ touchAction: 'none' }} />
          {errorMapa && (
            <div className="absolute inset-x-3 top-3 rounded-xl bg-white/95 px-3 py-2 text-[11px] font-semibold text-amber-800 shadow">
              {errorMapa}
            </div>
          )}
          <div className="pointer-events-none absolute bottom-3 left-3 z-[500] inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-bold text-[#2A6348] shadow">
            <MapPin size={12} />
            {buscando ? 'Buscando dirección…' : direccion}
          </div>
        </div>

        <div className="flex items-center gap-2 p-3">
          <button type="button" onClick={onCerrar} className="rounded-2xl bg-stone-100 px-4 py-3 text-sm font-bold text-stone-700 hover:bg-stone-200 cursor-pointer">
            Cancelar
          </button>
          <button type="button" onClick={confirmar} className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#2A6348] px-4 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-[#22503a] cursor-pointer">
            <Check size={16} strokeWidth={2.6} />
            Usar esta ubicación
          </button>
        </div>
      </div>
    </div>
  )
}