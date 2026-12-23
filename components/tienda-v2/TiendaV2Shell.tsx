'use client'

import React, { useCallback, useEffect, useRef, useState, Suspense } from 'react'
import dynamic from 'next/dynamic'
import { ShoppingBag } from 'lucide-react'
import { usarCatalogo } from '@/contexto/CatalogoContexto'
import { usarConfiguracionTienda } from '@/contexto/ConfiguracionTiendaContexto'
import { usarCarrito } from '@/contexto/CarritoContexto'
import { usePromoFlash } from '@/hooks/usePromoFlash'
import { useSugerenciaBusqueda } from '@/hooks/useBuscadorInteligente'
import { buscarProductos } from '@/lib/busqueda-productos'
import { construirProductoPromoFlash } from '@/lib/promo-flash'
import {
  OBTENER_DETALLES_COMPLEMENTARIOS,
  resolverImagen,
} from '@/lib/tienda-helpers'
import { dispararVueloAlCarrito } from '@/lib/vueloCarrito'
import { notificarExito } from '@/lib/notificaciones'
import { formatearPrecio } from '@/lib/utils'
import { metadataRespaldo } from '@/datos/productos'
import type { MetaProducto, ModificadorCatalogo, ProductoCatalogo } from '@/tipos/catalogo'
import type { Pedido } from '@/tipos'

import V2Navbar from './V2Navbar'
import V2Hero from './V2Hero'
import V2CartaSection from './V2CartaSection'
import V2BrandStorySection from './V2BrandStorySection'
import V2ShowcaseAndVideo from './V2ShowcaseAndVideo'
import V2LayersSection from './V2LayersSection'
import V2DeliveryMapSection from './V2DeliveryMapSection'
import V2CtaAndFooter from './V2CtaAndFooter'
import BotonPedidoFlotante from '@/components/tienda/BotonPedidoFlotante'
import { construirEnlaceWhatsAppPedido } from '@/lib/whatsapp-pedido'

const CartDrawer = dynamic(() => import('@/components/tienda/CartDrawer'), { ssr: false })
const ModalPersonalizacion = dynamic(
  () => import('@/components/tienda/ModalPersonalizacion'),
  { ssr: false }
)
const PantallaExito = dynamic(() => import('@/components/tienda/PantallaExito'), {
  ssr: false,
})

const TITULOS_DINAMICOS = [
  'Chefsy | Mucho Cheddar',
  'Chefsy | Plancha Caliente',
  'Chefsy | Smash Catamarca',
]

