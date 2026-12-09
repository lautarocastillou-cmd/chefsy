'use client'

import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react'
import Image from 'next/image'
import { Plus, Minus, X, ChevronLeft, ChevronRight, Maximize2, FileText, Check, Share2, Gift, Sparkles } from 'lucide-react'
import { esProductoPromo, MOD_PROMO_FANTA, MOD_PROMO_SPRITE } from '@/tipos/promo'
import { ProductoCatalogo, ModificadorCatalogo } from '@/tipos/catalogo'
import { formatearPrecio, optimizarUrlImagen, esConexionLenta } from '@/lib/utils'
import { usarCarrito } from '@/contexto/CarritoContexto'
import { usarConfiguracionTienda } from '@/contexto/ConfiguracionTiendaContexto'
import VisorFotosFullscreen from './VisorFotosFullscreen'
import ImagenProgresiva from './ImagenProgresiva'
import { esFotoVista, registrarFotoVista } from '@/lib/visorCache'
import { mostrarCartel } from '@/lib/notificaciones'
import { dispararVueloAlCarrito } from '@/lib/vueloCarrito'

interface ModalPersonalizacionProps {
  producto: ProductoCatalogo
  imagenFinal: string
  descripcion?: string
  modificadoresDisponibles: ModificadorCatalogo[]
  modsSeleccionados: ModificadorCatalogo[]
  cantidadModal: number
  notaPersonalizacion: string
  precioUnitarioTotal: number

  onCerrar: () => void
  onAlternarModificador: (mod: ModificadorCatalogo) => void
  onSetCantidad: (cantidad: number) => void
  onSetNota: (nota: string) => void
  onAgregar: (conPuntos: boolean) => void
}

