'use client'

import 'leaflet/dist/leaflet.css'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  Activity, ArrowLeft, FlaskConical, Gauge, Pause, Play, RefreshCw,
  Route, SlidersHorizontal, WifiOff,
} from 'lucide-react'
import {
  MAPA_ATTRIBUTION, MAPA_SUBDOMAINS, MAPA_TILES_URL,
} from '@/lib/ubicacion'
import {
  CONFIGURACION_LABORATORIO_DEFECTO,
  CONSTANTES_LABORATORIO,
  crearSimuladorLaboratorio,
  intervaloEfectivoLaboratorio,
  normalizarConfiguracionLaboratorio,
  type ConfiguracionLaboratorio,
  type MetricasLaboratorio,
  type ModoPresupuestoLab,
  type ResultadoLaboratorio,
  type SimuladorLaboratorio,
} from '@/lib/laboratorio-gps'
import type { CalidadSenal } from '@/lib/trayecto-gps'
import { crearMedidorCuadros, type ResumenCuadros } from '@/lib/metricas-cuadros'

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

type EstadoUI = {
  metricas: MetricasLaboratorio
  cuadros: ResumenCuadros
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
    consultasRespaldoSimuladas: 0, cambiosCadete: 0, mayorSaltoVisualM: 0,
    tiempoDetenidoIncorrectoMs: 0, movimientoFicticioMs: 0, desviacionVelocidadKmh: 0,
    desviacionTrayectoriaM: 0, latenciaVisualMs: 0, bufferPromedioMs: 0, bufferMaximoMs: 0,
    procesamientoMotorMs: 0, procesamientoMotorPromedioMs: 0, calidadSenal: 'excelente',
    cadetesActivos: 0, intervaloEfectivoMs: 5000,
  }
}

