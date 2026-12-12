'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { MessageCircle, Store, FileText, ArrowUp, WifiOff, X, Plus, ShoppingBag, Search, Check, Undo2, Highlighter, ZoomOut, Gift } from 'lucide-react'
import { useAnimacionesSuaves } from '@/hooks/useAnimacionesSuaves'
import BannerTituloCarta from '@/components/carta/BannerTituloCarta'
import ImagenHojaCarta from '@/components/carta/ImagenHojaCarta'
import ModalPedidoCarta from '@/components/carta/ModalPedidoCarta'
import ModalChefsitos from '@/components/carta/ModalChefsitos'
import {
  construirEnlaceWhatsAppCarta,
  detectarConexionLentaCarta,
  formatearFechaActualizacionCarta,
  obtenerSiguienteImagen,
  type ConfiguracionCarta,
  type HojaCarta,
  type InfoConexionRedCarta,
  type OpcionZonaCarta,
  type ProductoVinculadoCarta,
  type ZonaPedidoCarta,
} from '@/lib/carta-digital'
import type { EstadoHorarioCarta } from '@/lib/carta-digital-servidor'

// El panel admin solo se descarga cuando la sesión es admin (click derecho).
const PanelAdminCarta = dynamic(() => import('@/components/carta/PanelAdminCarta'), { ssr: false })

interface PropsVisorCartaPublica {
  config: ConfiguracionCarta
  hojas: HojaCarta[]
  estadoHorario: EstadoHorarioCarta
  productosVinculados?: Record<string, ProductoVinculadoCarta>
  esAdmin?: boolean
  productosAdmin?: ProductoVinculadoCarta[]
  categoriasAdmin?: Array<{ id: string; nombre: string }>
}

interface ItemBandejaCarta {
  clave: string
  hojaId: string
  zonaId: string
  nombreZona: string
  variante?: string
  productoId?: string
  nombre: string
  cantidad: number
  precio?: number
  imagenUrl?: string
  descripcion?: string
  recargoPrecio?: number
}

const CLAVE_PRIMER_PEDIDO_CARTA = 'chefsy_carta_primer_pedido'
const CLAVE_MODO_MARCAR_CARTA = 'chefsy_carta_modo_marcar'

// Contexto de la sección para renglones genéricos de la lámina ("Especiales"):
// la comanda necesita saber de qué sección salió, igual que desde la tienda.
function construirNombreItemCarta(params: {
  nombreZona: string
  nombreProducto?: string
  tituloHoja?: string
}): string {
  const nombreZona = params.nombreZona?.trim() || ''
  const nombreProducto = params.nombreProducto?.trim() || ''
  if (nombreProducto && nombreProducto.toLowerCase() !== nombreZona.toLowerCase()) {
    return nombreProducto
  }
  const titulo = params.tituloHoja?.trim() || ''
  const sinContexto =
    !nombreZona ||
    nombreZona.trim().split(/\s+/).filter(Boolean).length < 2 ||
    /^(hoja|sección|seccion)\b/i.test(nombreZona)
  if (sinContexto && titulo && !/^hoja\s*\d+$/i.test(titulo)) {
    return `${titulo} ${nombreZona}`.trim()
  }
  return nombreZona || nombreProducto || 'Producto'
}

function formatearPrecioCarta(valor: number): string {
  return '$' + Math.round(valor).toLocaleString('es-AR')
}

function formatearChefsitosCarta(valor: number): string {
  return Math.round(Number(valor) || 0).toLocaleString('es-AR')
}

