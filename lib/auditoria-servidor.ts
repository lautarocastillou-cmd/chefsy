// ─────────────────────────────────────────────────────
// lib/auditoria-servidor.ts
// Helpers compartidos entre los endpoints de auditoría y caja.
// ─────────────────────────────────────────────────────

export function esErrorColumnaInexistente(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const err = error as { code?: string; message?: string; details?: string }
  const code = (err.code || '').toUpperCase()
  const msg = `${err.message || ''} ${err.details || ''}`.toLowerCase()
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('column') &&
      (msg.includes('does not exist') ||
        msg.includes('schema cache') ||
        msg.includes('could not find')))
  )
}

export function esErrorTablaInexistente(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  if (esErrorColumnaInexistente(error)) return false
  const err = error as { code?: string; message?: string; details?: string }
  const code = (err.code || '').toUpperCase()
  const msg = `${err.message || ''} ${err.details || ''}`.toLowerCase()
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('could not find the table')
  )
}

export function esFechaValidaYYYYMMDD(valor: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor)
  if (!m) return false
  const [, anio, mes, dia] = m
  const d = new Date(Number(anio), Number(mes) - 1, Number(dia))
  return (
    d.getFullYear() === Number(anio) &&
    d.getMonth() === Number(mes) - 1 &&
    d.getDate() === Number(dia)
  )
}

export function sumarDiasFecha(fechaStr: string, dias: number): string {
  const [y, m, d] = fechaStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + dias))
  const anio = dt.getUTCFullYear()
  const mes = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dia = String(dt.getUTCDate()).padStart(2, '0')
  return `${anio}-${mes}-${dia}`
}
