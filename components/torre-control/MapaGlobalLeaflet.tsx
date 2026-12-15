'use client'
import { moverMarcador, tocaActualizarRuta } from '@/lib/movimiento-mapa'
import { motoEnFoco, proximaParada } from '@/lib/tramo-visible'


import { useEffect, useRef, useState, useCallback } from 'react'
import {
  UBICACION_LOCAL,
  esEnlaceOCoordenadas,
  CARTO_VOYAGER_URL,
  CARTO_ATTRIBUTION,
  obtenerRutaConduccion,
  encontrarIndiceMasCercano,
  distanciaMinAPolilinea,
  Coordenadas
} from '@/lib/ubicacion'
import { formatearPrecio } from '@/lib/utils'
import {colorFlota} from '@/lib/despacho'
import { calcularVelocidadEnVivoKmH } from '@/lib/telemetriaCadetes'
import { Compass, Store, Maximize2, Layers, Activity, Navigation } from 'lucide-react'
import 'leaflet/dist/leaflet.css'

// Coordenadas del local Chefsy
const LOCAL_LAT = UBICACION_LOCAL.latitud
const LOCAL_LNG = UBICACION_LOCAL.longitud

export interface CadeteData {
  estadoOperativo?:string
  gps_activo_db?:boolean
  accuracy?:number|null
  id: string
  nombre: string
  lat: number | null
  lng: number | null
  speed?: number | null
  heading?: number | null
  gps_activo: boolean
  bateria?: number | null
  updated_at: string | null
  segundos_offline?: number | null
  pedidoActivo?: {
    id: string
    cliente: string
    direccion?: string | null
    coordenadas?: { latitud: number; longitud: number } | null
    estado: string
    total?: number | null
    parada_num?: number
  } | null
  pedidosActivos?: Array<{
    id: string
    cliente: string
    direccion?: string | null
    coordenadas?: { latitud: number; longitud: number } | null
    estado: string
    total?: number | null
    parada_num?: number
    orden_entrega?: number | null
  }>
}

export interface MapaGlobalProps {
  preview?:Coordenadas[]
  cadetes: CadeteData[]
  focusedId?: string | null
  onSelectCadete?: (id: string|null) => void
  /** Desactiva interpolación y efectos caros en equipos con pocos recursos. */
  bajoConsumo?: boolean
}

// Helper: Calcular Ã¡ngulo de rumbo geogrÃ¡fico (0Â° a 360Â°)
function calcularRumbo(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const toDeg = (rad: number) => (rad * 180) / Math.PI
  const dLng = toRad(lon2 - lon1)
  const phi1 = toRad(lat1)
  const phi2 = toRad(lat2)
  const y = Math.sin(dLng) * Math.cos(phi2)
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLng)
  const brng = toDeg(Math.atan2(y, x))
  return (brng + 360) % 360
}

// Helper: Camino angular mÃ¡s corto (-180Â° a +180Â°)
function calcularRumboMasCorto(inicio: number, destino: number): number {
  return ((destino - inicio + 540) % 360) - 180
}

// Helper: Curva de aceleraciÃ³n sinusoidal
function easeInOutSine(x: number): number {
  return -(Math.cos(Math.PI * x) - 1) / 2
}

interface CadeteAnimState {
  ultimaLectura: string | null
  latActual: number
  lngActual: number
  rumboActual: number
  latInicio: number
  lngInicio: number
  rumboInicio: number
  latDestino: number
  lngDestino: number
  rumboDestino: number
  startTime: number
  duracion: number
  terminado?: boolean
}

