'use client'

import React, { useState, useEffect, useCallback, useMemo, lazy, Suspense, useRef } from 'react'
import { usarCatalogo } from '@/contexto/CatalogoContexto'
import { usarAuth } from '@/contexto/AuthContexto'
import { usarConfiguracionTienda } from '@/contexto/ConfiguracionTiendaContexto'
import { usarCarrito } from '@/contexto/CarritoContexto'
import { ModificadorCatalogo, MetaProducto } from '@/tipos/catalogo'
import { Pedido } from '@/tipos'
import { Search, ChevronRight, LogOut, User, Lock, X } from 'lucide-react'
import { formatearPrecio, cn } from '@/lib/utils'
import { OBTENER_DETALLES_COMPLEMENTARIOS, resolverImagen, scrollHaciaCategoria } from '@/lib/tienda-helpers'
import { metadataRespaldo } from '@/datos/productos'
import Image from 'next/image'
import { buscarProductos } from '@/lib/busqueda-productos'
import { ProveedorBuscadorTienda } from '@/contexto/BuscadorTiendaContexto'
import { useSugerenciaBusqueda } from '@/hooks/useBuscadorInteligente'
import toast from 'react-hot-toast'

import BottomNav from '@/components/ui/BottomNav'
import CatalogoProductos from '@/components/tienda/CatalogoProductos'
import PanelResultadosBusqueda from '@/components/tienda/PanelResultadosBusqueda'
import FooterTienda from '@/components/tienda/FooterTienda'
import BotonWhatsAppHeader from '@/components/tienda/BotonWhatsAppHeader'
import BotonPedidoFlotante from '@/components/tienda/BotonPedidoFlotante'
import BotonUbicacionLocal from '@/components/tienda/BotonUbicacionLocal'
import { usarClienteAuth } from '@/contexto/ClienteAuthContexto'
import SelectorCategorias from '@/components/tienda/SelectorCategorias'
import HeroManager from '@/components/tienda/hero/HeroManager'
import SidebarTienda, { BotonHamburguesa } from '@/components/tienda/SidebarTienda'
import { PROMO_POPUP_DEFAULT } from '@/tipos/promo'
import { usePromoFlash } from '@/hooks/usePromoFlash'
import PromoFlashBurgerCheese from '@/components/tienda/PromoFlashBurgerCheese'
import dynamic from 'next/dynamic'

const ModalLoginCliente = dynamic(() => import('@/components/auth/ModalLoginCliente'), { ssr: false })
const ModalLogout = dynamic(() => import('@/components/auth/ModalLogout'), { ssr: false })
const ModalHistorialPedidos = dynamic(() => import('@/components/tienda/ModalHistorialPedidos'), { ssr: false })
const ModalPerfilCliente = dynamic(() => import('@/components/tienda/ModalPerfilCliente'), { ssr: false })

const CartDrawer = dynamic(() => import('@/components/tienda/CartDrawer'), { ssr: false })
const CartelPromoDelDia = dynamic(() => import('@/components/tienda/CartelPromoDelDia'), { ssr: false })
const PantallaExito = dynamic(() => import('@/components/tienda/PantallaExito'), { ssr: false })
const ModalPersonalizacion = dynamic(() => import('@/components/tienda/ModalPersonalizacion'), { ssr: false })

