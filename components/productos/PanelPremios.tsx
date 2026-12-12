'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Edit2, Gift, Loader2, Package, Plus, Trash2, X } from 'lucide-react'
import { usarPedidos } from '@/contexto/PedidosContexto'

interface Premio {
  id: string
  producto_id: string
  producto_nombre: string
  precio_puntos: number
  stock: number | null
  canjes: number
  activo: boolean
  orden: number
}

interface FormularioPremio {
  productoId: string
  precioPuntos: string
  stock: string
  activo: boolean
}

const FORM_VACIO: FormularioPremio = { productoId: '', precioPuntos: '', stock: '', activo: true }

function formatearChefsitos(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString('es-AR')
}

export default function PanelPremios() {
  const { productos, categorias } = usarPedidos()
  const [premios, setPremios] = useState<Premio[]>([])
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [editando, setEditando] = useState<Premio | null>(null)
  const [form, setForm] = useState<FormularioPremio>(FORM_VACIO)

  const cargar = useCallback(async () => {
    setCargando(true)
    setError('')
    try {
      const res = await fetch('/api/admin/premios', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos cargar los premios.')
      setPremios(Array.isArray(data?.premios) ? data.premios : [])
    } catch (err: any) {
      setError(err?.message || 'No pudimos cargar los premios.')
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const mapaCategorias = useMemo(() => {
    const mapa: Record<string, string> = {}
    for (const categoria of categorias) mapa[categoria.id] = categoria.nombre
    return mapa
  }, [categorias])

  const productosDisponibles = useMemo(() => {
    const ocupados = new Set(premios.map((p) => p.producto_id))
    return productos
      .filter((p) => p.activo !== false)
      .filter((p) => !ocupados.has(p.id) || p.id === editando?.producto_id)
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }, [productos, premios, editando])

  const reiniciarFormulario = () => {
    setEditando(null)
    setForm(FORM_VACIO)
  }

  const seleccionarParaEditar = (premio: Premio) => {
    setEditando(premio)
    setForm({
      productoId: premio.producto_id,
      precioPuntos: String(premio.precio_puntos),
      stock: premio.stock === null ? '' : String(premio.stock),
      activo: premio.activo,
    })
    setError('')
    setOk('')
  }

  const guardar = async (evento: React.FormEvent) => {
    evento.preventDefault()
    setError('')
    setOk('')

    const precio = Math.floor(Number(form.precioPuntos))
    if (!editando && !form.productoId) {
      setError('Elegí un producto del catálogo.')
      return
    }
    if (!Number.isFinite(precio) || precio <= 0) {
      setError('El precio en Chefsitos tiene que ser mayor a 0.')
      return
    }

    setGuardando(true)
    try {
      const res = await fetch('/api/admin/premios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          editando
            ? {
                accion: 'actualizar',
                id: editando.id,
                precioPuntos: precio,
                stock: form.stock.trim() === '' ? null : Number(form.stock),
                activo: form.activo,
              }
            : {
                accion: 'crear',
                productoId: form.productoId,
                productoNombre: productos.find((p) => p.id === form.productoId)?.nombre ?? '',
                precioPuntos: precio,
                stock: form.stock.trim() === '' ? null : Number(form.stock),
                activo: form.activo,
              }
        ),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos guardar el premio.')
      setOk(editando ? 'Premio actualizado.' : 'Premio agregado.')
      reiniciarFormulario()
      await cargar()
    } catch (err: any) {
      setError(err?.message || 'No pudimos guardar el premio.')
    } finally {
      setGuardando(false)
    }
  }

  const cambiarActivo = async (premio: Premio) => {
    setError('')
    setOk('')
    try {
      const res = await fetch('/api/admin/premios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accion: 'actualizar',
          id: premio.id,
          precioPuntos: premio.precio_puntos,
          stock: premio.stock,
          activo: !premio.activo,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos actualizar el premio.')
      await cargar()
    } catch (err: any) {
      setError(err?.message || 'No pudimos actualizar el premio.')
    }
  }

  const eliminar = async (premio: Premio) => {
    const mensaje = premio.canjes > 0
      ? `«${premio.producto_nombre}» ya se canjeó ${premio.canjes} vez/veces. Se va a pausar para no perder el historial. ¿Seguir?`
      : `¿Quitar «${premio.producto_nombre}» de los premios?`
    if (!window.confirm(mensaje)) return

    setError('')
    setOk('')
    try {
      const res = await fetch('/api/admin/premios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'eliminar', id: premio.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos quitar el premio.')
      setOk(data?.desactivado ? 'El premio quedó pausado.' : 'Premio quitado.')
      if (editando?.id === premio.id) reiniciarFormulario()
      await cargar()
    } catch (err: any) {
      setError(err?.message || 'No pudimos quitar el premio.')
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Listado (2/3) */}
      <div className="lg:col-span-2 space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-sm rounded-2xl p-4 transition-colors">
          <div className="flex items-start gap-3">
            <span className="p-2 bg-chefsy/10 dark:bg-chefsy-400/20 text-chefsy dark:text-chefsy-400 rounded-xl shrink-0">
              <Gift size={18} />
            </span>
            <div>
              <h2 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">Premios de Chefsitos</h2>
              <p className="text-[11px] text-slate-400 leading-relaxed mt-0.5">
                Los elige el cliente desde la carta. El canje entra a Pedidos como un pedido de $0 para que cocina lo prepare.
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
            {error}
          </div>
        )}
        {ok && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
            <Check size={14} /> {ok}
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-sm rounded-2xl overflow-hidden transition-colors">
          {cargando ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs font-semibold text-slate-400">
              <Loader2 size={16} className="animate-spin" /> Cargando premios...
            </div>
          ) : premios.length === 0 ? (
            <div className="text-center py-12 px-6 text-gray-400 dark:text-slate-500">
              <Gift size={32} className="mx-auto text-slate-300 dark:text-slate-600 mb-2" />
              <p className="text-sm font-bold text-slate-600 dark:text-slate-300">Todavía no hay premios</p>
              <p className="text-xs mt-1">Elegí un producto y poné cuántos Chefsitos cuesta.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[560px]">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800 text-[10px] font-bold text-slate-400 dark:text-slate-300 uppercase tracking-wider">
                    <th className="px-4 py-3">Producto</th>
                    <th className="px-4 py-3">Chefsitos</th>
                    <th className="px-4 py-3">Stock</th>
                    <th className="px-4 py-3">Canjes</th>
                    <th className="px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50 dark:divide-slate-800/40 text-xs">
                  {premios.map((premio) => (
                    <tr
                      key={premio.id}
                      className={`hover:bg-slate-50/60 dark:hover:bg-slate-800/20 transition-colors ${
                        editando?.id === premio.id ? 'bg-amber-50/40 dark:bg-amber-950/20' : ''
                      }`}
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-800 dark:text-slate-100">{premio.producto_nombre}</p>
                        <span className={`inline-flex mt-1 items-center gap-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full ${
                          premio.activo
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                        }`}>
                          {premio.activo ? 'Activo' : 'Pausado'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-black text-chefsy dark:text-chefsy-400 tabular-nums">
                        {formatearChefsitos(premio.precio_puntos)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 tabular-nums">
                        {premio.stock === null ? 'Sin límite' : premio.stock}
                      </td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400 tabular-nums">{premio.canjes}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => seleccionarParaEditar(premio)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-all"
                            title="Editar"
                          >
                            <Edit2 size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => cambiarActivo(premio)}
                            className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[10px] font-bold text-slate-500 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-all"
                            title={premio.activo ? 'Pausar' : 'Activar'}
                          >
                            {premio.activo ? 'Pausar' : 'Activar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => eliminar(premio)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50/50 dark:hover:text-red-400 dark:hover:border-red-900/60 dark:hover:bg-red-950/20 transition-all"
                            title="Eliminar"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Formulario (1/3) */}
      <div className="space-y-4">
        <form
          onSubmit={guardar}
          className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 shadow-sm rounded-2xl p-5 space-y-4 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              {editando ? 'Editar premio' : 'Nuevo premio'}
            </h3>
            {editando && (
              <button
                type="button"
                onClick={reiniciarFormulario}
                className="flex items-center gap-1 text-[10px] font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X size={12} /> Cancelar
              </button>
            )}
          </div>

          {editando ? (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Producto</p>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 mt-0.5">{editando.producto_nombre}</p>
            </div>
          ) : (
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 dark:text-slate-350 uppercase tracking-wider block">Producto del catálogo</label>
              <select
                value={form.productoId}
                onChange={(e) => setForm({ ...form, productoId: e.target.value })}
                className="w-full border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-chefsy focus:border-transparent bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-100"
              >
                <option value="">Elegí un producto...</option>
                {productosDisponibles.map((producto) => (
                  <option key={producto.id} value={producto.id}>
                    {producto.nombre}{mapaCategorias[producto.categoriaId] ? ` — ${mapaCategorias[producto.categoriaId]}` : ''}
                  </option>
                ))}
              </select>
              {productosDisponibles.length === 0 && (
                <p className="text-[10px] text-amber-700 dark:text-amber-400">
                  No hay productos libres. Agregá productos en «Productos y Combos» o quitá un premio existente.
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 dark:text-slate-350 uppercase tracking-wider block">Precio en Chefsitos</label>
              <input
                type="number"
                inputMode="numeric"
                min="1"
                value={form.precioPuntos}
                onChange={(e) => setForm({ ...form, precioPuntos: e.target.value })}
                placeholder="500"
                className="w-full border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-chefsy focus:border-transparent bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-100"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 dark:text-slate-350 uppercase tracking-wider block">Stock del premio</label>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={form.stock}
                onChange={(e) => setForm({ ...form, stock: e.target.value })}
                placeholder="Sin límite"
                className="w-full border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-chefsy focus:border-transparent bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-100"
              />
            </div>
          </div>
          <p className="text-[10px] text-slate-400 leading-relaxed">
            Dejá el stock vacío si no querés limitar cuántas veces se puede canjear.
          </p>

          <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 cursor-pointer">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">Visible en la carta</span>
            <input
              type="checkbox"
              checked={form.activo}
              onChange={(e) => setForm({ ...form, activo: e.target.checked })}
              className="h-4 w-4 accent-[#2A6348]"
            />
          </label>

          <button
            type="submit"
            disabled={guardando}
            className="w-full bg-chefsy hover:bg-chefsy-700 disabled:opacity-60 text-white font-bold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all"
          >
            {guardando ? <Loader2 size={14} className="animate-spin" /> : editando ? <Check size={14} /> : <Plus size={14} />}
            {guardando ? 'Guardando...' : editando ? 'Guardar cambios' : 'Agregar premio'}
          </button>
        </form>

        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
            <Package size={15} className="text-chefsy dark:text-chefsy-400" /> Cómo funciona
          </div>
          <ul className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1 list-disc pl-4">
            <li>El cliente junta Chefsitos al comprar, con su teléfono.</li>
            <li>Para canjear, crea un PIN de 4 dígitos (solo después de un pedido entregado).</li>
            <li>El canje entra a Pedidos con total $0 y método «puntos».</li>
            <li>Si el pedido se cancela, los Chefsitos vuelven a la cuenta.</li>
          </ul>
        </div>
      </div>
    </div>
  )
}
