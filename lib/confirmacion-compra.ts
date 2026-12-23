export function idPedidoCarta() {
  if (typeof crypto.randomUUID === 'function') return 'carta-' + crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return 'carta-' + [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')
}

export function pedidoConfirmado(data: {ok?: unknown; id?: unknown} | null, id: string) {
  return data?.ok === true && data.id === id
}

export function alternativaWhatsApp(enlace: string) {
  try {
    const url = new URL(enlace)
    const numero = url.pathname.slice(1)
    const texto = url.searchParams.get('text')
    if (url.origin !== 'https://wa.me' || !/^\d{6,15}$/.test(numero) || !texto) return null
    return { numero, texto, app: 'whatsapp://send?phone=' + numero + '&text=' + encodeURIComponent(texto) }
  } catch {
    return null
  }
}
