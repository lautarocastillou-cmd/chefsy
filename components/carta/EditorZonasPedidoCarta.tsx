'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AlignStartVertical, AlertTriangle, Check, CheckCheck, GitBranch, Link2, Loader2, Plus, ScanSearch, Trash2, X } from 'lucide-react'
import {
  inferirOrigenZonas,
  type HojaCarta,
  type OpcionZonaCarta,
  type OrigenZonasCarta,
  type ProductoVinculadoCarta,
  type ZonaPedidoCarta,
} from '@/lib/carta-digital'
import { buscarCandidatosVinculacion, esTextoComboCandidato } from '@/lib/carta-vinculacion'

const PRESETS_VARIANTES: Array<{
  id: string
  titulo: string
  pregunta: string
  etiquetas: string[]
  armarNombre: (etiqueta: string, base: string) => string
  recargoPorEtiqueta?: (etiqueta: string) => number
}> = [
  {
    id: 'lomo-mila',
    titulo: 'Lomo / Milanesa',
    pregunta: '¿Lomo o Milanesa?',
    etiquetas: ['Lomo', 'Milanesa'],
    armarNombre: (etiqueta, base) => `${etiqueta} ${base}`.trim(),
  },
  {
    id: 'promo-2x-lomo-mila',
    titulo: 'Promo 2× Lomo / Mila',
    pregunta: '¿Cómo los combinás?',
    etiquetas: ['2 Lomos', '2 Milanesas', '1 Lomo + 1 Mila'],
    armarNombre: (etiqueta, base) => `${base} (${etiqueta})`.trim(),
  },
  {
    id: 'sandwich-plato',
    titulo: 'Sándwich / Al plato',
    pregunta: '¿Cómo lo preferís?',
    etiquetas: ['En sándwich', 'Al plato'],
    armarNombre: (etiqueta, base) => `${base} (${etiqueta})`.trim(),
  },
  {
    id: 'simple-doble-triple',
    titulo: 'Simple / Doble / Triple',
    pregunta: '¿Simple, doble o triple?',
    etiquetas: ['Simple', 'Doble', 'Triple'],
    armarNombre: (etiqueta, base) => `${base} ${etiqueta}`.trim(),
    // Medallón extra de burger: Doble suma uno, Triple suma dos.
    recargoPorEtiqueta: (etiqueta) =>
      etiqueta === 'Doble' ? 3000 : etiqueta === 'Triple' ? 6000 : 0,
  },
]

interface SugerenciaOCR extends ZonaPedidoCarta {
  confianza: number
  precioDetectado?: number
  origen?: 'ia' | 'ocr'
}

interface Props {
  hoja: HojaCarta
  zonas: ZonaPedidoCarta[]
  productos?: ProductoVinculadoCarta[]
  onCambiar: (zonas: ZonaPedidoCarta[]) => void
  onGuardar: (zonasFinales: ZonaPedidoCarta[], origen?: OrigenZonasCarta) => void
  guardando: boolean
  // Sugerencias precargadas por el escaneo en lote del gestor: quedan en
  // revisión y no se persisten hasta que el admin las aplica desde acá.
  sugerenciasIniciales?: SugerenciaOCR[]
}