function normalizarBusquedaCarta(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

function obtenerSessionIdCarta(): string {
  if (typeof window === 'undefined') return ''
  try {
    const clave = 'chefsy_carta_sid'
    const existente = window.sessionStorage.getItem(clave)
    if (existente && existente.length >= 8) return existente
    const nuevo = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
    window.sessionStorage.setItem(clave, nuevo)
    return nuevo
  } catch {
    return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
  }
}

function enviarEventoAnaliticaCarta(payload: Record<string, unknown>) {
  if (typeof window === 'undefined' || window.navigator?.onLine === false) return
  const sessionId = obtenerSessionIdCarta()
  if (!sessionId) return
  const cuerpo = JSON.stringify({ ...payload, sessionId })
  const url = '/api/public/carta/evento'
  try {
    if (typeof window.navigator?.sendBeacon === 'function') {
      const blob = new Blob([cuerpo], { type: 'application/json' })
      if (window.navigator.sendBeacon(url, blob)) return
    }
    void fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: cuerpo,
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    // Nunca interrumpir la interacción del cliente
  }
}

interface VueloBandeja {
  id: number
  nombre: string
  x: number
  y: number
  dx: number
  dy: number
}

interface SelectorVarianteActivo {
  hojaId: string
  zona: NonNullable<HojaCarta['zonasPedido']>[number]
  origenX: number
  origenY: number
}

export default function VisorCartaPublica({
  config,
  hojas: hojasIniciales,
  estadoHorario,
  productosVinculados: productosVinculadosIniciales = {},
  esAdmin = false,
  productosAdmin: productosAdminIniciales,
  categoriasAdmin,
}: PropsVisorCartaPublica) {
  const [hojas, setHojas] = useState<HojaCarta[]>(hojasIniciales)
  // Últimas hojas conocidas: guardar/eliminar/arrastrar usan esto para no
  // depender del estado ya asentado por el render anterior.
  const hojasRecientesRef = useRef<HojaCarta[]>(hojasIniciales)
  const actualizarHojas = (nuevas: HojaCarta[]) => {
    hojasRecientesRef.current = nuevas
    setHojas(nuevas)
  }
  const [productosVinculados, setProductosVinculados] = useState(productosVinculadosIniciales)
  const [productosAdmin, setProductosAdmin] = useState<ProductoVinculadoCarta[]>(
    productosAdminIniciales || []
  )
  const [zonaAdminActiva, setZonaAdminActiva] = useState<{ hojaId: string; zonaId: string } | null>(null)
  const [indiceActivo, setIndiceActivo] = useState(0)
  const [mostrarSubir, setMostrarSubir] = useState(false)
  const [sinConexion, setSinConexion] = useState(false)
  const [ahorroDatos, setAhorroDatos] = useState(false)
  const [bandeja, setBandeja] = useState<ItemBandejaCarta[]>([])
  const [bandejaAbierta, setBandejaAbierta] = useState(false)
  const [modalChefsitosAbierto, setModalChefsitosAbierto] = useState(false)
  const [selectorVariante, setSelectorVariante] = useState<SelectorVarianteActivo | null>(null)
  const [notaPedido, setNotaPedido] = useState('')
  const [hojasPulsando, setHojasPulsando] = useState<Record<string, boolean>>({})
  const [guiaVisible, setGuiaVisible] = useState(false)
  const [toastQuitar, setToastQuitar] = useState<{
    clave: string
    nombre: string
    hojaId: string
    zonaId: string
    nombreZona: string
    variante?: string
    productoId?: string
    secuencia: number
  } | null>(null)
  const animacionesSuaves = useAnimacionesSuaves()
  const [vuelosActivos, setVuelosActivos] = useState<VueloBandeja[]>([])
  const [bandejaPop, setBandejaPop] = useState(false)
  const [marcarPlatos, setMarcarPlatos] = useState(true)
  const [zoomActivo, setZoomActivo] = useState(false)
  const [textoBusqueda, setTextoBusqueda] = useState('')
  const [zonaResaltadaClave, setZonaResaltadaClave] = useState<string | null>(null)
  const hojasRefs = useRef<Array<HTMLElement | null>>([])
  const chipsContainerRef = useRef<HTMLDivElement | null>(null)
  const bandejaRef = useRef<HTMLElement | null>(null)
  const hojasAnimadasRef = useRef<Set<string>>(new Set())
  const ultimoPulsoManualRef = useRef(0)
  const timerPulsoManualRef = useRef<number | null>(null)
  const vistaRegistradaRef = useRef(false)
  const timerResaltadoRef = useRef<number | null>(null)
  const vueloIdRef = useRef(0)
  const timerToastRef = useRef<number | null>(null)
  const toastSecuenciaRef = useRef(0)
  const primerAgregadoRegistradoRef = useRef(false)
  const guiaRegistradaRef = useRef(false)
  const busquedaRegistradaRef = useRef(false)

  const zonasHabilitadas = config.zonasPedidoHabilitadas !== false
  const mostrarPreciosEnVivo = zonasHabilitadas && config.mostrarPreciosEnVivo === true

  const tieneZonasInteractivas = useMemo(
    () =>
      zonasHabilitadas &&
      hojas.some((h) => h.tipo !== 'titulo' && (h.zonasPedido?.length ?? 0) > 0),
    [hojas, zonasHabilitadas]
  )

  // Primera zona disponible (con stock) para anclar la guía de descubribilidad
  const primeraZonaGuia = (() => {
    if (!zonasHabilitadas) return null
    for (let hojaIdx = 0; hojaIdx < hojas.length; hojaIdx++) {
      const hoja = hojas[hojaIdx]
      if (hoja.tipo === 'titulo') continue
      for (const zona of hoja.zonasPedido || []) {
        const tieneOpciones = (zona.opciones?.length ?? 0) > 0
        const prod = zona.productoId ? productosVinculados[zona.productoId] : undefined
        const sinStock = tieneOpciones
          ? zona.opciones!.every((op) =>
              Boolean(op.productoId && productosVinculados[op.productoId]?.sinStock)
            )
          : Boolean(prod?.sinStock)
        if (!sinStock) return { hojaIdx, hojaId: hoja.id, zona }
      }
    }
    return null
  })()

  // Índice buscable de todos los platos marcados en las hojas visibles
  const indiceBusquedaPlatos = useMemo(() => {
    if (!tieneZonasInteractivas) return []
    const lista: Array<{
      clave: string
      hojaIdx: number
      numeroHoja: number
      tituloHoja: string
      nombre: string
      textoIndexado: string
      etiquetaPrecio?: string
      sinStock: boolean
    }> = []
    let numImagen = 0
    hojas.forEach((hoja, hojaIdx) => {
      if (hoja.tipo === 'titulo') return
      numImagen += 1
      for (const zona of hoja.zonasPedido || []) {
        const tieneOpciones = (zona.opciones?.length ?? 0) > 0
        const prod = zona.productoId ? productosVinculados[zona.productoId] : undefined
        const preciosOps = (zona.opciones || [])
          .map((op) => (op.productoId ? productosVinculados[op.productoId]?.precio : 0) || 0)
          .filter((p) => p > 0)
        let etiquetaPrecio: string | undefined
        if (tieneOpciones && preciosOps.length > 0) {
          const min = Math.min(...preciosOps)
          const max = Math.max(...preciosOps)
          etiquetaPrecio = min === max ? formatearPrecioCarta(min) : `desde ${formatearPrecioCarta(min)}`
        } else if (prod && prod.precio > 0) {
          etiquetaPrecio = formatearPrecioCarta(prod.precio)
        }
        const sinStock = tieneOpciones
          ? zona.opciones!.every((op) => Boolean(op.productoId && productosVinculados[op.productoId]?.sinStock))
          : Boolean(prod?.sinStock)
        const extras = (zona.opciones || [])
          .flatMap((op) => [op.etiqueta, op.nombrePedido || ''])
          .join(' ')
        lista.push({
          clave: `${hoja.id}:${zona.id}`,
          hojaIdx,
          numeroHoja: numImagen,
          tituloHoja: hoja.titulo.trim() || `Hoja ${numImagen}`,
          nombre: zona.nombre,
          textoIndexado: normalizarBusquedaCarta(`${zona.nombre} ${extras} ${hoja.titulo}`),
          etiquetaPrecio,
          sinStock,
        })
      }
    })
    return lista
  }, [hojas, productosVinculados, tieneZonasInteractivas])

  const resultadosBusqueda = useMemo(() => {
    const q = normalizarBusquedaCarta(textoBusqueda)
    if (q.length < 2) return []
    const tokens = q.split(/\s+/).filter(Boolean)
    return indiceBusquedaPlatos
      .filter((item) => tokens.every((t) => item.textoIndexado.includes(t)))
      .slice(0, 8)
  }, [indiceBusquedaPlatos, textoBusqueda])

  // Registrar 1 vista de carta por sesión en segundo plano
  useEffect(() => {
    if (vistaRegistradaRef.current) return
    vistaRegistradaRef.current = true
    try {
      const marca = 'chefsy_carta_vista_enviada'
      if (window.sessionStorage.getItem(marca) === '1') return
      window.sessionStorage.setItem(marca, '1')
    } catch {
      // Continuar
    }
    enviarEventoAnaliticaCarta({ tipo: 'vista_carta' })
  }, [])

  const totalItemsBandeja = useMemo(
    () => bandeja.reduce((acc, item) => acc + item.cantidad, 0),
    [bandeja]
  )

  const resumenSubtotalBandeja = useMemo(() => {
    let subtotal = 0
    let conPrecio = 0
    let sinPrecio = 0
    for (const item of bandeja) {
      if (typeof item.precio === 'number' && item.precio > 0) {
        subtotal += item.precio * item.cantidad
        conPrecio += item.cantidad
      } else {
        sinPrecio += item.cantidad
      }
    }
    return { subtotal, conPrecio, sinPrecio }
  }, [bandeja])

  const cantidadesPorClave = useMemo(() => {
    const mapa = new Map<string, number>()
    for (const item of bandeja) {
      const partes = item.clave.split(':')
      const claveZona = partes.length >= 2 ? `${partes[0]}:${partes[1]}` : item.clave
      mapa.set(claveZona, (mapa.get(claveZona) || 0) + item.cantidad)
    }
    return mapa
  }, [bandeja])

  const urlsImagenesActivas = useMemo(
    () =>
      hojas
        .filter((h) => h.tipo !== 'titulo' && Boolean(h.imagenUrl))
        .map((h) => h.imagenUrl),
    [hojas]
  )

  const urlsImagenesRetener = useMemo(() => {
    const lista: string[] = []
    for (const h of hojas) {
      if (h.tipo === 'titulo') continue
      if (h.imagenUrl) lista.push(h.imagenUrl)
      if (h.imagenFallbackUrl) lista.push(h.imagenFallbackUrl)
    }
    return lista
  }, [hojas])

  const whatsappUrl = useMemo(() => construirEnlaceWhatsAppCarta(config), [config])
  const fechaActualizacion = useMemo(
    () => formatearFechaActualizacionCarta(config.updatedAt),
    [config.updatedAt]
  )

  // ├ìndice de chips: si hay t├¡tulos separadores o l├íminas con t├¡tulo, mostramos solo esos saltos limpios
  const chipsSecciones = useMemo(() => {
    const conTitulo = hojas
      .map((hoja, idx) => ({ hoja, idx, etiqueta: hoja.titulo.trim() }))
      .filter((item) => Boolean(item.etiqueta))
    if (conTitulo.length < 2 && !(conTitulo.length === 1 && hojas.length > 1)) {
      return []
    }
    return conTitulo
  }, [hojas])

  const tieneIndiceTitulos = chipsSecciones.length > 0

  // Contador de hojas de imagen (excluyendo separadores de t├¡tulo para que "2 / 6" cuente p├íginas reales)
  const infoPaginasImagen = useMemo(() => {
    const indicesImagen: number[] = []
    hojas.forEach((h, idx) => {
      if (h.tipo !== 'titulo') indicesImagen.push(idx)
    })
    const total = indicesImagen.length
    if (total === 0) return { actual: 0, total: 0 }
    // Encontrar la p├ígina de imagen actual o m├ís cercana hacia atr├ís/adelante
    let actualPos = indicesImagen.findIndex((idx) => idx === indiceActivo)
    if (actualPos === -1) {
      // Si el elemento activo es un t├¡tulo, apuntamos a la primera imagen que viene despu├®s (o la ├║ltima anterior)
      const siguienteIdx = indicesImagen.findIndex((idx) => idx > indiceActivo)
      actualPos = siguienteIdx !== -1 ? siguienteIdx : total - 1
    }
    return { actual: actualPos + 1, total }
  }, [hojas, indiceActivo])

  // Chip activo: el ├║ltimo chip cuyo ├¡ndice sea <= indiceActivo
  const chipActivoIdx = useMemo(() => {
    if (!tieneIndiceTitulos) return -1
    let elegido = chipsSecciones[0].idx
    for (const chip of chipsSecciones) {
      if (chip.idx <= indiceActivo) {
        elegido = chip.idx
      } else {
        break
      }
    }
    return elegido
  }, [chipsSecciones, indiceActivo, tieneIndiceTitulos])

  // ├ìndice de la primera imagen real para priorizar LCP
  const indicePrimeraImagen = useMemo(
    () => hojas.findIndex((h) => h.tipo !== 'titulo'),
    [hojas]
  )

  // ÔöÇÔöÇ Modo offline exclusivo de /carta (Service Worker + ahorro de datos 2G) ÔöÇÔöÇ
  useEffect(() => {
    if (typeof window === 'undefined') return

    const nav = window.navigator as Navigator & {
      connection?: InfoConexionRedCarta & {
        addEventListener?: (type: string, cb: () => void) => void
        removeEventListener?: (type: string, cb: () => void) => void
      }
    }

    const actualizarEstadoRed = () => {
      setSinConexion(!window.navigator.onLine)
      const info = detectarConexionLentaCarta(nav.connection)
      setAhorroDatos(info.ahorroDatos)
    }
    actualizarEstadoRed()
    window.addEventListener('online', actualizarEstadoRed)
    window.addEventListener('offline', actualizarEstadoRed)
    nav.connection?.addEventListener?.('change', actualizarEstadoRed)

    let cancelado = false
    const enviarAssetsAlSw = (sw: ServiceWorker | null | undefined) => {
      if (!sw || urlsImagenesActivas.length === 0) return
      const { ahorroDatos: esLenta } = detectarConexionLentaCarta(nav.connection)
      try {
        sw.postMessage({
          type: 'SYNC_CARTA_ASSETS',
          urls: urlsImagenesActivas,
          urlsRetener: urlsImagenesRetener,
          // En 2G o Ahorro de datos evitamos precargar todas las hojas de golpe
          // para no saturar la descarga de la hoja que el cliente est├í viendo.
          soloLimpiar: esLenta,
        })
      } catch {
        // Ignorar si el worker est├í cerr├índose
      }
    }

    if ('serviceWorker' in window.navigator) {
      window.navigator.serviceWorker
        .register('/carta/sw.js', { scope: '/carta' })
        .then((registro) => {
          if (cancelado) return
          const activo = registro.active || registro.waiting || registro.installing
          if (activo) {
            if (activo.state === 'activated') {
              enviarAssetsAlSw(activo)
            } else {
              activo.addEventListener('statechange', () => {
                if (activo.state === 'activated') {
                  enviarAssetsAlSw(activo)
                }
              })
            }
          }
          return window.navigator.serviceWorker.ready
        })
        .then((registroListo) => {
          if (!cancelado && registroListo?.active) {
            enviarAssetsAlSw(registroListo.active)
          }
        })
        .catch(() => {
          // En entornos sin HTTPS o con SW deshabilitado, /carta sigue funcionando online normal
        })
    }

    return () => {
      cancelado = true
      window.removeEventListener('online', actualizarEstadoRed)
      window.removeEventListener('offline', actualizarEstadoRed)
      nav.connection?.removeEventListener?.('change', actualizarEstadoRed)
    }
  }, [urlsImagenesActivas, urlsImagenesRetener])

  // Zoom permitido: detectamos la escala visual para ofrecer restablecer la vista
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const actualizarZoom = () => setZoomActivo(vv.scale > 1.05)
    actualizarZoom()
    vv.addEventListener('resize', actualizarZoom)
    return () => vv.removeEventListener('resize', actualizarZoom)
  }, [])
  // ÔöÇÔöÇ Seguimiento de secci├│n/p├ígina actual al hacer scroll ÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇÔöÇ
  useEffect(() => {
    if (hojas.length <= 1) return

    const ratios = new Map<number, number>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const idx = Number((entry.target as HTMLElement).dataset.hojaIndex)
          if (!Number.isNaN(idx)) {
            ratios.set(idx, entry.intersectionRatio)
          }
        }
        let mejorIndice = -1
        let mejorRatio = 0
        ratios.forEach((ratio, idx) => {
          if (ratio > mejorRatio) {
            mejorRatio = ratio
            mejorIndice = idx
          }
        })
        if (mejorIndice >= 0) {
          setIndiceActivo(mejorIndice)
        }
      },
      {
        rootMargin: '-15% 0px -35% 0px',
        threshold: [0, 0.15, 0.35, 0.6, 0.85, 1],
      }
    )

    hojasRefs.current.forEach((el) => {
      if (el) observer.observe(el)
    })

    const onScroll = () => {
      setMostrarSubir(window.scrollY > 480)
    }
    window.addEventListener('scroll', onScroll, { passive: true })

    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', onScroll)
    }
  }, [hojas.length])

  // Mantener visible el chip activo dentro de la barra horizontal
  useEffect(() => {
    if (!tieneIndiceTitulos || !chipsContainerRef.current || chipActivoIdx < 0) return
    const chipActivo = chipsContainerRef.current.querySelector(
      `[data-chip-index="${chipActivoIdx}"]`
    ) as HTMLElement | null
    if (chipActivo) {
      chipActivo.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
    }
  }, [chipActivoIdx, tieneIndiceTitulos])

  // ── Modo admin (solo sesión admin): click derecho sobre la carta ──
  const zonaAdminSeleccionada = (() => {
    if (!zonaAdminActiva) return null
    const hoja = hojas.find((h) => h.id === zonaAdminActiva.hojaId)
    const zona = hoja?.zonasPedido?.find((z) => z.id === zonaAdminActiva.zonaId)
    return hoja && zona ? { hoja, zona } : null
  })()

  const persistirHojasAdmin = async (nuevasHojas: HojaCarta[]): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/carta', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...config, hojas: nuevasHojas }),
      })
      if (!res.ok) return false
      const data = await res.json().catch(() => ({}))
      if (Array.isArray(data?.carta?.hojas)) actualizarHojas(data.carta.hojas)
      return true
    } catch {
      return false
    }
  }

  const guardarZonaAdmin = async (zonaActualizada: ZonaPedidoCarta): Promise<boolean> => {
    if (!zonaAdminSeleccionada) return false
    const previas = hojasRecientesRef.current
    const nuevas = hojasRecientesRef.current.map((h) =>
      h.id !== zonaAdminSeleccionada.hoja.id
        ? h
        : {
            ...h,
            zonasPedido: (h.zonasPedido || []).map((z) =>
              z.id === zonaActualizada.id ? zonaActualizada : z
            ),
          }
    )
    actualizarHojas(nuevas)
    if (zonaActualizada.productoId) {
      const prod = productosAdmin.find((p) => p.id === zonaActualizada.productoId)
      if (prod) {
        setProductosVinculados((prev) =>
          prev[prod.id] ? prev : { ...prev, [prod.id]: prod }
        )
      }
    }
    const ok = await persistirHojasAdmin(nuevas)
    if (!ok) actualizarHojas(previas)
    return ok
  }

  const eliminarZonaAdmin = async (): Promise<boolean> => {
    if (!zonaAdminSeleccionada) return false
    const previas = hojasRecientesRef.current
    const nuevas = hojasRecientesRef.current.map((h) =>
      h.id !== zonaAdminSeleccionada.hoja.id
        ? h
        : {
            ...h,
            zonasPedido: (h.zonasPedido || []).filter(
              (z) => z.id !== zonaAdminSeleccionada.zona.id
            ),
          }
    )
    actualizarHojas(nuevas)
    const ok = await persistirHojasAdmin(nuevas)
    if (ok) setZonaAdminActiva(null)
    else actualizarHojas(previas)
    return ok
  }

  const usarPrecioLaminaAdmin = async (productoId: string, precio: number): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/carta/actualizar-precio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productoId, precio }),
      })
      if (!res.ok) return false
      setProductosAdmin((prev) =>
        prev.map((p) => (p.id === productoId ? { ...p, precio } : p))
      )
      setProductosVinculados((prev) =>
        prev[productoId] ? { ...prev, [productoId]: { ...prev[productoId], precio } } : prev
      )
      return true
    } catch {
      return false
    }
  }

  const manejarClickDerechoCarta = (evento: React.MouseEvent, hoja: HojaCarta) => {
    if (!esAdmin) return
    evento.preventDefault()
    const zonaEl = (evento.target as HTMLElement).closest<HTMLElement>('[data-zona-id]')
    if (zonaEl?.dataset.zonaId) {
      setZonaAdminActiva({ hojaId: hoja.id, zonaId: zonaEl.dataset.zonaId })
      return
    }
    const rect = (evento.currentTarget as HTMLElement).getBoundingClientRect()
    const x = Math.min(92, Math.max(0, ((evento.clientX - rect.left) / rect.width) * 100))
    const y = Math.min(95, Math.max(0, ((evento.clientY - rect.top) / rect.height) * 100))
    const nuevaZona: ZonaPedidoCarta = {
      id: `admin-${Date.now()}`,
      nombre: 'Nuevo plato',
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      ancho: 30,
      alto: 8,
    }
    actualizarHojas(
      hojasRecientesRef.current.map((h) =>
        h.id === hoja.id ? { ...h, zonasPedido: [...(h.zonasPedido || []), nuevaZona] } : h
      )
    )
    setZonaAdminActiva({ hojaId: hoja.id, zonaId: nuevaZona.id })
  }

  // Arrastre y redimensión directos sobre la lámina (solo admin).
  const arrastreZonaRef = useRef<{
    hojaId: string
    zonaId: string
    modo: 'mover' | 'redimensionar'
    startX: number
    startY: number
    rectW: number
    rectH: number
    origX: number
    origY: number
    origAncho: number
    origAlto: number
    lastX: number
    lastY: number
    lastAncho: number
    lastAlto: number
  } | null>(null)

  const iniciarArrastreZona = (
    e: React.PointerEvent,
    hojaId: string,
    zona: ZonaPedidoCarta,
    modo: 'mover' | 'redimensionar' = 'mover'
  ) => {
    if (!esAdmin) return
    const articulo = (e.currentTarget as HTMLElement).closest('article')
    const rect = articulo?.getBoundingClientRect()
    if (!rect) return
    if (modo === 'mover') setZonaAdminActiva({ hojaId, zonaId: zona.id })
    arrastreZonaRef.current = {
      hojaId,
      zonaId: zona.id,
      modo,
      startX: e.clientX,
      startY: e.clientY,
      rectW: rect.width,
      rectH: rect.height,
      origX: zona.x,
      origY: zona.y,
      origAncho: zona.ancho,
      origAlto: zona.alto,
      lastX: zona.x,
      lastY: zona.y,
      lastAncho: zona.ancho,
      lastAlto: zona.alto,
    }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }

  const moverArrastreZona = (e: React.PointerEvent) => {
    const arr = arrastreZonaRef.current
    if (!arr) return
    const dx = ((e.clientX - arr.startX) / arr.rectW) * 100
    const dy = ((e.clientY - arr.startY) / arr.rectH) * 100
    if (arr.modo === 'mover') {
      arr.lastX = Math.min(100 - arr.origAncho, Math.max(0, arr.origX + dx))
      arr.lastY = Math.min(100 - arr.origAlto, Math.max(0, arr.origY + dy))
    } else {
      arr.lastAncho = Math.min(100 - arr.origX, Math.max(5, arr.origAncho + dx))
      arr.lastAlto = Math.min(100 - arr.origY, Math.max(2, arr.origAlto + dy))
    }
    const { lastX, lastY, lastAncho, lastAlto } = arr
    actualizarHojas(
      hojasRecientesRef.current.map((h) =>
        h.id !== arr.hojaId
          ? h
          : {
              ...h,
              zonasPedido: (h.zonasPedido || []).map((z) =>
                z.id !== arr.zonaId ? z : { ...z, x: lastX, y: lastY, ancho: lastAncho, alto: lastAlto }
              ),
            }
      )
    )
  }

  const terminarArrastreZona = () => {
    const arr = arrastreZonaRef.current
    if (!arr) return
    arrastreZonaRef.current = null
    const { lastX, lastY, lastAncho, lastAlto } = arr
    const nuevas = hojasRecientesRef.current.map((h) =>
      h.id !== arr.hojaId
        ? h
        : {
            ...h,
            zonasPedido: (h.zonasPedido || []).map((z) =>
              z.id !== arr.zonaId ? z : { ...z, x: lastX, y: lastY, ancho: lastAncho, alto: lastAlto }
            ),
          }
    )
    void persistirHojasAdmin(nuevas)
  }

  // Preferencia de marcas persistente (por defecto: activadas en la primera visita)
  useEffect(() => {
    try {
      const guardado = window.localStorage.getItem(CLAVE_MODO_MARCAR_CARTA)
      if (guardado === '0') setMarcarPlatos(false)
      else if (guardado === '1') setMarcarPlatos(true)
    } catch {
      // Sin almacenamiento: queda el default activado
    }
  }, [])

  const alternarMarcarPlatos = () => {
    const nuevo = !marcarPlatos
    setMarcarPlatos(nuevo)
    try {
      window.localStorage.setItem(CLAVE_MODO_MARCAR_CARTA, nuevo ? '1' : '0')
    } catch {
      // Ignorar
    }
  }

  // Pulso-guía al tocar el cartel: realza todas las zonas para intuir que son
  // tocables. Con cooldown de 4 s para que los toques seguidos no relancen
  // animaciones en cadena ni lagee la pantalla.
  const dispararPulsoGuiado = () => {
    const ahora = Date.now()
    if (ahora - ultimoPulsoManualRef.current < 4000) return
    ultimoPulsoManualRef.current = ahora
    const ids = hojas
      .filter((hoja) => hoja.tipo !== 'titulo' && (hoja.zonasPedido?.length ?? 0) > 0)
      .map((hoja) => hoja.id)
    if (ids.length === 0) return
    if (timerPulsoManualRef.current !== null) window.clearTimeout(timerPulsoManualRef.current)
    setHojasPulsando((prev) => {
      const copia = { ...prev }
      ids.forEach((id) => {
        copia[id] = true
      })
      return copia
    })
    timerPulsoManualRef.current = window.setTimeout(() => {
      setHojasPulsando((prev) => {
        const copia = { ...prev }
        ids.forEach((id) => {
          delete copia[id]
        })
        return copia
      })
    }, 1900)
  }

  // ── Guía anclada de descubribilidad: persiste hasta el primer pedido ──
  useEffect(() => {
    if (!tieneZonasInteractivas) return
    let mostrarGuia = false
    try {
      mostrarGuia = window.localStorage.getItem(CLAVE_PRIMER_PEDIDO_CARTA) !== '1'
    } catch {
      mostrarGuia = true
    }
    if (mostrarGuia) {
      setGuiaVisible(true)
      if (!guiaRegistradaRef.current) {
        guiaRegistradaRef.current = true
        enviarEventoAnaliticaCarta({ tipo: 'guia_vista' })
      }
    }
  }, [tieneZonasInteractivas])

  // Limpiar el temporizador del toast de deshacer al salir
  useEffect(() => {
    return () => {
      if (timerToastRef.current !== null) window.clearTimeout(timerToastRef.current)
    }
  }, [])

  // ── Pulso inicial de 1.5s la primera vez que entra en vista cada hoja con zonas ──
  useEffect(() => {
    if (!tieneZonasInteractivas) return
    const timers: number[] = []

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.2) continue
          const hojaId = (entry.target as HTMLElement).dataset.hojaId
          if (!hojaId || hojasAnimadasRef.current.has(hojaId)) continue
          hojasAnimadasRef.current.add(hojaId)
          setHojasPulsando((prev) => ({ ...prev, [hojaId]: true }))
          const t = window.setTimeout(() => {
            setHojasPulsando((prev) => {
              if (!prev[hojaId]) return prev
              const copia = { ...prev }
              delete copia[hojaId]
              return copia
            })
          }, 1900)
          timers.push(t)
        }
      },
      { threshold: [0.2, 0.45] }
    )

    hojas.forEach((hoja, idx) => {
      if (hoja.tipo !== 'titulo' && (hoja.zonasPedido?.length ?? 0) > 0) {
        const el = hojasRefs.current[idx]
        if (el) observer.observe(el)
      }
    })

    return () => {
      observer.disconnect()
      timers.forEach((t) => window.clearTimeout(t))
    }
  }, [hojas, tieneZonasInteractivas])

  const irAHoja = (indice: number) => {
    const el = hojasRefs.current[indice]
    if (!el) return
    const headerEl = document.querySelector('header')
    const offset = headerEl
      ? headerEl.getBoundingClientRect().height + 8
      : tieneIndiceTitulos
        ? 104
        : 62
    const top = el.getBoundingClientRect().top + window.scrollY - offset
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
    setIndiceActivo(indice)
  }

  // Best-effort: volver a escala 1 tocando el viewport (no hay API estándar)
  const restablecerVista = () => {
    const meta = document.querySelector('meta[name="viewport"]')
    const original = meta?.getAttribute('content') || 'width=device-width, initial-scale=1'
    if (meta) {
      meta.setAttribute(
        'content',
        'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no'
      )
      window.setTimeout(() => {
        meta.setAttribute('content', original)
        setZoomActivo(false)
      }, 400)
    }
  }

  const agregarItemConVuelo = (
    params: {
      clave: string
      hojaId: string
      zonaId: string
      nombreZona: string
      variante?: string
      nombreMostrar: string
      prod: ProductoVinculadoCarta | undefined
      recargoPrecio?: number
      startX: number
      startY: number
    }
  ) => {
    const { clave, hojaId, zonaId, nombreZona, variante, nombreMostrar, prod, recargoPrecio, startX, startY } = params
    try {
      if (typeof window !== 'undefined' && typeof window.navigator?.vibrate === 'function') {
        window.navigator.vibrate(15)
      }
    } catch {
      // Ignorar en navegadores sin soporte
    }

    setBandeja((prev) => {
      const existente = prev.find((item) => item.clave === clave)
      if (existente) {
        return prev.map((item) =>
          item.clave === clave ? { ...item, cantidad: item.cantidad + 1 } : item
        )
      }
      return [
        ...prev,
        {
          clave,
          hojaId,
          zonaId,
          nombreZona,
          variante,
          productoId: prod?.id,
          nombre: nombreMostrar,
          cantidad: 1,
          precio: prod && prod.precio > 0 ? prod.precio + (recargoPrecio || 0) : undefined,
          recargoPrecio: recargoPrecio || undefined,
          imagenUrl: prod?.imagenUrl,
          descripcion: prod?.descripcion,
        },
      ]
    })

    // Primer agregado exitoso: la guía no vuelve en visitas siguientes
    setGuiaVisible(false)
    try {
      window.localStorage.setItem(CLAVE_PRIMER_PEDIDO_CARTA, '1')
    } catch {
      // Sin almacenamiento: la guía solo se oculta en esta sesión
    }

    // Red de seguridad tras el primer toque: toast con deshacer
    setToastQuitar({
      clave,
      nombre: nombreMostrar,
      hojaId,
      zonaId,
      nombreZona,
      variante,
      productoId: prod?.id,
      secuencia: ++toastSecuenciaRef.current,
    })
    if (timerToastRef.current !== null) window.clearTimeout(timerToastRef.current)
    timerToastRef.current = window.setTimeout(() => setToastQuitar(null), 5000)

    // Primer agregado de la sesion: el servidor deriva el tiempo desde la vista
    if (!primerAgregadoRegistradoRef.current) {
      primerAgregadoRegistradoRef.current = true
      enviarEventoAnaliticaCarta({
        tipo: 'primer_agregado',
        hojaId,
        zonaId,
        nombreZona,
        variante,
        productoId: prod?.id,
      })
    }

    const destinoRect = bandejaRef.current?.getBoundingClientRect()
    const endX = destinoRect ? destinoRect.left + destinoRect.width / 2 : window.innerWidth - 76
    const endY = destinoRect ? destinoRect.top + destinoRect.height / 2 : window.innerHeight - 40

    const idVuelo = ++vueloIdRef.current
    setVuelosActivos((prev) => [
      ...prev.slice(-4),
      {
        id: idVuelo,
        nombre: nombreMostrar,
        x: startX,
        y: startY,
        dx: endX - startX,
        dy: endY - startY,
      },
    ])

    window.setTimeout(() => {
      setBandejaPop(true)
      window.setTimeout(() => setBandejaPop(false), 360)
    }, 360)

    window.setTimeout(() => {
      setVuelosActivos((prev) => prev.filter((v) => v.id !== idVuelo))
    }, 560)
  }

  const tocarZonaPedido = (
    evento: React.MouseEvent<HTMLButtonElement>,
    hojaId: string,
    zona: NonNullable<HojaCarta['zonasPedido']>[number]
  ) => {
    evento.preventDefault()

    if (esAdmin) {
      setZonaAdminActiva({ hojaId, zonaId: zona.id })
      return
    }

    const origenRect = evento.currentTarget.getBoundingClientRect()
    const startX = origenRect.left + origenRect.width / 2
    const startY = origenRect.top + origenRect.height / 2

    if (zona.opciones && zona.opciones.length > 0) {
      const todasSinStock = zona.opciones.every((op) => {
        const opProd = op.productoId ? productosVinculados[op.productoId] : undefined
        return Boolean(opProd?.sinStock)
      })
      if (todasSinStock) return

      try {
        if (typeof window !== 'undefined' && typeof window.navigator?.vibrate === 'function') {
          window.navigator.vibrate(10)
        }
      } catch {
        // Ignorar
      }
      setSelectorVariante({ hojaId, zona, origenX: startX, origenY: startY })
      return
    }

    const prod = zona.productoId ? productosVinculados[zona.productoId] : undefined
    if (prod?.sinStock) return

    const clave = `${hojaId}:${zona.id}`
    const nombreMostrar = construirNombreItemCarta({
      nombreZona: zona.nombre,
      nombreProducto: prod?.nombre,
      tituloHoja: hojas.find((h) => h.id === hojaId)?.titulo,
    })
    enviarEventoAnaliticaCarta({
      tipo: 'clic_zona',
      hojaId,
      zonaId: zona.id,
      nombreZona: zona.nombre,
      productoId: prod?.id,
    })
    agregarItemConVuelo({
      clave,
      hojaId,
      zonaId: zona.id,
      nombreZona: zona.nombre,
      nombreMostrar,
      prod,
      startX,
      startY,
    })
  }

  const elegirVarianteZona = (opcion: OpcionZonaCarta) => {
    if (!selectorVariante) return
    const prod = opcion.productoId ? productosVinculados[opcion.productoId] : undefined
    const { hojaId, zona, origenX, origenY } = selectorVariante
    const textoElegido = opcion.nombrePedido?.trim() || `${zona.nombre} (${opcion.etiqueta})`
    const esComboElegido = /^\d+\s+\S+.*[+,]/.test(textoElegido)
    const productoExactoElegido = prod?.nombre?.trim().toLowerCase() === textoElegido.toLowerCase()
    if (prod?.sinStock && !(esComboElegido && !productoExactoElegido)) return
    const clave = `${hojaId}:${zona.id}:${opcion.id}`
    const nombreMostrar = (() => {
      const nombreProducto = prod?.nombre?.trim() || ''
      const esCombo = /^\d+\s+\S+.*[+,]/.test(textoElegido)
      const productoExacto = nombreProducto && nombreProducto.toLowerCase() === textoElegido.toLowerCase()
      if (esCombo && !productoExacto) return textoElegido
      const nombreConContexto = construirNombreItemCarta({
        nombreZona: textoElegido,
        nombreProducto: prod?.nombre,
        tituloHoja: hojas.find((h) => h.id === hojaId)?.titulo,
      })
      // Doble/Triple sin producto propio: la comanda dice la burger elegida,
      // no solo la variante ("Burger Cheese Doble", no "Doble").
      const etiquetaNorm = opcion.etiqueta.trim().toLowerCase()
      const esDobleTriple = etiquetaNorm === 'doble' || etiquetaNorm === 'triple'
      if (esDobleTriple && opcion.recargoPrecio) {
        const yaDiceVariante = nombreConContexto.toLowerCase().includes(etiquetaNorm)
        return yaDiceVariante ? nombreConContexto : `${nombreConContexto} ${opcion.etiqueta.trim()}`
      }
      return nombreConContexto
    })()

    setSelectorVariante(null)
    enviarEventoAnaliticaCarta({
      tipo: 'clic_variante',
      hojaId,
      zonaId: zona.id,
      nombreZona: zona.nombre,
      variante: opcion.etiqueta,
      productoId: prod?.id,
    })
    agregarItemConVuelo({
      clave,
      hojaId,
      zonaId: zona.id,
      nombreZona: zona.nombre,
      variante: opcion.etiqueta,
      nombreMostrar,
      prod,
      recargoPrecio: opcion.recargoPrecio,
      startX: origenX,
      startY: origenY,
    })
  }

  const enfocarResultadoBusqueda = (hojaIdx: number, claveZona: string) => {
    const itemBuscado = indiceBusquedaPlatos.find((item) => item.clave === claveZona)
    if (itemBuscado) {
      const [hojaIdBand, zonaIdBand] = claveZona.split(':')
      enviarEventoAnaliticaCarta({
        tipo: 'clic_resultado_busqueda',
        hojaId: hojaIdBand,
        zonaId: zonaIdBand,
        nombreZona: itemBuscado.nombre,
      })
    }
    setTextoBusqueda('')
    irAHoja(hojaIdx)
    setZonaResaltadaClave(claveZona)
    if (timerResaltadoRef.current) {
      window.clearTimeout(timerResaltadoRef.current)
    }
    timerResaltadoRef.current = window.setTimeout(() => {
      setZonaResaltadaClave(null)
    }, 2500)
  }

  const actualizarCantidadBandeja = (clave: string, delta: number) => {
    try {
      if (typeof window !== 'undefined' && typeof window.navigator?.vibrate === 'function') {
        window.navigator.vibrate(10)
      }
    } catch {
      // Ignorar
    }
    setBandeja((prev) =>
      prev
        .map((item) =>
          item.clave === clave ? { ...item, cantidad: item.cantidad + delta } : item
        )
        .filter((item) => item.cantidad > 0)
    )
  }

  return (
    <div className="min-h-dvh bg-[#efede8] text-stone-900 select-none touch-manipulation [-webkit-touch-callout:none] flex flex-col">
      {/* ÔöÇÔöÇ Cabecera sticky sobria estilo visor de documento ÔöÇÔöÇ */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-stone-200/90">
        <div className="max-w-3xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/logo.jpg"
              alt="Chefsy"
              width={34}
              height={34}
              draggable={false}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg object-contain bg-white border border-stone-200 shrink-0"
            />
            <div className="min-w-0 leading-tight">
              <h1 className="text-sm sm:text-[15px] font-bold tracking-tight text-stone-900 truncate">
                {config.titulo}
              </h1>
              {sinConexion ? (
                <p className="text-[11px] font-semibold text-amber-700 flex items-center gap-1.5 truncate mt-0.5">
                  <WifiOff size={11} className="shrink-0" />
                  <span>Sin conexi├│n ┬À Carta guardada</span>
                </p>
              ) : (
                config.mostrarEstadoHorario && (
                  <p className="text-[11px] font-medium text-stone-500 flex items-center gap-1.5 truncate mt-0.5">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        estadoHorario.abierto ? 'bg-[#2A6348]' : 'bg-stone-400'
                      }`}
                    />
                    <span className={estadoHorario.abierto ? 'text-[#2A6348] font-semibold' : ''}>
                      {estadoHorario.etiquetaCorta}
                    </span>
                  </p>
                )
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {ahorroDatos && !sinConexion && (
              <span
                title="Conexi├│n lenta o ahorro de datos: cargamos cada hoja a medida que baj├ís"
                className="text-[10px] font-bold text-stone-600 bg-stone-100 border border-stone-200/80 px-2 py-1 rounded-full"
              >
                Ahorro
              </span>
            )}
            {infoPaginasImagen.total > 1 && (
              <span
                aria-live="polite"
                className="text-[11px] font-semibold tabular-nums text-stone-600 bg-stone-100 border border-stone-200/80 px-2.5 py-1 rounded-full"
              >
                {infoPaginasImagen.actual} / {infoPaginasImagen.total}
              </span>
            )}

            {/* Chefsitos está en desarrollo: solo se muestra con sesión admin. */}
            {esAdmin && (
              <button
                type="button"
                onClick={() => setModalChefsitosAbierto(true)}
                aria-label="Mis Chefsitos"
                title="Mis Chefsitos"
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#2A6348]/25 bg-[#2A6348]/10 px-2.5 text-[11px] font-bold text-[#2A6348] hover:bg-[#2A6348]/15 cursor-pointer"
              >
                <Gift size={14} />
                <span className="hidden sm:inline">Chefsitos</span>
              </button>
            )}

            {tieneZonasInteractivas && (
              <button
                type="button"
                onClick={alternarMarcarPlatos}
                aria-pressed={marcarPlatos}
                aria-label={marcarPlatos ? 'Ocultar marcas de platos pedidos' : 'Marcar platos pedidos'}
                title={marcarPlatos ? 'Ocultar marcas' : 'Marcar platos'}
                className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border transition-colors ${
                  marcarPlatos
                    ? 'border-[#2A6348] bg-[#2A6348] text-white'
                    : 'border-stone-200/90 bg-stone-100 text-stone-700 hover:bg-stone-200/80'
                }`}
              >
                <Highlighter size={14} />
              </button>
            )}

          </div>
        </div>

        {/* ── Buscador rápido de platos con resaltado sobre la carta ── */}
        {tieneZonasInteractivas && (
          <div className="max-w-3xl mx-auto px-3 sm:px-4 pb-2.5">
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={textoBusqueda}
                onChange={(e) => setTextoBusqueda(e.target.value)}
                onFocus={() => {
                  if (!busquedaRegistradaRef.current) {
                    busquedaRegistradaRef.current = true
                    enviarEventoAnaliticaCarta({ tipo: 'abrir_busqueda' })
                  }
                }}
                placeholder="Buscar plato (ej: roquefort, lomo, especial)..."
                className="w-full rounded-full border border-stone-300 bg-stone-50 pl-9 pr-9 py-2 text-xs font-semibold text-stone-800 placeholder:text-stone-400 outline-none focus:border-[#2A6348] focus:bg-white"
              />
              {textoBusqueda && (
                <button
                  type="button"
                  onClick={() => setTextoBusqueda('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-600 cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            {textoBusqueda.trim().length >= 2 && (
              <div className="mt-1.5 rounded-2xl border border-stone-200 bg-white shadow-lg overflow-hidden">
                {resultadosBusqueda.length === 0 ? (
                  <p className="px-3.5 py-2.5 text-xs text-stone-500">
                    No encontramos ningún plato con &ldquo;{textoBusqueda.trim()}&rdquo;.
                  </p>
                ) : (
                  <ul className="divide-y divide-stone-100 max-h-56 overflow-y-auto">
                    {resultadosBusqueda.map((item) => (
                      <li key={item.clave}>
                        <button
                          type="button"
                          onClick={() => enfocarResultadoBusqueda(item.hojaIdx, item.clave)}
                          className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-stone-50 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-stone-900 truncate">
                              {item.nombre}
                            </p>
                            <p className="text-[10px] text-stone-400 truncate">
                              {item.tituloHoja}
                              {item.sinStock ? ' · Sin stock' : ''}
                            </p>
                          </div>
                          {item.etiquetaPrecio && (
                            <span className="shrink-0 rounded-full bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 text-[10px] font-extrabold tabular-nums text-[#2A6348]">
                              {item.etiquetaPrecio}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {/* ── Índice rápido por secciones (títulos separadores o hojas nombradas) ── */}
        {tieneIndiceTitulos && (
          <nav
            aria-label="Secciones de la carta"
            ref={chipsContainerRef}
            className="max-w-3xl mx-auto px-3 sm:px-4 pb-2.5 pt-0.5 flex items-center gap-1.5 overflow-x-auto scrollbar-hide touch-pan-x"
          >
            {chipsSecciones.map(({ hoja, idx, etiqueta }) => {
              const activa = chipActivoIdx === idx
              return (
                <button
                  key={hoja.id}
                  type="button"
                  data-chip-index={idx}
                  onClick={() => irAHoja(idx)}
                  className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                    activa
                      ? 'bg-[#2A6348] text-white'
                      : 'bg-stone-100 text-stone-600 hover:bg-stone-200/80'
                  }`}
                >
                  {etiqueta}
                </button>
              )
            })}
          </nav>
        )}
      </header>

      {/* ÔöÇÔöÇ Cuerpo del visor estilo PDF ÔöÇÔöÇ */}
      <main className="flex-1 w-full max-w-[780px] mx-auto px-0 sm:px-4 py-2 sm:py-6 pb-28 sm:pb-24">
        {hojas.length === 0 ? (
          <div className="mx-4 my-12 bg-white border border-stone-200 rounded-2xl p-8 text-center max-w-md sm:mx-auto space-y-4">
            <div className="w-12 h-12 rounded-xl bg-stone-100 text-stone-500 flex items-center justify-center mx-auto">
              <FileText size={22} />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-stone-900">Carta en actualizaci├│n</h2>
              <p className="text-sm text-stone-500 leading-relaxed">
                Estamos cargando las hojas nuevas de nuestra carta. Mientras tanto pod├®s pedir por WhatsApp o ver la tienda online.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2 justify-center">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 bg-[#2A6348] hover:bg-[#22503a] text-white text-sm font-semibold px-5 py-2.5 rounded-full transition-colors"
              >
                <img src="/whatsapp-oficial.svg" alt="" aria-hidden="true" className="h-5 w-5 shrink-0" />
                <span>Escribir por WhatsApp</span>
              </a>
              {config.mostrarLinkTienda && (
                <Link
                  href="/tienda"
                  className="inline-flex items-center justify-center gap-2 bg-stone-100 hover:bg-stone-200 text-stone-800 text-sm font-semibold px-5 py-2.5 rounded-full transition-colors"
                >
                  <Store size={16} />
                  <span>Ver tienda online</span>
                </Link>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5 sm:gap-5">
            {hojas.map((hoja, idx) => {
              if (hoja.tipo === 'titulo') {
                const siguienteImagen = obtenerSiguienteImagen(hojas, idx)
                return (
                  <section
                    key={hoja.id}
                    data-hoja-index={idx}
                    ref={(el) => {
                      hojasRefs.current[idx] = el
                    }}
                    className="w-full sm:rounded-md sm:border sm:border-stone-300/60 sm:shadow-[0_2px_12px_rgba(24,24,20,0.06)] overflow-hidden"
                  >
                    <BannerTituloCarta hoja={hoja} siguienteImagen={siguienteImagen} />
                  </section>
                )
              }

              const esLcp = idx === indicePrimeraImagen
              const numeroHojaImagen =
                hojas.slice(0, idx + 1).filter((h) => h.tipo !== 'titulo').length || idx + 1
              const estaPulsando = Boolean(hojasPulsando[hoja.id])
              return (
                <article
                  key={hoja.id}
                  data-hoja-index={idx}
                  data-hoja-id={hoja.id}
                  onContextMenu={(e) => manejarClickDerechoCarta(e, hoja)}
                  ref={(el) => {
                    hojasRefs.current[idx] = el
                  }}
                  className="relative w-full bg-white sm:rounded-md sm:border sm:border-stone-300/70 sm:shadow-[0_2px_14px_rgba(24,24,20,0.08)] overflow-hidden"
                >
                  {zonasHabilitadas && hoja.zonasPedido?.map((zona, zonaIdx) => {
                    const claveZona = `${hoja.id}:${zona.id}`
                    const cantidad = cantidadesPorClave.get(claveZona) || 0
                    const tieneOpciones = (zona.opciones?.length ?? 0) > 0
                    const prod = zona.productoId ? productosVinculados[zona.productoId] : undefined
                    const sinStock = tieneOpciones
                      ? zona.opciones!.every((op) => Boolean(op.productoId && productosVinculados[op.productoId]?.sinStock))
                      : Boolean(prod?.sinStock)
                    const resaltadaPorBusqueda = zonaResaltadaClave === claveZona
                    const esZonaGuia =
                      guiaVisible &&
                      marcarPlatos &&
                      cantidad === 0 &&
                      primeraZonaGuia?.hojaId === hoja.id &&
                      primeraZonaGuia.zona.id === zona.id

                    let etiquetaPrecioVivo: string | null = null
                    let etiquetaPuntosVivo: string | null = null
                    if (mostrarPreciosEnVivo && !sinStock) {
                      if (tieneOpciones) {
                        const preciosOps = (zona.opciones || [])
                          .map((op) => (op.productoId ? productosVinculados[op.productoId]?.precio : 0) || 0)
                          .filter((p) => p > 0)
                        if (preciosOps.length > 0) {
                          const min = Math.min(...preciosOps)
                          const max = Math.max(...preciosOps)
                          etiquetaPrecioVivo =
                            min === max ? formatearPrecioCarta(min) : `desde ${formatearPrecioCarta(min)}`
                        }
                        const puntosOps = (zona.opciones || [])
                          .map((op) => (op.productoId ? productosVinculados[op.productoId]?.precioPuntos : 0) || 0)
                          .filter((p) => p > 0)
                        if (puntosOps.length > 0) {
                          const min = Math.min(...puntosOps)
                          const max = Math.max(...puntosOps)
                          etiquetaPuntosVivo =
                            min === max
                              ? `${formatearChefsitosCarta(min)} pts`
                              : `${formatearChefsitosCarta(min)}+ pts`
                        }
                      } else {
                        if (prod && prod.precio > 0) {
                          etiquetaPrecioVivo = formatearPrecioCarta(prod.precio)
                        }
                        if (prod?.precioPuntos && prod.precioPuntos > 0) {
                          etiquetaPuntosVivo = `${formatearChefsitosCarta(prod.precioPuntos)} pts`
                        }
                      }
                    }

                    return (
                      <button
                        key={zona.id}
                        data-zona-id={zona.id}
                        data-hoja-id={hoja.id}
                        type="button"
                        disabled={sinStock}
                        onClick={(evento) => tocarZonaPedido(evento, hoja.id, zona)}
                        onPointerDown={(e) => iniciarArrastreZona(e, hoja.id, zona)}
                        onPointerMove={moverArrastreZona}
                        onPointerUp={terminarArrastreZona}
                        onPointerCancel={terminarArrastreZona}
                        className={`absolute z-10 rounded-md border transition-all duration-150 ${
                          sinStock
                            ? 'border-stone-400/50 bg-stone-900/35 cursor-not-allowed'
                            : resaltadaPorBusqueda
                              ? 'carta-zona-buscada border-2 border-amber-400 bg-amber-300/20 cursor-pointer'
                              : cantidad > 0
                                ? 'border-emerald-300/90 bg-emerald-400/20 shadow-[0_0_0_2px_rgba(16,185,129,0.28)] cursor-pointer active:scale-[0.97]'
                                : marcarPlatos
                                  ? 'border-[1.5px] border-dashed border-emerald-600/50 bg-emerald-400/10 cursor-pointer active:scale-[0.97]'
                                  : 'border-transparent bg-transparent hover:border-emerald-300/75 hover:bg-emerald-400/12 focus-visible:border-emerald-400 focus-visible:bg-emerald-400/15 cursor-pointer active:scale-[0.97]'
                        } ${estaPulsando && cantidad === 0 && !sinStock && !resaltadaPorBusqueda ? 'carta-zona-pulso' : ''} ${esZonaGuia && !sinStock && !resaltadaPorBusqueda ? 'carta-zona-guia' : ''} ${esAdmin && zonaAdminActiva?.zonaId === zona.id && zonaAdminActiva.hojaId === hoja.id ? ' ring-2 ring-[#2A6348]' : ''}`}
                        style={{
                          left: zona.x + '%',
                          top: zona.y + '%',
                          width: zona.ancho + '%',
                          height: zona.alto + '%',
                          animationDelay: estaPulsando ? `${Math.min(zonaIdx * 65, 420)}ms` : undefined,
                        }}
                        aria-label={
                          sinStock
                            ? `${zona.nombre} sin stock hoy`
                            : cantidad > 0
                              ? `${zona.nombre} (${cantidad} en tu pedido). Tocar para sumar otro`
                              : `Agregar ${zona.nombre} al pedido`
                        }
                      >
                        {sinStock ? (
                          <span className="pointer-events-none absolute -top-2.5 right-0 rounded-full bg-stone-900/90 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-stone-200 shadow-sm ring-1 ring-white/30">
                            Sin stock
                          </span>
                        ) : (
                          cantidad > 0 && (
                            <span className="pointer-events-none absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#2A6348] px-1.5 text-[10px] font-black text-white shadow-md ring-2 ring-white">
                              ×{cantidad}
                            </span>
                          )
                        )}
                        {(etiquetaPrecioVivo || etiquetaPuntosVivo) && (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute -bottom-2 right-0.5 rounded-md bg-stone-900/95 px-1.5 py-0.5 text-[9px] font-extrabold tabular-nums text-white shadow-sm ring-1 ring-white/25 whitespace-nowrap"
                          >
                            {etiquetaPrecioVivo}
                            {etiquetaPrecioVivo && etiquetaPuntosVivo ? ' · ' : ''}
                            {etiquetaPuntosVivo && (
                              <span className="text-emerald-300">{etiquetaPuntosVivo}</span>
                            )}
                          </span>
                        )}
                        {esAdmin && zonaAdminActiva?.zonaId === zona.id && zonaAdminActiva.hojaId === hoja.id && (
                          <span
                            aria-hidden="true"
                            onPointerDown={(e) => {
                              e.stopPropagation()
                              iniciarArrastreZona(e, hoja.id, zona, 'redimensionar')
                            }}
                            className="absolute -bottom-2 -right-2 z-20 h-4 w-4 touch-none cursor-nwse-resize rounded-full bg-[#2A6348] ring-2 ring-white"
                          />
                        )}
                      </button>
                    )
                  })}
                  <ImagenHojaCarta
                    hoja={hoja}
                    esLcp={esLcp}
                    numeroHoja={numeroHojaImagen}
                    alt={
                      hoja.titulo.trim()
                        ? `${config.titulo} — ${hoja.titulo.trim()}`
                        : `${config.titulo} — hoja ${numeroHojaImagen}`
                    }
                  />
                </article>
              )
            })}
          </div>
        )}

        {/* ── Pie editorial discreto ── */}
        {hojas.length > 0 && (
          <footer className="mt-8 px-4 text-center space-y-2 text-xs text-stone-500">
            {fechaActualizacion && (
              <p>Carta actualizada el {fechaActualizacion}</p>
            )}
            <p className="text-[11px] text-stone-400">
              {estadoHorario.detalle}
            </p>
          </footer>
        )}
      </main>

      {/* ── Restablecer vista cuando la carta esta ampliada con pinch ── */}
      {zoomActivo && (
        <button
          type="button"
          onClick={restablecerVista}
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-4 z-40 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-stone-900 px-3.5 py-2 text-xs font-bold text-white shadow-xl ring-1 ring-white/20 sm:left-6"
        >
          <ZoomOut size={14} />
          Restablecer vista
        </button>
      )}

      {/* ── Toast con deshacer tras agregar un plato ── */}
      {toastQuitar && !bandejaAbierta && (
        <div
          key={toastQuitar.secuencia}
          role="status"
          className={`${animacionesSuaves ? 'carta-toast-entrada' : ''} fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 flex max-w-[calc(100vw-2rem)] items-center gap-2 overflow-hidden rounded-full bg-stone-900 py-1.5 pl-3 pr-1.5 text-white shadow-xl ring-1 ring-white/20 sm:bottom-[5.75rem]`}
        >
          <Check size={14} className={animacionesSuaves ? 'carta-toast-check shrink-0 text-emerald-300' : 'shrink-0 text-emerald-300'} />
          <span className="truncate text-xs font-semibold">
            <span className="text-stone-300">Agregado:</span> {toastQuitar.nombre}
          </span>
          <button
            type="button"
            onClick={() => {
              enviarEventoAnaliticaCarta({
                tipo: 'deshacer_agregado',
                hojaId: toastQuitar.hojaId,
                zonaId: toastQuitar.zonaId,
                nombreZona: toastQuitar.nombreZona,
                variante: toastQuitar.variante,
                productoId: toastQuitar.productoId,
              })
              actualizarCantidadBandeja(toastQuitar.clave, -1)
              setToastQuitar(null)
              if (timerToastRef.current !== null) window.clearTimeout(timerToastRef.current)
            }}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-xs font-bold transition-colors hover:bg-white/25"
          >
            <Undo2 size={12} />
            Deshacer
          </button>
          {animacionesSuaves && (
            <span
              aria-hidden="true"
              className="carta-toast-progreso pointer-events-none absolute bottom-0 left-0 h-[3px] w-full bg-emerald-400/70"
            />
          )}
        </div>
      )}

      {/* ── Micro-animación de vuelo desde el plato hacia la bandeja ── */}
      {vuelosActivos.length > 0 && (
        <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden" aria-hidden="true">
          {vuelosActivos.map((vuelo) => (
            <span
              key={vuelo.id}
              className="carta-vuelo-pill fixed inline-flex max-w-[190px] items-center gap-1 truncate rounded-full bg-[#2A6348] px-3 py-1 text-xs font-bold text-white shadow-xl ring-2 ring-white/90"
              style={
                {
                  left: `${vuelo.x}px`,
                  top: `${vuelo.y}px`,
                  '--fly-dx': `${vuelo.dx}px`,
                  '--fly-dy': `${vuelo.dy}px`,
                } as React.CSSProperties
              }
            >
              +1 {vuelo.nombre}
            </span>
          ))}
        </div>
      )}

      {/* ── Selector rápido de variantes (ej: ¿Lomo o Milanesa?) ── */}
      {selectorVariante && (
        <div
          id="selector-variante-carta"
          className="pointer-events-none fixed inset-x-3 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-[60] flex justify-center sm:inset-x-auto sm:right-4 sm:bottom-6 sm:w-[380px]"
          role="dialog"
          aria-modal="false"
          aria-labelledby="selector-variante-titulo"
        >
          <div
            className="pointer-events-auto w-full max-w-md rounded-3xl border border-stone-200 bg-white p-5 shadow-2xl ring-1 ring-black/5"
            onClick={(evento) => evento.stopPropagation()}
            onContextMenu={(evento) => evento.preventDefault()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-black uppercase tracking-widest text-[#2A6348]">
                  {selectorVariante.zona.preguntaOpciones || '¿Cómo lo preferís?'}
                </p>
                <h2 id="selector-variante-titulo" className="mt-0.5 text-lg font-black text-stone-900">
                  {selectorVariante.zona.nombre}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectorVariante(null)}
                aria-label="Cerrar selector"
                className="rounded-full p-2 text-stone-400 hover:bg-stone-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-2.5">
              {(selectorVariante.zona.opciones || []).map((opcion) => {
                const opProd = opcion.productoId ? productosVinculados[opcion.productoId] : undefined
                const opSinStock = Boolean(opProd?.sinStock)
                const subtitulo =
                  opcion.nombrePedido &&
                  opcion.nombrePedido.toLowerCase() !== opcion.etiqueta.toLowerCase()
                    ? opcion.nombrePedido
                    : opProd?.descripcion
                return (
                  <button
                    key={opcion.id}
                    type="button"
                    disabled={opSinStock}
                    onClick={() => elegirVarianteZona(opcion)}
                    className={`flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-all ${
                      opSinStock
                        ? 'border-stone-200 bg-stone-100/70 opacity-60 cursor-not-allowed'
                        : 'border-stone-200 bg-stone-50 hover:border-[#2A6348] hover:bg-[#2A6348]/[0.06] active:scale-[0.98] cursor-pointer'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-black text-stone-900">
                        {opcion.etiqueta}
                      </p>
                      {subtitulo && (
                        <p className="text-xs text-stone-500 truncate mt-0.5">
                          {subtitulo}
                        </p>
                      )}
                    </div>
                    {opSinStock ? (
                      <span className="shrink-0 rounded-full bg-stone-200 px-2.5 py-1 text-[10px] font-bold uppercase text-stone-600">
                        Sin stock
                      </span>
                    ) : (
                      <div className="shrink-0 flex flex-col items-end gap-1">
                        {opProd && opProd.precio > 0 ? (
                          <span className="rounded-full bg-[#2A6348] px-3 py-1.5 text-xs font-black tabular-nums text-white shadow-sm">
                            {formatearPrecioCarta(opProd.precio + (opcion.recargoPrecio || 0))}
                          </span>
                        ) : (
                          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2A6348] text-white">
                            <Plus size={16} />
                          </span>
                        )}
                        {opProd?.precioPuntos && opProd.precioPuntos > 0 && (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                            {formatearChefsitosCarta(opProd.precioPuntos)} pts
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* ── Bottom-sheet de pedido conectado a /pedidos + WhatsApp ── */}
      {esAdmin && (
        <ModalChefsitos abierto={modalChefsitosAbierto} onCerrar={() => setModalChefsitosAbierto(false)} />
      )}

      <ModalPedidoCarta
        abierto={bandejaAbierta}
        onCerrar={() => setBandejaAbierta(false)}
        bandeja={bandeja}
        notaPedido={notaPedido}
        onCambiarNota={setNotaPedido}
        onActualizarCantidad={actualizarCantidadBandeja}
        onVaciar={() => {
          setBandeja([])
          setNotaPedido('')
        }}
        whatsappTelefono={config.whatsappTelefono}
        whatsappMensajeBase={config.whatsappMensaje}
        localAbierto={estadoHorario.abierto}
        onRegistrarEventoEnvio={(items) => {
          enviarEventoAnaliticaCarta({
            tipo: 'enviar_whatsapp',
            items: items.map((item) => ({
              hojaId: item.hojaId,
              zonaId: item.zonaId,
              nombreZona: item.nombreZona,
              variante: item.variante,
              productoId: item.productoId,
              cantidad: item.cantidad,
            })),
          })
        }}
      />

      {/* ── Botón discreto volver arriba (solo tras scrollear) ── */}
      {mostrarSubir && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Volver arriba"
          className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-4 sm:bottom-6 sm:left-6 z-30 w-10 h-10 rounded-full bg-white/95 border border-stone-300/90 text-stone-700 hover:text-stone-950 shadow-sm flex items-center justify-center transition-colors cursor-pointer"
        >
          <ArrowUp size={17} />
        </button>
      )}

      {esAdmin && zonaAdminSeleccionada && (
        <PanelAdminCarta
          zona={zonaAdminSeleccionada.zona}
          tituloHoja={zonaAdminSeleccionada.hoja.titulo}
          productos={productosAdmin}
          categorias={categoriasAdmin}
          onCerrar={() => setZonaAdminActiva(null)}
          onGuardar={guardarZonaAdmin}
          onEliminar={eliminarZonaAdmin}
          onUsarPrecioLamina={usarPrecioLaminaAdmin}
        />
      )}
      {/* ── Botón flotante bandeja / WhatsApp ── */}
      {totalItemsBandeja > 0 && !selectorVariante ? (
        <button
          ref={(el) => {
            bandejaRef.current = el
          }}
          type="button"
          onClick={() => {
            enviarEventoAnaliticaCarta({
              tipo: 'abrir_bandeja',
              cantidad: totalItemsBandeja,
            })
            setBandejaAbierta(true)
          }}
          className={`fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 sm:bottom-6 sm:right-6 z-30 inline-flex items-center gap-2.5 h-12 pl-4 pr-3 rounded-full bg-[#2A6348] hover:bg-[#22503a] active:bg-[#1b402e] text-white text-sm font-bold shadow-[0_8px_24px_rgba(20,52,37,0.38)] ring-2 ring-white/80 transition-colors cursor-pointer ${
            bandejaPop ? 'carta-bandeja-pop' : ''
          }`}
        >
          <ShoppingBag size={17} strokeWidth={2.3} />
          <span>
            {resumenSubtotalBandeja.subtotal > 0
              ? `Ver pedido · ${formatearPrecioCarta(resumenSubtotalBandeja.subtotal)}`
              : 'Ver pedido'}
          </span>
          <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-white px-1.5 text-xs font-black tabular-nums text-[#2A6348]">
            {totalItemsBandeja}
          </span>
        </button>
      ) : tieneZonasInteractivas ? (
        <div
          ref={(el) => {
            bandejaRef.current = el
          }}
          className="pointer-events-none fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 flex items-stretch justify-center gap-2 sm:inset-x-6 sm:bottom-6"
        >
          <button
            type="button"
            onClick={() => {
              if (!marcarPlatos) alternarMarcarPlatos()
              dispararPulsoGuiado()
              if (primeraZonaGuia) {
                irAHoja(primeraZonaGuia.hojaIdx)
              } else {
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }
            }}
            className="pointer-events-auto flex min-w-0 max-w-md flex-1 cursor-pointer items-center gap-2.5 rounded-2xl border border-stone-200 bg-white/95 px-4 py-3 text-left shadow-[0_8px_24px_rgba(24,24,20,0.16)] backdrop-blur-xs transition-colors hover:bg-white sm:flex-none sm:px-5"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2A6348] text-white">
              <Plus size={16} strokeWidth={2.6} />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-bold leading-tight text-stone-900">
                {marcarPlatos ? 'Tocá un plato marcado para pedir' : 'Marcá los platos para pedir'}
              </span>
              <span className="mt-0.5 block text-[11px] font-medium leading-snug text-stone-500">
                Los platos con borde resaltado se suman con un toque
              </span>
            </span>
          </button>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Pedir por WhatsApp"
            onClick={() => enviarEventoAnaliticaCarta({ tipo: 'clic_whatsapp_directo' })}
            className="pointer-events-auto flex h-12 w-12 shrink-0 items-center justify-center self-center rounded-full bg-[#2A6348] text-white shadow-[0_6px_20px_rgba(20,52,37,0.3)] transition-colors hover:bg-[#22503a]"
          >
            <img src="/whatsapp-oficial.svg" alt="" aria-hidden="true" className="h-6 w-6 shrink-0" />
          </a>
        </div>
      ) : (
        <a
          ref={(el) => {
            bandejaRef.current = el
          }}
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => enviarEventoAnaliticaCarta({ tipo: 'clic_whatsapp_directo' })}
          className={`fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 sm:bottom-6 sm:right-6 z-30 inline-flex items-center gap-2 h-12 px-5 rounded-full bg-[#2A6348] hover:bg-[#22503a] active:bg-[#1b402e] text-white text-sm font-semibold shadow-[0_6px_20px_rgba(20,52,37,0.3)] transition-colors ${
            bandejaPop ? 'carta-bandeja-pop' : ''
          }`}
        >
          <img src="/whatsapp-oficial.svg" alt="" aria-hidden="true" className="h-5 w-5 shrink-0" />
          <span>Pedir por WhatsApp</span>
        </a>
      )}
    </div>
  )
}
