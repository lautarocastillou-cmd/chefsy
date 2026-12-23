// El dispositivo puede cambiar de cuenta. Las entregas nunca se guardan
// en la cola offline compartida ni se confirman con una redirección al login.
export async function confirmarReparto(
  pedido: { id: string; estado: string; cadete_id?: string | null },
  cambios: { estado: string },
  enviar = fetch,
) {
  const limite = new AbortController()
  const timer = setTimeout(() => limite.abort(), 12000)
  try {
    const respuesta = await enviar('/api/admin/pedidos', {
      method: 'POST', redirect: 'error', signal: limite.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...cambios, accion: 'actualizar_estado', id: pedido.id,
        previo: pedido.estado, asignado: pedido.cadete_id ?? null,
      }),
    })
    if (!respuesta.ok || respuesta.redirected || (await respuesta.json())?.ok !== true) {
      throw new Error('Chefsy no confirmó el estado del pedido.')
    }
  } finally {
    clearTimeout(timer)
  }
}
