// ─────────────────────────────────────────────────────
// lib/carta-digital-servidor.ts
// Persistencia server-side de la Carta Digital en Supabase.
// Usa una fila dedicada (id=98) en `configuracion_operativa`
// para funcionar de inmediato sin migración manual obligatoria.
// ─────────────────────────────────────────────────────

import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerEstadoHorarioLocal } from '@/lib/tiempo'
import {
  categoriasCatalogo as categoriasRespaldo,
  metadataRespaldo,
  productosCatalogo as productosRespaldo,
} from '@/datos/productos'
import type { CategoriaCatalogo, ProductoCatalogo } from '@/tipos/catalogo'
import {
  crearConfiguracionCartaDefault,
  normalizarConfiguracionCarta,
  obtenerUrlsEliminadasStorage,
  type ConfiguracionCarta,
  type ProductoVinculadoCarta,
} from '@/lib/carta-digital'

const ID_FILA_CARTA_DIGITAL = 98

export async function obtenerConfiguracionCartaServidor(): Promise<ConfiguracionCarta> {
  try {
    const supabase = obtenerSupabaseAdmin()
    const { data, error } = await supabase
      .from('configuracion_operativa')
      .select('prioridades, updated_at')
      .eq('id', ID_FILA_CARTA_DIGITAL)
      .maybeSingle()

    if (error || !data) {
      return crearConfiguracionCartaDefault()
    }

    const crudo = (data.prioridades as Record<string, any> | null)?.cartaDigital
    if (!crudo || typeof crudo !== 'object') {
      return crearConfiguracionCartaDefault()
    }

    return normalizarConfiguracionCarta({
      ...crudo,
      updatedAt: crudo.updatedAt || data.updated_at || '',
    })
  } catch (err) {
    console.error('[Carta Digital] Error leyendo configuración desde Supabase:', err)
    return crearConfiguracionCartaDefault()
  }
}

export async function guardarConfiguracionCartaServidor(
  entrada: unknown
): Promise<ConfiguracionCarta> {
  const supabase = obtenerSupabaseAdmin()
  const anterior = await obtenerConfiguracionCartaServidor()

  const ahoraIso = new Date().toISOString()
  const normalizada = normalizarConfiguracionCarta(entrada, ahoraIso)
  const finalConfig: ConfiguracionCarta = {
    ...normalizada,
    updatedAt: ahoraIso,
  }

  const filaUpsert = {
    id: ID_FILA_CARTA_DIGITAL,
    limites: {},
    prioridades: {
      cartaDigital: finalConfig,
    },
    updated_at: ahoraIso,
  }

  const { error } = await supabase
    .from('configuracion_operativa')
    .upsert(filaUpsert, { onConflict: 'id' })

  if (error) {
    throw error
  }

  // Limpiar en segundo plano archivos del bucket `images` que ya no están en la carta
  const urlsHuerfanas = obtenerUrlsEliminadasStorage(anterior.hojas, finalConfig.hojas)
  if (urlsHuerfanas.length > 0) {
    const nombresArchivo = urlsHuerfanas
      .map((u) => u.split('/').pop()?.split('?')[0] || '')
      .filter((n) => Boolean(n && n.startsWith('carta_')))
    if (nombresArchivo.length > 0) {
      supabase.storage
        .from('images')
        .remove(nombresArchivo)
        .catch((err) => console.warn('[Carta Digital] No se pudieron limpiar archivos huérfanos:', err))
    }
  }

  return finalConfig
}

export interface EstadoHorarioCarta {
  abierto: boolean
  esDomingo: boolean
  etiquetaCorta: string
  detalle: string
}

