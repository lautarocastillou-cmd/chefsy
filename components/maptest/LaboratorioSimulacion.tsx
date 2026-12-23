'use client'

import 'leaflet/dist/leaflet.css'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  Activity, ArrowLeft, ChevronDown, ChevronUp, Eye, EyeOff, FlaskConical, Gauge,
  Pause, Play, RefreshCw, Route, SlidersHorizontal, WifiOff,
} from 'lucide-react'
import { MAPA_ATTRIBUTION, MAPA_SUBDOMAINS, MAPA_TILES_URL } from '@/lib/ubicacion'
import {
  CONFIGURACION_LABORATORIO_DEFECTO,
  CONSTANTES_LABORATORIO,
  compararMotoresLaboratorioAsync,
  crearSimuladorLaboratorio,
  intervaloEfectivoLaboratorio,
  normalizarConfiguracionLaboratorio,
  type ComparacionMotoresLaboratorio,
  type ConfiguracionLaboratorio,
  type MetricasLaboratorio,
  type ModoPresupuestoLab,
  type ResultadoLaboratorio,
  type SimuladorLaboratorio,
} from '@/lib/laboratorio-gps'
import type { CalidadSenal } from '@/lib/trayecto-gps'
import {
  PERFILES_MOTOR_GPS_PRUEBA,
  normalizarPerfilMotorGps,
  opcionesPerfilMotorGps,
  type PerfilMotorGps,
} from '@/lib/perfil-motor-gps'
import { actualizarDestinoResincronizacion, cancelarResincronizacion, resincronizarMarcador } from '@/lib/movimiento-mapa'
import { crearMedidorCuadros, type ResumenCuadros } from '@/lib/metricas-cuadros'
import { avanzarCuadroDemo, prepararInicioDemo, rutaDemoGps } from '@/lib/circuito-demo-gps'

const RUTAS_DEMO = Array.from({ length: 20 }, (_, i) => rutaDemoGps(i))

const COLORES_CADETE = [
  '#10b981', '#38bdf8', '#f59e0b', '#f472b6', '#a78bfa',
  '#fb7185', '#2dd4bf', '#facc15', '#60a5fa', '#c084fc',
]

const INTERVALOS = [2500, 3000, 5000, 8000, 10000, 15000]
const VELOCIDADES = [20, 40, 60]
const PRECISIONES = [
  { valor: 5, texto: 'Alta · 5 m' },
  { valor: 15, texto: 'Media · 15 m' },
  { valor: 45, texto: 'Deficiente · 45 m' },
]
const CADETES = [1, 5, 10, 20]
const MULTIPLICADORES = [0.5, 1, 2, 4]
const DURACIONES_AB = [90_000, 120_000] as const
const TABS_MOVILES: { id: 'simulacion' | 'metricas' | 'escenario'; texto: string }[] = [
  { id: 'simulacion', texto: 'Simulación' },
  { id: 'metricas', texto: 'Métricas' },
  { id: 'escenario', texto: 'Escenario' },
]

type EstadoUI = {
  metricas: MetricasLaboratorio
  cuadros: ResumenCuadros
  senalResync: boolean
}

function formatearDuracion(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return '0 s'
  if (ms < 60_000) {
    const segundos = ms / 1000
    return segundos < 10 ? segundos.toFixed(1) + ' s' : Math.round(segundos) + ' s'
  }
  const totalSegundos = Math.round(ms / 1000)
  const horas = Math.floor(totalSegundos / 3600)
  const minutos = Math.floor((totalSegundos % 3600) / 60)
  const segundos = totalSegundos % 60
  if (horas > 0) return horas + 'h ' + minutos + 'm'
  return minutos + 'm ' + String(segundos).padStart(2, '0') + 's'
}

function colorCalidad(calidad: CalidadSenal) {
  if (calidad === 'excelente' || calidad === 'buena') return 'text-emerald-300'
  if (calidad === 'variable') return 'text-amber-300'
  return 'text-rose-300'
}

function Dato({ etiqueta, valor, clase = 'text-white' }: { etiqueta: string; valor: string; clase?: string }) {
  return (
    <div className="flex items-start justify-between gap-2 py-1">
      <span className="text-[11px] text-slate-400 leading-tight">{etiqueta}</span>
      <span className={'text-[11px] font-mono font-bold text-right leading-tight ' + clase}>{valor}</span>
    </div>
  )
}

