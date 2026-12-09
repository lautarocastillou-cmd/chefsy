'use client'

import React, { useRef, useState } from 'react'
import { Check, ChevronDown, Loader2, Search, Trash2, X } from 'lucide-react'
import type { ProductoVinculadoCarta, ZonaPedidoCarta } from '@/lib/carta-digital'

interface Props {
  zona: ZonaPedidoCarta
  tituloHoja: string
  productos: ProductoVinculadoCarta[]
  categorias?: Array<{ id: string; nombre: string }>
  onCerrar: () => void
  onGuardar: (zona: ZonaPedidoCarta) => Promise<boolean>
  onEliminar: () => Promise<boolean>
  onUsarPrecioLamina: (productoId: string, precio: number) => Promise<boolean>
}

function formatearPrecio(valor: number): string {
  return '$' + Math.round(valor).toLocaleString('es-AR')
}

const claseInput =
  'w-full rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-sm font-semibold text-stone-900 outline-none focus:border-[#2A6348] focus:bg-white'
const claseLabel = 'block text-[11px] font-bold text-stone-600 mb-1'

export default function PanelAdminCarta({
  zona,
  tituloHoja,
  productos,
  categorias = [],
  onCerrar,
  onGuardar,
  onEliminar,
  onUsarPrecioLamina,
}: Props) {
  const [nombre, setNombre] = useState(zona.nombre)
  const [productoId, setProductoId] = useState(zona.productoId || '')
  const [precioLamina, setPrecioLamina] = useState(
    zona.precioDetectado ? String(zona.precioDetectado) : ''
  )
  const [x, setX] = useState(String(zona.x))
  const [y, setY] = useState(String(zona.y))
  const [ancho, setAncho] = useState(String(zona.ancho))
  const [alto, setAlto] = useState(String(zona.alto))
  const [guardando, setGuardando] = useState(false)
  const [confirmandoEliminar, setConfirmandoEliminar] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [buscadorAbierto, setBuscadorAbierto] = useState(false)
  const [textoBusqueda, setTextoBusqueda] = useState('')

  // Ventana flotante arrastrable: no tapa la lámina, se mueve desde el encabezado.
  const ventanaRef = useRef<HTMLDivElement | null>(null)
  const arrastreRef = useRef<{ dx: number; dy: number } | null>(null)
  const [posicion, setPosicion] = useState<{ x: number; y: number } | null>(null)

  const iniciarArrastre = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return
    const rect = ventanaRef.current?.getBoundingClientRect()
    if (!rect) return
    arrastreRef.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }

  const moverArrastre = (e: React.PointerEvent) => {
    const arr = arrastreRef.current
    if (!arr) return
    const ancho = ventanaRef.current?.offsetWidth || 360
    setPosicion({
      x: Math.min(Math.max(8, e.clientX - arr.dx), Math.max(8, window.innerWidth - ancho - 8)),
      y: Math.min(Math.max(8, e.clientY - arr.dy), Math.max(8, window.innerHeight - 64)),
    })
  }

  const terminarArrastre = () => {
    arrastreRef.current = null
  }

  const productoElegido = productos.find((p) => p.id === productoId)
  const precioLaminaNum = Math.round(Number(precioLamina))
  const precioCambia =
    productoElegido &&
    Number.isFinite(precioLaminaNum) &&
    precioLaminaNum > 0 &&
    precioLaminaNum !== productoElegido.precio

  const normalizarBusqueda = (texto: string) =>
    texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const productosFiltrados = textoBusqueda.trim()
    ? productos.filter((p) =>
        normalizarBusqueda(p.nombre).includes(normalizarBusqueda(textoBusqueda.trim()))
      )
    : productos
  const gruposBuscador = (() => {
    const orden = new Map(categorias.map((c, i) => [c.id, i]))
    const grupos = new Map<string, { id: string; nombre: string; items: ProductoVinculadoCarta[] }>()
    for (const p of productosFiltrados) {
      const cat = categorias.find((c) => c.id === p.categoriaId)
      const clave = cat?.id || 'sin-categoria'
      if (!grupos.has(clave)) {
        grupos.set(clave, { id: clave, nombre: cat?.nombre || 'Sin categoría', items: [] })
      }
      grupos.get(clave)!.items.push(p)
    }
    return [...grupos.values()].sort(
      (a, b) => (orden.get(a.id) ?? 999) - (orden.get(b.id) ?? 999) || a.nombre.localeCompare(b.nombre)
    )
  })()

  const guardar = async () => {
    if (guardando) return
    setGuardando(true)
    setError(null)
    const num = (valor: string, defecto: number) => {
      const n = Number(valor.replace(',', '.'))
      return Number.isFinite(n) ? n : defecto
    }
    const { productoId: _anterior, ...resto } = zona
    const actualizada: ZonaPedidoCarta = {
      ...resto,
      nombre: nombre.trim() || zona.nombre,
      x: Math.min(95, Math.max(0, num(x, zona.x))),
      y: Math.min(97, Math.max(0, num(y, zona.y))),
      ancho: Math.min(100, Math.max(2, num(ancho, zona.ancho))),
      alto: Math.min(100, Math.max(1.5, num(alto, zona.alto))),
      ...(productoId ? { productoId } : {}),
      ...(Number.isFinite(precioLaminaNum) && precioLaminaNum > 0
        ? { precioDetectado: precioLaminaNum }
        : {}),
    }
    const ok = await onGuardar(actualizada)
    setGuardando(false)
    if (ok) onCerrar()
    else setError('No se pudo guardar. Revisá la conexión e intentá de nuevo.')
  }

  const eliminar = async () => {
    if (!confirmandoEliminar) {
      setConfirmandoEliminar(true)
      return
    }
    if (guardando) return
    setGuardando(true)
    setError(null)
    const ok = await onEliminar()
    setGuardando(false)
    if (ok) onCerrar()
    else setError('No se pudo eliminar la zona.')
  }

  return (
    <>
      <div
        ref={ventanaRef}
        role="dialog"
        aria-label="Zona de la carta"
        className="fixed z-[70] w-[calc(100vw-1.5rem)] max-w-sm rounded-2xl border border-stone-200 bg-white/97 backdrop-blur-xs p-4 shadow-2xl max-h-[92dvh] overflow-y-auto space-y-3"
        style={posicion ? { left: posicion.x, top: posicion.y } : { right: 16, bottom: 96 }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div
          className="flex items-center justify-between gap-2 cursor-move touch-none select-none"
          onPointerDown={iniciarArrastre}
          onPointerMove={moverArrastre}
          onPointerUp={terminarArrastre}
          onPointerCancel={terminarArrastre}
        >
          <p className="min-w-0 truncate text-[11px] font-extrabold uppercase tracking-wider text-[#2A6348]">
            {tituloHoja.trim() || 'Zona'}
            <span className="ml-1 font-semibold normal-case tracking-normal text-stone-400">· admin</span>
          </p>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="shrink-0 rounded-full p-1.5 text-stone-400 hover:bg-stone-100 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div>
          <label htmlFor="carta-admin-nombre" className={claseLabel}>Plato</label>
          <input
            id="carta-admin-nombre"
            type="text"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            maxLength={80}
            className={claseInput}
          />
        </div>

        {zona.opciones && zona.opciones.length > 0 ? (
          <p className="rounded-xl bg-stone-50 border border-stone-200 px-3 py-2 text-[11px] font-semibold text-stone-600">
            Zona con variantes — los productos de cada variante se asignan en el editor de la hoja.
          </p>
        ) : (
          <>
            <div>
              <span className={claseLabel}>Producto</span>
              <button
                type="button"
                onClick={() => setBuscadorAbierto(true)}
                className={`${claseInput} flex cursor-pointer items-center justify-between gap-2 text-left`}
              >
                <span className="min-w-0 truncate">
                  {productoElegido
                    ? `${productoElegido.nombre} · ${formatearPrecio(productoElegido.precio)}`
                    : 'Sin vincular'}
                </span>
                <ChevronDown size={15} className="shrink-0 text-stone-400" />
              </button>
            </div>

            <div>
              <label htmlFor="carta-admin-precio" className={claseLabel}>
                Precio en lámina
              </label>
              <input
                id="carta-admin-precio"
                type="number"
                inputMode="numeric"
                min={0}
                value={precioLamina}
                onChange={(e) => setPrecioLamina(e.target.value)}
                placeholder="Sin precio en lámina"
                className={claseInput}
              />
              {productoElegido && (
                <p className="mt-1.5 text-[11px] font-semibold text-stone-500">
                  Catálogo: <strong className="text-stone-800">{formatearPrecio(productoElegido.precio)}</strong>
                  {precioCambia ? (
                    <button
                      type="button"
                      disabled={guardando}
                      onClick={() => void (async () => {
                        setGuardando(true)
                        const ok = await onUsarPrecioLamina(productoElegido.id, precioLaminaNum)
                        setGuardando(false)
                        if (!ok) setError('No se pudo actualizar el precio del producto.')
                      })()}
                      className="ml-2 rounded-full bg-[#2A6348] hover:bg-[#22503a] text-white px-2.5 py-1 text-[10px] font-extrabold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Usar {formatearPrecio(precioLaminaNum)}
                    </button>
                  ) : null}
                </p>
              )}
            </div>
          </>
        )}

        <div>
          <span className={claseLabel}>Posición y tamaño (%)</span>
          <div className="grid grid-cols-4 gap-1.5">
            {([
              ['X', x, setX],
              ['Y', y, setY],
              ['Ancho', ancho, setAncho],
              ['Alto', alto, setAlto],
            ] as const).map(([etiqueta, valor, setter]) => (
              <label key={etiqueta} className="block">
                <span className="block text-[9px] font-bold uppercase text-stone-400 mb-0.5">{etiqueta}</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.5"
                  value={valor}
                  onChange={(e) => setter(e.target.value)}
                  aria-label={etiqueta}
                  className="w-full rounded-lg border border-stone-200 bg-stone-50 px-1 py-1.5 text-center text-xs font-bold text-stone-900 outline-none focus:border-[#2A6348] focus:bg-white"
                />
              </label>
            ))}
          </div>
        </div>

        {error && (
          <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-[11px] font-semibold text-rose-700">
            {error}
          </p>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => void eliminar()}
            disabled={guardando}
            className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-2.5 text-[11px] font-extrabold transition-colors cursor-pointer disabled:opacity-50 ${
              confirmandoEliminar
                ? 'bg-rose-600 text-white hover:bg-rose-700'
                : 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
            }`}
          >
            <Trash2 size={13} />
            {confirmandoEliminar ? '¿Seguro?' : 'Eliminar'}
          </button>
          <button
            type="button"
            onClick={() => void guardar()}
            disabled={guardando}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2A6348] hover:bg-[#22503a] px-4 py-2.5 text-sm font-extrabold text-white shadow-sm transition-colors cursor-pointer disabled:opacity-50"
          >
            {guardando ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
            Guardar
          </button>
        </div>
      </div>
      {buscadorAbierto && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/45 p-3"
          onClick={() => setBuscadorAbierto(false)}
        >
          <div
            className="flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-stone-200 p-3">
              <Search size={16} className="shrink-0 text-stone-400" />
              <input
                autoFocus
                type="text"
                value={textoBusqueda}
                onChange={(e) => setTextoBusqueda(e.target.value)}
                placeholder="Buscar producto..."
                aria-label="Buscar producto"
                className="min-w-0 flex-1 text-sm font-semibold outline-none placeholder:text-stone-400"
              />
              <button
                type="button"
                onClick={() => setBuscadorAbierto(false)}
                aria-label="Cerrar buscador"
                className="shrink-0 rounded-full p-1.5 text-stone-400 hover:bg-stone-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="overflow-y-auto">
              <button
                type="button"
                onClick={() => {
                  setProductoId('')
                  setBuscadorAbierto(false)
                }}
                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-stone-50 cursor-pointer ${!productoId ? 'bg-emerald-50 font-bold' : ''}`}
              >
                <span>Sin vincular</span>
                {!productoId && <Check size={15} className="text-[#2A6348]" />}
              </button>
              {gruposBuscador.map((grupo) => (
                <div key={grupo.id}>
                  <p className="bg-stone-50 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-stone-400">
                    {grupo.nombre}
                  </p>
                  {grupo.items.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setProductoId(p.id)
                        setBuscadorAbierto(false)
                      }}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-emerald-50 cursor-pointer ${p.id === productoId ? 'bg-emerald-50 font-bold' : ''}`}
                    >
                      <span className="min-w-0 truncate">
                        {p.nombre}
                        {p.activo === false && (
                          <span className="ml-1 text-[10px] font-bold text-rose-500">inactivo</span>
                        )}
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <span className="text-xs font-bold tabular-nums text-stone-500">
                          {formatearPrecio(p.precio)}
                        </span>
                        {p.id === productoId && <Check size={15} className="text-[#2A6348]" />}
                      </span>
                    </button>
                  ))}
                </div>
              ))}
              {productosFiltrados.length === 0 && (
                <p className="px-3 py-6 text-center text-xs font-semibold text-stone-400">
                  Sin resultados
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </>  )
}