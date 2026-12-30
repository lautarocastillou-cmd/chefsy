import { invalidarCache, invalidarCacheExacta } from './cache-servidor'
// ─────────────────────────────────────────────────────────────────────────────
// lib/pedidos-broadcast.ts
// Señal de "cambió algo en pedidos" para el panel en vivo.
//
// Ver lib/realtime-senal.ts para el porqué de la separación señal/dato y por
// qué el payload tiene que mantenerse mínimo.
// ─────────────────────────────────────────────────────────────────────────────

import { emitirSenales, crearClienteEscucha } from './realtime-senal'
import { mensajesCambioPedido } from './aviso-pedidos'

const CANAL = 'chefsy-pedidos'
export const canalRastreo = (id:string) => 'chefsy-rastreo-'+id

export type TipoCambioPedido = 'insert' | 'update' | 'delete' | 'archive'

export interface OpcionesAvisoPedido {
  /** El cambio no toca estado, cadete, coordenadas ni tipo de entrega: la caché de viajes queda válida. */
  gpsIrrelevante?: boolean
  /** null indica que se verificó la ausencia de asignación. undefined implica dato faltante. */
  cadetesGps?: (string | null | undefined)[]
}

/** Emite una señal de cambio de un pedido. */
export async function notificarCambioPedido(
  id: string,
  tipo: TipoCambioPedido,
  opciones?: OpcionesAvisoPedido
): Promise<void> {
  const afectados = opciones?.cadetesGps
  if (afectados?.length && afectados.every(id => id === null || (typeof id === 'string' && id.trim()))) {
    for (const cadete of new Set(afectados)) {
      if (cadete) invalidarCacheExacta('gps:viajes:' + cadete.trim().toLowerCase())
    }
  } else if (afectados !== undefined || !opciones?.gpsIrrelevante) {
    invalidarCache('gps:viajes:')
  }
  invalidarCache('reparto:pedidos:')
  invalidarCache('rastreo:'+id+':')
  // Una sola solicitud HTTP con los dos mensajes: el general sin
  // identificadores y el propio del pedido con {id, tipo}.
  await emitirSenales(mensajesCambioPedido(CANAL, canalRastreo(id), id, tipo), 'operaciones')
}

/** Canal que escucha el navegador. Exportado para no duplicar el string. */
export const CANAL_PEDIDOS = CANAL

/** Cliente anónimo para escuchar el broadcast. */
export { crearClienteEscucha }
