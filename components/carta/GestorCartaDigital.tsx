'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  Loader2,
  MapPin,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Save,
  ScanSearch,
  SlidersHorizontal,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react'
import { notificarError, notificarExito } from '@/lib/notificaciones'
import { convertirPdfAImagenes, esArchivoPdf } from '@/lib/pdf-a-imagenes'
import BannerTituloCarta from '@/components/carta/BannerTituloCarta'
import EditorTituloCarta from '@/components/carta/EditorTituloCarta'
import EditorZonasPedidoCarta from '@/components/carta/EditorZonasPedidoCarta'
import PanelAnaliticasCarta from '@/components/carta/PanelAnaliticasCarta'
import {
  crearConfiguracionCartaDefault,
  crearEstiloTituloDefault,
  crearHojaTituloDefault,
  formatearFechaActualizacionCarta,
  inferirOrigenZonas,
  MAX_HOJAS_CARTA,
  obtenerEstadoEscaneoHoja,
  obtenerHojasVisibles,
  obtenerPrimeraImagenVisible,
  obtenerSiguienteImagen,
  reordenarHojasCarta,
  zonasSeSuperponen,
  type ConfiguracionCarta,
  type EstiloTituloCarta,
  type HojaCarta,
  type OrigenZonasCarta,
  type ProductoVinculadoCarta,
  type ZonaPedidoCarta,
} from '@/lib/carta-digital'
import {
  analizarVinculacionesCarta,
  type InformeVinculacionCarta,
} from '@/lib/carta-vinculacion'

const URL_PUBLICA_DISPLAY = 'https://chefsy.xyz/carta'

function formatearPrecioPanelCarta(valor: number): string {
  return '$' + Math.round(valor).toLocaleString('es-AR')
}

