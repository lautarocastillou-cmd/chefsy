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
  Gift,
  Trash2,
} from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import {
  etiquetaMetodoPago,
  etiquetaOrigenFondos,
  etiquetaTipoCortesia,
  etiquetaTipoMovimiento,
  obtenerFechaNegocioArg,
  type DeudasAcumuladasEquipo,
  type OrigenFondos,
  type ReporteAuditoriaNoche,
  type TipoCortesia,
  type TipoMovimientoCaja,
} from '@/lib/auditoria-noche'
import CuentaCorrienteEquipo from './CuentaCorrienteEquipo'
import { usarCatalogo } from '@/contexto/CatalogoContexto'
import { usarConsumosPersonal } from '@/contexto/ConsumosPersonalContexto'
import { usarPedidos } from '@/contexto/PedidosContexto'
import type { ProductoCatalogo } from '@/tipos/catalogo'

function obtenerNombresExcluidos(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem('chefsy-consumos-excluidos') || '[]')
    return new Set<string>(Array.isArray(raw) ? raw : [])
  } catch {
    return new Set<string>()
  }
}

function construirNombresSugeridos(
  cadetes: Array<{ nombre?: string | null }>,
  consumos: Array<{ persona_nombre?: string | null }>,
  excluidos: Set<string>
): string[] {
  const setNombres = new Set<string>()
  cadetes.forEach((c) => {
    const n = c.nombre?.trim()
    if (n && !excluidos.has(n)) setNombres.add(n)
  })
  consumos.forEach((c) => {
    const n = c.persona_nombre?.trim()
    if (n && !excluidos.has(n)) setNombres.add(n)
  })
  return Array.from(setNombres).slice(0, 6)
}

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
  const nombresExcluidos = useMemo(() => obtenerNombresExcluidos(), [])
  const nombresSugeridos = useMemo(
    () => construirNombresSugeridos(cadetes, consumos, nombresExcluidos),
    [cadetes, consumos, nombresExcluidos]
  )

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
          className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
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
                  'px-2.5 py-1 min-h-[30px] rounded-md text-[10px] font-bold transition-colors cursor-pointer',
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
            className="w-full min-h-[38px] pl-8 pr-7 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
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
                  className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-amber-50 dark:hover:bg-[#2c2c2c] cursor-pointer"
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
            inputMode="numeric"
            value={cantidad}
            onChange={(e) => setCantidad(Math.max(1, parseInt(e.target.value, 10) || 1))}
            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
          />
        </div>
        <div className="space-y-1">
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
            Precio ($)
          </label>
          <input
            type="number"
            min={0}
            inputMode="numeric"
            value={precio}
            onChange={(e) => setPrecio(e.target.value)}
            placeholder="0"
            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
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
              'min-h-[38px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer',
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
              'min-h-[38px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer',
              tipoPago === 'pagado'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white dark:bg-[#1f1f1f] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#3d3d3d]'
            )}
          >
            Pagó en caja
          </button>
        </div>
      </div>

      <label className="flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none py-0.5">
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
          className="min-h-[36px] px-2 text-xs font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={guardando}
          className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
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

interface PropsFormularioMovimientoRapido {
  fechaReporte: string
  turnoTipo: string
  onGuardado: () => void
  onCancelar: () => void
}

const OPCIONES_TIPO_MOV: Array<{ value: TipoMovimientoCaja; label: string }> = [
  { value: 'egreso', label: 'Gasto del día' },
  { value: 'proveedor', label: 'Proveedor' },
  { value: 'adelanto_sueldo', label: 'Adelanto a empleado' },
  { value: 'retiro_dueno', label: 'Retiro del dueño' },
  { value: 'ingreso', label: 'Entrada a caja' },
]