export default function LaboratorioSimulacion() {
  const [config, setConfig] = useState<ConfiguracionLaboratorio>(CONFIGURACION_LABORATORIO_DEFECTO)
  const configRef = useRef(config)
  const [corriendo, setCorriendo] = useState(false)
  const [mapoListo, setMapoListo] = useState(false)
  const [estadoUI, setEstadoUI] = useState<EstadoUI>(() => ({
    metricas: completoLaboratorio(null),
    cuadros: { fpsPromedio: 0, p95Ms: 0, p99Ms: 0, cuadros: 0, cuadrosSobre50Ms: 0, cuadrosSobre100Ms: 0, ventanaMs: 1500 },
  }))

  const contenedorMapaRef = useRef<HTMLDivElement>(null)
  const mapaRef = useRef<any>(null)
  const capaRutasRef = useRef<any>(null)
  const capaMarcadoresRef = useRef<any>(null)
  const marcadoresRef = useRef<Record<string, any>>({})
  const simuladorRef = useRef<SimuladorLaboratorio | null>(null)
  const medidorCuadrosRef = useRef(crearMedidorCuadros())

  useEffect(() => { configRef.current = config }, [config])

  useEffect(() => {
    if (!contenedorMapaRef.current || mapaRef.current) return
    const L: typeof import('leaflet') = require('leaflet')
    const mapa = L.map(contenedorMapaRef.current, {
      preferCanvas: true,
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
    capaRutasRef.current = L.layerGroup().addTo(mapa)
    capaMarcadoresRef.current = L.layerGroup().addTo(mapa)
    mapaRef.current = mapa
    setMapoListo(true)
    const timer = setTimeout(() => mapa.invalidateSize(), 120)
    return () => {
      clearTimeout(timer)
      mapa.remove()
      mapaRef.current = null
      capaRutasRef.current = null
      capaMarcadoresRef.current = null
      marcadoresRef.current = {}
      setMapoListo(false)
    }
  }, [])

  const dibujarEscenario = useCallback(() => {
    const mapa = mapaRef.current
    const capaRutas = capaRutasRef.current
    const capaMarcadores = capaMarcadoresRef.current
    const simulador = simuladorRef.current
    if (!mapa || !capaRutas || !capaMarcadores || !simulador) return
    const L: typeof import('leaflet') = require('leaflet')
    capaRutas.clearLayers()
    capaMarcadores.clearLayers()
    marcadoresRef.current = {}
    const limites = L.latLngBounds([])
    const rutas = simulador.rutas()
    rutas.forEach((ruta, indice) => {
      const color = COLORES_CADETE[indice % COLORES_CADETE.length]
      L.polyline(ruta.puntos, {
        color, weight: 3, opacity: 0.48, interactive: false,
        lineCap: 'round', lineJoin: 'round',
      }).addTo(capaRutas)
      ruta.puntos.forEach(p => limites.extend(p))
      const marcador = L.circleMarker(ruta.puntos[0], {
        radius: 6, color: '#ffffff', weight: 2, fillColor: color, fillOpacity: 1,
      }).addTo(capaMarcadores)
      marcador.bindTooltip(ruta.id, { permanent: false, direction: 'top' })
      marcadoresRef.current[ruta.id] = marcador
    })
    if (limites.isValid()) {
      mapa.fitBounds(limites, { padding: [40, 40], maxZoom: 16, animate: false })
    }
  }, [])

  const inicializarSimulacion = useCallback((nuevaConfig: ConfiguracionLaboratorio) => {
    simuladorRef.current = crearSimuladorLaboratorio(nuevaConfig)
    medidorCuadrosRef.current.reiniciar()
    setEstadoUI({
      metricas: completoLaboratorio(simuladorRef.current.estado()),
      cuadros: medidorCuadrosRef.current.resumen(),
    })
    dibujarEscenario()
    const resultado = simuladorRef.current.estado()
    const capa = capaMarcadoresRef.current
    if (capa) {
      const actualizar = (id: string, lat: number, lng: number) => marcadoresRef.current[id]?.setLatLng([lat, lng])
      resultado.cadetes.forEach(c => actualizar(c.id, c.visible[0], c.visible[1]))
    }
  }, [dibujarEscenario])

  useEffect(() => {
    if (!mapoListo) return
    setCorriendo(false)
    inicializarSimulacion(config)
  }, [config, mapoListo, inicializarSimulacion])

  const actualizarConfig = useCallback(<K extends keyof ConfiguracionLaboratorio>(clave: K, valor: ConfiguracionLaboratorio[K]) => {
    setConfig(prev => normalizarConfiguracionLaboratorio({ ...prev, [clave]: valor }))
  }, [])

  const reiniciar = useCallback(() => {
    setCorriendo(false)
    inicializarSimulacion(configRef.current)
  }, [inicializarSimulacion])

  useEffect(() => {
    if (!corriendo || !mapoListo) return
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
      // Para física/animación protegemos saltos por pestaña oculta o bloqueos;
      // las métricas de rendimiento usan la duración REAL sin recortar.
      const deltaSimulacion = Math.min(50, deltaReal)
      const multiplicador = configRef.current.multiplicadorTiempo
      const simulador = simuladorRef.current
      if (simulador) {
        medidorCuadrosRef.current.registrar(deltaReal, ahora)
        simulador.avanzarSimulacion(deltaSimulacion * multiplicador)
        const estado = simulador.estado()
        for (const c of estado.cadetes) {
          const marcador = marcadoresRef.current[c.id]
          if (marcador) marcador.setLatLng([c.visible[0], c.visible[1]])
        }
        if (ahora - ultimoReporte >= 250) {
          setEstadoUI({
            metricas: estado.metricas,
            cuadros: medidorCuadrosRef.current.resumen(),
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

  return (
    <main className="fixed inset-0 w-full h-full overflow-hidden bg-slate-950 text-white">
      <div ref={contenedorMapaRef} className="absolute inset-0 z-0" />

      <header className="absolute top-3 left-3 right-3 z-40 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-white/10 bg-slate-950/90 px-4 py-2.5 shadow-2xl">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15">
            <FlaskConical size={16} className="text-emerald-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-black tracking-wide">Laboratorio GPS</h1>
              <span className="rounded border border-emerald-400/25 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                Simulación local
              </span>
            </div>
            <p className="text-[11px] text-slate-400">Datos sintéticos · Sin Supabase ni producción</p>
          </div>
        </div>
        <Link
          href="/maptest"
          className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/90 px-3 py-2 text-xs font-bold text-slate-300 shadow-xl transition-colors hover:text-white"
        >
          <ArrowLeft size={14} />
          <span>Mapa en vivo</span>
        </Link>
      </header>

      <aside className="absolute left-3 right-3 top-[76px] z-30 max-h-[42vh] pointer-events-none md:bottom-3 md:right-auto md:max-h-none md:w-[292px]">
        <div className="pointer-events-auto flex max-h-[42vh] flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950/92 shadow-2xl backdrop-blur-sm md:h-full md:max-h-none">
          <div className="flex items-center gap-2 border-b border-white/10 px-3.5 py-2.5">
            <SlidersHorizontal size={14} className="text-emerald-400" />
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-300">Escenario</span>
          </div>
          <div className="flex gap-2 border-b border-white/10 p-2.5">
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

          <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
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
                  type="range" min={0} max={50} step={5}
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
          </div>
        </div>
      </aside>

      <aside className="absolute left-3 right-3 bottom-3 z-30 max-h-[40vh] pointer-events-none md:left-auto md:right-3 md:top-[76px] md:max-h-none md:w-[300px]">
        <div className="pointer-events-auto flex max-h-[40vh] flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950/92 shadow-2xl backdrop-blur-sm md:h-full md:max-h-none">
          <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Activity size={14} className="text-emerald-400" />
              <span className="text-[11px] font-black uppercase tracking-wider text-slate-300">Métricas</span>
            </div>
            <span className="font-mono text-[11px] font-bold text-emerald-300">{formatearDuracion(m.tiempoSimuladoMs)}</span>
          </div>
          <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
            <section className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
              <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Gauge size={12} /> Rendimiento
              </div>
              <Dato etiqueta="FPS promedio (ventana móvil)" valor={estadoUI.cuadros.fpsPromedio > 0 ? estadoUI.cuadros.fpsPromedio.toFixed(1) : '—'} clase={estadoUI.cuadros.fpsPromedio >= 55 ? 'text-emerald-300' : estadoUI.cuadros.fpsPromedio >= 30 ? 'text-amber-300' : 'text-rose-300'} />
              <Dato etiqueta="P95 · P99 tiempo por cuadro" valor={estadoUI.cuadros.cuadros > 0 ? estadoUI.cuadros.p95Ms.toFixed(1) + ' · ' + estadoUI.cuadros.p99Ms.toFixed(1) + ' ms' : '—'} clase={estadoUI.cuadros.p99Ms > 100 ? 'text-rose-300' : estadoUI.cuadros.p99Ms > 50 ? 'text-amber-300' : 'text-white'} />
              <Dato etiqueta="Cuadros > 50 ms · > 100 ms" valor={String(estadoUI.cuadros.cuadrosSobre50Ms) + ' · ' + String(estadoUI.cuadros.cuadrosSobre100Ms)} clase={estadoUI.cuadros.cuadrosSobre100Ms > 0 ? 'text-rose-300' : estadoUI.cuadros.cuadrosSobre50Ms > 0 ? 'text-amber-300' : 'text-emerald-300'} />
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
              <Dato etiqueta="Correcciones importantes" valor={String(m.correccionesImportantes)} />
              <Dato etiqueta="Consultas respaldo simuladas" valor={String(m.consultasRespaldoSimuladas)} />
              <Dato etiqueta="Cambios de cadete" valor={String(m.cambiosCadete)} />
            </section>

            <section className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
              <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Route size={12} /> Movimiento
              </div>
              <Dato etiqueta="Buffer promedio · máx." valor={formatearDuracion(m.bufferPromedioMs) + ' · ' + formatearDuracion(m.bufferMaximoMs)} />
              <Dato etiqueta="Mayor salto visual" valor={m.mayorSaltoVisualM.toFixed(2) + ' m'} clase={m.mayorSaltoVisualM > 5 ? 'text-amber-300' : 'text-white'} />
              <Dato etiqueta="Desviación de velocidad" valor={m.desviacionVelocidadKmh.toFixed(1) + ' km/h'} />
              <Dato etiqueta="Desviación de trayectoria" valor={m.desviacionTrayectoriaM.toFixed(1) + ' m'} />
              <Dato etiqueta="Latencia visual" valor={formatearDuracion(m.latenciaVisualMs)} />
              <Dato etiqueta="Detenido incorrectamente" valor={formatearDuracion(m.tiempoDetenidoIncorrectoMs)} clase={m.tiempoDetenidoIncorrectoMs > 1000 ? 'text-amber-300' : 'text-white'} />
              <Dato etiqueta="Movimiento ficticio" valor={formatearDuracion(m.movimientoFicticioMs)} clase={m.movimientoFicticioMs === 0 ? 'text-emerald-300' : 'text-rose-300'} />
            </section>

            <p className="text-[10px] leading-relaxed text-slate-500">
              Todo el escenario corre en memoria. No consulta Supabase, no escribe pedidos, no publica en canales y no pide rutas a OSRM. Cambiar un control reinicia la simulación en pausa.
            </p>
          </div>
        </div>
      </aside>
    </main>
  )
}
