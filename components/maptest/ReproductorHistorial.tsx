'use client'

import 'leaflet/dist/leaflet.css'

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import Link from 'next/link'
import {
  Activity, ArrowLeft, ChevronDown, ChevronUp, Clock, Eye, EyeOff, FileText,
  MapPin, Pause, Play, RefreshCw, Route, Upload,
} from 'lucide-react'
import { MAPA_ATTRIBUTION, MAPA_SUBDOMAINS, MAPA_TILES_URL } from '@/lib/ubicacion'
import {
  MAX_DURACION_SIMULACION_HISTORIAL_MS,
  PASO_SIMULACION_HISTORIAL_MS,
  UMBRAL_INTERRUPCION_HISTORIAL_MS,
  VELOCIDADES_HISTORIAL,
  analizarRecorridoHistorial,
  duracionReproduccionHistorial,
  hayResyncEnRango,
  metricasMotorPorModo,
  posicionMotorEnTiempo,
  posicionObservadaEnTiempo,
  siguienteTiempoReproductor,
  type AnalisisRecorridoHistorial,
  type ModoReproductorHistorial,
} from '@/lib/reproductor-historial'
import {
  actualizarDestinoResincronizacion,
  cancelarResincronizacion,
  resincronizarMarcador,
} from '@/lib/movimiento-mapa'
import type { PerfilMotorGps } from '@/lib/perfil-motor-gps'
import {
  TAMANO_MAXIMO_GEOMETRIAS_BYTES,
  indexarGeometriasHistorial,
  parsearGeometriasHistorial,
} from '@/lib/geometrias-historial'
import {
  ADVERTENCIAS_IMPORTACION_PRIVADA,
  TAMANO_MAXIMO_IMPORTACION_BYTES,
  parsearDatasetHistorial,
  resumirRecorrido,
  type DatasetHistorial,
  type RecorridoHistorial,
} from '@/lib/historial-recorridos'

const LAT_INICIAL = -28.462809031658047
const LNG_INICIAL = -65.77850065400358

type CapasHistorial = {
  ruta: boolean
  gps: boolean
  actual: boolean
  legado: boolean
  calibrado: boolean
  calibradoCalles: boolean
  geometria: boolean
  ajustes: boolean
  interrupciones: boolean
  resync: boolean
}

const CAPAS_DEFECTO: CapasHistorial = {
  ruta: true,
  gps: true,
  actual: false,
  legado: false,
  calibrado: false,
  calibradoCalles: false,
  geometria: true,
  ajustes: true,
  interrupciones: true,
  resync: false,
}

const COLORES_CAPA: { clave: keyof CapasHistorial; texto: string; color: string; nota?: string }[] = [
  { clave: 'ruta', texto: 'Ruta observada (unión de muestras)', color: '#94a3b8' },
  { clave: 'gps', texto: 'Posiciones GPS registradas', color: '#10b981' },
  { clave: 'actual', texto: 'Movimiento motor actual', color: '#fbbf24', nota: 'simulado' },
  { clave: 'legado', texto: 'Movimiento motor anterior', color: '#e5e7eb', nota: 'simulado' },
  { clave: 'calibrado', texto: 'Movimiento motor calibrado', color: '#38bdf8', nota: 'simulado' },
  { clave: 'calibradoCalles', texto: 'Motor calibrado + geometría validada', color: '#f472b6', nota: 'simulado' },
  { clave: 'geometria', texto: 'Geometría privada importada', color: '#60a5fa', nota: 'archivo local' },
  { clave: 'ajustes', texto: 'Puntos ajustados a calle', color: '#fb7185', nota: 'sin ambigüedad' },
  { clave: 'interrupciones', texto: 'Huecos de observación (> 15 s)', color: '#c084fc' },
  { clave: 'resync', texto: 'Resincronizaciones', color: '#f87171', nota: 'simuladas' },
]

function formatearTiempoRel(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return '0:00'
  const total = Math.floor(ms / 1000)
  const horas = Math.floor(total / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const segundos = total % 60
  if (horas > 0) return horas + ':' + String(minutos).padStart(2, '0') + ':' + String(segundos).padStart(2, '0')
  return minutos + ':' + String(segundos).padStart(2, '0')
}

function formatearDuracion(ms: number | null | undefined) {
  if (ms === null || ms === undefined) return 'N/D'
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 60_000) {
    const s = ms / 1000
    return (s < 10 ? s.toFixed(1) : Math.round(s)) + ' s'
  }
  return formatearTiempoRel(ms)
}

function formatearIntervalo(ms: number | null) {
  if (ms === null || !Number.isFinite(ms)) return '—'
  return ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s'
}

function formatearMetros(m: number | null | undefined) {
  if (m === null || m === undefined) return 'N/D'
  if (!Number.isFinite(m)) return '—'
  return m < 1000 ? m.toFixed(1) + ' m' : (m / 1000).toFixed(2) + ' km'
}

function Dato({ etiqueta, valor, clase = 'text-white' }: { etiqueta: string; valor: string; clase?: string }) {
  return (
    <div className="flex items-start justify-between gap-2 py-1">
      <span className="text-[11px] text-slate-400 leading-tight">{etiqueta}</span>
      <span className={'text-[11px] font-mono font-bold text-right leading-tight ' + clase}>{valor}</span>
    </div>
  )
}