export async function obtenerEstadoHorarioCartaServidor(): Promise<EstadoHorarioCarta> {
  try {
    const supabase = obtenerSupabaseAdmin()
    const { data: turnoData } = await supabase
      .from('turnos')
      .select('activo')
      .eq('id', 1)
      .maybeSingle()

    const estado = obtenerEstadoHorarioLocal(Boolean(turnoData?.activo))
    if (estado.abierto) {
      return {
        abierto: true,
        esDomingo: false,
        etiquetaCorta: 'Abierto ahora',
        detalle: 'Recibiendo pedidos',
      }
    }
    if (estado.esDomingo) {
      return {
        abierto: false,
        esDomingo: true,
        etiquetaCorta: 'Cerrado hoy',
        detalle: 'Domingos cerrado · Lun a Sáb 20:30 a 01:00',
      }
    }
    return {
      abierto: false,
      esDomingo: false,
      etiquetaCorta: 'Abrimos 20:30 hs',
      detalle: 'Lun a Sáb de 20:30 a 01:00 hs',
    }
  } catch (err) {
    console.warn('[Carta Digital] Error consultando turno:', err)
    return {
      abierto: false,
      esDomingo: false,
      etiquetaCorta: 'Lun a Sáb 20:30–01:00',
      detalle: 'Horarios de atención',
    }
  }
}

/**
 * Resolución del catálogo real para la carta fusionando las tres fuentes
 * que usa el resto de Chefsy, de menor a mayor prioridad:
 *   1. datos/productos.ts (respaldo estático)
 *   2. blob legacy `catalogo` (id=principal)
 *   3. tablas normalizadas `productos`/`categorias`
 * En producción el catálogo vive en el blob (las tablas pueden estar vacías
 * o no ser legibles con la clave disponible), por eso leer solo la tabla
 * devolvía cero productos. La tabla, cuando tiene filas, manda por id.
 */
function mapearProductoFuente(p: any): ProductoCatalogo | null {
  if (!p || typeof p !== 'object' || !p.id) return null
  const mods = Array.isArray(p.modificadoresIds ?? p.modificadores_ids)
    ? (p.modificadoresIds ?? p.modificadores_ids)
    : []
  return {
    id: String(p.id),
    categoriaId: String(p.categoriaId ?? p.categoria_id ?? ''),
    nombre: String(p.nombre || '').trim(),
    precio: Number(p.precio) || 0,
    precio_puntos: p.precio_puntos ?? undefined,
    activo: p.activo !== false,
    stock: typeof p.stock === 'number' ? p.stock : null,
    esCombo: Boolean(p.esCombo ?? p.es_combo),
    modificadoresIds: mods,
  }
}

export async function resolverCatalogoProductosParaCarta(): Promise<Map<string, ProductoCatalogo>> {
  const mapa = new Map<string, ProductoCatalogo>()
  for (const p of productosRespaldo) {
    const mapeado = mapearProductoFuente(p)
    if (mapeado) mapa.set(mapeado.id, mapeado)
  }

  let supabase: ReturnType<typeof obtenerSupabaseAdmin>
  try {
    supabase = obtenerSupabaseAdmin()
  } catch {
    return mapa
  }

  try {
    const { data: blob, error } = await supabase
      .from('catalogo')
      .select('productos')
      .eq('id', 'principal')
      .maybeSingle()
    if (!error && Array.isArray((blob as any)?.productos)) {
      for (const p of (blob as any).productos) {
        const mapeado = mapearProductoFuente(p)
        if (mapeado) mapa.set(mapeado.id, mapeado)
      }
    }
  } catch (err) {
    console.warn('[Carta Digital] No se pudo leer el blob legacy de catálogo:', err)
  }

  try {
    const { data: tabla, error } = await supabase
      .from('productos')
      .select('id, categoria_id, nombre, precio, precio_puntos, activo, stock, es_combo, modificadores_ids')
    if (!error && Array.isArray(tabla)) {
      for (const p of tabla as any[]) {
        const mapeado = mapearProductoFuente(p)
        if (mapeado) mapa.set(mapeado.id, mapeado)
      }
    }
  } catch (err) {
    console.warn('[Carta Digital] No se pudieron leer productos de la tabla:', err)
  }

  return mapa
}

export async function obtenerProductoCatalogoCompletoParaCarta(
  productoId: string
): Promise<ProductoCatalogo | undefined> {
  const mapa = await resolverCatalogoProductosParaCarta()
  return mapa.get(productoId)
}

