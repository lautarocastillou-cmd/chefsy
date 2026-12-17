export function endpoint(origen) {
  return direccion(origen, '/api/puntos/bot')
}

export function endpointEstado(origen) {
  return direccion(origen, '/api/puntos/bot/estado')
}

function direccion(origen, ruta) {
  const url = new URL(origen)
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) {
    throw new Error('Usá el origen HTTPS de Chefsy o localhost para pruebas.')
  }
  return new URL(ruta, url)
}

export async function enviarSiguiente(client, api) {
  const envio = await api({ accion: 'siguiente' })
  if (!envio) return false
  const { telefono, mensaje, referencia, token } = envio
  if (!/^\d{10}$/.test(telefono) || !mensaje || !token) throw new Error('Solicitud inválida')
  const destino = await client.getNumberId('549' + telefono)
  const id = destino?._serialized
  let numero = id
  if (/^\d+@lid$/.test(id)) {
    const [par] = await client.getContactLidAndPhone([id])
    numero = par?.lid === id ? par.pn : null
  }
  if (numero !== '549' + telefono + '@c.us' && numero !== '54' + telefono + '@c.us') {
    throw new Error('Número sin WhatsApp')
  }
  const enviado = await client.sendMessage(id, mensaje, { linkPreview: false, sendSeen: false })
  if (!enviado) throw new Error('Envío sin confirmar')
  const confirmar = () => api({ accion: 'confirmar', referencia, token })
  // Si se pierde la respuesta del servidor, repetir solo la confirmación idempotente.
  try {
    await confirmar()
  } catch (error) {
    if (!referencia.startsWith('aviso-')) throw error
    await confirmar()
  }
  return true
}