export default function TiendaV2Shell() {
  const { productos, categorias, modificadores, estaListoCatalogo } = usarCatalogo()
  const { configuracion } = usarConfiguracionTienda()
  const { estado: estadoPromoFlash } = usePromoFlash()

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
    agregarProductoDirecto,
    totalProductosCarrito,
    subtotalCarrito,
    pedidoCompletado,
    setPedidoCompletado,
    turnoActivo,
    esDomingoCerrado,
    mensajeCierre,
  } = usarCarrito()

  const [categoriaSeleccionada, setCategoriaSeleccionada] = useState<string>('destacados')
  const [busqueda, setBusqueda] = useState<string>('')
  const [metadata, setMetadata] = useState<Record<string, MetaProducto>>(
    metadataRespaldo as Record<string, MetaProducto>
  )
  const [errorMetadata, setErrorMetadata] = useState<string | null>(null)
  const [cargandoMetadata, setCargandoMetadata] = useState<boolean>(false)
  const [popAnimado, setPopAnimado] = useState<boolean>(false)
  const [mensajeLive, setMensajeLive] = useState<string>('')

  const ultimoTriggerModalRef = useRef<HTMLElement | null>(null)
  const simularErrorConsumidoRef = useRef<boolean>(false)
  const ultimaLlamadaMetaRef = useRef<number>(0)

  // Hidratar filtros iniciales desde URL (?cat= y ?q=) sin bloquear SSR
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search)
      const cat = params.get('cat')
      const q = params.get('q')
      if (cat) setCategoriaSeleccionada(cat)
      if (q) setBusqueda(q)
    })
    return () => window.cancelAnimationFrame(id)
  }, [])

  // Sincronizar ?cat= y ?q= en la URL
  const sincronizarUrlFiltros = useCallback((nuevaCat: string, nuevaBusqueda: string) => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    if (nuevaCat && nuevaCat !== 'destacados') {
      url.searchParams.set('cat', nuevaCat)
    } else {
      url.searchParams.delete('cat')
    }
    if (nuevaBusqueda.trim()) {
      url.searchParams.set('q', nuevaBusqueda.trim())
    } else {
      url.searchParams.delete('q')
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
  }, [])

  const cargarMetadata = useCallback(async (esFocus = false, esReintentoManual = false) => {
    const ahora = Date.now()
    if (esFocus && ahora - ultimaLlamadaMetaRef.current < 30000) return
    ultimaLlamadaMetaRef.current = ahora

    const params = new URLSearchParams(window.location.search)
    const simularError =
      params.get('simularError') === '1' &&
      !simularErrorConsumidoRef.current &&
      !esReintentoManual

    if (esReintentoManual) {
      simularErrorConsumidoRef.current = true
      setCargandoMetadata(true)
    }

    try {
      if (simularError) {
        throw new Error('Simulación de error de red en tienda-metadata')
      }
      const res = await fetch('/api/tienda-metadata')
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`)
      }
      const data: unknown = await res.json()
      if (Array.isArray(data)) {
        const mapa: Record<string, MetaProducto> = {}
        data.forEach((item) => {
          if (item && typeof item === 'object' && 'producto_id' in item) {
            const metaItem = item as MetaProducto
            mapa[metaItem.producto_id] = metaItem
          }
        })
        setMetadata(mapa)
        setErrorMetadata(null)
        if (esReintentoManual) {
          setMensajeLive('Menú actualizado correctamente.')
        }
      }
    } catch {
      setErrorMetadata(
        'No pudimos actualizar las fotos y descripciones del menú. Estás viendo el catálogo de respaldo.'
      )
    } finally {
      setCargandoMetadata(false)
    }
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void cargarMetadata(false, false)
    }, 0)

    const onFocus = () => {
      if (!document.hidden) {
        void cargarMetadata(true, false)
      }
    }
    document.addEventListener('visibilitychange', onFocus)
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onFocus)
      window.removeEventListener('focus', onFocus)
    }
  }, [cargarMetadata])

  // Pop del carrito al escuchar vueloCarrito
  useEffect(() => {
    let timeoutId: number | undefined
    const onCartPop = () => {
      setPopAnimado(true)
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
      timeoutId = window.setTimeout(() => setPopAnimado(false), 600)
    }
    window.addEventListener('chefsy:cart-pop', onCartPop)
    return () => {
      window.removeEventListener('chefsy:cart-pop', onCartPop)
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
    }
  }, [])

  // Rotación sutil de document.title estilo CRAV
  useEffect(() => {
    let idx = 0
    const interval = window.setInterval(() => {
      if (document.hidden) return
      idx = (idx + 1) % TITULOS_DINAMICOS.length
      document.title = TITULOS_DINAMICOS[idx]
    }, 3200)
    return () => window.clearInterval(interval)
  }, [])

  const categoriasActivas = categorias
    .filter(
      (c) =>
        c.activa &&
        c.id !== 'promos' &&
        c.nombre?.toLowerCase().trim() !== 'promos'
    )
    .sort((a, b) => {
      const isABurger = a.nombre.toLowerCase().includes('burger')
      const isBBurger = b.nombre.toLowerCase().includes('burger')
      const isAPatys = a.nombre.toLowerCase().trim() === 'patys'
      const isBPatys = b.nombre.toLowerCase().trim() === 'patys'
      if (isABurger && isBPatys) return -1
      if (isAPatys && isBBurger) return 1
      return a.orden - b.orden
    })

  const sugerenciaBusqueda = useSugerenciaBusqueda(busqueda)

  const idPatys = categorias.find((c) => c.nombre.toLowerCase().trim() === 'patys')?.id
  const idBurgers = categorias.find((c) => c.nombre.toLowerCase().includes('burger'))?.id
  const hayBusqueda = busqueda.trim() !== ''
  const productosActivos = productos.filter((p) => p.activo)
  const totalProductosActivos = productosActivos.length

  const seleccionarDestacados = (): ProductoCatalogo[] => {
    const tieneFotoValida = (p: ProductoCatalogo): boolean => {
      const metaImg = resolverImagen(metadata[p.id]?.imagen_url)
      if (metaImg) return true
      const compImg = OBTENER_DETALLES_COMPLEMENTARIOS(p.categoriaId, p.nombre, p.id).img
      return Boolean(compImg)
    }

    const conFoto = productosActivos.filter((p) => tieneFotoValida(p))
    const sinBebidas = productosActivos.filter(
      (p) => !tieneFotoValida(p) && p.categoriaId !== 'bebidas'
    )

    // Intercalar por categoría para mostrar variedad (Burgers, Lomos, Milas, Zapping, Pizzas)
    const porCat = new Map<string, ProductoCatalogo[]>()
    for (const p of conFoto) {
      const list = porCat.get(p.categoriaId) || []
      list.push(p)
      porCat.set(p.categoriaId, list)
    }

    const elegidos: ProductoCatalogo[] = []
    const idsElegidos = new Set<string>()
    let ronda = 0
    while (elegidos.length < 9 && porCat.size > 0) {
      let agregoEnRonda = false
      for (const [, list] of porCat) {
        if (ronda < list.length && elegidos.length < 9) {
          const item = list[ronda]
          if (!idsElegidos.has(item.id)) {
            elegidos.push(item)
            idsElegidos.add(item.id)
          }
          agregoEnRonda = true
        }
      }
      if (!agregoEnRonda) break
      ronda++
    }

    for (const p of sinBebidas) {
      if (elegidos.length >= 9) break
      if (!idsElegidos.has(p.id)) {
        elegidos.push(p)
        idsElegidos.add(p.id)
      }
    }

    return elegidos
  }

  const productosBase =
    !hayBusqueda && categoriaSeleccionada === 'destacados'
      ? seleccionarDestacados()
      : productosActivos.filter((p) => {
          if (hayBusqueda) return true
          if (!categoriaSeleccionada || categoriaSeleccionada === 'todos') return true
          if (categoriaSeleccionada === 'combos' || categoriaSeleccionada === 'promos') {
            return Boolean(p.esCombo) || p.categoriaId === 'promos'
          }
          const esFiltroBurger =
            categoriaSeleccionada === idPatys || categoriaSeleccionada === idBurgers
          if (esFiltroBurger) {
            return p.categoriaId === idPatys || p.categoriaId === idBurgers
          }
          return p.categoriaId === categoriaSeleccionada
        })

  const productosFiltrados = hayBusqueda
    ? buscarProductos(productosBase, busqueda)
    : productosBase

  const handleBusquedaChange = (valor: string) => {
    setBusqueda(valor)
    sincronizarUrlFiltros(categoriaSeleccionada, valor)
  }

  const handleSeleccionarCategoria = (catId: string) => {
    setBusqueda('')
    setCategoriaSeleccionada(catId)
    sincronizarUrlFiltros(catId, '')
  }

  const handleLimpiarFiltros = () => {
    setBusqueda('')
    setCategoriaSeleccionada('todos')
    sincronizarUrlFiltros('todos', '')
    setMensajeLive('Mostrando toda la carta.')
  }

  const handleAbrirModal = (producto: ProductoCatalogo, triggerEl?: HTMLElement | null) => {
    ultimoTriggerModalRef.current = triggerEl || null
    abrirModalPersonalizacion(producto, true)
  }

  const handleCerrarModal = () => {
    setProductoAPersonalizar(null)
    const trigger = ultimoTriggerModalRef.current
    if (trigger && typeof trigger.focus === 'function') {
      window.setTimeout(() => trigger.focus(), 40)
    }
  }

  const handleAgregarRapido = (producto: ProductoCatalogo, triggerEl?: HTMLElement | null) => {
    const ok = agregarProductoDirecto(producto, 1)
    if (!ok) return
    const rect = triggerEl?.getBoundingClientRect()
    dispararVueloAlCarrito({
      texto: producto.nombre,
      origenRect: rect
        ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
        : undefined,
    })
    notificarExito(`Sumaste ${producto.nombre} a tu pedido.`)
    setMensajeLive(`${producto.nombre} agregado al carrito.`)
  }

  const handleAgregarPromoFlash = (cantidad: number, triggerEl?: HTMLElement | null) => {
    if (!estadoPromoFlash) return
    const maxPermitido = Math.min(
      estadoPromoFlash.config.maxPorPedido,
      estadoPromoFlash.restantes
    )
    const producto = construirProductoPromoFlash(estadoPromoFlash.config)
    const ok = agregarProductoDirecto(producto, cantidad, maxPermitido)
    if (!ok) return
    const rect = triggerEl?.getBoundingClientRect()
    dispararVueloAlCarrito({
      texto: `${cantidad}x ${estadoPromoFlash.config.nombreProducto}`,
      origenRect: rect
        ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
        : undefined,
    })
    notificarExito(
      cantidad === 1
        ? `Sumaste 1 ${estadoPromoFlash.config.nombreProducto} a tu pedido.`
        : `Sumaste ${cantidad} ${estadoPromoFlash.config.nombreProducto} a tu pedido.`
    )
    setMensajeLive(`${estadoPromoFlash.config.nombreProducto} agregado al carrito.`)
  }

  const generarEnlaceWhatsApp = (pedido: Pedido): string => {
    const rawTel =
      process.env.NEXT_PUBLIC_WHATSAPP_NEGOCIO || '5493834225445'
    let telLimpio = rawTel.toString().replace(/\D/g, '')
    if (!telLimpio || telLimpio === '5493834554453' || telLimpio === '3834554453') {
      telLimpio = '5493834225445'
    }

    let mensaje = configuracion?.whatsapp_mensaje
      ? `${configuracion.whatsapp_mensaje}\n\n`
      : '¡Hola Chefsy! Hice un pedido :)\n\n'

    mensaje += `Nombre: ${pedido.cliente}\n`
    mensaje += `Teléfono: ${pedido.telefono}\n`
    mensaje += `Entrega: ${
      pedido.tipoEntrega === 'delivery'
        ? pedido.direccion || 'Delivery'
        : 'Retiro por local'
    }\n`
    mensaje += `Método de pago: ${pedido.metodoPago?.toUpperCase() || 'NO ESPECIFICADO'}\n`
    if (pedido.observaciones) {
      mensaje += `Notas: ${pedido.observaciones}\n`
    }

    mensaje += '\n--------------------------------\n\n'
    mensaje += 'Detalle del pedido: \n'

    pedido.productos.forEach((p) => {
      mensaje += `• ${p.cantidad}x ${p.nombre} - ${formatearPrecio(p.precio * p.cantidad)}\n`
    })

    if (pedido.tipoEntrega === 'delivery') {
      const costo = pedido.costoEnvio || 0
      if (costo === 0) {
        mensaje += '• Costo de envío - envío gratis!\n'
      } else {
        mensaje += `• Costo de envío - ${formatearPrecio(costo)}\n`
      }
    }

    const subtotal = pedido.total - (pedido.costoEnvio || 0)
    mensaje += `\nSubtotal: ${formatearPrecio(subtotal)}\n`
    mensaje += `Total: ${formatearPrecio(pedido.total)}\n`

    mensaje += '\n--------------------------------\n\n'
    mensaje += '• Datos de pago\n'
    mensaje += '• Alias: chefsy\n'
    mensaje += '• Titular: Hector Alejandro Obregón\n'
    mensaje += '• Banco: Mercado Pago'

    return construirEnlaceWhatsAppPedido(telLimpio, mensaje)
  }

  const detallesModal = (() => {
    if (!productoAPersonalizar) {
      return { imagenFinal: '', descripcion: '', modsDisponibles: [] as ModificadorCatalogo[] }
    }
    const meta = metadata[productoAPersonalizar.id]
    const comp = OBTENER_DETALLES_COMPLEMENTARIOS(
      productoAPersonalizar.categoriaId,
      productoAPersonalizar.nombre,
      productoAPersonalizar.id
    )
    const imagenFinal = resolverImagen(meta?.imagen_url, comp.img)
    const descripcion = meta?.descripcion_publica || comp.desc || ''
    const modsDisponibles = modificadores.filter((m) =>
      productoAPersonalizar.modificadoresIds?.includes(m.id)
    )
    return { imagenFinal, descripcion, modsDisponibles }
  })()

  const estaCerrado = turnoActivo === false || esDomingoCerrado
  const promoDelDiaActiva = configuracion != null && configuracion.promo_popup?.activo !== false

  if (pedidoCompletado) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#0d0d0d] text-white flex items-center justify-center">
            <div className="w-8 h-8 border-4 border-[#FFB81C] border-t-transparent rounded-full animate-spin" />
          </div>
        }
      >
        <PantallaExito
          pedido={pedidoCompletado}
          generarEnlaceWhatsApp={generarEnlaceWhatsApp}
          onNuevoPedido={() => setPedidoCompletado(null)}
        />
      </Suspense>
    )
  }

  return (
    <div className="relative min-h-screen bg-[#F3ECE0] text-[#131B17]">
      <a
        href="#carta"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:px-4 focus:py-2 focus:rounded-full focus:bg-[#0F513B] focus:text-[#F3ECE0] focus:font-bold"
      >
        Saltar directo a la carta
      </a>

      {/* Región live para anuncios de accesibilidad */}
      <div role="status" aria-live="polite" className="sr-only">
        {mensajeLive}
      </div>

      <V2Navbar
        turnoActivo={turnoActivo}
        esDomingoCerrado={esDomingoCerrado}
        totalProductosCarrito={totalProductosCarrito}
        onAbrirCarrito={() => setCartAbierto(true)}
      />

      <main>
        <V2Hero
          turnoActivo={turnoActivo}
          esDomingoCerrado={esDomingoCerrado}
          totalProductosCarrito={totalProductosCarrito}
          onAbrirCarrito={() => setCartAbierto(true)}
        />

        <V2CartaSection
          estaListoCatalogo={estaListoCatalogo}
          categoriasActivas={categoriasActivas}
          productosFiltrados={productosFiltrados}
          totalProductosActivos={totalProductosActivos}
          categoriaSeleccionada={categoriaSeleccionada}
          busqueda={busqueda}
          sugerenciaBusqueda={sugerenciaBusqueda}
          metadata={metadata}
          promoDelDiaActiva={promoDelDiaActiva}
          estadoPromoFlash={estadoPromoFlash}
          estaCerrado={estaCerrado}
          mensajeCierre={mensajeCierre}
          errorMetadata={errorMetadata}
          cargandoMetadata={cargandoMetadata}
          onReintentarMetadata={() => {
            void cargarMetadata(false, true)
          }}
          onBusquedaChange={handleBusquedaChange}
          onSeleccionarCategoria={handleSeleccionarCategoria}
          onLimpiarFiltros={handleLimpiarFiltros}
          onAbrirModal={handleAbrirModal}
          onAgregarRapido={handleAgregarRapido}
          onAgregarPromoFlash={handleAgregarPromoFlash}
        />

        <V2BrandStorySection />

        <V2ShowcaseAndVideo />

        <V2LayersSection />

        <V2DeliveryMapSection />

        <V2CtaAndFooter
          totalProductosCarrito={totalProductosCarrito}
          onAbrirCarrito={() => setCartAbierto(true)}
        />
      </main>

      {/* Botón flotante de pedido activo si existe orden en curso */}
      <BotonPedidoFlotante />

      {/* Botón Flotante del Carrito estilo CRAV (id="cart-button-desktop" para vueloCarrito.ts) */}
      <button
        id="cart-button-desktop"
        type="button"
        onClick={() => setCartAbierto(true)}
        aria-label={
          totalProductosCarrito > 0
            ? `Abrir carrito (${totalProductosCarrito} productos, subtotal ${formatearPrecio(subtotalCarrito)})`
            : 'Abrir carrito vacío'
        }
        className={`fixed bottom-5 right-5 sm:bottom-7 sm:right-7 z-40 inline-flex items-center gap-2.5 min-h-[56px] px-4 sm:px-5 py-3 rounded-full bg-[#0F513B] hover:bg-[#146C4B] text-[#F3ECE0] border-[3px] border-white shadow-[0_14px_32px_rgba(9,53,38,0.42)] transition-transform duration-200 hover:scale-105 active:scale-95 cursor-pointer ${
          popAnimado ? 'v2-cart-pop' : ''
        }`}
      >
        <div className="relative flex items-center justify-center">
          <ShoppingBag className="w-6 h-6" aria-hidden="true" />
          <span className="absolute -top-2.5 -right-2.5 min-w-[22px] h-[22px] px-1 rounded-full bg-[#FFB81C] text-[#131B17] border-2 border-[#0F513B] text-xs font-extrabold flex items-center justify-center tabular-nums">
            {totalProductosCarrito}
          </span>
        </div>

        {totalProductosCarrito > 0 && (
          <span className="hidden sm:inline-block v2-font-memoirs text-2xl tracking-wide leading-none pl-1 tabular-nums">
            {formatearPrecio(subtotalCarrito)}
          </span>
        )}
      </button>

      {/* Drawer del Carrito y Checkout real */}
      {cartAbierto && <CartDrawer />}

      {/* Modal de Personalización real */}
      {productoAPersonalizar && (
        <ModalPersonalizacion
          producto={productoAPersonalizar}
          imagenFinal={detallesModal.imagenFinal}
          descripcion={detallesModal.descripcion}
          modificadoresDisponibles={detallesModal.modsDisponibles}
          modsSeleccionados={modsSeleccionados}
          cantidadModal={cantidadModal}
          notaPersonalizacion={notaPersonalizacion}
          precioUnitarioTotal={calcularPrecioUnitarioModal()}
          onCerrar={handleCerrarModal}
          onAlternarModificador={alternarModificador}
          onSetCantidad={setCantidadModal}
          onSetNota={setNotaPersonalizacion}
          onAgregar={() => {
            agregarAlCarritoDesdeModal()
            setMensajeLive(`${productoAPersonalizar.nombre} agregado al carrito.`)
          }}
        />
      )}
    </div>
  )
}
