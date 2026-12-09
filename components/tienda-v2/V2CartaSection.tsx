'use client'

import React, { useMemo, useState } from 'react'
import Image from 'next/image'
import {
  Search,
  X,
  Plus,
  Minus,
  AlertCircle,
  RefreshCw,
  Clock,
  Gift,
  Sparkles,
  Utensils,
} from 'lucide-react'
import type { CategoriaCatalogo, MetaProducto, ProductoCatalogo } from '@/tipos/catalogo'
import type { EstadoPromoFlash } from '@/lib/promo-flash'
import { esProductoPromo } from '@/tipos/promo'
import { formatearPrecio, optimizarUrlImagen } from '@/lib/utils'
import { OBTENER_DETALLES_CATEGORIA, OBTENER_DETALLES_COMPLEMENTARIOS, resolverImagen } from '@/lib/tienda-helpers'

const ICONOS_VERIFICADOS: Record<string, string> = {
  todos: '/burger-icon.png',
  lomos: '/lomos-icon.png',
  milas: '/lomos-icon.png',
  'cat-1780506096615': '/lomos-icon.png',
  'lomos-y-milas': '/lomos-icon.png',
  zapping: '/zapping-icon.png',
  patys: '/patys-icon.png',
  'cat-1781570568487': '/patys-icon.png',
  pizzas: '/pizzas-icon.png',
  'mila-al-plato': '/mila-plato-icon.png',
  'tartas-xl': '/tartas-icon.png',
  bebidas: '/bebidas-icon.png',
  promos: '/promos-icon.png',
  combos: '/promos-icon.png',
  'cat-1781574714354': '/papas-icon.png',
  papas: '/papas-icon.png',
  'porciones-de-papas': '/papas-icon.png',
}

function obtenerIconoCategoriaSeguro(catId: string, nombre?: string): string {
  if (ICONOS_VERIFICADOS[catId]) return ICONOS_VERIFICADOS[catId]
  const n = (nombre || '').toLowerCase()
  if (n.includes('lomo')) return '/lomos-icon.png'
  if (n.includes('mila') && n.includes('plato')) return '/mila-plato-icon.png'
  if (n.includes('mila')) return '/lomos-icon.png'
  if (n.includes('zapping')) return '/zapping-icon.png'
  if (n.includes('burger')) return '/burger-icon.png'
  if (n.includes('paty')) return '/patys-icon.png'
  if (n.includes('pizza')) return '/pizzas-icon.png'
  if (n.includes('tarta')) return '/tartas-icon.png'
  if (n.includes('bebida')) return '/bebidas-icon.png'
  if (n.includes('papa')) return '/papas-icon.png'
  if (n.includes('promo') || n.includes('combo')) return '/promos-icon.png'
  return '/burger-icon.png'
}

function extraerPrimeraFoto(url?: string | null): string {
  if (!url) return ''
  const primera = url.split('|')[0]?.trim() || ''
  return resolverImagen(primera)
}

interface V2ProductCardProps {
  producto: ProductoCatalogo
  meta?: MetaProducto
  promoDelDiaActiva: boolean
  estaCerrado: boolean
  onAbrirModal: (producto: ProductoCatalogo, triggerEl?: HTMLElement | null) => void
  onAgregarRapido: (producto: ProductoCatalogo, triggerEl?: HTMLElement | null) => void
}