export async function obtenerCategoriasCompletasParaCarta(): Promise<CategoriaCatalogo[]> {
  const mapa = new Map<string, CategoriaCatalogo>()
  for (const c of categoriasRespaldo) mapa.set(c.id, c)

  let supabase: ReturnType<typeof obtenerSupabaseAdmin>
  try {
    supabase = obtenerSupabaseAdmin()
  } catch {
    return [...mapa.values()].sort(
      (a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.nombre.localeCompare(b.nombre)
    )
  }
  try {
    const { data: blob, error } = await supabase
      .from('catalogo')
      .select('categorias')
      .eq('id', 'principal')
      .maybeSingle()
    if (!error && Array.isArray((blob as any)?.categorias)) {
      for (const c of (blob as any).categorias) {
        if (c?.id) mapa.set(String(c.id), c as CategoriaCatalogo)
      }
    }
  } catch (err) {
    console.warn('[Carta Digital] No se pudieron leer categorías del blob legacy:', err)
  }

  try {
    const { data: tabla, error } = await supabase
      .from('categorias')
      .select('id, nombre, orden, activa')
      .order('orden', { ascending: true })
    if (!error && Array.isArray(tabla)) {
      for (const c of tabla as any[]) {
        if (c?.id) mapa.set(String(c.id), c as CategoriaCatalogo)
      }
    }
  } catch (err) {
    console.warn('[Carta Digital] No se pudieron leer categorías de la tabla:', err)
  }

  return [...mapa.values()].sort(
    (a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.nombre.localeCompare(b.nombre)
  )
}

/**
 * Carga productos de Chefsy (precio, stock y foto pública) usando el catálogo
 * real fusionado (ver resolverCatalogoProductosParaCarta), para vincular
 * zonas de la carta o mostrar precios/fotos en vivo en /carta.
 */
export async function obtenerProductosParaCartaServidor(
  soloIds?: string[]
): Promise<ProductoVinculadoCarta[]> {
  try {
    if (Array.isArray(soloIds) && soloIds.length === 0) {
      return []
    }

    const mapa = await resolverCatalogoProductosParaCarta()
    let lista = [...mapa.values()]
    if (Array.isArray(soloIds) && soloIds.length > 0) {
      const buscados = new Set(soloIds)
      lista = lista.filter((p) => buscados.has(p.id))
    }
    lista.sort((a, b) => a.nombre.localeCompare(b.nombre))
    if (lista.length === 0) return []

    const supabase = obtenerSupabaseAdmin()
    const ids = lista.map((p) => p.id)
    const { data: metas } = await supabase
      .from('tienda_metadata')
      .select('producto_id, descripcion_publica, imagen_url')
      .in('producto_id', ids)

    const metaPorId = new Map<string, { imagenUrl?: string; descripcion?: string }>()
    for (const m of metas || []) {
      const imgRaw = typeof m.imagen_url === 'string' ? m.imagen_url : ''
      const primeraImg = imgRaw ? imgRaw.split('|')[0].trim() : ''
      metaPorId.set(String(m.producto_id), {
        imagenUrl: primeraImg || undefined,
        descripcion:
          typeof m.descripcion_publica === 'string' && m.descripcion_publica.trim()
            ? m.descripcion_publica.trim().slice(0, 180)
            : undefined,
      })
    }

    return lista.map((p) => {
      const meta = metaPorId.get(p.id)
      const respaldo = metadataRespaldo[p.id]
      const imgRespaldo = respaldo?.imagen_url ? respaldo.imagen_url.split('|')[0].trim() : ''
      const descRespaldo =
        respaldo?.descripcion_publica && respaldo.descripcion_publica.trim()
          ? respaldo.descripcion_publica.trim().slice(0, 180)
          : undefined
      const activo = p.activo !== false
      const stockNum = typeof p.stock === 'number' ? p.stock : null
      return {
        id: p.id,
        nombre: p.nombre,
        precio: p.precio,
        imagenUrl: meta?.imagenUrl || (imgRespaldo || undefined),
        descripcion: meta?.descripcion || descRespaldo,
        activo,
        sinStock: !activo || (stockNum !== null && stockNum <= 0),
      }
    })
  } catch (err) {
    console.warn('[Carta Digital] No se pudieron cargar productos vinculados:', err)
    return []
  }
}