// ─────────────────────────────────────────────────────
// lib/puntos-combos-servidor.ts
// Marca en cada ítem del pedido si corresponde a un combo/promo, para que la
// base no le acredite Chefsitos (migración 035). La marca se resuelve en el
// servidor con el mismo catálogo que usa la carta (tabla, blob y respaldo
// estático), así no depende de lo que mande el navegador ni de en qué fuente
// esté guardado el producto.
// ─────────────────────────────────────────────────────

import { resolverCatalogoProductosParaCarta } from '@/lib/carta-digital-servidor'
import { productosCatalogo } from '@/datos/productos'

/** Campos donde las distintas vías guardan el id del producto del ítem. */
function idsDelItem(item: Record<string, unknown>): string[] {
  return [
    item.idCatalogo,
    item.idProductoCatalogo,
    item.productoId,
    item.producto_id,
    item.id_producto,
    item.id,
  ]
    .filter((id): id is string => typeof id === 'string')
    .map((id) => id.trim())
    .filter((id) => id.length > 0)
}

/**
 * Devuelve los ítems con `sinChefsitos: true` cuando el producto está marcado
 * como combo/promo. La marca se recalcula siempre (una edición no arrastra una
 * marca vieja). Nunca lanza: si el catálogo no responde deja los ítems sin
 * marca y la base aplica su propio respaldo.
 */
export async function marcarItemsSinChefsitos<T extends Record<string, unknown>>(
  items: readonly T[]
): Promise<T[]> {
  if (!Array.isArray(items)) return []
  if (items.length === 0) return []

  const combos = new Set<string>()
  try {
    // Manda el catálogo real (el mismo que ve la tienda/carta). Así, si el
    // local desmarca un combo, deja de estar excluido en el pedido siguiente.
    const catalogo = await resolverCatalogoProductosParaCarta()
    for (const p of catalogo.values()) {
      if (p.esCombo === true) combos.add(p.id)
    }
  } catch (err) {
    console.warn('[Chefsitos] No se pudo resolver el catálogo para marcar combos:', err)
    for (const p of productosCatalogo) {
      if (p.esCombo === true) combos.add(p.id)
    }
  }

  return items.map((item) => {
    if (!item || typeof item !== 'object') return item
    const { sinChefsitos: _marcaVieja, ...resto } = item as Record<string, unknown>
    const esCombo = idsDelItem(item).some((id) => combos.has(id))
    return (esCombo ? { ...resto, sinChefsitos: true } : resto) as T
  })
}
