'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bike,
  Coffee,
  ArrowDownCircle,
  ArrowUpCircle,
  ChevronDown,
  ChevronUp,
  Search,
  X,
} from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import {
  etiquetaMetodoPago,
  obtenerFechaNegocioArg,
  type ReporteAuditoriaNoche,
} from '@/lib/auditoria-noche'
import { usarCatalogo } from '@/contexto/CatalogoContexto'
import { usarConsumosPersonal } from '@/contexto/ConsumosPersonalContexto'
import { usarPedidos } from '@/contexto/PedidosContexto'
import type { ProductoCatalogo } from '@/tipos/catalogo'

interface PropsFormularioConsumoRapido {
  fechaReporte: string
  modoReporte: 'en_vivo' | 'fecha'
  onGuardado: () => void
  onCancelar: () => void
}

function FormularioConsumoRapido({
  fechaReporte,
  modoReporte,
  onGuardado,
  onCancelar,
}: PropsFormularioConsumoRapido) {
  const { productos, categorias } = usarCatalogo()
  const { consumos, registrarConsumo } = usarConsumosPersonal()
  const { cadetes } = usarPedidos()

  const [personaNombre, setPersonaNombre] = useState('')
  const [productoId, setProductoId] = useState('')
  const [busquedaProducto, setBusquedaProducto] = useState('')
  const [desplegableAbierto, setDesplegableAbierto] = useState(false)
  const [precio, setPrecio] = useState('')
  const [cantidad, setCantidad] = useState(1)
  const [tipoPago, setTipoPago] = useState<'anotado' | 'pagado'>('anotado')
  const [descontarStock, setDescontarStock] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [errorForm, setErrorForm] = useState<string | null>(null)

  const selectorRef = useRef<HTMLDivElement>(null)

  const nombresExcluidos = useMemo(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('chefsy-consumos-excluidos') || '[]')
      return new Set<string>(Array.isArray(raw) ? raw : [])
    } catch {
      return new Set<string>()
    }
  }, [])

  const nombresSugeridos = useMemo(() => {
    const setNombres = new Set<string>()
    cadetes.forEach((c) => {
      const n = c.nombre?.trim()
      if (n && !nombresExcluidos.has(n)) setNombres.add(n)
    })
    consumos.forEach((c) => {
      const n = c.persona_nombre?.trim()
      if (n && !nombresExcluidos.has(n)) setNombres.add(n)
    })
    return Array.from(setNombres).slice(0, 6)
  }, [cadetes, consumos, nombresExcluidos])

  const productoSeleccionado = useMemo(
    () => productos.find((p) => p.id === productoId),
    [productos, productoId]
  )

  const productosFiltrados = useMemo(() => {
    const q = busquedaProducto.toLowerCase().trim()
    const activos = productos.filter((p) => p.activo)
    if (!q) return activos
    return activos.filter((p) => {
      const cat = categorias.find((c) => c.id === p.categoriaId)?.nombre.toLowerCase() || ''
      return p.nombre.toLowerCase().includes(q) || cat.includes(q)
    })
  }, [productos, categorias, busquedaProducto])

  useEffect(() => {
    const handleClickAfuera = (e: MouseEvent) => {
      if (selectorRef.current && !selectorRef.current.contains(e.target as Node)) {
        setDesplegableAbierto(false)
      }
    }
    document.addEventListener('mousedown', handleClickAfuera)
    return () => document.removeEventListener('mousedown', handleClickAfuera)
  }, [])

  const seleccionarProducto = (prod: ProductoCatalogo) => {
    setProductoId(prod.id)
    setBusquedaProducto(prod.nombre)
    setPrecio(String(prod.precio))
    setDesplegableAbierto(false)
    setErrorForm(null)
  }

  const precioNum = Math.max(0, parseFloat(precio) || 0)
  const cantidadSegura = Math.max(1, Number(cantidad) || 1)
  const totalCalculado = precioNum * cantidadSegura

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!personaNombre.trim()) {
      setErrorForm('Escribí o elegí el nombre de quien consumió.')
      return
    }
    if (!productoSeleccionado) {
      setErrorForm('Elegí un producto de la lista.')
      return
    }

    setErrorForm(null)
    setGuardando(true)
    try {
      const catNombre = categorias.find((c) => c.id === productoSeleccionado.categoriaId)?.nombre
      const ahoraIso = new Date().toISOString()
      const fechaConsumo =
        modoReporte === 'en_vivo' || obtenerFechaNegocioArg(ahoraIso) === fechaReporte
          ? ahoraIso
          : new Date(`${fechaReporte}T23:00:00-03:00`).toISOString()

      const ok = await registrarConsumo({
        producto_id: productoSeleccionado.id,
        producto_nombre: productoSeleccionado.nombre,
        categoria_nombre: catNombre,
        precio: precioNum,
        cantidad: cantidadSegura,
        persona_nombre: personaNombre.trim(),
        tipo_pago: tipoPago,
        descontar_stock: descontarStock,
        fecha: fechaConsumo,
      })

      if (ok) {
        onGuardado()
      } else {
        setErrorForm('No se pudo guardar el consumo. Probá de nuevo.')
      }
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-amber-50/60 dark:bg-[#2c2a24] border border-amber-200/80 dark:border-amber-800/40 rounded-xl p-3 space-y-2.5 text-xs print:hidden"
    >
      <div className="space-y-1.5">
        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
          Quién consumió
        </label>
        <input
          type="text"
          value={personaNombre}
          onChange={(e) => {
            setPersonaNombre(e.target.value)
            if (errorForm) setErrorForm(null)
          }}
          placeholder="Ej: Lucas, Agustín..."
          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
        />
        {nombresSugeridos.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {nombresSugeridos.map((nombre) => (
              <button
                key={nombre}
                type="button"
                onClick={() => {
                  setPersonaNombre(nombre)
                  if (errorForm) setErrorForm(null)
                }}
                className={cn(
                  'px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors cursor-pointer',
                  personaNombre.trim().toLowerCase() === nombre.toLowerCase()
                    ? 'bg-amber-500 text-white'
                    : 'bg-white dark:bg-[#222] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#3d3d3d] hover:border-amber-400'
                )}
              >
                {nombre}
              </button>
            ))}
          </div>
        )}
      </div>

      <div ref={selectorRef} className="relative space-y-1">
        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
          Producto
        </label>
        <div className="relative">
          <Search
            size={13}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            type="text"
            value={busquedaProducto}
            onFocus={() => setDesplegableAbierto(true)}
            onChange={(e) => {
              setBusquedaProducto(e.target.value)
              if (productoId) setProductoId('')
              setDesplegableAbierto(true)
              if (errorForm) setErrorForm(null)
            }}
            placeholder="Buscá bebida, burger, lomito..."
            className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
          />
          {(busquedaProducto || productoId) && (
            <button
              type="button"
              onClick={() => {
                setProductoId('')
                setBusquedaProducto('')
                setPrecio('')
                setDesplegableAbierto(true)
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Limpiar producto"
            >
              <X size={13} />
            </button>
          )}
        </div>

        {desplegableAbierto && (
          <div className="absolute left-0 right-0 z-20 mt-1 max-h-44 overflow-y-auto bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] rounded-xl shadow-lg divide-y divide-slate-100 dark:divide-[#2e2e2e]">
            {productosFiltrados.length === 0 ? (
              <p className="px-3 py-2 text-[11px] text-slate-400">No encontramos ese producto.</p>
            ) : (
              productosFiltrados.slice(0, 30).map((prod) => (
                <button
                  key={prod.id}
                  type="button"
                  onClick={() => seleccionarProducto(prod)}
                  className="w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 hover:bg-amber-50 dark:hover:bg-[#2c2c2c] cursor-pointer"
                >
                  <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
                    {prod.nombre}
                  </span>
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
                    {formatearPrecio(prod.precio)}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
            Cantidad
          </label>
          <input
            type="number"
            min={1}
            value={cantidad}
            onChange={(e) => setCantidad(Math.max(1, parseInt(e.target.value, 10) || 1))}
            className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
          />
        </div>
        <div className="space-y-1">
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
            Precio ($)
          </label>
          <input
            type="number"
            min={0}
            value={precio}
            onChange={(e) => setPrecio(e.target.value)}
            placeholder="0"
            className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
          />
        </div>
      </div>

      <div className="space-y-1">
        <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
          Cómo lo paga
        </span>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setTipoPago('anotado')}
            className={cn(
              'px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer',
              tipoPago === 'anotado'
                ? 'bg-amber-500 text-white border-amber-500'
                : 'bg-white dark:bg-[#1f1f1f] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#3d3d3d]'
            )}
          >
            Descontar del sueldo
          </button>
          <button
            type="button"
            onClick={() => setTipoPago('pagado')}
            className={cn(
              'px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer',
              tipoPago === 'pagado'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white dark:bg-[#1f1f1f] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#3d3d3d]'
            )}
          >
            Pagó en caja
          </button>
        </div>
      </div>

      <label className="flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={descontarStock}
          onChange={(e) => setDescontarStock(e.target.checked)}
          className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
        />
        Descontar del stock
      </label>

      {errorForm && (
        <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">{errorForm}</p>
      )}

      <div className="flex items-center justify-end gap-3 pt-1">
        <button
          type="button"
          onClick={onCancelar}
          className="text-xs font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={guardando}
          className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
        >
          {guardando
            ? 'Guardando...'
            : totalCalculado > 0
            ? `Guardar consumo (${formatearPrecio(totalCalculado)})`
            : 'Guardar consumo'}
        </button>
      </div>
    </form>
  )
}

interface PropsCadetesPersonalGastos {
  reporte: ReporteAuditoriaNoche
  esAdmin?: boolean
  onConsumoAgregado?: () => void
}

export default function CadetesPersonalGastosAuditoria({
  reporte,
  esAdmin = false,
  onConsumoAgregado,
}: PropsCadetesPersonalGastos) {
  const [cadeteExpandido, setCadeteExpandido] = useState<string | null>(null)
  const [formConsumoAbierto, setFormConsumoAbierto] = useState(false)
  const { cadetes, consumosPersonal, movimientosCaja, pedidos } = reporte

  const pedidosMap = new Map(pedidos.map((p) => [p.id, p]))

  return (
    <div className="space-y-5">
      {/* Cuentas con los Cadetes */}
      <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-[#363636] pb-3">
          <div>
            <h2 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <Bike size={16} className="text-orange-500" />
              Cadetes del turno (viajes, cobros y su pago)
            </h2>
            <p className="text-[11px] text-slate-400">
              Mirá cuánto efectivo trajo cada cadete de sus viajes y cuánto corresponde pagarle por trabajar esta noche.
            </p>
          </div>
          <span className="text-xs font-black text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/30 px-2.5 py-1 rounded-lg">
            Total a pagar a cadetes: {formatearPrecio(reporte.cascadaCaja.totalLiquidacionCadetes)}
          </span>
        </div>

        {cadetes.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-4">
            No hubo envíos ni extras de cadetes esta noche.
          </p>
        ) : (
          <div className="space-y-3">
            {cadetes.map((c) => {
              const abierto = cadeteExpandido === c.id
              return (
                <div
                  key={c.id}
                  className="bg-slate-50 dark:bg-[#2c2c2c] border border-slate-200/70 dark:border-[#3a3a3a] rounded-xl p-3.5 space-y-2.5"
                >
                  <button
                    type="button"
                    onClick={() => setCadeteExpandido(abierto ? null : c.id)}
                    className="w-full flex flex-col md:flex-row md:items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-black text-slate-800 dark:text-slate-100">{c.nombre}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 dark:bg-[#3f3f3f] text-slate-700 dark:text-slate-200">
                          {c.cantidadViajes === 1 ? '1 viaje' : `${c.cantidadViajes} viajes`}
                        </span>
                        <span
                          className={cn(
                            'text-[10px] font-bold px-2 py-0.5 rounded',
                            c.origenFondos === 'caja_efectivo'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : c.origenFondos === 'transferencia'
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                              : 'bg-slate-200 text-slate-600 dark:bg-[#3f3f3f] dark:text-slate-300'
                          )}
                        >
                          {c.origenFondos === 'caja_efectivo'
                            ? 'Se paga desde la caja (efectivo)'
                            : c.origenFondos === 'transferencia'
                            ? 'Se paga por transferencia'
                            : 'Se paga aparte (no sale de caja)'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Efectivo que trajo de viajes:{' '}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {formatearPrecio(c.efectivoCobradoClientes)}
                        </strong>{' '}
                        · Pedidos por transferencia: {formatearPrecio(c.transferenciaClientes)} · Tarjeta:{' '}
                        {formatearPrecio(c.tarjetaClientes)}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Detalle de su pago: Envíos {formatearPrecio(c.recaudadoViajes)}
                        {c.base > 0 ? ` + Fijo del turno ${formatearPrecio(c.base)}` : ''}
                        {c.totalExtras > 0 ? ` + Extras ${formatearPrecio(c.totalExtras)}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center justify-between md:justify-end gap-3 shrink-0 border-t md:border-t-0 pt-2 md:pt-0 border-slate-200 dark:border-[#3d3d3d]">
                      <div className="md:text-right">
                        <span className="text-[10px] font-bold uppercase text-slate-400 block">
                          {c.id === 'sin_asignar'
                            ? 'Envíos sin cadete'
                            : reporte.meta.estadoTurno === 'en_vivo'
                            ? 'A pagarle al cierre'
                            : 'Pago del turno'}
                        </span>
                        <span
                          className={cn(
                            'text-base font-black',
                            c.id === 'sin_asignar'
                              ? 'text-slate-600 dark:text-slate-300'
                              : 'text-orange-600 dark:text-orange-400'
                          )}
                        >
                          {formatearPrecio(c.totalLiquidacion)}
                        </span>
                        <span className="text-[10px] text-slate-400 block">
                          {c.id === 'sin_asignar'
                            ? 'Asigná un cadete al pedido para sumarlo a su cuenta.'
                            : c.origenFondos === 'caja_efectivo'
                            ? 'Sale de la caja (el efectivo de viajes ya entra aparte)'
                            : c.origenFondos === 'transferencia'
                            ? 'Se paga por transferencia (no sale de caja)'
                            : 'Se paga aparte (no sale de caja)'}
                        </span>
                      </div>
                      {abierto ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </div>
                  </button>

                  {abierto && (
                    <div className="pt-2.5 border-t border-slate-200 dark:border-[#3a3a3a] space-y-2 text-xs">
                      {c.extras.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {c.extras.map((ext) => (
                            <span
                              key={ext.id}
                              className="text-[11px] px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50"
                            >
                              Extra: +{formatearPrecio(ext.monto)} ({ext.motivo})
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="space-y-1">
                        {c.pedidoIds.map((pid) => {
                          const ped = pedidosMap.get(pid)
                          if (!ped) return null
                          const metodoLower = (ped.metodoPago || '').toLowerCase()
                          const trajoEfectivo = metodoLower === 'efectivo' || metodoLower === 'mixto'
                          return (
                            <div
                              key={pid}
                              className="bg-white dark:bg-[#222] rounded-lg px-2.5 py-1.5 flex items-center justify-between text-[11px]"
                            >
                              <span className="truncate">
                                <strong>{ped.hora}</strong> · {ped.cliente} ({ped.direccion || 'Sin dirección'}) ·{' '}
                                <span
                                  className={cn(
                                    'font-bold',
                                    trajoEfectivo && 'text-emerald-600 dark:text-emerald-400'
                                  )}
                                >
                                  {etiquetaMetodoPago(ped.metodoPago)}
                                </span>
                              </span>
                              <span className="font-black shrink-0 ml-2">
                                {formatearPrecio(ped.total)}{' '}
                                <span className="text-orange-500 font-normal">(envío {formatearPrecio(ped.costoEnvio || 0)})</span>
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Consumos de Empleados y Gastos/Retiros de Caja */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3">
          <div className="border-b border-slate-100 dark:border-[#363636] pb-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Coffee size={16} className="text-amber-500" />
                Lo que consumieron los empleados
              </h3>
              {esAdmin && (
                <button
                  type="button"
                  onClick={() => setFormConsumoAbierto((v) => !v)}
                  className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 hover:underline cursor-pointer print:hidden"
                >
                  {formConsumoAbierto ? 'Cancelar' : '+ Agregar consumo'}
                </button>
              )}
            </div>
            <div className="flex items-center gap-3 flex-wrap text-[11px] font-bold">
              <span className="text-emerald-600 dark:text-emerald-400">
                Pagaron en caja: +{formatearPrecio(consumosPersonal.totalPagados)}
              </span>
              <span className="text-amber-600 dark:text-amber-400">
                A descontar del sueldo: {formatearPrecio(consumosPersonal.totalAnotados)}
              </span>
            </div>
          </div>

          {esAdmin && formConsumoAbierto && (
            <FormularioConsumoRapido
              fechaReporte={reporte.meta.fecha}
              modoReporte={reporte.meta.modo}
              onGuardado={() => {
                setFormConsumoAbierto(false)
                onConsumoAgregado?.()
              }}
              onCancelar={() => setFormConsumoAbierto(false)}
            />
          )}

          {consumosPersonal.pagados.length === 0 && consumosPersonal.anotados.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-4">
              Ningún empleado anotó consumos esta noche.
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {[...consumosPersonal.pagados, ...consumosPersonal.anotados].map((c) => (
                <div
                  key={c.id}
                  className="bg-slate-50 dark:bg-[#2c2c2c] rounded-xl p-2.5 flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-bold text-slate-800 dark:text-slate-100">{c.persona_nombre}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {c.cantidad}× {c.producto_nombre}
                    </p>
                  </div>
                  <div className="text-right">
                    <span
                      className={cn(
                        'text-[10px] font-bold px-1.5 py-0.5 rounded block mb-0.5',
                        c.tipo_pago === 'pagado'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                      )}
                    >
                      {c.tipo_pago === 'pagado' ? 'Pagó en caja' : 'Descontar del sueldo'}
                    </span>
                    <strong className="text-slate-800 dark:text-slate-100">
                      {formatearPrecio(c.total || c.precio * c.cantidad)}
                    </strong>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#363636] pb-2.5">
            <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <ArrowDownCircle size={16} className="text-rose-500" />
              Gastos, retiros y entradas de caja
            </h3>
            <span className="text-[11px] font-bold text-slate-500">
              {movimientosCaja.length === 1 ? '1 movimiento' : `${movimientosCaja.length} movimientos`}
            </span>
          </div>

          {movimientosCaja.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-4">
              No hubo gastos, retiros ni entradas extras de plata.
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {movimientosCaja.map((m) => {
                const esIng = m.tipo === 'ingreso'
                const etiquetaTipo =
                  m.tipo === 'ingreso' ? 'Ingreso' : m.tipo === 'retiro_dueno' ? 'Retiro del dueño' : 'Gasto'
                const etiquetaOrigen =
                  m.origen_fondos === 'caja_efectivo'
                    ? 'Efectivo de caja'
                    : m.origen_fondos === 'transferencia'
                    ? 'Transferencia'
                    : 'Plata aparte (no toca caja)'

                return (
                  <div
                    key={m.id}
                    className="bg-slate-50 dark:bg-[#2c2c2c] rounded-xl p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {esIng ? (
                        <ArrowUpCircle size={15} className="text-emerald-500 shrink-0" />
                      ) : (
                        <ArrowDownCircle size={15} className="text-rose-500 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{m.concepto}</p>
                        <p className="text-[10px] text-slate-400">
                          {etiquetaTipo} · {m.categoria} · {etiquetaOrigen}
                          {m.creado_por ? ` · ${m.creado_por}` : ''}
                        </p>
                      </div>
                    </div>
                    <strong className={cn('shrink-0', esIng ? 'text-emerald-600' : 'text-rose-600')}>
                      {esIng ? '+' : '-'}
                      {formatearPrecio(m.monto)}
                    </strong>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