export default function MapaGlobal({ cadetes, preview, focusedId, onSelectCadete, bajoConsumo = false }: MapaGlobalProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const mapInstanceRef = useRef<any>(null)
  const markersRef = useRef<{
    local?: any
    cadetes: Record<string, any>
    clientes: Record<string, any>
    rutasBase: Record<string, any>
    rutasDash: Record<string, any>
  }>({ cadetes: {}, clientes: {}, rutasBase: {}, rutasDash: {} })
  const precisionesRef = useRef(new Map<string, import('leaflet').Circle>())
  const firmasMarcadorCadeteRef = useRef<Record<string, string>>({})
  const firmasPopupCadeteRef = useRef<Record<string, string>>({})
  const firmasMarcadorClienteRef = useRef<Record<string, string>>({})

  // â”€â”€ Referencias del Motor de InterpolaciÃ³n Multi-Cadete â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const animStatesRef = useRef<Record<string, CadeteAnimState>>({})
  const ultimosUpdatesRef = useRef<Record<string, number>>({})
  const animFrameRef = useRef<number | null>(null)
  const ultimoRenderCadetesRef = useRef<Record<string, number>>({})
  const rutasGeometriaRef = useRef<Record<string, [number, number][]>>({})
  const rutasFirmaRef = useRef<Record<string, string>>({})
  const ultimasSolicitudesRutaRef = useRef<Record<string, { lat: number; lng: number; at: number }>>({})
  const indicesRutaRef = useRef<Record<string, number>>({})
  const conteoDesviosRef = useRef<Record<string, number>>({})
  const abortControllersRef = useRef<Record<string, AbortController>>({})
  const estaVisibleRef = useRef<boolean>(true)
  const sincronizacionPendiente = useRef(false)
  const [reanudacion, reanudar] = useState(0)
  const despertarRef = useRef<()=>void>(()=>{})
  const focusedIdRef = useRef<string | null | undefined>(focusedId)
  const [modoCamara, setModoCamara] = useState<'todo' | 'cadete' | 'manual'>('todo')
  const modoCamaraRef = useRef<'todo' | 'cadete' | 'manual'>('todo')


  useEffect(() => {
    focusedIdRef.current = focusedId
    if (focusedId) {
      setModoCamara('cadete')
    }
  }, [focusedId])

  useEffect(() => {
    modoCamaraRef.current = modoCamara
  }, [modoCamara])

  // Helper ultra optimizado para rotar elementos del marcador con cachÃ© directa en el nodo
  const aplicarRotacionCadete = useCallback((cadeteId: string, rumbo: number) => {
    const marker = markersRef.current.cadetes[cadeteId]
    if (!marker) return
    const el = marker.getElement()
    if (!el) return

    let cached = (el as any)._rotCache
    if (!cached) {
      cached = {
        arrow: el.querySelector('.cadete-direction-arrow') as HTMLElement | null,
        cone: el.querySelector('.cadete-headlight-cone') as HTMLElement | null,
        moto: el.querySelector('.cadete-moto-flip') as HTMLElement | null,
      }
      ;(el as any)._rotCache = cached
    }

    const angulo=Math.round(rumbo*10)
    if(cached.angulo===angulo)return
    cached.angulo=angulo
    // 1. Rotar faro delantero y flecha direccional en 360Â°
    if (cached.arrow) {
      cached.arrow.style.transform = `rotate(${rumbo}deg) translateY(-27px)`
    }
    if (cached.cone) {
      cached.cone.style.transform = `rotate(${rumbo}deg)`
    }

    // 2. Espejar la moto horizontalmente si va al Oeste
    if (cached.moto) {
      const esOeste = rumbo > 180 && rumbo < 360
      cached.moto.style.transform = esOeste ? 'scaleX(-1)' : 'scaleX(1)'
    }
  }, [])

  // â”€â”€ 1. Inicializar Mapa Leaflet (1 sola vez al montar) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  useEffect(() => {
    if (typeof window === 'undefined' || !mapContainerRef.current || mapInstanceRef.current) return

    const L = require('leaflet')

    if ((mapContainerRef.current as any)._leaflet_id) {
      delete (mapContainerRef.current as any)._leaflet_id
    }

    const map = L.map(mapContainerRef.current, {
      preferCanvas: true,
      center: [LOCAL_LAT, LOCAL_LNG],
      zoom: 14,
      zoomControl: false,
      attributionControl: false,
    })

    // Capa HD (Google Maps con máxima compatibilidad y carga inmediata)
    L.tileLayer(CARTO_VOYAGER_URL, {
      attribution: CARTO_ATTRIBUTION,
      maxZoom: 20,
      keepBuffer: 2,
      updateWhenIdle: true,
      updateWhenZooming: false,
    }).addTo(map)

    L.control.zoom({ position: 'bottomright' }).addTo(map)

    map.on('dragstart', () => {
      setModoCamara('manual')
    })

    mapInstanceRef.current = map

    // Marcador del Local Chefsy
    const localIcon = L.divIcon({
      html: `
        <div style="width:80px;display:flex;flex-direction:column;align-items:center;user-select:none;">
          <div style="width:40px;height:40px;background:#2A6348;border:2.5px solid #fff;border-radius:50%;box-shadow:0 4px 12px rgba(42,99,72,0.45);display:flex;align-items:center;justify-content:center;">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/></svg>
          </div>
          <div style="margin-top:2px;background:#2A6348;color:#ffffff;font-size:10px;font-weight:900;padding:1px 6px;border-radius:8px;box-shadow:0 2px 4px rgba(0,0,0,0.25);white-space:nowrap;border:1px solid #ffffff;">
            Local Chefsy
          </div>
        </div>
      `,
      className: 'custom-local-icon',
      iconSize: [80, 56],
      iconAnchor: [40, 20],
      popupAnchor: [0, -22],
    })

    markersRef.current.local = L.marker([LOCAL_LAT, LOCAL_LNG], { icon: localIcon, zIndexOffset: 500 })
      .addTo(map)
      .bindPopup(`
        <div style="text-align:center;padding:4px;font-family:sans-serif;">
          <b style="font-size:14px;color:#2A6348;">Local Chefsy</b>
          <p style="margin:4px 0 0;font-size:11px;color:#64748b;">Punto de partida y cocina central</p>
        </div>
      `)

    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && mapContainerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize({ pan: false })
      })
      resizeObserver.observe(mapContainerRef.current)
    }

    const t1 = setTimeout(() => map.invalidateSize(), 100)
    const t2 = setTimeout(() => map.invalidateSize(), 400)

    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current)
        animFrameRef.current = null
      }
      if (resizeObserver) resizeObserver.disconnect()
      Object.values(abortControllersRef.current).forEach((ctrl) => ctrl.abort())
      abortControllersRef.current = {}
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove()
        mapInstanceRef.current = null
      }
      markersRef.current = { cadetes: {}, clientes: {}, rutasBase: {}, rutasDash: {} }
      precisionesRef.current = new Map()
      rutasGeometriaRef.current = {}
      rutasFirmaRef.current = {}
      ultimasSolicitudesRutaRef.current = {}
      indicesRutaRef.current = {}
      animStatesRef.current = {}
      ultimosUpdatesRef.current = {}
      ultimoRenderCadetesRef.current = {}
      firmasMarcadorCadeteRef.current = {}
      firmasPopupCadeteRef.current = {}
      firmasMarcadorClienteRef.current = {}
    }
  }, [])


  // â”€â”€ 2. Bucle Global de AnimaciÃ³n a 60 FPS (Gliding Multi-Cadete Optimizado) â”€â”€
  useEffect(() => {
    let ultimoCuadro=0
    const loopAnimacion = (timestamp: number) => {
      animFrameRef.current=null
      if (!estaVisibleRef.current) return
      // El progreso usa el reloj real. Omitir un cuadro no alarga el recorrido.
      const ligero = document.documentElement.dataset.calidadPanel === 'ligera'
      if (timestamp - ultimoCuadro < (ligero ? 32 : 15)) {
        despertarRef.current()
        return
      }
      ultimoCuadro=timestamp
      let pendiente=false
      const states=animStatesRef.current
      const focused = focusedIdRef.current
      const map = mapInstanceRef.current

      const ids = Object.keys(states)
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i]
        const s = states[id]
        const marker = markersRef.current.cadetes[id]
        if (!s || !marker) continue

        // Si ya completÃ³ la interpolaciÃ³n, no recalcular ni mutar el DOM innecesariamente
        if (s.terminado) continue

        const tiempoPasado = timestamp - s.startTime
        const progresoCrudo = Math.min(Math.max(tiempoPasado / s.duracion, 0), 1)
        // Desplazamiento sinusoidal suave para eliminar saltos y tirones
        const progreso = easeInOutSine(progresoCrudo)

        // 1. Coordenadas interpoladas (conversión estricta a Number para garantizar aritmética pura sin concatenación de strings)
        const latInicio = Number(s.latInicio)
        const latDestino = Number(s.latDestino)
        const lngInicio = Number(s.lngInicio)
        const lngDestino = Number(s.lngDestino)

        const lat = latInicio + (latDestino - latInicio) * progreso
        const lng = lngInicio + (lngDestino - lngInicio) * progreso

        // 2. Rumbo interpolado
        const deltaRumbo = calcularRumboMasCorto(s.rumboInicio, s.rumboDestino)
        const rumbo = (s.rumboInicio + deltaRumbo * progreso + 360) % 360

        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          s.latActual = lat
          s.lngActual = lng
          s.rumboActual = rumbo

          // Mover marcador de manera suave
          moverMarcador(map, marker, lat, lng,
            focused === id && modoCamaraRef.current === 'cadete', progresoCrudo >= 1)

          // Rotar faro y moto en CSS sin tocar el DOM de Leaflet
          aplicarRotacionCadete(id, rumbo)
        }

        // 3. Acortar polilÃ­nea de entrega en tiempo real si tiene pedidos activos (con throttle por cadete)
        const ultimoRender = ultimoRenderCadetesRef.current[id] || 0
        const linea=markersRef.current.rutasBase['ruta_'+id]
        const geom=rutasGeometriaRef.current[id]
        if(linea && geom?.length>1 && tocaActualizarRuta(timestamp, ultimoRender, ligero, progresoCrudo >= 1)){
          ultimoRenderCadetesRef.current[id]=timestamp
          const indice=encontrarIndiceMasCercano([lat,lng],geom,indicesRutaRef.current[id]||0)
          indicesRutaRef.current[id]=indice
          linea.setLatLngs([[lat,lng],...geom.slice(indice+1)])
        }

        if (progresoCrudo >= 1) {
          marker.getElement()?.classList.remove('en-movimiento')
          s.terminado = true
        } else pendiente=true
      }

      if (pendiente && estaVisibleRef.current) {
        animFrameRef.current = requestAnimationFrame(loopAnimacion)
      }
    }

    despertarRef.current=()=>{
      if(!bajoConsumo && estaVisibleRef.current && animFrameRef.current===null){
        animFrameRef.current=requestAnimationFrame(loopAnimacion)
      }
    }
    const handleVisibilidad = () => {
      const visible = !document.hidden
      estaVisibleRef.current = visible
      if (!visible) {
        // Pausar animaciÃ³n y cancelar requests OSRM en vuelo para liberar 100% de CPU y red
        if (animFrameRef.current) {
          cancelAnimationFrame(animFrameRef.current)
          animFrameRef.current = null
        }
        for (const [id, controller] of Object.entries(abortControllersRef.current)) {
          controller.abort()
          delete rutasFirmaRef.current[id]
          sincronizacionPendiente.current = true
        }
        abortControllersRef.current = {}
      } else {
        // Un 304 al recuperar el foco conserva los mismos datos de la flota.
        // Reanudar también si la ruta quedó a medio cargar al ocultar la pestaña.
        if (sincronizacionPendiente.current) reanudar(n => n + 1)
        if (Object.values(animStatesRef.current).some(s => !s.terminado)) despertarRef.current()
      }
    }
    estaVisibleRef.current = !document.hidden
    document.addEventListener('visibilitychange', handleVisibilidad)
    return () => {
      despertarRef.current=()=>{}
      document.removeEventListener('visibilitychange', handleVisibilidad)
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current)
        animFrameRef.current = null
      }
    }
  }, [aplicarRotacionCadete, bajoConsumo])

  // â”€â”€ 3. SincronizaciÃ³n de Marcadores, Destinos y Rutas â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  useEffect(() => {
    if (!mapInstanceRef.current) return
    const L = require('leaflet')
    const map = mapInstanceRef.current
    if (!estaVisibleRef.current) {
      sincronizacionPendiente.current = true
      return
    }
    sincronizacionPendiente.current = false
    const ahora = performance.now()

    const cadetesConUbicacion = cadetes.filter((c) => c.lat != null && c.lng != null && c.gps_activo)
    const currentCadeteIds = new Set(cadetesConUbicacion.map((c) => c.id))

    // Limpiar marcadores de cadetes que ya no estÃ¡n activos
    Object.keys(markersRef.current.cadetes).forEach((id) => {
      if (!currentCadeteIds.has(id)) {
        markersRef.current.cadetes[id].remove()
        delete markersRef.current.cadetes[id]
        delete animStatesRef.current[id]
        delete ultimosUpdatesRef.current[id]
        delete ultimoRenderCadetesRef.current[id]
        delete firmasMarcadorCadeteRef.current[id]
        delete firmasPopupCadeteRef.current[id]

        if (abortControllersRef.current[id]) {
          abortControllersRef.current[id].abort()
          delete abortControllersRef.current[id]
        }
        delete rutasGeometriaRef.current[id]
        delete rutasFirmaRef.current[id]
        delete ultimasSolicitudesRutaRef.current[id]
        delete indicesRutaRef.current[id]
        delete conteoDesviosRef.current[id]

        const rutaKey = `ruta_${id}`
        if (markersRef.current.rutasBase[rutaKey]) {
          markersRef.current.rutasBase[rutaKey].remove()
          delete markersRef.current.rutasBase[rutaKey]
        }
        if (markersRef.current.rutasDash[rutaKey]) {
          markersRef.current.rutasDash[rutaKey].remove()
          delete markersRef.current.rutasDash[rutaKey]
        }
      }
    })

    const activeClientOrderIds = new Set<string>()

    const focoRuta = preview?.length ? null : motoEnFoco(cadetes,focusedId)
    const movimientoReducido = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    cadetesConUbicacion.forEach((cadete) => {
      const rawLat = Number(cadete.lat)
      const rawLng = Number(cadete.lng)
      const tieneGps = Number.isFinite(rawLat) && Number.isFinite(rawLng) && cadete.gps_activo
      if (!tieneGps) return

      const targetLat = rawLat
      const targetLng = rawLng
      const listaPedidos = (cadete.pedidosActivos && cadete.pedidosActivos.length > 0)
        ? cadete.pedidosActivos
        : (cadete.pedidoActivo ? [cadete.pedidoActivo] : [])
      const esEnViaje = listaPedidos.length > 0

      const colorBg = colorFlota(cadete.id)
      const sombraColor = colorBg+'75'

      // Medir lapso entre updates para suavizado dinámico con solapamiento continuo (1.10x)
      const ultimoT = ultimosUpdatesRef.current[cadete.id] || 0
      const lapsoReal = ultimoT > 0 ? ahora - ultimoT : 4000
      const duracionAnim = movimientoReducido ? 1 :
        lapsoReal>20000?400:Math.min(Math.max(lapsoReal*0.92,600),9000)

      // Posición GPS real y fiel para seguimiento continuo (sin desvíos ni saltos artificiales)
      const targetLatAjustado = targetLat
      const targetLngAjustado = targetLng

      // Inicializar o actualizar estado de animación del cadete
      const estadoActual = animStatesRef.current[cadete.id]
      const cambioDestino = !estadoActual || targetLat !== estadoActual.latDestino || targetLng !== estadoActual.lngDestino
      const nuevaLectura = cambioDestino || cadete.updated_at !== estadoActual?.ultimaLectura
      if (cambioDestino) ultimosUpdatesRef.current[cadete.id] = ahora
      if (!estadoActual) {
        animStatesRef.current[cadete.id] = {
          ultimaLectura: cadete.updated_at,
          latActual: targetLatAjustado,
          lngActual: targetLngAjustado,
          rumboActual: cadete.heading != null && cadete.heading >= 0 ? Math.round(cadete.heading) : 0,
          latInicio: targetLatAjustado,
          lngInicio: targetLngAjustado,
          rumboInicio: cadete.heading != null && cadete.heading >= 0 ? Math.round(cadete.heading) : 0,
          latDestino: targetLatAjustado,
          lngDestino: targetLngAjustado,
          rumboDestino: cadete.heading != null && cadete.heading >= 0 ? Math.round(cadete.heading) : 0,
          startTime: ahora,
          duracion: duracionAnim,
          terminado: true,
        }
      } else {
        estadoActual.ultimaLectura = cadete.updated_at
        const distDelta = Math.hypot(
          targetLatAjustado - estadoActual.latActual,
          targetLngAjustado - estadoActual.lngActual
        )

        if ((bajoConsumo || movimientoReducido || distDelta > 0.008) && (cambioDestino || !estadoActual.terminado)) {
          // Salto grande (> 800m, reactivación de app o teleport inicial): posicionar de inmediato sin vuelo irreal
          estadoActual.latActual = targetLatAjustado
          estadoActual.lngActual = targetLngAjustado
          estadoActual.latInicio = targetLatAjustado
          estadoActual.lngInicio = targetLngAjustado
          estadoActual.latDestino = targetLatAjustado
          estadoActual.lngDestino = targetLngAjustado
          estadoActual.startTime = ahora
          estadoActual.duracion = duracionAnim
          markersRef.current.cadetes[cadete.id]?.getElement()?.classList.remove('en-movimiento')
          estadoActual.terminado = true
          const marcador = markersRef.current.cadetes[cadete.id]
          if (marcador) moverMarcador(map, marcador, targetLat, targetLng,
            focusedId === cadete.id && modoCamaraRef.current === 'cadete', true)
        } else if (distDelta > 0.00001 && cambioDestino) {
          const targetHeading = cadete.heading != null && cadete.heading >= 0
            ? Math.round(cadete.heading)
            : Math.round(calcularRumbo(estadoActual.latActual, estadoActual.lngActual, targetLatAjustado, targetLngAjustado))

          estadoActual.latInicio = Number(estadoActual.latActual)
          estadoActual.lngInicio = Number(estadoActual.lngActual)
          estadoActual.rumboInicio = estadoActual.rumboActual
          estadoActual.latDestino = targetLatAjustado
          estadoActual.lngDestino = targetLngAjustado
          estadoActual.rumboDestino = targetHeading
          estadoActual.startTime = ahora
          estadoActual.duracion = duracionAnim
          markersRef.current.cadetes[cadete.id]?.getElement()?.classList.add('en-movimiento')
          estadoActual.terminado = false
          despertarRef.current()
        }
      }

      const rumbo = animStatesRef.current[cadete.id]?.rumboActual || 0
      const velKmH = cadete.gps_activo ? calcularVelocidadEnVivoKmH(cadete.speed) : 0
      const esEnMovimiento = velKmH >= 4

      let velBadgeBg = '#334155'
      let velBadgeColor = '#94a3b8'
      if (esEnMovimiento) {
        if (velKmH > 60) {
          velBadgeBg = '#dc2626'
          velBadgeColor = '#ffffff'
        } else if (velKmH > 40) {
          velBadgeBg = '#d97706'
          velBadgeColor = '#ffffff'
        } else {
          velBadgeBg = '#10b981'
          velBadgeColor = '#ffffff'
        }
      }

      const batBadge =
        cadete.bateria != null
          ? `<div style="position:absolute;top:-4px;right:-10px;background:${
              cadete.bateria > 20 ? '#10B981' : '#EF4444'
            };color:#fff;font-size:9px;font-weight:900;padding:1px 5px;border-radius:10px;border:1.5px solid #fff;box-shadow:0 2px 4px rgba(0,0,0,0.25);z-index:25;">${Math.round(
              cadete.bateria
            )}%</div>`
          : ''

      const esOeste = rumbo > 180 && rumbo < 360

      // A) Marcador del Cadete con Haz de Luz 360Â°, Moto que nunca se da vuelta y Nombre nÃ­tido
      // Firma estructural del marcador sin rumbo para que no desmonte el DOM de Leaflet en cada grado de giro
      const firmaMarcadorCadete = [
        cadete.id,
        cadete.nombre,
        cadete.gps_activo,
        esEnViaje,
        bajoConsumo,
        cadete.bateria == null ? '' : Math.round(cadete.bateria),
      ].join('|')
      const firmaPopupCadete = [
        firmaMarcadorCadete,
        cadete.updated_at, velKmH,
        listaPedidos.map((pedido) => `${pedido.id}:${pedido.cliente}:${pedido.direccion ?? ''}:${pedido.total ?? ''}:${pedido.parada_num ?? ''}`).join('|'),
      ].join('::')

      const crearIcono = () => L.divIcon({
        html: `
        <div class="cadete-marker-outer" style="position:relative; width:120px; display:flex; flex-direction:column; align-items:center; cursor:pointer; user-select:none;">
          <!-- Contenedor del vehÃ­culo y faro de 44px -->
          <div style="position:relative; width:44px; height:44px; display:flex; align-items:center; justify-content:center;">
            <!-- Haz de luz delantero que apunta en 360Â° -->
            ${bajoConsumo ? '' : `<div class="cadete-headlight-cone cadete-rotatable" style="transform: rotate(${rumbo}deg);"></div>`}
            <!-- Onda de radar -->
            ${bajoConsumo ? '' : `<div class="cadete-radar-pulse" style="border-color:${colorBg};"></div>`}
            <!-- Badge circular de la moto (siempre derecho, ruedas al suelo) -->
            <div class="cadete-moto-badge" style="position:relative; width:44px; height:44px; background:${colorBg}; border:2.5px solid #fff; border-radius:50%; box-shadow:0 4px 14px ${sombraColor}; display:flex; align-items:center; justify-content:center;">
              <span class="cadete-moto-flip" style="display:flex; align-items:center; justify-content:center;${bajoConsumo ? '' : ' transition:transform 0.15s ease-out;'} transform:${esOeste ? 'scaleX(-1)' : 'scaleX(1)'};">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>
              </span>
            </div>
            <!-- Flecha direccional en 360° -->
            <div class="cadete-direction-arrow cadete-rotatable" style="transform: rotate(${rumbo}deg) translateY(-27px); color:${colorBg}; filter:drop-shadow(0 1px 2px rgba(255,255,255,0.9));">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2L3 21h18L12 2z"/>
              </svg>
            </div>
            <!-- Badge de baterÃ­a siempre derecho y legible -->
            ${batBadge}
          </div>

          <!-- Etiqueta de Nombre del Cadete y Velocidad en Tiempo Real -->
          <div style="margin-top:8px; display:flex; flex-direction:column; align-items:center; gap:2px;">
            <div class="cadete-name-label" style="background:#0f172a; color:#ffffff; font-size:11px; font-weight:800; padding:2px 8px; border-radius:9999px;${bajoConsumo ? '' : ' box-shadow:0 3px 8px rgba(0,0,0,0.45);'} white-space:nowrap; max-width:120px; overflow:hidden; text-overflow:ellipsis; border:1.5px solid rgba(255,255,255,0.85); letter-spacing:0.3px; z-index:20;">
              ${cadete.nombre}
            </div>
            <div class="cadete-speed-label" style="background:${velBadgeBg}; color:${velBadgeColor}; font-size:9.5px; font-weight:900; padding:1px 6px; border-radius:9999px;${bajoConsumo ? '' : ' box-shadow:0 2px 5px rgba(0,0,0,0.3);'} border:1px solid rgba(255,255,255,0.85); display:flex; align-items:center; gap:2px; letter-spacing:0.2px; z-index:21;">
              <span>${velKmH} km/h</span>
            </div>
          </div>
        </div>
      `,
        className: 'custom-cadete-animated-marker',
        iconSize: [120, 96],
        iconAnchor: [60, 22],
        popupAnchor: [0, -25],
      })

      // Leaflet invoca esta función sólo al abrir o actualizar un popup visible.
      const popupContent = () => `
        <div style="min-width:190px;padding:4px;font-family:sans-serif;">
          <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #e2e8f0;padding-bottom:6px;margin-bottom:6px;">
            <b style="font-size:14px;color:#0f172a;">${cadete.nombre}</b>
            ${
              cadete.bateria != null
                ? `<span style="font-size:11px;font-weight:bold;color:${
                    cadete.bateria > 20 ? '#16a34a' : '#dc2626'
                  };background:${
                    cadete.bateria > 20 ? '#dcfce7' : '#fee2e2'
                  };padding:2px 6px;border-radius:6px;">${Math.round(cadete.bateria)}%</span>`
                : ''
            }
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;background:#f8fafc;padding:5px 8px;border-radius:8px;margin-bottom:6px;border:1px solid #e2e8f0;">
            <span style="font-size:11px;color:#64748b;font-weight:600;">Velocidad actual:</span>
            <span style="font-size:12px;font-weight:900;color:${esEnMovimiento ? (velKmH > 60 ? '#dc2626' : '#16a34a') : '#64748b'};">
              ${esEnMovimiento ? `${velKmH} km/h (En marcha)` : '0 km/h (Detenido)'}
            </span>
          </div>
          <div style="font-size:12px;margin-bottom:6px;">
            ${
              listaPedidos.length > 0
                ? `<span style="color:#e11d48;font-weight:bold;">EN REPARTO (${listaPedidos.length} ${listaPedidos.length === 1 ? 'pedido' : 'pedidos'})</span>
                   ${listaPedidos.map((p, idx) => `
                     <div style="color:#334155;font-size:11.5px;margin-top:4px;border-left:2px solid #e11d48;padding-left:5px;">
                       <b>#${p.parada_num || idx + 1}: ${p.cliente}</b>
                       ${p.direccion ? `<div style="color:#64748b;font-size:10.5px;">${esEnlaceOCoordenadas(p.direccion) ? 'UbicaciÃ³n en mapa' : p.direccion}</div>` : ''}
                       ${p.total ? `<div style="color:#0f172a;font-weight:bold;font-size:10.5px;">${formatearPrecio(p.total)}</div>` : ''}
                     </div>
                   `).join('')}`
                : `<span style="color:#16a34a;font-weight:bold;">DISPONIBLE</span>
                   <div style="color:#64748b;font-size:11px;margin-top:2px;">En espera / Libre</div>`
            }
          </div>
          <div style="font-size:10px;color:#94a3b8;border-top:1px solid #f1f5f9;padding-top:4px;">
            Última señal: ${cadete.updated_at ? new Date(cadete.updated_at).toLocaleTimeString() : 'Hace instantes'}
          </div>
        </div>
      `

      if (markersRef.current.cadetes[cadete.id]) {
        const existingMarker = markersRef.current.cadetes[cadete.id]

        if (firmasMarcadorCadeteRef.current[cadete.id] !== firmaMarcadorCadete) {
          existingMarker.setIcon(crearIcono())
          firmasMarcadorCadeteRef.current[cadete.id] = firmaMarcadorCadete
          const el = existingMarker.getElement()
          if (el) delete (el as any)._rotCache
        } else {
          // Actualizar velocímetro en DOM sin recrear el nodo de Leaflet
          const el = existingMarker.getElement()
          if (el) {
            const speedSpan = el.querySelector('.cadete-speed-label span')
            if (speedSpan && speedSpan.textContent !== `${velKmH} km/h`) {
              speedSpan.textContent = `${velKmH} km/h`
              speedSpan.parentElement.style.background = velBadgeBg
              speedSpan.parentElement.style.color = velBadgeColor
            }
          }
        }
        if (firmasPopupCadeteRef.current[cadete.id] !== firmaPopupCadete) {
          existingMarker.setPopupContent(popupContent)
          firmasPopupCadeteRef.current[cadete.id] = firmaPopupCadete
        }
      } else {
        const newMarker = L.marker([targetLat, targetLng], {
          icon: crearIcono(),
          zIndexOffset: 300,
        })
          .addTo(map)
          .bindPopup(popupContent)
          .on('click',()=>onSelectCadete?.(cadete.id))
        firmasMarcadorCadeteRef.current[cadete.id] = firmaMarcadorCadete
        firmasPopupCadeteRef.current[cadete.id] = firmaPopupCadete
        markersRef.current.cadetes[cadete.id] = newMarker
      }

      // B) Marcadores de Clientes de Entrega (Multi-Parada)
      const todosLosPedidosConCoords = listaPedidos.filter(
        (p) => p.coordenadas && p.coordenadas.latitud != null && p.coordenadas.longitud != null
      )
      const mostrarDetallesRuta = cadete.id === focoRuta
      const proxima = proximaParada(listaPedidos)
      const pedidosConCoords = mostrarDetallesRuta ? todosLosPedidosConCoords : []

      pedidosConCoords.forEach((pedido, idx) => {
        const clientKey = `cliente_${pedido.id}`
        activeClientOrderIds.add(clientKey)

        const clientLat = pedido.coordenadas!.latitud
        const clientLng = pedido.coordenadas!.longitud
        const numParada = pedido.parada_num || idx + 1
        const totalParadas = pedidosConCoords.length
        const firmaMarcadorCliente = [
          clientLat,
          clientLng,
          pedido.cliente,
          pedido.direccion ?? '',
          pedido.total ?? '',
          pedido.parada_num ?? idx + 1,
          totalParadas,
          proxima?.id,
          cadete.id, cadete.nombre,
          bajoConsumo,
        ].join('|')

        if (firmasMarcadorClienteRef.current[clientKey] === firmaMarcadorCliente && markersRef.current.clientes[clientKey]) return
        const activa=pedido.id===proxima?.id
        const color=colorFlota(cadete.id)
        const lado=activa?34:25
        const clienteIcon=L.divIcon({
          className:'custom-cliente-icon',
          html:'<span style="display:grid;place-items:center;box-sizing:border-box;border-radius:50%;font:bold 14px system-ui;width:100%;height:100%;box-shadow:0 2px 5px #0003;background:'+(activa?color:'#fff')+';color:'+(activa?'#fff':color)+';border:2px solid '+(activa?'white':color)+'">'+numParada+'</span>',
          iconSize:[lado,lado], iconAnchor:[lado/2,lado/2], popupAnchor:[0,-lado/2]
        })

        const clientPopup = `
          <div style="min-width:180px;padding:4px;font-family:sans-serif;">
            <div style="border-bottom:1px solid #e2e8f0;padding-bottom:4px;margin-bottom:6px;">
              <b style="font-size:13px;color:#1e40af;">Entrega: ${pedido.cliente}</b>
              ${totalParadas > 1 ? `<span style="margin-left:6px;font-size:10px;background:#fef3c7;color:#b45309;padding:2px 6px;border-radius:6px;font-weight:bold;">Parada ${numParada} de ${totalParadas}</span>` : ''}
            </div>
            ${pedido.direccion ? `<div style="font-size:12px;color:#334155;margin-bottom:4px;">${esEnlaceOCoordenadas(pedido.direccion) ? 'Ubicación seleccionada en el mapa' : pedido.direccion}</div>` : ''}
            <div style="font-size:11px;color:#64748b;">Cadete asignado: <b>${cadete.nombre}</b></div>
            ${pedido.total ? `<div style="font-size:11px;font-weight:bold;color:#0f172a;margin-top:2px;">Total: ${formatearPrecio(pedido.total)}</div>` : ''}
          </div>
        `

        if (markersRef.current.clientes[clientKey]) {
          if (firmasMarcadorClienteRef.current[clientKey] !== firmaMarcadorCliente) {
            markersRef.current.clientes[clientKey].setIcon(clienteIcon)
            markersRef.current.clientes[clientKey].setLatLng([clientLat, clientLng])
            markersRef.current.clientes[clientKey].setPopupContent(clientPopup)
            firmasMarcadorClienteRef.current[clientKey] = firmaMarcadorCliente
          }
        } else {
          markersRef.current.clientes[clientKey] = L.marker([clientLat, clientLng], {
            icon: clienteIcon,
            zIndexOffset: 200,
          })
            .addTo(map)
            .bindPopup(clientPopup)
          firmasMarcadorClienteRef.current[clientKey] = firmaMarcadorCliente
        }
      })

      // Solo se solicita el próximo tramo del cadete enfocado.
      const rutaKey = `ruta_${cadete.id}`
      if (!mostrarDetallesRuta || !proxima) {
        abortControllersRef.current[cadete.id]?.abort()
        delete abortControllersRef.current[cadete.id]
        delete rutasGeometriaRef.current[cadete.id]
        delete rutasFirmaRef.current[cadete.id]
        delete indicesRutaRef.current[cadete.id]
        delete ultimasSolicitudesRutaRef.current[cadete.id]
        markersRef.current.rutasBase[rutaKey]?.remove()
        markersRef.current.rutasDash[rutaKey]?.remove()
        delete markersRef.current.rutasBase[rutaKey]
        delete markersRef.current.rutasDash[rutaKey]
      } else if (pedidosConCoords.length > 0) {
        const startPoint: [number, number] = [estadoActual?.latActual || targetLat, estadoActual?.lngActual || targetLng]

        // Firma única del itinerario de paradas para detectar altas, bajas o reordenamiento.
        // El origen no forma parte de esta firma: pequeñas variaciones del GPS no
        // deben pedir otra ruta por calles.
        const firmaNueva = [cadete.id,proxima.id,proxima.coordenadas!.latitud,proxima.coordenadas!.longitud].join(':')
        const mismoTramo = rutasFirmaRef.current[cadete.id] === firmaNueva
        if (!mismoTramo) {
          delete rutasGeometriaRef.current[cadete.id]
          indicesRutaRef.current[cadete.id]=0
          conteoDesviosRef.current[cadete.id]=0
        }
        const solicitudAnterior = ultimasSolicitudesRutaRef.current[cadete.id]
        // Un cambio en otro cadete no es una nueva lectura para confirmar un desvío.
        if (mismoTramo && !nuevaLectura && rutasGeometriaRef.current[cadete.id]?.length) return
        const puntoActual: Coordenadas = { latitud: targetLat, longitud: targetLng }
        // Evaluar desvío real con Map Matching y regla de 2 strikes (evita recalcular al doblar en esquinas)
        const geomActual = rutasGeometriaRef.current[cadete.id]
        let distanciaDesvioM = 0
        if (geomActual && geomActual.length >= 2) {
          const idxActual = indicesRutaRef.current[cadete.id] || 0
          distanciaDesvioM = distanciaMinAPolilinea(
            [puntoActual.latitud, puntoActual.longitud],
            geomActual,
            idxActual
          )
        }

        const THRESHOLD_DESVIO_M = 55 // > 55m fuera de la calle de la ruta
        const COOLDOWN_DESVIO_MS = 10000 // 10s mínimo entre recálculos por desvío

        if (distanciaDesvioM > THRESHOLD_DESVIO_M) {
          conteoDesviosRef.current[cadete.id] = (conteoDesviosRef.current[cadete.id] || 0) + 1
        } else {
          conteoDesviosRef.current[cadete.id] = 0
        }

        // Regla de 2 strikes: sólo se declara desvío si 2 lecturas consecutivas confirman que salió de la ruta
        const desvioConfirmado = (conteoDesviosRef.current[cadete.id] || 0) >= 2
        const tiempoDesdeUltimaSolicitud = solicitudAnterior ? ahora - solicitudAnterior.at : Infinity
        const puedeRecalcularPorDesvio = desvioConfirmado && tiempoDesdeUltimaSolicitud >= COOLDOWN_DESVIO_MS
        const hayGeometria = Boolean(rutasGeometriaRef.current[cadete.id]?.length)
        const haySolicitudEnCurso = Boolean(abortControllersRef.current[cadete.id])

        // Recalcular solo por:
        // 1. Cambio de itinerario (paradas añadidas o reordenadas)
        // 2. Primera carga sin geometría
        // 3. Desvío real confirmado por 2 lecturas consecutivas fuera de la ruta con enfriamiento
        if (
          rutasFirmaRef.current[cadete.id] !== firmaNueva ||
          (!hayGeometria && !haySolicitudEnCurso && tiempoDesdeUltimaSolicitud>=30000) ||
          (puedeRecalcularPorDesvio && !haySolicitudEnCurso)
        ) {
          if (puedeRecalcularPorDesvio) {
            conteoDesviosRef.current[cadete.id] = 0
          }
          const itinerarioCambio = rutasFirmaRef.current[cadete.id] !== firmaNueva
          rutasFirmaRef.current[cadete.id] = firmaNueva
          ultimasSolicitudesRutaRef.current[cadete.id] = {
            lat: puntoActual.latitud,
            lng: puntoActual.longitud,
            at: ahora,
          }

          // Cancelar cÃ¡lculo en vuelo previo para este cadete
          if (itinerarioCambio && abortControllersRef.current[cadete.id]) {
            abortControllersRef.current[cadete.id].abort()
          }

          const abortCtrl = new AbortController()
          abortControllersRef.current[cadete.id] = abortCtrl

           const cadeteCoord = puntoActual
          const cadeteId = cadete.id
          const ejecutarCalculoOSRM = async () => {
            try {
              const resultado = await obtenerRutaConduccion(cadeteCoord, proxima.coordenadas!, abortCtrl.signal)
              if (abortCtrl.signal.aborted) return

              if (resultado && resultado.puntos && resultado.puntos.length > 1) {
                rutasGeometriaRef.current[cadeteId] = resultado.puntos
                indicesRutaRef.current[cadeteId] = 0

                const rKey = `ruta_${cadeteId}`
                if (markersRef.current.rutasBase[rKey]) {
                  markersRef.current.rutasBase[rKey].setLatLngs(resultado.puntos)
                }
                if (markersRef.current.rutasDash[rKey]) {
                  markersRef.current.rutasDash[rKey].setLatLngs(resultado.puntos)
                }
              }
            } catch (err: any) {
              if (err?.name !== 'AbortError') {
                console.warn(`[TorreControl] Error al obtener ruta OSRM para ${cadete.nombre}:`, err)
              }
            }
          }

           void ejecutarCalculoOSRM().finally(() => {
             if (abortControllersRef.current[cadeteId] === abortCtrl) {
               delete abortControllersRef.current[cadeteId]
             }
           })
        }

        if (mismoTramo && !cambioDestino && hayGeometria) return
        // Nunca unir domicilios con una recta mientras esperamos las calles.
        let rutaCoords: [number, number][]
        const geometriaGuardada = rutasGeometriaRef.current[cadete.id]
        if (geometriaGuardada && geometriaGuardada.length > 1) {
          const ultimoIdx = indicesRutaRef.current[cadete.id] || 0
          const nuevoIdx = encontrarIndiceMasCercano(startPoint, geometriaGuardada, ultimoIdx)
          indicesRutaRef.current[cadete.id] = nuevoIdx

          const resto = geometriaGuardada.slice(nuevoIdx + 1)
          rutaCoords = resto.length > 0 ? [startPoint, ...resto] : [startPoint, geometriaGuardada[geometriaGuardada.length - 1]]
        } else {
          rutaCoords = []
        }

        if (!markersRef.current.rutasBase[rutaKey]) {
          markersRef.current.rutasBase[rutaKey] = L.polyline(rutaCoords, {
            color: colorFlota(cadete.id),
            weight: 5,
            opacity: 0.9,
            lineCap: 'round',
            lineJoin: 'round',
            smoothFactor: 1.5, interactive: false,
          }).addTo(map)


        } else {
          markersRef.current.rutasBase[rutaKey].setLatLngs(rutaCoords)
          if (!bajoConsumo) markersRef.current.rutasDash[rutaKey]?.setLatLngs(rutaCoords)
        }
      } else if (todosLosPedidosConCoords.length === 0) {
        // Cadete sin pedidos activos: limpiar polilÃ­neas y geometrÃ­as en memoria
        if (abortControllersRef.current[cadete.id]) {
          abortControllersRef.current[cadete.id].abort()
          delete abortControllersRef.current[cadete.id]
        }
        delete rutasGeometriaRef.current[cadete.id]
        delete rutasFirmaRef.current[cadete.id]
        delete indicesRutaRef.current[cadete.id]
        delete ultimasSolicitudesRutaRef.current[cadete.id]

        if (markersRef.current.rutasBase[rutaKey]) {
          markersRef.current.rutasBase[rutaKey].remove()
          delete markersRef.current.rutasBase[rutaKey]
        }
        if (markersRef.current.rutasDash[rutaKey]) {
          markersRef.current.rutasDash[rutaKey].remove()
          delete markersRef.current.rutasDash[rutaKey]
        }
      }
    })

    // Limpiar clientes que ya no tienen pedido activo
    Object.keys(markersRef.current.clientes).forEach((key) => {
      if (!activeClientOrderIds.has(key)) {
        markersRef.current.clientes[key].remove()
        delete markersRef.current.clientes[key]
        delete firmasMarcadorClienteRef.current[key]
      }
    })
  }, [cadetes, bajoConsumo, focusedId, preview?.length, reanudacion])

  // â”€â”€ 4. Control de Enfoque desde la barra lateral â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  useEffect(() => {
    if (!focusedId || !mapInstanceRef.current) return
    const map = mapInstanceRef.current

    const cadeteMarker = markersRef.current.cadetes[focusedId]
    if (cadeteMarker) {
      setModoCamara('cadete')
      map.flyTo(cadeteMarker.getLatLng(), 16, { animate: true, duration: 0.8 })
      cadeteMarker.openPopup()
      return
    }

    const clientKey = `cliente_${focusedId}`
    const clientMarker = markersRef.current.clientes[clientKey]
    if (clientMarker) {
      map.flyTo(clientMarker.getLatLng(), 16, { animate: true, duration: 0.8 })
      clientMarker.openPopup()
    }
  }, [focusedId])

  // â”€â”€ Acciones de CÃ¡mara HUD â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  useEffect(()=>{
    const map=mapInstanceRef.current
    if(!map)return
    const L:typeof import('leaflet')=require('leaflet')
    const circulos = precisionesRef.current
    const activos = new Set<string>()
    for (const c of cadetes) {
      if (!c.gps_activo || !c.accuracy || c.accuracy <= 35 || c.lat == null || c.lng == null) continue
      activos.add(c.id)
      const radio = Math.min(c.accuracy, 1000)
      const circulo = circulos.get(c.id)
      if (!circulo) {
        circulos.set(c.id, L.circle([c.lat, c.lng], {
          radius: radio, color: colorFlota(c.id), weight: 1, fillOpacity: 0.08, interactive: false,
        }).addTo(map))
      } else {
        const centro = circulo.getLatLng()
        if (c.lat !== centro.lat || c.lng !== centro.lng) circulo.setLatLng([c.lat, c.lng])
        if (radio !== circulo.getRadius()) circulo.setRadius(radio)
      }
    }
    for (const [id, circulo] of circulos) {
      if (!activos.has(id)) {
        circulo.remove()
        circulos.delete(id)
      }
    }
  }, [cadetes])
  const firmaPreview=JSON.stringify(preview||[])
  useEffect(()=>{
    const map=mapInstanceRef.current
    if(!map||firmaPreview==='[]')return
    const L:typeof import('leaflet')=require('leaflet')
    const grupo=L.layerGroup().addTo(map)
    const puntos:Array<[number,number]>=[[LOCAL_LAT,LOCAL_LNG]]
    for(const p of JSON.parse(firmaPreview)){
      if(!Number.isFinite(p.latitud)||!Number.isFinite(p.longitud))continue
      const par:[number,number]=[p.latitud,p.longitud]
      L.marker(par,{icon:L.divIcon({className:'',html:'<b style="display:grid;place-items:center;background:#fbbf24;color:#172033;border:2px solid white;border-radius:50%;width:32px;height:32px">'+puntos.length+'</b>',iconSize:[32,32]})}).addTo(grupo)
      puntos.push(par)
    }
    // La secuencia de preparación se indica con números, sin diagonales entre domicilios.
    map.fitBounds(puntos,{padding:[50,65],maxZoom:16,animate:!bajoConsumo})
    return ()=>{grupo.remove()}
  },[firmaPreview,bajoConsumo])
  const encuadrarTodaLaFlota = () => {
    if (!mapInstanceRef.current) return
    const L = require('leaflet')
    setModoCamara('todo')
    onSelectCadete?.(null)
    const bounds = L.latLngBounds([[LOCAL_LAT, LOCAL_LNG]])

    cadetes.forEach((c) => {
      if (c.lat != null && c.lng != null && c.gps_activo) {
        bounds.extend([c.lat, c.lng])
      }
      // La vista general encuadra motos, no destinos de pedidos futuros.
    })

    mapInstanceRef.current.fitBounds(bounds, { padding: [50, 50], maxZoom: 16, animate: true, duration: 0.8 })
  }

  const centrarEnLocal = () => {
    if (!mapInstanceRef.current) return
    setModoCamara('manual')
    mapInstanceRef.current.flyTo([LOCAL_LAT, LOCAL_LNG], 15, { duration: 0.8 })
  }

  return (
    <div className={`mapa-bajo-consumo-${bajoConsumo ? 'si' : 'no'} relative w-full h-full min-h-[400px] overflow-hidden z-0 bg-slate-100`}>
      <style dangerouslySetInnerHTML={{
        __html: `
        .cadete-headlight-cone {
          position: absolute;
          top: 50%;
          left: 50%;
          width: 54px;
          height: 64px;
          margin-left: -27px;
          margin-top: -64px;
          background: radial-gradient(ellipse at 50% 100%, rgba(254, 240, 138, 0.6) 0%, rgba(253, 224, 71, 0.3) 45%, rgba(253, 224, 71, 0) 80%);
          clip-path: polygon(50% 100%, 12% 0%, 88% 0%);
          transform-origin: 50% 100%;
          pointer-events: none;
          filter: blur(1px);
          z-index: 1;
          will-change: transform;
        }
        .cadete-moto-badge {
          position: relative;
          z-index: 2;
          transform-origin: center center;
          will-change: transform;
        }
        .custom-cadete-animated-marker {
          background: transparent !important;
          border: none !important;
        }
        .cadete-direction-arrow {
          position: absolute;
          top: 50%;
          left: 50%;
          width: 12px;
          height: 12px;
          margin-top: -6px;
          margin-left: -6px;
          z-index: 3;
          transform-origin: center center;
          will-change: transform;
          display: flex;
          align-items: center;
          justify-content: center;
          pointer-events: none;
        }
        .cadete-radar-pulse {
          position: absolute;
          inset: 4px;
          border-radius: 50%;
          border: 2px solid rgba(225, 29, 72, 0.6);
          opacity: 0;
          pointer-events: none;
          z-index: 0;
          will-change: transform, opacity;
          transform: translateZ(0);
        }
        @media (prefers-reduced-motion:no-preference) {
          .en-movimiento .cadete-radar-pulse {
            animation: cadete-pulse 1.8s cubic-bezier(0.215, 0.61, 0.355, 1) infinite;
          }
        }
        @keyframes cadete-pulse {
          0% { transform: scale(0.7); opacity: 0.9; }
          80%, 100% { transform: scale(1.6); opacity: 0; }
        }
        @keyframes polyline-dash {
          to { stroke-dashoffset: -44; }
        }
        .animated-polyline-dash {
          animation: polyline-dash 1.8s linear infinite;
        }
        .mapa-bajo-consumo-si .cadete-headlight-cone,
        .mapa-bajo-consumo-si .cadete-radar-pulse,
        .mapa-bajo-consumo-si .cadete-speed-label {
          display: none !important;
        }
        .mapa-bajo-consumo-si .cadete-moto-badge,
        .mapa-bajo-consumo-si .cadete-direction-arrow {
          will-change: auto;
        }
        .mapa-bajo-consumo-si .animated-polyline-dash {
          animation: none !important;
        }
        .leaflet-container {
          width: 100% !important;
          height: 100% !important;
          background-color: #e2e8f0;
        }
      `,
      }} />

      {/* Contenedor del Mapa Leaflet */}
      <div
        ref={mapContainerRef}
        className="w-full h-full min-h-[260px]"
        style={{ width: '100%', height: '100%', contain: 'layout paint', willChange: 'transform' }}
      />

      {/* HUD de Botones de CÃ¡mara Inteligente en Torre de Control */}
      {!preview?.length && !focusedId && cadetes.filter(c=>c.gps_activo&&c.pedidosActivos?.some(p=>p.estado==='en_camino')).length>1&&
        <div className="pointer-events-none absolute top-16 md:top-4 left-3 z-[400] rounded-full bg-slate-950/90 text-white px-3 py-2 shadow-md text-xs font-semibold">Tocá una moto para ver su próxima parada</div>}
      <div className="absolute top-3.5 right-3.5 z-[400] flex flex-col gap-1.5 bg-white/95 dark:bg-slate-900/95 p-1 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800">
        {/* Ver toda la flota */}
        <button
          type="button"
          onClick={encuadrarTodaLaFlota}
          className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
            modoCamara === 'todo'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title="Ver toda la flota en vivo"
        >
          <Compass size={18} />
        </button>

        {/* Local Chefsy */}
        <button
          type="button"
          onClick={centrarEnLocal}
          className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
          title="Centrar en Local Chefsy"
        >
          <Store size={18} />
        </button>
      </div>

    </div>
  )
}
