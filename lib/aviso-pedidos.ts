// Aviso de cambio de pedidos: forma del mensaje y reacción del receptor.
//
// El canal general de pedidos es de nombre fijo y lo puede escuchar cualquiera
// con la anon key, así que ahí no viaja el id del pedido (que habilita el
// seguimiento público). El receptor, en cambio, no necesita el id para nada:
// el panel ignora el contenido y refetchea por el route handler autenticado.
// Por eso cualquier objeto que llegue por el canal —incluido {}— cuenta como
// señal válida de refresco, y sólo se descarta lo que ni siquiera es objeto.

export type MensajeSenal = {
  topic: string
  event: string
  payload: Record<string, unknown>
}

/** True si el payload es un objeto (vacío o con id): hay que refrescar igual. */
export function esAvisoPedidosValido(payload: unknown): boolean {
  return !!payload && typeof payload === 'object' && !Array.isArray(payload)
}

/**
 * Los dos mensajes de un cambio de pedido, para enviar en una sola solicitud
 * HTTP: el general sin identificadores y el propio del pedido con {id, tipo}.
 */
export function mensajesCambioPedido(
  canalGeneral: string,
  canalDelPedido: string,
  id: string,
  tipo: string,
): MensajeSenal[] {
  return [
    { topic: canalGeneral, event: 'cambio', payload: {} },
    { topic: canalDelPedido, event: 'cambio', payload: { id, tipo } },
  ]
}