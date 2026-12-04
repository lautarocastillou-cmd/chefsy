'use client'

import React, { useRef, useState } from 'react'
import { Check, ScanSearch, Trash2, X } from 'lucide-react'
import type { HojaCarta, ZonaPedidoCarta } from '@/lib/carta-digital'

interface SugerenciaOCR extends ZonaPedidoCarta { confianza: number }

interface Props {
  hoja: HojaCarta
  zonas: ZonaPedidoCarta[]
  onCambiar: (zonas: ZonaPedidoCarta[]) => void
  onGuardar: () => void
  guardando: boolean
}

export default function EditorZonasPedidoCarta({ hoja, zonas, onCambiar, onGuardar, guardando }: Props) {
  const superficieRef = useRef<HTMLDivElement | null>(null)
  const [dibujando, setDibujando] = useState<{ x: number; y: number } | null>(null)
  const [puntoActual, setPuntoActual] = useState<{ x: number; y: number } | null>(null)
  const [preview, setPreview] = useState<ZonaPedidoCarta | null>(null)
  const [zonaEditandoId, setZonaEditandoId] = useState<string | null>(null)
  const [sugerenciasOCR, setSugerenciasOCR] = useState<SugerenciaOCR[]>([])
  const [ocrEnCurso, setOcrEnCurso] = useState(false)
  const [ocrError, setOcrError] = useState<string | null>(null)

  const punto = (evento: React.PointerEvent) => {
    const rect = superficieRef.current?.getBoundingClientRect()
    if (!rect) return null
    return {
      x: Math.max(0, Math.min(100, ((evento.clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((evento.clientY - rect.top) / rect.height) * 100)),
    }
  }

  const iniciar = (evento: React.PointerEvent) => {
    if (evento.pointerType === 'mouse' && evento.button !== 0) return
    const inicio = punto(evento)
    if (!inicio) return
    evento.preventDefault()
    evento.stopPropagation()
    evento.currentTarget.setPointerCapture?.(evento.pointerId)
    setDibujando(inicio)
    setPuntoActual(inicio)
    setPreview(null)
  }

  const mover = (evento: React.PointerEvent) => {
    if (!dibujando) return
    evento.preventDefault()
    evento.stopPropagation()
    const actual = punto(evento)
    if (actual) setPuntoActual(actual)
  }

  const terminar = (evento: React.PointerEvent) => {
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
    setPreview({ id: `zona-${Date.now()}`, nombre: "Nuevo producto", x, y, ancho, alto })
  }

  const confirmarPreview = () => {
    if (!preview || !preview.nombre.trim()) return
    onCambiar([...zonas, { ...preview, nombre: preview.nombre.trim() }])
    setPreview(null)
  }

  const cambiarNombreZona = (zona: ZonaPedidoCarta, nombre: string) => {
    onCambiar(zonas.map((item) => (item.id === zona.id ? { ...item, nombre } : item)))
  }

  const ejecutarOCR = async () => {
    setOcrEnCurso(true)
    setOcrError(null)
    setSugerenciasOCR([])
    let worker: any = null
    try {
      const modulo = await import('tesseract.js')
      worker = await modulo.createWorker("spa", 1, {
        workerPath: '/ocr/worker/worker.min.js',
        corePath: '/ocr/core',
        langPath: '/ocr/lang',
        logger: () => undefined,
      })
      const resultado = await worker.recognize(hoja.imagenUrl)
      const data = resultado.data as any
      const anchoImagen = Number(data.width) || hoja.ancho || 1
      const altoImagen = Number(data.height) || hoja.alto || 1
      const grupos = new Map<string, any>()

      for (const palabra of data.words || []) {
        const texto = String(palabra.text || '').trim().replace(/\s+/g, ' ')
        const confianza = Number(palabra.confidence || 0)
        const caja = palabra.bbox
        if (!texto || texto.length < 2 || confianza < 40 || !caja) continue
        const clave = `${palabra.block_num || 0}-${palabra.par_num || 0}-${palabra.line_num || 0}`
        const actual = grupos.get(clave) || { texto: [], izquierda: caja.x0, arriba: caja.y0, derecha: caja.x1, abajo: caja.y1, confianza: [] }
        actual.texto.push(texto)
        actual.izquierda = Math.min(actual.izquierda, caja.x0)
        actual.arriba = Math.min(actual.arriba, caja.y0)
        actual.derecha = Math.max(actual.derecha, caja.x1)
        actual.abajo = Math.max(actual.abajo, caja.y1)
        actual.confianza.push(confianza)
        grupos.set(clave, actual)
      }

      setSugerenciasOCR(Array.from(grupos.values()).map((grupo, indice) => ({
        id: `ocr-${Date.now()}-${indice}`,
        nombre: grupo.texto.join(" "),
        x: (grupo.izquierda / anchoImagen) * 100,
        y: (grupo.arriba / altoImagen) * 100,
        ancho: ((grupo.derecha - grupo.izquierda) / anchoImagen) * 100,
        alto: ((grupo.abajo - grupo.arriba) / altoImagen) * 100,
        confianza: Math.round(grupo.confianza.reduce((total: number, valor: number) => total + valor, 0) / grupo.confianza.length),
      })).filter((sugerencia) => sugerencia.ancho >= 1 && sugerencia.alto >= 1))
    } catch (error) {
      console.error('[Carta OCR] Error:', error)
      setOcrError("No se pudo analizar esta imagen. Revisá que la hoja sea accesible y probá de nuevo.")
    } finally {
      await worker?.terminate?.().catch(() => undefined)
      setOcrEnCurso(false)
    }
  }

  const agregarSugerenciaOCR = (sugerencia: SugerenciaOCR) => {
    if (zonas.some((zona) => zona.nombre.toLowerCase() === sugerencia.nombre.toLowerCase())) return
    const { confianza: _confianza, ...zona } = sugerencia
    onCambiar([...zonas, zona])
    setSugerenciasOCR((actuales) => actuales.filter((actual) => actual.id !== sugerencia.id))
  }

  return (
    <div className="mt-3 space-y-3 rounded-2xl border border-sky-200 bg-sky-50/70 p-3 dark:border-sky-900/60 dark:bg-sky-950/20">
      <div>
        <p className="text-xs font-black text-sky-900 dark:text-sky-200">Zonas para pedir</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-sky-700 dark:text-sky-300">Dibujá un rectángulo sobre cada producto y poné su nombre. El cliente podrá tocar esa zona desde la carta.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void ejecutarOCR()} disabled={ocrEnCurso} className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-extrabold text-white disabled:opacity-50">
          <ScanSearch size={14} /> {ocrEnCurso ? "Analizando hoja..." : "Probar OCR"}
        </button>
        {sugerenciasOCR.length > 0 && <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">{sugerenciasOCR.length} sugerencias encontradas</span>}
        {ocrError && <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">{ocrError}</span>}
      </div>
      <div ref={superficieRef} className="relative mx-auto w-full max-w-sm touch-none select-none overflow-hidden rounded-xl border border-sky-300 bg-white shadow-sm" onPointerDown={iniciar} onPointerMove={mover} onPointerUp={terminar} onPointerCancel={() => { setDibujando(null); setPuntoActual(null); setPreview(null) }} onDragStart={(evento) => evento.preventDefault()}>
        <img src={hoja.imagenUrl} alt="Hoja para marcar zonas" className="block h-auto w-full pointer-events-none" draggable={false} onDragStart={(evento) => evento.preventDefault()} />
        {zonas.map((zona) => <button key={zona.id} type="button" onClick={(evento) => { evento.stopPropagation(); setZonaEditandoId(zona.id) }} className="absolute border-2 border-sky-500 bg-sky-400/20 text-left" style={{ left: zona.x + "%", top: zona.y + "%", width: zona.ancho + "%", height: zona.alto + "%" }} aria-label={`Editar zona ${zona.nombre}`}><span className="absolute -top-5 left-0 whitespace-nowrap rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold text-white">{zona.nombre}</span></button>)}
        {sugerenciasOCR.map((sugerencia) => <div key={sugerencia.id} className="pointer-events-none absolute border-2 border-dashed border-amber-500 bg-amber-400/15" style={{ left: sugerencia.x + "%", top: sugerencia.y + "%", width: sugerencia.ancho + "%", height: sugerencia.alto + "%" }}><span className="absolute -top-5 left-0 max-w-[180px] truncate whitespace-nowrap rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">OCR {sugerencia.confianza}%: {sugerencia.nombre}</span></div>)}
        {dibujando && puntoActual && <div className="pointer-events-none absolute border-2 border-dashed border-emerald-500 bg-emerald-400/20" style={{ left: Math.min(dibujando.x, puntoActual.x) + "%", top: Math.min(dibujando.y, puntoActual.y) + "%", width: Math.abs(puntoActual.x - dibujando.x) + "%", height: Math.abs(puntoActual.y - dibujando.y) + "%" }} />}
        {preview && <div className="pointer-events-none absolute border-2 border-emerald-500 bg-emerald-400/25" style={{ left: preview.x + "%", top: preview.y + "%", width: preview.ancho + "%", height: preview.alto + "%" }} />}
      </div>
      {preview && <div className="flex items-center gap-2"><input autoFocus value={preview.nombre} onChange={(e) => setPreview({ ...preview, nombre: e.target.value })} onPointerDown={(e) => e.stopPropagation()} className="min-w-0 flex-1 rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs font-semibold outline-none dark:border-sky-800 dark:bg-slate-950 dark:text-white" placeholder="Nombre del producto" /><button type="button" onClick={confirmarPreview} className="rounded-xl bg-emerald-600 p-2 text-white" aria-label="Confirmar zona"><Check size={15} /></button><button type="button" onClick={() => setPreview(null)} className="rounded-xl bg-slate-200 p-2 text-slate-600" aria-label="Cancelar zona"><X size={15} /></button></div>}
      {sugerenciasOCR.length > 0 && <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-2 dark:border-amber-900/60 dark:bg-amber-950/20"><p className="text-[11px] font-black text-amber-800 dark:text-amber-200">Sugerencias del OCR</p>{sugerenciasOCR.map((sugerencia) => <div key={sugerencia.id} className="flex items-center gap-2 rounded-lg bg-white px-2 py-1.5 dark:bg-slate-950"><span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-700 dark:text-slate-200">{sugerencia.nombre} <span className="text-[10px] text-amber-600">({sugerencia.confianza}%)</span></span><button type="button" onClick={() => agregarSugerenciaOCR(sugerencia)} className="rounded-lg bg-amber-500 px-2 py-1 text-[10px] font-bold text-white">Agregar zona</button></div>)}</div>}
      {zonas.length > 0 && <div className="space-y-1.5">{zonas.map((zona) => <div key={zona.id} className="flex items-center gap-2 rounded-xl bg-white px-2.5 py-2 dark:bg-slate-950">{zonaEditandoId === zona.id ? <input autoFocus value={zona.nombre} onChange={(e) => cambiarNombreZona(zona, e.target.value)} onBlur={() => setZonaEditandoId(null)} className="min-w-0 flex-1 rounded-lg border border-sky-200 bg-transparent px-2 py-1 text-xs font-semibold text-slate-700 outline-none dark:border-sky-800 dark:text-slate-200" /> : <button type="button" onClick={() => setZonaEditandoId(zona.id)} className="min-w-0 flex-1 truncate text-left text-xs font-semibold text-slate-700 dark:text-slate-200">{zona.nombre}</button>}<button type="button" onClick={() => onCambiar(zonas.filter((item) => item.id !== zona.id))} className="rounded-lg p-1 text-rose-500" aria-label={`Eliminar zona ${zona.nombre}`}><Trash2 size={14} /></button></div>)}</div>}
      <button type="button" onClick={onGuardar} disabled={guardando} className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3 py-2 text-xs font-extrabold text-white disabled:opacity-50"><Check size={13} /> Guardar zonas</button>
    </div>
  )
}