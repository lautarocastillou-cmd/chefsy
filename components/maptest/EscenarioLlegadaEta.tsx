'use client'

import 'leaflet/dist/leaflet.css'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Activity, ArrowLeft, Compass, Gauge, Pause, Play, RefreshCw, Route, Target } from 'lucide-react'
import {
  CADENCIAS_LLEGADA_MS,
  ESCENARIOS_LLEGADA,
  generarEscenarioLlegada,
  crearReproduccionLlegada,
  type CadenciaLlegadaMs,
  type EscenarioLlegadaGenerado,
  type EscenarioLlegadaId,
} from '@/lib/escenarios-llegada'
import { distanciaEntrePuntosM, type PuntoLlegada } from '@/lib/deteccion-llegada'
import type { EstimacionEtaReparto } from '@/lib/eta-reparto'
import { crearRelojSinAvance } from '@/lib/diagnostico-eta'
import { actualizarPresentadorEta, type EstadoPresentadorEta } from '@/lib/presentador-eta'
import TarjetasSeguimientoCliente, { actualizarTarjetaSeguimiento } from '@/components/maptest/TarjetasSeguimientoCliente'

const VELOCIDADES = [1, 2, 4, 8] as const
const RADIOS = [
  { clave: 'salida', radioM: 180, etiqueta: 'Salida 180 m', color: '#f97316' },
  { clave: 'zona', radioM: 150, etiqueta: 'Zona ampliada 150 m', color: '#eab308' },
  { clave: 'entrada', radioM: 90, etiqueta: 'Entrada 90 m', color: '#38bdf8' },
  { clave: 'confirmacion', radioM: 60, etiqueta: 'Confirmación 60 m', color: '#10b981' },
] as const

const formatMs = (ms: number | null | undefined): string => {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'N/D'
  if (ms < 0) return '—'
  if (ms < 1000) return Math.round(ms) + ' ms'
  const total = Math.round(ms / 100) / 10
  if (total < 60) return total.toFixed(1) + ' s'
  const min = Math.floor(total / 60)
  const seg = (total - min * 60).toFixed(1)
  return min + ':' + seg.padStart(4, '0')
}

const formatoDistancia = (m: number | null | undefined): string =>
  m === null || m === undefined || !Number.isFinite(m) ? 'N/D' : m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(2) + ' km'

const Metrica = ({ etiqueta, clave, valorInicial = 'N/D' }: {
  etiqueta: string; clave: string; valorInicial?: string
}) => (
  <div className="flex items-start justify-between gap-2 border-t border-white/5 py-1 first:border-t-0">
    <span className="text-[10px] leading-tight text-slate-400">{etiqueta}</span>
    <span data-metrica={clave} className="text-right font-mono text-[10px] font-bold leading-tight text-slate-100">
      {valorInicial}
    </span>
  </div>
)


