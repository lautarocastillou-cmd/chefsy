// Solo el identificador del remitente de WhatsApp determina el destino.
export async function responder(client, msg, emitir) {
  if (msg.type !== 'chat' || msg.fromMe || msg.broadcast || msg.isForwarded || msg.isStatus ||
      msg.hasQuotedMsg || msg.hasMedia || typeof msg.body !== 'string' || msg.body.length > 12000) return
  const texto = msg.body.trim().replaceAll('\r\n','\n')
  const compra = /\n\n¡Hola! Quiero registrarme en Chefsitos\.\nSolicitud Chefsitos: ([A-Z0-9]{4}-[0-9]{2})$/.exec(texto)
  const solicitud = /^Hola, quiero verificar mi WhatsApp en Chefsitos\.\n\nSolicitud Chefsitos: ([A-Z0-9]{4}-[0-9]{2})\nTeléfono: (\d{10})(?:\nAutorización del local: https?:\/\/\S+)?\n\nGracias!$/.exec(texto)
  if (!solicitud && !compra) return
  let origen = msg.from
  if (/^\d+@lid$/.test(origen)) {
    const ids = await client.getContactLidAndPhone([origen])
    origen = ids.find(id => id.lid === msg.from)?.pn
  }
  const movil = /^549?(\d{10})@c\.us$/.exec(origen)
  if (!movil || (solicitud && movil[1] !== solicitud[2])) return
  const mensaje = await emitir({ telefono: movil[1], referencia: (compra || solicitud)[1] })
  if (mensaje) await client.sendMessage(msg.from, mensaje, { sendSeen: false })
}

export function endpoint(origen) {
  const url = new URL(origen)
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) {
    throw new Error('Usá el origen HTTPS de Chefsy o localhost para pruebas.')
  }
  return new URL('/api/puntos/bot', url)
}