export default function GestorCartaDigital() {
  const [config, setConfig] = useState<ConfiguracionCarta>(crearConfiguracionCartaDefault)
  const [cargando, setCargando] = useState(true)
  const [guardando, setGuardando] = useState(false)
  const [hayCambiosPendientes, setHayCambiosPendientes] = useState(false)
  const [subiendoInfo, setSubiendoInfo] = useState<string | null>(null)
  const [reemplazandoId, setReemplazandoId] = useState<string | null>(null)
  const [copiado, setCopiado] = useState(false)
  const [arrastrandoArchivos, setArrastrandoArchivos] = useState(false)
  const [indiceDrag, setIndiceDrag] = useState<number | null>(null)
  const [indiceSobre, setIndiceSobre] = useState<number | null>(null)
  const [urlPublica, setUrlPublica] = useState(URL_PUBLICA_DISPLAY)
  const [tituloEditandoId, setTituloEditandoId] = useState<string | null>(null)
  const [zonasEditandoId, setZonasEditandoId] = useState<string | null>(null)
  const [productosDisponibles, setProductosDisponibles] = useState<ProductoVinculadoCarta[]>([])
  const [vinculosInforme, setVinculosInforme] = useState<InformeVinculacionCarta | null>(null)
  const [vinculosSeleccion, setVinculosSeleccion] = useState<Record<string, boolean>>({})
  const [vinculosAmbiguas, setVinculosAmbiguas] = useState<Record<string, string>>({})
  const [aplicandoVinculos, setAplicandoVinculos] = useState(false)
  const [analizandoVinculos, setAnalizandoVinculos] = useState(false)
  const [actualizandoPrecioId, setActualizandoPrecioId] = useState<string | null>(null)
  const [creandoProductoClave, setCreandoProductoClave] = useState<string | null>(null)
  const [revisionesIAPendientes, setRevisionesIAPendientes] = useState<Record<string, any[]>>({})
  const [escaneandoLoteInfo, setEscaneandoLoteInfo] = useState<string | null>(null)
  const [hojaEscaneandoId, setHojaEscaneandoId] = useState<string | null>(null)

  const hojasPendientesEscaneo = useMemo(
    () =>
      config.hojas.filter(
        (h) => h.tipo !== 'titulo' && obtenerEstadoEscaneoHoja(h).necesitaEscaneo
      ),
    [config.hojas]
  )

  // Auditoría global de cobertura: zonas, vínculo a productos y hojas sin marcar
  const auditoriaCobertura = useMemo(() => {
    const visibles = config.hojas.filter((h) => h.tipo !== 'titulo' && h.activa)
    let totalZonas = 0
    let totalVinculadas = 0
    let hojasSinZonas = 0
    let hojasDesactualizadas = 0
    for (const hoja of visibles) {
      const estado = obtenerEstadoEscaneoHoja(hoja)
      totalZonas += estado.totalZonas
      totalVinculadas += estado.vinculadas
      if (estado.totalZonas === 0) hojasSinZonas += 1
      if (estado.estado === 'desactualizada') hojasDesactualizadas += 1
    }
    const sinVincular = totalZonas - totalVinculadas
    return {
      hojasVisibles: visibles.length,
      totalZonas,
      totalVinculadas,
      sinVincular,
      porcentajeVinculadas: totalZonas > 0 ? Math.round((totalVinculadas / totalZonas) * 100) : 0,
      hojasSinZonas,
      hojasDesactualizadas,
    }
  }, [config.hojas])

  const inputMultipleRef = useRef<HTMLInputElement | null>(null)
  const inputPdfRef = useRef<HTMLInputElement | null>(null)
  const inputReemplazoRef = useRef<HTMLInputElement | null>(null)
  const idParaReemplazarRef = useRef<string | null>(null)
  const dialogQrRef = useRef<HTMLDialogElement | null>(null)
  const qrContenedorRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.origin) {
      const origin = window.location.origin
      setUrlPublica(
        origin.includes('localhost') || origin.includes('127.0.0.1')
          ? `${origin}/carta`
          : URL_PUBLICA_DISPLAY
      )
    }
  }, [])

  // Fallback de light-dismiss para navegadores sin <dialog closedby="any"> (ej. Safari)
  useEffect(() => {
    const dialog = dialogQrRef.current
    if (!dialog || typeof HTMLDialogElement === 'undefined') return
    if ('closedBy' in HTMLDialogElement.prototype) return

    const estaAfuera = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect()
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
    }

    let presionoAfuera = false
    const onPointerDown = (e: PointerEvent) => {
      presionoAfuera = estaAfuera(e)
    }
    const onPointerUp = (e: PointerEvent) => {
      if (presionoAfuera && estaAfuera(e)) {
        dialog.close()
      }
      presionoAfuera = false
    }

    dialog.addEventListener('pointerdown', onPointerDown)
    dialog.addEventListener('pointerup', onPointerUp)
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown)
      dialog.removeEventListener('pointerup', onPointerUp)
    }
  }, [])

  const cargarCarta = useCallback(async () => {
    setCargando(true)
    try {
      const res = await fetch('/api/admin/carta', { cache: 'no-store' })
      if (!res.ok) throw new Error('No se pudo cargar la carta.')
      const data = (await res.json()) as ConfiguracionCarta & {
        productosDisponibles?: ProductoVinculadoCarta[]
      }
      const { productosDisponibles: prods, ...carta } = data
      setConfig(carta)
      if (Array.isArray(prods)) {
        setProductosDisponibles(prods)
      }
      setHayCambiosPendientes(false)
    } catch (err: any) {
      notificarError(err?.message || 'Error al cargar la carta digital.')
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    void cargarCarta()
  }, [cargarCarta])

  const persistirCarta = useCallback(
    async (siguienteConfig: ConfiguracionCarta, mensajeExito?: string) => {
      setGuardando(true)
      try {
        for (const hoja of siguienteConfig.hojas) {
          const zonas = hoja.zonasPedido || []
          for (const [i, zona] of zonas.entries()) {
            const otra = zonas.slice(i + 1).find((z) => zonasSeSuperponen(zona, z))
            if (otra) {
              throw new Error(`Hoja ${hoja.orden + 1} · Se superponen «${zona.nombre}» y «${otra.nombre}». Ajustá sus recuadros para guardar.`)
            }
          }
        }
        const res = await fetch('/api/admin/carta', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(siguienteConfig),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          throw new Error(data?.error || 'No se pudo guardar la carta.')
        }
        if (data?.carta) {
          setConfig(data.carta)
        }
        setHayCambiosPendientes(false)
        if (mensajeExito) {
          notificarExito(mensajeExito)
        }
        return true
      } catch (err: any) {
        notificarError(err?.message || 'Error al guardar los cambios de la carta.')
        return false
      } finally {
        setGuardando(false)
      }
    },
    []
  )

  const analizarVinculos = useCallback(
    async (
      configParaAnalizar: ConfiguracionCarta = config,
      productosParaAnalizar?: ProductoVinculadoCarta[]
    ) => {
      let lista = productosParaAnalizar
      if (!lista) {
        // Refrescar el catálogo desde el servidor: si el admin creó o editó
        // productos en /productos en otra pestaña, la lista local quedó vieja.
        setAnalizandoVinculos(true)
        try {
          const res = await fetch('/api/admin/carta', { cache: 'no-store' })
          if (res.ok) {
            const data = await res.json().catch(() => ({}))
            if (Array.isArray(data?.productosDisponibles)) {
              lista = data.productosDisponibles as ProductoVinculadoCarta[]
              setProductosDisponibles(lista)
            }
          }
        } catch {
          // Sin red: se analiza con la lista que ya estaba cargada.
        } finally {
          setAnalizandoVinculos(false)
        }
      }
      if (!lista) lista = productosDisponibles

      const informe = analizarVinculacionesCarta(configParaAnalizar, lista)
      const seleccion: Record<string, boolean> = {}
      const ambiguas: Record<string, string> = {}
      for (const resultado of informe.resultados) {
        if (resultado.estado === 'vinculada-nueva') seleccion[resultado.clave] = true
        if (resultado.estado === 'ambigua' && resultado.candidatos[0]) {
          ambiguas[resultado.clave] = resultado.candidatos[0].productoId
        }
      }
      setVinculosInforme(informe)
      setVinculosSeleccion(seleccion)
      setVinculosAmbiguas(ambiguas)
      return informe
    },
    [config, productosDisponibles]
  )
  const aplicarVinculosElegidos = async () => {
    if (!vinculosInforme || aplicandoVinculos) return
    const elegidos = new Map<string, string>()
    for (const resultado of vinculosInforme.resultados) {
      if (resultado.estado === 'vinculada-nueva' && resultado.productoId && vinculosSeleccion[resultado.clave]) {
        elegidos.set(resultado.clave, resultado.productoId)
      }
      if (resultado.estado === 'ambigua' && vinculosAmbiguas[resultado.clave]) {
        elegidos.set(resultado.clave, vinculosAmbiguas[resultado.clave])
      }
    }
    if (elegidos.size === 0) {
      notificarError('No hay vinculaciones para aplicar.')
      return
    }
    setAplicandoVinculos(true)
    try {
      const siguiente: ConfiguracionCarta = {
        ...config,
        hojas: config.hojas.map((hoja) =>
          hoja.tipo === 'titulo'
            ? hoja
            : {
                ...hoja,
                zonasPedido: (hoja.zonasPedido || []).map((zona) => {
                  if (zona.opciones && zona.opciones.length > 0) {
                    return {
                      ...zona,
                      opciones: zona.opciones.map((opcion) => {
                        const productoId = elegidos.get(`${hoja.id}:${zona.id}:${opcion.id}`)
                        return productoId ? { ...opcion, productoId } : opcion
                      }),
                    }
                  }
                  const productoId = elegidos.get(`${hoja.id}:${zona.id}`)
                  return productoId ? { ...zona, productoId } : zona
                }),
              }
        ),
      }
      const ok = await persistirCarta(
        siguiente,
        `Se vincularon ${elegidos.size} ${elegidos.size === 1 ? 'plato' : 'platos'} con productos de la tienda.`
      )
      if (ok) analizarVinculos(siguiente)
    } finally {
      setAplicandoVinculos(false)
    }
  }

  const actualizarPrecioDesdeLamina = async (productoId: string, precioLamina: number) => {
    if (actualizandoPrecioId) return
    setActualizandoPrecioId(productoId)
    try {
      const res = await fetch('/api/admin/carta/actualizar-precio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productoId, precio: precioLamina }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No se pudo actualizar el precio.')
      const nuevosProductos = productosDisponibles.map((p) =>
        p.id === productoId ? { ...p, precio: precioLamina } : p
      )
      setProductosDisponibles(nuevosProductos)
      notificarExito(
        `Precio de ${data?.nombre || 'producto'} actualizado a ${formatearPrecioPanelCarta(precioLamina)}.`
      )
      analizarVinculos(config, nuevosProductos)
    } catch (err: any) {
      notificarError(err?.message || 'No se pudo actualizar el precio.')
    } finally {
      setActualizandoPrecioId(null)
    }
  }

  const crearProductoDesdeSinMatch = async (
    resultado: InformeVinculacionCarta['resultados'][number]
  ) => {
    if (creandoProductoClave) return
    const nombreProducto =
      resultado.tipo === 'opcion'
        ? `${resultado.nombreZona} ${resultado.etiquetaOpcion || ''}`.trim()
        : resultado.nombreZona
    setCreandoProductoClave(resultado.clave)
    try {
      const res = await fetch('/api/admin/carta/crear-producto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: nombreProducto,
          precio: resultado.precioDetectado || 0,
          tituloSeccion: resultado.tituloHoja,
        }),
      })
      const data = await res.json().catch(() => ({}))
      const productoCreado = data?.producto as ProductoVinculadoCarta | undefined
      if (!res.ok && !productoCreado?.id) {
        throw new Error(data?.error || 'No se pudo crear el producto.')
      }
      if (!productoCreado?.id) {
        throw new Error('No se pudo crear el producto.')
      }
      const nuevosProductos = productosDisponibles.some((p) => p.id === productoCreado.id)
        ? productosDisponibles
        : [...productosDisponibles, productoCreado]
      setProductosDisponibles(nuevosProductos)

      const siguiente: ConfiguracionCarta = {
        ...config,
        hojas: config.hojas.map((hoja) =>
          hoja.id !== resultado.hojaId || hoja.tipo === 'titulo'
            ? hoja
            : {
                ...hoja,
                zonasPedido: (hoja.zonasPedido || []).map((zona) => {
                  if (zona.id !== resultado.zonaId) return zona
                  if (resultado.tipo === 'opcion' && zona.opciones) {
                    return {
                      ...zona,
                      opciones: zona.opciones.map((opcion) =>
                        opcion.id === resultado.opcionId
                          ? { ...opcion, productoId: productoCreado.id }
                          : opcion
                      ),
                    }
                  }
                  return { ...zona, productoId: productoCreado.id }
                }),
              }
        ),
      }
      const ok = await persistirCarta(
        siguiente,
        data?.yaExiste
          ? 'Ese producto ya existía: quedó vinculado a la zona.'
          : 'Producto creado y vinculado a la zona. Si hace falta, lo ajustás en /productos.'
      )
      if (ok) analizarVinculos(siguiente, nuevosProductos)
    } catch (err: any) {
      notificarError(err?.message || 'No se pudo crear el producto.')
    } finally {
      setCreandoProductoClave(null)
    }
  }

  const filasVinculosNuevas =
    vinculosInforme?.resultados.filter((r) => r.estado === 'vinculada-nueva') || []
  const filasVinculosAmbiguas =
    vinculosInforme?.resultados.filter((r) => r.estado === 'ambigua') || []
  const filasVinculosSinMatch =
    vinculosInforme?.resultados.filter((r) => r.estado === 'sin-match') || []
  const filasDiferenciasPrecio =
    vinculosInforme?.resultados.filter((r) => r.precioCoincide === false) || []
  const cantidadVinculosAAplicar =
    filasVinculosNuevas.filter((r) => vinculosSeleccion[r.clave]).length +
    filasVinculosAmbiguas.filter((r) => vinculosAmbiguas[r.clave]).length

  const subirArchivoCarta = async (
    archivo: File,
    oldUrl?: string,
    oldFallbackUrl?: string
  ): Promise<{ url: string; urlFallback?: string; ancho?: number; alto?: number }> => {
    const formData = new FormData()
    formData.append('file', archivo)
    formData.append('modo', 'carta')
    if (oldUrl) formData.append('oldUrl', oldUrl)
    if (oldFallbackUrl) formData.append('oldFallbackUrl', oldFallbackUrl)

    const res = await fetch('/api/admin/upload?modo=carta', {
      method: 'POST',
      body: formData,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data?.url) {
      throw new Error(data?.error || `No se pudo subir "${archivo.name}".`)
    }
    return {
      url: data.url as string,
      urlFallback: typeof data.urlFallback === 'string' ? data.urlFallback : undefined,
      ancho: typeof data.ancho === 'number' ? data.ancho : undefined,
      alto: typeof data.alto === 'number' ? data.alto : undefined,
    }
  }

  const manejarSubidaMultiple = async (archivosLista: FileList | File[] | null) => {
    if (!archivosLista || archivosLista.length === 0) return

    const cupoRestante = MAX_HOJAS_CARTA - config.hojas.length
    if (cupoRestante <= 0) {
      notificarError(`Alcanzaste el límite de ${MAX_HOJAS_CARTA} hojas en la carta.`)
      return
    }

    const todos = Array.from(archivosLista)
    const archivosValidos = todos.filter(
      (f) =>
        esArchivoPdf(f) ||
        f.type.startsWith('image/') ||
        /\.(heic|heif|webp|png|jpe?g)$/i.test(f.name)
    )
    if (archivosValidos.length === 0) {
      notificarError('Seleccioná imágenes (JPG, PNG, WebP, HEIC) o un archivo PDF.')
      return
    }

    const imagenesParaSubir: File[] = []
    let paginasOmitidasPdf = 0

    try {
      for (const archivo of archivosValidos) {
        if (imagenesParaSubir.length >= cupoRestante) break

        if (esArchivoPdf(archivo)) {
          const restanteParaPdf = cupoRestante - imagenesParaSubir.length
          setSubiendoInfo(`Abriendo PDF "${archivo.name}"...`)
          try {
            const resultado = await convertirPdfAImagenes(archivo, {
              maxPaginas: restanteParaPdf,
              onProgreso: (actual, total) => {
                setSubiendoInfo(`Desarmando PDF: página ${actual} de ${total}...`)
              },
            })
            imagenesParaSubir.push(...resultado.archivos)
            paginasOmitidasPdf += resultado.omitidasPorLimite
          } catch (err: any) {
            console.error('[Carta PDF] Error desarmando PDF:', err)
            notificarError(
              err?.message || `No se pudo desarmar "${archivo.name}". Revisá que no tenga contraseña.`
            )
          }
        } else {
          imagenesParaSubir.push(archivo)
        }
      }
    } finally {
      if (inputPdfRef.current) inputPdfRef.current.value = ''
    }

    if (imagenesParaSubir.length === 0) {
      setSubiendoInfo(null)
      if (inputMultipleRef.current) inputMultipleRef.current.value = ''
      return
    }

    const aSubir = imagenesParaSubir.slice(0, cupoRestante)
    const nuevasHojas: HojaCarta[] = []
    let fallidas = 0

    for (let i = 0; i < aSubir.length; i++) {
      setSubiendoInfo(`Subiendo hoja ${i + 1} de ${aSubir.length}...`)
      try {
        const subida = await subirArchivoCarta(aSubir[i])
        nuevasHojas.push({
          id: `hoja-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          tipo: 'imagen',
          titulo: '',
          imagenUrl: subida.url,
          imagenFallbackUrl: subida.urlFallback,
          ancho: subida.ancho,
          alto: subida.alto,
          activa: true,
          orden: config.hojas.length + nuevasHojas.length,
          creadaEn: new Date().toISOString(),
        })
      } catch (err: any) {
        fallidas++
        console.error('[Carta] Fallo subiendo hoja:', err)
      }
    }

    setSubiendoInfo(null)
    if (inputMultipleRef.current) inputMultipleRef.current.value = ''
    if (inputPdfRef.current) inputPdfRef.current.value = ''

    if (nuevasHojas.length > 0) {
      const siguiente: ConfiguracionCarta = {
        ...config,
        hojas: [...config.hojas, ...nuevasHojas].map((h, idx) => ({ ...h, orden: idx })),
      }
      setConfig(siguiente)
      await persistirCarta(
        siguiente,
        nuevasHojas.length === 1
          ? 'Hoja agregada y publicada en /carta.'
          : `${nuevasHojas.length} hojas agregadas y publicadas en /carta.`
      )
    }

    if (paginasOmitidasPdf > 0) {
      notificarError(
        `El PDF tenía más páginas que el cupo disponible (${MAX_HOJAS_CARTA} hojas máx.). Se omitieron ${paginasOmitidasPdf}.`
      )
    }

    if (fallidas > 0) {
      notificarError(
        fallidas === 1
          ? '1 imagen no pudo subirse. Revisá el archivo e intentá de nuevo.'
          : `${fallidas} imágenes no pudieron subirse.`
      )
    }
  }

  const iniciarReemplazoImagen = (hojaId: string) => {
    idParaReemplazarRef.current = hojaId
    inputReemplazoRef.current?.click()
  }

  const manejarReemplazoImagen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0]
    const hojaId = idParaReemplazarRef.current
    e.target.value = ''
    if (!archivo || !hojaId) return

    const hojaObjetivo = config.hojas.find((h) => h.id === hojaId)
    if (!hojaObjetivo) return

    setReemplazandoId(hojaId)
    try {
      const subida = await subirArchivoCarta(
        archivo,
        hojaObjetivo.imagenUrl,
        hojaObjetivo.imagenFallbackUrl
      )
      const siguiente: ConfiguracionCarta = {
        ...config,
        hojas: config.hojas.map((h) =>
          h.id === hojaId
            ? {
                ...h,
                imagenUrl: subida.url,
                imagenFallbackUrl: subida.urlFallback,
                ancho: subida.ancho,
                alto: subida.alto,
              }
            : h
        ),
      }
      setConfig(siguiente)
      await persistirCarta(siguiente, 'Imagen de la hoja actualizada.')
    } catch (err: any) {
      notificarError(err?.message || 'No se pudo reemplazar la imagen.')
    } finally {
      setReemplazandoId(null)
      idParaReemplazarRef.current = null
    }
  }

  const moverHoja = async (desde: number, hacia: number) => {
    const reordenadas = reordenarHojasCarta(config.hojas, desde, hacia)
    if (reordenadas === config.hojas) return
    const siguiente = { ...config, hojas: reordenadas }
    setConfig(siguiente)
    await persistirCarta(siguiente, 'Orden de páginas actualizado.')
  }

  const alternarVisibilidadHoja = async (hojaId: string) => {
    const hoja = config.hojas.find((h) => h.id === hojaId)
    if (!hoja) return
    const siguiente: ConfiguracionCarta = {
      ...config,
      hojas: config.hojas.map((h) => (h.id === hojaId ? { ...h, activa: !h.activa } : h)),
    }
    setConfig(siguiente)
    await persistirCarta(
      siguiente,
      hoja.activa ? 'Hoja ocultada de la carta pública.' : 'Hoja visible nuevamente en /carta.'
    )
  }

  const eliminarHoja = async (hojaId: string, numeroPagina: number) => {
    if (!window.confirm(`¿Eliminar la hoja #${numeroPagina} de la carta?`)) return
    const siguiente: ConfiguracionCarta = {
      ...config,
      hojas: config.hojas
        .filter((h) => h.id !== hojaId)
        .map((h, idx) => ({ ...h, orden: idx })),
    }
    setConfig(siguiente)
    await persistirCarta(siguiente, 'Hoja eliminada de la carta.')
  }

  const actualizarTituloHoja = (hojaId: string, titulo: string) => {
    setConfig((prev) => ({
      ...prev,
      hojas: prev.hojas.map((h) => (h.id === hojaId ? { ...h, titulo } : h)),
    }))
    setHayCambiosPendientes(true)
  }

  const actualizarZonasPedido = (hojaId: string, zonas: ZonaPedidoCarta[]) => {
    setConfig((prev) => ({
      ...prev,
      hojas: prev.hojas.map((h) => (h.id === hojaId ? { ...h, zonasPedido: zonas } : h)),
    }))
    setHayCambiosPendientes(true)
  }

  const guardarZonasPedido = async (
    hojaId: string,
    zonasExplicitas?: ZonaPedidoCarta[],
    origenExplicito?: OrigenZonasCarta
  ) => {
    const siguienteConfig: ConfiguracionCarta = {
      ...config,
      hojas: config.hojas.map((h) => {
        if (h.id !== hojaId) return h
        const zonasFinales = zonasExplicitas ?? h.zonasPedido ?? []
        const origenFinal = inferirOrigenZonas(zonasFinales, origenExplicito ?? h.zonasOrigen)
        const { zonasOrigen: _o, zonasEscaneadasImagenUrl: _u, ...resto } = h
        if (zonasFinales.length === 0) {
          return { ...resto, zonasPedido: [] }
        }
        return {
          ...resto,
          zonasPedido: zonasFinales,
          ...(origenFinal ? { zonasOrigen: origenFinal } : {}),
          zonasEscaneadasImagenUrl: h.imagenUrl,
        }
      }),
    }
    setConfig(siguienteConfig)
    const ok = await persistirCarta(siguienteConfig, 'Zonas de pedido guardadas.')
    if (ok) {
      setZonasEditandoId((actual) => (actual === hojaId ? null : actual))
      setRevisionesIAPendientes((prev) => {
        if (!(hojaId in prev)) return prev
        const copia = { ...prev }
        delete copia[hojaId]
        return copia
      })
    }
  }

  const escanearFaltantesConIA = async () => {
    if (escaneandoLoteInfo || guardando || hojasPendientesEscaneo.length === 0) return

    const pendientes = [...hojasPendientesEscaneo]
    let hojasProcesadas = 0
    let totalPlatos = 0
    let fallidas = 0
    const nuevasRevisiones: Record<string, any[]> = {}

    setZonasEditandoId(null)

    try {
      for (let i = 0; i < pendientes.length; i++) {
        const hoja = pendientes[i]
        const numeroEnLista = config.hojas.findIndex((h) => h.id === hoja.id) + 1
        setHojaEscaneandoId(hoja.id)
        setEscaneandoLoteInfo(
          `Escaneando hoja #${numeroEnLista || i + 1} con IA (${i + 1}/${pendientes.length})...`
        )

        try {
          const urlOrigen = hoja.imagenFallbackUrl || hoja.imagenUrl
          const res = await fetch('/api/admin/carta/detectar-ia', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ imagenUrl: urlOrigen }),
          })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) {
            throw new Error(data?.error || 'Error analizando con IA')
          }

          const sugerencias = Array.isArray(data?.sugerencias) ? data.sugerencias : []
          if (sugerencias.length > 0) {
            // Sin persistir: quedan como revisión hasta que el admin las
            // aplique hoja por hoja desde el editor de zonas.
            nuevasRevisiones[hoja.id] = sugerencias
            hojasProcesadas++
            totalPlatos += sugerencias.length
          }
        } catch (err) {
          fallidas++
          console.error('[Carta IA lote] Error en hoja', hoja.id, err)
        }
      }
    } finally {
      setHojaEscaneandoId(null)
      setEscaneandoLoteInfo(null)
    }

    if (Object.keys(nuevasRevisiones).length > 0) {
      setRevisionesIAPendientes((prev) => ({ ...prev, ...nuevasRevisiones }))
      notificarExito(
        `IA detectó ${totalPlatos} platos en ${hojasProcesadas} ${hojasProcesadas === 1 ? 'hoja' : 'hojas'}. Revisá cada hoja en el editor antes de guardar.`
      )
    } else if (fallidas === 0) {
      notificarError('La IA no detectó platos en las hojas pendientes.')
    }

    if (fallidas > 0) {
      notificarError(
        fallidas === 1
          ? '1 hoja no se pudo escanear con IA. Podés reintentarla.'
          : `${fallidas} hojas no se pudieron escanear con IA.`
      )
    }
  }
  const agregarSeparadorTitulo = async () => {
    if (config.hojas.length >= MAX_HOJAS_CARTA) {
      notificarError(`Alcanzaste el límite de ${MAX_HOJAS_CARTA} elementos en la carta.`)
      return
    }
    const nuevoTitulo = crearHojaTituloDefault(config.hojas.length, 'Nueva sección')
    const siguiente: ConfiguracionCarta = {
      ...config,
      hojas: [...config.hojas, nuevoTitulo].map((h, idx) => ({ ...h, orden: idx })),
    }
    setConfig(siguiente)
    setTituloEditandoId(nuevoTitulo.id)
    await persistirCarta(siguiente, 'Título separador agregado. Podés editarlo y moverlo donde quieras.')
  }

  const actualizarTextoSeparador = (hojaId: string, campo: 'titulo' | 'subtitulo', valor: string) => {
    setConfig((prev) => ({
      ...prev,
      hojas: prev.hojas.map((h) => (h.id === hojaId ? { ...h, [campo]: valor } : h)),
    }))
    setHayCambiosPendientes(true)
  }

  const actualizarEstiloSeparador = (hojaId: string, parcial: Partial<EstiloTituloCarta>) => {
    setConfig((prev) => ({
      ...prev,
      hojas: prev.hojas.map((h) =>
        h.id === hojaId
          ? { ...h, estiloTitulo: { ...(h.estiloTitulo || crearEstiloTituloDefault()), ...parcial } }
          : h
      ),
    }))
    setHayCambiosPendientes(true)
  }

  const actualizarCampoConfig = <K extends keyof ConfiguracionCarta>(
    campo: K,
    valor: ConfiguracionCarta[K]
  ) => {
    setConfig((prev) => ({ ...prev, [campo]: valor }))
    setHayCambiosPendientes(true)
  }

  const copiarEnlacePublico = async () => {
    try {
      await navigator.clipboard.writeText(urlPublica)
      setCopiado(true)
      notificarExito('Enlace de la carta copiado para WhatsApp.')
      window.setTimeout(() => setCopiado(false), 2000)
    } catch {
      notificarError('No se pudo copiar el enlace.')
    }
  }

  const abrirModalQr = () => {
    dialogQrRef.current?.showModal()
  }

  const cerrarModalQr = () => {
    dialogQrRef.current?.close()
  }

  const descargarQrPng = () => {
    const svg = qrContenedorRef.current?.querySelector('svg')
    if (!svg) return

    const serializer = new XMLSerializer()
    const svgStr = serializer.serializeToString(svg)
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' })
    const blobUrl = URL.createObjectURL(blob)

    const img = new Image()
    img.onload = () => {
      const ancho = 900
      const alto = 1120
      const canvas = document.createElement('canvas')
      canvas.width = ancho
      canvas.height = alto
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        URL.revokeObjectURL(blobUrl)
        return
      }

      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, ancho, alto)

      // Marco sobrio imprimible
      ctx.strokeStyle = '#e5e7eb'
      ctx.lineWidth = 4
      ctx.strokeRect(36, 36, ancho - 72, alto - 72)

      // Título superior
      ctx.fillStyle = '#111827'
      ctx.font = '700 44px system-ui, -apple-system, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(config.titulo || 'Carta Chefsy', ancho / 2, 130)

      ctx.fillStyle = '#4b5563'
      ctx.font = '500 24px system-ui, -apple-system, sans-serif'
      ctx.fillText('Escaneá para ver nuestra carta actualizada', ancho / 2, 178)

      // QR centrado en alta definición
      const qrSize = 620
      ctx.drawImage(img, (ancho - qrSize) / 2, 235, qrSize, qrSize)

      // URL al pie
      ctx.fillStyle = '#2A6348'
      ctx.font = '700 32px system-ui, -apple-system, sans-serif'
      ctx.fillText(URL_PUBLICA_DISPLAY.replace(/^https?:\/\//, ''), ancho / 2, 955)

      ctx.fillStyle = '#6b7280'
      ctx.font = '500 20px system-ui, -apple-system, sans-serif'
      ctx.fillText('Chefsy · San Fernando del Valle de Catamarca', ancho / 2, 1005)

      const enlace = document.createElement('a')
      enlace.download = 'qr-carta-chefsy.png'
      enlace.href = canvas.toDataURL('image/png')
      enlace.click()
      URL.revokeObjectURL(blobUrl)
    }
    img.onerror = () => {
      URL.revokeObjectURL(blobUrl)
      notificarError('No se pudo generar el PNG del QR.')
    }
    img.src = blobUrl
  }

  const imprimirQr = () => {
    const svg = qrContenedorRef.current?.querySelector('svg')
    if (!svg) return
    const ventana = window.open('', '_blank', 'width=520,height=680')
    if (!ventana) {
      notificarError('Tu navegador bloqueó la ventana de impresión.')
      return
    }
    const svgMarkup = new XMLSerializer().serializeToString(svg)
    ventana.document.write(`<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <title>QR ${config.titulo}</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #fff; color: #111827; }
      .card { text-align: center; padding: 36px 40px; border: 2px solid #e5e7eb; border-radius: 20px; max-width: 360px; }
      h1 { font-size: 24px; margin: 0 0 6px; }
      p { font-size: 13px; color: #4b5563; margin: 0 0 22px; }
      .qr { display: inline-block; padding: 14px; border: 1px solid #e5e7eb; border-radius: 14px; }
      .url { margin-top: 18px; font-weight: 700; font-size: 16px; color: #2A6348; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${config.titulo.replace(/</g, '&lt;')}</h1>
      <p>Escaneá para ver nuestra carta actualizada</p>
      <div class="qr">${svgMarkup}</div>
      <div class="url">${URL_PUBLICA_DISPLAY.replace(/^https?:\/\//, '')}</div>
    </div>
    <script>window.onload = function () { window.print(); };</script>
  </body>
</html>`)
    ventana.document.close()
  }

  const hojasVisibles = useMemo(() => obtenerHojasVisibles(config), [config])
  const primeraImagenVisible = useMemo(() => obtenerPrimeraImagenVisible(hojasVisibles), [hojasVisibles])
  const portadaPreview = primeraImagenVisible?.imagenUrl || '/logo.jpg'
  const fechaActualizacion = formatearFechaActualizacionCarta(config.updatedAt)

  if (cargando) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 flex items-center justify-center gap-2.5 text-sm text-slate-500">
        <Loader2 size={16} className="animate-spin text-chefsy" />
        <span>Cargando carta digital...</span>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* ── Cabecera de acceso rápido, link y QR ── */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="p-2 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl shrink-0">
              <FileText size={17} />
            </span>
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100">
              Carta Digital (Visor estilo PDF)
            </h2>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {hojasVisibles.length} visible{hojasVisibles.length === 1 ? '' : 's'} de {config.hojas.length}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Link directo para WhatsApp:{' '}
            <code className="font-mono font-semibold text-chefsy dark:text-chefsy-400 select-all">
              {urlPublica}
            </code>
            {fechaActualizacion ? ` · Actualizada el ${fechaActualizacion}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={copiarEnlacePublico}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-chefsy hover:bg-chefsy-700 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            {copiado ? <Check size={14} /> : <Copy size={14} />}
            <span>{copiado ? 'Link copiado' : 'Copiar link'}</span>
          </button>

          <button
            type="button"
            onClick={abrirModalQr}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
          >
            <QrCode size={14} />
            <span>QR imprimible</span>
          </button>

          <a
            href="/carta"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold transition-colors"
          >
            <ExternalLink size={14} />
            <span>Ver carta</span>
          </a>
        </div>
      </div>

      {/* ── Layout principal: Hojas (izq) + Ajustes & Preview WhatsApp (der) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6 items-start">
        {/* Columna izquierda: Carga y listado de hojas */}
        <div className="space-y-4">
          {/* Zona de carga múltiple */}
          <div
            onDragOver={(e) => {
              e.preventDefault()
              if (e.dataTransfer.types.includes('Files')) {
                setArrastrandoArchivos(true)
              }
            }}
            onDragLeave={() => setArrastrandoArchivos(false)}
            onDrop={(e) => {
              e.preventDefault()
              setArrastrandoArchivos(false)
              if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                void manejarSubidaMultiple(e.dataTransfer.files)
              }
            }}
            className={`border-2 border-dashed rounded-2xl p-6 text-center transition-colors ${
              arrastrandoArchivos
                ? 'border-chefsy bg-emerald-50/60 dark:bg-emerald-950/20'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
            }`}
          >
            <input
              ref={inputMultipleRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.heic,.heif,.pdf"
              multiple
              onChange={(e) => void manejarSubidaMultiple(e.target.files)}
              className="hidden"
            />
            <input
              ref={inputPdfRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              onChange={(e) => void manejarSubidaMultiple(e.target.files)}
              className="hidden"
            />
            <input
              ref={inputReemplazoRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
              onChange={manejarReemplazoImagen}
              className="hidden"
            />

            {subiendoInfo ? (
              <div className="flex flex-col items-center gap-2 py-2">
                <Loader2 size={22} className="animate-spin text-chefsy" />
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{subiendoInfo}</p>
                <p className="text-[11px] text-slate-400">
                  Optimizando cada hoja en alta nitidez para lectura sin zoom...
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                  <Upload size={18} />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    Subí imágenes o un PDF de tu carta
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Arrastrá imágenes (JPG, PNG, WebP, HEIC) o un <strong>PDF</strong>: cada página se separa y sube sola en orden.
                  </p>
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => inputMultipleRef.current?.click()}
                    disabled={guardando}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Upload size={14} />
                    <span>Seleccionar imágenes</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => inputPdfRef.current?.click()}
                    disabled={guardando}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <FileText size={14} />
                    <span>Subir PDF (desarmar)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void agregarSeparadorTitulo()}
                    disabled={guardando}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 text-chefsy dark:text-emerald-300 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Type size={14} />
                    <span>Agregar título separador</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Lista de hojas */}
          {config.hojas.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-400">
              Todavía no cargaste hojas. Apenas subas la primera imagen, ya va a quedar disponible en{' '}
              <strong className="text-slate-600 dark:text-slate-300">/carta</strong>.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Hojas de la carta (en orden de lectura)
                </p>
                <div className="flex items-center gap-2">
                  {escaneandoLoteInfo ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-3 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      <Loader2 size={12} className="animate-spin" />
                      {escaneandoLoteInfo}
                    </span>
                  ) : (
                    config.zonasPedidoHabilitadas !== false &&
                    hojasPendientesEscaneo.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void escanearFaltantesConIA()}
                        disabled={guardando}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 px-3 py-1.5 text-[11px] font-extrabold text-white shadow-sm transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <ScanSearch size={12} />
                        <span>
                          Escanear faltantes con IA ({hojasPendientesEscaneo.length})
                        </span>
                      </button>
                    )
                  )}
                  {guardando && !escaneandoLoteInfo && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-chefsy">
                      <Loader2 size={12} className="animate-spin" />
                      Guardando...
                    </span>
                  )}
                </div>
              </div>

              {config.zonasPedidoHabilitadas !== false && Object.keys(revisionesIAPendientes).length > 0 && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2.5 space-y-1.5">
                  <p className="text-[11px] font-bold text-emerald-900 dark:text-emerald-100">
                    Escaneo IA listo para revisar — todavía no se guardó nada
                  </p>
                  {Object.entries(revisionesIAPendientes).flatMap(([hojaId, sugerencias]) => {
                    const hoja = config.hojas.find((h) => h.id === hojaId)
                    if (!hoja) return []
                    const numeroImagen =
                      config.hojas
                        .filter((h) => h.tipo !== 'titulo')
                        .findIndex((h) => h.id === hojaId) + 1
                    return [
                      <div key={hojaId} className="flex items-center justify-between gap-2 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
                        <span className="min-w-0 truncate">
                          Hoja {numeroImagen}
                          {hoja.titulo.trim() ? ` · ${hoja.titulo.trim()}` : ''}: {sugerencias.length} platos detectados
                        </span>
                        <button
                          type="button"
                          onClick={() => setZonasEditandoId(hojaId)}
                          className="shrink-0 inline-flex items-center gap-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold px-2.5 py-1 transition-colors cursor-pointer"
                        >
                          <Eye size={11} />
                          Revisar en editor
                        </button>
                      </div>,
                    ]
                  })}
                </div>
              )}

              {config.zonasPedidoHabilitadas !== false && auditoriaCobertura.hojasVisibles > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1.5 font-extrabold text-slate-800 dark:text-slate-100">
                    <ScanSearch size={12} />
                    Cobertura
                  </span>
                  <span>
                    {auditoriaCobertura.totalZonas} zonas en {auditoriaCobertura.hojasVisibles} hojas visibles
                  </span>
                  <span>
                    {auditoriaCobertura.porcentajeVinculadas}% vinculadas a productos (
                    {auditoriaCobertura.totalVinculadas}/{auditoriaCobertura.totalZonas})
                  </span>
                  {auditoriaCobertura.hojasSinZonas > 0 && (
                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                      <AlertTriangle size={12} />
                      {auditoriaCobertura.hojasSinZonas}{' '}
                      {auditoriaCobertura.hojasSinZonas === 1 ? 'hoja sin zonas' : 'hojas sin zonas'}
                    </span>
                  )}
                  {auditoriaCobertura.sinVincular > 0 && (
                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                      <AlertTriangle size={12} />
                      {auditoriaCobertura.sinVincular} sin vincular a producto
                    </span>
                  )}
                  {auditoriaCobertura.hojasDesactualizadas > 0 && (
                    <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                      <AlertTriangle size={12} />
                      {auditoriaCobertura.hojasDesactualizadas}{' '}
                      {auditoriaCobertura.hojasDesactualizadas === 1
                        ? 'con la imagen cambiada'
                        : 'con la imagen cambiada'}
                    </span>
                  )}
                </div>
              )}

              {config.hojas.map((hoja, idx) => {
                const esPrimero = idx === 0
                const esUltimo = idx === config.hojas.length - 1
                const estaReemplazando = reemplazandoId === hoja.id
                const estaEscaneandoEsta = hojaEscaneandoId === hoja.id
                const esTitulo = hoja.tipo === 'titulo'
                const editandoEsteTitulo = esTitulo && tituloEditandoId === hoja.id
                const siguienteImagen = esTitulo ? obtenerSiguienteImagen(config.hojas, idx) : undefined
                const estadoEscaneo = !esTitulo ? obtenerEstadoEscaneoHoja(hoja) : null

                return (
                  <div
                    key={hoja.id}
                    draggable={!editandoEsteTitulo && zonasEditandoId !== hoja.id}
                    onDragStart={() => {
                      if (!editandoEsteTitulo && zonasEditandoId !== hoja.id) setIndiceDrag(idx)
                    }}
                    onDragOver={(e) => {
                      e.preventDefault()
                      if (indiceDrag !== null && indiceDrag !== idx) {
                        setIndiceSobre(idx)
                      }
                    }}
                    onDragLeave={() => {
                      if (indiceSobre === idx) setIndiceSobre(null)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      if (indiceDrag !== null && indiceDrag !== idx) {
                        void moverHoja(indiceDrag, idx)
                      }
                      setIndiceDrag(null)
                      setIndiceSobre(null)
                    }}
                    onDragEnd={() => {
                      setIndiceDrag(null)
                      setIndiceSobre(null)
                    }}
                    className={`bg-white dark:bg-slate-900 border rounded-2xl p-3 transition-colors ${
                      indiceSobre === idx
                        ? 'border-chefsy ring-2 ring-chefsy/20'
                        : hoja.activa
                          ? esTitulo
                            ? 'border-emerald-200/90 dark:border-emerald-900/70'
                            : 'border-slate-200/90 dark:border-slate-800'
                          : 'border-slate-200/60 dark:border-slate-800/60 opacity-65'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {/* Handle arrastre + número */}
                      <div className="flex flex-col items-center gap-1 shrink-0 text-slate-400">
                        <GripVertical
                          size={16}
                          className={`${
                            editandoEsteTitulo ? 'opacity-30' : 'cursor-grab active:cursor-grabbing'
                          } hidden sm:block`}
                        />
                        <span className="text-[10px] font-extrabold tabular-nums px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          #{idx + 1}
                        </span>
                      </div>

                      {esTitulo ? (
                        /* Cuerpo compacto de separador de título */
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-chefsy dark:text-emerald-300">
                              <Type size={10} />
                              Título separador
                            </span>
                            <span
                              className={`text-[11px] font-bold ${
                                hoja.activa
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {hoja.activa ? 'Visible' : 'Oculto'}
                            </span>
                          </div>

                          {!editandoEsteTitulo && (
                            <div
                              onClick={() => setTituloEditandoId(hoja.id)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault()
                                  setTituloEditandoId(hoja.id)
                                }
                              }}
                              className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 cursor-pointer hover:ring-2 hover:ring-chefsy/30 transition-all"
                            >
                              <BannerTituloCarta
                                hoja={hoja}
                                siguienteImagen={siguienteImagen}
                                modoPreview
                              />
                            </div>
                          )}
                        </div>
                      ) : (
                        <>
                          {/* Miniatura de la lámina */}
                          <div className="relative w-14 h-20 sm:w-16 sm:h-22 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0">
                            <img
                              src={hoja.imagenUrl}
                              alt={hoja.titulo || `Hoja ${idx + 1}`}
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                            {(estaReemplazando || estaEscaneandoEsta) && (
                              <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                                <Loader2 size={16} className="animate-spin text-white" />
                              </div>
                            )}
                          </div>

                          {/* Título opcional + metadata */}
                          <div className="flex-1 min-w-0 space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <input
                                type="text"
                                value={hoja.titulo}
                                onChange={(e) => actualizarTituloHoja(hoja.id, e.target.value)}
                                placeholder="Sección opcional (ej: Promos, Lomos, Bebidas)"
                                maxLength={40}
                                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-chefsy/40"
                              />
                            </div>
                            <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-400">
                              <span
                                className={`font-bold ${
                                  hoja.activa
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {hoja.activa ? 'Visible' : 'Oculta'}
                              </span>
                              {hoja.ancho && hoja.alto && (
                                <>
                                  <span>·</span>
                                  <span className="tabular-nums">
                                    {hoja.ancho} × {hoja.alto} px
                                  </span>
                                </>
                              )}
                              {primeraImagenVisible?.id === hoja.id && (
                                <>
                                  <span>·</span>
                                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                                    Portada en WhatsApp
                                  </span>
                                </>
                              )}
                              {estadoEscaneo && (
                                <>
                                  {estadoEscaneo.estado === 'ia' && (
                                    <button
                                      type="button"
                                      disabled={config.zonasPedidoHabilitadas === false}
                                      onClick={() =>
                                        setZonasEditandoId((prev) => (prev === hoja.id ? null : hoja.id))
                                      }
                                      className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 cursor-pointer disabled:cursor-default"
                                    >
                                      <Check size={10} />
                                      <span>
                                        IA aplicada · {estadoEscaneo.totalZonas}{' '}
                                        {estadoEscaneo.totalZonas === 1 ? 'zona' : 'zonas'}
                                      </span>
                                    </button>
                                  )}
                                  {estadoEscaneo.estado === 'ocr' && (
                                    <button
                                      type="button"
                                      disabled={config.zonasPedidoHabilitadas === false}
                                      onClick={() =>
                                        setZonasEditandoId((prev) => (prev === hoja.id ? null : hoja.id))
                                      }
                                      className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-2 py-0.5 text-[10px] font-extrabold text-amber-800 dark:text-amber-300 cursor-pointer disabled:cursor-default"
                                    >
                                      <ScanSearch size={10} />
                                      <span>
                                        OCR aplicado · {estadoEscaneo.totalZonas}{' '}
                                        {estadoEscaneo.totalZonas === 1 ? 'zona' : 'zonas'}
                                      </span>
                                    </button>
                                  )}
                                  {estadoEscaneo.estado === 'manual' && (
                                    <button
                                      type="button"
                                      disabled={config.zonasPedidoHabilitadas === false}
                                      onClick={() =>
                                        setZonasEditandoId((prev) => (prev === hoja.id ? null : hoja.id))
                                      }
                                      className="inline-flex items-center gap-1 rounded-full bg-sky-100 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 px-2 py-0.5 text-[10px] font-extrabold text-sky-700 dark:text-sky-300 cursor-pointer disabled:cursor-default"
                                    >
                                      <MapPin size={10} />
                                      <span>
                                        Manual · {estadoEscaneo.totalZonas}{' '}
                                        {estadoEscaneo.totalZonas === 1 ? 'zona' : 'zonas'}
                                      </span>
                                    </button>
                                  )}
                                  {estadoEscaneo.estado === 'desactualizada' && (
                                    <button
                                      type="button"
                                      disabled={config.zonasPedidoHabilitadas === false}
                                      onClick={() =>
                                        setZonasEditandoId((prev) => (prev === hoja.id ? null : hoja.id))
                                      }
                                      className="inline-flex items-center gap-1 rounded-full bg-rose-100 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-2 py-0.5 text-[10px] font-extrabold text-rose-700 dark:text-rose-300 cursor-pointer disabled:cursor-default"
                                    >
                                      <AlertTriangle size={10} />
                                      <span>Imagen cambiada · re-escanear</span>
                                    </button>
                                  )}
                                  {estadoEscaneo.estado === 'sin_escanear' &&
                                    config.zonasPedidoHabilitadas !== false && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setZonasEditandoId((prev) => (prev === hoja.id ? null : hoja.id))
                                        }
                                        className="inline-flex items-center gap-1 rounded-full bg-slate-100 hover:bg-emerald-50 dark:bg-slate-800 dark:hover:bg-emerald-950/40 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                                      >
                                        <span>Falta escanear</span>
                                      </button>
                                    )}
                                </>
                              )}
                              {!esTitulo &&
                                estadoEscaneo &&
                                estadoEscaneo.totalZonas > 0 &&
                                estadoEscaneo.sinVincular > 0 &&
                                config.zonasPedidoHabilitadas !== false && (
                                  <>
                                    <span>·</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setZonasEditandoId((prev) =>
                                          prev === hoja.id ? null : hoja.id
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-2 py-0.5 text-[10px] font-extrabold text-amber-800 dark:text-amber-300 cursor-pointer"
                                    >
                                      <AlertTriangle size={10} />
                                      <span>
                                        {estadoEscaneo.sinVincular}{' '}
                                        {estadoEscaneo.sinVincular === 1 ? 'sin vincular' : 'sin vincular'}
                                      </span>
                                    </button>
                                  </>
                                )}
                            </div>
                          </div>
                        </>
                      )}

                      {/* Controles de orden, visibilidad, estilo/reemplazo y borrado */}
                      <div className="flex flex-col sm:flex-row items-center gap-1 shrink-0">
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => void moverHoja(idx, idx - 1)}
                            disabled={esPrimero || guardando}
                            title="Subir elemento"
                            aria-label={`Subir elemento ${idx + 1}`}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 cursor-pointer"
                          >
                            <ArrowUp size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void moverHoja(idx, idx + 1)}
                            disabled={esUltimo || guardando}
                            title="Bajar elemento"
                            aria-label={`Bajar elemento ${idx + 1}`}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-25 cursor-pointer"
                          >
                            <ArrowDown size={15} />
                          </button>
                        </div>

                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => void alternarVisibilidadHoja(hoja.id)}
                            disabled={guardando}
                            title={hoja.activa ? 'Ocultar temporalmente sin borrar' : 'Mostrar nuevamente'}
                            aria-label={hoja.activa ? 'Ocultar elemento' : 'Mostrar elemento'}
                            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                              hoja.activa
                                ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                                : 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                            }`}
                          >
                            {hoja.activa ? <Eye size={15} /> : <EyeOff size={15} />}
                          </button>

                          {esTitulo ? (
                            <button
                              type="button"
                              onClick={() =>
                                setTituloEditandoId((prev) => (prev === hoja.id ? null : hoja.id))
                              }
                              title={editandoEsteTitulo ? 'Cerrar editor de estilo' : 'Personalizar fuente y estilo'}
                              aria-label={`Personalizar título ${idx + 1}`}
                              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                editandoEsteTitulo
                                  ? 'bg-chefsy text-white'
                                  : 'text-slate-500 hover:text-chefsy hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              <SlidersHorizontal size={14} />
                            </button>
                          ) : (
                            <>
                            {config.zonasPedidoHabilitadas !== false && (
                              <button
                                type="button"
                                onClick={() => setZonasEditandoId((prev) => (prev === hoja.id ? null : hoja.id))}
                                title={`Marcar productos para pedir (${hoja.zonasPedido?.length || 0} marcados)`}
                                aria-label={`Editar zonas de pedido de hoja ${idx + 1}`}
                                className={`inline-flex items-center gap-0.5 p-1.5 rounded-lg transition-colors cursor-pointer ${zonasEditandoId === hoja.id ? 'bg-sky-600 text-white' : 'text-slate-500 hover:text-sky-600 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                              >
                                <MapPin size={14} />
                                {(hoja.zonasPedido?.length || 0) > 0 && (
                                  <span className="text-[9px] font-black tabular-nums leading-none">
                                    {hoja.zonasPedido?.length}
                                  </span>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => iniciarReemplazoImagen(hoja.id)}
                              disabled={guardando || estaReemplazando}
                              title="Reemplazar imagen (conserva orden y título)"
                              aria-label={`Reemplazar imagen de hoja ${idx + 1}`}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-chefsy hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40"
                            >
                              <RefreshCw size={14} />
                            </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => void eliminarHoja(hoja.id, idx + 1)}
                            disabled={guardando}
                            title={esTitulo ? 'Eliminar título separador' : 'Eliminar hoja'}
                            aria-label={`Eliminar elemento ${idx + 1}`}
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Panel expandible para personalizar el título separador */}
                    {editandoEsteTitulo && (
                      <EditorTituloCarta
                        hoja={hoja}
                        siguienteImagen={siguienteImagen}
                        hayCambiosPendientes={hayCambiosPendientes}
                        guardando={guardando}
                        onCambiarTexto={(campo, valor) =>
                          actualizarTextoSeparador(hoja.id, campo, valor)
                        }
                        onCambiarEstilo={(parcial) => actualizarEstiloSeparador(hoja.id, parcial)}
                        onGuardar={() => void persistirCarta(config, 'Título separador guardado.')}
                      />
                    )}
                    {config.zonasPedidoHabilitadas !== false && zonasEditandoId === hoja.id && !esTitulo && (
                      <EditorZonasPedidoCarta
                        hoja={hoja}
                        zonas={hoja.zonasPedido || []}
                        productos={productosDisponibles}
                        onCambiar={(zonas) => actualizarZonasPedido(hoja.id, zonas)}
                        onGuardar={(zonasFinales, origen) =>
                          void guardarZonasPedido(hoja.id, zonasFinales, origen)
                        }
                        guardando={guardando}
                        sugerenciasIniciales={revisionesIAPendientes[hoja.id]}
                      />
                    )}
                  </div>
                )
              })}

              <p className="text-[11px] text-slate-400 px-1">
                Tip: podés intercalar <strong>títulos separadores</strong> entre las imágenes y moverlos con las flechas o arrastrándolos. Cada título genera automáticamente un acceso rápido en la barra superior de la carta.
              </p>
            </div>
          )}

          <PanelAnaliticasCarta hojas={config.hojas} />
        </div>

        {/* Columna derecha: Ajustes + Preview de link en WhatsApp */}
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Detalles y WhatsApp
              </h3>
              {hayCambiosPendientes && (
                <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-full">
                  Sin guardar
                </span>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="carta-titulo" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Título de la carta
                </label>
                <input
                  id="carta-titulo"
                  type="text"
                  value={config.titulo}
                  onChange={(e) => actualizarCampoConfig('titulo', e.target.value)}
                  maxLength={80}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold outline-none focus:ring-2 focus:ring-chefsy/40"
                />
              </div>

              <div>
                <label htmlFor="carta-subtitulo" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Descripción al compartir en WhatsApp
                </label>
                <input
                  id="carta-subtitulo"
                  type="text"
                  value={config.subtitulo}
                  onChange={(e) => actualizarCampoConfig('subtitulo', e.target.value)}
                  maxLength={180}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-chefsy/40"
                />
              </div>

              <div>
                <label htmlFor="carta-wa-tel" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  WhatsApp para recibir pedidos
                </label>
                <input
                  id="carta-wa-tel"
                  type="tel"
                  value={config.whatsappTelefono}
                  onChange={(e) => actualizarCampoConfig('whatsappTelefono', e.target.value)}
                  placeholder="5493834225445"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-mono outline-none focus:ring-2 focus:ring-chefsy/40"
                />
              </div>

              <div>
                <label htmlFor="carta-wa-msg" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Mensaje precargado de WhatsApp
                </label>
                <textarea
                  id="carta-wa-msg"
                  rows={2}
                  value={config.whatsappMensaje}
                  onChange={(e) => actualizarCampoConfig('whatsappMensaje', e.target.value)}
                  maxLength={300}
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs outline-none focus:ring-2 focus:ring-chefsy/40 resize-none"
                />
              </div>

              <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
                  <span>Mostrar estado (Abierto / Horario)</span>
                  <input
                    type="checkbox"
                    checked={config.mostrarEstadoHorario}
                    onChange={(e) => actualizarCampoConfig('mostrarEstadoHorario', e.target.checked)}
                    className="w-4 h-4 accent-chefsy rounded cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <span>Mostrar acceso a Tienda Online</span>
                  <input
                    type="checkbox"
                    checked={config.mostrarLinkTienda}
                    onChange={(e) => actualizarCampoConfig('mostrarLinkTienda', e.target.checked)}
                    className="w-4 h-4 accent-chefsy rounded cursor-pointer"
                  />
                </label>

                <div className="pt-2 mt-1 border-t border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Carta interactiva (zonas y bandeja)
                    </p>
                    <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                      {config.zonasPedidoHabilitadas !== false
                        ? 'Activa zonas táctiles por producto, pulso de ayuda, bandeja y detección IA/OCR.'
                        : 'Desactivada: /carta se muestra solo como imágenes. Tus zonas guardadas no se borran.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={config.zonasPedidoHabilitadas !== false}
                    disabled={guardando}
                    onClick={() => {
                      const nuevoValor = config.zonasPedidoHabilitadas === false
                      const siguiente: ConfiguracionCarta = {
                        ...config,
                        zonasPedidoHabilitadas: nuevoValor,
                      }
                      setConfig(siguiente)
                      if (!nuevoValor) setZonasEditandoId(null)
                      void persistirCarta(
                        siguiente,
                        nuevoValor
                          ? 'Carta interactiva activada.'
                          : 'Carta interactiva desactivada.'
                      )
                    }}
                    className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-extrabold transition-colors cursor-pointer disabled:opacity-50 ${
                      config.zonasPedidoHabilitadas !== false
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'bg-slate-200 hover:bg-slate-300 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        config.zonasPedidoHabilitadas !== false ? 'bg-white' : 'bg-slate-400'
                      }`}
                    />
                    {config.zonasPedidoHabilitadas !== false ? 'Activada' : 'Desactivada'}
                  </button>
                </div>

                {config.zonasPedidoHabilitadas !== false && (
                  <div className="pt-2 mt-1 border-t border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        Precios en vivo sobre la imagen
                      </p>
                      <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                        Dibuja una etiquetita con el precio actualizado de Chefsy sobre cada zona vinculada sin editar el diseño.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={config.mostrarPreciosEnVivo === true}
                      disabled={guardando}
                      onClick={() => {
                        const nuevoValor = !config.mostrarPreciosEnVivo
                        const siguiente: ConfiguracionCarta = {
                          ...config,
                          mostrarPreciosEnVivo: nuevoValor,
                        }
                        setConfig(siguiente)
                        void persistirCarta(
                          siguiente,
                          nuevoValor
                            ? 'Precios en vivo activados sobre la carta.'
                            : 'Precios en vivo ocultados.'
                        )
                      }}
                      className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-extrabold transition-colors cursor-pointer disabled:opacity-50 ${
                        config.mostrarPreciosEnVivo
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-slate-200 hover:bg-slate-300 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          config.mostrarPreciosEnVivo ? 'bg-white' : 'bg-slate-400'
                        }`}
                      />
                      {config.mostrarPreciosEnVivo ? 'Activos' : 'Ocultos'}
                    </button>
                  </div>
                )}
              </div>
            </div>

          {/* Sincronización carta <-> productos */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  Sincronizar con Productos
                </p>
                <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                  Compara cada plato marcado con el catálogo de /productos y propone vínculos y precios.
                  Nada se aplica sin tu confirmación.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void analizarVinculos()}
                disabled={guardando || analizandoVinculos}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-slate-900 hover:bg-slate-700 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-[11px] font-extrabold px-3 py-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                {analizandoVinculos ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <RefreshCw size={12} />
                )}
                {analizandoVinculos ? 'Analizando...' : 'Analizar'}
              </button>
            </div>

            {productosDisponibles.length === 0 ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Todavía no hay productos cargados para comparar.
              </p>
            ) : !vinculosInforme ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Tocá Analizar para ver qué platos ya tienen precio de catálogo y cuáles faltan vincular.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                  <span className="rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200 px-2 py-1">
                    {vinculosInforme.resumen.yaVinculadas} ya vinculadas
                  </span>
                  <span className="rounded-full bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200 px-2 py-1">
                    {vinculosInforme.resumen.nuevas} nuevas detectadas
                  </span>
                  <span className="rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200 px-2 py-1">
                    {vinculosInforme.resumen.ambiguas} ambiguas
                  </span>
                  <span className="rounded-full bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300 px-2 py-1">
                    {vinculosInforme.resumen.sinMatch} sin match
                  </span>
                  {vinculosInforme.resumen.diferenciasPrecio > 0 && (
                    <span className="rounded-full bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200 px-2 py-1">
                      {vinculosInforme.resumen.diferenciasPrecio} precios distintos en lámina
                    </span>
                  )}
                </div>

                {filasVinculosNuevas.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Vincular ahora
                    </p>
                    {filasVinculosNuevas.map((r) => (
                      <label key={r.clave} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(vinculosSeleccion[r.clave])}
                          onChange={(e) =>
                            setVinculosSeleccion((prev) => ({ ...prev, [r.clave]: e.target.checked }))
                          }
                          className="w-3.5 h-3.5 accent-chefsy shrink-0"
                        />
                        <span className="min-w-0 truncate">
                          <strong>{r.etiquetaOpcion ? `${r.nombreZona} (${r.etiquetaOpcion})` : r.nombreZona}</strong>
                          {' → '}
                          {r.nombreProducto}
                          {r.precioCatalogo ? ` · ${formatearPrecioPanelCarta(r.precioCatalogo)}` : ''}
                        </span>
                      </label>
                    ))}
                  </div>
                )}

                {filasVinculosAmbiguas.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Ambigüas: elegí el producto
                    </p>
                    {filasVinculosAmbiguas.map((r) => (
                      <div key={r.clave} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                        <span className="min-w-0 shrink truncate font-semibold">
                          {r.etiquetaOpcion ? `${r.nombreZona} (${r.etiquetaOpcion})` : r.nombreZona}
                        </span>
                        <select
                          value={vinculosAmbiguas[r.clave] || ''}
                          onChange={(e) =>
                            setVinculosAmbiguas((prev) => ({ ...prev, [r.clave]: e.target.value }))
                          }
                          className="min-w-0 flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-[11px] font-semibold outline-none cursor-pointer"
                        >
                          <option value="">Sin vincular</option>
                          {r.candidatos.map((c) => (
                            <option key={c.productoId} value={c.productoId}>
                              {c.nombre} · {formatearPrecioPanelCarta(c.precio)} · {c.score}%
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}

                {filasDiferenciasPrecio.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                      <AlertTriangle size={11} className="text-rose-500" />
                      La lámina dice otro precio
                    </p>
                    {filasDiferenciasPrecio.map((r) => (
                      <div key={r.clave} className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300">
                        <span className="min-w-0 truncate">
                          <strong>{r.nombreZona}</strong> → {r.nombreProducto}
                          <span className="text-slate-400">
                            {' '}
                            · Lámina {r.precioDetectado ? formatearPrecioPanelCarta(r.precioDetectado) : '—'} · Catálogo{' '}
                            {r.precioCatalogo ? formatearPrecioPanelCarta(r.precioCatalogo) : '—'}
                          </span>
                        </span>
                        {r.productoId && r.precioDetectado ? (
                          <button
                            type="button"
                            disabled={actualizandoPrecioId !== null}
                            onClick={() => void actualizarPrecioDesdeLamina(r.productoId as string, r.precioDetectado as number)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-extrabold px-2.5 py-1 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {actualizandoPrecioId === r.productoId ? <Loader2 size={11} className="animate-spin" /> : null}
                            Usar {formatearPrecioPanelCarta(r.precioDetectado)}
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}

                {filasVinculosSinMatch.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      Sin producto en catálogo
                    </p>
                    <div className="space-y-1">
                      {filasVinculosSinMatch.map((r) => (
                        <div key={r.clave} className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300">
                          <span className="min-w-0 truncate">
                            <strong>
                              {r.etiquetaOpcion ? `${r.nombreZona} (${r.etiquetaOpcion})` : r.nombreZona}
                            </strong>
                            {r.precioDetectado ? (
                              <span className="text-slate-400"> · lámina {formatearPrecioPanelCarta(r.precioDetectado)}</span>
                            ) : null}
                            {r.productoInexistente ? (
                              <span className="text-rose-500"> · vinculado a un producto que ya no existe</span>
                            ) : r.vinculoInconsistente ? (
                              <span className="text-amber-600"> · estaba vinculado a otro producto (es un combo)</span>
                            ) : null}
                          </span>
                          <button
                            type="button"
                            disabled={creandoProductoClave !== null}
                            onClick={() => void crearProductoDesdeSinMatch(r)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-full bg-slate-900 hover:bg-slate-700 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-[10px] font-extrabold px-2.5 py-1 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {creandoProductoClave === r.clave ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : (
                              <Plus size={11} />
                            )}
                            Crear producto
                          </button>
                        </div>
                      ))}
                    </div>
                    <p className="text-[10px] text-slate-400 dark:text-slate-500">
                      El producto nace activo con el precio de la lámina (o $0 si no se detectó): si hace falta, lo pausás o le ajustás el precio en /productos.
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void aplicarVinculosElegidos()}
                  disabled={aplicandoVinculos || cantidadVinculosAAplicar === 0}
                  className="w-full inline-flex items-center justify-center gap-1.5 bg-chefsy hover:bg-chefsy-700 text-white text-xs font-extrabold py-2.5 px-4 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                >
                  {aplicandoVinculos ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                  <span>
                    {aplicandoVinculos
                      ? 'Aplicando...'
                      : `Aplicar ${cantidadVinculosAAplicar} ${cantidadVinculosAAplicar === 1 ? 'vinculación' : 'vinculaciones'}`}
                  </span>
                </button>
              </>
            )}
          </div>

            <button
              type="button"
              onClick={() => void persistirCarta(config, 'Cambios de la carta guardados.')}
              disabled={guardando}
              className="w-full inline-flex items-center justify-center gap-1.5 bg-chefsy hover:bg-chefsy-700 text-white text-xs font-extrabold py-2.5 px-4 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              {guardando ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              <span>{guardando ? 'Guardando...' : 'Guardar cambios'}</span>
            </button>
          </div>

          {/* Vista previa compacta de cómo se ve el link al mandarlo por WhatsApp */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 space-y-2.5">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              Así se ve el link en WhatsApp
            </p>
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <div className="aspect-[1.91/1] bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <img
                  src={portadaPreview}
                  alt="Vista previa de portada"
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-3 space-y-0.5">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                  {config.titulo || 'Carta Chefsy'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                  {config.subtitulo || 'Mirá nuestro menú actualizado.'}
                </p>
                <p className="text-[10px] font-mono text-slate-400 pt-0.5">chefsy.xyz</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Diálogo nativo <dialog> para QR descargable / imprimible ── */}
      <dialog
        ref={dialogQrRef}
        aria-labelledby="qr-carta-titulo"
        {...({ closedby: 'any' } as any)}
        className="chefsy-modal-dialog m-auto p-0 bg-transparent max-w-sm w-[calc(100%-2rem)] rounded-3xl overflow-visible"
      >
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl p-6 text-center relative space-y-5">
          <button
            type="button"
            onClick={cerrarModalQr}
            aria-label="Cerrar ventana de código QR"
            className="absolute top-4 right-4 p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>

          <div className="space-y-1 pt-1">
            <h1
              id="qr-carta-titulo"
              className="text-lg font-extrabold text-slate-900 dark:text-slate-100"
            >
              QR de la Carta Digital
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Siempre apunta a <span className="font-semibold">chefsy.xyz/carta</span>. Aunque cambies precios o láminas, el QR sigue siendo el mismo.
            </p>
          </div>

          <div
            ref={qrContenedorRef}
            className="inline-block bg-white p-4 rounded-2xl border border-slate-200"
          >
            <QRCodeSVG value={URL_PUBLICA_DISPLAY} size={216} level="M" includeMargin={false} />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={descargarQrPng}
              className="inline-flex items-center justify-center gap-1.5 bg-chefsy hover:bg-chefsy-700 text-white text-xs font-bold py-2.5 px-3 rounded-xl transition-colors cursor-pointer"
            >
              <Download size={14} />
              <span>Descargar PNG</span>
            </button>
            <button
              type="button"
              onClick={imprimirQr}
              className="inline-flex items-center justify-center gap-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold py-2.5 px-3 rounded-xl transition-colors cursor-pointer"
            >
              <Printer size={14} />
              <span>Imprimir</span>
            </button>
          </div>

          <form method="dialog" className="pt-1">
            <button
              type="submit"
              autoFocus
              className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 transition-colors cursor-pointer"
            >
              Cerrar
            </button>
          </form>
        </div>
      </dialog>
    </div>
  )
}