function Interruptor({
  activo, etiqueta, onChange, titulo,
}: { activo: boolean; etiqueta: string; onChange: (valor: boolean) => void; titulo?: string }) {
  return (
    <button
      type="button"
      title={titulo}
      onClick={() => onChange(!activo)}
      className={'flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors text-left ' +
        (activo
          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
          : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200')}
    >
      <span>{etiqueta}</span>
      <span className={'h-3.5 w-6 rounded-full p-0.5 transition-colors ' + (activo ? 'bg-emerald-400' : 'bg-slate-600')}>
        <span className={'block h-2.5 w-2.5 rounded-full bg-slate-950 transition-transform ' + (activo ? 'translate-x-2.5' : 'translate-x-0')} />
      </span>
    </button>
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

function completoLaboratorio(resultado: ResultadoLaboratorio | null): MetricasLaboratorio {
  return resultado?.metricas ?? {
    tiempoSimuladoMs: 0, pasosSimulados: 0, muestrasProgramadas: 0, paquetesPerdidos: 0,
    muestrasRecibidas: 0, muestrasDescartadas: 0, correccionesImportantes: 0,
    correccionesAplicadas: 0, correccionesRetenidas: 0, correccionesImportantesPorCadete: 0,
    consultasRespaldoSimuladas: 0, cambiosCadete: 0, mayorSaltoVisualM: 0,
    mayorSaltoNoResyncM: 0, resincronizaciones: 0, resincronizacionesPorCadete: 0,
    tiempoDetenidoIncorrectoMs: 0, tiempoDetenidoIncorrectoFlotaMs: 0,
    porcentajeTiempoDetenidoIncorrecto: 0,
    tiempoDetenidoEsperandoDatosMs: 0, tiempoDetenidoEsperandoDatosFlotaMs: 0,
    porcentajeTiempoDetenidoEsperandoDatos: 0,
    movimientoFicticioMs: 0, movimientoFicticioFlotaMs: 0, porcentajeMovimientoFicticio: 0,
    desviacionVelocidadKmh: 0, variacionVelocidadKmh: 0,
    vibracionDetencionMs: 0, vibracionDetencionFlotaMs: 0, porcentajeVibracionDetencion: 0,
    desviacionTrayectoriaM: 0, latenciaVisualMs: 0, latenciaColaMs: 0,
    latenciaEsperaDatosMs: 0, bufferPromedioMs: 0, bufferMaximoMs: 0,
    procesamientoMotorMs: 0, procesamientoMotorPromedioMs: 0, calidadSenal: 'excelente',
    cadetesActivos: 0, intervaloEfectivoMs: 5000,
  }
}

function textoFlota(porCadete: number, flota: number, porcentaje: number) {
  return formatearDuracion(porCadete) + ' /cad · ' + formatearDuracion(flota) + ' flota · ' +
    porcentaje.toFixed(1) + '%'
}

function resumenCuadrosVacio(): ResumenCuadros {
  return { fpsPromedio: 0, p95Ms: 0, p99Ms: 0, cuadros: 0, cuadrosSobre50Ms: 0, cuadrosSobre100Ms: 0, ventanaMs: 1500 }
}

export default function LaboratorioSimulacion({ perfilInicial = 'actual' }: { perfilInicial?: PerfilMotorGps } = {}) {
  const [config, setConfig] = useState<ConfiguracionLaboratorio>({
    ...CONFIGURACION_LABORATORIO_DEFECTO, rutasDemo: RUTAS_DEMO,
  })
  const [perfil, setPerfil] = useState<PerfilMotorGps>(() => normalizarPerfilMotorGps(perfilInicial, 'actual'))
  const configRef = useRef(config)
  const [corriendo, setCorriendo] = useState(false)
  const [mapoListo, setMapoListo] = useState(false)
  const [panelesVisibles, setPanelesVisibles] = useState(true)
  const [hojaAbierta, setHojaAbierta] = useState(false)
  const [seccionHoja, setSeccionHoja] = useState<'simulacion' | 'metricas' | 'escenario'>('simulacion')
  const [modoAB, setModoAB] = useState(false)
  const [comparacion, setComparacion] = useState<ComparacionMotoresLaboratorio | null>(null)
  const [comparando, setComparando] = useState(false)
  const [duracionAB, setDuracionAB] = useState<number>(DURACIONES_AB[1])
  const [progresoAB, setProgresoAB] = useState(0)
  const [estadoUI, setEstadoUI] = useState<EstadoUI>(() => ({
    metricas: completoLaboratorio(null), cuadros: resumenCuadrosVacio(), senalResync: false,
  }))

  const contenedorMapaRef = useRef<HTMLDivElement>(null)
  const mapaRef = useRef<any>(null)
  const capaRutasRef = useRef<any>(null)
  const capaMarcadoresRef = useRef<any>(null)
  const marcadoresRef = useRef<Record<string, any>>({})
  const ultimaVisibleRef = useRef<Record<string, [number, number]>>({})
  const resyncVistosRef = useRef<Record<string, number>>({})
  const ultimaSenalResyncRef = useRef(-Infinity)
  const simuladorRef = useRef<SimuladorLaboratorio | null>(null)
  const medidorCuadrosRef = useRef(crearMedidorCuadros())
  const limitesRutaRef = useRef<any>(null)
  const panelesVisiblesRef = useRef(true)
  const hojaAbiertaRef = useRef(false)

  useEffect(() => { configRef.current = config }, [config])
  useEffect(() => { panelesVisiblesRef.current = panelesVisibles }, [panelesVisibles])
  useEffect(() => { hojaAbiertaRef.current = hojaAbierta }, [hojaAbierta])

  const ajustarEncuadre = useCallback(() => {
    const mapa = mapaRef.current
    const limites = limitesRutaRef.current
    const contenedor = contenedorMapaRef.current
    if (!mapa || !limites?.isValid() || !contenedor) return
    const ancho = contenedor.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1024)
    const alto = contenedor.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 768)
    const movil = ancho < 768
    let topLeft: [number, number]
    let bottomRight: [number, number]
    if (movil) {
      topLeft = [16, 136]
      bottomRight = [16, hojaAbiertaRef.current ? Math.min(alto * 0.44, 360) + 16 : 86]
    } else if (panelesVisiblesRef.current) {
      topLeft = [324, 92]
      bottomRight = [332, 54]
    } else {
      topLeft = [24, 92]
      bottomRight = [24, 54]
    }
    mapa.fitBounds(limites, {
      paddingTopLeft: topLeft,
      paddingBottomRight: bottomRight,
      maxZoom: 18,
      animate: false,
    })
  }, [])

  useEffect(() => {
    if (!contenedorMapaRef.current || mapaRef.current) return
    const L: typeof import('leaflet') = require('leaflet')
    const mapa = L.map(contenedorMapaRef.current, {
      preferCanvas: true,
      zoomSnap: 0.25,
      center: [CONSTANTES_LABORATORIO.LAT_LOCAL, CONSTANTES_LABORATORIO.LNG_LOCAL],
      zoom: 15,
      zoomControl: false,
      attributionControl: true,
    })
    L.tileLayer(MAPA_TILES_URL, {
      attribution: MAPA_ATTRIBUTION,
      subdomains: MAPA_SUBDOMAINS,
      maxZoom: 20,
      keepBuffer: 2,
      updateWhenIdle: true,
      updateWhenZooming: false,
    }).addTo(mapa)
    L.control.zoom({ position: 'bottomright' }).addTo(mapa)
    mapa.attributionControl.addAttribution('Ruta © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>')
    capaRutasRef.current = L.layerGroup().addTo(mapa)
    capaMarcadoresRef.current = L.layerGroup().addTo(mapa)
    mapaRef.current = mapa
    setMapoListo(true)
    const timer = setTimeout(() => {
      mapa.invalidateSize()
      ajustarEncuadre()
    }, 120)
    const alRedimensionar = () => {
      mapa.invalidateSize()
      ajustarEncuadre()
    }
    window.addEventListener('resize', alRedimensionar)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('resize', alRedimensionar)
      for (const marcador of Object.values(marcadoresRef.current)) {
        cancelarResincronizacion(marcador)
      }
      mapa.remove()
      mapaRef.current = null
      capaRutasRef.current = null
      capaMarcadoresRef.current = null
      marcadoresRef.current = {}
      ultimaVisibleRef.current = {}
      resyncVistosRef.current = {}
      limitesRutaRef.current = null
      setMapoListo(false)
    }
  }, [ajustarEncuadre])

  const dibujarEscenario = useCallback(() => {
    const mapa = mapaRef.current
    const capaRutas = capaRutasRef.current
    const capaMarcadores = capaMarcadoresRef.current
    const simulador = simuladorRef.current
    if (!mapa || !capaRutas || !capaMarcadores || !simulador) return
    const L: typeof import('leaflet') = require('leaflet')
    for (const marcador of Object.values(marcadoresRef.current)) {
      cancelarResincronizacion(marcador)
    }
    capaRutas.clearLayers()
    capaMarcadores.clearLayers()
    resyncVistosRef.current = {}
    marcadoresRef.current = {}
    ultimaVisibleRef.current = {}
    const limites = L.latLngBounds([])
    const rutas = simulador.rutas()
    rutas.forEach((ruta, indice) => {
      const color = COLORES_CADETE[indice % COLORES_CADETE.length]
      const solo = rutas.length === 1
      if (solo) L.polyline(ruta.puntos, { color: '#fff', weight: 9, opacity: 0.95, interactive: false }).addTo(capaRutas)
      if (indice === 0 || !configRef.current.rutasDemo) L.polyline(!solo && configRef.current.rutasDemo ? rutaDemoGps(0, true) : ruta.puntos, {
        color: solo ? '#047857' : color, weight: solo ? 5 : 3, opacity: 0.9, interactive: false,
        lineCap: 'round', lineJoin: 'round',
      }).addTo(capaRutas)
      ruta.puntos.forEach(p => limites.extend(p))
      if (solo) {
        L.circleMarker(ruta.puntos[ruta.puntos.length - 1], {
          radius: 8, color: '#fff', weight: 3, fillColor: '#be123c', fillOpacity: 1,
        }).addTo(capaRutas).bindTooltip('Destino', { permanent: true, direction: 'top', offset: [0, -9] })
      }
      const marcador = solo ? L.marker(ruta.puntos[0], {
        title: 'Cadete simulado',
        icon: L.divIcon({
          className: 'chefsy-cadete-demo', iconSize: [40, 40], iconAnchor: [20, 20],
          html: '<svg viewBox="0 0 40 40" style="filter:drop-shadow(0 2px 4px #0f172a66)"><circle cx="20" cy="20" r="18" fill="#0f172a" stroke="white" stroke-width="3"/><path d="M20 7L30 30L20 25L10 30Z" fill="#34d399" stroke="white" stroke-linejoin="round"/></svg>',
        }),
      }).addTo(capaMarcadores) : L.circleMarker(ruta.puntos[0], {
        radius: 8, color: '#ffffff', weight: 2, fillColor: color, fillOpacity: 1,
      }).addTo(capaMarcadores)
      marcador.bindTooltip(solo ? 'Cadete' : ruta.id, { permanent: solo, direction: 'top', offset: [0, solo ? -20 : -8] })
      marcadoresRef.current[ruta.id] = marcador
      ultimaVisibleRef.current[ruta.id] = [ruta.puntos[0][0], ruta.puntos[0][1]]
    })
    limitesRutaRef.current = limites.isValid() ? limites : null
    ajustarEncuadre()
  }, [ajustarEncuadre])

  const inicializarSimulacion = useCallback((nuevaConfig: ConfiguracionLaboratorio) => {
    simuladorRef.current = crearSimuladorLaboratorio(nuevaConfig, {
      opcionesMotor: opcionesPerfilMotorGps(perfil),
    })
    medidorCuadrosRef.current.reiniciar()
    ultimaSenalResyncRef.current = -Infinity
    setEstadoUI({
      metricas: completoLaboratorio(simuladorRef.current.estado()),
      cuadros: medidorCuadrosRef.current.resumen(),
      senalResync: false,
    })
    dibujarEscenario()
    const resultado = simuladorRef.current.estado()
    if (capaMarcadoresRef.current) {
      resultado.cadetes.forEach(c => {
        const marcador = marcadoresRef.current[c.id]
        if (marcador) {
          cancelarResincronizacion(marcador)
          marcador.setLatLng([c.visible[0], c.visible[1]])
        }
        ultimaVisibleRef.current[c.id] = [c.visible[0], c.visible[1]]
      })
    }
  }, [dibujarEscenario, perfil])

  useEffect(() => {
    if (!mapoListo) return
    setCorriendo(false)
    inicializarSimulacion(config)
  }, [config, perfil, mapoListo, inicializarSimulacion])

  useEffect(() => {
    if (!mapoListo) return
    const timer = setTimeout(ajustarEncuadre, 220)
    return () => clearTimeout(timer)
  }, [panelesVisibles, hojaAbierta, mapoListo, ajustarEncuadre])

  useEffect(() => {
    if (!modoAB) {
      setComparacion(null)
      setComparando(false)
      setProgresoAB(0)
      return
    }
    let cancelado = false
    setComparando(true)
    setComparacion(null)
    setProgresoAB(0)
    void compararMotoresLaboratorioAsync(configRef.current, duracionAB, {
      cancelado: () => cancelado,
      alProgreso: (progreso) => { if (!cancelado) setProgresoAB(progreso) },
      opcionesMotor: opcionesPerfilMotorGps(perfil),
    }).then((resultado) => {
      if (cancelado || !resultado) return
      setComparacion(resultado)
      setComparando(false)
      setProgresoAB(1)
    }).catch(() => {
      if (cancelado) return
      setComparando(false)
      setComparacion(null)
    })
    return () => { cancelado = true }
  }, [modoAB, config, duracionAB, perfil])

  const actualizarConfig = useCallback(<K extends keyof ConfiguracionLaboratorio>(clave: K, valor: ConfiguracionLaboratorio[K]) => {
    setConfig(prev => normalizarConfiguracionLaboratorio({ ...prev, [clave]: valor }))
  }, [])

  const reiniciar = useCallback(() => {
    setCorriendo(false)
    inicializarSimulacion(configRef.current)
  }, [inicializarSimulacion])

  useEffect(() => {
    if (!corriendo || !mapoListo) return
    if (simuladorRef.current) prepararInicioDemo(simuladorRef.current)
    let raf = 0
    let ultimo = performance.now()
    let ultimoReporte = performance.now()
    let cancelado = false

    const alCambiarVisibilidad = () => {
      const ahora = performance.now()
      // No medir el tiempo oculto ni arrastrar el primer delta al volver.
      medidorCuadrosRef.current.reiniciarVentana()
      ultimo = ahora
      ultimoReporte = ahora
    }

    const paso = (ahora: number) => {
      if (cancelado) return
      if (document.hidden) {
        ultimo = ahora
        raf = requestAnimationFrame(paso)
        return
      }
      const deltaReal = Math.max(0, ahora - ultimo)
      ultimo = ahora
      const multiplicador = configRef.current.multiplicadorTiempo
      const simulador = simuladorRef.current
      if (simulador) {
        medidorCuadrosRef.current.registrar(deltaReal, ahora)
        avanzarCuadroDemo(simulador, deltaReal, multiplicador)
        const estado = simulador.estado()
        let huboResync = false
        for (const cadete of estado.cadetes) {
          const marcador = marcadoresRef.current[cadete.id]
          if (estado.cadetes.length === 1) {
            const flecha = marcador?.getElement()?.firstElementChild
            if (flecha) flecha.style.transform = 'rotate(' + cadete.rumbo + 'deg)'
          }
          const destino: [number, number] = [cadete.visible[0], cadete.visible[1]]
          const anterior = ultimaVisibleRef.current[cadete.id]
          const cambioPosicion = !anterior ||
            anterior[0] !== destino[0] || anterior[1] !== destino[1]
          const vistos = resyncVistosRef.current[cadete.id] ?? 0
          if (cadete.resincronizaciones > vistos) {
            resyncVistosRef.current[cadete.id] = cadete.resincronizaciones
            huboResync = true
            if (marcador) {
              resincronizarMarcador(marcador, () => marcador.setLatLng(destino))
            }
            ultimaVisibleRef.current[cadete.id] = destino
          } else if (cambioPosicion) {
            if (marcador) {
              const mover = () => marcador.setLatLng(destino)
              if (!actualizarDestinoResincronizacion(marcador, mover)) mover()
            }
            ultimaVisibleRef.current[cadete.id] = destino
          }
        }
        if (huboResync) ultimaSenalResyncRef.current = ahora
        if (ahora - ultimoReporte >= 250) {
          setEstadoUI({
            metricas: estado.metricas,
            cuadros: medidorCuadrosRef.current.resumen(),
            senalResync: huboResync || ahora - ultimaSenalResyncRef.current < 900,
          })
          ultimoReporte = ahora
        }
      }
      raf = requestAnimationFrame(paso)
    }

    document.addEventListener('visibilitychange', alCambiarVisibilidad)
    medidorCuadrosRef.current.reiniciarVentana()
    ultimo = performance.now()
    ultimoReporte = ultimo
    raf = requestAnimationFrame(paso)
    return () => {
      cancelado = true
      cancelAnimationFrame(raf)
      document.removeEventListener('visibilitychange', alCambiarVisibilidad)
    }
  }, [corriendo, mapoListo])

  const m = estadoUI.metricas
  const intervaloEfectivo = useMemo(() => intervaloEfectivoLaboratorio(config), [config])

  const renderControles = () => (
    <>
      <section className="grid grid-cols-2 gap-2">
        <Selector
          etiqueta="Velocidad"
          valor={config.velocidadKmh}
          opciones={VELOCIDADES.map(v => ({ valor: v, texto: v + ' km/h' }))}
          onChange={v => actualizarConfig('velocidadKmh', Number(v))}
        />
        <Selector
          etiqueta="Multiplicador"
          valor={config.multiplicadorTiempo}
          opciones={MULTIPLICADORES.map(v => ({ valor: v, texto: v + '×' }))}
          onChange={v => actualizarConfig('multiplicadorTiempo', Number(v))}
        />
        <Selector
          etiqueta="Intervalo GPS"
          valor={config.intervaloGpsMs}
          opciones={INTERVALOS.map(v => ({ valor: v, texto: (v / 1000).toLocaleString('es-AR') + ' s' }))}
          onChange={v => actualizarConfig('intervaloGpsMs', Number(v))}
        />
        <Selector
          etiqueta="Cadetes"
          valor={config.cadetes}
          opciones={CADETES.map(v => ({ valor: v, texto: String(v) }))}
          onChange={v => actualizarConfig('cadetes', Number(v))}
        />
        <Selector
          etiqueta="Modo presupuesto"
          valor={config.modoPresupuesto}
          opciones={[
            { valor: 'normal', texto: 'Normal' },
            { valor: 'ahorro', texto: 'Ahorro' },
            { valor: 'emergencia', texto: 'Emergencia' },
          ]}
          onChange={v => actualizarConfig('modoPresupuesto', v as ModoPresupuestoLab)}
        />
        <Selector
          etiqueta="Precisión GPS"
          valor={config.precisionGpsM}
          opciones={PRECISIONES.map(p => ({ valor: p.valor, texto: p.texto }))}
          onChange={v => actualizarConfig('precisionGpsM', Number(v))}
        />
        <Selector
          etiqueta="Perfil motor"
          valor={perfil}
          opciones={PERFILES_MOTOR_GPS_PRUEBA.map(p => ({ valor: p.id, texto: p.etiqueta }))}
          onChange={v => setPerfil(normalizarPerfilMotorGps(v))}
        />
        <Selector
          etiqueta="Duración A/B"
          valor={duracionAB}
          opciones={DURACIONES_AB.map(v => ({ valor: v, texto: (v / 1000) + ' s' }))}
          onChange={v => setDuracionAB(Number(v))}
        />
      </section>

      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 space-y-2">
        <label className="block">
          <span className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
            <span>Jitter de red</span>
            <span className="font-mono text-slate-300">{config.jitterRedMs} ms</span>
          </span>
          <input
            type="range" min={0} max={2000} step={100}
            value={config.jitterRedMs}
            onChange={e => actualizarConfig('jitterRedMs', Number(e.target.value))}
            className="w-full accent-emerald-500"
          />
        </label>
        <label className="block">
          <span className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
            <span>Pérdida de paquetes</span>
            <span className="font-mono text-slate-300">{config.perdidaPaquetesPct}%</span>
          </span>
          <input
            type="range" min={0} max={60} step={5}
            value={config.perdidaPaquetesPct}
            onChange={e => actualizarConfig('perdidaPaquetesPct', Number(e.target.value))}
            className="w-full accent-emerald-500"
          />
        </label>
        <label className="block">
          <span className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
            <span>Semilla determinista</span>
            <span className="font-mono text-slate-300">{config.semilla}</span>
          </span>
          <input
            type="number" value={config.semilla}
            onChange={e => actualizarConfig('semilla', Number(e.target.value))}
            className="w-full rounded-lg border border-white/10 bg-slate-950/80 px-2.5 py-1.5 text-[11px] font-mono text-slate-100 outline-none focus:border-emerald-500/60"
          />
        </label>
      </div>

      <section className="space-y-1.5">
        <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Condiciones</span>
        <div className="grid grid-cols-2 gap-1.5">
          <Interruptor activo={config.senalIrregular} etiqueta="Señal irregular" onChange={v => actualizarConfig('senalIrregular', v)} />
          <Interruptor activo={config.semaforos} etiqueta="Semáforos" onChange={v => actualizarConfig('semaforos', v)} />
          <Interruptor activo={config.detencionProlongada} etiqueta="Detención larga" onChange={v => actualizarConfig('detencionProlongada', v)} />
          <Interruptor activo={config.recuperacionSenal} etiqueta="Recuperación señal" onChange={v => actualizarConfig('recuperacionSenal', v)} />
          <Interruptor activo={config.correccionBrusca} etiqueta="Corrección brusca" onChange={v => actualizarConfig('correccionBrusca', v)} />
          <Interruptor activo={config.desvio} etiqueta="Desvío" onChange={v => actualizarConfig('desvio', v)} />
          <Interruptor activo={config.fueraDeOrden} etiqueta="Fuera de orden" onChange={v => actualizarConfig('fueraDeOrden', v)} />
          <Interruptor activo={config.cambioCadete} etiqueta="Cambio cadete" onChange={v => actualizarConfig('cambioCadete', v)} />
        </div>
      </section>

      <div className="flex items-center justify-between rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-2 text-[10px]">
        <span className="font-semibold text-emerald-200/80">Cadencia efectiva</span>
        <span className="font-mono font-bold text-emerald-300">{intervaloEfectivo / 1000} s</span>
      </div>
    </>
  )

  const renderTransporte = () => (
    <div className="flex gap-2">
      <button
        type="button"
        onClick={() => setCorriendo(c => !c)}
        className={'flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-colors ' +
          (corriendo ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30' : 'bg-emerald-600 text-white hover:bg-emerald-500')}
      >
        {corriendo ? <Pause size={14} /> : <Play size={14} />}
        <span>{corriendo ? 'Pausar' : 'Reproducir'}</span>
      </button>
      <button
        type="button"
        onClick={reiniciar}
        className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
        title="Reiniciar simulación"
      >
        <RefreshCw size={14} />
        <span>Reiniciar</span>
      </button>
    </div>
  )

  const renderResumenSimulacion = () => (
    <div className="space-y-2.5">
      {renderTransporte()}
      <button
        type="button"
        onClick={() => setModoAB(v => !v)}
        className={'flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ' +
          (modoAB ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200' : 'border-white/10 bg-white/5 text-slate-300 hover:text-white')}
      >
        <Activity size={14} />
        <span>{modoAB ? 'Ocultar comparación A/B' : 'Comparar A/B'}</span>
      </button>
      {modoAB && renderComparacion()}
      <p className="text-[11px] leading-relaxed text-slate-400">
        El escenario usa rutas sintéticas en SFVC y semilla determinista. Reproducir o pausar no cambia los datos productivos.
      </p>
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
        <Dato etiqueta="Tiempo simulado" valor={formatearDuracion(m.tiempoSimuladoMs)} clase="text-emerald-300" />
        <Dato etiqueta="Cadencia efectiva" valor={formatearDuracion(m.intervaloEfectivoMs)} />
        <Dato etiqueta="Cadetes activos" valor={String(m.cadetesActivos)} />
        <Dato etiqueta="Calidad de señal" valor={m.calidadSenal} clase={colorCalidad(m.calidadSenal)} />
        <Dato etiqueta="Buffer promedio" valor={formatearDuracion(m.bufferPromedioMs)} />
        <Dato etiqueta="Estado" valor={corriendo ? 'En ejecución' : 'En pausa'} clase={corriendo ? 'text-emerald-300' : 'text-slate-300'} />
      </div>
    </div>
  )

  const renderMetricas = () => (
    <>
      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
        <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          <Gauge size={12} /> Rendimiento
        </div>
        <Dato
          etiqueta="FPS promedio (ventana móvil)"
          valor={estadoUI.cuadros.fpsPromedio > 0 ? estadoUI.cuadros.fpsPromedio.toFixed(1) : '—'}
          clase={estadoUI.cuadros.fpsPromedio >= 55 ? 'text-emerald-300' : estadoUI.cuadros.fpsPromedio >= 30 ? 'text-amber-300' : 'text-rose-300'}
        />
        <Dato
          etiqueta="P95 · P99 tiempo por cuadro"
          valor={estadoUI.cuadros.cuadros > 0 ? estadoUI.cuadros.p95Ms.toFixed(1) + ' · ' + estadoUI.cuadros.p99Ms.toFixed(1) + ' ms' : '—'}
          clase={estadoUI.cuadros.p99Ms > 100 ? 'text-rose-300' : estadoUI.cuadros.p99Ms > 50 ? 'text-amber-300' : 'text-white'}
        />
        <Dato
          etiqueta="Cuadros > 50 ms · > 100 ms"
          valor={String(estadoUI.cuadros.cuadrosSobre50Ms) + ' · ' + String(estadoUI.cuadros.cuadrosSobre100Ms)}
          clase={estadoUI.cuadros.cuadrosSobre100Ms > 0 ? 'text-rose-300' : estadoUI.cuadros.cuadrosSobre50Ms > 0 ? 'text-amber-300' : 'text-emerald-300'}
        />
        <Dato etiqueta="Cuadros medidos" valor={String(estadoUI.cuadros.cuadros)} />
        <Dato etiqueta="Procesamiento del motor" valor={m.procesamientoMotorPromedioMs.toFixed(3) + ' ms/paso'} />
        <Dato etiqueta="Cadetes activos" valor={String(m.cadetesActivos)} />
      </section>

      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
        <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          <WifiOff size={12} /> Señal y muestras
        </div>
        <Dato etiqueta="Calidad de señal" valor={m.calidadSenal} clase={colorCalidad(m.calidadSenal)} />
        <Dato etiqueta="Intervalo efectivo" valor={formatearDuracion(m.intervaloEfectivoMs)} />
        <Dato etiqueta="Muestras recibidas" valor={String(m.muestrasRecibidas) + ' / ' + String(m.muestrasProgramadas)} />
        <Dato etiqueta="Paquetes perdidos" valor={String(m.paquetesPerdidos)} clase={m.paquetesPerdidos ? 'text-amber-300' : 'text-white'} />
        <Dato etiqueta="Muestras descartadas" valor={String(m.muestrasDescartadas)} />
        <Dato etiqueta="Correcciones importantes (flota · cadete)" valor={String(m.correccionesImportantes) + ' · ' + m.correccionesImportantesPorCadete.toFixed(1) + '/cad'} />
        <Dato etiqueta="Correcciones aplicadas · retenidas" valor={String(m.correccionesAplicadas) + ' · ' + String(m.correccionesRetenidas)} />
        <Dato etiqueta="Consultas respaldo simuladas" valor={String(m.consultasRespaldoSimuladas)} />
        <Dato etiqueta="Cambios de cadete" valor={String(m.cambiosCadete)} />
      </section>

      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
        <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          <Route size={12} /> Movimiento
        </div>
        <Dato etiqueta="Buffer promedio · máx." valor={formatearDuracion(m.bufferPromedioMs) + ' · ' + formatearDuracion(m.bufferMaximoMs)} />
        <Dato etiqueta="Mayor salto visual" valor={m.mayorSaltoVisualM.toFixed(2) + ' m'} clase={m.mayorSaltoVisualM > 5 ? 'text-amber-300' : 'text-white'} />
        <Dato etiqueta="Mayor salto sin resincronización" valor={m.mayorSaltoNoResyncM.toFixed(2) + ' m'} clase={m.mayorSaltoNoResyncM > 5 ? 'text-amber-300' : 'text-white'} />
        <Dato etiqueta="Resync lógico (flota · cadete)" valor={String(m.resincronizaciones) + ' · ' + m.resincronizacionesPorCadete.toFixed(1) + '/cad'} />
        <Dato etiqueta="Desviación de velocidad" valor={m.desviacionVelocidadKmh.toFixed(1) + ' km/h'} />
        <Dato etiqueta="Variación de velocidad" valor={m.variacionVelocidadKmh.toFixed(1) + ' km/h·s'} />
        <Dato etiqueta="Vibración en detención (cadete · flota · %)" valor={textoFlota(m.vibracionDetencionMs, m.vibracionDetencionFlotaMs, m.porcentajeVibracionDetencion)} clase={m.vibracionDetencionMs > 500 ? 'text-amber-300' : 'text-emerald-300'} />
        <Dato etiqueta="Desviación de trayectoria" valor={m.desviacionTrayectoriaM.toFixed(1) + ' m'} />
        <Dato etiqueta="Latencia visual (total)" valor={formatearDuracion(m.latenciaVisualMs)} />
        <Dato etiqueta="Latencia por cola · esperando datos" valor={formatearDuracion(m.latenciaColaMs) + ' · ' + formatearDuracion(m.latenciaEsperaDatosMs)} />
        <Dato etiqueta="Detenido con cola (cadete · flota · %)" valor={textoFlota(m.tiempoDetenidoIncorrectoMs, m.tiempoDetenidoIncorrectoFlotaMs, m.porcentajeTiempoDetenidoIncorrecto)} clase={m.tiempoDetenidoIncorrectoMs > 1000 ? 'text-amber-300' : 'text-white'} />
        <Dato etiqueta="Detenido esperando datos (cadete · flota · %)" valor={textoFlota(m.tiempoDetenidoEsperandoDatosMs, m.tiempoDetenidoEsperandoDatosFlotaMs, m.porcentajeTiempoDetenidoEsperandoDatos)} />
        <Dato etiqueta="Movimiento ficticio (cadete · flota · %)" valor={textoFlota(m.movimientoFicticioMs, m.movimientoFicticioFlotaMs, m.porcentajeMovimientoFicticio)} clase={m.movimientoFicticioMs === 0 ? 'text-emerald-300' : 'text-rose-300'} />
      </section>

      {modoAB && (
        <section className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-2.5">
          <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
            <Activity size={12} /> Comparación A/B
          </div>
          {renderComparacion()}
        </section>
      )}

      <p className="text-[10px] leading-relaxed text-slate-500">
        Todo el escenario corre en memoria. No consulta Supabase, no escribe pedidos, no publica en canales y no pide rutas a OSRM. Cambiar un control reinicia la simulación en pausa. Las resincronizaciones miden el control lógico del motor; la transición visual efectiva se valida por separado en los mapas.
      </p>
    </>
  )

  const renderComparacion = () => {
    if (comparando) {
      return (
        <p className="py-2 text-[11px] text-slate-400">
          Calculando comparación A/B ({duracionAB / 1000} s simulados, calendario completo)... {Math.round(progresoAB * 100)}%
        </p>
      )
    }
    if (!comparacion) {
      return <p className="py-2 text-[11px] text-slate-500">Activá Comparar A/B para ejecutar ambos motores con la misma configuración.</p>
    }
    const n = comparacion.nuevo
    const b = comparacion.legado
    const pct = (v: number) => v.toFixed(1) + '%'
    const tiempoFila = (etiqueta: string, nuevo: string, legado: string) =>
      ({ etiqueta, nuevo, legado })
    const filas: { etiqueta: string; nuevo: string; legado: string }[] = [
      { etiqueta: 'Mayor salto visual', nuevo: n.mayorSaltoVisualM.toFixed(2) + ' m', legado: b.mayorSaltoVisualM.toFixed(2) + ' m' },
      { etiqueta: 'Salto sin resync', nuevo: n.mayorSaltoNoResyncM.toFixed(2) + ' m', legado: b.mayorSaltoNoResyncM.toFixed(2) + ' m' },
      { etiqueta: 'Resync lógico (flota · /cad)', nuevo: String(n.resincronizaciones) + ' · ' + n.resincronizacionesPorCadete.toFixed(2), legado: String(b.resincronizaciones) + ' · ' + b.resincronizacionesPorCadete.toFixed(2) },
      tiempoFila('Detenido con cola (cadete · %)',
        formatearDuracion(n.tiempoDetenidoIncorrectoMs) + ' · ' + pct(n.porcentajeTiempoDetenidoIncorrecto),
        formatearDuracion(b.tiempoDetenidoIncorrectoMs) + ' · ' + pct(b.porcentajeTiempoDetenidoIncorrecto)),
      tiempoFila('Detenido esperando datos (cadete · %)',
        formatearDuracion(n.tiempoDetenidoEsperandoDatosMs) + ' · ' + pct(n.porcentajeTiempoDetenidoEsperandoDatos),
        formatearDuracion(b.tiempoDetenidoEsperandoDatosMs) + ' · ' + pct(b.porcentajeTiempoDetenidoEsperandoDatos)),
      tiempoFila('Movimiento ficticio (cadete · %)',
        formatearDuracion(n.movimientoFicticioMs) + ' · ' + pct(n.porcentajeMovimientoFicticio),
        formatearDuracion(b.movimientoFicticioMs) + ' · ' + pct(b.porcentajeMovimientoFicticio)),
      { etiqueta: 'Latencia visual', nuevo: formatearDuracion(n.latenciaVisualMs), legado: formatearDuracion(b.latenciaVisualMs) },
      { etiqueta: 'Latencia por cola · datos', nuevo: formatearDuracion(n.latenciaColaMs) + ' · ' + formatearDuracion(n.latenciaEsperaDatosMs), legado: formatearDuracion(b.latenciaColaMs) + ' · ' + formatearDuracion(b.latenciaEsperaDatosMs) },
      { etiqueta: 'Desv. trayectoria', nuevo: n.desviacionTrayectoriaM.toFixed(2) + ' m', legado: b.desviacionTrayectoriaM.toFixed(2) + ' m' },
      { etiqueta: 'Desv. velocidad', nuevo: n.desviacionVelocidadKmh.toFixed(1) + ' km/h', legado: b.desviacionVelocidadKmh.toFixed(1) + ' km/h' },
      { etiqueta: 'Variación velocidad', nuevo: n.variacionVelocidadKmh.toFixed(1) + ' km/h·s', legado: b.variacionVelocidadKmh.toFixed(1) + ' km/h·s' },
      tiempoFila('Vibración detenido (cadete · %)',
        formatearDuracion(n.vibracionDetencionMs) + ' · ' + pct(n.porcentajeVibracionDetencion),
        formatearDuracion(b.vibracionDetencionMs) + ' · ' + pct(b.porcentajeVibracionDetencion)),
      { etiqueta: 'Correcciones (apl. · ret.)', nuevo: String(n.correccionesImportantes) + ' (' + n.correccionesAplicadas + ' · ' + n.correccionesRetenidas + ')', legado: String(b.correccionesImportantes) + ' (' + b.correccionesAplicadas + ' · ' + b.correccionesRetenidas + ')' },
      { etiqueta: 'Buffer promedio', nuevo: formatearDuracion(n.bufferPromedioMs), legado: formatearDuracion(b.bufferPromedioMs) },
      { etiqueta: 'Procesamiento', nuevo: n.procesamientoMotorPromedioMs.toFixed(4) + ' ms', legado: b.procesamientoMotorPromedioMs.toFixed(4) + ' ms' },
      { etiqueta: 'Muestras descartadas', nuevo: String(n.muestrasDescartadas), legado: String(b.muestrasDescartadas) },
    ]
    const duracionComparada = comparacion.duracionMs / 1000
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
          <span>{duracionComparada} s simulados · semilla {comparacion.config.semilla}</span>
          <span className={comparacion.mismasMuestras && comparacion.calendarioIgual ? 'text-emerald-300' : 'text-rose-300'}>
            {comparacion.mismasMuestras && comparacion.calendarioIgual
              ? 'Calendario idéntico (' + comparacion.eventosCalendario + ')'
              : 'Calendarios distintos'}
          </span>
        </div>
        <div className="overflow-x-auto rounded-lg border border-white/10">
          <table className="w-full text-[10px]">
            <thead className="bg-white/[0.04] text-slate-400">
              <tr>
                <th className="px-2 py-1.5 text-left font-bold">Métrica</th>
                <th className="px-2 py-1.5 text-right font-bold text-emerald-300">Nuevo</th>
                <th className="px-2 py-1.5 text-right font-bold text-slate-300">Anterior</th>
              </tr>
            </thead>
            <tbody>
              {filas.map(fila => (
                <tr key={fila.etiqueta} className="border-t border-white/5">
                  <td className="px-2 py-1 text-slate-400">{fila.etiqueta}</td>
                  <td className="px-2 py-1 text-right font-mono font-bold text-white">{fila.nuevo}</td>
                  <td className="px-2 py-1 text-right font-mono text-slate-300">{fila.legado}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[10px] leading-relaxed text-slate-500">
          Ambos motores reciben el mismo calendario completo (coordenadas, timestamps, orden y precisión), con llegadas siempre posteriores a la generación GPS. El motor anterior se ejecuta aislado sólo dentro del laboratorio. El resync mostrado es control lógico; la presentación visual se valida con la transición compartida de marcadores.
        </p>
      </div>
    )
  }

  const contenidoHojaMovil = () => {
    if (seccionHoja === 'metricas') return renderMetricas()
    if (seccionHoja === 'escenario') return <div className="space-y-3">{renderControles()}</div>
    return renderResumenSimulacion()
  }

  return (
    <main className={'laboratorio-mapa fixed inset-0 w-full h-full overflow-hidden bg-slate-950 text-white' + (panelesVisibles ? ' lab-paneles-visibles' : '')}>
      <style>{`
        .laboratorio-mapa .leaflet-bottom.leaflet-right { right: 12px; bottom: 12px; transition: right .2s, bottom .2s; }
        @media (min-width: 768px) {
          .laboratorio-mapa.lab-paneles-visibles .leaflet-bottom.leaflet-right { right: 326px; bottom: 18px; }
        }
        @media (max-width: 767px) {
          .laboratorio-mapa .leaflet-bottom.leaflet-right { right: 12px; bottom: 86px; }
          .laboratorio-mapa .leaflet-control-attribution { display: none; }
        }
      `}</style>
      <div ref={contenedorMapaRef} className="absolute inset-0 z-0" />

      <header className="absolute top-3 left-3 right-3 z-40 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-white/10 bg-slate-950/[0.92] px-4 py-2.5 shadow-2xl">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15">
            <FlaskConical size={16} className="text-emerald-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-black tracking-wide">Laboratorio GPS</h1>
              <span className="rounded border border-emerald-400/25 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                Simulación local
              </span>
              {corriendo && estadoUI.senalResync && (
                <span className="rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-200">
                  Resincronización
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-300">
              {!corriendo ? 'Recorrido simulado por calles de Catamarca'
                : !m.muestrasRecibidas ? 'Esperando la primera señal GPS…'
                : 'GPS simulado · ' + formatearDuracion(m.tiempoSimuladoMs)}
            </p>
          </div>
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setModoAB(v => !v)}
            className={'hidden items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold shadow-xl transition-colors md:flex ' +
              (modoAB ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200' : 'border-white/10 bg-slate-950/[0.92] text-slate-300 hover:text-white')}
            title="Comparar el motor nuevo contra el anterior a 2c85e6b con las mismas muestras"
          >
            <Activity size={14} />
            <span>{modoAB ? 'A/B activo' : 'Comparar A/B'}</span>
          </button>
          <button
            type="button"
            onClick={() => setPanelesVisibles(v => !v)}
            className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/[0.92] px-3 py-2 text-xs font-bold text-slate-300 shadow-xl transition-colors hover:text-white md:flex"
            title={panelesVisibles ? 'Ocultar paneles y ver el mapa completo' : 'Mostrar paneles laterales'}
          >
            {panelesVisibles ? <EyeOff size={14} /> : <Eye size={14} />}
            <span>{panelesVisibles ? 'Mapa completo' : 'Mostrar paneles'}</span>
          </button>
          <Link
            href="/maptest"
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/[0.92] px-3 py-2 text-xs font-bold text-slate-300 shadow-xl transition-colors hover:text-white"
          >
            <ArrowLeft size={14} />
            <span>Mapa en vivo</span>
          </Link>
        </div>
      </header>

      {/* Controles compactos de reproducción en celular */}
      <div className="absolute right-3 top-[74px] z-40 flex items-center gap-1.5 pointer-events-none md:hidden">
        <button
          type="button"
          onClick={() => setCorriendo(c => !c)}
          aria-label={corriendo ? 'Pausar simulación' : 'Reproducir simulación'}
          className={'pointer-events-auto flex h-10 w-10 items-center justify-center rounded-xl border shadow-xl ' +
            (corriendo ? 'border-amber-400/40 bg-amber-500/20 text-amber-200' : 'border-emerald-400/40 bg-emerald-600 text-white')}
        >
          {corriendo ? <Pause size={17} /> : <Play size={17} />}
        </button>
        <button
          type="button"
          onClick={reiniciar}
          aria-label="Reiniciar simulación"
          className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-slate-950/[0.92] text-slate-200 shadow-xl"
        >
          <RefreshCw size={16} />
        </button>
      </div>

      {/* Paneles laterales de escritorio, plegables */}
      {panelesVisibles && (
        <>
          <aside className="absolute left-3 top-[76px] bottom-3 z-30 hidden w-[292px] pointer-events-none md:block">
            <div className="pointer-events-auto flex h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950/[0.92] shadow-2xl backdrop-blur-sm">
              <div className="flex items-center gap-2 border-b border-white/10 px-3.5 py-2.5">
                <SlidersHorizontal size={14} className="text-emerald-400" />
                <span className="text-[11px] font-black uppercase tracking-wider text-slate-300">Escenario</span>
              </div>
              <div className="border-b border-white/10 p-2.5">{renderTransporte()}</div>
              <div className="flex-1 space-y-3 overflow-y-auto p-3.5">{renderControles()}</div>
            </div>
          </aside>

          <aside className="absolute right-3 top-[76px] bottom-3 z-30 hidden w-[300px] pointer-events-none md:block">
            <div className="pointer-events-auto flex h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950/[0.92] shadow-2xl backdrop-blur-sm">
              <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <Activity size={14} className="text-emerald-400" />
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-300">Métricas</span>
                </div>
                <span className="font-mono text-[11px] font-bold text-emerald-300">{formatearDuracion(m.tiempoSimuladoMs)}</span>
              </div>
              <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">{renderMetricas()}</div>
            </div>
          </aside>
        </>
      )}

      {/* Hoja inferior desplegable en celular */}
      <section className="absolute inset-x-2 bottom-2 z-40 pointer-events-none md:hidden">
        <div className={'pointer-events-auto overflow-hidden rounded-2xl border border-white/10 bg-slate-950/[0.95] shadow-2xl transition-[max-height] duration-200 ' +
          (hojaAbierta ? 'max-h-[44vh]' : 'max-h-[62px]')}>
          <div className="flex items-center gap-1 p-2">
            {TABS_MOVILES.map(tab => {
              const activa = hojaAbierta && seccionHoja === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (activa) setHojaAbierta(false)
                    else {
                      setSeccionHoja(tab.id)
                      setHojaAbierta(true)
                    }
                  }}
                  className={'flex-1 rounded-xl px-2 py-2 text-[11px] font-bold transition-colors ' +
                    (activa ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/30' : 'text-slate-400 hover:text-white border border-transparent')}
                >
                  {tab.texto}
                </button>
              )
            })}
            <button
              type="button"
              onClick={() => setHojaAbierta(v => !v)}
              aria-label={hojaAbierta ? 'Cerrar panel' : 'Abrir panel'}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-300"
            >
              {hojaAbierta ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
            </button>
          </div>
          {hojaAbierta && (
            <div className="max-h-[calc(44vh-56px)] overflow-y-auto border-t border-white/10 p-3.5">
              {contenidoHojaMovil()}
            </div>
          )}
        </div>
      </section>
    </main>
  )
}
