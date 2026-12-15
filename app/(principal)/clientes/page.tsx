'use client'

import { type CambioAgenda, normalizarTelefonoArgentino, problemaNombre, problemaTelefono } from "@/lib/motor-clientes"
import React, { useState } from 'react'
import { formatearPrecio } from '@/lib/utils'
import AdministradorCuentasClientes from '@/components/clientes/AdministradorCuentasClientes'
import ModalFusionClientes from '@/components/clientes/ModalFusionClientes'
import {
  Search,
  MapPin,
  ShoppingBag,
  MessageCircle,
  Calendar,
  X,
  User,
  ChevronRight,
  Star,
  ArrowUpDown,
  ExternalLink,
  Send,
  Flame,
  Gift,
  Clock,
  GitMerge
} from 'lucide-react'
import { useAgendaClientes, ClienteAgrupado } from '@/hooks/useAgendaClientes'

// Componente para renderizar direcciones o badges de GPS limpios
function DireccionBadge({ direccion }: { direccion: string }) {
  if (!direccion) return <span className="text-slate-400 italic text-[11px]">Sin dirección</span>

  const esLink = direccion.startsWith('http://') || 
                 direccion.startsWith('https://') || 
                 direccion.includes('maps.google') || 
                 direccion.includes('goo.gl') || 
                 direccion.includes('maps.app.goo.gl')

  if (esLink) {
    return (
      <a
        href={direccion}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="inline-flex items-center gap-1.5 text-chefsy-700 dark:text-chefsy-300 bg-chefsy-50 dark:bg-chefsy-900/50 border border-chefsy-200/80 dark:border-chefsy-800/60 px-2.5 py-1 rounded-lg font-bold text-[11px] hover:bg-chefsy-100 dark:hover:bg-chefsy-900/60 transition-all shadow-xs group shrink-0"
        title="Abrir en Google Maps"
      >
        <MapPin size={12} className="text-chefsy-600 dark:text-chefsy-400 shrink-0" />
        <span>Ubicación GPS (Ver Mapa)</span>
        <ExternalLink size={11} className="opacity-60 group-hover:opacity-100 transition-opacity" />
      </a>
    )
  }

  if (direccion === 'Retiro / Consumo Local') {
    return (
      <span className="text-slate-400 dark:text-slate-500 italic text-[11px]">
        {direccion}
      </span>
    )
  }

  return (
    <span className="truncate block font-medium text-slate-700 dark:text-slate-300 text-xs" title={direccion}>
      {direccion}
    </span>
  )
}

