import { createHash } from 'node:crypto'

// Nombres de canal en vivo (Supabase Broadcast). Un broadcast llega a quien
// conoce el nombre del tema, así que el nombre tiene que ser imposible de
// adivinar y, sobre todo, los dominios no se pueden mezclar:
//
//   - pedido:  hash(día, secreto, "pedido:<id del pedido>")
//   - flota:   hash(día, secreto, "flota-admin:v1")
//
// Que la API pública derive nombres sólo del dominio "pedido" garantiza que
// ninguna respuesta pública pueda producir jamás el nombre de la flota,
// ni siquiera pidiendo el pedido "flota". La flota sólo sale de una API con
// sesión de administrador.
//
// El nombre rota a diario (00:00 UTC). Las pantallas reciben hoy y mañana
// para suscribirse a los dos y sobrevivir al cambio de día, pero el servidor
// publica **sólo en el vigente**: publicar en ambos duplicaba cada mensaje.

function diaDe(ahora: number) {
  return Math.floor(ahora / 86_400_000)
}

function nombreCanal(dominio: string, clave: string, secreto: string, ahora: number): string | null {
  if (!secreto) return null
  return (
    'chefsy-vivo-' +
    createHash('sha256')
      .update(diaDe(ahora) + '|' + secreto + '|' + dominio + ':' + clave)
      .digest('base64url')
      .slice(0, 22)
  )
}

function nombresVigentes(dominio: string, clave: string, secreto: string, ahora: number): string[] {
  if (!secreto) return []
  const hoy = nombreCanal(dominio, clave, secreto, ahora)
  const manana = nombreCanal(dominio, clave, secreto, ahora + 86_400_000)
  return [hoy, manana].filter((n): n is string => n !== null)
}

/** Canal vigente hoy de un pedido: el único en el que se publica. */
export function canalActualPedido(idPedido: string, secreto: string, ahora = Date.now()): string | null {
  return nombreCanal('pedido', idPedido, secreto, ahora)
}

/** Hoy y mañana de un pedido: para que la pantalla se suscriba a ambos. */
export function canalesPedido(idPedido: string, secreto: string, ahora = Date.now()): string[] {
  return nombresVigentes('pedido', idPedido, secreto, ahora)
}

/** Canal vigente hoy de la flota: el único en el que se publica. */
export function canalActualFlota(secreto: string, ahora = Date.now()): string | null {
  return nombreCanal('flota-admin', 'v1', secreto, ahora)
}

/** Hoy y mañana de la flota: sólo se entregan a administradores con sesión. */
export function canalesFlota(secreto: string, ahora = Date.now()): string[] {
  return nombresVigentes('flota-admin', 'v1', secreto, ahora)
}