// Formato limpio para tickets/comandas: solo números, sin símbolo de moneda,
// para que la fuente monoespaciada de la térmica no dibuje caracteres raros.

export function formatearMontoTicket(valor: number): string {
  return Math.round(Number(valor) || 0).toLocaleString('es-AR')
}

export function formatearHoraTicket(hora?: string | null): string {
  if (!hora) return ''
  const limpio = hora.trim().replace(/\s*(a\.?\s*m\.?|p\.?\s*m\.?|AM|PM)\.?\s*$/i, '')
  const partes = limpio.split(':')
  const h = Number(partes[0])
  const m = Number(partes[1] || 0)
  const esPM = /p\.?\s*m\.?|pm/i.test(hora)
  const esAM = /a\.?\s*m\.?|am/i.test(hora)
  if (!Number.isFinite(h)) return limpio
  let hh = h
  if (esPM && hh < 12) hh += 12
  if (esAM && hh === 12) hh = 0
  return String(hh).padStart(2, '0') + ':' + String(Number.isFinite(m) ? m : 0).padStart(2, '0')
}
