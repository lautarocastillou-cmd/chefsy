// ─────────────────────────────────────────────────────
// lib/carta-digital-servidor.ts
// Persistencia server-side de la Carta Digital en Supabase.
// Usa una fila dedicada (id=98) en `configuracion_operativa`
// para funcionar de inmediato sin migración manual obligatoria.
// ─────────────────────────────────────────────────────

import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerEstadoHorarioLocal } from '@/lib/tiempo'
import { obtenerDeCache, guardarEnCache, invalidarCache } from '@/lib/cache-servidor'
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

// /carta lee la configuración dos veces por vista (metadata + página). Se
// reutiliza la lectura durante un minuto; se invalida al guardar.
const CACHE_KEY_CARTA = 'carta_digital_config'
const TTL_CARTA_SEG = 60

export async function obtenerConfiguracionCartaServidor(): Promise<ConfiguracionCarta> {
  const cacheada = obtenerDeCache<ConfiguracionCarta>(CACHE_KEY_CARTA)
  if (cacheada) return cacheada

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

    const config = normalizarConfiguracionCarta({
      ...crudo,
      updatedAt: crudo.updatedAt || data.updated_at || '',
    })
    guardarEnCache(CACHE_KEY_CARTA, config, TTL_CARTA_SEG)
    return config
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

  invalidarCache(CACHE_KEY_CARTA)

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
  const datos = new Map<string, ProductoCatalogo>()
  for (const p of productosRespaldo) {
    const mapeado = mapearProductoFuente(p)
    if (mapeado) datos.set(mapeado.id, mapeado)
  }

  let supabase: ReturnType<typeof obtenerSupabaseAdmin>
  try {
    supabase = obtenerSupabaseAdmin()
  } catch {
    return datos
  }

  const blob = new Map<string, ProductoCatalogo>()
  try {
    const { data: blobData, error } = await supabase
      .from('catalogo')
      .select('productos')
      .eq('id', 'principal')
      .maybeSingle()
    if (!error && Array.isArray((blobData as any)?.productos)) {
      for (const p of (blobData as any).productos) {
        const mapeado = mapearProductoFuente(p)
        if (mapeado) blob.set(mapeado.id, mapeado)
      }
    }
  } catch (err) {
    console.warn('[Carta Digital] No se pudieron leer productos del blob legacy:', err)
  }

  const tabla = new Map<string, ProductoCatalogo>()
  try {
    const { data: tablaData, error } = await supabase
      .from('productos')
      .select('id, categoria_id, nombre, precio, precio_puntos, activo, stock, es_combo, modificadores_ids')
    if (!error && Array.isArray(tablaData)) {
      for (const p of tablaData as any[]) {
        const mapeado = mapearProductoFuente(p)
        if (mapeado) tabla.set(mapeado.id, mapeado)
      }
    }
  } catch (err) {
    console.warn('[Carta Digital] No se pudieron leer productos de la tabla:', err)
  }

  // Blindaje: gana la fuente completa (tabla si tiene al menos tantos
  // productos como el blob; si no, el blob; si no, el respaldo estático),
  // igual que el loader que usan la tienda y /productos. Las demás fuentes
  // solo aportan productos que la principal no tiene — una fila vieja en la
  // tabla ya no puede pisar un precio nuevo del blob, ni al revés.
  const primario = tabla.size > 0 && tabla.size >= blob.size ? tabla : blob.size > 0 ? blob : datos
  const capasBajas = primario === tabla ? [datos, blob] : primario === blob ? [datos, tabla] : []
  const mapa = new Map<string, ProductoCatalogo>()
  for (const capa of capasBajas) {
    for (const [id, p] of capa) mapa.set(id, p)
  }
  for (const [id, p] of primario) mapa.set(id, p)
  return mapa
}

export async function obtenerProductoCatalogoCompletoParaCarta(
  productoId: string
): Promise<ProductoCatalogo | undefined> {
  const mapa = await resolverCatalogoProductosParaCarta()
  return mapa.get(productoId)
}

export async function obtenerCategoriasCompletasParaCarta(): Promise<CategoriaCatalogo[]> {
  const datos = new Map<string, CategoriaCatalogo>()
  for (const c of categoriasRespaldo) datos.set(c.id, c)

  let supabase: ReturnType<typeof obtenerSupabaseAdmin>
  try {
    supabase = obtenerSupabaseAdmin()
  } catch {
    return [...datos.values()].sort(
      (a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.nombre.localeCompare(b.nombre)
    )
  }

  const blob = new Map<string, CategoriaCatalogo>()
  try {
    const { data: blobData, error } = await supabase
      .from('catalogo')
      .select('categorias')
      .eq('id', 'principal')
      .maybeSingle()
    if (!error && Array.isArray((blobData as any)?.categorias)) {
      for (const c of (blobData as any).categorias) {
        if (c?.id) blob.set(String(c.id), c as CategoriaCatalogo)
      }
    }
  } catch (err) {
    console.warn('[Carta Digital] No se pudieron leer categorías del blob legacy:', err)
  }

  const tabla = new Map<string, CategoriaCatalogo>()
  try {
    const { data: tablaData, error } = await supabase
      .from('categorias')
      .select('id, nombre, orden, activa')
      .order('orden', { ascending: true })
    if (!error && Array.isArray(tablaData)) {
      for (const c of tablaData as any[]) {
        if (c?.id) tabla.set(String(c.id), c as CategoriaCatalogo)
      }
    }
  } catch (err) {
    console.warn('[Carta Digital] No se pudieron leer categorías de la tabla:', err)
  }

  const primario = tabla.size > 0 && tabla.size >= blob.size ? tabla : blob.size > 0 ? blob : datos
  const mapa = new Map<string, CategoriaCatalogo>()
  for (const capa of primario === tabla ? [datos, blob] : primario === blob ? [datos, tabla] : []) {
    for (const [id, c] of capa) mapa.set(id, c)
  }
  for (const [id, c] of primario) mapa.set(id, c)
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
  soloIds?: string[],
  incluirPuntos = false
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

    const premiosPorId = new Map<string, number>()
    if (incluirPuntos) {
      const { data: premios, error: errorPremios } = await supabase
        .from('premios')
        .select('producto_id, precio_puntos')
        .eq('activo', true)
        .in('producto_id', ids)

      if (errorPremios) {
        console.warn(
          '[Carta Digital] No se pudieron cargar los premios de Chefsitos:',
          errorPremios.message
        )
      } else {
        for (const premio of premios || []) {
          const puntos = Number(premio.precio_puntos)
          if (Number.isFinite(puntos) && puntos > 0) {
            premiosPorId.set(String(premio.producto_id), puntos)
          }
        }
      }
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
        categoriaId: p.categoriaId || undefined,
        precio: p.precio,
        imagenUrl: meta?.imagenUrl || (imgRespaldo || undefined),
        descripcion: meta?.descripcion || descRespaldo,
        activo,
        sinStock: !activo || (stockNum !== null && stockNum <= 0),
        ...(premiosPorId.has(p.id) ? { precioPuntos: premiosPorId.get(p.id) } : {}),
      }
    })
  } catch (err) {
    console.warn('[Carta Digital] No se pudieron cargar productos vinculados:', err)
    return []
  }
}