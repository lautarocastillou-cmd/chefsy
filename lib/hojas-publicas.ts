// Sólo las láminas públicas versionadas por el cargador de Chefsy son inmutables.
export function nombreHojaValido(nombre: string) {
  return /^carta_[0-9]{13}_[a-z0-9]{1,16}\.(webp|jpg|jpeg|png)$/.test(nombre)
}

export function urlHojaPublica(url: string, origen = process.env.NEXT_PUBLIC_SUPABASE_URL) {
  if (!origen) return url
  const prefijo = origen.replace(/\/$/, '') + '/storage/v1/object/public/images/'
  if (!url.startsWith(prefijo)) return url
  const nombre = url.slice(prefijo.length)
  return nombreHojaValido(nombre) ? '/carta/hojas/' + nombre : url
}

export async function servirHoja(nombre: string, origen: string | undefined, descargar = fetch) {
  const fallo = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } })
  if (!nombreHojaValido(nombre) || !origen) return fallo(404)
  try {
    const url = origen.replace(/\/$/, '') + '/storage/v1/object/public/images/' + nombre
    const res = await descargar(url, { redirect: 'error', signal: AbortSignal.timeout(9000) })
    const tipo = res.headers.get('content-type')?.split(';')[0].trim()
    if (res.status !== 200 || !res.body || !tipo || !/^image\/(webp|jpeg|png)$/.test(tipo)) {
      await res.body?.cancel()
      return fallo(res.status === 404 ? 404 : 502)
    }
    return new Response(res.body, { headers: {
      'Content-Type': tipo,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Vercel-CDN-Cache-Control': 'public, s-maxage=31536000',
    } })
  } catch {
    return fallo(502)
  }
}
