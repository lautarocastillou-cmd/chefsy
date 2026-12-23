'use client'

import 'leaflet/dist/leaflet.css'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Eye, EyeOff, MapPin, Route, Users } from 'lucide-react'
import {
  agruparPolilineasUnicas,
  construirGeometriaComunCadete,
  proyectarItinerarioPublico,
  type ParadaPedidoFlota,
  type PuntoFlota,
} from '@/lib/geometria-flota'

const LAT = -28.4628
const LNG = -65.7785
const p = (norte: number, este = 0): PuntoFlota => [
  LAT + norte / 111_320,
  LNG + este / (111_320 * Math.cos(LAT * Math.PI / 180)),
]

type CadeteFixture = {
  id: string
  origen: PuntoFlota
  pedidos: ParadaPedidoFlota[]
}

// Fixtures sintéticos: no provienen de Supabase, dataset histórico ni OSRM.
const CADETES_SINTETICOS: CadeteFixture[] = [
  {
    id: 'cad-alfa',
    origen: p(0, 0),
    pedidos: [
      { pedidoId: 'sintetico-alfa-1', punto: p(220, 30), estado: 'pendiente' },
      { pedidoId: 'sintetico-alfa-2', punto: p(420, -80), estado: 'pendiente' },
    ],
  },
  {
    id: 'cad-beta',
    origen: p(0, 0),
    pedidos: [
      { pedidoId: 'sintetico-beta-1', punto: p(420, -80), estado: 'pendiente' },
      { pedidoId: 'sintetico-beta-2', punto: p(220, 30), estado: 'pendiente' },
    ],
  },
  {
    id: 'cad-gamma',
    origen: p(-120, -120),
    pedidos: [
      { pedidoId: 'sintetico-gamma-1', punto: p(160, 220), estado: 'en-curso' },
      { pedidoId: 'sintetico-gamma-2', punto: p(80, 40), estado: 'entregado' },
    ],
  },
]

const COLORES = ['#10b981', '#38bdf8', '#f59e0b', '#f472b6']

