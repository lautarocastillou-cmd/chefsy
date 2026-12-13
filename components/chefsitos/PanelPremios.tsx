'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Check,
  Gift,
  Loader2,
  Package,
  Pause,
  Play,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { usarCatalogo } from '@/contexto/CatalogoContexto'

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

const numero = new Intl.NumberFormat('es-AR')

function formatearChefsitos(valor: number): string {
  return numero.format(Math.round(Number(valor) || 0))
}

export default function PanelPremios({onCambio}:{onCambio?:()=>void}={}) {
  const { productos, categorias } = usarCatalogo()
  const [premios, setPremios] = useState<Premio[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [precios, setPrecios] = useState<Record<string, string>>({})
  const [guardandoId, setGuardandoId] = useState<string | null>(null)

  const cargar = useCallback(async () => {
    setCargando(true)
    setError('')
    try {
      const res = await fetch('/api/admin/premios', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos cargar los premios.')
      const lista: Premio[] = Array.isArray(data?.premios) ? data.premios : []
      setPremios(lista)
      const mapa: Record<string, string> = {}
      for (const premio of lista) {
        if (premio.producto_id) mapa[premio.producto_id] = String(premio.precio_puntos)
      }
      setPrecios(mapa)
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

  const premioPorProducto = useMemo(() => {
    const mapa: Record<string, Premio> = {}
    for (const premio of premios) mapa[premio.producto_id] = premio
    return mapa
  }, [premios])

  const productosFiltrados = useMemo(() => {
    const texto = busqueda.trim().toLowerCase()
    return productos
      .filter((p) => p.activo !== false)
      .filter((p) => (texto ? p.nombre.toLowerCase().includes(texto) : true))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }, [productos, busqueda])

  const guardarPrecio = async (productoId: string) => {
    setError('')
    setOk('')
    const producto = productos.find((p) => p.id === productoId)
    if (!producto) return

    const bruto = Math.floor(Number(precios[productoId]))
    if (!Number.isFinite(bruto) || bruto < 0) {
      setError('El precio en Chefsitos tiene que ser 0 o más.')
      return
    }

    const existente = premioPorProducto[productoId]

    // 0 en un producto que todavía no es premio: no hay nada que pausar.
    if (bruto === 0 && !existente) {
      setOk(producto.nombre + ' no se puede canjear: poné un precio en Chefsitos.')
      return
    }

    setGuardandoId(productoId)
    try {
      const res = await fetch('/api/admin/premios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          existente
            ? {
                accion: 'actualizar',
                id: existente.id,
                precioPuntos: bruto > 0 ? bruto : existente.precio_puntos,
                stock: existente.stock,
                activo: bruto > 0 ? existente.activo : false,
              }
            : {
                accion: 'crear',
                productoId,
                productoNombre: producto.nombre,
                precioPuntos: bruto,
                stock: null,
                activo: true,
              }
        ),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos guardar el premio.')
      setOk(
        bruto > 0
          ? producto.nombre + ' quedó en ' + formatearChefsitos(bruto) + ' Chefsitos.'
          : producto.nombre + ' ya no se puede canjear.'
      )
      await cargar()
      onCambio?.()
    } catch (err: any) {
      setError(err?.message || 'No pudimos guardar el premio.')
    } finally {
      setGuardandoId(null)
    }
  }

  const alternarActivo = async (premio: Premio) => {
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
      onCambio?.()
    } catch (err: any) {
      setError(err?.message || 'No pudimos actualizar el premio.')
    }
  }

  const quitar = async (premio: Premio) => {
    const mensaje =
      premio.canjes > 0
        ? '«' + premio.producto_nombre + '» ya se canjeó ' + premio.canjes + ' vez/veces. Se va a pausar para no perder el historial. ¿Seguir?'
        : '¿Quitar «' + premio.producto_nombre + '» de los premios?'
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
      await cargar()
      onCambio?.()
    } catch (err: any) {
      setError(err?.message || 'No pudimos quitar el premio.')
    }
  }

  const activos = premios.filter((p) => p.activo).length

  return (
    <div className="space-y-4">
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

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        {/* Catalogo: se le pone el precio en Chefsitos a cada producto */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-800 focus-within:ring-2 focus-within:ring-chefsy/50">
            <Search size={16} className="shrink-0 text-slate-400" />
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar un producto del catalogo..."
              className="w-full bg-transparent text-sm text-slate-700 outline-none placeholder:text-slate-400 dark:text-slate-100"
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => setBusqueda('')}
                className="shrink-0 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                aria-label="Limpiar busqueda"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {cargando ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-10 text-xs font-semibold text-slate-400 dark:border-slate-700 dark:bg-slate-900">
              <Loader2 size={16} className="animate-spin" /> Cargando catalogo...
            </div>
          ) : productosFiltrados.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center dark:border-slate-700 dark:bg-slate-900">
              <Package size={28} className="mx-auto mb-2 text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                {busqueda ? 'Ningun producto coincide' : 'Todavia no hay productos'}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {busqueda ? 'Proba con otro nombre.' : 'Carga el catalogo en Productos.'}
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {productosFiltrados.map((producto) => {
                const premio = premioPorProducto[producto.id]
                const valor = precios[producto.id] ?? ''
                const esPremio = Boolean(premio)
                return (
                  <li
                    key={producto.id}
                    className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm transition-colors dark:border-slate-700 dark:bg-slate-900 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-800 dark:text-slate-100">
                        {producto.nombre}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                        {mapaCategorias[producto.categoriaId] && <span>{mapaCategorias[producto.categoriaId]}</span>}
                        <span>${numero.format(Number(producto.precio) || 0)}</span>
                        {esPremio && (
                          <span
                            className={
                              'rounded-full px-1.5 py-0.5 font-bold uppercase ' +
                              (premio.activo
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400'
                                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400')
                            }
                          >
                            {premio.activo ? 'Canjeable' : 'Pausado'}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          inputMode="numeric"
                          min="0"
                          step="10"
                          value={valor}
                          onChange={(e) => setPrecios({ ...precios, [producto.id]: e.target.value })}
                          placeholder="0"
                          aria-label={'Precio en Chefsitos de ' + producto.nombre}
                          className="w-16 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5 text-right text-sm font-bold text-slate-700 outline-none focus:border-chefsy focus:ring-2 focus:ring-chefsy/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:w-20 sm:px-2.5"
                        />
                        <span className="text-[11px] font-bold text-slate-400">pts</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => guardarPrecio(producto.id)}
                        disabled={guardandoId === producto.id}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-chefsy px-2.5 py-1.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-chefsy-700 active:scale-95 disabled:opacity-60 sm:px-3"
                      >
                        {guardandoId === producto.id ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Save size={13} />
                        )}
                        <span className="hidden sm:inline">Guardar</span>
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {/* Premios ya cargados */}
        <div className="space-y-3 lg:sticky lg:top-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <span className="p-2 bg-chefsy/10 text-chefsy dark:text-chefsy-400 rounded-xl">
                <Gift size={17} />
              </span>
              <div>
                <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
                  Premios cargados
                </h3>
                <p className="text-[11px] text-slate-400">
                  {activos} canjeable{activos === 1 ? '' : 's'} de {premios.length}
                </p>
              </div>
            </div>

            {premios.length === 0 ? (
              <p className="mt-3 rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-400 dark:bg-slate-800/60">
                Todavia no hay premios. Ponele un precio en Chefsitos a un producto del catalogo.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {premios.map((premio) => (
                  <li
                    key={premio.id}
                    className="rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                          {premio.producto_nombre}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {formatearChefsitos(premio.precio_puntos)} pts ·{' '}
                          {premio.stock === null ? 'sin limite' : 'stock ' + premio.stock}
                          {premio.canjes > 0 ? ' · ' + premio.canjes + ' canje(s)' : ''}
                        </p>
                      </div>
                      <span className="shrink-0 text-sm font-black text-chefsy dark:text-chefsy-400">
                        {formatearChefsitos(premio.precio_puntos)}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => alternarActivo(premio)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-bold text-slate-500 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        {premio.activo ? <Pause size={11} /> : <Play size={11} />}
                        {premio.activo ? 'Pausar' : 'Activar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => quitar(premio)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-bold text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:hover:border-red-900/60 dark:hover:bg-red-950/20 dark:hover:text-red-400"
                      >
                        <Trash2 size={11} /> Quitar
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
              <Package size={15} className="text-chefsy dark:text-chefsy-400" /> Como funciona
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] text-slate-500 dark:text-slate-400">
              <li>El cliente junta Chefsitos al comprar, con su telefono.</li>
              <li>Para canjear, crea un PIN de 4 digitos (despues de un pedido entregado).</li>
              <li>El canje entra a Pedidos con total $0 y metodo «puntos».</li>
              <li>Si el pedido se cancela, los Chefsitos vuelven a la cuenta.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}