export default function ModalPersonalizacion({
  producto,
  imagenFinal,
  descripcion,
  modificadoresDisponibles,
  modsSeleccionados,
  cantidadModal,
  notaPersonalizacion,
  precioUnitarioTotal,
  onCerrar,
  onAlternarModificador,
  onSetCantidad,
  onSetNota,
  onAgregar,
}: ModalPersonalizacionProps) {
  const { turnoActivo, esDomingoCerrado, mensajeCierre } = usarCarrito()
  const { configuracion } = usarConfiguracionTienda()
  const estaCerrado = turnoActivo === false || esDomingoCerrado

  // Detección de promo del día (Burgers / Lomos / Milas individuales + Bebida 375cc de regalo)
  const promoHabilitada = configuracion != null && configuracion.promo_popup?.activo !== false
  const esPromo = promoHabilitada && esProductoPromo(producto.id, producto.nombre, promoHabilitada, producto.esCombo, producto.categoriaId)
  const modPromoSeleccionado = modsSeleccionados.find(m => m.id.startsWith('promo-regalo-'))?.id || MOD_PROMO_FANTA.id

  // Identificar burgers elaboradas con el blend propio (excluye categoría Patys clásicos)
  const esBurgerBlend =
    producto.categoriaId !== 'cat-1781570568487' &&
    (producto.categoriaId === 'patys' ||
      producto.categoriaId === 'hamburguesas' ||
      producto.nombre.toLowerCase().includes('burger'))

  useEffect(() => {
    if (esPromo) {
      const yaTiene = modsSeleccionados.some(m => m.id.startsWith('promo-regalo-'))
      if (!yaTiene) {
        onAlternarModificador(MOD_PROMO_FANTA)
      }
    }
  }, [esPromo, modsSeleccionados, onAlternarModificador])

  const modsDisponiblesFiltrados = useMemo(() => {
    return modificadoresDisponibles.filter(m => !m.id.startsWith('promo-regalo-'))
  }, [modificadoresDisponibles])

  // Lista de fotos memoizada
  const listaFotos = useMemo(() => {
    if (!imagenFinal) return []
    return (imagenFinal.includes(' | ') ? imagenFinal.split(' | ') : [imagenFinal])
      .map(url => url.trim())
      .filter(Boolean)
  }, [imagenFinal])

  const [indiceFoto, setIndiceFoto] = useState(0)
  const [lightboxAbierto, setLightboxAbierto] = useState(false)
  const [copiadoLink, setCopiadoLink] = useState(false)
  const carruselMobileRef = useRef<HTMLDivElement>(null)
  const scrollRafRef = useRef<number>(0)

  const compartirProducto = useCallback(async (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault()
      e.stopPropagation()
    }
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://chefsy.xyz'
    const url = `${origin}/p/${encodeURIComponent(producto.id)}`
    const texto = `¡Mirá ${producto.nombre} en Chefsy! 🍔🍕`

    if (navigator.share) {
      try {
        await navigator.share({
          title: producto.nombre,
          text: texto,
          url: url,
        })
        return
      } catch (err: any) {
        if (err?.name === 'AbortError') return
      }
    }

    try {
      await navigator.clipboard.writeText(url)
      setCopiadoLink(true)
      setTimeout(() => setCopiadoLink(false), 2200)
    } catch {
      const textarea = document.createElement('textarea')
      textarea.value = url
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
      setCopiadoLink(true)
      setTimeout(() => setCopiadoLink(false), 2200)
    }
  }, [producto.id, producto.nombre])

  const cerradoPorAtrasRef = useRef(false)
  const onCerrarRef = useRef(onCerrar)
  const lightboxAbiertoRef = useRef(lightboxAbierto)

  useEffect(() => {
    onCerrarRef.current = onCerrar
  }, [onCerrar])

  useEffect(() => {
    lightboxAbiertoRef.current = lightboxAbierto
  }, [lightboxAbierto])

  useEffect(() => {
    // Deshabilitar scroll de html y body al montar para evitar que el fondo se mueva
    const origHtmlOverflow = document.documentElement.style.overflow
    const origBodyOverflow = document.body.style.overflow
    document.documentElement.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'
    return () => {
      document.documentElement.style.overflow = origHtmlOverflow
      document.body.style.overflow = origBodyOverflow
    }
  }, [])

  // Sincronizar índice en scroll móvil optimizado con rAF
  const handleScrollMobile = useCallback(() => {
    if (!carruselMobileRef.current) return
    if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current)
    scrollRafRef.current = requestAnimationFrame(() => {
      if (!carruselMobileRef.current) return
      const { scrollLeft, clientWidth } = carruselMobileRef.current
      if (clientWidth > 0) {
        const nuevoIndice = Math.round(scrollLeft / clientWidth)
        if (nuevoIndice !== indiceFoto && nuevoIndice >= 0 && nuevoIndice < listaFotos.length) {
          setIndiceFoto(nuevoIndice)
        }
      }
    })
  }, [indiceFoto, listaFotos.length])

  // Sincronizar carrusel móvil cuando cambia el índice externamente
  useEffect(() => {
    if (carruselMobileRef.current) {
      const { clientWidth, scrollLeft } = carruselMobileRef.current
      if (clientWidth > 0) {
        const targetLeft = indiceFoto * clientWidth
        if (Math.abs(scrollLeft - targetLeft) > 10) {
          carruselMobileRef.current.scrollTo({ left: targetLeft, behavior: 'smooth' })
        }
      }
    }
  }, [indiceFoto])

  const tieneFotos = listaFotos.length > 0
  const fotoActiva = tieneFotos ? (listaFotos[indiceFoto] || listaFotos[0]) : ''

  return (
    <>
      <div 
        className={`fixed inset-0 z-[99999] flex items-end sm:items-center justify-center p-0 sm:p-4 transition-opacity duration-150 ${
          lightboxAbierto ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
        onClick={(e) => {
          if (e.target === e.currentTarget) onCerrar()
        }}
        data-lenis-prevent="true"
      >
        {/* Backdrop sin filtros pesados */}
        <div 
          className="fixed inset-0 bg-black/80 transition-opacity animate-in fade-in duration-200 pointer-events-auto"
          onClick={onCerrar}
        />

        {/* Modal Panel */}
        <div 
          className={`relative w-full h-[100dvh] sm:h-auto bg-[#1c1c1c] shadow-2xl rounded-none sm:rounded-[2rem] overflow-hidden sm:border border-[#3d3d3d] z-10 flex flex-col sm:max-h-[88vh] animate-in slide-in-from-bottom-4 sm:zoom-in-95 fade-in duration-200 pointer-events-auto ${
            tieneFotos ? 'sm:max-w-3xl lg:max-w-4xl' : 'sm:max-w-md'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Si tiene fotos: layout 2 columnas en Desktop, y Hero + scroll en Mobile */}
          {tieneFotos ? (
            <div className="flex flex-col sm:grid sm:grid-cols-12 h-full sm:h-auto sm:max-h-[88vh] overflow-hidden">
              
              {/* ─────────────────────────────────────────────────────────────
                  COLUMNA FOTOS (Desktop: izquierda / Mobile: Hero superior)
                  ───────────────────────────────────────────────────────────── */}
              <div className="sm:col-span-6 lg:col-span-6 sm:h-full flex flex-col bg-[#141414] border-b sm:border-b-0 sm:border-r border-[#2d2d2d] relative shrink-0 overflow-hidden">
                
                {/* ── VISTA MOBILE: HERO CAROUSEL ── */}
                <div className="sm:hidden relative w-full aspect-[4/3] max-h-[300px] bg-[#111] overflow-hidden group">
                  {/* Barra decorativa superior (mobile) */}
                  <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-30 pointer-events-none">
                    <div className="w-10 h-1 rounded-full bg-white/40 shadow-sm" />
                  </div>

                  {/* Botón flotante Compartir (Mobile) */}
                  <button
                    type="button"
                    onClick={compartirProducto}
                    className="absolute top-3 right-14 z-30 w-9 h-9 flex items-center justify-center rounded-full bg-[#1e1e1e]/90 hover:bg-[#2a2a2a] text-white border border-white/15 shadow-lg transition-transform active:scale-90 cursor-pointer"
                    aria-label="Compartir este producto"
                    title={copiadoLink ? "¡Enlace copiado!" : "Compartir enlace directo"}
                  >
                    {copiadoLink ? <Check size={16} className="text-emerald-400" /> : <Share2 size={16} />}
                  </button>

                  {/* Botón flotante Cerrar (Mobile) */}
                  <button
                    type="button"
                    onClick={onCerrar}
                    className="absolute top-3 right-3 z-30 w-9 h-9 flex items-center justify-center rounded-full bg-[#1e1e1e]/90 hover:bg-[#2a2a2a] text-white border border-white/15 shadow-lg transition-transform active:scale-90 cursor-pointer"
                    aria-label="Cerrar modal"
                  >
                    <X size={18} />
                  </button>

                  {/* Botón flotante "Ampliar HD" (Mobile) */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setLightboxAbierto(true)
                    }}
                    className="absolute bottom-3 right-3 z-30 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1e1e1e]/90 hover:bg-[#2c2c2c] text-white text-xs font-bold border border-white/15 shadow-md transition-transform active:scale-95 cursor-pointer"
                  >
                    <Maximize2 size={13} className="text-chefsy-400" />
                    <span>Ampliar</span>
                  </button>

                  {/* Contador de fotos (Mobile si > 1) */}
                  {listaFotos.length > 1 && (
                    <div className="absolute bottom-3 left-3 z-30 px-2.5 py-1 rounded-full bg-[#1a1a1a]/90 text-[10px] font-bold text-white tracking-wider flex items-center gap-1.5 border border-white/10">
                      <span className="w-1.5 h-1.5 rounded-full bg-chefsy-400 animate-pulse" />
                      {indiceFoto + 1} / {listaFotos.length}
                    </div>
                  )}

                  {/* Contenedor Carrusel Táctil */}
                  <div
                    ref={carruselMobileRef}
                    onScroll={handleScrollMobile}
                    className="w-full h-full overflow-x-auto overflow-y-hidden snap-x snap-mandatory scrollbar-hide flex"
                  >
                    {listaFotos.map((imgUrl, i) => {
                      const esActiva = i === indiceFoto
                      const yaVista = esFotoVista(imgUrl)
                      // Carga selectiva: activa, vista previamente, o adyacente inmediata.
                      // Las fotos no vistas no consumen recursos hasta que el usuario las visualiza.
                      const debeCargar = esActiva || yaVista || i === 0 || Math.abs(i - indiceFoto) <= 1

                      return (
                        <div
                          key={i}
                          className="relative w-full h-full shrink-0 snap-center cursor-pointer"
                          onClick={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            setIndiceFoto(i)
                            setLightboxAbierto(true)
                          }}
                        >
                          {debeCargar ? (
                            <ImagenProgresiva
                              src={imgUrl}
                              alt={`${producto.nombre} - Foto ${i + 1}`}
                              anchoDeseado={700}
                              priority={i === 0 || yaVista}
                              objectFit="cover"
                              sizes="100vw"
                              onLoadSuccess={() => registrarFotoVista(imgUrl)}
                            />
                          ) : (
                            <div className="w-full h-full bg-[#141414] flex items-center justify-center">
                              <span className="w-2 h-2 rounded-full bg-white/10" />
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {/* Puntos de paginación inferiores (Mobile) */}
                  {listaFotos.length > 1 && (
                    <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2">
                      {listaFotos.map((_, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setIndiceFoto(i)
                          }}
                          className={`h-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                            i === indiceFoto
                              ? 'w-5 bg-chefsy-400 shadow-sm shadow-chefsy-400/50'
                              : 'w-1.5 bg-white/30 hover:bg-white/60'
                          }`}
                          aria-label={`Ver foto ${i + 1}`}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* ── VISTA DESKTOP: FOTOGRAFÍA PROTAGONISTA FULL-BLEED ── */}
                <div className="hidden sm:flex flex-1 flex-col relative w-full h-full min-h-[460px] bg-[#121212] overflow-hidden group">
                  {/* Foto Principal en HD que llena el 100% de la columna */}
                  <div
                    className="relative w-full h-full min-h-[460px] flex-1 cursor-zoom-in overflow-hidden"
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setLightboxAbierto(true)
                    }}
                  >
                    <ImagenProgresiva
                      src={fotoActiva}
                      alt={`${producto.nombre} - Foto ${indiceFoto + 1}`}
                      anchoDeseado={900}
                      priority
                      objectFit="cover"
                      sizes="(max-width: 1024px) 50vw, 550px"
                      onLoadSuccess={() => registrarFotoVista(fotoActiva)}
                    />

                    {/* Sombra de viñeta para contraste elegante */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/20 pointer-events-none" />

                    {/* Hint flotante de Zoom en Desktop */}
                    <div className="absolute top-3.5 right-3.5 z-30 opacity-80 group-hover:opacity-100 transition-opacity flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/85 text-white text-xs font-bold border border-white/15 shadow-xl pointer-events-none">
                      <Maximize2 size={13} className="text-chefsy-400" />
                      <span>Ampliar HD</span>
                    </div>

                    {/* Indicador de foto activa si hay más de 1 */}
                    {listaFotos.length > 1 && (
                      <div className="absolute top-3.5 left-3.5 z-30 px-2.5 py-1 rounded-full bg-black/85 text-[10px] font-bold text-white tracking-wider flex items-center gap-1.5 border border-white/15">
                        <span className="w-1.5 h-1.5 rounded-full bg-chefsy-400 animate-pulse" />
                        Foto {indiceFoto + 1} de {listaFotos.length}
                      </div>
                    )}

                    {/* Flechas de navegación Desktop sobre la imagen */}
                    {listaFotos.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setIndiceFoto(prev => (prev - 1 + listaFotos.length) % listaFotos.length)
                          }}
                          className="absolute left-3 top-1/2 -translate-y-1/2 z-30 w-9 h-9 rounded-full bg-black/80 hover:bg-black text-white flex items-center justify-center border border-white/15 shadow-md transition-all active:scale-90 cursor-pointer"
                          aria-label="Foto anterior"
                        >
                          <ChevronLeft size={20} />
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setIndiceFoto(prev => (prev + 1) % listaFotos.length)
                          }}
                          className="absolute right-3 top-1/2 -translate-y-1/2 z-30 w-9 h-9 rounded-full bg-black/80 hover:bg-black text-white flex items-center justify-center border border-white/15 shadow-md transition-all active:scale-90 cursor-pointer"
                          aria-label="Foto siguiente"
                        >
                          <ChevronRight size={20} />
                        </button>
                      </>
                    )}

                    {/* Barra de Miniaturas flotante en la parte inferior si hay > 1 foto */}
                    {listaFotos.length > 1 && (
                      <div className="absolute bottom-3.5 left-3.5 right-3.5 z-30 flex items-center gap-2 p-1.5 rounded-2xl bg-black/85 border border-white/15 overflow-x-auto scrollbar-hide">
                        {listaFotos.map((foto, idx) => {
                          const mini = optimizarUrlImagen(foto, 100, true)
                          const isSelect = idx === indiceFoto
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                setIndiceFoto(idx)
                              }}
                              className={`relative w-11 h-11 rounded-xl overflow-hidden border-2 transition-all shrink-0 cursor-pointer ${
                                isSelect
                                  ? 'border-chefsy-400 scale-105 shadow-md shadow-chefsy-500/20'
                                  : 'border-white/20 opacity-60 hover:opacity-100'
                              }`}
                            >
                              <Image
                                src={mini}
                                alt={`Miniatura ${idx + 1}`}
                                fill
                                unoptimized={mini.includes('res.cloudinary.com')}
                                className="object-cover"
                                sizes="44px"
                              />
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </div>

              </div>

              {/* ─────────────────────────────────────────────────────────────
                  COLUMNA DETALLES & PEDIDO (Desktop: derecha / Mobile: abajo)
                  ───────────────────────────────────────────────────────────── */}
              <div className="sm:col-span-6 lg:col-span-6 flex flex-col justify-between h-full overflow-hidden bg-[#1c1c1c]">
                
                {/* Cabecera de Producto */}
                <div className="px-5 pt-4 sm:pt-6 pb-3 border-b border-[#333] flex items-start justify-between gap-3 text-left relative shrink-0">
                  <div className="relative z-10 flex-1">
                    <p className="text-[10px] font-semibold text-chefsy-400 uppercase tracking-[0.2em] mb-1">
                      Estás pidiendo
                    </p>
                    <h3 id="modal-producto-nombre" className="font-bebas text-2xl sm:text-3xl lg:text-4xl text-white leading-none tracking-wide">
                      {producto.nombre}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={compartirProducto}
                      className="w-9 h-9 flex items-center justify-center rounded-full bg-[#252525] border border-[#3d3d3d] text-slate-400 hover:text-white transition-colors focus:outline-none shrink-0 cursor-pointer shadow-md"
                      aria-label="Compartir este producto"
                      title={copiadoLink ? "¡Enlace copiado!" : "Compartir enlace directo"}
                    >
                      {copiadoLink ? <Check size={16} className="text-emerald-400" /> : <Share2 size={16} />}
                    </button>
                    <button
                      onClick={onCerrar}
                      className="w-9 h-9 flex items-center justify-center rounded-full bg-[#252525] border border-[#3d3d3d] text-slate-400 hover:text-white transition-colors focus:outline-none shrink-0 cursor-pointer shadow-md"
                      aria-label="Cerrar modal"
                    >
                      <X size={18} />
                    </button>
                  </div>
                </div>

                {/* Cuerpo del Modal con Scroll */}
                <div className="p-4 sm:p-5 overflow-y-auto scrollbar-hide space-y-4 flex-1 text-left">
                  {/* Precio base */}
                  <div className="flex items-center justify-between bg-[#252525] border border-[#3d3d3d] rounded-xl px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-chefsy-400 animate-pulse" />
                      <span className="text-xs font-semibold text-slate-300">Precio base</span>
                    </div>
                    <span className="font-bebas text-lg sm:text-xl text-white tracking-wider">
                      {formatearPrecio(producto.precio)}
                    </span>
                  </div>

                  {/* Ingredientes y Detalles */}
                  {((descripcion && descripcion.trim()) || esBurgerBlend) && (
                    <div className="bg-[#222] border border-[#383838] rounded-2xl p-3.5 sm:p-4 text-left space-y-2 shadow-sm">
                      <div className="flex items-center gap-1.5">
                        <FileText size={12} className="text-amber-400 shrink-0" />
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                          Ingredientes & Detalles
                        </span>
                      </div>
                      {descripcion && descripcion.trim() && (
                        <p className="text-xs sm:text-sm text-slate-200 leading-relaxed font-normal">
                          {descripcion.trim()}
                        </p>
                      )}
                      {esBurgerBlend && (
                        <p className="text-[11px] sm:text-xs text-stone-300 border-t border-white/10 pt-2 leading-snug">
                          <span className="text-amber-400 font-bold">Blend propio:</span> medallón elaborado con tapa de asado + roast beef.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Nota libre */}
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-bold text-slate-300 leading-snug">
                      ¿Querés cambiarle algo a tu <span className="text-chefsy-400">{producto.nombre}</span>?
                    </h4>
                    <div className="relative">
                      <textarea
                        value={notaPersonalizacion}
                        onChange={(e) => onSetNota(e.target.value)}
                        placeholder="Ej: Sin cebolla, con extra mayonesa..."
                        className="w-full border border-[#3d3d3d] rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-chefsy-500/60 focus:border-chefsy-500/50 bg-[#161616] text-white placeholder:text-slate-500 placeholder:text-[10.5px] resize-none transition-all"
                        rows={2}
                      />
                    </div>
                  </div>

                  {/* Bebida de Regalo (Promo) */}
                  {esPromo && (
                    <div className="space-y-2 pt-1 pb-1">
                      <div className="flex items-center justify-between">
                        <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                          <span>Bebida de regalo (375cc)</span>
                          <span className="text-[9px] font-black text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.2 rounded">
                            INCLUIDA
                          </span>
                        </h4>
                        <span className="text-[10px] font-bold text-slate-400">Elegí 1 opción</span>
                      </div>

                      <div className="space-y-1.5">
                        <button
                          type="button"
                          onClick={() => onAlternarModificador(MOD_PROMO_FANTA)}
                          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                            modPromoSeleccionado === MOD_PROMO_FANTA.id
                              ? 'bg-chefsy-500/20 text-white border-chefsy-500/60 shadow-[inset_0_0_12px_rgba(42,99,72,0.08)]'
                              : 'border-[#333] bg-[#222] text-slate-400 hover:border-[#4d4d4d]'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <span className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center transition-all ${
                              modPromoSeleccionado === MOD_PROMO_FANTA.id ? 'bg-chefsy-500 border-transparent' : 'border-slate-600 bg-transparent'
                            }`}>
                              {modPromoSeleccionado === MOD_PROMO_FANTA.id && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />}
                            </span>
                            Fanta 375cc
                          </span>
                          <span className={`text-[11px] font-bold ${modPromoSeleccionado === MOD_PROMO_FANTA.id ? 'text-emerald-400' : 'text-slate-500'}`}>
                            Sin cargo
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onAlternarModificador(MOD_PROMO_SPRITE)}
                          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                            modPromoSeleccionado === MOD_PROMO_SPRITE.id
                              ? 'bg-chefsy-500/20 text-white border-chefsy-500/60 shadow-[inset_0_0_12px_rgba(42,99,72,0.08)]'
                              : 'border-[#333] bg-[#222] text-slate-400 hover:border-[#4d4d4d]'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <span className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center transition-all ${
                              modPromoSeleccionado === MOD_PROMO_SPRITE.id ? 'bg-chefsy-500 border-transparent' : 'border-slate-600 bg-transparent'
                            }`}>
                              {modPromoSeleccionado === MOD_PROMO_SPRITE.id && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />}
                            </span>
                            Sprite 375cc
                          </span>
                          <span className={`text-[11px] font-bold ${modPromoSeleccionado === MOD_PROMO_SPRITE.id ? 'text-emerald-400' : 'text-slate-500'}`}>
                            Sin cargo
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Modificadores disponibles */}
                  {modsDisponiblesFiltrados.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Extras disponibles</h4>
                      <div className="space-y-1.5">
                        {modsDisponiblesFiltrados.map(modObj => {
                          const seleccionado = modsSeleccionados.some(m => m.id === modObj.id)
                          return (
                            <button
                              key={modObj.id}
                              onClick={() => onAlternarModificador(modObj)}
                              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                                seleccionado
                                  ? 'bg-chefsy-500/20 text-chefsy-300 border-chefsy-500/60 shadow-[inset_0_0_12px_rgba(42,99,72,0.08)]'
                                  : 'border-[#333] bg-[#222] text-slate-400 hover:border-[#4d4d4d]'
                              }`}
                            >
                              <span className="flex items-center gap-2">
                                <span className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center transition-all ${
                                  seleccionado ? 'bg-chefsy-500 border-transparent' : 'border-slate-600 bg-transparent'
                                }`}>
                                  {seleccionado && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />}
                                </span>
                                {modObj.nombre}
                              </span>
                              <span className={`text-[11px] font-bold ${seleccionado ? 'text-chefsy-400' : 'text-slate-500'}`}>
                                + {formatearPrecio(modObj.precioExtra)}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer del Modal con Cantidad y Botón de Pedido */}
                <div className="px-5 py-4 border-t border-[#333] bg-[#171717] flex items-center gap-3 shrink-0">
                  {/* Selector de cantidad */}
                  <div className="flex items-center bg-[#252525] border border-[#3d3d3d] rounded-xl overflow-hidden shrink-0">
                    <button
                      onClick={() => onSetCantidad(Math.max(1, cantidadModal - 1))}
                      className="w-10 h-10 flex items-center justify-center hover:bg-[#3d3d3d] transition-colors text-slate-300 focus:outline-none cursor-pointer"
                    >
                      <Minus size={18} />
                    </button>
                    <span className="w-8 text-center text-sm font-black text-white">
                      {cantidadModal}
                    </span>
                    <button
                      onClick={() => onSetCantidad(cantidadModal + 1)}
                      className="w-10 h-10 flex items-center justify-center hover:bg-[#3d3d3d] transition-colors text-slate-300 focus:outline-none cursor-pointer"
                    >
                      <Plus size={18} />
                    </button>
                  </div>

                  {/* Botón agregar */}
                  <div className="flex-1 flex flex-col gap-2">
                    <button
                      onClick={(e) => {
                        if (estaCerrado) {
                          mostrarCartel({
                            tipo: 'cerrado',
                            titulo: esDomingoCerrado ? 'Domingos Cerrado' : 'Local Cerrado',
                            mensaje: mensajeCierre || 'El local se encuentra cerrado en este momento.',
                            botonTexto: 'Entendido',
                          })
                          return
                        }
                        const rect = e.currentTarget.getBoundingClientRect()
                        dispararVueloAlCarrito({
                          texto: `${cantidadModal > 1 ? `${cantidadModal}x ` : ''}${producto.nombre}`,
                          origenRect: rect,
                        })
                        onAgregar(false)
                      }}
                      disabled={estaCerrado}
                      className={`w-full font-bebas text-lg tracking-wider py-2.5 px-3 rounded-xl transition-all text-center leading-none ${
                        estaCerrado
                          ? 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
                          : 'bg-gradient-to-r from-chefsy-500 to-chefsy-600 hover:from-chefsy-400 hover:to-chefsy-500 text-white shadow-lg shadow-chefsy-500/20 active:scale-[0.98] cursor-pointer'
                      }`}
                    >
                      {estaCerrado ? 'Local Cerrado' : `Agregar · ${formatearPrecio(precioUnitarioTotal * cantidadModal)}`}
                    </button>
                  </div>
                </div>

              </div>

            </div>
          ) : (
            /* ── CASO SIN FOTO: MODAL COMPACTO Y ELEGANTE ── */
            <div className="flex flex-col h-full sm:h-auto overflow-hidden">
              {/* Barra decorativa superior (mobile) */}
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 sm:hidden pointer-events-none">
                <div className="w-10 h-1 rounded-full bg-slate-600 shadow-sm" />
              </div>

              {/* Cabecera */}
              <div className="px-5 pt-5 sm:pt-4 pb-3 border-b border-[#3d3d3d] flex items-start justify-between gap-3 text-left relative overflow-hidden shrink-0 mt-4 sm:mt-0">
                <div className="relative z-10 flex-1">
                  <p className="text-[9px] font-semibold text-chefsy-400 uppercase tracking-[0.2em] mb-0.5">Estás pidiendo</p>
                  <h3 id="modal-producto-nombre" className="font-bebas text-2xl sm:text-3xl text-white leading-none tracking-wide">
                    {producto.nombre}
                  </h3>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={compartirProducto}
                    className="w-8 h-8 flex items-center justify-center rounded-full bg-[#252525] border border-[#3d3d3d] text-slate-400 hover:text-white transition-colors focus:outline-none shrink-0 cursor-pointer"
                    aria-label="Compartir este producto"
                    title={copiadoLink ? "¡Enlace copiado!" : "Compartir enlace directo"}
                  >
                    {copiadoLink ? <Check size={15} className="text-emerald-400" /> : <Share2 size={15} />}
                  </button>
                  <button
                    type="button"
                    onClick={onCerrar}
                    className="w-8 h-8 flex items-center justify-center rounded-full bg-[#252525] border border-[#3d3d3d] text-slate-400 hover:text-white transition-colors focus:outline-none shrink-0 cursor-pointer"
                    aria-label="Cerrar modal"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {/* Cuerpo */}
              <div className="p-4 sm:p-5 overflow-y-auto scrollbar-hide space-y-4 flex-1 text-left">
                {/* Precio base */}
                <div className="flex items-center justify-between bg-[#252525] border border-[#3d3d3d] rounded-xl px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-chefsy-400 animate-pulse" />
                    <span className="text-xs font-semibold text-slate-300">Precio base</span>
                  </div>
                  <span className="font-bebas text-lg sm:text-xl text-white tracking-wider">
                    {formatearPrecio(producto.precio)}
                  </span>
                </div>

                {/* Ingredientes y Detalles */}
                {((descripcion && descripcion.trim()) || esBurgerBlend) && (
                  <div className="bg-[#222] border border-[#383838] rounded-2xl p-3.5 sm:p-4 text-left space-y-2 shadow-sm">
                    <div className="flex items-center gap-1.5">
                      <FileText size={12} className="text-amber-400 shrink-0" />
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                        Ingredientes & Detalles
                      </span>
                    </div>
                    {descripcion && descripcion.trim() && (
                      <p className="text-xs sm:text-sm text-slate-200 leading-relaxed font-normal">
                        {descripcion.trim()}
                      </p>
                    )}
                    {esBurgerBlend && (
                      <p className="text-[11px] sm:text-xs text-stone-300 border-t border-white/10 pt-2 leading-snug">
                        <span className="text-amber-400 font-bold">Blend propio:</span> medallón elaborado con tapa de asado + roast beef.
                      </p>
                    )}
                  </div>
                )}

                {/* Nota libre */}
                <div className="space-y-1.5">
                  <h4 className="text-xs font-bold text-slate-300 leading-snug">
                    ¿Querés cambiarle algo a tu <span className="text-chefsy-400">{producto.nombre}</span>?
                  </h4>
                  <div className="relative">
                    <textarea
                      value={notaPersonalizacion}
                      onChange={(e) => onSetNota(e.target.value)}
                      placeholder="Ej: Sin cebolla, con extra mayonesa..."
                      className="w-full border border-[#3d3d3d] rounded-xl px-3.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-chefsy-500/60 focus:border-chefsy-500/50 bg-[#1a1a1a] text-white placeholder:text-slate-500 placeholder:text-[10.5px] resize-none transition-all"
                      rows={2}
                    />
                  </div>
                </div>

                {/* Bebida de Regalo (Promo) */}
                {esPromo && (
                  <div className="space-y-2 pt-1 pb-1">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                        <span>Bebida de regalo (375cc)</span>
                        <span className="text-[9px] font-black text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.2 rounded">
                          INCLUIDA
                        </span>
                      </h4>
                      <span className="text-[10px] font-bold text-slate-400">Elegí 1 opción</span>
                    </div>

                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => onAlternarModificador(MOD_PROMO_FANTA)}
                        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                          modPromoSeleccionado === MOD_PROMO_FANTA.id
                            ? 'bg-chefsy-500/20 text-white border-chefsy-500/60 shadow-[inset_0_0_12px_rgba(42,99,72,0.08)]'
                            : 'border-[#333] bg-[#222] text-slate-400 hover:border-[#4d4d4d]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center transition-all ${
                            modPromoSeleccionado === MOD_PROMO_FANTA.id ? 'bg-chefsy-500 border-transparent' : 'border-slate-600 bg-transparent'
                          }`}>
                            {modPromoSeleccionado === MOD_PROMO_FANTA.id && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />}
                          </span>
                          Fanta 375cc
                        </span>
                        <span className={`text-[11px] font-bold ${modPromoSeleccionado === MOD_PROMO_FANTA.id ? 'text-emerald-400' : 'text-slate-500'}`}>
                          Sin cargo
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onAlternarModificador(MOD_PROMO_SPRITE)}
                        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                          modPromoSeleccionado === MOD_PROMO_SPRITE.id
                            ? 'bg-chefsy-500/20 text-white border-chefsy-500/60 shadow-[inset_0_0_12px_rgba(42,99,72,0.08)]'
                            : 'border-[#333] bg-[#222] text-slate-400 hover:border-[#4d4d4d]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center transition-all ${
                            modPromoSeleccionado === MOD_PROMO_SPRITE.id ? 'bg-chefsy-500 border-transparent' : 'border-slate-600 bg-transparent'
                          }`}>
                            {modPromoSeleccionado === MOD_PROMO_SPRITE.id && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />}
                          </span>
                          Sprite 375cc
                        </span>
                        <span className={`text-[11px] font-bold ${modPromoSeleccionado === MOD_PROMO_SPRITE.id ? 'text-emerald-400' : 'text-slate-500'}`}>
                          Sin cargo
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Modificadores disponibles */}
                {modsDisponiblesFiltrados.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Extras disponibles</h4>
                    <div className="space-y-1.5">
                      {modsDisponiblesFiltrados.map(modObj => {
                        const seleccionado = modsSeleccionados.some(m => m.id === modObj.id)
                        return (
                          <button
                            key={modObj.id}
                            onClick={() => onAlternarModificador(modObj)}
                            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                              seleccionado
                                ? 'bg-chefsy-500/20 text-chefsy-300 border-chefsy-500/60 shadow-[inset_0_0_12px_rgba(42,99,72,0.08)]'
                                : 'border-[#3d3d3d] bg-[#252525] text-slate-400 hover:border-[#4d4d4d]'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <span className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center transition-all ${
                                seleccionado ? 'bg-chefsy-500 border-transparent' : 'border-slate-600 bg-transparent'
                              }`}>
                                {seleccionado && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3.5} />}
                              </span>
                              {modObj.nombre}
                            </span>
                            <span className={`text-[11px] font-bold ${seleccionado ? 'text-chefsy-400' : 'text-slate-500'}`}>
                              + {formatearPrecio(modObj.precioExtra)}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="px-4 py-3 border-t border-[#3d3d3d] bg-[#1a1a1a] flex items-center gap-2.5 shrink-0">
                <div className="flex items-center bg-[#252525] border border-[#3d3d3d] rounded-xl overflow-hidden shrink-0">
                  <button
                    onClick={() => onSetCantidad(Math.max(1, cantidadModal - 1))}
                    className="w-10 h-10 flex items-center justify-center hover:bg-[#3d3d3d] transition-colors text-slate-300 focus:outline-none"
                  >
                    <Minus size={18} />
                  </button>
                  <span className="w-8 text-center text-sm font-black text-white">
                    {cantidadModal}
                  </span>
                  <button
                    onClick={() => onSetCantidad(cantidadModal + 1)}
                    className="w-10 h-10 flex items-center justify-center hover:bg-[#3d3d3d] transition-colors text-slate-300 focus:outline-none"
                  >
                    <Plus size={18} />
                  </button>
                </div>

                <div className="flex-1 flex flex-col gap-2">
                  <button
                    onClick={(e) => {
                      if (estaCerrado) {
                        mostrarCartel({
                          tipo: 'cerrado',
                          titulo: esDomingoCerrado ? 'Domingos Cerrado' : 'Local Cerrado',
                          mensaje: mensajeCierre || 'El local se encuentra cerrado en este momento.',
                          botonTexto: 'Entendido',
                        })
                        return
                      }
                      const rect = e.currentTarget.getBoundingClientRect()
                      dispararVueloAlCarrito({
                        texto: `${cantidadModal > 1 ? `${cantidadModal}x ` : ''}${producto.nombre}`,
                        origenRect: rect,
                      })
                      onAgregar(false)
                    }}
                    disabled={estaCerrado}
                    className={`w-full font-bebas text-lg tracking-wider py-2.5 px-3 rounded-xl transition-all text-center leading-none ${
                      estaCerrado
                        ? 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
                        : 'bg-gradient-to-r from-chefsy-500 to-chefsy-600 hover:from-chefsy-400 hover:to-chefsy-500 text-white shadow-lg shadow-chefsy-500/20 active:scale-[0.98] cursor-pointer'
                    }`}
                  >
                    {estaCerrado ? 'Local Cerrado' : `Agregar · ${formatearPrecio(precioUnitarioTotal * cantidadModal)}`}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Visor Fullscreen / Lightbox: solo se monta cuando se abre */}
      {tieneFotos && lightboxAbierto && (
        <VisorFotosFullscreen
          fotos={listaFotos}
          indiceInicial={indiceFoto}
          nombreProducto={producto.nombre}
          abierto={lightboxAbierto}
          onCerrar={() => setLightboxAbierto(false)}
        />
      )}
    </>
  )
}
