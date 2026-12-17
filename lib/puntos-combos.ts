// ─────────────────────────────────────────────────────
// lib/puntos-combos.ts
// Los productos marcados como combo/promo especial (productos.es_combo) se
// cobran normalmente, pero no generan Chefsitos. Esta es la misma regla que
// aplica la base en chefsy_club.puntos_entrega() (migración 035).
// La usan los cálculos de la carta para que la estimación no prometa puntos
// que después no se acreditan.
// ─────────────────────────────────────────────────────

export interface ItemParaChefsitos {
  precio?: number
  cantidad?: number
  esCombo?: boolean
}

/** Un ítem combo/promo no suma Chefsitos, aunque sí se cobre. */
export function sumaChefsitos(item: ItemParaChefsitos): boolean {
  return item.esCombo !== true
}

/** Hay algún combo/promo en el carrito (para avisar que no suma Chefsitos). */
export function tienePromociones(items: ReadonlyArray<ItemParaChefsitos>): boolean {
  return items.some((item) => !sumaChefsitos(item) && Number(item.cantidad) > 0)
}

/**
 * Total que sí genera Chefsitos. Descarta los combos/promos y los ítems sin
 * precio. `extra` permite sumar conceptos que no son productos (por ejemplo,
 * el envío), que se mantienen dentro de la base como hasta ahora.
 */
export function totalBaseChefsitos(
  items: ReadonlyArray<ItemParaChefsitos>,
  extra = 0
): number {
  let base = Number.isFinite(extra) && extra > 0 ? extra : 0
  for (const item of items) {
    const precio = Number(item.precio)
    const cantidad = Number(item.cantidad)
    if (!Number.isFinite(precio) || precio <= 0) continue
    if (!Number.isFinite(cantidad) || cantidad <= 0) continue
    if (!sumaChefsitos(item)) continue
    base += precio * cantidad
  }
  return base
}
