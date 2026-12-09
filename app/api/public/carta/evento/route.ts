// ─────────────────────────────────────────────────────
// app/api/public/carta/evento/route.ts
// Registra eventos anónimos de interacción en /carta
// (vistas, clics por zona, variantes y envíos por WhatsApp).
// Diseñado para sendBeacon / keepalive sin frenar la UI.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { limpiarTextoPlano } from '@/lib/carta-digital'

export const dynamic = 'force-dynamic'

const TIPOS_VALIDOS = new Set([
  'vista_carta',
  'clic_zona',
  'clic_variante',
  'enviar_whatsapp',
  'guia_vista',
  'primer_agregado',
  'abrir_bandeja',
  'deshacer_agregado',
  'abrir_busqueda',
  'clic_resultado_busqueda',
  'clic_whatsapp_directo',
] as const)

type TipoEventoCarta =
  | 'vista_carta'
  | 'clic_zona'
  | 'clic_variante'
  | 'enviar_whatsapp'
  | 'guia_vista'
  | 'primer_agregado'
  | 'abrir_bandeja'
  | 'deshacer_agregado'
  | 'abrir_busqueda'
  | 'clic_resultado_busqueda'
  | 'clic_whatsapp_directo'

// Anti-flood liviano en memoria por sessionId (máx 60 eventos / minuto)
const ventanaSesiones = new Map<string, { count: number; resetAt: number }>()

function permitirSesion(sessionId: string): boolean {
  const ahora = Date.now()
  if (ventanaSesiones.size > 2000) {
    for (const [k, v] of ventanaSesiones) {
      if (v.resetAt <= ahora) ventanaSesiones.delete(k)
    }
  }
  const actual = ventanaSesiones.get(sessionId)
  if (!actual || actual.resetAt <= ahora) {
    ventanaSesiones.set(sessionId, { count: 1, resetAt: ahora + 60_000 })
    return true
  }
  if (actual.count >= 60) return false
  actual.count += 1
  return true
}

export async function POST(request: Request) {
  try {
    const texto = await request.text()
    if (!texto || texto.length > 8192) {
      return NextResponse.json({ ok: false }, { status: 400 })
    }

    let body: any
    try {
      body = JSON.parse(texto)
    } catch {
      return NextResponse.json({ ok: false }, { status: 400 })
    }

    const tipo = typeof body?.tipo === 'string' ? body.tipo.trim() : ''
    if (!TIPOS_VALIDOS.has(tipo as TipoEventoCarta)) {
      return NextResponse.json({ ok: false }, { status: 400 })
    }

    const sessionId = limpiarTextoPlano(body?.sessionId, 64, '')
    if (!sessionId || sessionId.length < 6) {
      return NextResponse.json({ ok: false }, { status: 400 })
    }

    if (!permitirSesion(sessionId)) {
      return NextResponse.json({ ok: true, throttled: true })
    }

    const hojaId = limpiarTextoPlano(body?.hojaId, 80, '') || null
    const zonaId = limpiarTextoPlano(body?.zonaId, 80, '') || null
    const nombreZona = limpiarTextoPlano(body?.nombreZona, 80, '') || null
    const variante = limpiarTextoPlano(body?.variante, 60, '') || null
    const productoId = limpiarTextoPlano(body?.productoId, 80, '') || null
    const cantidadRaw = Number(body?.cantidad)
    const cantidad =
      Number.isFinite(cantidadRaw) && cantidadRaw >= 1 && cantidadRaw <= 99
        ? Math.round(cantidadRaw)
        : 1

    const supabase = obtenerSupabaseAdmin()

    // Para enviar_whatsapp, si vienen ítems detallados guardamos 1 fila por plato
    // con el mismo session_id para medir conversión exacta por zona.
    if (tipo === 'enviar_whatsapp' && Array.isArray(body?.items) && body.items.length > 0) {
      const filas = body.items.slice(0, 30).flatMap((item: any) => {
        if (!item || typeof item !== 'object') return []
        const cantItem = Number(item.cantidad)
        const cantLimpia =
          Number.isFinite(cantItem) && cantItem >= 1 && cantItem <= 99
            ? Math.round(cantItem)
            : 1
        return [{
          tipo: 'enviar_whatsapp',
          session_id: sessionId,
          hoja_id: limpiarTextoPlano(item.hojaId, 80, '') || null,
          zona_id: limpiarTextoPlano(item.zonaId, 80, '') || null,
          nombre_zona: limpiarTextoPlano(item.nombreZona, 80, '') || null,
          variante: limpiarTextoPlano(item.variante, 60, '') || null,
          producto_id: limpiarTextoPlano(item.productoId, 80, '') || null,
          cantidad: cantLimpia,
        }]
      })

      if (filas.length > 0) {
        const { error } = await supabase.from('carta_eventos').insert(filas)
        if (error) {
          console.warn('[Carta Analíticas] Error insertando envío:', error.message)
        }
        return NextResponse.json({ ok: true })
      }
    }

    const { error } = await supabase.from('carta_eventos').insert({
      tipo,
      session_id: sessionId,
      hoja_id: hojaId,
      zona_id: zonaId,
      nombre_zona: nombreZona,
      variante,
      producto_id: productoId,
      cantidad,
    })

    if (error) {
      console.warn('[Carta Analíticas] Error insertando evento:', error.message)
    }

    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ ok: true })
  }
}
