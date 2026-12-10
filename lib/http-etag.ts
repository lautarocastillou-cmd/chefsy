import { createHash } from 'node:crypto'

export function crearEtag(valor: unknown): string {
  return '"' + createHash('sha1').update(typeof valor === 'string' ? valor : JSON.stringify(valor)).digest('hex') + '"'
}

export function coincideIfNoneMatch(request: Request, etag: string): boolean {
  const inm = request.headers.get('if-none-match')
  if (!inm) return false
  return inm.split(',').map((s) => s.trim()).some((c) => c === etag || c === 'W/' + etag || c === '*')
}
