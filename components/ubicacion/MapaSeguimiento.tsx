'use client'

import { useEffect, useRef, useState } from 'react'
import { esTramoPropio } from '@/lib/tramo-visible'
import { Pedido } from '@/tipos'
import { 
  UBICACION_LOCAL, 
  calcularDistanciaKm, 
  MAPA_TILES_URL, 
  MAPA_ATTRIBUTION, 
  MAPA_SUBDOMAINS,
  obtenerRutaConduccion,
  proyectarSobreRuta
} from '@/lib/ubicacion'
import { Navigation, Compass, Home, Bike, CheckCircle2, Layers, BellRing, Plus, Minus } from 'lucide-react'
import 'leaflet/dist/leaflet.css'
import { detectarDispositivoModesto } from '@/hooks/useAnimacionesSuaves'

interface Props {
  pedido: Pedido
  /** 'publico': página de seguimiento del cliente. 'admin': modal interno,
   *  sin banners dirigidos al cliente ni offsets de header público. */
  variant?: 'publico' | 'admin'
}

type ModoCamara = 'cadete' | 'todo' | 'cliente' | 'manual'

// Helper: Calcular ángulo de rumbo geográfico (0° a 360°)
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

// Helper: Camino angular más corto (-180° a +180°) para giros naturales
function calcularRumboMasCorto(inicio: number, destino: number): number {
  return ((destino - inicio + 540) % 360) - 180
}

// Helper: Curva de aceleración sinusoidal para deslizamiento ultra fluido
function easeInOutSine(x: number): number {
  return -(Math.cos(Math.PI * x) - 1) / 2
}

// Helper: Distancia euclidiana al cuadrado (rápida para proyectar el cadete sobre la ruta)
function distanciaEuclidianaCuad(p1: [number, number], p2: [number, number]): number {
  const dLat = p1[0] - p2[0]
  const dLng = p1[1] - p2[1]
  return dLat * dLat + dLng * dLng
}

// Helper: Buscar índice más cercano en la ruta sin retroceder
function encontrarIndiceMasCercano(
  pos: [number, number],
  ruta: [number, number][],
  indiceMinimo: number = 0
): number {
  if (!ruta || ruta.length === 0) return 0
  let mejorIndice = indiceMinimo
  let menorDistancia = Infinity

  const inicio = Math.max(0, Math.min(indiceMinimo, ruta.length - 1))
  for (let i = inicio; i < ruta.length; i++) {
    const d = distanciaEuclidianaCuad(pos, ruta[i])
    if (d < menorDistancia) {
      menorDistancia = d
      mejorIndice = i
    }
  }
  return mejorIndice
}

// Helper: Map Matching — distancia mínima en METROS del punto a cualquier SEGMENTO de la polilínea.
// Usa proyección punto→segmento: si el pie de la perpendicular cae dentro del segmento, devuelve
// esa distancia perpendicular (exacta). Si cae fuera, devuelve la distancia al vértice más cercano.
// Esto es lo que usan Uber/Waze para detectar desvíos reales vs. estar en medio de una calle larga.
function distanciaMinAPolilinea(
  pos: [number, number],          // [lat, lng] del cadete
  ruta: [number, number][],       // polilínea descargada de OSRM
  desdeIndice: number = 0         // solo evaluar tramo restante (no ya recorrido)
): number {
  if (!ruta || ruta.length < 2) return Infinity
  const cosLat = Math.cos(pos[0] * Math.PI / 180)
  const M = 111320  // metros por grado de latitud

  let minDist = Infinity
  const inicio = Math.max(0, desdeIndice - 2)  // un poco antes por si el índice está desfasado

  for (let i = inicio; i < ruta.length - 1; i++) {
    const ax = (ruta[i][0] - pos[0]) * M          // Δlat en metros
    const ay = (ruta[i][1] - pos[1]) * M * cosLat  // Δlng en metros
    const bx = (ruta[i+1][0] - ruta[i][0]) * M
    const by = (ruta[i+1][1] - ruta[i][1]) * M * cosLat
    const segLenCuad = bx * bx + by * by

    let distSeg: number
    if (segLenCuad < 1e-10) {
      // Segmento degenerado (puntos idénticos) — distancia al punto
      distSeg = Math.sqrt(ax * ax + ay * ay)
    } else {
      // Proyección del cadete sobre el segmento, clamped a [0,1]
      const t = Math.max(0, Math.min(1, -(ax * bx + ay * by) / segLenCuad))
      const px = ax + t * bx
      const py = ay + t * by
      distSeg = Math.sqrt(px * px + py * py)
    }
    if (distSeg < minDist) minDist = distSeg
  }
  return minDist
}