export default function EscenarioLlegadaEta() {
  const [escenarioId, setEscenarioId] = useState<EscenarioLlegadaId>('normal')
  const [cadenciaMs, setCadenciaMs] = useState<CadenciaLlegadaMs>(5000)
  const [velocidad, setVelocidad] = useState(4)
  const [corriendo, setCorriendo] = useState(false)
  const [mapoListo, setMapoListo] = useState(false)

  const escenario = useMemo(
    () => generarEscenarioLlegada(escenarioId, { intervaloMs: cadenciaMs }),
    [escenarioId, cadenciaMs],
  )
  const escenarioRef = useRef<EscenarioLlegadaGenerado>(escenario)
  const contenedorRef = useRef<HTMLDivElement>(null)
  const cabeceraRef = useRef<HTMLElement>(null)
  const limitesRef = useRef<import('leaflet').LatLngBounds | null>(null)
  const metricasRef = useRef<HTMLDivElement>(null)
  const tarjetasRef = useRef<HTMLDivElement>(null)
  const sliderRef = useRef<HTMLInputElement>(null)
  const tiempoRef = useRef<HTMLSpanElement>(null)
  const mapaRef = useRef<any>(null)
  const capaRutaRef = useRef<any>(null)
  const capaRadiosRef = useRef<any>(null)
  const capaMarcadorRef = useRef<any>(null)
  const capaDestinoRef = useRef<any>(null)
  const marcadorRef = useRef<any>(null)
  const avanzarRef = useRef<ReturnType<typeof crearReproduccionLlegada> | null>(null)
  const sinSenalRef = useRef(false)
  const ultimaMuestraRef = useRef<number | null>(null)
  const tiempoSimRef = useRef(0)
  const eventosAplicadosRef = useRef(0)
  const muestrasValidasRef = useRef(0)
  const muestrasDescartadasRef = useRef(0)
  const ultimoMotivoDescarteRef = useRef('—')
  const ultimoEventoRef = useRef('Sin eventos')
  const ultimaEstimacionRef = useRef<EstimacionEtaReparto | null>(null)
  const confirmadaEnMsRef = useRef<number | null>(null)
  const velocidadRef = useRef(velocidad)
  const rafRef = useRef(0)
  const presentadoresRef = useRef<{
    actual: EstadoPresentadorEta | null
    combinada: EstadoPresentadorEta | null
    conservadora: EstadoPresentadorEta | null
  }>({ actual: null, combinada: null, conservadora: null })
  const relojSinAvanceRef = useRef<ReturnType<typeof crearRelojSinAvance> | null>(null)
  const anteriorMuestraPresentadorRef = useRef<{ t: number } | null>(null)
  const ultimoHuecoMayorPresentadorRef = useRef<number | null>(null)
  const ultimosEventosPresentadorRef = useRef(0)
  const banderasPresentadorRef = useRef({ senal: false, detencion: false, otroPedidoActivo: false })

  useEffect(() => { velocidadRef.current = velocidad }, [velocidad])

  const actualizarMetrica = useCallback((clave: string, valor: string) => {
    const nodo = metricasRef.current?.querySelector('[data-metrica="' + clave + '"]')
    if (nodo && nodo.textContent !== valor) nodo.textContent = valor
  }, [])

  const encuadrar = useCallback(() => {
    const mapa = mapaRef.current
    const limites = limitesRef.current
    if (!mapa || !limites?.isValid()) return
    const alto = mapa.getSize().y
    const arriba = Math.min(alto * 0.45, (cabeceraRef.current?.offsetHeight ?? 0) + 22)
    mapa.fitBounds(limites, {
      paddingTopLeft: [16, arriba], paddingBottomRight: [16, Math.min(80, alto * 0.2)],
      maxZoom: 16, animate: false,
    })
  }, [])

  const dibujarRutaYRadios = useCallback((destino: PuntoLlegada, ruta: readonly [number, number][]) => {
    const mapa = mapaRef.current
    const capaRuta = capaRutaRef.current
    const capaRadios = capaRadiosRef.current
    const capaDestino = capaDestinoRef.current
    if (!mapa || !capaRuta || !capaRadios || !capaDestino) return
    const L: typeof import('leaflet') = require('leaflet')
    capaRuta.clearLayers()
    capaRadios.clearLayers()
    capaDestino.clearLayers()
    const centro: [number, number] = [destino.lat, destino.lng]
    const puntos = ruta.map(pt => [pt[0], pt[1]] as [number, number])
    if (puntos.length >= 2) {
      L.polyline(puntos, {
        color: '#94a3b8', weight: 3, opacity: 0.65, dashArray: '6 4', interactive: false,
      }).addTo(capaRuta)
    }
    const limites = L.latLngBounds(puntos.length ? puntos : [centro])
    for (const item of RADIOS) {
      const circulo = L.circle(centro, {
        radius: item.radioM,
        color: item.color,
        weight: item.clave === 'entrada' || item.clave === 'confirmacion' ? 2 : 1.5,
        dashArray: item.clave === 'salida' || item.clave === 'zona' ? '4 6' : undefined,
        fillColor: item.color,
        fillOpacity: item.clave === 'confirmacion' ? 0.12 : 0.04,
        interactive: false,
      }).addTo(capaRadios)
      limites.extend(circulo.getBounds())
    }
    L.circleMarker(centro, {
      radius: 7, color: '#ffffff', weight: 2, fillColor: '#ef4444', fillOpacity: 1,
    }).addTo(capaDestino)
    limitesRef.current = limites
    encuadrar()
  }, [encuadrar])

  const actualizarTarjetasPresentador = useCallback((ahoraMs: number) => {
    const esc = escenarioRef.current
    const estimacion = ultimaEstimacionRef.current
    const banderas = banderasPresentadorRef.current
    const base = {
      ahoraMs,
      ultimaMuestraMs: ultimaMuestraRef.current,
      intervaloEsperadoMs: esc.intervaloMs,
      entregadoAdministrativamente: false,
      estimacion: estimacion ? {
        estado: estimacion.estado,
        etaLlegadaMs: estimacion.etaLlegadaMs,
        distanciaRestanteM: estimacion.distanciaRestanteM,
        confianza: estimacion.confianza,
        motivo: estimacion.motivo,
        llegada: estimacion.llegada,
      } : null,
    }
    const previos = presentadoresRef.current
    const actual = actualizarPresentadorEta(base, previos.actual)
    const combinada = actualizarPresentadorEta({
      ...base,
      forzarSinEta: banderas.senal || banderas.detencion || banderas.otroPedidoActivo,
    }, previos.combinada)
    const conservadora = actualizarPresentadorEta({
      ...base,
      forzarSinEta: banderas.senal || banderas.detencion || banderas.otroPedidoActivo,
      exigirConfianzaAlta: true,
    }, previos.conservadora)
    presentadoresRef.current = {
      actual: actual.estado, combinada: combinada.estado, conservadora: conservadora.estado,
    }
    actualizarTarjetaSeguimiento(tarjetasRef.current, 'actual', actual.salida)
    actualizarTarjetaSeguimiento(tarjetasRef.current, 'combinada', combinada.salida)
    actualizarTarjetaSeguimiento(tarjetasRef.current, 'conservadora', conservadora.salida)
  }, [])

  const actualizarPanel = useCallback(() => {
    const esc = escenarioRef.current
    const est = ultimaEstimacionRef.current
    actualizarTarjetasPresentador(tiempoSimRef.current)
    if (!est || (sinSenalRef.current && !est.llegada.confirmada)) {
      actualizarMetrica('estadoAproximacion', sinSenalRef.current ? 'Sin señal · última posición conocida' : 'Esperando GPS')
      actualizarMetrica('etaEntrada', 'N/D')
      actualizarMetrica('etaConfirmacion', 'N/D')
      actualizarMetrica('rango', 'N/D')
      actualizarMetrica('confianza', 'N/D')
      actualizarMetrica('distancia', 'N/D')
      actualizarMetrica('velocidad', 'N/D')
      actualizarMetrica('permanencia', '0.0 s')
      actualizarMetrica('muestras', muestrasValidasRef.current + ' válidas · ' + muestrasDescartadasRef.current + ' descartadas')
      actualizarMetrica('motivoDescarte', ultimoMotivoDescarteRef.current)
      actualizarMetrica('fuenteDistancia', 'sin-datos')
      actualizarMetrica('fuenteVelocidad', 'referencia')
      actualizarMetrica('confirmacionFisica', '—')
      actualizarMetrica('evento', ultimoEventoRef.current)
      return
    }
    const l = est.llegada
    actualizarMetrica('estadoAproximacion', est.estado + ' · ' + l.estado)
    actualizarMetrica('etaEntrada', formatMs(est.etaLlegadaMs))
    actualizarMetrica('etaConfirmacion', formatMs(est.etaConfirmacionMs))
    actualizarMetrica('rango', est.rangoMinMs === null || est.rangoMaxMs === null
      ? 'N/D' : formatMs(est.rangoMinMs) + ' – ' + formatMs(est.rangoMaxMs))
    actualizarMetrica('confianza', est.confianza)
    actualizarMetrica('distancia', formatoDistancia(est.distanciaRestanteM))
    actualizarMetrica('velocidad', est.velocidadEstimadaMs === null
      ? 'N/D' : est.velocidadEstimadaMs.toFixed(2) + ' m/s · ' + (est.velocidadEstimadaMs * 3.6).toFixed(1) + ' km/h')
    actualizarMetrica('permanencia', formatMs(l.tiempoEnZonaMs))
    actualizarMetrica('muestras', muestrasValidasRef.current + ' válidas · ' +
      muestrasDescartadasRef.current + ' descartadas · ' + l.muestrasEnZona + ' en zona')
    actualizarMetrica('motivoDescarte', ultimoMotivoDescarteRef.current)
    actualizarMetrica('fuenteDistancia', est.fuenteDistancia)
    actualizarMetrica('fuenteVelocidad', est.fuenteVelocidad)
    if (confirmadaEnMsRef.current === null) {
      actualizarMetrica('confirmacionFisica', '—')
    } else if (!esc.verdad.esperaConfirmacion || esc.verdad.tDestinoFisicoMs === null || confirmadaEnMsRef.current < esc.verdad.tDestinoFisicoMs) {
      actualizarMetrica('confirmacionFisica', formatMs(confirmadaEnMsRef.current - (esc.muestras[0]?.t ?? 0)) + ' (falso positivo)')
    } else {
      const reposoFisico = confirmadaEnMsRef.current - esc.verdad.tDestinoFisicoMs
      const anticipada = esc.verdad.tConfirmacionFisicaMs !== null &&
        confirmadaEnMsRef.current < esc.verdad.tConfirmacionFisicaMs
      actualizarMetrica('confirmacionFisica',
        (anticipada ? 'anticipada · ' : 'reposo completo · ') + 'reposo físico ' + formatMs(Math.max(0, reposoFisico)))
    }
    actualizarMetrica('evento', ultimoEventoRef.current)
    if (tiempoRef.current) tiempoRef.current.textContent = formatMs(tiempoSimRef.current)
  }, [actualizarMetrica, actualizarTarjetasPresentador])

  const inicializarEstado = useCallback((esc: EscenarioLlegadaGenerado) => {
    const destino = esc.destinoInicial
    const ruta = esc.rutaInicial
    avanzarRef.current = crearReproduccionLlegada(esc)
    sinSenalRef.current = false
    ultimaMuestraRef.current = null
    presentadoresRef.current = { actual: null, combinada: null, conservadora: null }
    relojSinAvanceRef.current = crearRelojSinAvance()
    anteriorMuestraPresentadorRef.current = null
    ultimoHuecoMayorPresentadorRef.current = null
    ultimosEventosPresentadorRef.current = 0
    banderasPresentadorRef.current = { senal: false, detencion: false, otroPedidoActivo: false }
    tiempoSimRef.current = 0
    eventosAplicadosRef.current = 0
    muestrasValidasRef.current = 0
    muestrasDescartadasRef.current = 0
    ultimoMotivoDescarteRef.current = '—'
    ultimoEventoRef.current = 'Sin eventos'
    ultimaEstimacionRef.current = null
    confirmadaEnMsRef.current = null
    capaMarcadorRef.current?.clearLayers()
    marcadorRef.current = null
    dibujarRutaYRadios(destino, ruta)
    if (sliderRef.current) {
      sliderRef.current.min = '0'
      sliderRef.current.max = String(esc.muestras.at(-1)?.t ?? 0)
      sliderRef.current.value = '0'
    }
    actualizarPanel()
  }, [dibujarRutaYRadios, actualizarPanel, actualizarTarjetasPresentador])

  const procesarHastaTiempo = useCallback((tMs: number) => {
    const esc = escenarioRef.current
    const avanzar = avanzarRef.current
    if (!avanzar) return
    const estado = avanzar(tMs, paso => {
      const escenarioActual = escenarioRef.current
      if (!escenarioActual) return
      if (paso.eventosAplicados !== ultimosEventosPresentadorRef.current) {
        ultimosEventosPresentadorRef.current = paso.eventosAplicados
        anteriorMuestraPresentadorRef.current = null
        ultimoHuecoMayorPresentadorRef.current = null
        relojSinAvanceRef.current = crearRelojSinAvance()
        presentadoresRef.current = { actual: null, combinada: null, conservadora: null }
      }
      let destino = escenarioActual.destinoInicial
      for (let i = 0; i < paso.eventosAplicados; i++) destino = escenarioActual.eventos[i].nuevoDestino
      const muestra = paso.muestra
      const anterior = anteriorMuestraPresentadorRef.current
      const hueco = anterior ? muestra.t - anterior.t : null
      if (hueco !== null && hueco > 20_000) ultimoHuecoMayorPresentadorRef.current = muestra.t
      anteriorMuestraPresentadorRef.current = muestra
      const distancia = distanciaEntrePuntosM(muestra, destino)
      const reloj = relojSinAvanceRef.current ?? (relojSinAvanceRef.current = crearRelojSinAvance())
      const sinProgreso = reloj(muestra, distancia)
      const ultimoHueco = ultimoHuecoMayorPresentadorRef.current
      const precisionBaja = typeof muestra.precision === 'number' && Number.isFinite(muestra.precision) &&
        muestra.precision > 60
      const senal = (hueco !== null && hueco > 20_000) ||
        (ultimoHueco !== null && muestra.t - ultimoHueco <= 60_000) || precisionBaja
      const detencion = sinProgreso >= 60_000 && distancia > 150
      banderasPresentadorRef.current = { senal, detencion, otroPedidoActivo: false }
    })
    const cambio = eventosAplicadosRef.current !== estado.eventosAplicados
    if (!cambio && sinSenalRef.current === estado.sinSenal &&
        muestrasValidasRef.current === estado.muestrasValidas &&
        muestrasDescartadasRef.current === estado.muestrasDescartadas) {
      actualizarTarjetasPresentador(tMs)
      return
    }
    if (cambio) {
      eventosAplicadosRef.current = estado.eventosAplicados
      const evento = esc.eventos[estado.eventosAplicados - 1]
      ultimoEventoRef.current = 'Cambio de destino → ' + evento.nuevoPedidoId
      dibujarRutaYRadios(evento.nuevoDestino, evento.nuevaRuta)
      capaMarcadorRef.current?.clearLayers()
      marcadorRef.current = null
      ultimaMuestraRef.current = null
    }
    muestrasValidasRef.current = estado.muestrasValidas
    muestrasDescartadasRef.current = estado.muestrasDescartadas
    ultimoMotivoDescarteRef.current = estado.ultimoDescarte
    ultimaEstimacionRef.current = estado.ultimaEstimacion
    confirmadaEnMsRef.current = estado.confirmadaEnMs
    sinSenalRef.current = estado.sinSenal
    const m = estado.ultimaMuestra
    if (m && m.t !== ultimaMuestraRef.current && capaMarcadorRef.current) {
      ultimaMuestraRef.current = m.t
      const L: typeof import('leaflet') = require('leaflet')
      if (marcadorRef.current) marcadorRef.current.setLatLng([m.lat, m.lng])
      else marcadorRef.current = L.circleMarker([m.lat, m.lng], {
        radius: 8, color: '#ffffff', weight: 2, fillColor: '#f472b6', fillOpacity: 1,
      }).addTo(capaMarcadorRef.current).bindTooltip('Cadete sintético')
    }
    marcadorRef.current?.setStyle({ fillOpacity: estado.sinSenal ? 0.25 : 1 })
    actualizarPanel()
  }, [dibujarRutaYRadios, actualizarPanel])

  useEffect(() => {
    if (!contenedorRef.current || mapaRef.current) return
    const L: typeof import('leaflet') = require('leaflet')
    const mapa = L.map(contenedorRef.current, {
      preferCanvas: true,
      center: [-28.4628, -65.7785],
      zoom: 14,
      zoomControl: false,
      attributionControl: false,
    })
    L.control.zoom({ position: 'bottomright' }).addTo(mapa)
    capaRutaRef.current = L.layerGroup().addTo(mapa)
    capaRadiosRef.current = L.layerGroup().addTo(mapa)
    capaDestinoRef.current = L.layerGroup().addTo(mapa)
    capaMarcadorRef.current = L.layerGroup().addTo(mapa)
    mapaRef.current = mapa
    setMapoListo(true)
    const alRedimensionar = () => {
      mapa.invalidateSize()
      encuadrar()
    }
    window.addEventListener('resize', alRedimensionar)
    return () => {
      window.removeEventListener('resize', alRedimensionar)
      cancelAnimationFrame(rafRef.current)
      for (const capa of [capaRutaRef, capaRadiosRef, capaDestinoRef, capaMarcadorRef]) {
        if (capa.current && mapa.hasLayer(capa.current)) mapa.removeLayer(capa.current)
        capa.current = null
      }
      mapa.remove()
      limitesRef.current = null
      mapaRef.current = null
      marcadorRef.current = null
      setMapoListo(false)
    }
  }, [encuadrar])

  useEffect(() => {
    escenarioRef.current = escenario
    if (!mapoListo) return
    cancelAnimationFrame(rafRef.current)
    setCorriendo(false)
    inicializarEstado(escenario)
    procesarHastaTiempo(0)
  }, [escenario, mapoListo, inicializarEstado, procesarHastaTiempo])

  useEffect(() => {
    if (!corriendo || !mapoListo) return
    let ultimo = performance.now()
    const paso = (ahora: number) => {
      const esc = escenarioRef.current
      if (!esc) return
      const duracion = esc.muestras.at(-1)?.t ?? 0
      const deltaReal = Math.max(0, ahora - ultimo)
      ultimo = ahora
      const nuevo = Math.min(duracion, tiempoSimRef.current + deltaReal * velocidadRef.current)
      tiempoSimRef.current = nuevo
      procesarHastaTiempo(nuevo)
      if (sliderRef.current) sliderRef.current.value = String(Math.round(nuevo))
      if (tiempoRef.current) tiempoRef.current.textContent = formatMs(nuevo)
      if (nuevo >= duracion) {
        setCorriendo(false)
        return
      }
      rafRef.current = requestAnimationFrame(paso)
    }
    rafRef.current = requestAnimationFrame(paso)
    const visibilidad = () => {
      cancelAnimationFrame(rafRef.current)
      if (!document.hidden) {
        ultimo = performance.now()
        rafRef.current = requestAnimationFrame(paso)
      }
    }
    document.addEventListener('visibilitychange', visibilidad)
    return () => {
      document.removeEventListener('visibilitychange', visibilidad)
      cancelAnimationFrame(rafRef.current)
    }
  }, [corriendo, mapoListo, procesarHastaTiempo])

  const irATiempo = (valorMs: number) => {
    const esc = escenarioRef.current
    if (!esc || !mapoListo) return
    cancelAnimationFrame(rafRef.current)
    setCorriendo(false)
    inicializarEstado(esc)
    const duracion = esc.muestras.at(-1)?.t ?? 0
    const t = Math.max(0, Math.min(duracion, Number.isFinite(valorMs) ? valorMs : 0))
    tiempoSimRef.current = t
    procesarHastaTiempo(t)
    if (sliderRef.current) sliderRef.current.value = String(Math.round(t))
    if (tiempoRef.current) tiempoRef.current.textContent = formatMs(t)
  }

  const alternarReproduccion = () => {
    const esc = escenarioRef.current
    if (!esc) return
    const duracion = esc.muestras.at(-1)?.t ?? 0
    if (!corriendo && tiempoSimRef.current >= duracion) irATiempo(0)
    setCorriendo(c => !c)
  }

  return (
    <main className="fixed inset-0 flex h-full w-full flex-col overflow-hidden bg-slate-950 text-white md:flex-row">
      <div className="relative min-h-[46vh] flex-1">
        <div
          ref={contenedorRef}
          className="absolute inset-0 z-0"
          style={{
            backgroundColor: '#020617',
            backgroundImage:
              'linear-gradient(rgba(148,163,184,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.08) 1px, transparent 1px)',
            backgroundSize: '32px 32px',
          }}
        />
        <header ref={cabeceraRef} className="absolute left-3 right-3 top-3 z-20 flex flex-wrap items-start justify-between gap-2">
          <div className="rounded-2xl border border-white/10 bg-slate-950/95 px-4 py-2.5 shadow-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-sm font-black tracking-wide">Laboratorio de llegada y ETA</h1>
              <span className="rounded border border-amber-400/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-200">
                Escenario sintético
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Detector y estimador 9A · sin Supabase, OSRM ni tracking productivo · no confirma entregas automáticamente
            </p>
          </div>
          <Link
            href="/maptest"
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/95 px-3 py-2 text-xs font-bold text-slate-300 shadow-xl hover:text-white"
          >
            <ArrowLeft size={14} /> En vivo
          </Link>
        </header>

        <div className="absolute bottom-4 left-3 z-20 hidden max-w-[380px] flex-wrap gap-1.5 rounded-xl border border-white/10 bg-slate-950/90 p-2 shadow-xl sm:flex">
          {RADIOS.map(item => (
            <span key={item.clave} className="flex items-center gap-1.5 rounded-lg bg-white/[0.04] px-2 py-1 text-[10px] text-slate-300">
              <span className="h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: item.color }} />
              {item.etiqueta}
            </span>
          ))}
        </div>
      </div>

      <aside className="z-10 max-h-[54vh] overflow-y-auto border-t border-white/10 bg-slate-950/95 p-3.5 text-xs md:max-h-none md:w-[410px] md:border-l md:border-t-0">
        <div className="space-y-3">
          <section className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              <Route size={12} /> Escenario reproducible
            </div>
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">Escenario</span>
              <select
                value={escenarioId}
                onChange={e => {
                  setCorriendo(false)
                  setEscenarioId(e.target.value as EscenarioLlegadaId)
                }}
                className="w-full rounded-lg border border-white/10 bg-slate-950 px-2 py-1.5 text-[11px] text-slate-100"
              >
                {ESCENARIOS_LLEGADA.map(item => (
                  <option key={item.id} value={item.id}>{item.nombre}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">Cadencia de muestras</span>
              <select
                value={escenario.intervaloMs}
                disabled={escenario.intervaloMs === 45000}
                onChange={e => {
                  setCorriendo(false)
                  setCadenciaMs(Number(e.target.value) as CadenciaLlegadaMs)
                }}
                className="w-full rounded-lg border border-white/10 bg-slate-950 px-2 py-1.5 text-[11px] text-slate-100"
              >
                {escenario.intervaloMs === 45000 && <option value={45000}>45 s</option>}
                {CADENCIAS_LLEGADA_MS.map(ms => (
                  <option key={ms} value={ms}>{(ms / 1000).toLocaleString('es-AR')} s</option>
                ))}
              </select>
              {escenario.intervaloMs !== cadenciaMs && (
                <span className="mt-1 block text-[10px] text-amber-300">
                  Este escenario usa cadencia fija de {formatMs(escenario.intervaloMs)} (latidos estacionarios).
                </span>
              )}
            </label>
            <p className="text-[10px] leading-relaxed text-slate-400">{escenario.descripcion}</p>
            <p className="text-[10px] leading-relaxed text-amber-200/90">{escenario.verdad.nota}</p>
          </section>

          <section className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-sky-300">
                <Compass size={12} /> Tiempo sintético
              </div>
              <span className="flex items-center gap-1 text-[10px] text-slate-400">
                <span ref={tiempoRef} className="font-mono font-bold text-sky-300">0.0 s</span>
                <span>/ {formatMs(escenario.muestras.at(-1)?.t ?? 0)}</span>
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={alternarReproduccion}
                className={'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-bold ' +
                  (corriendo ? 'bg-amber-500/20 text-amber-200' : 'bg-emerald-600 text-white')}
              >
                {corriendo ? <Pause size={13} /> : <Play size={13} />}
                {corriendo ? 'Pausar' : 'Reproducir'}
              </button>
              <button
                type="button"
                onClick={() => irATiempo(0)}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-[11px] font-bold text-slate-300"
              >
                <RefreshCw size={13} /> Reiniciar
              </button>
              <select
                aria-label="Velocidad de reproducción"
                value={velocidad}
                onChange={e => setVelocidad(Number(e.target.value))}
                className="rounded-lg border border-white/10 bg-slate-950 px-2 py-1.5 text-[11px] text-slate-100"
              >
                {VELOCIDADES.map(v => <option key={v} value={v}>{v}×</option>)}
              </select>
            </div>
            <input
              ref={sliderRef}
              type="range"
              min={0}
              max={Math.max(1, escenario.muestras.at(-1)?.t ?? 0)}
              step={250}
              defaultValue={0}
              onChange={e => irATiempo(Number(e.target.value))}
              aria-label="Tiempo de la simulación de llegada"
              className="w-full accent-emerald-500"
            />
            <p className="text-[10px] text-slate-500">
              Reproducción imperativa con Leaflet; las métricas se actualizan por DOM, sin renders React por cuadro.
            </p>
          </section>

          <TarjetasSeguimientoCliente
            ref={tarjetasRef}
            titulo="Comparación experimental sobre el escenario sintético seleccionado"
            descripcion="Actual, política combinada causal y presentación conservadora. La tarjeta no confirma entregas por GPS."
          />

          <section ref={metricasRef} className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
            <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
              <Activity size={12} /> Métricas en tiempo real
            </div>
            <Metrica etiqueta="Estado de aproximación" clave="estadoAproximacion" valorInicial="sin-datos" />
            <Metrica etiqueta="ETA de entrada" clave="etaEntrada" />
            <Metrica etiqueta="ETA de confirmación" clave="etaConfirmacion" />
            <Metrica etiqueta="Rango estimado" clave="rango" />
            <Metrica etiqueta="Confianza" clave="confianza" />
            <Metrica etiqueta="Distancia restante" clave="distancia" />
            <Metrica etiqueta="Velocidad estimada" clave="velocidad" />
            <Metrica etiqueta="Permanencia acumulada" clave="permanencia" valorInicial="0.0 s" />
            <Metrica etiqueta="Muestras válidas" clave="muestras" valorInicial="0 válidas · 0 descartadas · 0 en zona" />
            <Metrica etiqueta="Motivo de descarte" clave="motivoDescarte" valorInicial="—" />
            <Metrica etiqueta="Fuente de distancia" clave="fuenteDistancia" valorInicial="sin-datos" />
            <Metrica etiqueta="Fuente de velocidad" clave="fuenteVelocidad" valorInicial="referencia" />
            <Metrica etiqueta="Confirmación física / anticipada" clave="confirmacionFisica" valorInicial="—" />
            <Metrica etiqueta="Evento" clave="evento" valorInicial="Sin eventos" />
          </section>

          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
            <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <Target size={12} /> Radios del detector
            </div>
            <div className="space-y-1">
              {RADIOS.map(item => (
                <div key={item.clave} className="flex items-center gap-2 text-[10px] text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: item.color }} />
                  <span>{item.etiqueta}</span>
                </div>
              ))}
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
              Radios experimentales: entrada 90 m, confirmación de centro 60 m, zona ampliada 150 m y salida 180 m.
              No se recalibran las referencias del banco para mejorar métricas.
            </p>
          </section>

          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 text-[10px] leading-relaxed text-slate-500">
            <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <Gauge size={12} /> Límites del laboratorio
            </div>
            <p>
              Datos y coordenadas completamente sintéticos. No consulta Supabase, OSRM, Realtime ni tracking público.
              La llegada es informativa y nunca marca un pedido como entregado. El perfil GPS 0.80 no se activa desde aquí.
            </p>
            <p className="mt-1">
              Historial real sin destinos verificables: ETA N/D. No se usa el último GPS como destino ni se calibra contra entregado_at.
            </p>
          </section>
        </div>
      </aside>
    </main>
  )
}