export default function PaginaAgendaClientes() {
  const {
    calidad, setCalidad, conteos, pendientes,
    cargando,
    error,
    busqueda,
    setBusqueda,
    segmentoActivo,
    setSegmentoActivo,
    criterioOrden,
    setCriterioOrden,
    clienteSeleccionado,
    setClienteSeleccionado,
    clientesFiltrados,
    metricas,
    gruposDuplicados,
    totalOmitidos,
    omitirGrupo,
    restablecerOmitidos,
    aplicarCambio
  } = useAgendaClientes()

  const [pestaña, setPestaña] = useState<'agenda' | 'cuentas'>('agenda')
  const [modalFusionAbierto, setModalFusionAbierto] = useState(false)

  const [limite, setLimite] = useState(40)
  const [caso, setCaso] = useState('')
  const filtrosCalidad = ([['agenda','Completas'],['revisar','Para revisar'],['nombre','Nombre dudoso'],['telefono','Teléfono dudoso o ausente'],['duplicados','Posibles duplicados'],['todos','Todas']] as const)
  const visibles = clientesFiltrados.slice(0, limite)
  const estado = (c: ClienteAgrupado) => {
    const alertas = [c.alertaNombre, c.alertaTelefono, pendientes.has(c.pedidosHistoricos[0].id) && 'Comparar'].filter(Boolean)
    return alertas.length ? <p className="mt-1 text-xs font-semibold text-amber-800 dark:text-amber-300">{alertas.join(' · ')}</p> : null
  }

  // Enviar mensaje de WhatsApp con plantillas estratégicas
  const enviarWhatsAppPlantilla = (cliente: ClienteAgrupado, tipo: 'saludo' | 'vip' | 'rescate' | 'favorito') => {
    if (!cliente) return
    if (cliente.alertaTelefono || cliente.alertaNombre) return
    const tel = '549' + normalizarTelefonoArgentino(cliente.telefono)
    const nombre = (cliente.nombre || 'amigo').split(' ')[0]
    
    let mensaje = `Hola ${nombre}, te saludamos de Chefsy.`

    if (tipo === 'vip') {
      mensaje = `¡Hola ${nombre}! Sos uno de los clientes más fieles de Chefsy. ¡Queremos premiarte con un beneficio exclusivo para tu próximo pedido!`
    } else if (tipo === 'rescate') {
      mensaje = `¡Hola ${nombre}! Hace días que no sabemos de vos en Chefsy. ¡Hoy te regalamos el costo de envío con tu cena! Pedí por la app cuando gustes.`
    } else if (tipo === 'favorito' && cliente.platoFavorito && cliente.platoFavorito !== 'Sin registros') {
      mensaje = `¡Hola ${nombre}! Vimos que tu plato favorito en Chefsy es *${cliente.platoFavorito}*. ¡Hoy tenemos una promo especial en cocina para vos!`
    }

    window.open(`https://wa.me/${tel}?text=${encodeURIComponent(mensaje)}`, '_blank')
  }

  const toggleOrden = (campo: 'pedidos' | 'gasto' | 'ticket' | 'reciente' | 'nombre') => {
    if (campo === 'pedidos') {
      setCriterioOrden(prev => prev === 'pedidos_desc' ? 'gasto_desc' : 'pedidos_desc')
    } else if (campo === 'gasto') {
      setCriterioOrden(prev => prev === 'gasto_desc' ? 'pedidos_desc' : 'gasto_desc')
    } else if (campo === 'ticket') {
      setCriterioOrden(prev => prev === 'ticket_desc' ? 'gasto_desc' : 'ticket_desc')
    } else if (campo === 'reciente') {
      setCriterioOrden(prev => prev === 'reciente_desc' ? 'pedidos_desc' : 'reciente_desc')
    } else if (campo === 'nombre') {
      setCriterioOrden(prev => prev === 'nombre_asc' ? 'pedidos_desc' : 'nombre_asc')
    }
  }

  return (
    <div className="space-y-6 max-w-6xl pb-10">
      
      <header className="rounded-3xl bg-chefsy-700 text-white p-4 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="chefsy-titulo text-2xl sm:text-4xl tracking-wide">Clientes</h1>
            <p className="hidden sm:block mt-2 text-sm text-white/80">Historial de compras y calidad de los datos</p>
          </div>
          <nav className="flex gap-1 rounded-xl bg-black/20 p-1">
            {(['agenda','cuentas'] as const).map(t => <button key={t} aria-pressed={pestaña === t} onClick={() => setPestaña(t)}
              className={`rounded-lg px-2 sm:px-4 py-2.5 text-xs sm:text-sm font-bold ${pestaña === t ? 'bg-[var(--chefsy-crema)] text-chefsy-800' : 'hover:bg-white/10'}`}>
              {t === 'agenda' ? 'Agenda' : 'Cuentas'}
            </button>)}
          </nav>
        </div>
        {pestaña === 'agenda' && !cargando && !error && <div className="mt-3 sm:mt-6 grid grid-cols-2 gap-3 border-t border-white/20 pt-3 sm:pt-5 sm:grid-cols-4">
          {[
            ['Datos completos', conteos.agenda, 'Fichas con nombre y teléfono'],
            ['Para revisar', conteos.revisar, 'Fuera de las métricas'],
            ['Más pedidos', metricas.clienteEstrella, metricas.maxPedidos + ' compras'],
            ['Mayor consumo', metricas.clienteTopSpender, formatearPrecio(metricas.maxGasto)],
          ].map(([titulo,valor,detalle]) => <div key={titulo} className={typeof valor === 'number' ? 'min-w-0' : 'hidden min-w-0 sm:block'}>
            <p className="text-xs font-semibold text-white/75">{titulo}</p>
            <p className="my-1 truncate text-xl font-extrabold" title={String(valor)}>{valor}</p>
            <p className="hidden sm:block text-xs text-white/75">{detalle}</p>
          </div>)}
        </div>}
      </header>

      {pestaña === 'cuentas' ? (
        <AdministradorCuentasClientes />
      ) : cargando ? (
        <div className="flex flex-col items-center justify-center min-h-[400px] gap-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800">
          <div className="w-8 h-8 border-4 border-chefsy-300 border-t-chefsy rounded-full animate-spin" />
          <p className="text-sm text-gray-500 dark:text-slate-400 font-medium">Cargando agenda de clientes...</p>
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center min-h-[400px] gap-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800">
          <p className="text-red-500 font-bold text-lg">Ocurrió un error</p>
          <p className="text-sm text-gray-500">{error}</p>
        </div>
      ) : (
        <div className="space-y-6">

          <section className="space-y-4 rounded-2xl border border-chefsy-100 bg-white p-4 dark:bg-slate-900 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold text-chefsy-800 dark:text-white">Revisión de fichas</h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">Hasta 2.000 pedidos recientes. Se excluyen pruebas y cancelaciones.</p>
              </div>
              <button onClick={() => {setCaso(''); setModalFusionAbierto(true)}} className="inline-flex w-full sm:w-auto justify-center items-center gap-2 rounded-xl bg-[var(--chefsy-cheddar)] px-4 py-3 text-sm font-bold text-chefsy-900 hover:brightness-105">
                <GitMerge size={16}/> Comparar duplicados · {gruposDuplicados.length}
              </button>
            </div>
            <select aria-label="Calidad de las fichas" className="w-full rounded-xl bg-chefsy-50 p-3 text-sm font-semibold text-chefsy-800 sm:hidden" value={calidad} onChange={e=>{setCalidad(e.target.value as typeof calidad);setLimite(40)}}>
              {filtrosCalidad.map(([id,label]) => <option key={id} value={id}>{label} ({conteos[id]})</option>)}
            </select>
            <div className="hidden sm:flex flex-wrap gap-2">
              {filtrosCalidad.map(([id,label]) =>
                <button key={id} aria-pressed={calidad === id} onClick={() => {setCalidad(id);setLimite(40)}}
                  className={`rounded-xl px-3 py-2.5 text-xs font-bold ${calidad === id ? 'bg-chefsy-600 text-white' : 'bg-chefsy-50 text-chefsy-800 hover:bg-chefsy-100 dark:bg-slate-800 dark:text-white'}`}>
                  {label} <span className="ml-1 tabular-nums">{conteos[id]}</span>
                </button>)}
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="flex min-w-0 basis-full sm:basis-60 grow items-center gap-2 rounded-xl border border-slate-300 px-3 focus-within:ring-2 focus-within:ring-chefsy dark:border-slate-600">
                <Search size={17}/><input type="search" aria-label="Buscar en las fichas filtradas" placeholder="Nombre, teléfono o dirección" value={busqueda} onChange={e => {setBusqueda(e.target.value);setLimite(40)}} className="min-w-0 w-full bg-transparent py-3 text-sm outline-none"/>
              </label>
              <select aria-label="Segmento" className="min-w-0 flex-1 sm:flex-none rounded-xl bg-slate-100 p-3 text-sm dark:bg-slate-800" value={segmentoActivo} onChange={e=>setSegmentoActivo(e.target.value as typeof segmentoActivo)}>
                <option value="todos">Segmentos</option><option value="vip">VIP · 5 o más compras</option><option value="en_riesgo">Inactivos · 25 días o más</option><option value="nuevos">Nuevos · últimos 30 días</option><option value="top_ticket">Ticket desde $18.000</option>
              </select>
              <select aria-label="Ordenar" className="min-w-0 flex-1 sm:flex-none rounded-xl bg-slate-100 p-3 text-sm dark:bg-slate-800" value={criterioOrden} onChange={e=>setCriterioOrden(e.target.value as typeof criterioOrden)}>
                <option value="pedidos_desc">Más pedidos</option><option value="gasto_desc">Mayor gasto</option><option value="ticket_desc">Mayor ticket</option><option value="reciente_desc">Más recientes</option><option value="nombre_asc">Nombre A–Z</option>
              </select>
            </div>
            <div className="flex justify-between text-xs font-semibold">
              <span>{visibles.length} de {clientesFiltrados.length} fichas</span>
              <button className="text-chefsy-600 underline dark:text-chefsy-200" onClick={()=>{setCalidad('todos');setSegmentoActivo('todos');setBusqueda('');setLimite(40)}}>Limpiar filtros</button>
            </div>
          </section>

          {/* Tabla e interfaz responsiva */}
          <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-sm rounded-2xl overflow-hidden transition-colors">
            
            {/* Vista Desktop (Tabla) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 text-[10px] font-bold text-slate-400 dark:text-slate-300 uppercase tracking-wider select-none">
                    <th onClick={() => toggleOrden('nombre')} className="px-5 py-3.5 cursor-pointer hover:text-slate-700 dark:hover:text-white transition-colors">
                      <div className="flex items-center gap-1.5">
                        <span>Cliente</span>
                        <ArrowUpDown size={12} className={criterioOrden === 'nombre_asc' ? 'text-chefsy' : 'text-slate-300'} />
                      </div>
                    </th>
                    <th className="px-5 py-3.5">Celular</th>
                    <th className="px-5 py-3.5">Dirección Frecuente</th>
                    <th onClick={() => toggleOrden('pedidos')} className="px-5 py-3.5 text-center cursor-pointer hover:text-slate-700 dark:hover:text-white transition-colors">
                      <div className="flex items-center justify-center gap-1.5">
                        <span>Pedidos</span>
                        <ArrowUpDown size={12} className={criterioOrden === 'pedidos_desc' ? 'text-chefsy' : 'text-slate-300'} />
                      </div>
                    </th>
                    <th onClick={() => toggleOrden('gasto')} className="px-5 py-3.5 cursor-pointer hover:text-slate-700 dark:hover:text-white transition-colors">
                      <div className="flex items-center gap-1.5">
                        <span>Consumo Total</span>
                        <ArrowUpDown size={12} className={criterioOrden === 'gasto_desc' ? 'text-chefsy' : 'text-slate-300'} />
                      </div>
                    </th>
                    <th onClick={() => toggleOrden('reciente')} className="px-5 py-3.5 cursor-pointer hover:text-slate-700 dark:hover:text-white transition-colors">
                      <div className="flex items-center gap-1.5">
                        <span>Último Pedido</span>
                        <ArrowUpDown size={12} className={criterioOrden === 'reciente_desc' ? 'text-chefsy' : 'text-slate-300'} />
                      </div>
                    </th>
                    <th className="px-5 py-3.5">Plato Favorito</th>
                    <th className="px-5 py-3.5 text-right">Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50 dark:divide-slate-800/30 text-xs">
                  {clientesFiltrados.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center py-12 text-slate-450 dark:text-slate-500">
                        <User size={36} className="mx-auto text-slate-300 dark:text-slate-650 mb-2" />
                        No se encontraron clientes para este segmento o criterio de búsqueda.
                      </td>
                    </tr>
                  ) : (
                    visibles.map((cliente) => (
                      <tr
                        key={cliente.clave}
                        className="hover:bg-slate-50/60 dark:hover:bg-slate-800/20 transition-colors group"
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center font-bold text-slate-600 dark:text-slate-300 shrink-0 text-xs">
                              {(cliente.nombre || 'C').toString().substring(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <button type="button" onClick={()=>setClienteSeleccionado(cliente)} className="font-bold text-chefsy-700 dark:text-chefsy-100 hover:underline truncate max-w-[150px]">{cliente.nombre}</button>
                                {cliente.esVip && (
                                  <span className="bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[9px] font-extrabold px-1.5 py-0.2 rounded-md">
                                    VIP
                                  </span>
                                )}
                                {cliente.enRiesgo && (
                                  <span className="bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300 text-[9px] font-extrabold px-1.5 py-0.2 rounded-md">
                                    Inactivo
                                  </span>
                                )}
                                {cliente.esNuevo && (
                                  <span className="bg-chefsy-100 text-chefsy-800 dark:bg-chefsy-900/60 dark:text-chefsy-300 text-[9px] font-extrabold px-1.5 py-0.2 rounded-md">
                                    Nuevo
                                  </span>
                                )}
                              </div>
                              {estado(cliente)}
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 font-mono font-medium text-slate-600 dark:text-slate-350">
                          {cliente.telefono}
                        </td>
                        <td className="px-5 py-3.5 max-w-[220px]">
                          <DireccionBadge direccion={cliente.direccionMasReciente} />
                        </td>
                        <td className="px-5 py-3.5 text-center font-bold text-slate-900 dark:text-slate-100">
                          {cliente.totalPedidos}
                        </td>
                        <td className="px-5 py-3.5 font-bold text-slate-900 dark:text-slate-50">
                          {formatearPrecio(cliente.totalGastado)}
                        </td>
                        <td className="px-5 py-3.5 text-slate-500 dark:text-slate-400 font-medium">
                          {cliente.diasDesdeUltimoPedido === 0 
                            ? <span className="text-chefsy-600 dark:text-chefsy-400 font-bold">Hoy</span>
                            : cliente.diasDesdeUltimoPedido === 1 
                            ? <span className="text-chefsy-600 dark:text-chefsy-400 font-bold">Ayer</span>
                            : cliente.diasDesdeUltimoPedido >= 25 
                            ? <span className="text-red-500 dark:text-red-400 font-bold">Hace {cliente.diasDesdeUltimoPedido} días</span>
                            : `Hace ${cliente.diasDesdeUltimoPedido} días`}
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="bg-chefsy-50 dark:bg-slate-800 text-chefsy-800 dark:text-chefsy-200 px-2.5 py-0.5 rounded-full text-[10px] font-bold inline-block truncate max-w-[140px]" title={cliente.platoFavorito}>
                            {cliente.platoFavorito}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            onClick={() => setClienteSeleccionado(cliente)}
                            className="p-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-500 dark:text-slate-300 hover:text-chefsy-800 dark:hover:text-chefsy-300 hover:bg-slate-100 dark:hover:bg-slate-700/80 transition-all font-semibold cursor-pointer"
                            title="Ver Historial y Campañas"
                          >
                            <ChevronRight size={15} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Vista Mobile (Tarjetas) */}
            <div className="md:hidden divide-y divide-slate-50 dark:divide-slate-800/40">
              {clientesFiltrados.length === 0 ? (
                <div className="text-center py-12 text-slate-450 dark:text-slate-500">
                  <User size={36} className="mx-auto text-slate-300 dark:text-slate-650 mb-2" />
                  No se encontraron clientes.
                </div>
              ) : (
                visibles.map((cliente) => (
                  <div
                    key={cliente.clave}
                    role="button" tabIndex={0}
                    onKeyDown={e=>{if(e.target===e.currentTarget && (e.key==='Enter'||e.key===' ')){e.preventDefault();setClienteSeleccionado(cliente)}}}
                    onClick={() => setClienteSeleccionado(cliente)}
                    className="p-4 flex items-center justify-between hover:bg-slate-50/50 dark:hover:bg-slate-800/10 active:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center font-bold text-slate-600 dark:text-slate-300 shrink-0">
                        {(cliente.nombre || 'C').toString().substring(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h4 className="font-bold text-slate-800 dark:text-slate-100 text-sm truncate">{cliente.nombre}</h4>
                          {cliente.esVip && (
                            <span className="bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[9px] font-extrabold px-1.5 py-0.2 rounded-md">
                              VIP
                            </span>
                          )}
                          {cliente.enRiesgo && (
                            <span className="bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300 text-[9px] font-extrabold px-1.5 py-0.2 rounded-md">
                              Inactivo
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">{cliente.telefono}</p>
                        {estado(cliente)}
                        <div className="flex gap-2 items-center mt-1.5 flex-wrap">
                          <span className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1.5 py-0.5 rounded text-[9px] font-bold">
                            {cliente.totalPedidos} ped.
                          </span>
                          <span className="text-[10px] font-black text-slate-800 dark:text-slate-100">
                            {formatearPrecio(cliente.totalGastado)}
                          </span>
                          <span className="text-[9px] text-slate-400 font-medium">
                            {cliente.diasDesdeUltimoPedido === 0 ? 'Hoy' : `Hace ${cliente.diasDesdeUltimoPedido}d`}
                          </span>
                        </div>
                        {cliente.direccionMasReciente && cliente.direccionMasReciente !== 'Retiro / Consumo Local' && (
                          <div className="mt-2 max-w-[240px]">
                            <DireccionBadge direccion={cliente.direccionMasReciente} />
                          </div>
                        )}
                      </div>
                    </div>
                    <ChevronRight size={18} className="text-slate-400 shrink-0 ml-2" />
                  </div>
                ))
              )}
            </div>
          </div>

          {visibles.length < clientesFiltrados.length && <button onClick={()=>setLimite(n=>n+40)} className="w-full rounded-xl bg-chefsy-600 p-3 text-sm font-bold text-white">Mostrar más fichas</button>}
          {/* Modal Lateral de Historial y Campañas de WhatsApp */}
          {clienteSeleccionado && (
            <div className="fixed inset-0 z-50 flex justify-end">
              {/* Backdrop */}
              <div
                className="fixed inset-0 bg-slate-950/80 transition-opacity will-change-opacity"
                onClick={() => setClienteSeleccionado(null)}
              />

              {/* Panel */}
              <div className="relative w-full max-w-md bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-200 border-l border-slate-100 dark:border-slate-800 text-slate-800 dark:text-slate-100 will-change-transform">
                {/* Cabecera del Panel */}
                <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between shrink-0 bg-slate-50 dark:bg-slate-800/40">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-chefsy text-white flex items-center justify-center font-bold">
                      {(clienteSeleccionado.nombre || 'C').toString().substring(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h3 className="font-bold text-base text-gray-800 dark:text-slate-100 leading-tight">
                          {clienteSeleccionado.nombre}
                        </h3>
                        {clienteSeleccionado.esVip && (
                          <span className="bg-amber-500 text-white text-[9px] font-extrabold px-1.5 py-0.2 rounded-md">
                            VIP
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-400 dark:text-slate-400 font-mono mt-0.5">
                        {clienteSeleccionado.telefono}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setClienteSeleccionado(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-850 transition-all focus:outline-none cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Cuerpo del Panel */}
                <div className="flex-1 overflow-y-auto p-5 space-y-6">

                  {estado(clienteSeleccionado)}
                  {pendientes.has(clienteSeleccionado.pedidosHistoricos[0].id) && <button className="w-full rounded-xl bg-[var(--chefsy-cheddar)] p-3 text-sm font-bold text-chefsy-900" onClick={()=>{
                    setCaso(clienteSeleccionado.pedidosHistoricos[0].id)
                    setClienteSeleccionado(null)
                    setModalFusionAbierto(true)
                  }}>Comparar esta ficha</button>}
                  <Correccion key={clienteSeleccionado.clave} cliente={clienteSeleccionado} alGuardar={aplicarCambio}/>
                  {/* Acciones Rápidas de WhatsApp / Campañas de Fidelización */}
                  {!clienteSeleccionado.alertaNombre && !clienteSeleccionado.alertaTelefono && <div className="space-y-2.5">
                    <h4 className="text-[10px] font-bold text-slate-400 dark:text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                      <MessageCircle size={13} className="text-chefsy-500" /> Plantillas de WhatsApp con 1 Clic
                    </h4>

                    <div className="grid grid-cols-1 gap-2">
                      <button
                        onClick={() => enviarWhatsAppPlantilla(clienteSeleccionado, 'saludo')}
                        className="w-full bg-chefsy-50 dark:bg-chefsy-900/20 hover:bg-chefsy-100/60 dark:hover:bg-chefsy-900/40 text-chefsy-800 dark:text-chefsy-300 border border-chefsy-200/60 dark:border-chefsy-900/60 p-2.5 rounded-xl font-bold text-xs flex items-center justify-between transition-all shadow-xs active:scale-98 cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <Send size={13} /> Saludo Estándar
                        </span>
                        <span className="text-[10px] opacity-75 font-normal">Hola {clienteSeleccionado.nombre.split(' ')[0]}...</span>
                      </button>

                      {clienteSeleccionado.platoFavorito && clienteSeleccionado.platoFavorito !== 'Sin registros' && (
                        <button
                          onClick={() => enviarWhatsAppPlantilla(clienteSeleccionado, 'favorito')}
                          className="w-full bg-amber-50 dark:bg-amber-950/20 hover:bg-amber-100/60 dark:hover:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/60 dark:border-amber-900/60 p-2.5 rounded-xl font-bold text-xs flex items-center justify-between transition-all shadow-xs active:scale-98 cursor-pointer"
                        >
                          <span className="flex items-center gap-2 truncate">
                            <Flame size={13} className="text-amber-600 shrink-0" /> Promo Plato Favorito
                          </span>
                          <span className="text-[10px] opacity-75 font-normal truncate max-w-[130px]">{clienteSeleccionado.platoFavorito}</span>
                        </button>
                      )}

                      {clienteSeleccionado.enRiesgo ? (
                        <button
                          onClick={() => enviarWhatsAppPlantilla(clienteSeleccionado, 'rescate')}
                          className="w-full bg-red-50 dark:bg-red-950/20 hover:bg-red-100/60 dark:hover:bg-red-950/40 text-red-800 dark:text-red-300 border border-red-200/60 dark:border-red-900/60 p-2.5 rounded-xl font-bold text-xs flex items-center justify-between transition-all shadow-xs active:scale-98 cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <Gift size={13} className="text-red-500" /> Rescate: Envío Gratis
                          </span>
                          <span className="text-[10px] opacity-75 font-normal">¡Te extrañamos!</span>
                        </button>
                      ) : clienteSeleccionado.esVip ? (
                        <button
                          onClick={() => enviarWhatsAppPlantilla(clienteSeleccionado, 'vip')}
                          className="w-full bg-chefsy-50 dark:bg-chefsy-900/20 hover:bg-chefsy-100/60 dark:hover:bg-chefsy-900/40 text-chefsy-800 dark:text-chefsy-300 border border-chefsy-200/60 dark:border-chefsy-900/60 p-2.5 rounded-xl font-bold text-xs flex items-center justify-between transition-all shadow-xs active:scale-98 cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <Star size={13} className="text-chefsy-500 fill-chefsy-500" /> Beneficio Exclusivo VIP
                          </span>
                          <span className="text-[10px] opacity-75 font-normal">Premio Fidelidad</span>
                        </button>
                      ) : null}
                    </div>
                  </div>}

                  {/* Ficha Resumen */}
                  <div className="bg-slate-50 dark:bg-slate-800/30 border border-slate-150 dark:border-slate-800 rounded-2xl p-4 space-y-3.5">
                    <h4 className="text-[10px] font-bold text-slate-400 dark:text-slate-400 uppercase tracking-widest border-b border-slate-200/60 dark:border-slate-800 pb-1.5">
                      Ficha del Cliente
                    </h4>
                    <div className="grid grid-cols-3 gap-3 text-xs">
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider block">Consumo</span>
                        <span className="font-extrabold text-slate-900 dark:text-slate-100 text-sm mt-0.5 block">{formatearPrecio(clienteSeleccionado.totalGastado)}</span>
                      </div>
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider block">Pedidos</span>
                        <span className="font-extrabold text-slate-900 dark:text-slate-100 text-sm mt-0.5 block">{clienteSeleccionado.totalPedidos}</span>
                      </div>
                      <div>
                        <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider block">Ticket Prom.</span>
                        <span className="font-extrabold text-slate-900 dark:text-slate-100 text-sm mt-0.5 block">{formatearPrecio(clienteSeleccionado.ticketPromedio)}</span>
                      </div>
                      <div className="col-span-3">
                        <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider block">Última Compra</span>
                        <span className="font-semibold text-slate-700 dark:text-slate-300 mt-1 block flex items-center gap-1.5">
                          <Clock size={12} className="text-slate-400 shrink-0" />
                          {clienteSeleccionado.fechaUltimoPedido} ({clienteSeleccionado.diasDesdeUltimoPedido === 0 ? 'Hoy' : `hace ${clienteSeleccionado.diasDesdeUltimoPedido} días`})
                        </span>
                      </div>
                      <div className="col-span-3">
                        <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider block mb-1">Dirección Frecuente</span>
                        <DireccionBadge direccion={clienteSeleccionado.direccionMasReciente} />
                      </div>
                      <div className="col-span-3">
                        <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider block">Plato Favorito</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200 mt-1 block flex items-center gap-1">
                          <ShoppingBag size={12} className="text-chefsy shrink-0" />
                          <span>{clienteSeleccionado.platoFavorito}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Historial de Compras */}
                  <div className="space-y-3">
                    <h4 className="text-[10px] font-bold text-slate-400 dark:text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                      <Calendar size={14} /> Historial de compras ({clienteSeleccionado.pedidosHistoricos.length})
                    </h4>
                    
                    <div className="space-y-2.5">
                      {clienteSeleccionado.pedidosHistoricos.map((ped) => {
                        const statusColors: Record<string, string> = {
                          nuevo: 'bg-chefsy-50 text-chefsy-700 border-chefsy-100 dark:bg-chefsy-900/20 dark:text-chefsy-300 dark:border-chefsy-900/60',
                          en_cocina: 'bg-chefsy-50 text-chefsy-700 border-chefsy-100 dark:bg-chefsy-900/20 dark:text-chefsy-300 dark:border-chefsy-900/60',
                          listo: 'bg-amber-50 text-amber-700 border-amber-100 dark:bg-amber-950/20 dark:text-amber-300 dark:border-amber-900/60',
                          en_camino: 'bg-chefsy-50 text-chefsy-700 border-chefsy-100 dark:bg-chefsy-900/20 dark:text-chefsy-300 dark:border-chefsy-900/60',
                          entregado: 'bg-green-50 text-green-700 border-green-100 dark:bg-green-950/20 dark:text-green-300 dark:border-green-900/60',
                          cancelado: 'bg-red-50 text-red-700 border-red-100 dark:bg-red-950/20 dark:text-red-300 dark:border-red-900/60',
                        }

                        const statusNombres: Record<string, string> = {
                          nuevo: 'Nuevo',
                          en_cocina: 'En Cocina',
                          listo: 'Listo',
                          en_camino: 'En Camino',
                          entregado: 'Entregado',
                          cancelado: 'Cancelado',
                        }

                        return (
                          <div
                            key={ped.id}
                            className="bg-white dark:bg-slate-850 border border-slate-100 dark:border-slate-800/80 rounded-xl p-3.5 space-y-2 shadow-sm transition-colors"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-mono text-[10px] text-slate-400">{ped.fecha} • {ped.hora}</span>
                              <span className={`px-2 py-0.5 border text-[9px] font-bold rounded-full ${statusColors[ped.estado] || ''}`}>
                                {statusNombres[ped.estado] || ped.estado}
                              </span>
                            </div>

                            {/* Listado de Productos del pedido */}
                            <div className="divide-y divide-slate-50 dark:divide-slate-800/40 text-[11px] text-slate-600 dark:text-slate-350">
                              {ped.productos.map((prod) => (
                                <div key={prod.id} className="py-1 flex items-center justify-between">
                                  <span className="font-semibold">{prod.cantidad}x {prod.nombre}</span>
                                  <span className="font-medium text-slate-500 dark:text-slate-450">{formatearPrecio(prod.precio * prod.cantidad)}</span>
                                </div>
                              ))}
                            </div>

                            {/* Total */}
                            <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800/60 pt-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                              <span>Total</span>
                              <span className="text-sm font-extrabold text-slate-900 dark:text-slate-50">{formatearPrecio(ped.total)}</span>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal de Fusión de Clientes Inteligente */}
      <ModalFusionClientes
        isOpen={modalFusionAbierto}
        onClose={() => setModalFusionAbierto(false)}
        key={caso}
        grupos={caso ? gruposDuplicados.filter(g=>g.clientes.some(c=>c.pedidoIds.includes(caso))) : gruposDuplicados}
        onFusionCompletada={aplicarCambio}
        onOmitir={omitirGrupo}
        totalOmitidos={totalOmitidos}
        onRestablecerOmitidos={restablecerOmitidos}
      />
    </div>
  )
}

function Correccion({cliente, alGuardar}: {cliente: ClienteAgrupado; alGuardar: (cambio: CambioAgenda) => void}) {
  const [nombre, setNombre] = useState(cliente.nombre)
  const [telefono, setTelefono] = useState(cliente.telefono === 'Sin especificar' ? '' : cliente.telefono)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const sinCambios = nombre === cliente.nombre && telefono === cliente.telefono
  const problema = problemaNombre(nombre) || problemaTelefono(telefono)
  async function guardar() {
    if (problema || guardando || sinCambios) return
    const cambio = {nombrePrincipal:nombre, telefonoPrincipal:telefono, pedidoIds:cliente.pedidosHistoricos.map(p=>p.id)}
    setGuardando(true)
    try {
      const res = await fetch('/api/admin/clientes-fusion', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify(cambio),
      })
      const datos = await res.json()
      if (!res.ok) throw new Error(datos.error)
      if (!datos.ok) throw new Error("No se confirmó el cambio")
      alGuardar(cambio)
      setGuardando(false)
      setError("")
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar')
      setGuardando(false)
    }
  }
  return <details className="rounded-xl bg-chefsy-50 p-4 text-sm dark:bg-slate-800" open={!!(cliente.alertaNombre || cliente.alertaTelefono)}>
    <summary className="cursor-pointer font-bold">Corregir ficha</summary>
    <label className="mt-3 block">Nombre<input maxLength={120} className="mt-1 block w-full rounded-lg bg-white p-2 dark:bg-slate-900" value={nombre} onChange={e=>setNombre(e.target.value)}/></label>
    <label className="mt-3 block">Teléfono con código de área<input maxLength={40} type="tel" className="mt-1 block w-full rounded-lg bg-white p-2 dark:bg-slate-900" value={telefono} onChange={e=>setTelefono(e.target.value)}/></label>
    <p role="status" className="my-3 text-xs">{problema || error || 'Solo cambia la agenda. Se conservan los pedidos originales.'}</p>
    <button disabled={sinCambios || !!problema || guardando} onClick={guardar} className="w-full rounded-lg bg-chefsy-600 p-3 font-bold text-white disabled:opacity-50">{guardando ? 'Guardando…' : 'Guardar corrección'}</button>
  </details>
}