export default function TiendaMobile() {
  const { productos, categorias, modificadores } = usarCatalogo()
  const { estaListoAuth } = usarAuth()
  const { usuario, perfil, cerrarSesion } = usarClienteAuth()

  const [categoriaSeleccionada, setCategoriaSeleccionada] = useState<string | null>(null)
  const [categoriaActivaNav, setCategoriaActivaNav] = useState<string | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const [activeTab, setActiveTab] = useState<'home' | 'search' | 'profile' | 'cart'>('home')
  const [metadata, setMetadata] = useState<Record<string, MetaProducto>>(metadataRespaldo as Record<string, MetaProducto>)
  const [imgError, setImgError] = useState(false)
  const [mostrarLogin, setMostrarLogin] = useState(false)
  const [mostrarConfirmLogout, setMostrarConfirmLogout] = useState(false)
  const [mostrarHistorial, setMostrarHistorial] = useState(false)
  const [mostrarPerfil, setMostrarPerfil] = useState(false)
  const [sidebarAbierto, setSidebarAbierto] = useState(false)

  const [selectorAbierto, setSelectorAbierto] = useState(false)
  
  const { configuracion } = usarConfiguracionTienda()
  const promoActiva = Boolean(configuracion) && ((configuracion?.promo_popup || PROMO_POPUP_DEFAULT).activo !== false)
  const { estado: estadoPromoFlash } = usePromoFlash()
  const promoCheeseActiva = Boolean(estadoPromoFlash?.disponible)
  
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [buscadorIluminado, setBuscadorIluminado] = useState(false)
  const timerIluminacionRef = useRef<NodeJS.Timeout | null>(null)
  const toastActivoRef = useRef(false)
  const timerToastRef = useRef<NodeJS.Timeout | null>(null)

  const mostrarToastProximamente = () => {
    if (toastActivoRef.current) {
      toast.dismiss('toast-perfil-proximamente')
      toastActivoRef.current = false
      if (timerToastRef.current) clearTimeout(timerToastRef.current)
      return
    }

    toastActivoRef.current = true
    toast('Próximamente disponible', {
      id: 'toast-perfil-proximamente',
      duration: 1200,
    })

    if (timerToastRef.current) clearTimeout(timerToastRef.current)
    timerToastRef.current = setTimeout(() => {
      toastActivoRef.current = false
    }, 1200)
  }

  const {
    cartAbierto,
    setCartAbierto,
    productoAPersonalizar,
    modsSeleccionados,
    cantidadModal,
    notaPersonalizacion,
    setProductoAPersonalizar,
    setCantidadModal,
    setNotaPersonalizacion,
    abrirModalPersonalizacion,
    alternarModificador,
    calcularPrecioUnitarioModal,
    agregarAlCarritoDesdeModal,
    pedidoCompletado,
    setPedidoCompletado,
    turnoActivo,
    esDomingoCerrado,
    mensajeCierre
  } = usarCarrito()

  // Cargar metadatos
  useEffect(() => {
    let ultimaLlamada = 0
    const fetchMeta = async (esFocus = false) => {
      const ahora = Date.now()
      if (esFocus && ahora - ultimaLlamada < 30000) return
      ultimaLlamada = ahora
      try {
        const res = await fetch('/api/tienda-metadata')
        const data = await res.json()
        if (Array.isArray(data)) {
          const m: Record<string, any> = {}
          data.forEach(d => m[d.producto_id] = d)
          setMetadata(m)
        }
      } catch (err) {}
    }
    fetchMeta()
  }, [])

  // Resetear error de carga de portada cuando cambie la URL en el diseño
  useEffect(() => {
    setImgError(false)
  }, [configuracion?.hero_image_url])
  
  const categoriasActivas = useMemo(() => {
    return categorias.filter(c => c.activa && c.id !== 'promos' && c.nombre?.toLowerCase().trim() !== 'promos').sort((a, b) => a.orden - b.orden)
  }, [categorias])

  const sugerenciaBusqueda = useSugerenciaBusqueda(busqueda)

  const productosFiltrados = useMemo(() => {
    const hayBusqueda = busqueda.trim() !== ''

    // 1. Filtrar primero por categoría y estado activo
    const productosPorCategoria = productos.filter(p => {
      if (!p.activo) return false
      
      const catFiltro = hayBusqueda ? 'todos' : (categoriaSeleccionada || 'todos')
      const perteneceACategoria = catFiltro === 'todos' || p.categoriaId === catFiltro
      const esPromoValida = catFiltro === 'promos' ? (p.categoriaId === 'promos' || p.esCombo) : true
      
      return catFiltro === 'promos' ? esPromoValida : perteneceACategoria
    })

    // 2. Si hay búsqueda, aplicar el buscador difuso compartido
    if (!hayBusqueda) return productosPorCategoria

    return buscarProductos(productosPorCategoria, busqueda)
  }, [productos, categoriaSeleccionada, busqueda])

  const generarEnlaceWhatsApp = useCallback((pedido: Pedido): string => {
    const rawTel = (configuracion as any)?.telefono_negocio || process.env.NEXT_PUBLIC_WHATSAPP_NEGOCIO || '5493834225445'
    let telLimpio = rawTel.toString().replace(/\D/g, '')
    if (!telLimpio || telLimpio === '5493834554453' || telLimpio === '3834554453') {
      telLimpio = '5493834225445'
    }
    
    let mensaje = configuracion?.whatsapp_mensaje 
      ? `${configuracion.whatsapp_mensaje}\n\n` 
      : `¡Hola Chefsy! Hice un pedido :)\n\n`
    
    mensaje += `Nombre: ${pedido.cliente}\n`
    mensaje += `Teléfono: ${pedido.telefono}\n`
    mensaje += `Entrega: ${pedido.tipoEntrega === 'delivery' ? (pedido.direccion || 'Delivery') : 'Retiro por local'}\n`
    mensaje += `Método de pago: ${pedido.metodoPago?.toUpperCase() || 'NO ESPECIFICADO'}\n`
    if (pedido.observaciones) {
      mensaje += `Notas: ${pedido.observaciones}\n`
    }
    
    mensaje += `\n--------------------------------\n\n`
    mensaje += `Detalle del pedido: \n`
    
    pedido.productos.forEach(p => {
      mensaje += `• ${p.cantidad}x ${p.nombre} - ${formatearPrecio(p.precio * p.cantidad)}\n`
    })

    if (pedido.tipoEntrega === 'delivery') {
      const costo = pedido.costoEnvio || 0
      if (costo === 0) {
        mensaje += `• Costo de envío - envío gratis!\n`
      } else {
        mensaje += `• Costo de envío - ${formatearPrecio(costo)}\n`
      }
    }
    
    const subtotal = pedido.total - (pedido.costoEnvio || 0)
    mensaje += `\nSubtotal: ${formatearPrecio(subtotal)}\n`
    mensaje += `Total: ${formatearPrecio(pedido.total)}\n`
    
    mensaje += `\n--------------------------------\n\n`
    mensaje += `• Datos de pago\n`
    mensaje += `• Alias: chefsy\n`
    mensaje += `• Titular: Hector Alejandro Obregón\n`
    mensaje += `• Banco: Mercado Pago`

    return `https://wa.me/${telLimpio}?text=${encodeURIComponent(mensaje)}`
  }, [configuracion])

  const handleSeleccionarCategoria = useCallback((id: string | null) => {
    // Si hay búsqueda activa, limpiarla para asegurar que todas las categorías estén visibles
    if (busqueda) {
      setBusqueda('')
    }
    let targetId = (!id || id === 'todos') ? null : id
    if (targetId) {
      const lower = targetId.toLowerCase()
      if (lower === 'lomos') {
        const catLomo = categoriasActivas.find(c => c.nombre.toLowerCase().includes('lomo'))
        if (catLomo) targetId = catLomo.id
      } else if (lower === 'patys' || lower === 'burgers') {
        const catBurger = categoriasActivas.find(c => c.nombre.toLowerCase().includes('burger') || c.nombre.toLowerCase().includes('paty'))
        if (catBurger) targetId = catBurger.id
      } else if (lower === 'milas' || lower === 'lomos-y-milas') {
        const catMila = categoriasActivas.find(c => c.nombre.toLowerCase().includes('mila') && !c.nombre.toLowerCase().includes('plato'))
        if (catMila) targetId = catMila.id
      }
    }
    setCategoriaActivaNav(targetId)
    // No filtramos destructivamente los productos para no colapsar la altura de la página
    setCategoriaSeleccionada(null)

    // Desplazamiento fluido y exacto hacia la categoría seleccionada
    setTimeout(() => {
      scrollHaciaCategoria(targetId)
    }, 80)
  }, [busqueda, categoriasActivas])

  // Escuchar evento de selección de categoría desde el cartel de promo u otros módulos
  useEffect(() => {
    const handleSeleccionar = (e: Event) => {
      const customEvt = e as CustomEvent<string>
      const catId = customEvt.detail
      if (catId) {
        handleSeleccionarCategoria(catId)
      }
    }
    window.addEventListener('chefsy:seleccionar-categoria', handleSeleccionar)
    return () => {
      window.removeEventListener('chefsy:seleccionar-categoria', handleSeleccionar)
    }
  }, [handleSeleccionarCategoria])

  const handleNavClick = (tab: 'home' | 'search' | 'profile' | 'cart') => {
    if (tab !== 'cart') {
      setCartAbierto(false)
    }
    if (tab === 'cart') {
      setCartAbierto(true)
    } else if (tab === 'search') {
      setActiveTab('home')
      setBuscadorIluminado(true)
      if (timerIluminacionRef.current) clearTimeout(timerIluminacionRef.current)
      timerIluminacionRef.current = setTimeout(() => {
        if (document.activeElement !== searchInputRef.current) {
          setBuscadorIluminado(false)
        }
      }, 2500)

      setTimeout(() => {
        window.scrollTo({ top: 0, behavior: 'smooth' })
        searchInputRef.current?.focus()
      }, 60)
    } else if (tab === 'profile') {
      mostrarToastProximamente()
    } else {
      setActiveTab(tab)
      setBusqueda('')
      setCategoriaSeleccionada(null)
      setCategoriaActivaNav(null)
      scrollHaciaCategoria(null)
    }
  }

  if (!estaListoAuth) return <div className="min-h-screen bg-[#0B0F19]" />

  if (pedidoCompletado) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-slate-950" />}>
        <PantallaExito
          pedido={pedidoCompletado}
          generarEnlaceWhatsApp={generarEnlaceWhatsApp}
          onNuevoPedido={() => setPedidoCompletado(null)}
        />
      </Suspense>
    )
  }

  const fuenteClase = {
    bebas: 'font-bebas',
    montserrat: 'font-montserrat',
    inter: 'font-inter',
    playfair: 'font-playfair',
    anton: 'font-anton',
  }[configuracion?.fuente_principal || 'bebas'] || 'font-bebas'

  const isVideoBg = Boolean(configuracion?.textura_fondo_url?.match(/\.(mp4|webm)(\?.*)?$/i))
  const bgImage = (!isVideoBg && configuracion?.textura_fondo_url) ? `url(${configuracion.textura_fondo_url})` : undefined

  return (
    <ProveedorBuscadorTienda
      consulta={busqueda}
      metadata={metadata}
      onConsultaChange={setBusqueda}
      onAbrirProducto={abrirModalPersonalizacion}
    >
    <div className={`${(isVideoBg || bgImage) ? 'bg-transparent' : 'bg-[#0c0c0c]'} text-slate-200 ${fuenteClase} min-h-screen pb-24 relative`}>
      {/* CAPA DE FONDO FIJA (Optimización de rendimiento para Mobile) */}
      {(isVideoBg || bgImage) && (
        <div className="fixed inset-0 w-full h-full -z-20 pointer-events-none">
          {isVideoBg ? (
            <video 
              key={configuracion!.textura_fondo_url!}
              autoPlay 
              loop 
              muted 
              playsInline 
              className="w-full h-full object-cover opacity-100 will-change-transform"
            >
              <source src={configuracion!.textura_fondo_url!} type={`video/${configuracion!.textura_fondo_url!.split('.').pop()?.split('?')[0]}`} />
            </video>
          ) : (
            <div 
              className="w-full h-full bg-cover bg-center opacity-100 will-change-transform"
              style={{ backgroundImage: bgImage }}
            />
          )}
        </div>
      )}
      {/* Capa de oscurecimiento si hay textura para asegurar legibilidad */}
      {(isVideoBg || bgImage) && <div className="fixed inset-0 bg-black/75 -z-10 pointer-events-none" />}
      {/* Header App-like minimalista */}
      <div id="tienda-sticky-header" className="bg-[#141414] sticky top-0 z-[100] px-3.5 py-3 shadow-md border-b border-white/5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BotonHamburguesa
              abierto={sidebarAbierto}
              onClick={() => setSidebarAbierto(!sidebarAbierto)}
            />
            <div className="w-8 h-8 rounded-lg overflow-hidden relative shadow-sm border border-white/10 shrink-0">
              <Image src={configuracion?.logo_url || "/logo.jpg"} alt="Logo" fill sizes="32px" className="object-cover" />
            </div>
            <span className="font-bebas text-xl text-white tracking-wider">CHEFSY</span>
          </div>

          <div className="flex items-center gap-2">
            <BotonUbicacionLocal size="sm" />
            <BotonWhatsAppHeader size="sm" />
          </div>
        </div>
        
        {/* Barra de búsqueda integrada con resplandor neón */}
        <div className="mt-3 mb-1.5 relative group">
          {/* Halo Neón resplandeciente exterior */}
          <div 
            className={`absolute -inset-1 rounded-2xl bg-gradient-to-r from-emerald-500 via-chefsy-400 to-emerald-400 blur-md pointer-events-none transition-all duration-500 ${
              buscadorIluminado 
                ? 'opacity-85 scale-[1.02] animate-pulse' 
                : 'opacity-0 scale-95'
            }`} 
          />
          <input
            id="busqueda_mobile"
            name="busqueda_mobile"
            ref={searchInputRef}
            type="text"
            placeholder="¿Qué vas a pedir hoy?"
            value={busqueda}
            data-buscador-input
            onFocus={() => {
              setBuscadorIluminado(true)
            }}
            onBlur={() => {
              setBuscadorIluminado(false)
            }}
            onChange={(e) => {
              const val = e.target.value
              setBusqueda(val)
              if (val.trim() !== '' && categoriaSeleccionada) {
                setCategoriaSeleccionada(null)
              }
            }}
            className={`w-full bg-[#1e1e1e] text-white py-2.5 pl-10 pr-10 rounded-xl text-sm outline-none transition-all duration-300 relative z-20 ${
              buscadorIluminado
                ? 'border-2 border-emerald-400 bg-[#161616] shadow-[0_0_25px_rgba(52,211,153,0.55),0_0_12px_rgba(16,185,129,0.35)] ring-2 ring-emerald-400/40'
                : 'border border-white/10 hover:border-white/25 focus:border-emerald-400/70 focus:shadow-[0_0_15px_rgba(52,211,153,0.3)]'
            }`}
          />
          <Search 
            className={`absolute left-3 top-1/2 -translate-y-1/2 z-20 transition-all duration-300 ${
              buscadorIluminado 
                ? 'text-emerald-400 scale-110 drop-shadow-[0_0_8px_rgba(52,211,153,0.9)]' 
                : 'text-slate-400'
            }`} 
            size={18} 
          />

          {busqueda && (
            <button
              type="button"
              onClick={() => setBusqueda('')}
              aria-label="Limpiar búsqueda"
              className="absolute right-2.5 top-1/2 z-30 -translate-y-1/2 rounded-full bg-white/10 p-1 text-slate-300 transition-colors hover:bg-white/20 hover:text-white active:scale-95"
            >
              <X size={14} />
            </button>
          )}

          {/* Resultados anclados al buscador */}
          <PanelResultadosBusqueda variante="header" />
        </div>
      </div>

      {/* Contenido principal de la Tienda */}
      <div className="pb-32">
          {/* Banner Bloqueante de Local Cerrado / Domingos */}
          {(turnoActivo === false || esDomingoCerrado) && (
            <div className="mx-4 my-3 p-3.5 bg-rose-950 border border-rose-500/40 rounded-2xl flex items-center gap-3 shadow-xl animate-in fade-in">
              <div className="w-9 h-9 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0 border border-rose-500/30">
                <Lock size={18} />
              </div>
              <div className="flex-1">
                <p className="text-xs font-black text-rose-300 leading-tight">
                  {esDomingoCerrado ? 'Local Cerrado los Domingos' : 'Local Cerrado en este momento'}
                </p>
                <p className="text-[10px] text-rose-200/80 leading-tight mt-0.5">
                  {mensajeCierre || 'Horarios: Lunes a Sábados de 20:30 a 01:00 hs. Domingos cerrado.'}
                </p>
              </div>
            </div>
          )}

          {/* Promo Principal de Hoy: Burger Cheese $5.000 (arriba de todo, desaparece sola al agotar cupo) */}
          {!categoriaSeleccionada && !busqueda && (
            <div className="px-3">
              <PromoFlashBurgerCheese className="mt-3 mb-1" />
            </div>
          )}

          {/* Hero Section Dinámico (Parallax, Carrusel, Cinemático o Minimalista) */}
          {!categoriaSeleccionada && !busqueda && (
            <HeroManager
              categoriasActivas={categoriasActivas}
              categoriaSeleccionada={categoriaSeleccionada}
              busqueda={busqueda}
              sugerenciaBusqueda={sugerenciaBusqueda}
              selectorAbierto={selectorAbierto}
              animatedWordIndex={0}
              animatedWords={[]}
              onBusquedaChange={setBusqueda}
              onToggleSelector={() => setSelectorAbierto(!selectorAbierto)}
              onSeleccionarCategoria={(id) => {
                handleSeleccionarCategoria(id)
                setSelectorAbierto(false)
              }}
            />
          )}

          {/* Catálogo de Productos */}
          <div className="px-2.5 mt-3">
            <CatalogoProductos
              categoriasActivas={categoriasActivas}
              productosFiltrados={productosFiltrados}
              categoriaSeleccionada={categoriaSeleccionada || 'todos'}
              busqueda={busqueda}
              metadata={metadata}
              onAbrirModal={abrirModalPersonalizacion}
            />
          </div>
          
          <FooterTienda />
      </div>

      {/* Pill flotante de Promo del Día (Mobile) */}
      {(promoActiva || promoCheeseActiva) && (
        <div 
          className="fixed bottom-[74px] left-1/2 -translate-x-1/2 z-30 max-w-[92vw] pointer-events-auto"
        >
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('chefsy:abrir-promo'))}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#181818]/95 hover:bg-[#222222] text-white backdrop-blur-md active:scale-95 transition-all text-xs font-semibold cursor-pointer group ${
              promoCheeseActiva
                ? 'border border-amber-400/55 shadow-[0_4px_20px_rgba(0,0,0,0.75),0_0_14px_rgba(245,158,11,0.3)]'
                : 'border border-emerald-500/40 shadow-[0_4px_20px_rgba(0,0,0,0.7),0_0_12px_rgba(16,185,129,0.25)]'
            }`}
            aria-label="Ver promoción del día"
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${promoCheeseActiva ? 'bg-amber-400' : 'bg-emerald-400'}`} />
            <span className="text-white font-medium text-[11px]">
              {promoCheeseActiva && estadoPromoFlash ? (
                <>
                  <strong className="text-amber-300 font-extrabold">Cheese $5.000</strong>
                  <span className="text-stone-300"> · Quedan {estadoPromoFlash.restantes}</span>
                </>
              ) : (
                <>
                  Promo del día: <strong className="text-emerald-400 font-bold">Bebida gratis</strong>
                </>
              )}
            </span>
            <span className="text-[10px] text-slate-400 group-hover:text-white transition-colors flex items-center ml-0.5">
              Ver promo <ChevronRight size={12} className="ml-0.5 text-emerald-400/80" />
            </span>
          </button>
        </div>
      )}

      <BottomNav activeTab={activeTab} onNavClick={handleNavClick} />

      {cartAbierto && (
        <Suspense fallback={null}>
          <CartDrawer />
        </Suspense>
      )}

      {productoAPersonalizar && (
        <ModalPersonalizacion
          producto={productoAPersonalizar}
          imagenFinal={resolverImagen(
            metadata[productoAPersonalizar.id]?.imagen_url,
            OBTENER_DETALLES_COMPLEMENTARIOS(productoAPersonalizar.categoriaId, productoAPersonalizar.nombre, productoAPersonalizar.id).img
          )}
          descripcion={
            metadata[productoAPersonalizar.id]?.descripcion_publica ||
            OBTENER_DETALLES_COMPLEMENTARIOS(productoAPersonalizar.categoriaId, productoAPersonalizar.nombre, productoAPersonalizar.id).desc
          }
          modificadoresDisponibles={
            (productoAPersonalizar.modificadoresIds ?? [])
              .map(id => modificadores.find(m => m.id === id))
              .filter(Boolean) as ModificadorCatalogo[]
          }
          modsSeleccionados={modsSeleccionados}
          cantidadModal={cantidadModal}
          notaPersonalizacion={notaPersonalizacion}
          precioUnitarioTotal={calcularPrecioUnitarioModal()}
          onCerrar={() => setProductoAPersonalizar(null)}
          onAlternarModificador={alternarModificador}
          onSetCantidad={setCantidadModal}
          onSetNota={setNotaPersonalizacion}
          onAgregar={agregarAlCarritoDesdeModal}
        />
      )}
      {mostrarConfirmLogout && (
        <ModalLogout
          onCancel={() => setMostrarConfirmLogout(false)}
          onConfirm={async () => {
            await cerrarSesion()
            setMostrarConfirmLogout(false)
          }}
        />
      )}

      {mostrarLogin && (
        <ModalLoginCliente 
          onCerrar={() => setMostrarLogin(false)} 
        />
      )}

      {mostrarHistorial && (
        <ModalHistorialPedidos
          abierto={mostrarHistorial}
          onCerrar={() => setMostrarHistorial(false)}
        />
      )}

      {mostrarPerfil && (
        <ModalPerfilCliente
          abierto={mostrarPerfil}
          onCerrar={() => setMostrarPerfil(false)}
          onAbrirHistorial={() => {
            setMostrarPerfil(false)
            setMostrarHistorial(true)
          }}
        />
      )}

      {/* Barra Lateral (Sidebar) Mobile con Navegación de Categorías y Soporte */}
      <SidebarTienda
        abierto={sidebarAbierto}
        onCerrar={() => setSidebarAbierto(false)}
        categorias={categoriasActivas}
        categoriaSeleccionada={categoriaActivaNav}
        onSeleccionarCategoria={handleSeleccionarCategoria}
        onAbrirPerfil={mostrarToastProximamente}
        onAbrirLogin={mostrarToastProximamente}
        onAbrirHistorial={() => setMostrarHistorial(true)}
      />

      <CartelPromoDelDia />
      <BotonPedidoFlotante />
    </div>
    </ProveedorBuscadorTienda>
  )
}