function FormularioMovimientoCajaRapido({
  fechaReporte,
  turnoTipo,
  onGuardado,
  onCancelar,
}: PropsFormularioMovimientoRapido) {
  const { cadetes } = usarPedidos()
  const { consumos } = usarConsumosPersonal()

  const [tipo, setTipo] = useState<TipoMovimientoCaja>('egreso')
  const [empleadoAdelanto, setEmpleadoAdelanto] = useState('')
  const [concepto, setConcepto] = useState('')
  const [monto, setMonto] = useState('')
  const [origen, setOrigen] = useState<OrigenFondos>('caja_efectivo')
  const [guardando, setGuardando] = useState(false)
  const [errorForm, setErrorForm] = useState<string | null>(null)

  const nombresExcluidos = useMemo(() => obtenerNombresExcluidos(), [])
  const nombresSugeridos = useMemo(
    () => construirNombresSugeridos(cadetes, consumos, nombresExcluidos),
    [cadetes, consumos, nombresExcluidos]
  )

  const montoNum = Number(monto) || 0

  const labelConcepto =
    tipo === 'egreso'
      ? '¿Qué se compró o pagó?'
      : tipo === 'proveedor'
      ? '¿A qué proveedor se pagó?'
      : tipo === 'adelanto_sueldo'
      ? 'Nota (opcional)'
      : tipo === 'retiro_dueno'
      ? 'Detalle (opcional)'
      : '¿De qué es esta entrada?'

  const placeholderConcepto =
    tipo === 'egreso'
      ? 'Ej: Hielo, pan, bolsas, garrafa...'
      : tipo === 'proveedor'
      ? 'Ej: Carnicería, verdulería, Coca-Cola...'
      : tipo === 'adelanto_sueldo'
      ? 'Ej: Descuenta el sábado'
      : tipo === 'retiro_dueno'
      ? 'Ej: Retiro parcial de caja'
      : 'Ej: Cambio chico para arrancar'

  const ayudaOrigen =
    origen === 'caja_efectivo'
      ? tipo === 'ingreso'
        ? 'Se suma al efectivo que debe haber en caja.'
        : 'Se resta del efectivo que debe haber en caja.'
      : origen === 'transferencia'
      ? 'Queda anotado, pero no cambia el efectivo de la caja.'
      : 'Se pagó con plata de afuera, no toca la caja.'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    let conceptoFinal = concepto.trim()
    if (tipo === 'adelanto_sueldo') {
      if (!empleadoAdelanto.trim()) {
        setErrorForm('Elegí o escribí a qué empleado se le dio el adelanto.')
        return
      }
      conceptoFinal = conceptoFinal
        ? `Adelanto a ${empleadoAdelanto.trim()} · ${conceptoFinal}`
        : `Adelanto a ${empleadoAdelanto.trim()}`
    } else if (tipo === 'retiro_dueno') {
      if (!conceptoFinal) conceptoFinal = 'Retiro del dueño'
    } else if (!conceptoFinal) {
      setErrorForm('Escribí brevemente en qué fue la plata.')
      return
    }

    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setErrorForm('Poné un monto mayor a $0.')
      return
    }

    setErrorForm(null)
    setGuardando(true)
    try {
      const res = await fetch('/api/admin/caja-movimientos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fecha: fechaReporte,
          turno_tipo: turnoTipo,
          tipo,
          categoria: etiquetaTipoMovimiento(tipo),
          concepto: conceptoFinal,
          monto: montoNum,
          origen_fondos: origen,
          ...(tipo === 'adelanto_sueldo' ? { empleado_nombre: empleadoAdelanto.trim() } : {}),
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'No se pudo guardar el movimiento. Probá de nuevo.')
      }
      onGuardado()
    } catch (err: any) {
      setErrorForm(err?.message || 'No se pudo guardar el movimiento. Probá de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-rose-50/50 dark:bg-[#2c2426] border border-rose-200/80 dark:border-rose-900/40 rounded-xl p-3 space-y-3 text-xs print:hidden"
    >
      <div className="space-y-1.5">
        <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
          ¿Qué movimiento es?
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {OPCIONES_TIPO_MOV.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                setTipo(opt.value)
                if (errorForm) setErrorForm(null)
              }}
              className={cn(
                'min-h-[38px] px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer',
                tipo === opt.value
                  ? opt.value === 'ingreso'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : opt.value === 'retiro_dueno'
                    ? 'bg-sky-600 text-white border-sky-600'
                    : 'bg-rose-600 text-white border-rose-600'
                  : 'bg-white dark:bg-[#1f1f1f] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#3d3d3d]'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {tipo === 'adelanto_sueldo' && (
        <div className="space-y-1.5">
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
            ¿A quién se lo dieron?
          </label>
          <input
            type="text"
            value={empleadoAdelanto}
            onChange={(e) => {
              setEmpleadoAdelanto(e.target.value)
              if (errorForm) setErrorForm(null)
            }}
            placeholder="Nombre del empleado"
            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500/40"
          />
          {nombresSugeridos.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {nombresSugeridos.map((nombre) => (
                <button
                  key={`adv_${nombre}`}
                  type="button"
                  onClick={() => {
                    setEmpleadoAdelanto(nombre)
                    if (errorForm) setErrorForm(null)
                  }}
                  className={cn(
                    'px-2.5 py-1 min-h-[30px] rounded-md text-[10px] font-bold transition-colors cursor-pointer',
                    empleadoAdelanto.trim().toLowerCase() === nombre.toLowerCase()
                      ? 'bg-amber-500 text-white'
                      : 'bg-white dark:bg-[#222] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-[#3d3d3d]'
                  )}
                >
                  {nombre}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
        <div className="sm:col-span-8 space-y-1">
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
            {labelConcepto}
          </label>
          <input
            type="text"
            value={concepto}
            onChange={(e) => {
              setConcepto(e.target.value)
              if (errorForm) setErrorForm(null)
            }}
            placeholder={placeholderConcepto}
            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500/40"
          />
        </div>

        <div className="sm:col-span-4 space-y-1">
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
            Monto ($)
          </label>
          <input
            type="number"
            min={1}
            inputMode="numeric"
            value={monto}
            onChange={(e) => {
              setMonto(e.target.value)
              if (errorForm) setErrorForm(null)
            }}
            placeholder="0"
            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500/40"
          />
        </div>
      </div>

      <div className="space-y-1">
        <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
          {tipo === 'ingreso' ? '¿Dónde entró la plata?' : '¿De dónde salió la plata?'}
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { value: 'caja_efectivo', label: 'Efectivo de caja' },
              { value: 'transferencia', label: 'Transferencia' },
              { value: 'aparte', label: 'Plata aparte' },
            ] as const
          ).map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => setOrigen(o.value)}
              className={cn(
                'min-h-[38px] px-2 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer',
                origen === o.value
                  ? 'bg-slate-800 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-800 dark:border-slate-100'
                  : 'bg-white dark:bg-[#1f1f1f] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#3d3d3d]'
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
        <p className="text-[10px] text-slate-500 dark:text-slate-400">{ayudaOrigen}</p>
      </div>

      {errorForm && (
        <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">{errorForm}</p>
      )}

      <div className="flex items-center justify-end gap-3 pt-1">
        <button
          type="button"
          onClick={onCancelar}
          className="min-h-[36px] px-2 text-xs font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={guardando}
          className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
        >
          {guardando
            ? 'Guardando...'
            : montoNum > 0
            ? `Guardar (${formatearPrecio(montoNum)})`
            : 'Guardar movimiento'}
        </button>
      </div>
    </form>
  )
}

interface PropsFormularioCortesiaRapida {
  fechaReporte: string
  turnoTipo: string
  onGuardado: () => void
  onCancelar: () => void
}

const OPCIONES_CORTESIA: Array<{ value: TipoCortesia; label: string; placeholderNota: string }> = [
  { value: 'invitacion_dueno', label: 'Invitación del dueño', placeholderNota: 'Ej: Mesa de amigos de Nico' },
  { value: 'error_cocina', label: 'Error de cocina', placeholderNota: 'Ej: Salió con cebolla y la pidió sin' },
  {
    value: 'compensacion_demora',
    label: 'Compensación por demora',
    placeholderNota: 'Ej: Tardó 1 hora, le regalamos la gaseosa',
  },
  { value: 'descuento', label: 'Descuento / promo', placeholderNota: 'Ej: Descuento a cliente habitual' },
  { value: 'otro', label: 'Otro', placeholderNota: 'Ej: Qué pasó en dos palabras' },
]

function FormularioCortesiaRapida({
  fechaReporte,
  turnoTipo,
  onGuardado,
  onCancelar,
}: PropsFormularioCortesiaRapida) {
  const { productos, categorias, descontarStockProducto } = usarCatalogo()

  const [tipo, setTipo] = useState<TipoCortesia>('invitacion_dueno')
  const [productoId, setProductoId] = useState('')
  const [busquedaProducto, setBusquedaProducto] = useState('')
  const [desplegableAbierto, setDesplegableAbierto] = useState(false)
  const [cantidad, setCantidad] = useState(1)
  const [valorEstimado, setValorEstimado] = useState('')
  const [motivo, setMotivo] = useState('')
  const [descontarStock, setDescontarStock] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [errorForm, setErrorForm] = useState<string | null>(null)

  const selectorRef = useRef<HTMLDivElement>(null)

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
    const cantSeg = Math.max(1, Number(cantidad) || 1)
    setValorEstimado(String(prod.precio * cantSeg))
    setDesplegableAbierto(false)
    setErrorForm(null)
  }

  const cambiarTipo = (nuevo: TipoCortesia) => {
    setTipo(nuevo)
    setDescontarStock(nuevo !== 'descuento')
  }

  const placeholderNota =
    OPCIONES_CORTESIA.find((o) => o.value === tipo)?.placeholderNota || 'Detalle breve'
  const valorNum = Math.max(0, Number(valorEstimado) || 0)
  const cantidadSegura = Math.max(1, Number(cantidad) || 1)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const nombreProductoFinal =
      productoSeleccionado?.nombre || busquedaProducto.trim() || motivo.trim()

    if (!nombreProductoFinal) {
      setErrorForm('Elegí un producto o escribí qué se regaló / descontó.')
      return
    }

    setErrorForm(null)
    setGuardando(true)
    try {
      const catNombre = productoSeleccionado
        ? categorias.find((c) => c.id === productoSeleccionado.categoriaId)?.nombre
        : undefined
      const descStockFinal = Boolean(productoSeleccionado) && descontarStock

      const res = await fetch('/api/admin/cortesias', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fecha: fechaReporte,
          turno_tipo: turnoTipo,
          tipo,
          producto_id: productoSeleccionado?.id || null,
          producto_nombre: nombreProductoFinal,
          categoria_nombre: catNombre || null,
          cantidad: cantidadSegura,
          valor_estimado: valorNum,
          motivo: motivo.trim(),
          descontar_stock: descStockFinal,
        }),
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'No se pudo guardar la cortesía. Probá de nuevo.')
      }

      if (descStockFinal && productoSeleccionado?.id) {
        descontarStockProducto(productoSeleccionado.id, cantidadSegura)
      }

      onGuardado()
    } catch (err: any) {
      setErrorForm(err?.message || 'No se pudo guardar la cortesía. Probá de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-purple-50/60 dark:bg-[#2a2533] border border-purple-200/80 dark:border-purple-800/40 rounded-xl p-3 space-y-3 text-xs print:hidden"
    >
      <div className="space-y-1.5">
        <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
          ¿Por qué fue?
        </span>
        <div className="flex flex-wrap gap-1.5">
          {OPCIONES_CORTESIA.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => cambiarTipo(opt.value)}
              className={cn(
                'px-2.5 py-1.5 min-h-[36px] rounded-lg text-[11px] font-bold border transition-colors cursor-pointer',
                tipo === opt.value
                  ? 'bg-purple-600 text-white border-purple-600'
                  : 'bg-white dark:bg-[#1f1f1f] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-[#3d3d3d]'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={selectorRef} className="relative space-y-1">
        <div className="flex items-center justify-between gap-2">
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
            Producto (opcional)
          </label>
          {productoSeleccionado && (
            <span className="text-[10px] font-bold text-purple-600 dark:text-purple-300">
              Del menú ✓
            </span>
          )}
        </div>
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
            placeholder="Buscá un plato o escribí el descuento..."
            className="w-full min-h-[38px] pl-8 pr-7 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500/40"
          />
          {(busquedaProducto || productoId) && (
            <button
              type="button"
              onClick={() => {
                setProductoId('')
                setBusquedaProducto('')
                setValorEstimado('')
                setDesplegableAbierto(true)
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              aria-label="Limpiar producto"
            >
              <X size={13} />
            </button>
          )}
        </div>
        {!productoSeleccionado && busquedaProducto.trim().length > 0 && (
          <p className="text-[10px] text-slate-500 dark:text-slate-400">
            Sin producto del menú — se anota como descuento o cortesía libre.
          </p>
        )}

        {desplegableAbierto && (
          <div className="absolute left-0 right-0 z-20 mt-1 max-h-44 overflow-y-auto bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] rounded-xl shadow-lg divide-y divide-slate-100 dark:divide-[#2e2e2e]">
            {productosFiltrados.length === 0 ? (
              <p className="px-3 py-2 text-[11px] text-slate-400">
                Sin coincidencias en el menú (podés dejarlo escrito igual).
              </p>
            ) : (
              productosFiltrados.slice(0, 30).map((prod) => (
                <button
                  key={prod.id}
                  type="button"
                  onClick={() => seleccionarProducto(prod)}
                  className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-purple-50 dark:hover:bg-[#2c2c2c] cursor-pointer"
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
            inputMode="numeric"
            value={cantidad}
            onChange={(e) => {
              const nuevaCant = Math.max(1, parseInt(e.target.value, 10) || 1)
              setCantidad(nuevaCant)
              if (productoSeleccionado) {
                setValorEstimado(String(productoSeleccionado.precio * nuevaCant))
              }
            }}
            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500/40"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
            Valor estimado ($)
          </label>
          <input
            type="number"
            min={0}
            inputMode="numeric"
            value={valorEstimado}
            onChange={(e) => setValorEstimado(e.target.value)}
            placeholder="0"
            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500/40"
          />
        </div>
      </div>

      <div className="space-y-1">
        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
          Detalle o para quién fue (opcional)
        </label>
        <input
          type="text"
          value={motivo}
          onChange={(e) => {
            setMotivo(e.target.value)
            if (errorForm) setErrorForm(null)
          }}
          placeholder={placeholderNota}
          className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-purple-500/40"
        />
      </div>

      {productoSeleccionado && (
        <label className="flex items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none py-0.5">
          <input
            type="checkbox"
            checked={descontarStock}
            onChange={(e) => setDescontarStock(e.target.checked)}
            className="rounded border-slate-300 text-purple-600 focus:ring-purple-500"
          />
          Descontar del stock
        </label>
      )}

      <p className="text-[10px] font-semibold text-purple-700 dark:text-purple-300 bg-purple-100/70 dark:bg-purple-950/40 px-2.5 py-1.5 rounded-lg">
        Esto no toca la plata de la caja: solo queda anotado para controlar stock y números.
      </p>

      {errorForm && (
        <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">{errorForm}</p>
      )}

      <div className="flex items-center justify-end gap-3 pt-1">
        <button
          type="button"
          onClick={onCancelar}
          className="min-h-[36px] px-2 text-xs font-semibold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={guardando}
          className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-xs font-bold transition-colors cursor-pointer"
        >
          {guardando
            ? 'Guardando...'
            : valorNum > 0
            ? `Guardar cortesía (${formatearPrecio(valorNum)})`
            : 'Guardar cortesía'}
        </button>
      </div>
    </form>
  )
}

interface PropsCadetesPersonalGastos {
  reporte: ReporteAuditoriaNoche
  deudasAcumuladas?: DeudasAcumuladasEquipo | null
  migracionAdelantosPendiente?: boolean
  esAdmin?: boolean
  onDatosActualizados?: () => void
  onConsumoAgregado?: () => void
}

export default function CadetesPersonalGastosAuditoria({
  reporte,
  deudasAcumuladas = null,
  migracionAdelantosPendiente = false,
  esAdmin = false,
  onDatosActualizados,
  onConsumoAgregado,
}: PropsCadetesPersonalGastos) {
  const refrescar = onDatosActualizados || onConsumoAgregado

  const [cadeteExpandido, setCadeteExpandido] = useState<string | null>(null)
  const [formConsumoAbierto, setFormConsumoAbierto] = useState(false)
  const [formMovimientoAbierto, setFormMovimientoAbierto] = useState(false)
  const [formCortesiaAbierta, setFormCortesiaAbierta] = useState(false)

  // Acciones por cadete (origen + extra)
  const [guardandoOrigenId, setGuardandoOrigenId] = useState<string | null>(null)
  const [feedbackOrigen, setFeedbackOrigen] = useState<Record<string, { tipo: 'ok' | 'err'; texto: string }>>({})
  const [extraAbiertoCadeteId, setExtraAbiertoCadeteId] = useState<string | null>(null)
  const [extraMonto, setExtraMonto] = useState('')
  const [extraMotivo, setExtraMotivo] = useState('')
  const [guardandoExtra, setGuardandoExtra] = useState(false)
  const [errorExtra, setErrorExtra] = useState<string | null>(null)

  // Confirmación inline de borrado (clave: `extra:<id>` | `mov:<id>` | `cort:<id>`)
  const [confirmarBorrarKey, setConfirmarBorrarKey] = useState<string | null>(null)
  const [borrandoKey, setBorrandoKey] = useState<string | null>(null)

  const { cadetes, consumosPersonal, movimientosCaja, cortesias, pedidos, cascadaCaja } = reporte
  const pedidosMap = new Map(pedidos.map((p) => [p.id, p]))

  const handleCambiarOrigenCadete = async (cadeteId: string, nuevoOrigen: OrigenFondos) => {
    if (guardandoOrigenId === cadeteId) return
    const mapaActual: Record<string, OrigenFondos> = {}
    cadetes.forEach((cad) => {
      if (cad.id !== 'sin_asignar') {
        mapaActual[cad.id] = cad.origenFondos
      }
    })
    mapaActual[cadeteId] = nuevoOrigen

    setGuardandoOrigenId(cadeteId)
    setFeedbackOrigen((prev) => ({ ...prev, [cadeteId]: { tipo: 'ok', texto: 'Guardando...' } }))
    try {
      const res = await fetch('/api/admin/cierres-auditoria', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fecha: reporte.meta.fecha,
          turno_tipo: reporte.meta.turnoTipo,
          pagos_cadetes_origen: mapaActual,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'No se pudo cambiar. Probá de nuevo.')
      }
      setFeedbackOrigen((prev) => ({ ...prev, [cadeteId]: { tipo: 'ok', texto: 'Guardado ✓' } }))
      refrescar?.()
      setTimeout(() => {
        setFeedbackOrigen((prev) => {
          const next = { ...prev }
          delete next[cadeteId]
          return next
        })
      }, 1800)
    } catch (err: any) {
      setFeedbackOrigen((prev) => ({
        ...prev,
        [cadeteId]: { tipo: 'err', texto: err?.message || 'No se pudo cambiar. Probá de nuevo.' },
      }))
    } finally {
      setGuardandoOrigenId(null)
    }
  }

  const handleGuardarExtra = async (e: React.FormEvent, cadeteId: string, cadeteNombre: string) => {
    e.preventDefault()
    const montoNum = Number(extraMonto)
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setErrorExtra('Poné un monto mayor a $0.')
      return
    }
    if (!extraMotivo.trim()) {
      setErrorExtra('Escribí el motivo del extra.')
      return
    }

    setErrorExtra(null)
    setGuardandoExtra(true)
    try {
      const res = await fetch('/api/admin/cadetes/pagos-extras', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cadete_id: cadeteId,
          cadete_nombre: cadeteNombre,
          monto: montoNum,
          motivo: extraMotivo.trim(),
          fecha: reporte.meta.fecha,
          turno_tipo: reporte.meta.turnoTipo,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || 'No se pudo guardar el extra. Probá de nuevo.')
      }
      setExtraMonto('')
      setExtraMotivo('')
      setExtraAbiertoCadeteId(null)
      refrescar?.()
    } catch (err: any) {
      setErrorExtra(err?.message || 'No se pudo guardar el extra. Probá de nuevo.')
    } finally {
      setGuardandoExtra(false)
    }
  }

  const handleEliminarRegistro = async (
    key: string,
    endpoint: string
  ) => {
    if (borrandoKey === key) return
    setBorrandoKey(key)
    try {
      const res = await fetch(endpoint, { method: 'DELETE' })
      if (res.ok) {
        setConfirmarBorrarKey(null)
        refrescar?.()
      }
    } finally {
      setBorrandoKey(null)
    }
  }

  // Totales de movimientos por categoría (todas las fuentes)
  const totalesMovimientos = useMemo(() => {
    const t = { egreso: 0, proveedor: 0, adelanto_sueldo: 0, retiro_dueno: 0, ingreso: 0 }
    movimientosCaja.forEach((m) => {
      const mnt = Number(m.monto) || 0
      if (m.tipo === 'ingreso') t.ingreso += mnt
      else if (m.tipo === 'retiro_dueno') t.retiro_dueno += mnt
      else if (m.tipo === 'proveedor') t.proveedor += mnt
      else if (m.tipo === 'adelanto_sueldo') t.adelanto_sueldo += mnt
      else t.egreso += mnt
    })
    return t
  }, [movimientosCaja])

  return (
    <div className="space-y-5">
      {/* 1. Cadetes del turno */}
      <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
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
          <span className="self-start sm:self-auto text-xs font-black text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/30 px-2.5 py-1 rounded-lg">
            Total a pagar a cadetes: {formatearPrecio(cascadaCaja.totalLiquidacionCadetes)}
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
              const extraFormAbierto = extraAbiertoCadeteId === c.id
              const feedback = feedbackOrigen[c.id]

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

                  {/* Controles rápidos para admin (origen de pago + Extra), fuera del botón acordeón */}
                  {esAdmin && c.id !== 'sin_asignar' && (
                    <div className="pt-2 border-t border-slate-200/80 dark:border-[#3a3a3a] flex flex-wrap items-center justify-between gap-2 print:hidden">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          ¿De dónde se le paga?
                        </span>
                        <div className="inline-flex rounded-lg bg-slate-200/80 dark:bg-[#222] p-0.5 gap-0.5">
                          {(
                            [
                              { val: 'caja_efectivo', label: 'Caja', activeCls: 'bg-emerald-600 text-white' },
                              { val: 'transferencia', label: 'Transf.', activeCls: 'bg-indigo-600 text-white' },
                              {
                                val: 'aparte',
                                label: 'Aparte',
                                activeCls: 'bg-slate-700 text-white dark:bg-slate-200 dark:text-slate-900',
                              },
                            ] as const
                          ).map((op) => {
                            const activo = c.origenFondos === op.val
                            return (
                              <button
                                key={op.val}
                                type="button"
                                disabled={guardandoOrigenId === c.id}
                                onClick={() => handleCambiarOrigenCadete(c.id, op.val)}
                                className={cn(
                                  'px-2.5 py-1.5 min-h-[34px] rounded-md text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60',
                                  activo
                                    ? op.activeCls
                                    : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-[#333]'
                                )}
                              >
                                {op.label}
                              </button>
                            )
                          })}
                        </div>
                        {feedback && (
                          <span
                            className={cn(
                              'text-[10px] font-bold',
                              feedback.tipo === 'err' ? 'text-rose-600' : 'text-emerald-600 dark:text-emerald-400'
                            )}
                          >
                            {feedback.texto}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setExtraAbiertoCadeteId(extraFormAbierto ? null : c.id)
                          setErrorExtra(null)
                        }}
                        className="text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline min-h-[34px] px-1 cursor-pointer"
                      >
                        {extraFormAbierto ? 'Cancelar' : '+ Extra'}
                      </button>
                    </div>
                  )}

                  {/* Mini-form inline para cargar un Extra */}
                  {esAdmin && extraFormAbierto && (
                    <form
                      onSubmit={(e) => handleGuardarExtra(e, c.id, c.nombre)}
                      className="bg-orange-50/70 dark:bg-[#2e2620] border border-orange-200/80 dark:border-orange-900/40 rounded-xl p-2.5 space-y-2 text-xs print:hidden"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-4 space-y-1">
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            Monto ($)
                          </label>
                          <input
                            type="number"
                            min={1}
                            inputMode="numeric"
                            value={extraMonto}
                            onChange={(e) => {
                              setExtraMonto(e.target.value)
                              if (errorExtra) setErrorExtra(null)
                            }}
                            placeholder="Ej: 3000"
                            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-orange-500/40"
                          />
                        </div>
                        <div className="sm:col-span-8 space-y-1">
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
                            Motivo
                          </label>
                          <input
                            type="text"
                            value={extraMotivo}
                            onChange={(e) => {
                              setExtraMotivo(e.target.value)
                              if (errorExtra) setErrorExtra(null)
                            }}
                            placeholder="Ej: Nafta, lluvia, viaje largo..."
                            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1f1f1f] border border-slate-200 dark:border-[#3d3d3d] text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-orange-500/40"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap gap-1">
                          {['Nafta', 'Lluvia', 'Viaje largo', 'Bono'].map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => {
                                setExtraMotivo(chip)
                                if (errorExtra) setErrorExtra(null)
                              }}
                              className="px-2 py-1 rounded-md text-[10px] font-bold bg-white dark:bg-[#222] border border-slate-200 dark:border-[#3d3d3d] text-slate-600 dark:text-slate-300 hover:border-orange-400 cursor-pointer"
                            >
                              {chip}
                            </button>
                          ))}
                        </div>

                        <button
                          type="submit"
                          disabled={guardandoExtra}
                          className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                        >
                          {guardandoExtra ? 'Guardando...' : 'Guardar extra'}
                        </button>
                      </div>

                      {errorExtra && (
                        <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">{errorExtra}</p>
                      )}
                    </form>
                  )}

                  {/* Extras visibles siempre cuando existen */}
                  {c.extras.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {c.extras.map((ext) => {
                        const keyBorrar = `extra:${ext.id}`
                        const confirmando = confirmarBorrarKey === keyBorrar
                        return (
                          <div
                            key={ext.id}
                            className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50"
                          >
                            <span>
                              Extra: +{formatearPrecio(ext.monto)} ({ext.motivo})
                            </span>
                            {esAdmin && (
                              confirmando ? (
                                <span className="inline-flex items-center gap-1 ml-1 pl-1.5 border-l border-emerald-300 dark:border-emerald-700 print:hidden">
                                  <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                    ¿Borrar?
                                  </span>
                                  <button
                                    type="button"
                                    disabled={borrandoKey === keyBorrar}
                                    onClick={() =>
                                      handleEliminarRegistro(
                                        keyBorrar,
                                        `/api/admin/cadetes/pagos-extras?id=${ext.id}`
                                      )
                                    }
                                    className="text-[10px] font-black text-rose-600 dark:text-rose-400 hover:underline px-1 cursor-pointer"
                                  >
                                    Sí
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmarBorrarKey(null)}
                                    className="text-[10px] font-bold text-slate-500 hover:underline px-1 cursor-pointer"
                                  >
                                    No
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  aria-label="Borrar extra"
                                  onClick={() => setConfirmarBorrarKey(keyBorrar)}
                                  className="min-h-[24px] min-w-[24px] flex items-center justify-center rounded hover:bg-emerald-200/60 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 cursor-pointer print:hidden"
                                >
                                  <X size={12} />
                                </button>
                              )
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}

                  {abierto && (
                    <div className="pt-2.5 border-t border-slate-200 dark:border-[#3a3a3a] space-y-1 text-xs">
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
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* 2. Consumos de Empleados y Gastos/Retiros de Caja */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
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
                refrescar?.()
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

        <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
          <div className="border-b border-slate-100 dark:border-[#363636] pb-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <ArrowDownCircle size={16} className="text-rose-500" />
                Gastos, retiros y entradas de caja
              </h3>
              {esAdmin && (
                <button
                  type="button"
                  onClick={() => setFormMovimientoAbierto((v) => !v)}
                  className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 hover:underline cursor-pointer print:hidden"
                >
                  {formMovimientoAbierto ? 'Cancelar' : '+ Agregar gasto o retiro'}
                </button>
              )}
            </div>

            {movimientosCaja.length > 0 && (
              <div className="flex items-center gap-2.5 flex-wrap text-[11px] font-bold">
                {totalesMovimientos.egreso > 0 && (
                  <span className="text-rose-600 dark:text-rose-400">
                    Gastos del día: −{formatearPrecio(totalesMovimientos.egreso)}
                  </span>
                )}
                {totalesMovimientos.proveedor > 0 && (
                  <span className="text-orange-600 dark:text-orange-400">
                    Proveedores: −{formatearPrecio(totalesMovimientos.proveedor)}
                  </span>
                )}
                {totalesMovimientos.adelanto_sueldo > 0 && (
                  <span className="text-amber-600 dark:text-amber-400">
                    Adelantos: −{formatearPrecio(totalesMovimientos.adelanto_sueldo)}
                  </span>
                )}
                {totalesMovimientos.retiro_dueno > 0 && (
                  <span className="text-sky-600 dark:text-sky-400">
                    Retiros del dueño: −{formatearPrecio(totalesMovimientos.retiro_dueno)}
                  </span>
                )}
                {totalesMovimientos.ingreso > 0 && (
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Entradas: +{formatearPrecio(totalesMovimientos.ingreso)}
                  </span>
                )}
              </div>
            )}
          </div>

          {esAdmin && formMovimientoAbierto && (
            <FormularioMovimientoCajaRapido
              fechaReporte={reporte.meta.fecha}
              turnoTipo={reporte.meta.turnoTipo}
              onGuardado={() => {
                setFormMovimientoAbierto(false)
                refrescar?.()
              }}
              onCancelar={() => setFormMovimientoAbierto(false)}
            />
          )}

          {movimientosCaja.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-4">
              No hubo gastos, retiros ni entradas extras de plata.
            </p>
          ) : (
            <div className="space-y-2 text-xs">
              {movimientosCaja.map((m) => {
                const esIng = m.tipo === 'ingreso'
                const etiquetaTipo = etiquetaTipoMovimiento(m.tipo)
                const etiquetaOrigen = etiquetaOrigenFondos(m.origen_fondos)
                const badgeTipoCls =
                  m.tipo === 'ingreso'
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : m.tipo === 'retiro_dueno'
                    ? 'bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                    : m.tipo === 'proveedor'
                    ? 'bg-orange-100 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300'
                    : m.tipo === 'adelanto_sueldo'
                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                    : 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'

                const keyBorrar = `mov:${m.id}`
                const confirmando = confirmarBorrarKey === keyBorrar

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
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={cn('text-[10px] font-bold px-1.5 py-0.5 rounded', badgeTipoCls)}>
                            {etiquetaTipo}
                          </span>
                          <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{m.concepto}</p>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          {etiquetaOrigen}
                          {m.creado_por ? ` · ${m.creado_por}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <strong className={cn(esIng ? 'text-emerald-600' : 'text-rose-600')}>
                        {esIng ? '+' : '-'}
                        {formatearPrecio(m.monto)}
                      </strong>

                      {esAdmin && (
                        confirmando ? (
                          <div className="inline-flex items-center gap-1 text-[10px] print:hidden">
                            <span className="text-slate-500 font-bold">¿Borrar?</span>
                            <button
                              type="button"
                              disabled={borrandoKey === keyBorrar}
                              onClick={() =>
                                handleEliminarRegistro(
                                  keyBorrar,
                                  `/api/admin/caja-movimientos?id=${m.id}`
                                )
                              }
                              className="font-black text-rose-600 hover:underline px-1 cursor-pointer"
                            >
                              Sí
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmarBorrarKey(null)}
                              className="font-bold text-slate-500 hover:underline px-1 cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label="Eliminar movimiento"
                            onClick={() => setConfirmarBorrarKey(keyBorrar)}
                            className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer print:hidden"
                          >
                            <Trash2 size={14} />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Cuenta corriente acumulada del equipo */}
      <CuentaCorrienteEquipo
        deudasAcumuladas={deudasAcumuladas}
        esAdmin={esAdmin}
        migracionAdelantosPendiente={migracionAdelantosPendiente}
        onDatosActualizados={refrescar}
      />

      {/* 3. Cortesías, invitaciones y descuentos */}
      <section className="bg-white dark:bg-[#252525] border border-slate-200/80 dark:border-[#3d3d3d] rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
        <div className="border-b border-slate-100 dark:border-[#363636] pb-2.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Gift size={16} className="text-purple-500" />
                Cortesías, invitaciones y descuentos
              </h3>
              <p className="text-[11px] text-slate-400">
                Comida regalada, errores de cocina o descuentos. No suma ni resta plata de la caja.
              </p>
            </div>
            {esAdmin && (
              <button
                type="button"
                onClick={() => setFormCortesiaAbierta((v) => !v)}
                className="text-xs font-bold text-purple-600 dark:text-purple-400 hover:text-purple-700 dark:hover:text-purple-300 hover:underline cursor-pointer print:hidden"
              >
                {formCortesiaAbierta ? 'Cancelar' : '+ Agregar cortesía'}
              </button>
            )}
          </div>

          {cortesias.items.length > 0 && (
            <div className="flex items-center gap-3 flex-wrap text-[11px] font-bold">
              <span className="text-purple-700 dark:text-purple-300">
                Total regalado o descontado: {formatearPrecio(cortesias.totalValorEstimado)}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {cortesias.items.length === 1 ? '1 cortesía' : `${cortesias.items.length} cortesías`}
              </span>
              {cortesias.totalUnidadesStock > 0 && (
                <span className="text-emerald-600 dark:text-emerald-400">
                  {cortesias.totalUnidadesStock === 1
                    ? '1 unidad descontada de stock'
                    : `${cortesias.totalUnidadesStock} unidades descontadas de stock`}
                </span>
              )}
            </div>
          )}
        </div>

        {esAdmin && formCortesiaAbierta && (
          <FormularioCortesiaRapida
            fechaReporte={reporte.meta.fecha}
            turnoTipo={reporte.meta.turnoTipo}
            onGuardado={() => {
              setFormCortesiaAbierta(false)
              refrescar?.()
            }}
            onCancelar={() => setFormCortesiaAbierta(false)}
          />
        )}

        {cortesias.items.length === 0 ? (
          <p className="text-xs text-slate-400 text-center py-4">
            No se anotaron cortesías ni descuentos esta noche.
          </p>
        ) : (
          <div className="space-y-2 text-xs">
            {cortesias.items.map((c) => {
              const keyBorrar = `cort:${c.id}`
              const confirmando = confirmarBorrarKey === keyBorrar
              const tituloCort = c.producto_id
                ? `${c.cantidad}× ${c.producto_nombre}`
                : c.producto_nombre || etiquetaTipoCortesia(c.tipo)

              return (
                <div
                  key={c.id}
                  className="bg-slate-50 dark:bg-[#2c2c2c] rounded-xl p-2.5 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300">
                        {etiquetaTipoCortesia(c.tipo)}
                      </span>
                      <p className="font-bold text-slate-800 dark:text-slate-100">{tituloCort}</p>
                    </div>
                    {c.motivo && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{c.motivo}</p>
                    )}
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      {c.descontar_stock ? 'Descontó stock' : 'Sin descuento de stock'}
                      {c.creado_por ? ` · ${c.creado_por}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <strong className="text-purple-700 dark:text-purple-300 font-black block">
                        {formatearPrecio(c.valor_estimado)}
                      </strong>
                      <span className="text-[10px] text-slate-400">No toca caja</span>
                    </div>

                    {esAdmin && (
                      confirmando ? (
                        <div className="inline-flex items-center gap-1 text-[10px] print:hidden">
                          <span className="text-slate-500 font-bold">¿Borrar?</span>
                          <button
                            type="button"
                            disabled={borrandoKey === keyBorrar}
                            onClick={() =>
                              handleEliminarRegistro(keyBorrar, `/api/admin/cortesias?id=${c.id}`)
                            }
                            className="font-black text-rose-600 hover:underline px-1 cursor-pointer"
                          >
                            Sí
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmarBorrarKey(null)}
                            className="font-bold text-slate-500 hover:underline px-1 cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label="Eliminar cortesía"
                          onClick={() => setConfirmarBorrarKey(keyBorrar)}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer print:hidden"
                        >
                          <Trash2 size={14} />
                        </button>
                      )
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