export default function ReproductorHistorial({ perfilInicial = 'actual' }: { perfilInicial?: PerfilMotorGps } = {}) {
  const [dataset, setDataset] = useState<DatasetHistorial | null>(null)
  const [geometrias, setGeometrias] = useState<Record<string, readonly (readonly [number, number])[]> | null>(null)
  const [nombreGeometrias, setNombreGeometrias] = useState('')
  const lecturaHistorial = useRef(0)
  const lecturaGeometrias = useRef(0)
  const [errorGeometrias, setErrorGeometrias] = useState('')
  const [nombreArchivo, setNombreArchivo] = useState('')
  const [error, setError] = useState('')
  const [recorridoId, setRecorridoId] = useState('')
  const [modo, setModo] = useState<ModoReproductorHistorial>('observado')
  const [corriendo, setCorriendo] = useState(false)
  const [velocidad, setVelocidad] = useState(1)
  const [seguir, setSeguir] = useState(true)
  const [panelesVisibles, setPanelesVisibles] = useState(true)
  const [hojaMovilAbierta, setHojaMovilAbierta] = useState(false)
  const [capas, setCapas] = useState<CapasHistorial>(CAPAS_DEFECTO)
  const [mapaExterno, setMapaExterno] = useState(false)
  const [analisis, setAnalisis] = useState<AnalisisRecorridoHistorial | null>(null)
  const [analizando, setAnalizando] = useState(false)
  const [mapoListo, setMapoListo] = useState(false)

  const contenedorMapaRef = useRef<HTMLDivElement>(null)
  const inputArchivoRef = useRef<HTMLInputElement>(null)
  const inputGeometriasRef = useRef<HTMLInputElement>(null)
  const mapaRef = useRef<any>(null)
  const capaTilesRef = useRef<any>(null)
  const capaRutaRef = useRef<any>(null)
  const capaGpsRef = useRef<any>(null)
  const capaInterrupcionesRef = useRef<any>(null)
  const capaResyncRef = useRef<any>(null)
  const capaGeometriaRef = useRef<any>(null)
  const capaAjustesRef = useRef<any>(null)
  const marcaObservadaRef = useRef<any>(null)
  const marcaActualRef = useRef<any>(null)
  const marcaLegadoRef = useRef<any>(null)
  const marcaCalibradoRef = useRef<any>(null)
  const marcaCalibradoCallesRef = useRef<any>(null)
  const sliderRef = useRef<HTMLInputElement>(null)
  const tiempoTextoRef = useRef<HTMLSpanElement>(null)
  const tiempoTotalRef = useRef<HTMLSpanElement>(null)
  const tiempoRef = useRef(0)
  const duracionRef = useRef(0)
  const velocidadRef = useRef(1)
  const seguirRef = useRef(true)
  const modoRef = useRef<ModoReproductorHistorial>('observado')
  const capasRef = useRef<CapasHistorial>(CAPAS_DEFECTO)
  const recorridoRef = useRef<RecorridoHistorial | null>(null)
  const analisisRef = useRef<AnalisisRecorridoHistorial | null>(null)
  const tiempoAnteriorVistaRef = useRef(0)

  const recorridoActual = useMemo(
    () => dataset?.recorridos.find(r => r.id === recorridoId) ?? null,
    [dataset, recorridoId],
  )
  const geometriaActual = useMemo(
    () => recorridoActual && geometrias ? geometrias[recorridoActual.id] ?? null : null,
    [recorridoActual, geometrias],
  )
  const resumenInmediato = useMemo(
    () => recorridoActual ? resumirRecorrido(recorridoActual.muestras) : null,
    [recorridoActual],
  )
  const duracionVisible = duracionReproduccionHistorial(
    analisis,
    modo,
    resumenInmediato?.duracionMs ?? 0,
  )
  const marcasTiempo = useMemo(() => {
    if (!recorridoActual || !resumenInmediato || duracionVisible <= 0) return []
    const inicio = recorridoActual.muestras[0].t
    const marcas: { pct: number; color: string; titulo: string }[] = []
    for (let i = 1; i < recorridoActual.muestras.length; i++) {
      const prev = recorridoActual.muestras[i - 1]
      const act = recorridoActual.muestras[i]
      const gap = act.t - prev.t
      if (gap > UMBRAL_INTERRUPCION_HISTORIAL_MS) {
        marcas.push({
          pct: (prev.t - inicio) / duracionVisible * 100,
          color: '#c084fc',
          titulo: 'Hueco de observación ' + formatearIntervalo(gap),
        })
      }
    }
    if (analisis && modo !== 'observado' && capas.resync) {
      const lista = metricasMotorPorModo(analisis, modo)?.marcasResync ?? []
      for (const marca of lista.slice(0, 300)) {
        marcas.push({
          pct: marca.tRelMs / duracionVisible * 100,
          color: '#f87171',
          titulo: 'Resincronización simulada',
        })
      }
    }
    return marcas.slice(0, 500)
  }, [recorridoActual, resumenInmediato, analisis, modo, capas.resync, duracionVisible])

  useEffect(() => { velocidadRef.current = velocidad }, [velocidad])
  useEffect(() => { seguirRef.current = seguir }, [seguir])
  useEffect(() => { modoRef.current = modo }, [modo])
  useEffect(() => { capasRef.current = capas }, [capas])
  useEffect(() => {
    if (perfilInicial === 'calibrado') setModo('calibrado')
  }, [perfilInicial])

  const cancelarTransicionesHistorial = useCallback(() => {
    for (const marcador of [
      marcaObservadaRef.current, marcaActualRef.current, marcaLegadoRef.current,
      marcaCalibradoRef.current, marcaCalibradoCallesRef.current,
    ]) {
      if (marcador) cancelarResincronizacion(marcador)
    }
  }, [])

  const actualizarVistaTiempo = useCallback((tRelMs: number, permitirTransicion = false) => {
    const ruta = recorridoRef.current
    if (!ruta) return
    const dur = duracionRef.current
    const t = Math.max(0, Math.min(dur, tRelMs))
    const desde = tiempoAnteriorVistaRef.current
    const esAvanceNormal = permitirTransicion && t >= desde &&
      (desde === 0 || t - desde <= 1500)
    try {
      const observada = posicionObservadaEnTiempo(ruta.muestras, t)
      marcaObservadaRef.current?.setLatLng([observada.lat, observada.lng])
      let posicionSeguir: { lat: number; lng: number } = observada
      const a = analisisRef.current
      if (a) {
        if (!permitirTransicion || t < desde) cancelarTransicionesHistorial()
        const pActual = posicionMotorEnTiempo(a.actual.cuadros, t)
        const pLegado = posicionMotorEnTiempo(a.legado.cuadros, t)
        const pCalibrado = posicionMotorEnTiempo(a.calibrado.cuadros, t)
        const pCalibradoCalles = a.calibradoCalles
          ? posicionMotorEnTiempo(a.calibradoCalles.cuadros, t)
          : pCalibrado
        const aplicarMotor = (
          marcador: any,
          p: { lat: number; lng: number },
          cuadros: AnalisisRecorridoHistorial['actual']['cuadros'],
        ) => {
          if (!marcador) return
          const mover = () => marcador.setLatLng([p.lat, p.lng])
          const cruzoResync = esAvanceNormal && hayResyncEnRango(cuadros, desde, t)
          if (cruzoResync) {
            resincronizarMarcador(marcador, mover)
          } else if (!actualizarDestinoResincronizacion(marcador, mover)) {
            mover()
          }
        }
        aplicarMotor(marcaActualRef.current, pActual, a.actual.cuadros)
        aplicarMotor(marcaLegadoRef.current, pLegado, a.legado.cuadros)
        aplicarMotor(marcaCalibradoRef.current, pCalibrado, a.calibrado.cuadros)
        if (a.calibradoCalles) {
          aplicarMotor(marcaCalibradoCallesRef.current, pCalibradoCalles, a.calibradoCalles.cuadros)
        } else {
          marcaCalibradoCallesRef.current?.setLatLng([pCalibrado.lat, pCalibrado.lng])
        }
        if (modoRef.current === 'actual') posicionSeguir = pActual
        else if (modoRef.current === 'legado') posicionSeguir = pLegado
        else if (modoRef.current === 'calibrado') posicionSeguir = pCalibrado
        else if (modoRef.current === 'calibrado-calles') posicionSeguir = pCalibradoCalles
      } else if (!permitirTransicion) {
        cancelarTransicionesHistorial()
      }
      tiempoAnteriorVistaRef.current = t
      const slider = sliderRef.current
      if (slider) slider.value = String(Math.round(t))
      if (tiempoTextoRef.current) tiempoTextoRef.current.textContent = formatearTiempoRel(t)
      const mapa = mapaRef.current
      if (mapa && seguirRef.current) {
        const centro = mapa.getCenter()
        if (typeof mapa.distance === 'function' &&
            mapa.distance(centro, [posicionSeguir.lat, posicionSeguir.lng]) > 2) {
          mapa.panTo([posicionSeguir.lat, posicionSeguir.lng], { animate: false })
        }
      }
    } catch {
      // Si el análisis o el mapa todavía no están listos, el próximo efecto redibuja.
    }
  }, [cancelarTransicionesHistorial])

  const ajustarVista = useCallback(() => {
    const mapa = mapaRef.current
    const ruta = recorridoRef.current
    if (!mapa || !ruta || ruta.muestras.length === 0) return
    const L: typeof import('leaflet') = require('leaflet')
    const limites = L.latLngBounds(ruta.muestras.map(m => [m.lat, m.lng]))
    if (limites.isValid()) {
      mapa.fitBounds(limites, { paddingTopLeft: [20, 84], paddingBottomRight: [20, 100], maxZoom: 18, animate: false })
    }
  }, [])

  const sincronizarCapas = useCallback(() => {
    const mapa = mapaRef.current
    if (!mapa) return
    const c = capasRef.current
    const grupos: [any, boolean][] = [
      [capaRutaRef.current, c.ruta],
      [capaGpsRef.current, c.gps],
      [capaGeometriaRef.current, c.geometria],
      [capaAjustesRef.current, c.ajustes],
      [capaInterrupcionesRef.current, c.interrupciones],
      [capaResyncRef.current, c.resync && modoRef.current !== 'observado'],
    ]
    for (const [grupo, visible] of grupos) {
      if (!grupo) continue
      if (visible && !mapa.hasLayer(grupo)) grupo.addTo(mapa)
      else if (!visible && mapa.hasLayer(grupo)) mapa.removeLayer(grupo)
    }
    const marcas: [any, boolean][] = [
      [marcaObservadaRef.current, c.gps],
      [marcaActualRef.current, c.actual],
      [marcaLegadoRef.current, c.legado],
      [marcaCalibradoRef.current, c.calibrado],
      [marcaCalibradoCallesRef.current, c.calibradoCalles],
    ]
    for (const [marca, visible] of marcas) {
      if (!marca) continue
      if (visible && !mapa.hasLayer(marca)) marca.addTo(mapa)
      else if (!visible && mapa.hasLayer(marca)) mapa.removeLayer(marca)
    }
  }, [])

  // Mapa Leaflet SIN mosaicos externos por defecto: no se envía ninguna
  // coordenada privada a un proveedor hasta que el usuario active el control.
  useEffect(() => {
    if (!contenedorMapaRef.current || mapaRef.current) return
    const L: typeof import('leaflet') = require('leaflet')
    const mapa = L.map(contenedorMapaRef.current, {
      preferCanvas: true,
      center: [LAT_INICIAL, LNG_INICIAL],
      zoom: 14,
      zoomControl: false,
      attributionControl: true,
    })
    L.control.zoom({ position: 'bottomright' }).addTo(mapa)
    mapaRef.current = mapa
    const estiloMarcador = (color: string, radio: number) => ({
      radius: radio, color: '#ffffff', weight: 2, fillColor: color, fillOpacity: 1, interactive: false,
    })
    marcaObservadaRef.current = L.circleMarker([LAT_INICIAL, LNG_INICIAL], estiloMarcador('#10b981', 7))
    marcaActualRef.current = L.circleMarker([LAT_INICIAL, LNG_INICIAL], estiloMarcador('#fbbf24', 7))
    marcaLegadoRef.current = L.circleMarker([LAT_INICIAL, LNG_INICIAL], estiloMarcador('#e5e7eb', 7))
    marcaCalibradoRef.current = L.circleMarker([LAT_INICIAL, LNG_INICIAL], estiloMarcador('#38bdf8', 7))
    marcaCalibradoCallesRef.current = L.circleMarker([LAT_INICIAL, LNG_INICIAL], estiloMarcador('#f472b6', 7))
    capaRutaRef.current = L.layerGroup()
    capaGpsRef.current = L.layerGroup()
    capaGeometriaRef.current = L.layerGroup()
    capaAjustesRef.current = L.layerGroup()
    capaInterrupcionesRef.current = L.layerGroup()
    capaResyncRef.current = L.layerGroup()
    setMapoListo(true)

    const alRedimensionar = () => mapa.invalidateSize()
    window.addEventListener('resize', alRedimensionar)
    return () => {
      window.removeEventListener('resize', alRedimensionar)
      for (const marcador of [
        marcaObservadaRef.current, marcaActualRef.current, marcaLegadoRef.current,
        marcaCalibradoRef.current, marcaCalibradoCallesRef.current,
      ]) {
        if (marcador) cancelarResincronizacion(marcador)
      }
      mapa.remove()
      mapaRef.current = null
      capaTilesRef.current = null
      capaRutaRef.current = null
      capaGpsRef.current = null
      capaGeometriaRef.current = null
      capaAjustesRef.current = null
      capaInterrupcionesRef.current = null
      capaResyncRef.current = null
      marcaObservadaRef.current = null
      marcaActualRef.current = null
      marcaLegadoRef.current = null
      marcaCalibradoRef.current = null
      marcaCalibradoCallesRef.current = null
      setMapoListo(false)
    }
  }, [])

  // Mapa externo opcional: sólo se agrega si el usuario lo activa explícitamente.
  useEffect(() => {
    const mapa = mapaRef.current
    if (!mapa) return
    if (mapaExterno) {
      if (!capaTilesRef.current) {
        const L: typeof import('leaflet') = require('leaflet')
        capaTilesRef.current = L.tileLayer(MAPA_TILES_URL, {
          attribution: MAPA_ATTRIBUTION,
          subdomains: MAPA_SUBDOMAINS,
          maxZoom: 20,
          keepBuffer: 1,
        }).addTo(mapa)
      }
    } else if (capaTilesRef.current) {
      mapa.removeLayer(capaTilesRef.current)
      capaTilesRef.current = null
    }
    return () => {
      if (capaTilesRef.current && mapa.hasLayer(capaTilesRef.current)) {
        mapa.removeLayer(capaTilesRef.current)
        capaTilesRef.current = null
      }
    }
  }, [mapoListo, mapaExterno])

  // Análisis local del recorrido seleccionado (observado + ambos motores).
  useEffect(() => {
    analisisRef.current = null
    setAnalisis(null)
    const ruta = recorridoActual
    if (!ruta) {
      setAnalizando(false)
      return
    }
    let cancelado = false
    setAnalizando(true)
    const timer = setTimeout(() => {
      if (cancelado) return
      try {
        const resultado = analizarRecorridoHistorial(ruta, {
          geometria: geometrias ? geometrias[ruta.id] ?? null : null,
        })
        if (cancelado) return
        analisisRef.current = resultado
        setAnalisis(resultado)
        setAnalizando(false)
      } catch (err: any) {
        if (cancelado) return
        setError(String(err?.message || err))
        setAnalizando(false)
      }
    }, 0)
    return () => {
      cancelado = true
      clearTimeout(timer)
    }
  }, [recorridoActual, geometrias])

  // Ajusta la línea de tiempo a la duración total visual del modo elegido.
  useEffect(() => {
    if (!recorridoActual || !resumenInmediato) return
    const duracion = duracionReproduccionHistorial(analisis, modo, resumenInmediato.duracionMs)
    duracionRef.current = duracion
    if (tiempoRef.current > duracion) tiempoRef.current = duracion
    if (sliderRef.current) sliderRef.current.max = String(Math.round(duracion))
    if (tiempoTotalRef.current) tiempoTotalRef.current.textContent = formatearTiempoRel(duracion)
    actualizarVistaTiempo(tiempoRef.current)
  }, [analisis, modo, recorridoActual, resumenInmediato, actualizarVistaTiempo])

  // Dibujo base de la ruta observada y capas estáticas.
  useEffect(() => {
    const mapa = mapaRef.current
    const ruta = recorridoActual
    if (!mapa || !mapoListo) return
    recorridoRef.current = ruta
    if (!ruta || !resumenInmediato) {
      duracionRef.current = 0
      tiempoRef.current = 0
      return
    }
    const L: typeof import('leaflet') = require('leaflet')
    duracionRef.current = resumenInmediato.duracionMs
    tiempoRef.current = 0
    tiempoAnteriorVistaRef.current = 0
    cancelarTransicionesHistorial()
    recorridoRef.current = ruta
    if (sliderRef.current) {
      sliderRef.current.max = String(resumenInmediato.duracionMs)
      sliderRef.current.value = '0'
    }
    if (tiempoTotalRef.current) tiempoTotalRef.current.textContent = formatearTiempoRel(resumenInmediato.duracionMs)
    if (tiempoTextoRef.current) tiempoTextoRef.current.textContent = '0:00'

    capaRutaRef.current?.clearLayers()
    capaGpsRef.current?.clearLayers()
    capaInterrupcionesRef.current?.clearLayers()
    capaResyncRef.current?.clearLayers()
    if (capaRutaRef.current) {
      L.polyline(ruta.muestras.map(m => [m.lat, m.lng]), {
        color: '#94a3b8', weight: 3, opacity: 0.55, interactive: false,
        lineCap: 'round', lineJoin: 'round',
      }).addTo(capaRutaRef.current)
    }
    if (capaGpsRef.current) {
      const total = ruta.muestras.length
      const paso = Math.max(1, Math.ceil(total / 1500))
      for (let i = 0; i < total; i += paso) {
        const m = ruta.muestras[i]
        L.circleMarker([m.lat, m.lng], {
          radius: 2.5, color: '#10b981', weight: 1, fillColor: '#10b981',
          fillOpacity: 0.8, opacity: 0.9, interactive: false,
        }).addTo(capaGpsRef.current)
      }
    }
    if (capaInterrupcionesRef.current) {
      for (let i = 1; i < ruta.muestras.length; i++) {
        const prev = ruta.muestras[i - 1]
        const act = ruta.muestras[i]
        if (act.t - prev.t > UMBRAL_INTERRUPCION_HISTORIAL_MS) {
          L.polyline([[prev.lat, prev.lng], [act.lat, act.lng]], {
            color: '#c084fc', weight: 2, opacity: 0.85, dashArray: '4 6', interactive: false,
          }).addTo(capaInterrupcionesRef.current)
        }
      }
    }
    ajustarVista()
    sincronizarCapas()
    actualizarVistaTiempo(0)
  }, [mapoListo, recorridoActual, resumenInmediato, ajustarVista, sincronizarCapas, actualizarVistaTiempo, cancelarTransicionesHistorial])

  // Marcas de resincronización simuladas del modo activo.
  useEffect(() => {
    const grupo = capaResyncRef.current
    if (!grupo) return
    const L: typeof import('leaflet') = require('leaflet')
    grupo.clearLayers()
    const a = analisis
    if (a && modo !== 'observado') {
      const lista = metricasMotorPorModo(a, modo)?.marcasResync ?? []
      for (const marca of lista.slice(0, 1500)) {
        L.circleMarker([marca.lat, marca.lng], {
          radius: 6, color: '#ef4444', weight: 2, fillColor: '#ef4444',
          fillOpacity: 0.35, opacity: 0.95, interactive: false,
        }).addTo(grupo)
      }
    }
    sincronizarCapas()
    actualizarVistaTiempo(tiempoRef.current)
  }, [analisis, modo, mapoListo, sincronizarCapas, actualizarVistaTiempo])

  // Geometría privada importada y puntos ajustados a calle (solo archivo local).
  useEffect(() => {
    const grupoGeometria = capaGeometriaRef.current
    const grupoAjustes = capaAjustesRef.current
    if (!grupoGeometria || !grupoAjustes) return
    const L: typeof import('leaflet') = require('leaflet')
    grupoGeometria.clearLayers()
    grupoAjustes.clearLayers()
    if (geometriaActual && geometriaActual.length >= 2) {
      L.polyline(geometriaActual.map(p => [p[0], p[1]]), {
        color: '#60a5fa', weight: 3, opacity: 0.65, dashArray: '6 4', interactive: false,
      }).addTo(grupoGeometria)
    }
    const ajuste = analisis?.ajusteCalles
    if (ajuste?.disponible) {
      for (const item of ajuste.puntos) {
        if (item.motivo !== 'ajustado') continue
        L.circleMarker([item.ajustado[0], item.ajustado[1]], {
          radius: 2.5, color: '#fb7185', weight: 1, fillColor: '#fb7185',
          fillOpacity: 0.9, opacity: 0.95, interactive: false,
        }).addTo(grupoAjustes)
      }
    }
    sincronizarCapas()
  }, [geometriaActual, analisis, mapoListo, sincronizarCapas])

  useEffect(() => {
    sincronizarCapas()
  }, [capas, modo, analisis, mapoListo, sincronizarCapas])

  useEffect(() => {
    if (!mapoListo || !analisis) return
    actualizarVistaTiempo(tiempoRef.current)
  }, [analisis, mapoListo, actualizarVistaTiempo])

  useEffect(() => {
    if (!mapoListo) return
    const timer = setTimeout(() => {
      const mapa = mapaRef.current
      if (mapa) mapa.invalidateSize({ pan: false })
    }, 220)
    return () => clearTimeout(timer)
  }, [panelesVisibles, hojaMovilAbierta, mapoListo])

  // Reproducción con requestAnimationFrame: actualiza Leaflet y controles del DOM
  // sin provocar renders de React en cada cuadro.
  useEffect(() => {
    if (!corriendo || !mapoListo) return
    let raf = 0
    let ultimo = performance.now()
    let cancelado = false
    const paso = (ahora: number) => {
      if (cancelado) return
      const delta = Math.max(0, ahora - ultimo)
      ultimo = ahora
      if (document.hidden) {
        raf = requestAnimationFrame(paso)
        return
      }
      const dur = duracionRef.current
      const nuevo = siguienteTiempoReproductor(tiempoRef.current, Math.min(100, delta), velocidadRef.current, dur)
      tiempoRef.current = nuevo
      actualizarVistaTiempo(nuevo, true)
      if (nuevo >= dur) {
        setCorriendo(false)
        return
      }
      raf = requestAnimationFrame(paso)
    }
    raf = requestAnimationFrame(paso)
    return () => {
      cancelado = true
      cancelAnimationFrame(raf)
    }
  }, [corriendo, mapoListo, actualizarVistaTiempo])

  const alElegirArchivo = async (evento: ChangeEvent<HTMLInputElement>) => {
    const archivo = evento.target.files?.[0]
    evento.target.value = ''
    if (!archivo) return
    const lectura = ++lecturaHistorial.current
    try {
      if (archivo.size > TAMANO_MAXIMO_IMPORTACION_BYTES) {
        throw new Error('El archivo supera el tamaño máximo permitido para importación local')
      }
      const texto = await archivo.text()
      if (lectura !== lecturaHistorial.current) return
      const nuevoDataset = parsearDatasetHistorial(texto)
      if (!nuevoDataset.recorridos.length) throw new Error('El archivo no contiene recorridos para reproducir')
      // Privacidad: antes de encuadrar coordenadas nuevas, retirar mosaicos externos.
      const mapa = mapaRef.current
      if (capaTilesRef.current && mapa?.hasLayer(capaTilesRef.current)) {
        mapa.removeLayer(capaTilesRef.current)
      }
      capaTilesRef.current = null
      setMapaExterno(false)
      cancelarTransicionesHistorial()
      ++lecturaGeometrias.current
      setGeometrias(null)
      setNombreGeometrias('')
      setErrorGeometrias('')
      setDataset(nuevoDataset)
      setNombreArchivo(archivo.name)
      setError('')
      setCorriendo(false)
      setModo('observado')
      setCapas(CAPAS_DEFECTO)
      setAnalisis(null)
      analisisRef.current = null
      tiempoRef.current = 0
      duracionRef.current = 0
      setRecorridoId(nuevoDataset.recorridos[0].id)
    } catch (err: any) {
      if (lectura === lecturaHistorial.current) setError(String(err?.message || err))
    }
  }

  const alElegirGeometrias = async (evento: ChangeEvent<HTMLInputElement>) => {
    const archivo = evento.target.files?.[0]
    evento.target.value = ''
    if (!archivo) return
    const lectura = ++lecturaGeometrias.current
    try {
      if (!dataset) throw new Error('Primero seleccioná el historial.')
      if (archivo.size > TAMANO_MAXIMO_GEOMETRIAS_BYTES) {
        throw new Error('El archivo de geometrías supera el tamaño máximo permitido')
      }
      const texto = await archivo.text()
      if (lectura !== lecturaGeometrias.current) return
      const documento = parsearGeometriasHistorial(texto)
      setGeometrias(indexarGeometriasHistorial(documento, dataset))
      setNombreGeometrias(archivo.name)
      setErrorGeometrias('')
    } catch (err: any) {
      if (lectura === lecturaGeometrias.current) setErrorGeometrias(String(err?.message || err))
    }
  }

  const fijarTiempo = (valor: number) => {
    const dur = duracionRef.current
    const t = Math.max(0, Math.min(dur, Number.isFinite(valor) ? valor : 0))
    cancelarTransicionesHistorial()
    tiempoRef.current = t
    tiempoAnteriorVistaRef.current = t
    actualizarVistaTiempo(t)
  }

  const moverTiempo = (deltaMs: number) => fijarTiempo(tiempoRef.current + deltaMs)

  const reiniciar = () => {
    setCorriendo(false)
    cancelarTransicionesHistorial()
    tiempoRef.current = 0
    tiempoAnteriorVistaRef.current = 0
    actualizarVistaTiempo(0)
  }

  const alternarReproduccion = () => {
    if (!recorridoActual) return
    if (!corriendo && tiempoRef.current >= duracionRef.current) {
      cancelarTransicionesHistorial()
      tiempoRef.current = 0
      tiempoAnteriorVistaRef.current = 0
      actualizarVistaTiempo(0)
    }
    setCorriendo(c => !c)
  }

  const cambiarRecorrido = (id: string) => {
    setCorriendo(false)
    cancelarTransicionesHistorial()
    setRecorridoId(id)
    tiempoRef.current = 0
    tiempoAnteriorVistaRef.current = 0
  }

  const cambiarModo = (nuevo: ModoReproductorHistorial) => {
    setModo(nuevo)
    setCapas(prev => ({
      ...prev,
      gps: nuevo === 'observado' ? true : prev.gps,
      actual: nuevo === 'actual' ? true : prev.actual,
      legado: nuevo === 'legado' ? true : prev.legado,
      calibrado: nuevo === 'calibrado' ? true : prev.calibrado,
      calibradoCalles: nuevo === 'calibrado-calles' ? true : prev.calibradoCalles,
      geometria: nuevo === 'calibrado-calles' ? true : prev.geometria,
      ajustes: nuevo === 'calibrado-calles' ? true : prev.ajustes,
      resync: nuevo === 'observado' ? false : true,
    }))
  }

  const alternarCapa = (clave: keyof CapasHistorial) => {
    setCapas(prev => ({ ...prev, [clave]: !prev[clave] }))
  }

  const renderControles = () => (
    <div className="space-y-3">
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Archivo local</span>
          <button
            type="button"
            onClick={() => inputArchivoRef.current?.click()}
            className="flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/20"
          >
            <Upload size={12} /> Importar JSON
          </button>
        </div>
        <p className="text-[10px] text-slate-500 truncate">{nombreArchivo || 'Sin archivo cargado'}</p>
        {dataset && (
          <Selector
            etiqueta="Recorrido"
            valor={recorridoId}
            opciones={dataset.recorridos.map(r => ({
              valor: r.id,
              texto: r.id + ' · ' + formatearMetros(resumirRecorrido(r.muestras).distanciaM) +
                (r.etiquetas.length ? ' · ' + r.etiquetas.join(', ') : ''),
            }))}
            onChange={v => cambiarRecorrido(String(v))}
          />
        )}
        <Selector
          etiqueta="Modo de reproducción"
          valor={modo}
          opciones={[
            { valor: 'observado', texto: 'GPS observado (por defecto)' },
            { valor: 'actual', texto: 'Motor actual · simulado' },
            { valor: 'calibrado', texto: 'Motor calibrado · simulado' },
            { valor: 'calibrado-calles', texto: 'Motor calibrado con geometría validada' },
            { valor: 'legado', texto: 'Motor legado · simulado' },
          ]}
          onChange={v => cambiarModo(v as ModoReproductorHistorial)}
        />
        <div className="space-y-1.5 rounded-lg border border-sky-400/20 bg-sky-500/5 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-sky-300">Geometrías privadas</span>
            <button
              type="button"
              onClick={() => inputGeometriasRef.current?.click()}
              className="flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/10 px-2 py-1 text-[10px] font-bold text-sky-200 hover:bg-sky-500/20"
            >
              <Upload size={12} /> Importar geometrías
            </button>
          </div>
          <p className="text-[10px] text-slate-400 truncate">{nombreGeometrias || 'Sin archivo de geometrías cargado'}</p>
          <p className="text-[10px] text-slate-400">
            {geometriaActual ? 'Geometría disponible para este recorrido (' + geometriaActual.length + ' puntos)' : 'Sin geometría para este recorrido'}
          </p>
          {errorGeometrias && <p className="text-[10px] text-rose-300">{errorGeometrias}</p>}
          <p className="text-[10px] leading-relaxed text-slate-500">
            Archivo local preparado con OSRM en loopback; el navegador no consulta OSRM ni servidores externos.
          </p>
        </div>
        {modo === 'calibrado-calles' && !geometriaActual && (
          <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-200">
            Importá geometrías privadas para comparar el motor calibrado con ajuste a calles; sin geometría se muestra el motor calibrado.
          </div>
        )}
        {modo !== 'observado' && (
          <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-200">
            Reconstrucción simulada: el movimiento entre muestras observadas no es Realtime original.
          </div>
        )}
      </section>

      {recorridoActual && (
        <section className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={alternarReproduccion}
              className={'flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-colors ' +
                (corriendo ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30' : 'bg-emerald-600 text-white hover:bg-emerald-500')}
            >
              {corriendo ? <Pause size={14} /> : <Play size={14} />}
              <span>{corriendo ? 'Pausar' : 'Reproducir'}</span>
            </button>
            <button
              type="button"
              onClick={reiniciar}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-slate-300 hover:text-white"
              aria-label="Reiniciar reproducción"
            >
              <RefreshCw size={14} />
              <span>Reiniciar</span>
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => moverTiempo(-5000)} className="rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-[11px] font-bold text-slate-300 hover:text-white">-5 s</button>
            <button type="button" onClick={() => moverTiempo(5000)} className="rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-[11px] font-bold text-slate-300 hover:text-white">+5 s</button>
            <Selector
              etiqueta="Velocidad"
              valor={velocidad}
              opciones={VELOCIDADES_HISTORIAL.map(v => ({ valor: v, texto: v.toLocaleString('es-AR') + '×' }))}
              onChange={v => setVelocidad(Number(v))}
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span ref={tiempoTextoRef} className="font-mono font-bold text-emerald-300" />
              <span ref={tiempoTotalRef} className="font-mono" />
            </div>
            <input
              ref={sliderRef}
              type="range"
              min={0}
              max={Math.max(1, duracionVisible)}
              step={50}
              defaultValue={0}
              disabled={!recorridoActual}
              onChange={e => fijarTiempo(Number(e.target.value))}
              aria-label="Posición temporal del recorrido"
              className="w-full accent-emerald-500"
            />
            <div className="relative h-1.5 rounded bg-white/5" aria-hidden="true">
              {marcasTiempo.map((m, i) => (
                <span
                  key={i}
                  title={m.titulo}
                  className="absolute top-0 bottom-0 w-0.5 -translate-x-1/2"
                  style={{ left: Math.max(0, Math.min(100, m.pct)) + '%', backgroundColor: m.color }}
                />
              ))}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSeguir(v => !v)}
              className={'flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[10px] font-bold ' +
                (seguir ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200' : 'border-white/10 bg-white/5 text-slate-400')}
            >
              <MapPin size={12} /> {seguir ? 'Siguiendo moto' : 'Seguir moto'}
            </button>
            <button
              type="button"
              onClick={ajustarVista}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-[10px] font-bold text-slate-300 hover:text-white"
            >
              <Route size={12} /> Ver recorrido
            </button>
          </div>
        </section>
      )}

      <section className="space-y-1.5">
        <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Capas de diagnóstico</span>
        <div className="grid grid-cols-1 gap-1">
          {COLORES_CAPA.map(capa => (
            <label key={capa.clave} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 text-[11px] text-slate-300">
              <span className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: capa.color }} />
                <span>{capa.texto}{capa.nota ? ' · ' + capa.nota : ''}</span>
              </span>
              <input
                type="checkbox"
                checked={capas[capa.clave]}
                onChange={() => alternarCapa(capa.clave)}
                className="h-3.5 w-3.5 accent-emerald-500"
              />
            </label>
          ))}
        </div>
        <label className="flex items-start gap-2 rounded-lg border border-amber-400/20 bg-amber-500/5 px-2 py-1.5 text-[10px] text-amber-200/90">
          <input
            type="checkbox"
            checked={mapaExterno}
            onChange={e => setMapaExterno(e.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 accent-amber-500"
          />
          <span>Mapa externo opcional: envía coordenadas aproximadas al proveedor de mosaicos. Desactivado por defecto.</span>
        </label>
      </section>
    </div>
  )

  const renderMetricas = () => (
    <div className="space-y-2.5">
      {error && (
        <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">
          {error}
        </div>
      )}
      {!recorridoActual || !resumenInmediato ? (
        <p className="text-[11px] leading-relaxed text-slate-400">
          Importá un archivo JSON local preparado con el script de historial. No se consulta Supabase ni se sube el archivo.
        </p>
      ) : (
        <>
          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
            <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              <Clock size={12} /> Datos observados
            </div>
            <Dato etiqueta="Duración observada" valor={formatearDuracion(resumenInmediato.duracionMs)} />
            <Dato etiqueta="Movimiento observado" valor={formatearDuracion(resumenInmediato.movimientoObservadoMs)} />
            <Dato etiqueta="Detención observada" valor={formatearDuracion(resumenInmediato.detencionObservadaMs)} />
            <Dato etiqueta="Hueco de observación (> 15 s)" valor={formatearDuracion(resumenInmediato.huecoObservacionMs)} />
            <Dato etiqueta="Distancia observada" valor={formatearMetros(resumenInmediato.distanciaM)} />
            <Dato etiqueta="Puntos GPS" valor={String(resumenInmediato.puntos)} />
            <Dato etiqueta="Intervalo mediano · P95" valor={formatearIntervalo(resumenInmediato.intervaloMedianoMs) + ' · ' + formatearIntervalo(resumenInmediato.intervaloP95Ms)} />
            <Dato etiqueta="Huecos > 10 s · > 15 s" valor={resumenInmediato.huecosMas10s + ' · ' + resumenInmediato.huecosMas15s} />
            <Dato etiqueta="Huecos > 30 s · > 60 s" valor={resumenInmediato.huecosMas30s + ' · ' + resumenInmediato.huecosMas60s} />
            <Dato etiqueta="Precisión GPS" valor={resumenInmediato.tienePrecision ? 'presente en el archivo' : 'no disponible'} />
            <Dato etiqueta="Etiquetas" valor={recorridoActual.etiquetas.length ? recorridoActual.etiquetas.join(', ') : '—'} />
          </section>

          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
            <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
              <Activity size={12} /> Comparación de motores · simulado
            </div>
            {analizando ? (
              <p className="py-2 text-[11px] text-slate-400">Analizando el calendario observado en ambos motores...</p>
            ) : analisis ? (
              <div className="overflow-x-auto">
                <table className="w-full text-[10px]">
                  <thead className="text-slate-400">
                    <tr>
                      <th className="py-1 text-left font-bold">Métrica</th>
                      <th className="py-1 text-right font-bold text-amber-300">Actual</th>
                      <th className="py-1 text-right font-bold text-slate-300">Anterior</th>
                    </tr>
                  </thead>
                  <tbody>
                    {([
                      ['Mayor salto con resync (m/s)', analisis.actual.mayorSaltoVisualMps.toFixed(1), analisis.legado.mayorSaltoVisualMps.toFixed(1)],
                      ['Mayor salto sin resync (m/s)', analisis.actual.mayorSaltoSinResyncMps.toFixed(1), analisis.legado.mayorSaltoSinResyncMps.toFixed(1)],
                      ['Recuperaciones (resync)', String(analisis.actual.recuperaciones), String(analisis.legado.recuperaciones)],
                      ['Resync por km', analisis.actual.resincronizacionesPorKm.toFixed(2), analisis.legado.resincronizacionesPorKm.toFixed(2)],
                      ['Espera inicial', formatearDuracion(analisis.actual.tiempoEsperaInicialMs), formatearDuracion(analisis.legado.tiempoEsperaInicialMs)],
                      ['Espera motor sin cola', formatearDuracion(analisis.actual.tiempoEsperandoDatosMs), formatearDuracion(analisis.legado.tiempoEsperandoDatosMs)],
                      ['Congelamiento con cola', formatearDuracion(analisis.actual.tiempoDetenidoConColaMs), formatearDuracion(analisis.legado.tiempoDetenidoConColaMs)],
                      ['Latencia simulada (N/D si no se estima)', formatearDuracion(analisis.actual.latenciaEstimadaMs), formatearDuracion(analisis.legado.latenciaEstimadaMs)],
                      ['Atraso prom. vs última obs.', formatearMetros(analisis.actual.atrasoPromedioUltimaObservadaM), formatearMetros(analisis.legado.atrasoPromedioUltimaObservadaM)],
                      ['Antigüedad prom. del dato', formatearDuracion(analisis.actual.antiguedadPromedioDatoMs), formatearDuracion(analisis.legado.antiguedadPromedioDatoMs)],
                    ] as [string, string, string][]).map(([etiqueta, actual, legado]) => (
                      <tr key={etiqueta} className="border-t border-white/5">
                        <td className="py-1 text-slate-400">{etiqueta}</td>
                        <td className="py-1 text-right font-mono font-bold text-amber-200">{actual}</td>
                        <td className="py-1 text-right font-mono text-slate-300">{legado}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {(() => {
                  const cal = analisis.calibrado
                  const calles = analisis.calibradoCalles
                  const ajuste = analisis.ajusteCalles
                  const textoCalles = (valor: string) => calles ? valor : '—'
                  return (
                    <div className="mt-2 space-y-1 border-t border-white/5 pt-2 text-[10px] text-slate-400">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-sky-300">Motor calibrado y geometría validada</p>
                      <table className="w-full text-[10px]">
                        <thead className="text-slate-400">
                          <tr>
                            <th className="py-1 text-left font-bold">Métrica</th>
                            <th className="py-1 text-right font-bold text-sky-300">Calibrado</th>
                            <th className="py-1 text-right font-bold text-pink-300">Cal. + calles</th>
                          </tr>
                        </thead>
                        <tbody>
                          {([
                            ['Mayor salto con resync (m/s)', cal.mayorSaltoVisualMps.toFixed(1), textoCalles(calles?.mayorSaltoVisualMps.toFixed(1) ?? '')],
                            ['Mayor salto sin resync (m/s)', cal.mayorSaltoSinResyncMps.toFixed(1), textoCalles(calles?.mayorSaltoSinResyncMps.toFixed(1) ?? '')],
                            ['Recuperaciones (resync)', String(cal.recuperaciones), textoCalles(String(calles?.recuperaciones ?? ''))],
                            ['Latencia simulada (N/D si no se estima)', formatearDuracion(cal.latenciaEstimadaMs), textoCalles(formatearDuracion(calles?.latenciaEstimadaMs))],
                            ['Atraso prom. vs última obs.', formatearMetros(cal.atrasoPromedioUltimaObservadaM), textoCalles(formatearMetros(calles?.atrasoPromedioUltimaObservadaM))],
                            ['Congelamiento con cola', formatearDuracion(cal.tiempoDetenidoConColaMs), textoCalles(formatearDuracion(calles?.tiempoDetenidoConColaMs))],
                            ['Espera motor sin cola', formatearDuracion(cal.tiempoEsperandoDatosMs), textoCalles(formatearDuracion(calles?.tiempoEsperandoDatosMs))],
                            ['Resync por km', cal.resincronizacionesPorKm.toFixed(2), textoCalles(calles?.resincronizacionesPorKm.toFixed(2) ?? '')],
                          ] as [string, string, string][]).map(([etiqueta, calibrado, conCalles]) => (
                            <tr key={etiqueta} className="border-t border-white/5">
                              <td className="py-1 text-slate-400">{etiqueta}</td>
                              <td className="py-1 text-right font-mono font-bold text-sky-200">{calibrado}</td>
                              <td className="py-1 text-right font-mono text-pink-200">{conCalles}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <Dato etiqueta="Geometría privada del recorrido" valor={ajuste.disponible ? ajuste.geometriaPuntos + ' puntos' : 'sin geometría'} />
                      <Dato etiqueta="Ajustes a calle (aceptados / descartados)" valor={ajuste.ajustados + ' / ' + ajuste.descartados} />
                      <Dato etiqueta="Motivos de ajuste" valor={Object.entries(ajuste.motivos).map(([motivo, cantidad]) => motivo + ': ' + cantidad).join(' · ') || '—'} />
                      <Dato etiqueta="Sugerencias de recálculo" valor={String(ajuste.sugerenciasRecalculo)} />
                      <Dato etiqueta="Desplazamiento original a ajustado (mediana · P95 · máx.)" valor={
                        (ajuste.desplazamientoMedianoM === null ? '—' : formatearMetros(ajuste.desplazamientoMedianoM)) + ' · ' +
                        (ajuste.desplazamientoP95M === null ? '—' : formatearMetros(ajuste.desplazamientoP95M)) + ' · ' +
                        (ajuste.desplazamientoMaximoM === null ? '—' : formatearMetros(ajuste.desplazamientoMaximoM))
                      } />
                    </div>
                  )
                })()}
                <div className="mt-2 space-y-1 border-t border-white/5 pt-2 text-[10px] text-slate-400">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Período de vaciado (simulado)</p>
                  <Dato etiqueta="Vaciado de cola (actual · legado)" valor={formatearDuracion(analisis.actual.duracionVaciadoColaMs) + ' · ' + formatearDuracion(analisis.legado.duracionVaciadoColaMs)} />
                  <Dato etiqueta="Vaciado: congelamiento con cola (actual · legado)" valor={formatearDuracion(analisis.actual.vaciado.tiempoDetenidoConColaMs) + ' · ' + formatearDuracion(analisis.legado.vaciado.tiempoDetenidoConColaMs)} />
                  <Dato etiqueta="Vaciado: salto máx. sin resync (m/s)" valor={analisis.actual.vaciado.mayorSaltoSinResyncMps.toFixed(1) + ' · ' + analisis.legado.vaciado.mayorSaltoSinResyncMps.toFixed(1)} />
                  <Dato etiqueta="Duración total visual" valor={formatearDuracion(analisis.duracionTotalVisualMs)} />
                  <Dato etiqueta="Distancia pendiente (actual · legado)" valor={formatearMetros(analisis.actual.distanciaPendienteM) + ' · ' + formatearMetros(analisis.legado.distanciaPendienteM)} clase={(analisis.actual.distanciaPendienteM > 0.01 || analisis.legado.distanciaPendienteM > 0.01) ? 'text-amber-300' : 'text-white'} />
                  <Dato etiqueta="Puntos rechazados (actual · legado)" valor={String(analisis.actual.eventosRechazados) + ' · ' + String(analisis.legado.eventosRechazados)} />
                  {(analisis.actual.vaciadoTruncado || analisis.legado.vaciadoTruncado) && (
                    <p className="rounded border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-amber-200">
                      Vaciado de cola alcanzó el límite de seguridad; la distancia pendiente se informa sin extrapolar posiciones.
                    </p>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span>Calendario {analisis.comparacion.eventosCalendario} muestras · {analisis.actual.cuadros.length} cuadros</span>
                    <span className={analisis.comparacion.calendarioIgual ? 'text-emerald-300' : 'text-rose-300'}>
                      {analisis.comparacion.calendarioIgual ? 'Calendario idéntico' : 'Calendarios distintos'}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <p className="py-2 text-[11px] text-slate-500">Seleccioná un recorrido para analizar.</p>
            )}
            <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
              Motor actual y legado reciben el mismo calendario observado. Movimiento y métricas son una reconstrucción simulada;
              el historial persistido tiene menor frecuencia que el flujo Realtime original. Tras la última muestra se continúa
              vaciando la cola sin inventar muestras ni forzar puntos rechazados, con límite de seguridad. Los huecos de
              observación no se interpretan automáticamente como pérdida de señal; los saltos se comparan normalizados por tiempo.
            </p>
          </section>

          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
            <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <FileText size={12} /> Privacidad y límites
            </div>
            {ADVERTENCIAS_IMPORTACION_PRIVADA.map(texto => (
              <p key={texto} className="py-0.5 text-[10px] leading-relaxed text-slate-500">{texto}</p>
            ))}
            <p className="py-0.5 text-[10px] leading-relaxed text-slate-500">
              Se conservan los huecos reales entre muestras; no se inventan precisiones, velocidades ni timestamps ausentes.
              Máximo de análisis simulado: {formatearDuracion(MAX_DURACION_SIMULACION_HISTORIAL_MS)} con paso base de {PASO_SIMULACION_HISTORIAL_MS} ms.
            </p>
          </section>
        </>
      )}
    </div>
  )

  return (
    <main className="laboratorio-mapa fixed inset-0 w-full h-full overflow-hidden bg-slate-950 text-white">
      <style>{`
        .laboratorio-mapa .leaflet-container { background: #020617; font-family: inherit; }
        .laboratorio-mapa .leaflet-control-attribution { background: rgba(2, 6, 23, .72); color: #94a3b8; }
        .laboratorio-mapa .leaflet-control-attribution a { color: #94a3b8; }
      `}</style>
      <div
        ref={contenedorMapaRef}
        className="absolute inset-0 z-0"
        style={{
          backgroundColor: '#020617',
          backgroundImage:
            'linear-gradient(rgba(148,163,184,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.08) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      />

      <input
        ref={inputArchivoRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={alElegirArchivo}
      />
      <input
        ref={inputGeometriasRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={alElegirGeometrias}
      />

      <header className="absolute top-3 left-3 right-3 z-40 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-white/10 bg-slate-950/[0.92] px-4 py-2.5 shadow-2xl">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15">
            <FileText size={16} className="text-emerald-300" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-sm font-black tracking-wide">Historial de recorridos</h1>
              <span className="rounded border border-emerald-400/25 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                Archivo local privado
              </span>
              <span className={'rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ' +
                (modo === 'observado'
                  ? 'border-emerald-400/25 bg-emerald-500/15 text-emerald-300'
                  : 'border-amber-400/40 bg-amber-500/15 text-amber-200')}>
                {modo === 'observado' ? 'Observado' : 'Simulado'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400">Datos observados · Sin Supabase ni subida de archivos</p>
          </div>
        </div>
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => inputArchivoRef.current?.click()}
            className="flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-200 shadow-xl"
          >
            <Upload size={14} /> Importar JSON
          </button>
          <button
            type="button"
            onClick={ajustarVista}
            className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/[0.92] px-3 py-2 text-xs font-bold text-slate-300 shadow-xl hover:text-white sm:flex"
          >
            <Route size={14} /> Ajustar recorrido
          </button>
          <button
            type="button"
            onClick={() => setPanelesVisibles(v => !v)}
            className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/[0.92] px-3 py-2 text-xs font-bold text-slate-300 shadow-xl hover:text-white md:flex"
          >
            {panelesVisibles ? <EyeOff size={14} /> : <Eye size={14} />}
            <span>{panelesVisibles ? 'Ocultar paneles' : 'Mostrar paneles'}</span>
          </button>
          <Link
            href="/maptest"
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/[0.92] px-3 py-2 text-xs font-bold text-slate-300 shadow-xl hover:text-white"
          >
            <ArrowLeft size={14} /> En vivo
          </Link>
        </div>
      </header>

      {!dataset && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 pointer-events-none">
          <div className="pointer-events-auto max-w-md rounded-2xl border border-white/10 bg-slate-950/[0.94] p-5 shadow-2xl">
            <div className="mb-2 flex items-center gap-2 text-sm font-black">
              <FileText size={16} className="text-emerald-300" /> Importar historial local
            </div>
            <p className="mb-3 text-[12px] leading-relaxed text-slate-400">
              Seleccioná un archivo JSON con formato versionado {'"chefsy.historial-recorridos"'} v1. El archivo se procesa
              únicamente en este navegador y no se sube a ningún servidor.
            </p>
            <button
              type="button"
              onClick={() => inputArchivoRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-500"
            >
              <Upload size={16} /> Seleccionar archivo JSON
            </button>
            {error && (
              <p className="mt-3 rounded-lg border border-rose-400/30 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">{error}</p>
            )}
            <p className="mt-3 text-[10px] leading-relaxed text-slate-500">
              El archivo debe haberse preparado localmente (por ejemplo con scripts/preparar-recorridos-historicos.mjs).
              No contiene nombres, teléfonos, direcciones ni identificadores originales.
            </p>
          </div>
        </div>
      )}

      {error && dataset && (
        <div className="absolute left-1/2 top-[86px] z-50 w-[min(92vw,560px)] -translate-x-1/2 rounded-xl border border-rose-400/30 bg-slate-950/[0.96] px-3 py-2 text-[11px] text-rose-200 shadow-2xl">
          {error}
        </div>
      )}

      {panelesVisibles && dataset && (
        <>
          <aside className="absolute left-3 top-[76px] bottom-3 z-30 hidden w-[330px] pointer-events-none md:block">
            <div className="pointer-events-auto flex h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950/[0.92] shadow-2xl backdrop-blur-sm">
              <div className="flex items-center gap-2 border-b border-white/10 px-3.5 py-2.5">
                <Activity size={14} className="text-emerald-400" />
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-300">Recorrido</span>
              </div>
              <div className="flex-1 overflow-y-auto p-3.5">{renderControles()}</div>
            </div>
          </aside>
          <aside className="absolute right-3 top-[76px] bottom-3 z-30 hidden w-[340px] pointer-events-none md:block">
            <div className="pointer-events-auto flex h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950/[0.92] shadow-2xl backdrop-blur-sm">
              <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <Activity size={14} className="text-emerald-400" />
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-300">Métricas y comparación</span>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-3.5">{renderMetricas()}</div>
            </div>
          </aside>
        </>
      )}

      {dataset && (
        <section className="absolute inset-x-2 bottom-2 z-40 pointer-events-none md:hidden">
          <div className={'pointer-events-auto overflow-hidden rounded-2xl border border-white/10 bg-slate-950/[0.95] shadow-2xl ' +
            (hojaMovilAbierta ? 'max-h-[72vh]' : 'max-h-[56px]')}>
            <button
              type="button"
              onClick={() => setHojaMovilAbierta(v => !v)}
              className="flex w-full items-center justify-between px-3 py-2.5 text-[11px] font-bold text-slate-200"
              aria-label={hojaMovilAbierta ? 'Cerrar panel' : 'Abrir controles y métricas'}
            >
              <span className="flex items-center gap-1.5">
                <Activity size={13} className="text-emerald-400" /> Controles y métricas · historial
              </span>
              {hojaMovilAbierta ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
            </button>
            {hojaMovilAbierta && (
              <div className="max-h-[calc(72vh-48px)] space-y-3 overflow-y-auto border-t border-white/10 p-3">
                {renderControles()}
                <div className="border-t border-white/10 pt-3">{renderMetricas()}</div>
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  )
}

function Selector<T extends string | number>({
  etiqueta, valor, opciones, onChange,
}: { etiqueta: string; valor: T; opciones: { valor: T; texto: string }[]; onChange: (valor: T) => void }) {
  return (
    <label className="block">
      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">{etiqueta}</span>
      <select
        value={String(valor)}
        onChange={(e) => {
          const elegido = opciones.find(o => String(o.valor) === e.target.value)
          if (elegido) onChange(elegido.valor)
        }}
        className="w-full rounded-lg border border-white/10 bg-slate-950/80 px-2.5 py-1.5 text-[11px] font-semibold text-slate-100 outline-none focus:border-emerald-500/60"
      >
        {opciones.map(o => <option key={String(o.valor)} value={String(o.valor)}>{o.texto}</option>)}
      </select>
    </label>
  )
}