export default function MapaSeguimiento({ pedido, variant = 'publico' }: Props) {
  const esAdmin = variant === 'admin'
  const mapRef = useRef<HTMLDivElement>(null)
  const leafletMapRef = useRef<any>(null)
  const markersRef = useRef<{ local?: any; cliente?: any; cadete?: any }>({})
  const polylineRef = useRef<{core?:import('leaflet').Polyline}>({})
  const rutaGeometriaRef = useRef<[number, number][]>([])
  const estaVisibleRef = useRef<boolean>(true)
  const indiceRutaRef = useRef<number>(0)
  const ultimoRenderPolilineaRef = useRef<number>(0)
  const ultimoIndiceRutaDibujadoRef = useRef<number>(-1)

  // ── Detección de Desvío y Re-cálculo Adaptativo ────────────────────────────
  const ultimoRecalculoRef = useRef<number>(0)       // timestamp del último recálculo
  const recalculandoRef = useRef<boolean>(false)     // evita llamadas paralelas
  const conteoDesviosRef = useRef<number>(0)         // contador de lecturas consecutivas fuera de ruta (regla de los 2 strikes)

  // ── Referencias del Motor de Interpolación a 60 FPS ─────────────────────────
  const animFrameRef = useRef<number | null>(null)
  const posicionAnimadaRef = useRef<{ latitud: number; longitud: number; rumbo: number } | null>(null)
  const posicionInicioRef = useRef<{ latitud: number; longitud: number; rumbo: number } | null>(null)
  const posicionDestinoRef = useRef<{ latitud: number; longitud: number; rumbo: number } | null>(null)
  const animStartTimeRef = useRef<number>(0)
  const duracionAnimacionRef = useRef<number>(3500)
  const tiempoUltimoUpdateRef = useRef<number>(0)
  
  const [mapaListo, setMapaListo] = useState(false)
  const [distanciaRestanteKm, setDistanciaRestanteKm] = useState<number | null>(null)
  // Solo actualiza el estado si cambia el umbral de "en la puerta" (<90 m)
  // o la distancia varió >= 50 m: evita re-renders en cada ping GPS.
  const actualizarDistanciaRestante = (nuevo: number | null) => {
    setDistanciaRestanteKm((prev) => {
      if (prev === null || nuevo === null) return nuevo
      const cambiaUmbral = (prev < 0.09) !== (nuevo < 0.09)
      if (!cambiaUmbral && Math.abs(prev - nuevo) < 0.05) return prev
      return nuevo
    })
  }
  const [modoCamara, setModoCamara] = useState<ModoCamara>('todo')
  const modoCamaraRef = useRef<ModoCamara>('todo')
  const elementosCadeteRef = useRef<{ rotables: HTMLElement[]; flip: HTMLElement | null; root: HTMLElement | null } | null>(null)
  const ultimoRumboAplicadoRef = useRef(-999)
  const encuadreRef = useRef<string | null>(null)

  // Datos de entrega conjunta / paradas múltiples
  const paradasPrevias = Number((pedido as any).paradas_previas ?? 0)
  const totalParadas = Number((pedido as any).total_paradas ?? 1)
  const paradaActual = Number((pedido as any).parada_actual ?? 1)

  const esProximaEntrega = (pedido as any).es_proxima_entrega !== undefined 
    ? Boolean((pedido as any).es_proxima_entrega) 
    : (paradasPrevias === 0)

  const mostrarRuta = esAdmin
    ? !['entregado','cancelado'].includes(pedido.estado)
    : esTramoPropio(pedido) && !!pedido.cadete_coordenadas

  useEffect(() => {
    modoCamaraRef.current = modoCamara
  }, [modoCamara])

  // ── 1. Calcular distancia en tiempo real (sin ETA de minutos para no generar ansiedad) ──
  useEffect(() => {
    if (['entregado', 'cancelado'].includes(pedido.estado)) {
      actualizarDistanciaRestante(null)
      return
    }

    if (pedido.cadete_coordenadas && pedido.coordenadas && ['listo', 'en_camino'].includes(pedido.estado)) {
      const distDirecta = calcularDistanciaKm(pedido.cadete_coordenadas, pedido.coordenadas)
      const distRuta = distDirecta * 1.3 // Factor de aproximación de calles
      actualizarDistanciaRestante(distRuta)
    } else {
      actualizarDistanciaRestante(null)
    }
  }, [
    pedido.cadete_coordenadas?.latitud, 
    pedido.cadete_coordenadas?.longitud, 
    pedido.coordenadas?.latitud, 
    pedido.coordenadas?.longitud, 
    pedido.estado
  ])

  // ── 1.1. Ref siempre actualizado con el último pedido (sin stale closures) ──────
  // Esto es clave: cuando el recálculo se dispara desde el loop de animación,
  // necesita leer la posición ACTUAL del cadete, no la del último useEffect.
  const pedidoRef = useRef(pedido)
  useEffect(() => { pedidoRef.current = pedido })

  // Un único tramo por destino. El mismo controlador invalida tanto la
  // primera consulta como cualquier recálculo por desvío.
  const recalcularRutaRef = useRef<(() => Promise<void>) | null>(null)
  const conGps = !!pedido.cadete_coordenadas
  useEffect(() => {
    rutaGeometriaRef.current = []
    indiceRutaRef.current = 0
    conteoDesviosRef.current = 0
    ultimoIndiceRutaDibujadoRef.current = -1
    polylineRef.current.core?.setLatLngs([])
    if (!mapaListo || !mostrarRuta || !pedido.coordenadas || !leafletMapRef.current) return

    const L:typeof import('leaflet') = require('leaflet')
    const linea = polylineRef.current.core ??= L.polyline([], {
      color:'#047857', weight:5, opacity:0.92, lineCap:'round',
      lineJoin:'round', interactive:false, smoothFactor:1.2
    }).addTo(leafletMapRef.current)
    const destino = pedido.coordenadas
    let solicitud:AbortController|undefined
    const cargar = async () => {
      solicitud?.abort()
      const actual = solicitud = new AbortController()
      const origen = pedidoRef.current.cadete_coordenadas ?? UBICACION_LOCAL
      ultimoRecalculoRef.current=Date.now()
      const ruta = await obtenerRutaConduccion(origen,destino,actual.signal)
      if (actual.signal.aborted || !ruta || ruta.puntos.length < 2) return
      const pos = pedidoRef.current.cadete_coordenadas ?? origen
      const inicio:[number,number]=[pos.latitud,pos.longitud]
      const indice=encontrarIndiceMasCercano(inicio,ruta.puntos,0)
      rutaGeometriaRef.current=ruta.puntos
      indiceRutaRef.current=indice
      linea.setLatLngs([inicio,...ruta.puntos.slice(indice+1)])
      if (typeof ruta.distanciaKm==='number') actualizarDistanciaRestante(ruta.distanciaKm)
    }
    recalcularRutaRef.current = cargar
    void cargar().catch(()=>{})
    return () => {
      solicitud?.abort()
      recalcularRutaRef.current=null
      linea.setLatLngs([])
    }
  },[mapaListo,mostrarRuta,conGps,pedido.id,pedido.cadete_id,pedido.coordenadas?.latitud,pedido.coordenadas?.longitud])

  // 2. Inicializar el mapa Leaflet SOLO UNA VEZ al montar ───────────────────
  useEffect(() => {
    if (typeof window === 'undefined' || !mapRef.current) return

    const L = require('leaflet')

    if ((mapRef.current as any)._leaflet_id) {
      delete (mapRef.current as any)._leaflet_id
    }

    if (!leafletMapRef.current) {
      const mapa = L.map(mapRef.current, {
        preferCanvas: true,
        zoomControl: false,
        attributionControl: false,
        touchZoom: true,
        scrollWheelZoom: true,
        doubleClickZoom: true,
        boxZoom: true,
        dragging: true,
        tap: false,
      }).setView([UBICACION_LOCAL.latitud, UBICACION_LOCAL.longitud], 14)

      const esModestoMapa = detectarDispositivoModesto()
      // Capa HD (Google Maps con máxima compatibilidad y carga inmediata sin API key)
      L.tileLayer(MAPA_TILES_URL, {
        attribution: MAPA_ATTRIBUTION,
        subdomains: MAPA_SUBDOMAINS,
        maxZoom: 20,
        keepBuffer: esModestoMapa ? 1 : 2,
        fadeAnimation: !esModestoMapa,
        updateWhenIdle: true,
        updateWhenZooming: false,
      }).addTo(mapa)

      // Asegurar que todos los controladores táctiles y gestos estén activos en celular
      mapa.touchZoom.enable()
      mapa.doubleClickZoom.enable()
      mapa.scrollWheelZoom.enable()
      mapa.dragging.enable()

      // Listener: Si el usuario mueve o zoomea el mapa con el dedo/mouse, cambiar a modo manual
      mapa.on('dragstart zoomstart', () => {
        setModoCamara('manual')
      })

      // Marcador del Local Chefsy
      const localIcon = L.divIcon({
        html: `
          <div style="display:flex;flex-direction:column;align-items:center;user-select:none;">
            <div style="background: white; width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; border-radius: 50%; border: 2.5px solid #2A6348; box-shadow: 0 4px 8px rgba(0,0,0,0.2);">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2A6348" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/></svg>
            </div>
            <div style="margin-top:2px;background:#2A6348;color:#ffffff;font-size:10px;font-weight:900;padding:1px 6px;border-radius:8px;box-shadow:0 2px 4px rgba(0,0,0,0.25);white-space:nowrap;border:1px solid #ffffff;">
              Chefsy Local
            </div>
          </div>
        `,
        className: 'custom-local-tracking-icon',
        iconSize: [80, 56],
        iconAnchor: [40, 18],
      })

      markersRef.current.local = L.marker([UBICACION_LOCAL.latitud, UBICACION_LOCAL.longitud], {
        icon: localIcon,
        zIndexOffset: 100,
      }).addTo(mapa).bindPopup('Chefsy (Local)')

      leafletMapRef.current = mapa
      setMapaListo(true)
    }

    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && mapRef.current) {
      resizeObserver = new ResizeObserver(() => {
        if (leafletMapRef.current) {
          leafletMapRef.current.invalidateSize({ pan: false })
        }
      })
      resizeObserver.observe(mapRef.current)
    }

    const timer1 = setTimeout(() => {
      if (leafletMapRef.current) leafletMapRef.current.invalidateSize()
    }, 100)

    const timer2 = setTimeout(() => {
      if (leafletMapRef.current) leafletMapRef.current.invalidateSize()
    }, 400)

    return () => {
      clearTimeout(timer1)
      clearTimeout(timer2)
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current)
      }
      if (resizeObserver) resizeObserver.disconnect()
      if (leafletMapRef.current) {
        markersRef.current = {}
        polylineRef.current = {}
        setMapaListo(false)
      }
      if (mapRef.current && (mapRef.current as any)._leaflet_id) {
        delete (mapRef.current as any)._leaflet_id
      }
    }
  }, [])

  // ── 3. Actualizar marcador del Cliente ──────────────────────────────────────
  useEffect(() => {
    if (!mapaListo || !leafletMapRef.current || !pedido.coordenadas) return

    const L = require('leaflet')
    const { latitud, longitud } = pedido.coordenadas
    const esEntregado = pedido.estado === 'entregado'

    const clienteIcon = L.divIcon({
      html: `
        <div style="display:flex;flex-direction:column;align-items:center;user-select:none;">
          <div style="background:${esEntregado ? '#059669' : '#2563EB'};color:#fff;width:38px;height:38px;display:flex;align-items:center;justify-content:center;border-radius:50%;border:2.5px solid #fff;box-shadow:0 4px 10px ${esEntregado ? 'rgba(5,150,105,0.45)' : 'rgba(37,99,235,0.4)'};">
            ${esEntregado
              ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
              : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>'
            }
          </div>
          <div style="margin-top:2px;background:${esEntregado ? '#065F46' : '#1e40af'};color:#ffffff;font-size:11px;font-weight:800;padding:2px 8px;border-radius:10px;box-shadow:0 2px 6px rgba(0,0,0,0.25);white-space:nowrap;max-width:140px;overflow:hidden;text-overflow:ellipsis;border:1.5px solid #ffffff;letter-spacing:0.2px;">
            ${pedido.cliente || 'Tu Domicilio'} ${totalParadas > 1 && paradasPrevias > 0 && !esEntregado ? `(Parada ${paradaActual})` : ''} ${esEntregado ? '(Entregado ✓)' : ''}
          </div>
        </div>
      `,
      className: 'custom-cliente-tracking-icon',
      iconSize: [140, 68],
      iconAnchor: [70, 19],
      popupAnchor: [0, -22],
    })

    if (markersRef.current.cliente) {
      markersRef.current.cliente.setLatLng([latitud, longitud])
      markersRef.current.cliente.setIcon(clienteIcon)
    } else {
      markersRef.current.cliente = L.marker([latitud, longitud], {
        icon: clienteIcon,
        zIndexOffset: 200,
      }).addTo(leafletMapRef.current).bindPopup(`Destino de entrega: ${pedido.cliente}${esEntregado ? ' (Entregado)' : ''}`)
    }
  }, [mapaListo, pedido.coordenadas?.latitud, pedido.coordenadas?.longitud, pedido.cliente, pedido.estado, totalParadas, paradaActual])

  // 3.2. Suspensión de recursos al pasar a segundo plano (Battery/CPU Saver) ─
  useEffect(() => {
    const handleVisibilidad = () => {
      const visible = !document.hidden
      estaVisibleRef.current = visible
      if (!visible) {
        if (animFrameRef.current) {
          cancelAnimationFrame(animFrameRef.current)
          animFrameRef.current = null
        }
      } else {
        if (markersRef.current.cadete && posicionDestinoRef.current) {
          markersRef.current.cadete.setLatLng([
            posicionDestinoRef.current.latitud,
            posicionDestinoRef.current.longitud
          ])
        }
      }
    }

    document.addEventListener('visibilitychange', handleVisibilidad)
    return () => document.removeEventListener('visibilitychange', handleVisibilidad)
  }, [])

  // ── 4. MOTOR DE INTERPOLACIÓN CONTINUO A 60 FPS (GLIDING ENGINE) ─────────────
  useEffect(() => {
    if (!mapaListo || !leafletMapRef.current) return

    if (['entregado', 'cancelado'].includes(pedido.estado) || !pedido.cadete_coordenadas) {
      if (markersRef.current.cadete) {
        markersRef.current.cadete.remove()
        markersRef.current.cadete = null
        elementosCadeteRef.current = null
        ultimoRumboAplicadoRef.current = -999
      }
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current)
        animFrameRef.current = null
      }
      posicionAnimadaRef.current = null
      posicionInicioRef.current = null
      posicionDestinoRef.current = null
      return
    }

    const L = require('leaflet')
    const esModestoAnim = detectarDispositivoModesto()
    const umbralPolilineaMs = esModestoAnim ? 600 : 300

    const rawLat = Number(pedido.cadete_coordenadas?.latitud)
    const rawLng = Number(pedido.cadete_coordenadas?.longitud)
    if (!Number.isFinite(rawLat) || !Number.isFinite(rawLng)) return

    const targetLat = rawLat
    const targetLng = rawLng
    const ahora = performance.now()

    // Medir dinámicamente el intervalo entre reportes GPS para sincronizar la duración con solapamiento continuo según la cadencia real
    if (tiempoUltimoUpdateRef.current > 0) {
      const lapsoReal = ahora - tiempoUltimoUpdateRef.current
      duracionAnimacionRef.current = lapsoReal>12000 ? 300 : Math.min(Math.max(lapsoReal * 0.95, 400), 4800)
    }
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches) duracionAnimacionRef.current=1
    tiempoUltimoUpdateRef.current = ahora

    // ── Map Matching Eficiente con Regla de 2 Strikes:
    // Se ejecuta SOLO al recibir un ping GPS nuevo (cada 2.5-3 seg), NUNCA en requestAnimationFrame
    const rutaActualMatching = rutaGeometriaRef.current
    if (rutaActualMatching && rutaActualMatching.length >= 2) {
      const posGps: [number, number] = [targetLat, targetLng]
      const idxGps = encontrarIndiceMasCercano(posGps, rutaActualMatching, indiceRutaRef.current)
      const distanciaDesvioM = distanciaMinAPolilinea(posGps, rutaActualMatching, idxGps)

      const THRESHOLD_DESVIO_M = 55 // 55 metros fuera de la calle → posible desvío
      const COOLDOWN_MS = 10_000    // 10s mínimo entre recálculos

      if (distanciaDesvioM > THRESHOLD_DESVIO_M) {
        conteoDesviosRef.current += 1
      } else {
        conteoDesviosRef.current = 0
      }

      // Solo se dispara recálculo si 2 pings consecutivos confirman que el cadete abandonó la ruta (evita falsos desvíos al doblar)
      if (
        conteoDesviosRef.current >= 2 &&
        !recalculandoRef.current &&
        Date.now() - ultimoRecalculoRef.current > COOLDOWN_MS &&
        recalcularRutaRef.current
      ) {
        conteoDesviosRef.current = 0
        recalculandoRef.current = true
        ultimoRecalculoRef.current = Date.now()
        recalcularRutaRef.current()
          .catch(() => {})
          .finally(() => { recalculandoRef.current = false })
      }
    }


    if(mostrarRuta && !rutaActualMatching.length && !recalculandoRef.current &&
       Date.now()-ultimoRecalculoRef.current>30000 && recalcularRutaRef.current){
      recalculandoRef.current=true
      void recalcularRutaRef.current().catch(()=>{}).finally(()=>{recalculandoRef.current=false})
    }

    // Helper para actualizar la rotación en el DOM sin recrear elementos.
    // Los nodos se cachean una sola vez (antes: querySelectorAll a 60 fps).
    const aplicarRotacionAlElemento = (rumboGrados: number) => {
      const markerInst = markersRef.current.cadete
      if (!markerInst) return
      let cacheRecienCreado = false
      if (!elementosCadeteRef.current) {
        const iconElement = markerInst.getElement()
        if (!iconElement) return
        elementosCadeteRef.current = {
          rotables: Array.from(iconElement.querySelectorAll('.cadete-rotatable')) as HTMLElement[],
          flip: iconElement.querySelector('.cadete-moto-flip') as HTMLElement | null,
          root: iconElement,
        }
        if (esModestoAnim) iconElement.classList.add('cadete-sin-blur')
        cacheRecienCreado = true
      }
      // Cuantización de rumbo: en tramos rectos no escribir el DOM cada frame
      if (!cacheRecienCreado && Math.abs(rumboGrados - ultimoRumboAplicadoRef.current) < 1) return
      ultimoRumboAplicadoRef.current = rumboGrados
      const { rotables, flip } = elementosCadeteRef.current

      // 1. Rotar faro delantero y flecha en 360° siguiendo la calle
      rotables.forEach((el) => {
        if (el.classList.contains('cadete-direction-arrow')) {
          el.style.transform = `rotate(${rumboGrados}deg) translateY(-25px)`
        } else {
          el.style.transform = `rotate(${rumboGrados}deg)`
        }
      })

      // 2. Espejar la moto horizontalmente si va al Oeste (NUNCA patas para arriba)
      if (flip) {
        const esOeste = rumboGrados > 180 && rumboGrados < 360
        flip.style.transform = esOeste ? 'scaleX(-1)' : 'scaleX(1)'
      }
    }

    // Constructor de HTML del marcador con faro delantero en 360° y moto siempre al derecho
    const generarHtmlCadete = (rumboInicial: number) => {
      const esOesteInicial = rumboInicial > 180 && rumboInicial < 360
      return `
        <div class="cadete-marker-outer" style="position:relative; width:54px; height:54px; display:flex; align-items:center; justify-content:center;">
          <!-- Haz de luz / Faro delantero que ilumina la calle hacia donde va en 360° -->
          <div class="cadete-headlight-cone cadete-rotatable" style="transform: rotate(${rumboInicial}deg);"></div>
          <!-- Onda de radar de presencia -->
          <div class="cadete-radar-pulse"></div>
          <!-- Badge circular 3D de la moto (permanece siempre derecho con ruedas al piso) -->
          <div class="cadete-moto-badge" style="width:44px; height:44px; background:#E11D48; border:2.5px solid white; border-radius:50%; box-shadow:0 4px 14px rgba(225,29,72,0.6); display:flex; align-items:center; justify-content:center; cursor:pointer;">
            <span class="cadete-moto-flip" style="display:inline-flex; align-items:center; justify-content:center; line-height:1; transition:transform 0.15s ease-out; transform:${esOesteInicial ? 'scaleX(-1)' : 'scaleX(1)'};">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="17.5" r="3.5"/><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="15" cy="5" r="1"/><path d="M12 17.5V14l-3-3 4-3 2 3h2"/></svg>
            </span>
          </div>
          <!-- Flecha direccional de navegación en 360° -->
          <div class="cadete-direction-arrow cadete-rotatable" style="position:absolute; top:2px; transform: rotate(${rumboInicial}deg) translateY(-25px); display:flex; align-items:center; justify-content:center; color:#E11D48; filter:drop-shadow(0 1px 2px rgba(255,255,255,0.9));">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2L3 21h18L12 2z"/>
            </svg>
          </div>
        </div>
      `
    }

    // Posición GPS real y fiel para seguimiento continuo (sin desvíos ni saltos artificiales)
    const destinoLat = targetLat
    const destinoLng = targetLng

    // Caso 1: Primera vez que recibimos posición
    if (!posicionAnimadaRef.current) {
      posicionAnimadaRef.current = { latitud: destinoLat, longitud: destinoLng, rumbo: 0 }
      posicionInicioRef.current = { latitud: destinoLat, longitud: destinoLng, rumbo: 0 }
      posicionDestinoRef.current = { latitud: destinoLat, longitud: destinoLng, rumbo: 0 }

      const cadeteIcon = L.divIcon({
        html: generarHtmlCadete(0),
        className: 'cadete-marker-leaflet-container',
        iconSize: [54, 54],
        iconAnchor: [27, 27],
      })

      markersRef.current.cadete = L.marker([destinoLat, destinoLng], {
        icon: cadeteIcon,
        zIndexOffset: 300,
      }).addTo(leafletMapRef.current).bindPopup(`Repartidor: ${pedido.cadete_nombre || 'En camino'}`)
      const elementoCadete = markersRef.current.cadete.getElement()
      if (elementoCadete) {
        elementosCadeteRef.current = {
          rotables: Array.from(elementoCadete.querySelectorAll('.cadete-rotatable')) as HTMLElement[],
          flip: elementoCadete.querySelector('.cadete-moto-flip') as HTMLElement | null,
          root: elementoCadete,
        }
        if (esModestoAnim) elementoCadete.classList.add('cadete-sin-blur')
      }
      return
    }

    // Calcular distancia al nuevo punto
    const distDelta = Math.sqrt(
      Math.pow(destinoLat - posicionAnimadaRef.current.latitud, 2) +
      Math.pow(destinoLng - posicionAnimadaRef.current.longitud, 2)
    )

    // Si el cambio es microscópico (< 1 metro), no reiniciar bucle
    if (distDelta < 0.00001) return

    // Calcular nuevo rumbo hacia el nuevo destino
    const targetHeading = Math.round(
      calcularRumbo(
        posicionAnimadaRef.current.latitud,
        posicionAnimadaRef.current.longitud,
        destinoLat,
        destinoLng
      )
    )

    // El punto de partida de la nueva animación es EXACTAMENTE donde se encuentra actualmente la moto (cero saltos)
    posicionInicioRef.current = { ...posicionAnimadaRef.current }
    posicionDestinoRef.current = { latitud: destinoLat, longitud: destinoLng, rumbo: targetHeading }
    animStartTimeRef.current = performance.now()

    // Si había una animación previa en curso, cancelarla para empalmar sin tirones
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current)
    }

    // Bucle continuo a 60 fotogramas por segundo (RequestAnimationFrame)
    const pasoGliding = (timestamp: number) => {
      if (!estaVisibleRef.current) return

      const inicio = posicionInicioRef.current
      const destino = posicionDestinoRef.current
      const cadeteMarker = markersRef.current.cadete

      if (!inicio || !destino || !cadeteMarker) return

      const tiempoTranscurrido = timestamp - animStartTimeRef.current
      const progresoCrudo = Math.min(Math.max(tiempoTranscurrido / duracionAnimacionRef.current, 0), 1)
      // Desplazamiento sinusoidal suave para eliminar saltos y tirones
      const progreso = progresoCrudo * 0.85 + easeInOutSine(progresoCrudo) * 0.15

      // 1. Interpolación de Latitud y Longitud (conversión explícita a número para evitar concatenación de cadenas)
      const inicioLat = Number(inicio.latitud)
      const destinoLat = Number(destino.latitud)
      const inicioLng = Number(inicio.longitud)
      const destinoLng = Number(destino.longitud)

      const latActual = inicioLat + (destinoLat - inicioLat) * progreso
      const lngActual = inicioLng + (destinoLng - inicioLng) * progreso

      // 2. Interpolación del Rumbo por el camino angular más corto
      const deltaRumbo = calcularRumboMasCorto(inicio.rumbo, destino.rumbo)
      const rumboActual = (inicio.rumbo + deltaRumbo * progreso + 360) % 360

      if (Number.isFinite(latActual) && Number.isFinite(lngActual)) {
        // Almacenar posición animada actual
        posicionAnimadaRef.current = {
          latitud: latActual,
          longitud: lngActual,
          rumbo: rumboActual
        }

        // Actualizar posición del marcador en Leaflet
        cadeteMarker.setLatLng([latActual, lngActual])
      }

      // Actualizar rotación del faro y la moto en CSS
      aplicarRotacionAlElemento(rumboActual)
      // Pulso radar solo mientras la moto se mueve (si no, repaint constante)
      elementosCadeteRef.current?.root?.classList.toggle('cadete-en-movimiento', progresoCrudo < 1)

      // 3. Acortar y desvanecer la polilínea de la ruta de forma desacoplada y eficiente
      if (mostrarRuta) {
        const rutaCompleta = rutaGeometriaRef.current
        const posCadete: [number, number] = [latActual, lngActual]

        if (rutaCompleta.length >= 2) {
          const nuevoIndice = encontrarIndiceMasCercano(posCadete, rutaCompleta, indiceRutaRef.current)
          indiceRutaRef.current = Math.max(indiceRutaRef.current, nuevoIndice)
          const idx = indiceRutaRef.current

          // Rendimiento crítico:
          // El marcador viaja a 60 FPS fluidos por GPU. Las polilíneas SVG solo se recalculan
          // si el cadete avanzó al siguiente nodo de la ruta o cada ~300ms para conectar la punta.
          // Esto recorta el 95% de mutaciones DOM/SVG por segundo evitando caídas de FPS.
          const debeActualizarRuta =
            idx !== ultimoIndiceRutaDibujadoRef.current ||
            timestamp - ultimoRenderPolilineaRef.current > umbralPolilineaMs

          if (debeActualizarRuta) {
            ultimoRenderPolilineaRef.current = timestamp
            ultimoIndiceRutaDibujadoRef.current = idx

            polylineRef.current.core?.setLatLngs([posCadete,...rutaCompleta.slice(idx+1)])
          }
        }
      }

      // 4. Si la cámara está fijada en el cadete, acompañar suavemente a 60 FPS
      if (modoCamaraRef.current === 'cadete' && leafletMapRef.current) {
        leafletMapRef.current.panTo([latActual, lngActual], { animate: false })
      }

      // Continuar hasta completar el trayecto o hasta que llegue un nuevo punto
      if (progresoCrudo < 1) {
        animFrameRef.current = requestAnimationFrame(pasoGliding)
      }
    }

    animFrameRef.current = requestAnimationFrame(pasoGliding)
  }, [mapaListo, pedido.cadete_coordenadas?.latitud, pedido.cadete_coordenadas?.longitud, pedido.estado, esProximaEntrega, mostrarRuta, pedido.cadete_id])

  // 6. Auto-encuadre inicial cuando cambia pedido ────────────────────────────
  useEffect(() => {
    if (!mapaListo || !leafletMapRef.current || modoCamara !== 'todo') return
    const L = require('leaflet')

    if (['entregado', 'cancelado'].includes(pedido.estado)) {
      if (pedido.coordenadas) {
        leafletMapRef.current.setView([pedido.coordenadas.latitud, pedido.coordenadas.longitud], 16, { animate: true })
      }
      return
    }

    const bounds = L.latLngBounds(pedido.cadete_coordenadas && pedido.coordenadas ? [] : [[UBICACION_LOCAL.latitud, UBICACION_LOCAL.longitud]])
    if (pedido.coordenadas) {
      bounds.extend([pedido.coordenadas.latitud, pedido.coordenadas.longitud])
    }
    if (pedido.cadete_coordenadas) {
      bounds.extend([pedido.cadete_coordenadas.latitud, pedido.cadete_coordenadas.longitud])
    }
    if (rutaGeometriaRef.current.length > 0) {
      bounds.extend(rutaGeometriaRef.current)
    }
    // Anti-refit: en cada ping GPS este efecto corría fitBounds animado.
    // Solo re-encuadra si cambió el destino/estado o algo quedó fuera de vista.
    const claveEncuadre = `${pedido.coordenadas?.latitud},${pedido.coordenadas?.longitud},${pedido.estado}`
    const mapa = leafletMapRef.current
    if (encuadreRef.current === claveEncuadre) {
      const actuales = mapa.getBounds()
      if (actuales.contains(bounds.getNorthWest()) && actuales.contains(bounds.getSouthEast())) return
    }
    encuadreRef.current = claveEncuadre
    mapa.fitBounds(bounds, { padding: [45, 45], maxZoom: 16, animate: true })
  }, [mapaListo, pedido.coordenadas?.latitud, pedido.coordenadas?.longitud, pedido.cadete_coordenadas?.latitud, pedido.estado])

  // ── Acciones de Cámara HUD ──────────────────────────────────────────────────
  const enfocarCadete = () => {
    if (!leafletMapRef.current || !pedido.cadete_coordenadas) return
    setModoCamara('cadete')
    const pos = posicionAnimadaRef.current || pedido.cadete_coordenadas
    leafletMapRef.current.flyTo(
      [pos.latitud, pos.longitud],
      16,
      { duration: 0.8 }
    )
  }

  const enfocarRutaCompleta = () => {
    if (!leafletMapRef.current) return
    const L = require('leaflet')
    setModoCamara('todo')
    const bounds = L.latLngBounds(pedido.cadete_coordenadas && pedido.coordenadas ? [] : [[UBICACION_LOCAL.latitud, UBICACION_LOCAL.longitud]])
    if (pedido.coordenadas) {
      bounds.extend([pedido.coordenadas.latitud, pedido.coordenadas.longitud])
    }
    const pos = posicionAnimadaRef.current || pedido.cadete_coordenadas
    if (pos) {
      bounds.extend([pos.latitud, pos.longitud])
    }
    if (rutaGeometriaRef.current.length > 0) {
      bounds.extend(rutaGeometriaRef.current)
    }
    leafletMapRef.current.fitBounds(bounds, { padding: [45, 45], maxZoom: 16, animate: true, duration: 0.8 })
  }

  const enfocarCliente = () => {
    if (!leafletMapRef.current || !pedido.coordenadas) return
    setModoCamara('cliente')
    leafletMapRef.current.flyTo(
      [pedido.coordenadas.latitud, pedido.coordenadas.longitud],
      16,
      { duration: 0.8 }
    )
  }

  const esperandoGps = !pedido.cadete_coordenadas
  const enLaPuerta = mostrarRuta && esProximaEntrega && distanciaRestanteKm !== null && distanciaRestanteKm < 0.09 && ['listo', 'en_camino'].includes(pedido.estado)

  return (
    <div className="absolute inset-0 w-full h-full overflow-hidden z-0 bg-slate-100">
      <style dangerouslySetInnerHTML={{
        __html: `
        /* Haz de luz / Faro delantero de la moto */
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
          transition: transform 0.08s linear;
        }
        .cadete-sin-blur .cadete-headlight-cone {
          filter: none;
        }
        .cadete-moto-badge {
          position: relative;
          z-index: 2;
          transform-origin: center center;
          transition: transform 0.08s linear;
        }
        .cadete-direction-arrow {
          position: absolute;
          z-index: 3;
          transform-origin: 50% 27px;
          transition: transform 0.08s linear;
        }
        .cadete-radar-pulse {
          position: absolute;
          inset: 4px;
          border-radius: 50%;
          border: 2px solid rgba(225, 29, 72, 0.6);
          opacity: 0;
          pointer-events: none;
          z-index: 0;
        }
        .cadete-en-movimiento .cadete-radar-pulse {
          animation: cadete-pulse 1.8s cubic-bezier(0.215, 0.61, 0.355, 1) infinite;
        }
        @keyframes cadete-pulse {
          0% { transform: scale(0.7); opacity: 0.9; }
          80%, 100% { transform: scale(1.6); opacity: 0; }
        }
        .leaflet-container {
          width: 100% !important;
          height: 100% !important;
          background-color: #0b0f19 !important;
          touch-action: none !important;
        }
      `,
      }} />

      {/* Contenedor del Mapa Leaflet (100% absoluto con touch-action liberado para zoom táctil y aislamiento GPU) */}
      <div ref={mapRef} className="w-full h-full" style={{ width: '100%', height: '100%', touchAction: 'none', contain: 'layout paint', willChange: 'transform' }} />

      {/* HUD Superior con Estado Claro (debajo del header flotante) */}
      {!esAdmin ? (
        pedido.estado === 'entregado' ? (
        <div className="absolute top-[11.5rem] sm:top-44 left-0 right-0 z-[350] flex justify-center pointer-events-none px-3">
          <div className="bg-[#032e22] text-white px-4 py-1.5 rounded-full shadow-2xl flex items-center gap-2.5 animate-in fade-in slide-in-from-top-2 border border-emerald-400/40 pointer-events-auto">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
            <span className="text-xs font-bold text-white/95 tracking-wide">
              ¡Pedido entregado con éxito! Que lo disfrutes.
            </span>
          </div>
        </div>
      ) : enLaPuerta ? (
        <div className="absolute top-[11.5rem] sm:top-44 left-0 right-0 z-[350] flex justify-center pointer-events-none px-3">
          <div className="bg-[#032e22] text-white px-4 py-2 rounded-2xl shadow-[0_12px_32px_rgba(0,0,0,0.6)] flex items-center gap-3 border border-emerald-400/50 animate-in fade-in slide-in-from-top-2 duration-300 pointer-events-auto">
            <div className="relative flex items-center justify-center w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 shrink-0">
              <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400"></span>
              </span>
              <BellRing size={16} className="text-emerald-300" />
            </div>
            <div className="text-left">
              <span className="text-[11px] font-black uppercase tracking-wider text-emerald-400 block">
                ¡El repartidor está en tu puerta!
              </span>
              <span className="text-xs font-semibold text-white/90 block">
                Por favor salí a recibir tu pedido
              </span>
            </div>
          </div>
        </div>
      ) : null
      ) : null}

      {/* HUD de Botones de Cámara Inteligente y Zoom */}
      <div className={`absolute ${esAdmin ? 'top-3' : 'top-[11.5rem] sm:top-44'} right-3.5 z-[350] flex flex-col gap-1.5 bg-white/95 dark:bg-slate-900/95 p-1 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800`}>
        {/* Acercar Zoom (+) */}
        <button
          type="button"
          onClick={() => {
            setModoCamara('manual')
            leafletMapRef.current?.zoomIn()
          }}
          className="w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 shadow-2xs"
          title="Acercar mapa (+)"
        >
          <Plus size={18} />
        </button>

        {/* Alejar Zoom (-) */}
        <button
          type="button"
          onClick={() => {
            setModoCamara('manual')
            leafletMapRef.current?.zoomOut()
          }}
          className="w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 shadow-2xs"
          title="Alejar mapa (-)"
        >
          <Minus size={18} />
        </button>

        <div className="w-full h-px bg-slate-200 dark:bg-slate-800 my-0.5" />

        {/* Seguir al Cadete */}
        {!['entregado', 'cancelado'].includes(pedido.estado) && (
          <button
            type="button"
            onClick={enfocarCadete}
            disabled={!pedido.cadete_coordenadas}
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
              modoCamara === 'cadete'
                ? 'bg-rose-500 text-white shadow-md shadow-rose-500/30'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40'
            }`}
            title="Seguir al repartidor en vivo"
          >
            <Bike size={18} />
          </button>
        )}

        {/* Ver Ruta Completa */}
        <button
          type="button"
          onClick={enfocarRutaCompleta}
          className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
            modoCamara === 'todo'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title="Ver ruta completa (Local, Repartidor y Casa)"
        >
          <Compass size={18} />
        </button>

        {/* Mi Domicilio */}
        <button
          type="button"
          onClick={enfocarCliente}
          disabled={!pedido.coordenadas}
          className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
            modoCamara === 'cliente'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40'
          }`}
          title="Centrar en mi domicilio"
        >
          <Home size={18} />
        </button>
      </div>

      {/* Badge flotante inferior cuando aún no hay señal de GPS del cadete */}
      {esperandoGps && pedido.estado === 'en_camino' && (
        <div className="absolute inset-x-0 bottom-4 z-[400] flex justify-center pointer-events-none px-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-4 py-2 rounded-full shadow-xl flex items-center gap-2.5 animate-bounce">
            <div className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
            </div>
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Conectando señal en vivo con el repartidor...</span>
          </div>
        </div>
      )}
    </div>
  )
}