function V2ProductCard({
  producto,
  meta,
  promoDelDiaActiva,
  estaCerrado,
  onAbrirModal,
  onAgregarRapido,
}: V2ProductCardProps) {
  const [imgFallida, setImgFallida] = useState(false)

  const detalles = useMemo(
    () => OBTENER_DETALLES_COMPLEMENTARIOS(producto.categoriaId, producto.nombre, producto.id),
    [producto.categoriaId, producto.nombre, producto.id]
  )

  const nombrePublico = meta?.nombre_publico?.trim() || producto.nombre
  const descripcion =
    meta?.descripcion_publica?.trim() ||
    detalles.desc ||
    OBTENER_DETALLES_CATEGORIA(producto.categoriaId).subtitulo

  const imagenRaw = extraerPrimeraFoto(meta?.imagen_url) || extraerPrimeraFoto(detalles.img)
  const tieneFotoReal = Boolean(imagenRaw) && !imgFallida
  const iconoFallback = obtenerIconoCategoriaSeguro(producto.categoriaId, nombrePublico)

  const agotado =
    !producto.activo ||
    (typeof producto.stock === 'number' && producto.stock <= 0)
  const pocasUnidades =
    !agotado && typeof producto.stock === 'number' && producto.stock > 0 && producto.stock <= 5

  const incluyeBebidaGratis = esProductoPromo(
    producto.id,
    producto.nombre,
    promoDelDiaActiva,
    producto.esCombo,
    producto.categoriaId
  )

  const requierePersonalizacion =
    incluyeBebidaGratis ||
    (Array.isArray(producto.modificadoresIds) && producto.modificadoresIds.length > 0)

  const handleQuickAction = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (agotado) return
    if (!requierePersonalizacion && !estaCerrado) {
      onAgregarRapido(producto, e.currentTarget)
      return
    }
    onAbrirModal(producto, e.currentTarget)
  }

  let badgeTexto: string | null = null
  let badgeEstilo = 'bg-[#0F513B] text-[#F3ECE0]'
  if (agotado) {
    badgeTexto = 'Agotado'
    badgeEstilo = 'bg-[#131B17] text-white'
  } else if (pocasUnidades) {
    badgeTexto = `Últimas ${producto.stock}`
    badgeEstilo = 'bg-[#FFB81C] text-[#131B17]'
  } else if (producto.esCombo) {
    badgeTexto = 'Combo'
    badgeEstilo = 'bg-[#0F513B] text-[#F3ECE0]'
  } else if (incluyeBebidaGratis) {
    badgeTexto = '+ Bebida gratis'
    badgeEstilo = 'bg-[#FFB81C] text-[#131B17]'
  }

  return (
    <article
      className={`group relative flex flex-col justify-between min-h-[340px] sm:min-h-[370px] w-full rounded-[26px] overflow-hidden bg-white border-2 border-[#131B17]/10 p-5 sm:p-6 shadow-[0_8px_24px_rgba(19,27,23,0.06)] transition-transform duration-300 hover:-translate-y-1 ${
        agotado ? 'opacity-75' : ''
      }`}
    >
      {/* Franja damero estilo CRAV en verde Chefsy + blanco */}
      <div
        aria-hidden="true"
        className="v2-checker-strip absolute left-0 top-1/2 -translate-y-1/2 w-[108%] z-10 pointer-events-none"
      >
        <div className="flex w-full h-9 sm:h-11">
          {Array.from({ length: 12 }).map((_, i) => (
            <div
              key={`row1-${i}`}
              className={`h-full w-[8.3333%] ${
                i % 2 === 0 ? 'bg-[#0F513B]' : 'bg-white'
              }`}
            />
          ))}
        </div>
        <div className="flex w-full h-9 sm:h-11">
          {Array.from({ length: 12 }).map((_, i) => (
            <div
              key={`row2-${i}`}
              className={`h-full w-[8.3333%] ${
                i % 2 === 0 ? 'bg-white' : 'bg-[#0F513B]'
              }`}
            />
          ))}
        </div>
      </div>

      {/* Fila superior: Badge único + Botón circular + */}
      <div className="relative z-20 flex items-start justify-between gap-2">
        <div>
          {badgeTexto && (
            <span
              className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wide border border-[#131B17]/10 ${badgeEstilo}`}
            >
              {badgeTexto}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleQuickAction}
          disabled={agotado}
          aria-label={
            agotado
              ? `${nombrePublico} agotado`
              : requierePersonalizacion
                ? `Personalizar ${nombrePublico}`
                : `Agregar ${nombrePublico} al carrito`
          }
          className={`w-11 h-11 rounded-full flex items-center justify-center border-2 border-white shadow-md transition-transform duration-200 ${
            agotado
              ? 'bg-stone-300 text-stone-600 cursor-not-allowed'
              : 'bg-[#FFB81C] hover:bg-[#E58E00] text-[#131B17] hover:scale-105 active:scale-95 cursor-pointer'
          }`}
        >
          <Plus className="w-5 h-5 stroke-[2.6]" aria-hidden="true" />
        </button>
      </div>

      {/* Visual central del plato */}
      <div className="relative z-20 flex-1 flex items-center justify-center my-3">
        <button
          type="button"
          onClick={(e) => onAbrirModal(producto, e.currentTarget)}
          aria-label={`Ver detalles y pedir ${nombrePublico}`}
          className="relative flex items-center justify-center cursor-pointer rounded-2xl focus-visible:outline-[#0F513B]"
        >
          {tieneFotoReal ? (
            <div className="w-44 h-44 sm:w-48 sm:h-48 rounded-2xl overflow-hidden bg-white p-1.5 border-2 border-[#0F513B]/15 shadow-[0_12px_28px_rgba(19,27,23,0.16)] transition-transform duration-300 group-hover:scale-[1.03]">
              <Image
                src={optimizarUrlImagen(imagenRaw, 600)}
                alt={nombrePublico}
                width={320}
                height={320}
                onError={() => setImgFallida(true)}
                className="w-full h-full object-cover rounded-xl"
              />
            </div>
          ) : (
            <div className="w-36 h-36 sm:w-40 sm:h-40 rounded-3xl bg-[#FFFDF8] p-4 border-2 border-[#0F513B]/20 shadow-[0_10px_24px_rgba(19,27,23,0.14)] flex flex-col items-center justify-center gap-1.5 transition-transform duration-300 group-hover:scale-[1.04]">
              <Image
                src={iconoFallback}
                alt=""
                width={104}
                height={104}
                className="w-24 h-24 object-contain"
              />
            </div>
          )}
        </button>
      </div>

      {/* Detalles rápidos en hover (desktop, superficie sólida sin backdrop-blur) */}
      <div className="hidden sm:block pointer-events-none absolute left-4 right-4 bottom-20 z-30 opacity-0 translate-y-2 transition-[opacity,transform] duration-200 group-hover:opacity-100 group-hover:translate-y-0">
        <div className="rounded-2xl border-2 border-[#0F513B]/15 bg-[#FFFDF8] px-3.5 py-2.5 shadow-lg">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0F513B]">
            Detalles rápidos
          </p>
          <p className="text-xs text-[#131B17]/85 mt-0.5 line-clamp-2 leading-snug">
            {descripcion}
          </p>
        </div>
      </div>

      {/* Fila inferior: Nombre + Precio */}
      <div className="relative z-20 pt-2 border-t border-[#131B17]/10">
        <button
          type="button"
          onClick={(e) => onAbrirModal(producto, e.currentTarget)}
          className="w-full flex items-baseline justify-between gap-3 text-left cursor-pointer group/btn"
        >
          <span className="min-w-0 flex-1 v2-font-memoirs text-[26px] sm:text-[30px] leading-[1.02] text-[#0F513B] group-hover/btn:text-[#146C4B] break-words line-clamp-2">
            {nombrePublico}
          </span>
          <span className="shrink-0 v2-font-memoirs text-[26px] sm:text-[30px] leading-none text-[#131B17] tabular-nums">
            {formatearPrecio(producto.precio)}
          </span>
        </button>

        {/* Descripción breve en mobile */}
        <p className="sm:hidden mt-1 text-xs text-[#131B17]/75 line-clamp-2 leading-snug">
          {descripcion}
        </p>
      </div>
    </article>
  )
}