function normalizarComparacion(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function formatearPrecioARS(valor: number): string {
  return '$' + Math.round(valor).toLocaleString('es-AR')
}

type ColeccionCaja = 'zona' | 'sugerencia' | 'preview'
type ModoArrastreCaja = 'mover' | 'nw' | 'ne' | 'sw' | 'se'

interface ArrastreCaja {
  coleccion: ColeccionCaja
  id: string
  modo: ModoArrastreCaja
  inicioPuntero: { x: number; y: number }
  cajaInicial: { x: number; y: number; ancho: number; alto: number }
  seMovio: boolean
}

const ESQUINAS_REDIMENSION: Array<{
  modo: Exclude<ModoArrastreCaja, 'mover'>
  posClase: string
  cursorClase: string
  label: string
}> = [
  { modo: 'nw', posClase: '-top-1.5 -left-1.5', cursorClase: 'cursor-nwse-resize', label: 'Redimensionar esquina superior izquierda' },
  { modo: 'ne', posClase: '-top-1.5 -right-1.5', cursorClase: 'cursor-nesw-resize', label: 'Redimensionar esquina superior derecha' },
  { modo: 'sw', posClase: '-bottom-1.5 -left-1.5', cursorClase: 'cursor-nesw-resize', label: 'Redimensionar esquina inferior izquierda' },
  { modo: 'se', posClase: '-bottom-1.5 -right-1.5', cursorClase: 'cursor-nwse-resize', label: 'Redimensionar esquina inferior derecha' },
]

function redondear2(n: number): number {
  return Math.round(n * 100) / 100
}

function mediana(valores: number[]): number {
  if (valores.length === 0) return 0
  const ordenados = [...valores].sort((a, b) => a - b)
  const mid = Math.floor(ordenados.length / 2)
  return ordenados.length % 2 === 0
    ? (ordenados[mid - 1] + ordenados[mid]) / 2
    : ordenados[mid]
}

/**
 * Alinea automáticamente un conjunto de cajas agrupándolas por columnas:
 * - Unifica borde izquierdo (x) y borde derecho (x + ancho) en cada columna.
 * - Elimina superposiciones verticales dejando un respiro prolijo entre filas.
 */
function alinearCajasPorColumnas<
  T extends { id: string; x: number; y: number; ancho: number; alto: number }
>(cajas: T[]): T[] {
  if (cajas.length < 2) return cajas

  const columnas: T[][] = []
  for (const caja of cajas) {
    const centroX = caja.x + caja.ancho / 2
    const columnaMatch = columnas.find((col) => {
      const xMed = mediana(col.map((c) => c.x))
      const derMed = mediana(col.map((c) => c.x + c.ancho))
      return (
        Math.abs(caja.x - xMed) <= 12 ||
        (centroX >= xMed - 4 && centroX <= derMed + 4 && Math.abs(caja.ancho - (derMed - xMed)) <= 18)
      )
    })
    if (columnaMatch) {
      columnaMatch.push(caja)
    } else {
      columnas.push([caja])
    }
  }

  const resultadoPorId = new Map<string, { x: number; y: number; ancho: number; alto: number }>()
  const GAP_MIN_Y = 0.55

  for (const col of columnas) {
    if (col.length === 1) {
      const c = col[0]
      resultadoPorId.set(c.id, {
        x: redondear2(c.x),
        y: redondear2(c.y),
        ancho: redondear2(c.ancho),
        alto: redondear2(c.alto),
      })
      continue
    }

    const xCol = Math.max(0, Math.min(98, mediana(col.map((c) => c.x))))
    const derCol = Math.max(xCol + 2, Math.min(100, mediana(col.map((c) => c.x + c.ancho))))
    const anchoCol = Math.min(100 - xCol, derCol - xCol)

    const ordenadas = [...col].sort((a, b) => a.y - b.y)
    const ajustadas = ordenadas.map((c) => ({
      id: c.id,
      x: xCol,
      y: c.y,
      ancho: anchoCol,
      alto: c.alto,
    }))

    for (let i = 0; i < ajustadas.length - 1; i++) {
      const actual = ajustadas[i]
      const sig = ajustadas[i + 1]
      const bordeInferior = actual.y + actual.alto
      if (bordeInferior + GAP_MIN_Y > sig.y) {
        const puntoMedio = (bordeInferior + sig.y) / 2
        const nuevoAltoActual = Math.max(1.5, puntoMedio - GAP_MIN_Y / 2 - actual.y)
        const nuevoYSig = Math.min(sig.y + sig.alto - 1.5, puntoMedio + GAP_MIN_Y / 2)
        const nuevoAltoSig = Math.max(1.5, sig.y + sig.alto - nuevoYSig)
        actual.alto = nuevoAltoActual
        sig.y = nuevoYSig
        sig.alto = nuevoAltoSig
      }
    }

    for (const item of ajustadas) {
      resultadoPorId.set(item.id, {
        x: redondear2(item.x),
        y: redondear2(item.y),
        ancho: redondear2(Math.min(100 - item.x, item.ancho)),
        alto: redondear2(Math.min(100 - item.y, item.alto)),
      })
    }
  }

  return cajas.map((c) => {
    const ajustada = resultadoPorId.get(c.id)
    return ajustada ? { ...c, ...ajustada } : c
  })
}

function aplicarImanBordes(
  rect: { x: number; y: number; ancho: number; alto: number },
  modo: ModoArrastreCaja,
  otras: Array<{ x: number; y: number; ancho: number; alto: number }>
): { x: number; y: number; ancho: number; alto: number } {
  const TOLERANCIA = 0.9
  let { x, y, ancho, alto } = rect
  const derecha = x + ancho
  const abajo = y + alto

  for (const otra of otras) {
    const otraDer = otra.x + otra.ancho
    const otraAbajo = otra.y + otra.alto

    if (modo === 'mover') {
      if (Math.abs(x - otra.x) <= TOLERANCIA) x = otra.x
      else if (Math.abs(x + ancho - otraDer) <= TOLERANCIA) x = Math.max(0, otraDer - ancho)
      if (Math.abs(y - otra.y) <= TOLERANCIA) y = otra.y
    } else {
      if ((modo === 'nw' || modo === 'sw') && Math.abs(x - otra.x) <= TOLERANCIA) {
        x = otra.x
        ancho = Math.max(2, derecha - x)
      }
      if ((modo === 'ne' || modo === 'se') && Math.abs(x + ancho - otraDer) <= TOLERANCIA) {
        ancho = Math.max(2, otraDer - x)
      }
      if ((modo === 'nw' || modo === 'ne') && Math.abs(y - otra.y) <= TOLERANCIA) {
        y = otra.y
        alto = Math.max(1.5, abajo - y)
      }
      if ((modo === 'sw' || modo === 'se') && Math.abs(y + alto - otraAbajo) <= TOLERANCIA) {
        alto = Math.max(1.5, otraAbajo - y)
      }
    }
  }

  return {
    x: redondear2(Math.max(0, Math.min(100 - ancho, x))),
    y: redondear2(Math.max(0, Math.min(100 - alto, y))),
    ancho: redondear2(Math.min(100 - x, ancho)),
    alto: redondear2(Math.min(100 - y, alto)),
  }
}

function calcularRectanguloArrastrado(
  arrastre: ArrastreCaja,
  actual: { x: number; y: number }
): { x: number; y: number; ancho: number; alto: number } {
  const MIN_ANCHO = 2
  const MIN_ALTO = 1.5
  const { cajaInicial: c, inicioPuntero, modo } = arrastre
  const dx = actual.x - inicioPuntero.x
  const dy = actual.y - inicioPuntero.y

  if (modo === 'mover') {
    const x = Math.max(0, Math.min(100 - c.ancho, c.x + dx))
    const y = Math.max(0, Math.min(100 - c.alto, c.y + dy))
    return {
      x: redondear2(x),
      y: redondear2(y),
      ancho: redondear2(c.ancho),
      alto: redondear2(c.alto),
    }
  }

  let x = c.x
  let y = c.y
  let ancho = c.ancho
  let alto = c.alto
  const derecha = c.x + c.ancho
  const abajo = c.y + c.alto

  if (modo === 'se' || modo === 'ne') {
    ancho = Math.max(MIN_ANCHO, Math.min(100 - c.x, c.ancho + dx))
  }
  if (modo === 'sw' || modo === 'nw') {
    x = Math.max(0, Math.min(derecha - MIN_ANCHO, c.x + dx))
    ancho = derecha - x
  }
  if (modo === 'se' || modo === 'sw') {
    alto = Math.max(MIN_ALTO, Math.min(100 - c.y, c.alto + dy))
  }
  if (modo === 'ne' || modo === 'nw') {
    y = Math.max(0, Math.min(abajo - MIN_ALTO, c.y + dy))
    alto = abajo - y
  }

  return {
    x: redondear2(x),
    y: redondear2(y),
    ancho: redondear2(ancho),
    alto: redondear2(alto),
  }
}

export default function EditorZonasPedidoCarta({ hoja, zonas, productos = [], onCambiar, onGuardar, guardando, sugerenciasIniciales }: Props) {
  const superficieRef = useRef<HTMLDivElement | null>(null)
  const [dibujando, setDibujando] = useState<{ x: number; y: number } | null>(null)
  const [puntoActual, setPuntoActual] = useState<{ x: number; y: number } | null>(null)
  const [arrastreCaja, setArrastreCaja] = useState<ArrastreCaja | null>(null)
  const [cajaActivaId, setCajaActivaId] = useState<string | null>(null)
  const [preview, setPreview] = useState<ZonaPedidoCarta | null>(null)
  const [zonaEditandoId, setZonaEditandoId] = useState<string | null>(null)
  const [variantesAbiertaId, setVariantesAbiertaId] = useState<string | null>(null)
  const [sugerenciasOCR, setSugerenciasOCR] = useState<SugerenciaOCR[]>([])
  const [huboDeteccionSesion, setHuboDeteccionSesion] = useState(false)
  // Últimas zonas conocidas: el guardado usa esto y no el estado del render,
  // para no pisar un arrastre recién hecho (onCambiar puede asentarse después).
  const zonasRecientesRef = useRef<ZonaPedidoCarta[]>(zonas)
  useEffect(() => {
    zonasRecientesRef.current = zonas
  }, [zonas])

  useEffect(() => {
    if (sugerenciasIniciales && sugerenciasIniciales.length > 0) {
      setSugerenciasOCR(alinearCajasPorColumnas(sugerenciasIniciales))
      setHuboDeteccionSesion(true)
    }
    // Solo al abrir el editor para esta hoja
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoja.id])
  const [ocrEnCurso, setOcrEnCurso] = useState(false)
  const [iaEnCurso, setIaEnCurso] = useState(false)
  const [ocrError, setOcrError] = useState<string | null>(null)

  const productosPorId = useMemo(() => {
    const mapa = new Map<string, ProductoVinculadoCarta>()
    for (const p of productos) mapa.set(p.id, p)
    return mapa
  }, [productos])

  const buscarProductoCoincidente = (texto: string): ProductoVinculadoCarta | undefined => {
    if (normalizarComparacion(texto).length < 3) return undefined
    const mejor = buscarCandidatosVinculacion(texto, undefined, productos, 1)[0]
    if (!mejor || mejor.score < 50) return undefined
    if (
      esTextoComboCandidato(texto) &&
      normalizarComparacion(mejor.nombre) !== normalizarComparacion(texto)
    ) {
      return undefined
    }
    return productosPorId.get(mejor.productoId)
  }

  const punto = (evento: React.PointerEvent) => {
    const rect = superficieRef.current?.getBoundingClientRect()
    if (!rect) return null
    return {
      x: Math.max(0, Math.min(100, ((evento.clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((evento.clientY - rect.top) / rect.height) * 100)),
    }
  }

  const actualizarRectanguloCaja = (
    coleccion: ColeccionCaja,
    id: string,
    rect: { x: number; y: number; ancho: number; alto: number }
  ) => {
    if (coleccion === 'zona') {
      const nuevas = zonasRecientesRef.current.map((item) => (item.id === id ? { ...item, ...rect } : item))
      zonasRecientesRef.current = nuevas
      onCambiar(nuevas)
    } else if (coleccion === 'sugerencia') {
      setSugerenciasOCR((actuales) =>
        actuales.map((item) => (item.id === id ? { ...item, ...rect } : item))
      )
    } else if (coleccion === 'preview') {
      setPreview((actual) => (actual ? { ...actual, ...rect } : null))
    }
  }

  const iniciarArrastreCaja = (
    evento: React.PointerEvent,
    coleccion: ColeccionCaja,
    caja: { id: string; x: number; y: number; ancho: number; alto: number },
    modo: ModoArrastreCaja
  ) => {
    if (!evento.isPrimary || evento.button !== 0) return
    const inicio = punto(evento)
    if (!inicio) return
    evento.preventDefault()
    evento.stopPropagation()
    superficieRef.current?.setPointerCapture?.(evento.pointerId)
    setCajaActivaId(caja.id)
    setDibujando(null)
    setPuntoActual(null)
    setArrastreCaja({
      coleccion,
      id: caja.id,
      modo,
      inicioPuntero: inicio,
      cajaInicial: { x: caja.x, y: caja.y, ancho: caja.ancho, alto: caja.alto },
      seMovio: false,
    })
  }

  const iniciar = (evento: React.PointerEvent) => {
    if (!evento.isPrimary || evento.button !== 0) return
    const inicio = punto(evento)
    if (!inicio) return
    evento.preventDefault()
    evento.stopPropagation()
    evento.currentTarget.setPointerCapture?.(evento.pointerId)
    setCajaActivaId(null)
    setDibujando(inicio)
    setPuntoActual(inicio)
    setPreview(null)
  }

  const mover = (evento: React.PointerEvent) => {
    if (!evento.isPrimary) return
    if (arrastreCaja) {
      evento.preventDefault()
      evento.stopPropagation()
      const actual = punto(evento)
      if (!actual) return
      const distancia = Math.hypot(
        actual.x - arrastreCaja.inicioPuntero.x,
        actual.y - arrastreCaja.inicioPuntero.y
      )
      const seMovio = arrastreCaja.seMovio || distancia > 0.4
      if (seMovio) {
        const otrasCajas = [
          ...zonas.filter((z) => z.id !== arrastreCaja.id),
          ...sugerenciasOCR.filter((s) => s.id !== arrastreCaja.id),
        ]
        const rectBruto = calcularRectanguloArrastrado(arrastreCaja, actual)
        const nuevoRect = aplicarImanBordes(rectBruto, arrastreCaja.modo, otrasCajas)
        actualizarRectanguloCaja(arrastreCaja.coleccion, arrastreCaja.id, nuevoRect)
        if (!arrastreCaja.seMovio) {
          setArrastreCaja((prev) => (prev ? { ...prev, seMovio: true } : null))
        }
      }
      return
    }
    if (!dibujando) return
    evento.preventDefault()
    evento.stopPropagation()
    const actual = punto(evento)
    if (actual) setPuntoActual(actual)
  }

  const terminar = (evento: React.PointerEvent) => {
    if (!evento.isPrimary) return
    if (arrastreCaja) {
      evento.preventDefault()
      evento.stopPropagation()
      if (!arrastreCaja.seMovio && arrastreCaja.coleccion === 'zona') {
        setZonaEditandoId(arrastreCaja.id)
      }
      setArrastreCaja(null)
      return
    }
    if (!dibujando) return
    const fin = punto(evento)
    evento.preventDefault()
    evento.stopPropagation()
    setDibujando(null)
    setPuntoActual(null)
    if (!fin) return
    const x = Math.min(dibujando.x, fin.x)
    const y = Math.min(dibujando.y, fin.y)
    const ancho = Math.abs(fin.x - dibujando.x)
    const alto = Math.abs(fin.y - dibujando.y)
    if (ancho < 2 || alto < 2) return
    const nuevoPreview: ZonaPedidoCarta = {
      id: `zona-${Date.now()}`,
      nombre: 'Nuevo producto',
      x: redondear2(x),
      y: redondear2(y),
      ancho: redondear2(ancho),
      alto: redondear2(alto),
    }
    setPreview(nuevoPreview)
    setCajaActivaId(nuevoPreview.id)
  }

  const confirmarPreview = () => {
    if (!preview || !preview.nombre.trim()) return
    onCambiar([...zonas, { ...preview, nombre: preview.nombre.trim() }])
    setPreview(null)
  }

  const cambiarNombreZona = (zona: ZonaPedidoCarta, nombre: string) => {
    onCambiar(zonas.map((item) => (item.id === zona.id ? { ...item, nombre } : item)))
  }

  const prepararCanvasOCR = async (url: string): Promise<HTMLCanvasElement> => {
    const respuesta = await fetch(url, { mode: 'cors' })
    if (!respuesta.ok) {
      throw new Error(`No se pudo descargar la imagen (${respuesta.status})`)
    }
    const blob = await respuesta.blob()
    const bitmap = await createImageBitmap(blob)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('No se pudo inicializar el lienzo OCR')
      ctx.drawImage(bitmap, 0, 0)
      return canvas
    } finally {
      bitmap.close?.()
    }
  }

  const ejecutarOCR = async () => {
    setOcrEnCurso(true)
    setOcrError(null)
    setSugerenciasOCR([])
    let worker: any = null
    try {
      const urlOrigen = hoja.imagenFallbackUrl || hoja.imagenUrl
      const canvas = await prepararCanvasOCR(urlOrigen)
      const anchoImagen = canvas.width || hoja.ancho || 1
      const altoImagen = canvas.height || hoja.alto || 1

      const modulo = await import('tesseract.js')
      worker = await modulo.createWorker('spa', modulo.OEM.LSTM_ONLY, {
        workerPath: '/ocr/worker/worker.min.js',
        workerBlobURL: false,
        corePath: '/ocr/core',
        langPath: '/ocr/lang',
        logger: () => undefined,
      })
      await worker.setParameters({
        tessedit_pageseg_mode: modulo.PSM.SPARSE_TEXT,
      })

      const resultado = await worker.recognize(canvas, {}, { blocks: true })
      const bloques = Array.isArray(resultado?.data?.blocks) ? resultado.data.blocks : []
      const nuevasSugerencias: SugerenciaOCR[] = []
      let indice = 0

      for (const bloque of bloques) {
        for (const parrafo of bloque.paragraphs || []) {
          for (const linea of parrafo.lines || []) {
            const textoBruto = String(linea.text || '').trim().replace(/\s+/g, ' ')
            const texto = textoBruto
              .replace(/\.{2,}.*$/, '')
              .replace(/\$\s*[\d.,]+.*$/, '')
              .trim()
            const confianza = Math.round(Number(linea.confidence || 0))
            const caja = linea.bbox
            if (!texto || texto.length < 3 || confianza < 40 || !caja) continue
            if (/^[\d$.,\s/-]+$/.test(texto)) continue

            const x = Math.max(0, Math.min(99, (caja.x0 / anchoImagen) * 100))
            const y = Math.max(0, Math.min(99, (caja.y0 / altoImagen) * 100))
            const ancho = Math.min(100 - x, ((caja.x1 - caja.x0) / anchoImagen) * 100)
            const alto = Math.min(100 - y, ((caja.y1 - caja.y0) / altoImagen) * 100)
            if (ancho < 1 || alto < 1 || ancho > 85 || alto > 50) continue

            nuevasSugerencias.push({
              id: `ocr-${Date.now()}-${indice++}`,
              nombre: texto.slice(0, 80),
              x,
              y,
              ancho,
              alto,
              confianza,
            })
          }
        }
      }

      if (nuevasSugerencias.length === 0) {
        setOcrError('No se detectó texto claro en esta hoja. Podés dibujar las zonas manualmente.')
      }
      if (nuevasSugerencias.length > 0) setHuboDeteccionSesion(true)
      setSugerenciasOCR(nuevasSugerencias)
    } catch (error) {
      console.error('[Carta OCR] Error:', error)
      setOcrError('No se pudo analizar esta imagen. Revisá que la hoja sea accesible y probá de nuevo.')
    } finally {
      await worker?.terminate?.().catch(() => undefined)
      setOcrEnCurso(false)
    }
  }

  const ejecutarDeteccionIA = async () => {
    setIaEnCurso(true)
    setOcrError(null)
    setSugerenciasOCR([])
    try {
      const urlOrigen = hoja.imagenFallbackUrl || hoja.imagenUrl
      const res = await fetch('/api/admin/carta/detectar-ia', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imagenUrl: urlOrigen }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo analizar la carta con IA.')
      }
      const lista = Array.isArray(data?.sugerencias)
        ? alinearCajasPorColumnas(data.sugerencias as SugerenciaOCR[])
        : []
      if (lista.length === 0) {
        setOcrError('La IA no encontró platos pedibles en esta hoja. Podés probar OCR o dibujarlos manualmente.')
      }
      if (lista.length > 0) setHuboDeteccionSesion(true)
      setSugerenciasOCR(lista)
    } catch (error: any) {
      console.error('[Carta IA] Error:', error)
      setOcrError(error?.message || 'No se pudo analizar con IA. Probá de nuevo o usá OCR local.')
    } finally {
      setIaEnCurso(false)
    }
  }

  const cambiarProductoZona = (zona: ZonaPedidoCarta, productoId: string) => {
    const prod = productoId ? productosPorId.get(productoId) : undefined
    onCambiar(
      zonas.map((item) => {
        if (item.id !== zona.id) return item
        const { productoId: _prev, ...resto } = item
        if (!prod) return resto
        return {
          ...resto,
          productoId: prod.id,
          nombre: item.nombre === 'Nuevo producto' || !item.nombre.trim() ? prod.nombre : item.nombre,
        }
      })
    )
  }

  const convertirSugerenciaAZona = (sugerencia: SugerenciaOCR): ZonaPedidoCarta => {
    const { origen: _origen, ...zona } = sugerencia
    if (zona.opciones && zona.opciones.length > 0) {
      return {
        ...zona,
        opciones: zona.opciones.map((op) => {
          if (op.productoId && productosPorId.has(op.productoId)) return op
          const coincidenteOp = buscarProductoCoincidente(op.nombrePedido || `${op.etiqueta} ${zona.nombre}`)
          return coincidenteOp ? { ...op, productoId: coincidenteOp.id } : op
        }),
      }
    }
    if (zona.productoId && productosPorId.has(zona.productoId)) {
      return zona
    }
    const coincidente = buscarProductoCoincidente(zona.nombre)
    return coincidente ? { ...zona, productoId: coincidente.id } : zona
  }

  const actualizarZonaPorId = (zonaId: string, actualizador: (z: ZonaPedidoCarta) => ZonaPedidoCarta) => {
    onCambiar(zonas.map((z) => (z.id === zonaId ? actualizador(z) : z)))
  }

  const aplicarPresetVariantes = (zona: ZonaPedidoCarta, presetId: string) => {
    const preset = PRESETS_VARIANTES.find((p) => p.id === presetId)
    if (!preset) return
    const ahora = Date.now()
    const opciones: OpcionZonaCarta[] = preset.etiquetas.map((etiqueta, idx) => {
      const nombrePedido = preset.armarNombre(etiqueta, zona.nombre)
      const match = buscarProductoCoincidente(nombrePedido)
      const recargoPrecio = preset.recargoPorEtiqueta?.(etiqueta) || 0
      return {
        id: `op-${ahora}-${idx}`,
        etiqueta,
        nombrePedido,
        ...(match ? { productoId: match.id } : {}),
        ...(recargoPrecio > 0 ? { recargoPrecio } : {}),
      }
    })
    actualizarZonaPorId(zona.id, (z) => {
      const { productoId: _directo, ...resto } = z
      return {
        ...resto,
        preguntaOpciones: preset.pregunta,
        opciones,
      }
    })
    setVariantesAbiertaId(zona.id)
  }

  const agregarOpcionPersonalizada = (zona: ZonaPedidoCarta) => {
    const actuales = zona.opciones || []
    if (actuales.length >= 6) return
    const nueva: OpcionZonaCarta = {
      id: `op-${Date.now()}-${actuales.length}`,
      etiqueta: `Opción ${actuales.length + 1}`,
      nombrePedido: `${zona.nombre} (${actuales.length + 1})`,
    }
    actualizarZonaPorId(zona.id, (z) => ({
      ...z,
      preguntaOpciones: z.preguntaOpciones || '¿Cómo lo preferís?',
      opciones: [...actuales, nueva],
    }))
    setVariantesAbiertaId(zona.id)
  }

  const actualizarOpcion = (
    zonaId: string,
    opcionId: string,
    parcial: Partial<OpcionZonaCarta> & { limpiarProducto?: boolean }
  ) => {
    actualizarZonaPorId(zonaId, (z) => ({
      ...z,
      opciones: (z.opciones || []).map((op) => {
        if (op.id !== opcionId) return op
        const { limpiarProducto, ...campos } = parcial
        const siguiente = { ...op, ...campos }
        if (limpiarProducto) {
          delete siguiente.productoId
        }
        return siguiente
      }),
    }))
  }

  const eliminarOpcion = (zonaId: string, opcionId: string) => {
    actualizarZonaPorId(zonaId, (z) => {
      const restantes = (z.opciones || []).filter((op) => op.id !== opcionId)
      if (restantes.length === 0) {
        const { opciones: _o, preguntaOpciones: _p, ...resto } = z
        return resto
      }
      return { ...z, opciones: restantes }
    })
  }

  const quitarTodasVariantes = (zonaId: string) => {
    actualizarZonaPorId(zonaId, (z) => {
      const { opciones: _o, preguntaOpciones: _p, ...resto } = z
      return resto
    })
    if (variantesAbiertaId === zonaId) setVariantesAbiertaId(null)
  }

  const agregarSugerenciaOCR = (sugerencia: SugerenciaOCR) => {
    onCambiar([...zonas, convertirSugerenciaAZona(sugerencia)])
    setSugerenciasOCR((actuales) => actuales.filter((actual) => actual.id !== sugerencia.id))
  }

  const agregarTodasSugerencias = () => {
    if (sugerenciasOCR.length === 0) return
    const nuevas = sugerenciasOCR.map(convertirSugerenciaAZona)
    onCambiar([...zonas, ...nuevas].slice(0, 40))
    setSugerenciasOCR([])
  }

  const esModoIA = sugerenciasOCR.some((s) => s.origen === 'ia')

  const manejarGuardar = () => {
    let zonasFinales = [...zonasRecientesRef.current]
    let origenExplicito: OrigenZonasCarta | undefined = hoja.zonasOrigen
    if (preview && preview.nombre.trim()) {
      zonasFinales.push({ ...preview, nombre: preview.nombre.trim() })
      setPreview(null)
    }
    if (esModoIA && sugerenciasOCR.length > 0) {
      const nuevasIA = sugerenciasOCR.map(convertirSugerenciaAZona)
      zonasFinales = [...zonasFinales, ...nuevasIA].slice(0, 40)
      setSugerenciasOCR([])
      origenExplicito = 'ia'
    }
    const origenFinal = inferirOrigenZonas(zonasFinales, origenExplicito)
    onCambiar(zonasFinales)
    onGuardar(zonasFinales, origenFinal)
  }

  const alinearTodasLasCajas = () => {
    if (zonas.length >= 2) {
      onCambiar(alinearCajasPorColumnas(zonas))
    }
    if (sugerenciasOCR.length >= 2) {
      setSugerenciasOCR((actuales) => alinearCajasPorColumnas(actuales))
    }
  }

  const totalAlGuardar =
    zonas.length +
    (preview && preview.nombre.trim() ? 1 : 0) +
    (esModoIA ? sugerenciasOCR.length : 0)

  // Auditoria de cobertura de la sesion: detectados (IA/OCR) ya cubiertos vs. pendientes
  const sugerenciasCubiertas = sugerenciasOCR.filter((sugerencia) => {
    const centroX = sugerencia.x + sugerencia.ancho / 2
    const centroY = sugerencia.y + sugerencia.alto / 2
    return zonas.some(
      (zona) =>
        centroX >= zona.x &&
        centroX <= zona.x + zona.ancho &&
        centroY >= zona.y &&
        centroY <= zona.y + zona.alto
    )
  })
  const sugerenciasPendientes = sugerenciasOCR.filter(
    (sugerencia) => !sugerenciasCubiertas.includes(sugerencia)
  )
  const hayDeteccionSesion = huboDeteccionSesion || sugerenciasOCR.length > 0
  const totalDetectadosSesion = zonas.length + sugerenciasPendientes.length
  const coberturaSesionPct =
    totalDetectadosSesion > 0 ? Math.round((zonas.length / totalDetectadosSesion) * 100) : 0
  const zonasSinVincularEditor = zonas.filter(
    (zona) => !zona.productoId && !zona.opciones?.some((op) => Boolean(op.productoId))
  )

  return (
    <div className="mt-3 space-y-3 rounded-2xl border border-sky-200 bg-sky-50/70 p-3 dark:border-sky-900/60 dark:bg-sky-950/20">
      <div>
        <p className="text-xs font-black text-sky-900 dark:text-sky-200">Zonas para pedir</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-sky-700 dark:text-sky-300">Dibujá un rectángulo sobre cada producto o usá <strong>Detectar con IA</strong>. Podés <strong>arrastrar cualquier caja para moverla</strong> o tirar de sus esquinas para corregir el tamaño.</p>
      </div>
      <div
        className={`rounded-xl border p-2.5 space-y-1.5 ${
          sugerenciasPendientes.length > 0
            ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30'
            : 'border-sky-200 bg-white/70 dark:border-sky-900 dark:bg-slate-900/40'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold text-sky-900 dark:text-sky-200">
          <span>Cobertura de la hoja</span>
          <span className="tabular-nums">
            {hayDeteccionSesion
              ? `${coberturaSesionPct}% (${zonas.length}/${totalDetectadosSesion} detectados)`
              : `${zonas.length} marcados`}
          </span>
        </div>
        {hayDeteccionSesion ? (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-sky-100 dark:bg-sky-950">
            <div
              className={`h-full rounded-full transition-all ${
                sugerenciasPendientes.length > 0 ? 'bg-amber-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${coberturaSesionPct}%` }}
            />
          </div>
        ) : (
          <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
            Sin auditar: corré <strong>Detectar con IA</strong> u <strong>OCR</strong> para ver qué
            platos detectó y cuáles quedan sin zona.
          </p>
        )}
        {sugerenciasPendientes.length > 0 && (
          <p className="flex items-start gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
            <AlertTriangle size={12} className="mt-0.5 shrink-0" />
            <span>
              Quedan <strong>{sugerenciasPendientes.length}</strong> detectados sin marcar:{' '}
              {sugerenciasPendientes.slice(0, 4).map((s) => s.nombre).join(', ')}
              {sugerenciasPendientes.length > 4 ? ` y ${sugerenciasPendientes.length - 4} más` : ''}.
              Agregalos desde las cajas o con «Agregar todas».
            </span>
          </p>
        )}
        {sugerenciasCubiertas.length > 0 && (
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            <Check size={12} className="shrink-0" />
            {sugerenciasCubiertas.length}{' '}
            {sugerenciasCubiertas.length === 1 ? 'detectado ya está cubierto' : 'detectados ya están cubiertos'}{' '}
            por una zona (solapan).
          </p>
        )}
        {zonasSinVincularEditor.length > 0 && (
          <p className="flex items-start gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
            <AlertTriangle size={12} className="mt-0.5 shrink-0" />
            <span>
              <strong>{zonasSinVincularEditor.length}</strong>{' '}
              {zonasSinVincularEditor.length === 1 ? 'zona sin' : 'zonas sin'} producto vinculado
              (se pide por nombre, sin precio en vivo):{' '}
              {zonasSinVincularEditor.slice(0, 3).map((z) => z.nombre).join(', ')}
              {zonasSinVincularEditor.length > 3 ? ` y ${zonasSinVincularEditor.length - 3} más` : ''}.
            </span>
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void ejecutarDeteccionIA()}
          disabled={iaEnCurso || ocrEnCurso}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 px-3 py-2 text-xs font-extrabold text-white shadow-sm disabled:opacity-50 cursor-pointer"
        >
          {iaEnCurso ? <Loader2 size={14} className="animate-spin" /> : <ScanSearch size={14} />}
          {iaEnCurso ? 'Analizando con IA...' : 'Detectar con IA'}
        </button>
        <button
          type="button"
          onClick={() => void ejecutarOCR()}
          disabled={ocrEnCurso || iaEnCurso}
          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 px-3 py-2 text-xs font-extrabold text-white disabled:opacity-50 cursor-pointer"
        >
          {ocrEnCurso ? <Loader2 size={14} className="animate-spin" /> : <ScanSearch size={14} />}
          {ocrEnCurso ? 'Analizando hoja...' : 'Probar OCR'}
        </button>
        {(zonas.length >= 2 || sugerenciasOCR.length >= 2) && (
          <button
            type="button"
            onClick={alinearTodasLasCajas}
            title="Unifica bordes izquierdo/derecho por columna y elimina superposiciones"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-sky-100 dark:bg-slate-900 dark:hover:bg-slate-800 border border-sky-200 dark:border-sky-800 px-3 py-2 text-xs font-extrabold text-sky-700 dark:text-sky-300 cursor-pointer"
          >
            <AlignStartVertical size={14} />
            <span>Alinear cajas</span>
          </button>
        )}
        {sugerenciasOCR.length > 0 && (
          <span className={`text-[11px] font-semibold ${esModoIA ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
            {sugerenciasOCR.length} {esModoIA ? 'platos detectados por IA' : 'sugerencias encontradas'}
          </span>
        )}
        {ocrError && <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">{ocrError}</span>}
      </div>
      <div
        ref={superficieRef}
        className="relative mx-auto w-full max-w-sm touch-none select-none overflow-hidden rounded-xl border border-sky-300 bg-white shadow-sm"
        onPointerDown={iniciar}
        onPointerMove={mover}
        onPointerUp={terminar}
        onPointerCancel={(evento) => {
          if (!evento.isPrimary) return
          if (arrastreCaja?.seMovio) {
            actualizarRectanguloCaja(arrastreCaja.coleccion, arrastreCaja.id, arrastreCaja.cajaInicial)
          }
          setDibujando(null)
          setPuntoActual(null)
          setArrastreCaja(null)
        }}
        onDragStart={(evento) => evento.preventDefault()}
      >
        <img src={hoja.imagenUrl} alt="Hoja para marcar zonas" className="block h-auto w-full pointer-events-none" draggable={false} onDragStart={(evento) => evento.preventDefault()} />

        {/* Zonas guardadas / agregadas (movibles y redimensionables) */}
        {zonas.map((zona) => {
          const activa = cajaActivaId === zona.id || arrastreCaja?.id === zona.id
          const arrastrandoEsta = arrastreCaja?.id === zona.id
          return (
            <div
              key={zona.id}
              role="button"
              tabIndex={0}
              onPointerDown={(evento) => iniciarArrastreCaja(evento, 'zona', zona, 'mover')}
              onClick={(evento) => evento.stopPropagation()}
              onKeyDown={(evento) => {
                if (evento.key === 'Enter' || evento.key === ' ') {
                  evento.preventDefault()
                  setZonaEditandoId(zona.id)
                }
              }}
              className={`group absolute border-2 bg-sky-400/20 text-left transition-shadow ${
                arrastrandoEsta
                  ? 'z-30 cursor-grabbing border-sky-600 ring-2 ring-sky-400/70'
                  : activa
                    ? 'z-20 cursor-grab border-sky-600 ring-2 ring-sky-300/60'
                    : 'z-10 cursor-grab border-sky-500 hover:border-sky-600'
              }`}
              style={{ left: zona.x + '%', top: zona.y + '%', width: zona.ancho + '%', height: zona.alto + '%' }}
              aria-label={`Mover o editar zona ${zona.nombre}`}
            >
              <span className="pointer-events-none absolute -top-5 left-0 max-w-[180px] truncate whitespace-nowrap rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                {zona.nombre}
              </span>
              {ESQUINAS_REDIMENSION.map((esq) => (
                <span
                  key={esq.modo}
                  role="button"
                  aria-label={esq.label}
                  onPointerDown={(evento) => iniciarArrastreCaja(evento, 'zona', zona, esq.modo)}
                  className={`absolute ${esq.posClase} ${esq.cursorClase} h-3 w-3 rounded-full border-2 border-white bg-sky-600 shadow-sm transition-opacity ${
                    activa ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                />
              ))}
            </div>
          )
        })}

        {/* Sugerencias pendientes de IA / OCR (movibles y redimensionables antes de guardar) */}
        {sugerenciasOCR.map((sugerencia) => {
          const esIA = sugerencia.origen === 'ia'
          const activa = cajaActivaId === sugerencia.id || arrastreCaja?.id === sugerencia.id
          const arrastrandoEsta = arrastreCaja?.id === sugerencia.id
          return (
            <div
              key={sugerencia.id}
              role="button"
              tabIndex={0}
              onPointerDown={(evento) => iniciarArrastreCaja(evento, 'sugerencia', sugerencia, 'mover')}
              onClick={(evento) => evento.stopPropagation()}
              className={`group absolute border-2 border-dashed transition-shadow ${
                esIA
                  ? 'border-emerald-500 bg-emerald-400/20'
                  : 'border-amber-500 bg-amber-400/15'
              } ${
                arrastrandoEsta
                  ? 'z-30 cursor-grabbing ring-2 ring-emerald-400/80'
                  : activa
                    ? 'z-20 cursor-grab ring-2 ring-white/80'
                    : 'z-10 cursor-grab'
              }`}
              style={{ left: sugerencia.x + '%', top: sugerencia.y + '%', width: sugerencia.ancho + '%', height: sugerencia.alto + '%' }}
              aria-label={`Mover sugerencia ${sugerencia.nombre}`}
            >
              <span
                className={`pointer-events-none absolute -top-5 left-0 max-w-[180px] truncate whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold text-white shadow-xs ${
                  esIA ? 'bg-emerald-600' : 'bg-amber-500'
                }`}
              >
                {esIA ? `IA: ${sugerencia.nombre}` : `OCR ${sugerencia.confianza}%: ${sugerencia.nombre}`}
              </span>
              {ESQUINAS_REDIMENSION.map((esq) => (
                <span
                  key={esq.modo}
                  role="button"
                  aria-label={esq.label}
                  onPointerDown={(evento) => iniciarArrastreCaja(evento, 'sugerencia', sugerencia, esq.modo)}
                  className={`absolute ${esq.posClase} ${esq.cursorClase} h-3 w-3 rounded-full border-2 border-white shadow-sm transition-opacity ${
                    esIA ? 'bg-emerald-600' : 'bg-amber-500'
                  } ${activa ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                />
              ))}
            </div>
          )
        })}

        {dibujando && puntoActual && (
          <div
            className="pointer-events-none absolute z-30 border-2 border-dashed border-emerald-500 bg-emerald-400/20"
            style={{
              left: Math.min(dibujando.x, puntoActual.x) + '%',
              top: Math.min(dibujando.y, puntoActual.y) + '%',
              width: Math.abs(puntoActual.x - dibujando.x) + '%',
              height: Math.abs(puntoActual.y - dibujando.y) + '%',
            }}
          />
        )}

        {/* Preview manual recién dibujado (también movible y redimensionable) */}
        {preview && (
          <div
            role="button"
            tabIndex={0}
            onPointerDown={(evento) => iniciarArrastreCaja(evento, 'preview', preview, 'mover')}
            onClick={(evento) => evento.stopPropagation()}
            className={`group absolute z-20 border-2 border-emerald-500 bg-emerald-400/25 ${
              arrastreCaja?.coleccion === 'preview' ? 'cursor-grabbing z-30 ring-2 ring-emerald-400' : 'cursor-grab'
            }`}
            style={{ left: preview.x + '%', top: preview.y + '%', width: preview.ancho + '%', height: preview.alto + '%' }}
            aria-label="Mover nueva zona"
          >
            {ESQUINAS_REDIMENSION.map((esq) => (
              <span
                key={esq.modo}
                role="button"
                aria-label={esq.label}
                onPointerDown={(evento) => iniciarArrastreCaja(evento, 'preview', preview, esq.modo)}
                className={`absolute ${esq.posClase} ${esq.cursorClase} h-3 w-3 rounded-full border-2 border-white bg-emerald-600 shadow-sm`}
              />
            ))}
          </div>
        )}
      </div>
      {preview && (
        <div className="space-y-2 rounded-xl border border-emerald-200 bg-white p-2.5 dark:border-emerald-900/50 dark:bg-slate-950">
          <div className="flex items-center gap-2">
            <input autoFocus value={preview.nombre} onChange={(e) => setPreview({ ...preview, nombre: e.target.value })} onPointerDown={(e) => e.stopPropagation()} className="min-w-0 flex-1 rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs font-semibold outline-none dark:border-sky-800 dark:bg-slate-900 dark:text-white" placeholder="Nombre del producto" />
            <button type="button" onClick={confirmarPreview} className="rounded-xl bg-emerald-600 p-2 text-white" aria-label="Confirmar zona"><Check size={15} /></button>
            <button type="button" onClick={() => setPreview(null)} className="rounded-xl bg-slate-200 p-2 text-slate-600" aria-label="Cancelar zona"><X size={15} /></button>
          </div>
          {productos.length > 0 && (
            <div className="flex items-center gap-2">
              <Link2 size={13} className="shrink-0 text-emerald-600" />
              <select
                value={preview.productoId || ''}
                onChange={(e) => {
                  const id = e.target.value
                  const prod = id ? productosPorId.get(id) : undefined
                  setPreview((actual) => {
                    if (!actual) return actual
                    const { productoId: _prev, ...resto } = actual
                    if (!prod) return resto
                    return {
                      ...resto,
                      productoId: prod.id,
                      nombre: actual.nombre === 'Nuevo producto' || !actual.nombre.trim() ? prod.nombre : actual.nombre,
                    }
                  })
                }}
                onPointerDown={(e) => e.stopPropagation()}
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="">Sin vincular a catálogo (texto libre)</option>
                {productos.map((prod) => (
                  <option key={prod.id} value={prod.id}>
                    {prod.nombre} — {formatearPrecioARS(prod.precio)}{prod.sinStock ? ' (Sin stock)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}
      {sugerenciasOCR.length > 0 && (
        <div className={`space-y-2 rounded-xl border p-2.5 ${
          esModoIA
            ? 'border-emerald-200 bg-emerald-50/80 dark:border-emerald-900/60 dark:bg-emerald-950/20'
            : 'border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/20'
        }`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className={`text-[11px] font-black ${
              esModoIA ? 'text-emerald-900 dark:text-emerald-200' : 'text-amber-800 dark:text-amber-200'
            }`}>
              {esModoIA ? 'Platos detectados por IA' : 'Sugerencias del OCR'}
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={agregarTodasSugerencias}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[10px] font-extrabold text-white cursor-pointer"
              >
                <CheckCheck size={12} /> Agregar todas ({sugerenciasOCR.length})
              </button>
              <button
                type="button"
                onClick={() => setSugerenciasOCR([])}
                className="rounded-lg bg-white/80 hover:bg-white px-2 py-1 text-[10px] font-bold text-slate-600 dark:bg-slate-900 dark:text-slate-300 cursor-pointer"
              >
                Descartar
              </button>
            </div>
          </div>
          {sugerenciasOCR.map((sugerencia) => {
            const prodVinculado = sugerencia.productoId
              ? productosPorId.get(sugerencia.productoId)
              : buscarProductoCoincidente(sugerencia.nombre)
            return (
              <div key={sugerencia.id} className="flex items-center gap-2 rounded-lg bg-white px-2 py-1.5 dark:bg-slate-950">
                {prodVinculado?.imagenUrl && (
                  <img src={prodVinculado.imagenUrl} alt={prodVinculado.nombre} className="h-6 w-6 shrink-0 rounded object-cover border border-slate-200 dark:border-slate-800" />
                )}
                <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {sugerencia.nombre}
                  {sugerencia.origen !== 'ia' && (
                    <span className="ml-1 text-[10px] text-amber-600">({sugerencia.confianza}%)</span>
                  )}
                  {sugerencia.opciones && sugerencia.opciones.length > 0 ? (
                    <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-700 dark:bg-violet-900/40 dark:text-violet-300">
                      <GitBranch size={10} /> {sugerencia.opciones.map((o) => o.etiqueta).join(' / ')}
                    </span>
                  ) : prodVinculado ? (
                    <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                      <Link2 size={10} /> {prodVinculado.nombre} · {formatearPrecioARS(prodVinculado.precio)}
                    </span>
                  ) : (
                    sugerencia.precioDetectado && (
                      <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {formatearPrecioARS(sugerencia.precioDetectado)}
                      </span>
                    )
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => agregarSugerenciaOCR(sugerencia)}
                  className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold text-white cursor-pointer ${
                    sugerencia.origen === 'ia' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-amber-500 hover:bg-amber-600'
                  }`}
                >
                  Agregar
                </button>
              </div>
            )
          })}
        </div>
      )}
      {zonas.length > 0 && (
        <div className="space-y-1.5">
          {zonas.map((zona) => {
            const prodVinculado = zona.productoId ? productosPorId.get(zona.productoId) : undefined
            const tieneVariantes = (zona.opciones?.length ?? 0) > 0
            const variantesAbiertas = variantesAbiertaId === zona.id
            return (
              <div key={zona.id} className="space-y-1.5 rounded-xl bg-white px-2.5 py-2 dark:bg-slate-950">
                <div className="flex items-center gap-2">
                  {!tieneVariantes && prodVinculado?.imagenUrl && (
                    <img src={prodVinculado.imagenUrl} alt={prodVinculado.nombre} className="h-7 w-7 shrink-0 rounded-lg object-cover border border-slate-200 dark:border-slate-800" />
                  )}
                  {zonaEditandoId === zona.id ? (
                    <input autoFocus value={zona.nombre} onChange={(e) => cambiarNombreZona(zona, e.target.value)} onBlur={() => setZonaEditandoId(null)} className="min-w-0 flex-1 rounded-lg border border-sky-200 bg-transparent px-2 py-1 text-xs font-semibold text-slate-700 outline-none dark:border-sky-800 dark:text-slate-200" />
                  ) : (
                    <button type="button" onClick={() => setZonaEditandoId(zona.id)} className="min-w-0 flex-1 truncate text-left text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {zona.nombre}
                    </button>
                  )}
                  {tieneVariantes ? (
                    <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-extrabold text-violet-700 dark:bg-violet-900/40 dark:text-violet-300">
                      <GitBranch size={10} />
                      {zona.opciones!.map((o) => o.etiqueta).join(' / ')}
                    </span>
                  ) : (
                    prodVinculado && (
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${prodVinculado.sinStock ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'}`}>
                        {formatearPrecioARS(prodVinculado.precio)}{prodVinculado.sinStock ? ' · Sin stock' : ''}
                      </span>
                    )
                  )}
                  <button
                    type="button"
                    onClick={() => setVariantesAbiertaId(variantesAbiertas ? null : zona.id)}
                    title="Configurar variantes (ej: Lomo / Milanesa)"
                    className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold transition-colors cursor-pointer ${
                      variantesAbiertas || tieneVariantes
                        ? 'bg-violet-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-violet-100 hover:text-violet-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    <GitBranch size={11} />
                    <span>{tieneVariantes ? 'Variantes' : '+ Variantes'}</span>
                  </button>
                  <button type="button" onClick={() => onCambiar(zonas.filter((item) => item.id !== zona.id))} className="rounded-lg p-1 text-rose-500 cursor-pointer" aria-label={`Eliminar zona ${zona.nombre}`}><Trash2 size={14} /></button>
                </div>

                {!tieneVariantes && productos.length > 0 && (
                  <div className="flex items-center gap-1.5 pl-0.5">
                    <Link2 size={12} className={`shrink-0 ${prodVinculado ? 'text-emerald-600' : 'text-slate-400'}`} />
                    <select
                      value={zona.productoId || ''}
                      onChange={(e) => cambiarProductoZona(zona, e.target.value)}
                      className="min-w-0 flex-1 rounded-lg border border-slate-200/80 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                    >
                      <option value="">Sin vincular a Chefsy (solo nombre)</option>
                      {productos.map((prod) => (
                        <option key={prod.id} value={prod.id}>
                          {prod.nombre} — {formatearPrecioARS(prod.precio)}{prod.sinStock ? ' (Sin stock)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {variantesAbiertas && (
                  <div className="space-y-2 rounded-xl border border-violet-200/90 bg-violet-50/60 p-2.5 dark:border-violet-900/60 dark:bg-violet-950/20">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-extrabold uppercase tracking-wide text-violet-700 dark:text-violet-300">
                        Atajos rápidos:
                      </span>
                      {PRESETS_VARIANTES.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => aplicarPresetVariantes(zona, preset.id)}
                          className="rounded-lg bg-white hover:bg-violet-600 hover:text-white border border-violet-200 px-2 py-0.5 text-[10px] font-bold text-violet-700 transition-colors cursor-pointer dark:bg-slate-900 dark:border-violet-800 dark:text-violet-300"
                        >
                          {preset.titulo}
                        </button>
                      ))}
                    </div>

                    {tieneVariantes && (
                      <>
                        <input
                          type="text"
                          value={zona.preguntaOpciones || ''}
                          onChange={(e) =>
                            actualizarZonaPorId(zona.id, (z) => ({
                              ...z,
                              preguntaOpciones: e.target.value,
                            }))
                          }
                          maxLength={60}
                          placeholder="Pregunta al cliente (ej: ¿Lomo o Milanesa?)"
                          className="w-full rounded-lg border border-violet-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 outline-none dark:border-violet-800 dark:bg-slate-900 dark:text-slate-200"
                        />

                        <div className="space-y-1.5">
                          {(zona.opciones || []).map((op) => {
                            const opProd = op.productoId ? productosPorId.get(op.productoId) : undefined
                            return (
                              <div key={op.id} className="space-y-1 rounded-lg bg-white p-2 border border-violet-100 dark:bg-slate-900 dark:border-violet-900/50">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={op.etiqueta}
                                    onChange={(e) =>
                                      actualizarOpcion(zona.id, op.id, { etiqueta: e.target.value })
                                    }
                                    maxLength={40}
                                    placeholder="Botón (ej: Lomo)"
                                    className="w-28 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-800 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                  />
                                  <input
                                    type="text"
                                    value={op.nombrePedido || ''}
                                    onChange={(e) =>
                                      actualizarOpcion(zona.id, op.id, { nombrePedido: e.target.value })
                                    }
                                    maxLength={80}
                                    placeholder="Nombre en pedido (ej: Lomo Completo)"
                                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => eliminarOpcion(zona.id, op.id)}
                                    aria-label={`Quitar opción ${op.etiqueta}`}
                                    className="p-1 text-rose-500 hover:bg-rose-50 rounded-md cursor-pointer"
                                  >
                                    <X size={13} />
                                  </button>
                                </div>
                                {productos.length > 0 && (
                                  <div className="flex items-center gap-1.5">
                                    <Link2 size={11} className={`shrink-0 ${opProd ? 'text-emerald-600' : 'text-slate-400'}`} />
                                    <select
                                      value={op.productoId || ''}
                                      onChange={(e) => {
                                        const id = e.target.value
                                        const prod = id ? productosPorId.get(id) : undefined
                                        if (!prod) {
                                          actualizarOpcion(zona.id, op.id, { limpiarProducto: true })
                                        } else {
                                          actualizarOpcion(zona.id, op.id, {
                                            productoId: prod.id,
                                            nombrePedido: op.nombrePedido?.trim() ? op.nombrePedido : prod.nombre,
                                          })
                                        }
                                      }}
                                      className="min-w-0 flex-1 rounded-md border border-slate-200/80 bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-600 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                                    >
                                      <option value="">Sin vincular a Chefsy</option>
                                      {productos.map((prod) => (
                                        <option key={prod.id} value={prod.id}>
                                          {prod.nombre} — {formatearPrecioARS(prod.precio)}{prod.sinStock ? ' (Sin stock)' : ''}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                )}
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">+ $</span>
                                  <input
                                    type="number"
                                    inputMode="numeric"
                                    min={0}
                                    value={op.recargoPrecio ? String(op.recargoPrecio) : ''}
                                    onChange={(e) => {
                                      const valor = Math.round(Number(e.target.value))
                                      actualizarOpcion(zona.id, op.id, {
                                        recargoPrecio: Number.isFinite(valor) && valor > 0 ? valor : undefined,
                                      })
                                    }}
                                    placeholder="Recargo (ej: 3000 medallón)"
                                    aria-label={`Recargo de precio para ${op.etiqueta}`}
                                    className="w-36 rounded-md border border-slate-200/80 bg-slate-50 px-2 py-1 text-[10px] font-medium text-slate-600 outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                                  />
                                  <span className="text-[10px] text-slate-400">sobre el precio base</span>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => agregarOpcionPersonalizada(zona)}
                        disabled={(zona.opciones?.length ?? 0) >= 6}
                        className="inline-flex items-center gap-1 rounded-lg bg-violet-600 hover:bg-violet-700 px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer disabled:opacity-40"
                      >
                        <Plus size={11} /> Agregar opción
                      </button>
                      {tieneVariantes && (
                        <button
                          type="button"
                          onClick={() => quitarTodasVariantes(zona.id)}
                          className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          Quitar variantes
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
      <button
        type="button"
        onClick={manejarGuardar}
        disabled={guardando}
        className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 px-3.5 py-2 text-xs font-extrabold text-white disabled:opacity-50 cursor-pointer"
      >
        <Check size={13} />
        {totalAlGuardar > 0
          ? `Guardar ${totalAlGuardar} ${totalAlGuardar === 1 ? 'zona' : 'zonas'}`
          : 'Guardar zonas'}
      </button>
    </div>
  )
}
