'use client'

import React, { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { Check, Loader2, MapPin, X } from 'lucide-react'
import {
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

// Tema Chefsy sobre el estilo liberty de flota-web: se tiñen capas clave de
// verde sin cambiar la geometría ni los tiles.
function aplicarTemaChefsy(mapa: maplibregl.Map) {
  const pintar = (id: string, paint: Record<string, unknown>) => {
    try {
      if (!mapa.getLayer(id)) return
      for (const [propiedad, valor] of Object.entries(paint)) {
        mapa.setPaintProperty(id, propiedad as any, valor as any)
      }
    } catch {}
  }
  pintar('background', { 'background-color': '#eaf6ee' })
  pintar('water', { 'fill-color': '#cfe9db' })
  pintar('waterway', { 'line-color': '#a9d8c0' })
  pintar('waterway-label', { 'text-color': '#2A6348' })
  pintar('landuse', { 'fill-color': '#e2f2e7' })
  pintar('landcover', { 'fill-color': '#dff1e5' })
  pintar('park', { 'fill-color': '#cdeedd' })
  pintar('road', { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.7, 14, 3.5, 17, 8] as any })
  pintar('road-halo', { 'line-color': '#bfe3cf' })
  pintar('road-label', { 'text-color': '#14532d' })
  pintar('building', { 'fill-color': '#eef7f1', 'fill-outline-color': '#bcd9c8' })
  pintar('building-3d', { 'fill-color': '#dff0e6' })
  pintar('label-city', { 'text-color': '#14532d' })
  pintar('label-town', { 'text-color': '#14532d' })
  pintar('label-state', { 'text-color': '#14532d' })
  pintar('label-state-cap', { 'text-color': '#14532d' })
  pintar('label-country', { 'text-color': '#14532d' })
  pintar('label-road-name', { 'text-color': '#14532d' })
  pintar('label-road-shields', { 'icon-opacity': 0.45 })
  pintar('poi-transit', { 'icon-color': '#2A6348' })
  pintar('poi', { 'icon-color': '#2A6348' })
  pintar('aeroway', { 'fill-color': '#d9eee1', 'line-color': '#bcd9c8' })
}

function crearElementoPin() {
  const el = document.createElement('div')
  el.setAttribute('role', 'button')
  el.setAttribute('aria-label', 'Ubicación de entrega')
  el.style.cssText = [
    'width:42px', 'height:42px', 'display:grid', 'place-items:center',
    'border:3px solid #ffffff', 'border-radius:50%', 'background:#2A6348',
    'color:#ffffff', 'box-shadow:0 6px 18px rgba(20,60,40,.35)', 'cursor:grab',
    'font:800 15px system-ui',
  ].join(';')
  el.textContent = '★'
  // Colita triangular del pin
  const colita = document.createElement('div')
  colita.style.cssText = [
    'position:absolute', 'left:50%', 'bottom:-8px', 'transform:translateX(-50%)',
    'width:0', 'height:0', 'border-left:6px solid transparent',
    'border-right:6px solid transparent', 'border-top:9px solid #2A6348',
  ].join(';')
  el.style.position = 'relative'
  el.appendChild(colita)
  return el
}

export default function SelectorUbicacionCarta({ coordenadasIniciales, onCerrar, onConfirmar }: Props) {
  const contenedorRef = useRef<HTMLDivElement | null>(null)
  const mapaRef = useRef<maplibregl.Map | null>(null)
  const marcadorRef = useRef<maplibregl.Marker | null>(null)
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

  // Mientras el selector está abierto, la página de atrás no scrollea: el
  // gesto sobre el mapa no debe arrastrar la carta (bug en teléfono).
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
    let mapa: maplibregl.Map | null = null
    let cancelado = false

    try {
      const lib = maplibregl as typeof maplibregl & { setWorkerUrl?: (url: string) => void }
      lib.setWorkerUrl?.('/lib/maplibre/maplibre-gl-worker.mjs')

      mapa = new maplibregl.Map({
        container: contenedorRef.current,
        style: 'https://tiles.openfreemap.org/styles/liberty',
        center: [coordenadasIniciales.longitud, coordenadasIniciales.latitud],
        zoom: 16,
        attributionControl: false,
        cooperativeGestures: true,
      })

      mapaRef.current = mapa

      mapa.on('style.load', () => {
        if (cancelado) return
        aplicarTemaChefsy(mapa!)
        mapa!.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left')
      })

      mapa.on('error', () => {
        if (!cancelado) setErrorMapa('No se pudo cargar el mapa. Podés seguir con la dirección escrita.')
      })

      const marcador = new maplibregl.Marker({ element: crearElementoPin(), draggable: true, anchor: 'bottom' })
        .setLngLat([coordenadasIniciales.longitud, coordenadasIniciales.latitud])
        .addTo(mapa)
      marcadorRef.current = marcador

      const alMoverPin = () => {
        const lngLat = marcador.getLngLat()
        const nuevas = { latitud: lngLat.lat, longitud: lngLat.lng }
        setCoords(nuevas)
      }
      marcador.on('dragend', () => {
        const lngLat = marcador.getLngLat()
        const nuevas = { latitud: lngLat.lat, longitud: lngLat.lng }
        setCoords(nuevas)
        void resolverDireccion(nuevas)
      })

      mapa.on('click', (e: maplibregl.MapMouseEvent) => {
        marcador.setLngLat(e.lngLat)
        alMoverPin()
        void resolverDireccion({ latitud: e.lngLat.lat, longitud: e.lngLat.lng })
      })

      void resolverDireccion(coordenadasIniciales)
    } catch (err) {
      console.warn('[Carta Ubicación] No se pudo inicializar MapLibre:', err)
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
          <div className="pointer-events-none absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-bold text-[#2A6348] shadow">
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