interface V2CartaSectionProps {
  estaListoCatalogo: boolean
  categoriasActivas: CategoriaCatalogo[]
  productosFiltrados: ProductoCatalogo[]
  totalProductosActivos: number
  categoriaSeleccionada: string
  busqueda: string
  sugerenciaBusqueda: string | null
  metadata: Record<string, MetaProducto>
  promoDelDiaActiva: boolean
  estadoPromoFlash: EstadoPromoFlash | null
  estaCerrado: boolean
  mensajeCierre: string
  errorMetadata: string | null
  cargandoMetadata: boolean
  onReintentarMetadata: () => void
  onBusquedaChange: (valor: string) => void
  onSeleccionarCategoria: (catId: string) => void
  onLimpiarFiltros: () => void
  onAbrirModal: (producto: ProductoCatalogo, triggerEl?: HTMLElement | null) => void
  onAgregarRapido: (producto: ProductoCatalogo, triggerEl?: HTMLElement | null) => void
  onAgregarPromoFlash: (cantidad: number, triggerEl?: HTMLElement | null) => void
}

export default function V2CartaSection({
  estaListoCatalogo,
  categoriasActivas,
  productosFiltrados,
  totalProductosActivos,
  categoriaSeleccionada,
  busqueda,
  sugerenciaBusqueda,
  metadata,
  promoDelDiaActiva,
  estadoPromoFlash,
  estaCerrado,
  mensajeCierre,
  errorMetadata,
  cargandoMetadata,
  onReintentarMetadata,
  onBusquedaChange,
  onSeleccionarCategoria,
  onLimpiarFiltros,
  onAbrirModal,
  onAgregarRapido,
  onAgregarPromoFlash,
}: V2CartaSectionProps) {
  const [cantidadPromoFlash, setCantidadPromoFlash] = useState(1)

  const tabsCategorias = useMemo(() => {
    const idPatys = categoriasActivas.find((c) => c.nombre.toLowerCase().trim() === 'patys')?.id
    const idBurgers = categoriasActivas.find((c) => c.nombre.toLowerCase().includes('burger'))?.id

    const tabs: { id: string; nombre: string; icono: string }[] = [
      { id: 'destacados', nombre: 'Selección Chefsy', icono: '/burger-icon.png' },
      { id: 'todos', nombre: `Todas (${totalProductosActivos})`, icono: '/patys-icon.png' },
      { id: 'combos', nombre: 'Combos', icono: '/promos-icon.png' },
    ]

    let burgersAgregado = false
    for (const cat of categoriasActivas) {
      if (cat.id === idBurgers || cat.id === idPatys) {
        if (!burgersAgregado) {
          tabs.push({
            id: idBurgers || cat.id,
            nombre: 'Burgers / Patys',
            icono: '/patys-icon.png',
          })
          burgersAgregado = true
        }
        continue
      }
      tabs.push({
        id: cat.id,
        nombre: cat.nombre,
        icono: obtenerIconoCategoriaSeguro(cat.id, cat.nombre),
      })
    }

    return tabs
  }, [categoriasActivas, totalProductosActivos])

  const gruposPorCategoria = useMemo(() => {
    if (categoriaSeleccionada !== 'todos' || busqueda.trim() !== '') {
      return null
    }

    const idPatys = categoriasActivas.find((c) => c.nombre.toLowerCase().trim() === 'patys')?.id
    const idBurgers = categoriasActivas.find((c) => c.nombre.toLowerCase().includes('burger'))?.id

    const grupos: {
      id: string
      nombre: string
      subtitulo: string
      icono: string
      esBurger: boolean
      items: ProductoCatalogo[]
    }[] = []

    const idsProcesados = new Set<string>()

    for (const cat of categoriasActivas) {
      if (idsProcesados.has(cat.id)) continue

      if (cat.id === idBurgers || cat.id === idPatys) {
        if (idBurgers) idsProcesados.add(idBurgers)
        if (idPatys) idsProcesados.add(idPatys)
        const items = productosFiltrados.filter(
          (p) => p.categoriaId === idBurgers || p.categoriaId === idPatys
        )
        if (items.length > 0) {
          grupos.push({
            id: idBurgers || cat.id,
            nombre: 'Burgers & Patys',
            subtitulo: 'Medallones smash con blend propio y pan de papa',
            icono: '/patys-icon.png',
            esBurger: true,
            items,
          })
        }
        continue
      }

      idsProcesados.add(cat.id)
      const items = productosFiltrados.filter((p) => p.categoriaId === cat.id)
      if (items.length > 0) {
        const detallesCat = OBTENER_DETALLES_CATEGORIA(cat.id)
        grupos.push({
          id: cat.id,
          nombre: cat.nombre,
          subtitulo: detallesCat.subtitulo,
          icono: obtenerIconoCategoriaSeguro(cat.id, cat.nombre),
          esBurger: false,
          items,
        })
      }
    }

    return grupos
  }, [categoriaSeleccionada, busqueda, categoriasActivas, productosFiltrados])

  const promoDisponible = Boolean(estadoPromoFlash && estadoPromoFlash.disponible)
  const maxFlash = estadoPromoFlash
    ? Math.max(1, Math.min(estadoPromoFlash.config.maxPorPedido, estadoPromoFlash.restantes))
    : 1
  const cantidadFlashSegura = Math.min(cantidadPromoFlash, maxFlash)

  return (
    <section
      id="carta"
      aria-labelledby="v2-carta-heading"
      className="scroll-mt-20 relative w-full py-12 sm:py-16 px-4 sm:px-8 bg-[#F3ECE0]"
    >
      <div className="max-w-[1400px] mx-auto space-y-6 sm:space-y-8">
        {/* Encabezado estilo CRAV /menu */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <span className="inline-block -rotate-2 mb-2 px-3.5 py-1 rounded-xl bg-[#FFB81C] text-[#131B17] border-2 border-white shadow-sm v2-font-modak text-base sm:text-lg tracking-wide">
              LO MEJOR DE CATAMARCA
            </span>
            <h2
              id="v2-carta-heading"
              className="v2-font-memoirs uppercase text-[#0F513B] v2-stroke-display text-6xl sm:text-8xl lg:text-[7.2rem] leading-[0.86] tracking-tight"
            >
              NUESTRA CARTA
            </h2>
          </div>

          <p className="v2-font-memoirs text-2xl sm:text-3xl text-[#131B17] tracking-wide uppercase">
            {productosFiltrados.length}{' '}
            {productosFiltrados.length === 1 ? 'PLATO' : 'PLATOS'}
          </p>
        </div>

        {/* Error de carga de metadatos con Reintentar */}
        {errorMetadata && (
          <div
            role="alert"
            className="rounded-[22px] border-2 border-[#0F513B] bg-[#FFFDF8] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-[#E58E00] shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-sm font-medium text-[#131B17] leading-snug">
                {errorMetadata}
              </p>
            </div>
            <button
              type="button"
              onClick={onReintentarMetadata}
              disabled={cargandoMetadata}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-full bg-[#0F513B] hover:bg-[#146C4B] text-[#F3ECE0] font-bold text-sm cursor-pointer shrink-0 disabled:opacity-60"
            >
              <RefreshCw
                className={`w-4 h-4 ${cargandoMetadata ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{cargandoMetadata ? 'Reintentando…' : 'Reintentar'}</span>
            </button>
          </div>
        )}

        {/* Aviso si el local está cerrado */}
        {estaCerrado && (
          <div className="rounded-[22px] border-2 border-[#FFB81C] bg-[#FFFDF8] px-4 py-3.5 sm:px-5 flex items-start gap-3">
            <Clock className="w-5 h-5 text-[#E58E00] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-sm font-medium text-[#131B17] leading-snug">
              {mensajeCierre}
            </p>
          </div>
        )}

        {/* Promo Flash en vivo */}
        {promoDisponible && estadoPromoFlash && (
          <div
            data-v2-surface="dark"
            className="rounded-[28px] bg-[#0F513B] text-[#F3ECE0] border-4 border-white p-5 sm:p-7 shadow-[0_16px_36px_rgba(15,81,59,0.22)]"
          >
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto] gap-5 items-center">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2.5 text-xs font-extrabold uppercase tracking-wider">
                  <span className="px-3 py-1 rounded-full bg-[#FFB81C] text-[#131B17]">
                    {estadoPromoFlash.config.badge}
                  </span>
                  <span className="text-[#FFB81C]">
                    Quedan {estadoPromoFlash.restantes} de {estadoPromoFlash.config.limiteTotal}
                  </span>
                </div>

                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <h3 className="v2-font-memoirs text-4xl sm:text-5xl text-white leading-none tracking-wide">
                    {estadoPromoFlash.config.nombreProducto.replace(/\s*\(\$[\d.,]+\)\s*$/i, '')}
                  </h3>
                  <div className="inline-flex items-baseline gap-2.5">
                    <span className="v2-font-memoirs text-4xl sm:text-5xl text-[#FFB81C] leading-none">
                      {formatearPrecio(estadoPromoFlash.config.precioPromo)}
                    </span>
                    {estadoPromoFlash.config.precioRegular > estadoPromoFlash.config.precioPromo && (
                      <span className="text-sm font-semibold text-[#F3ECE0]/65 line-through">
                        {formatearPrecio(estadoPromoFlash.config.precioRegular)}
                      </span>
                    )}
                  </div>
                </div>

                <p className="text-sm text-[#F3ECE0]/90 max-w-2xl leading-relaxed">
                  {estadoPromoFlash.config.subtitulo}
                </p>

                <div className="max-w-sm pt-1">
                  <div className="h-2 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#FFB81C]"
                      style={{
                        width: `${Math.min(100, Math.max(8, 100 - estadoPromoFlash.porcentajeConsumido))}%`,
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center rounded-full bg-[#093526] border-2 border-white/25 p-1">
                  <button
                    type="button"
                    onClick={() => setCantidadPromoFlash((c) => Math.max(1, c - 1))}
                    aria-label="Disminuir cantidad de promo flash"
                    className="w-10 h-10 rounded-full flex items-center justify-center text-[#F3ECE0] hover:bg-white/10 cursor-pointer"
                  >
                    <Minus className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <span className="px-3 v2-font-memoirs text-2xl text-white tabular-nums">
                    {cantidadFlashSegura}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCantidadPromoFlash((c) => Math.min(maxFlash, c + 1))}
                    aria-label="Aumentar cantidad de promo flash"
                    className="w-10 h-10 rounded-full flex items-center justify-center text-[#F3ECE0] hover:bg-white/10 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={(e) => onAgregarPromoFlash(cantidadFlashSegura, e.currentTarget)}
                  className="min-h-[48px] px-6 py-3 rounded-full bg-[#FFB81C] hover:bg-[#E58E00] text-[#131B17] v2-font-memoirs text-2xl tracking-wider uppercase border-2 border-white shadow-md transition-colors cursor-pointer"
                >
                  SUMAR PROMO
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Promo del día */}
        {promoDelDiaActiva && (
          <div className="rounded-[22px] border-2 border-dashed border-[#0F513B]/35 bg-[#FFFDF8] px-4 py-3 sm:px-5 flex items-center gap-3">
            <Gift className="w-5 h-5 text-[#0F513B] shrink-0" aria-hidden="true" />
            <p className="text-xs sm:text-sm font-semibold text-[#131B17] leading-snug">
              Promo del día: con cualquier burger, lomo o milanesa individual sumás una Fanta o Sprite 375cc sin cargo.
            </p>
          </div>
        )}

        {/* Buscador + Tira de Categorías */}
        <div className="space-y-4">
          <form
            role="search"
            onSubmit={(e) => e.preventDefault()}
            className="relative max-w-2xl"
          >
            <label htmlFor="v2-buscar-menu" className="sr-only">
              Buscar platos en la carta de Chefsy
            </label>
            <Search
              className="w-5 h-5 text-[#0F513B] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="v2-buscar-menu"
              name="q"
              type="search"
              autoComplete="off"
              value={busqueda}
              onChange={(e) => onBusquedaChange(e.target.value)}
              placeholder="Buscá burgers, lomos, milas, pizzas, bebidas…"
              className="w-full min-h-[50px] pl-12 pr-12 py-3 rounded-full bg-white border-2 border-[#0F513B]/20 focus:border-[#0F513B] text-[#131B17] placeholder:text-[#131B17]/50 text-sm sm:text-base font-medium shadow-sm"
            />
            {busqueda.trim() !== '' && (
              <button
                type="button"
                onClick={() => onBusquedaChange('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full flex items-center justify-center text-[#131B17]/70 hover:text-[#0F513B] hover:bg-[#F3ECE0] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </form>

          {sugerenciaBusqueda && busqueda.trim() !== '' && (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-[#131B17]/75">¿Quisiste decir</span>
              <button
                type="button"
                onClick={() => onBusquedaChange(sugerenciaBusqueda)}
                className="px-3 py-1 rounded-full bg-[#FFB81C] text-[#131B17] font-bold hover:bg-[#E58E00] transition-colors cursor-pointer"
              >
                {sugerenciaBusqueda}
              </button>
              <span className="text-[#131B17]/75">?</span>
            </div>
          )}

          {/* Tira horizontal de categorías */}
          <div
            role="group"
            aria-label="Filtrar carta por categoría"
            className="flex items-center gap-2.5 overflow-x-auto pb-2 scrollbar-hide"
          >
            {tabsCategorias.map((tab) => {
              const activa = categoriaSeleccionada === tab.id && busqueda.trim() === ''
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={activa}
                  onClick={() => onSeleccionarCategoria(tab.id)}
                  className={`shrink-0 inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-full border-2 font-bold text-sm transition-colors cursor-pointer ${
                    activa
                      ? 'bg-[#0F513B] text-[#F3ECE0] border-[#0F513B] shadow-sm'
                      : 'bg-white text-[#131B17] border-[#131B17]/15 hover:border-[#0F513B]'
                  }`}
                >
                  <Image
                    src={tab.icono}
                    alt=""
                    width={22}
                    height={22}
                    className="w-5 h-5 object-contain shrink-0"
                  />
                  <span>{tab.nombre}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Estado Loading */}
        {!estaListoCatalogo ? (
          <div
            role="status"
            aria-busy="true"
            aria-label="Cargando platos del menú"
            className="space-y-4"
          >
            <p className="text-sm font-bold text-[#0F513B]">Cargando la carta de Chefsy…</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={`skeleton-${idx}`}
                  className="h-[350px] rounded-[26px] bg-white/80 border-2 border-[#131B17]/10 p-6 flex flex-col justify-between animate-pulse"
                >
                  <div className="flex justify-between">
                    <div className="h-6 w-24 rounded-full bg-[#0F513B]/15" />
                    <div className="h-11 w-11 rounded-full bg-[#FFB81C]/40" />
                  </div>
                  <div className="w-36 h-36 mx-auto rounded-2xl bg-[#0F513B]/10" />
                  <div className="flex justify-between items-center pt-3 border-t border-[#131B17]/10">
                    <div className="h-7 w-40 rounded bg-[#0F513B]/15" />
                    <div className="h-7 w-20 rounded bg-[#131B17]/15" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : productosFiltrados.length === 0 ? (
          /* Estado Vacío */
          <div className="rounded-[28px] bg-white border-2 border-[#0F513B]/15 p-8 sm:p-12 text-center max-w-xl mx-auto space-y-4 shadow-sm">
            <div className="w-16 h-16 rounded-2xl bg-[#F3ECE0] border-2 border-[#0F513B]/15 mx-auto flex items-center justify-center text-[#0F513B]">
              <Utensils className="w-8 h-8" aria-hidden="true" />
            </div>
            <h3 className="v2-font-memoirs text-4xl text-[#0F513B] leading-none">
              NO ENCONTRAMOS PLATOS
            </h3>
            <p className="text-sm sm:text-base text-[#131B17]/80 leading-relaxed">
              {busqueda.trim()
                ? `No hay coincidencias para «${busqueda.trim()}». Probá con otro término o limpiá los filtros.`
                : 'No hay platos disponibles en esta categoría por el momento.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {sugerenciaBusqueda && (
                <button
                  type="button"
                  onClick={() => onBusquedaChange(sugerenciaBusqueda)}
                  className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#FFB81C] hover:bg-[#E58E00] text-[#131B17] font-bold text-sm cursor-pointer"
                >
                  Buscar «{sugerenciaBusqueda}»
                </button>
              )}
              <button
                type="button"
                onClick={onLimpiarFiltros}
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#0F513B] hover:bg-[#146C4B] text-[#F3ECE0] font-bold text-sm cursor-pointer"
              >
                Ver toda la carta
              </button>
            </div>
          </div>
        ) : gruposPorCategoria ? (
          /* Vista completa agrupada por categorías */
          <div className="space-y-12">
            {gruposPorCategoria.map((grupo) => (
              <div key={grupo.id} className="space-y-5">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-[#0F513B]/15 pb-3">
                  <div className="flex items-center gap-3">
                    <Image
                      src={grupo.icono}
                      alt=""
                      width={44}
                      height={44}
                      className="w-10 h-10 sm:w-11 sm:h-11 object-contain"
                    />
                    <div>
                      <h3 className="v2-font-memoirs text-4xl sm:text-5xl text-[#0F513B] leading-none uppercase">
                        {grupo.nombre}
                      </h3>
                      <p className="text-xs sm:text-sm font-medium text-[#131B17]/75 mt-0.5">
                        {grupo.subtitulo}
                      </p>
                    </div>
                  </div>

                  {grupo.esBurger && (
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#FFB81C]/30 border border-[#E58E00]/40 text-xs font-extrabold uppercase tracking-wide text-[#131B17]">
                      <Sparkles className="w-3.5 h-3.5 text-[#0F513B]" aria-hidden="true" />
                      <span>Blend propio · Tapa de asado + Roast beef</span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
                  {grupo.items.map((prod) => (
                    <V2ProductCard
                      key={prod.id}
                      producto={prod}
                      meta={metadata[prod.id]}
                      promoDelDiaActiva={promoDelDiaActiva}
                      estaCerrado={estaCerrado}
                      onAbrirModal={onAbrirModal}
                      onAgregarRapido={onAgregarRapido}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          /* Vista curada (Selección Chefsy) o filtrada por búsqueda / categoría */
          <div className="space-y-8">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
              {productosFiltrados.map((prod) => (
                <V2ProductCard
                  key={prod.id}
                  producto={prod}
                  meta={metadata[prod.id]}
                  promoDelDiaActiva={promoDelDiaActiva}
                  estaCerrado={estaCerrado}
                  onAbrirModal={onAbrirModal}
                  onAgregarRapido={onAgregarRapido}
                />
              ))}
            </div>

            {categoriaSeleccionada === 'destacados' &&
              busqueda.trim() === '' &&
              totalProductosActivos > productosFiltrados.length && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => onSeleccionarCategoria('todos')}
                    className="min-h-[48px] px-7 py-3 rounded-full bg-[#0F513B] hover:bg-[#146C4B] text-[#F3ECE0] v2-font-memoirs text-2xl tracking-wider uppercase border-2 border-white shadow-md transition-colors cursor-pointer"
                  >
                    Ver toda la carta ({totalProductosActivos} platos)
                  </button>
                </div>
              )}
          </div>
        )}
      </div>
    </section>
  )
}