export default function EscenarioFlotaExperimental() {
  const [vista, setVista] = useState<'interna' | 'publica'>('interna')
  const [cadeteFocoId, setCadeteFocoId] = useState('cad-alfa')
  const [pedidoEnfocadoId, setPedidoEnfocadoId] = useState<string>('sintetico-alfa-1')
  const [pedidoPublicoId, setPedidoPublicoId] = useState('sintetico-alfa-1')
  const contenedorRef = useRef<HTMLDivElement>(null)
  const mapaRef = useRef<any>(null)
  const capaRutasRef = useRef<any>(null)
  const capaParadasRef = useRef<any>(null)
  const [mapoListo, setMapoListo] = useState(false)

  const pedidosPublicos = useMemo(
    () => CADETES_SINTETICOS.flatMap(c => c.pedidos
      .filter(ped => ped.estado !== 'entregado' && ped.estado !== 'cancelado')
      .map(ped => ({ pedidoId: ped.pedidoId, cadeteId: c.id }))),
    [],
  )
  const pedidosFoco = useMemo(() => {
    const cadete = CADETES_SINTETICOS.find(c => c.id === cadeteFocoId)
    return cadete?.pedidos.filter(ped => ped.estado !== 'entregado' && ped.estado !== 'cancelado') ?? []
  }, [cadeteFocoId])

  const geometrias = useMemo(
    () => CADETES_SINTETICOS.map(cadete => construirGeometriaComunCadete({
      id: cadete.id,
      origen: cadete.origen,
      pedidoEnfocadoId: cadete.id === cadeteFocoId ? pedidoEnfocadoId : null,
    }, cadete.pedidos)),
    [cadeteFocoId, pedidoEnfocadoId],
  )
  const capas = useMemo(() => agruparPolilineasUnicas(geometrias), [geometrias])
  const proyeccionPublica = useMemo(() => {
    const cadete = geometrias.find(g => g.paradas.some(par => par.pedidoId === pedidoPublicoId))
    return cadete ? proyectarItinerarioPublico(cadete, pedidoPublicoId) : null
  }, [geometrias, pedidoPublicoId])

  useEffect(() => {
    if (!contenedorRef.current || mapaRef.current) return
    const L: typeof import('leaflet') = require('leaflet')
    const mapa = L.map(contenedorRef.current, {
      preferCanvas: true, center: [LAT, LNG], zoom: 14, zoomControl: false, attributionControl: false,
    })
    L.control.zoom({ position: 'bottomright' }).addTo(mapa)
    capaRutasRef.current = L.layerGroup().addTo(mapa)
    capaParadasRef.current = L.layerGroup().addTo(mapa)
    mapaRef.current = mapa
    setMapoListo(true)
    const alRedimensionar = () => mapa.invalidateSize()
    window.addEventListener('resize', alRedimensionar)
    return () => {
      window.removeEventListener('resize', alRedimensionar)
      mapa.remove()
      mapaRef.current = null
      capaRutasRef.current = null
      capaParadasRef.current = null
      setMapoListo(false)
    }
  }, [])

  useEffect(() => {
    const mapa = mapaRef.current
    const grupoRutas = capaRutasRef.current
    const grupoParadas = capaParadasRef.current
    if (!mapa || !grupoRutas || !grupoParadas) return
    const L: typeof import('leaflet') = require('leaflet')
    const par = (q: PuntoFlota): [number, number] => [q[0], q[1]]
    grupoRutas.clearLayers()
    grupoParadas.clearLayers()
    const limites = L.latLngBounds([])
    if (vista === 'publica') {
      if (proyeccionPublica) {
        L.circleMarker(par(proyeccionPublica.destino), {
          radius: 9, color: '#ffffff', weight: 2, fillColor: '#10b981', fillOpacity: 1,
        }).addTo(grupoParadas).bindTooltip('Destino del pedido consultado', { permanent: false })
        limites.extend(par(proyeccionPublica.destino))
        mapa.setView(par(proyeccionPublica.destino), 14)
      }
      return
    }
    capas.forEach((capa, indice) => {
      const puntos = (capa.origen ? [capa.origen, ...capa.geometria.map(ped => ped.punto)] : capa.geometria.map(ped => ped.punto)).map(par)
      if (puntos.length >= 2) {
        L.polyline(puntos, {
          color: COLORES[indice % COLORES.length], weight: 4, opacity: 0.75,
          lineCap: 'round', lineJoin: 'round', interactive: false,
        }).addTo(grupoRutas)
        puntos.forEach(pt => limites.extend(pt))
      }
    })
    for (const geometria of geometrias) {
      const parada = geometria.paradas.find(par => par.pedidoId === geometria.pedidoFocoId)
      if (!parada) continue
      const indice = geometrias.indexOf(geometria)
      L.circleMarker(par(parada.punto), {
        radius: 8, color: '#ffffff', weight: 2,
        fillColor: COLORES[indice % COLORES.length], fillOpacity: 1,
      }).addTo(grupoParadas).bindTooltip('Próxima parada o pedido enfocado', { permanent: false })
      limites.extend(par(parada.punto))
    }
    if (limites.isValid()) mapa.fitBounds(limites, { padding: [24, 24], maxZoom: 16, animate: false })
  }, [mapoListo, vista, capas, geometrias, proyeccionPublica])

  const cambiarCadete = (id: string) => {
    setCadeteFocoId(id)
    const cadete = CADETES_SINTETICOS.find(c => c.id === id)
    const primero = cadete?.pedidos.find(ped => ped.estado !== 'entregado' && ped.estado !== 'cancelado')
    setPedidoEnfocadoId(primero?.pedidoId ?? '')
  }

  return (
    <main className="fixed inset-0 flex h-full w-full flex-col overflow-hidden bg-slate-950 text-white md:flex-row">
      <div className="relative flex-1">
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
        <header className="absolute left-3 right-3 top-3 z-20 flex flex-wrap items-center justify-between gap-2">
          <div className="rounded-2xl border border-white/10 bg-slate-950/95 px-4 py-2.5 shadow-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-sm font-black tracking-wide">Flota experimental · múltiples pedidos</h1>
              <span className="rounded border border-amber-400/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-200">
                Fixture sintético
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Geometría común por cadete · sin OSRM ni Supabase · no representa recorridos históricos reales
            </p>
          </div>
          <Link
            href="/maptest"
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/95 px-3 py-2 text-xs font-bold text-slate-300 shadow-xl hover:text-white"
          >
            <ArrowLeft size={14} /> En vivo
          </Link>
        </header>

        <div className="absolute left-3 top-24 z-20 flex gap-2">
          <button
            type="button"
            onClick={() => setVista('interna')}
            className={'flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[11px] font-bold shadow-xl ' +
              (vista === 'interna'
                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                : 'border-white/10 bg-slate-950/95 text-slate-300')}
          >
            <Users size={13} /> Vista interna
          </button>
          <button
            type="button"
            onClick={() => setVista('publica')}
            className={'flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[11px] font-bold shadow-xl ' +
              (vista === 'publica'
                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                : 'border-white/10 bg-slate-950/95 text-slate-300')}
          >
            {vista === 'publica' ? <EyeOff size={13} /> : <Eye size={13} />} Proyección pública
          </button>
        </div>
      </div>

      <aside className="z-10 max-h-[46vh] overflow-y-auto border-t border-white/10 bg-slate-950/95 p-3.5 text-xs md:max-h-none md:w-[400px] md:border-l md:border-t-0">
        <div className="space-y-3">
          {vista === 'interna' ? (
            <>
              <section className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  <Route size={12} /> Geometría común y foco
                </div>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">Cadete</span>
                  <select
                    value={cadeteFocoId}
                    onChange={e => cambiarCadete(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-slate-950 px-2 py-1.5 text-[11px] text-slate-100"
                  >
                    {CADETES_SINTETICOS.map(c => <option key={c.id} value={c.id}>{c.id}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">Pedido enfocado</span>
                  <select
                    value={pedidoEnfocadoId}
                    onChange={e => setPedidoEnfocadoId(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-slate-950 px-2 py-1.5 text-[11px] text-slate-100"
                  >
                    {pedidosFoco.map(ped => <option key={ped.pedidoId} value={ped.pedidoId}>{ped.pedidoId}</option>)}
                  </select>
                </label>
                <p className="text-[10px] leading-relaxed text-slate-500">
                  Una línea principal por cadete. Trazados idénticos se agrupan para no superponer polilíneas.
                  Sólo se destaca la próxima parada o el pedido enfocado.
                </p>
              </section>

              <section className="space-y-1 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  <MapPin size={12} /> Cadetes y secuencia sintética
                </div>
                {geometrias.map(geometria => {
                  const capaCompartida = capas.find(c => c.cadetes.includes(geometria.cadeteId))
                  return (
                    <div key={geometria.cadeteId} className="border-t border-white/5 py-1.5 first:border-t-0 first:pt-0">
                      <p className="font-mono font-bold text-slate-200">{geometria.cadeteId}</p>
                      <p className="text-[10px] text-slate-400">
                        Orden: {geometria.paradas.map(p => p.pedidoId).join(' → ') || '—'}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        Próxima: {geometria.proximaParadaId ?? '—'} · Foco: {geometria.pedidoFocoId ?? '—'}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {capaCompartida && capaCompartida.cadetes.length > 1
                          ? 'Polilínea compartida con ' + capaCompartida.cadetes.filter(id => id !== geometria.cadeteId).join(', ')
                          : 'Polilínea principal única'}
                      </p>
                    </div>
                  )
                })}
                <p className="pt-1 text-[10px] text-slate-500">
                  {geometrias.length} cadetes · {capas.length} líneas principales visibles · sin superposición de trazados idénticos.
                </p>
              </section>

              <section className="rounded-xl border border-amber-400/20 bg-amber-500/5 p-2.5 text-[10px] leading-relaxed text-amber-200/90">
                Fixtures sintéticos claramente identificados. El dataset histórico real no contiene todas las paradas
                intermedias, por eso aquí no se representan como conocidas. Este escenario no consulta OSRM,
                Supabase ni servicios externos.
              </section>
            </>
          ) : (
            <>
              <section className="space-y-2 rounded-xl border border-emerald-400/20 bg-emerald-500/5 p-2.5">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  <Eye size={12} /> Proyección pública aislada
                </div>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">Pedido consultado</span>
                  <select
                    value={pedidoPublicoId}
                    onChange={e => setPedidoPublicoId(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-slate-950 px-2 py-1.5 text-[11px] text-slate-100"
                  >
                    {pedidosPublicos.map(ped => (
                      <option key={ped.pedidoId} value={ped.pedidoId}>{ped.pedidoId}</option>
                    ))}
                  </select>
                </label>
                {proyeccionPublica ? (
                  <div className="space-y-1 text-[10px] text-slate-300">
                    <p><span className="text-slate-500">Pedido:</span> {proyeccionPublica.pedidoId}</p>
                    <p><span className="text-slate-500">Próxima parada:</span> {proyeccionPublica.esProximaParada ? 'sí' : 'no'}</p>
                    <p><span className="text-slate-500">Otros pedidos ocultos:</span> {proyeccionPublica.pedidosOcultos}</p>
                    <p className="text-slate-500">
                      La proyección devuelve sólo el destino del pedido consultado; no incluye IDs, paradas ni
                      coordenadas de otros clientes. El mapa público muestra únicamente ese destino.
                    </p>
                  </div>
                ) : (
                  <p className="text-[10px] text-rose-300">Sin destino público para el pedido seleccionado.</p>
                )}
              </section>
              <section className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 text-[10px] leading-relaxed text-slate-500">
                Al cambiar a proyección pública se retiran las líneas internas y las paradas del resto de los pedidos.
                Este comportamiento es experimental; los mapas públicos productivos todavía no fueron modificados.
              </section>
            </>
          )}
        </div>
      </aside>
    </main>
  )
}
