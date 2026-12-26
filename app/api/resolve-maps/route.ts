import { NextResponse } from 'next/server'
import { buscarDireccionPorCoordenadas } from '@/lib/ubicacion'
import { obtenerIpCliente, verificarRateLimit } from '@/lib/rate-limit'
import { crearProxyOsrm, type ResultadoProxyOsrm } from '@/lib/osrm-servidor'
import { normalizarCoordenadasRuta } from '@/lib/rutas-comun'

function extraerCoordenadasDeUrl(rawUrl: string) {
  if (!rawUrl) return null
  let url = rawUrl
  try {
    url = decodeURIComponent(rawUrl)
  } catch {}

  // 1. Intentar extraer coordenadas específicas del pin (formato data de Google Maps !3d...!4d)
  const match3d4d = url.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/)
  if (match3d4d) {
    return { latitud: parseFloat(match3d4d[1]), longitud: parseFloat(match3d4d[2]) }
  }

  // 2. Buscar formato q=lat,lng o query=lat,lng (ej: q=-28.4593648%2C-65.7796141)
  const matchQ = url.match(/[?&](?:q|query)=(-?\d+\.\d+)\s*(?:,|%2[cC])\s*(-?\d+\.\d+)/i)
  if (matchQ) {
    return { latitud: parseFloat(matchQ[1]), longitud: parseFloat(matchQ[2]) }
  }

  // 3. Buscar formato daddr=lat,lng (ej: daddr=-28.468200,-65.782100)
  const matchDaddr = url.match(/[?&]daddr=(-?\d+\.\d+)\s*(?:,|%2[cC])\s*(-?\d+\.\d+)/i)
  if (matchDaddr) {
    return { latitud: parseFloat(matchDaddr[1]), longitud: parseFloat(matchDaddr[2]) }
  }

  // 4. Buscar formato ll=lat,lng / center=lat,lng / sll=lat,lng
  const matchLl = url.match(/[?&](?:ll|sll|center)=(-?\d+\.\d+)\s*(?:,|%2[cC])\s*(-?\d+\.\d+)/i)
  if (matchLl) {
    return { latitud: parseFloat(matchLl[1]), longitud: parseFloat(matchLl[2]) }
  }

  // 5. Formato /place/lat,lng o /dir/.../lat,lng
  const matchPath = url.match(/\/(?:place|dir)\/(?:[^\/]+\/)?(-?\d+\.\d+)\s*(?:,|%2[cC])\s*(-?\d+\.\d+)/i)
  if (matchPath) {
    return { latitud: parseFloat(matchPath[1]), longitud: parseFloat(matchPath[2]) }
  }

  // 6. Buscar formato @lat,lng (fallback)
  const matchAt = url.match(/@(-?\d+\.\d+)\s*(?:,|%2[cC])\s*(-?\d+\.\d+)/i)
  if (matchAt) {
    return { latitud: parseFloat(matchAt[1]), longitud: parseFloat(matchAt[2]) }
  }

  return null
}

// Simplificación de coordenadas GeoJSON [lon, lat] antes de enviar por red
function simplificarGeoJSON(coordinates: [number, number][], toleranciaMetros = 4.0): [number, number][] {
  if (!coordinates || coordinates.length <= 2) return coordinates

  const M = 111320
  const cosLat = Math.cos((coordinates[0][1] * Math.PI) / 180)

  const distPerp = (p: [number, number], a: [number, number], b: [number, number]) => {
    const ax = (b[1] - a[1]) * M // latitud delta
    const ay = (b[0] - a[0]) * M * cosLat // longitud delta
    const lenSq = ax * ax + ay * ay
    if (lenSq === 0) {
      const dx = (p[1] - a[1]) * M
      const dy = (p[0] - a[0]) * M * cosLat
      return Math.sqrt(dx * dx + dy * dy)
    }
    const px = (p[1] - a[1]) * M
    const py = (p[0] - a[0]) * M * cosLat
    const t = Math.max(0, Math.min(1, (px * ax + py * ay) / lenSq))
    const projX = t * ax
    const projY = t * ay
    const dx = px - projX
    const dy = py - projY
    return Math.sqrt(dx * dx + dy * dy)
  }

  const rdp = (pts: [number, number][]): [number, number][] => {
    if (pts.length <= 2) return pts
    let maxDist = 0
    let indexMax = 0
    const start = pts[0]
    const end = pts[pts.length - 1]
    for (let i = 1; i < pts.length - 1; i++) {
      const dist = distPerp(pts[i], start, end)
      if (dist > maxDist) {
        maxDist = dist
        indexMax = i
      }
    }
    if (maxDist > toleranciaMetros) {
      const izq = rdp(pts.slice(0, indexMax + 1))
      const der = rdp(pts.slice(indexMax))
      return izq.slice(0, -1).concat(der)
    }
    return [start, end]
  }

  return rdp(coordinates)
}

// Instancia única por proceso/instancia de Vercel. El caché y los circuitos
// son locales a esta instancia; no se comparten entre regiones ni regiones frías.
const proxyOsrm = crearProxyOsrm({ simplificarGeometria: simplificarGeoJSON })

function cabecerasDiagnostico(resultado: ResultadoProxyOsrm): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Chefsy-Ruta-Estado': resultado.estado,
    'X-Chefsy-Ruta-Proveedor': resultado.proveedor,
    'X-Chefsy-Cache': resultado.cache,
    'X-Chefsy-Ruta-Intentos': String(resultado.intentos),
    'Server-Timing': `chefsy-ruta;dur=${Math.round(resultado.duracionMs)}`,
  }
  if (resultado.permanente) headers['X-Chefsy-Ruta-Permanente'] = '1'
  if (resultado.falloPrincipal) headers['X-Chefsy-Ruta-Fallo-Principal'] = resultado.falloPrincipal
  if (resultado.retryAfterMs && resultado.retryAfterMs > 0) {
    headers['Retry-After'] = String(Math.max(1, Math.ceil(resultado.retryAfterMs / 1000)))
  }
  return headers
}

function leerCoordenadasRuta(searchParams: URLSearchParams): { coordenadas?: [number, number][]; error?: NextResponse } {
  const waypointsParam = searchParams.get('puntos') || searchParams.get('waypoints')
  if (waypointsParam) {
    const partes = waypointsParam.split(';').map(p => p.trim()).filter(Boolean)
    if (partes.length > 25) {
      return { error: NextResponse.json({ error: 'Excedido el límite máximo de 25 puntos de ruta.' }, { status: 400 }) }
    }
    if (partes.length < 2) {
      return { error: NextResponse.json({ error: 'Se requieren al menos dos puntos de ruta.' }, { status: 400 }) }
    }
    const crudas: [number, number][] = []
    for (const parte of partes) {
      const campos = parte.split(',')
      if (campos.length !== 2 || campos.some(c => !c.trim())) {
        return { error: NextResponse.json({ error: 'Coordenadas inválidas.' }, { status: 400 }) }
      }
      const lon = Number(campos[0])
      const lat = Number(campos[1])
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
        return { error: NextResponse.json({ error: 'Coordenadas inválidas.' }, { status: 400 }) }
      }
      crudas.push([lon, lat])
    }
    const coordenadas = normalizarCoordenadasRuta(crudas)
    if (!coordenadas) {
      return { error: NextResponse.json({ error: 'Coordenadas inválidas.' }, { status: 400 }) }
    }
    return { coordenadas }
  }

  const origenLon = searchParams.get('origenLon')
  const origenLat = searchParams.get('origenLat')
  const destinoLon = searchParams.get('destinoLon')
  const destinoLat = searchParams.get('destinoLat')
  if (origenLon !== null && origenLat !== null && destinoLon !== null && destinoLat !== null) {
    const crudas: [number, number][] = [
      [Number(origenLon.trim() || NaN), Number(origenLat.trim() || NaN)],
      [Number(destinoLon.trim() || NaN), Number(destinoLat.trim() || NaN)],
    ]
    const coordenadas = normalizarCoordenadasRuta(crudas)
    if (!coordenadas) {
      return { error: NextResponse.json({ error: 'Coordenadas inválidas.' }, { status: 400 }) }
    }
    return { coordenadas }
  }
  return {}
}

export async function GET(request: Request) {
  // Rate limiting por IP: máx 60 solicitudes por minuto para proteger OSRM y CPU
  const ip = obtenerIpCliente(request)
  const rateCheck = verificarRateLimit(`resolve-maps:${ip}`, 60, 60)
  if (!rateCheck.permitido) {
    return NextResponse.json(
      { error: 'Demasiadas solicitudes de mapa. Esperá unos segundos.' },
      { status: 429, headers: { 'Retry-After': String(rateCheck.segundosParaReset) } }
    )
  }

  const { searchParams } = new URL(request.url)
  const urlParam = searchParams.get('url')

  // -- PROXY OSRM (Soporta origen/destino individual y multi-paradas con puntos) --
  const lectura = leerCoordenadasRuta(searchParams)
  if (lectura.error) return lectura.error
  if (lectura.coordenadas) {
    const conGeometria = searchParams.get('geometria') === 'true' || searchParams.get('overview') === 'full'
    const resultado = await proxyOsrm.resolverRuta({
      coordenadas: lectura.coordenadas,
      conGeometria,
      signal: request.signal,
    })
    const cabeceras = cabecerasDiagnostico(resultado)

    if (resultado.estado === 'ok' && typeof resultado.distance === 'number') {
      const payload: { distance: number; coordinates?: [number, number][] } = {
        distance: resultado.distance,
      }
      if (conGeometria && resultado.coordinates) payload.coordinates = resultado.coordinates
      return NextResponse.json(payload, {
        status: 200,
        headers: {
          ...cabeceras,
          // Privado: la URL contiene coordenadas sensibles del cliente. La
          // reutilización se mantiene en la caché en memoria del servidor y
          // en la caché del navegador, sin exponerla a cachés compartidas.
          'Cache-Control': `private, max-age=${conGeometria ? 300 : 86400}`,
        },
      })
    }

    const status = resultado.estado === 'circuito'
      ? 503
      : resultado.estado === 'cancelada'
        ? 499
        : 502
    return NextResponse.json(
      { error: 'No se pudo calcular la ruta' },
      { status, headers: { ...cabeceras, 'Cache-Control': 'no-store' } },
    )
  }
  // -- FIN PROXY OSRM --

  if (!urlParam) {
    return NextResponse.json({ error: 'URL o coordenadas no provistas.' }, { status: 400 })
  }

  const DOMINIOS_PERMITIDOS = ['maps.google.com', 'goo.gl', 'maps.app.goo.gl', 'www.google.com', 'g.page']
  try {
    const parsedUrl = new URL(urlParam)
    if (!DOMINIOS_PERMITIDOS.includes(parsedUrl.hostname)) {
      return NextResponse.json({ error: 'Dominio no permitido.' }, { status: 400 })
    }
  } catch {
    return NextResponse.json({ error: 'URL inválida.' }, { status: 400 })
  }

  const responderConDireccion = async (coords: { latitud: number; longitud: number }) => {
    let direccion: string | undefined
    try {
      const encontrada = await buscarDireccionPorCoordenadas(coords)
      if (encontrada) direccion = encontrada
    } catch (_) {}
    return NextResponse.json({
      ...coords,
      direccion,
    })
  }

  try {
    let currentUrl = urlParam
    let coordinates = extraerCoordenadasDeUrl(currentUrl)

    // Si ya tiene coordenadas en la URL inicial, devolverlas de inmediato
    if (coordinates) {
      return await responderConDireccion(coordinates)
    }

    // Seguir redirecciones manualmente buscando las coordenadas en cada hop
    const maxRedirects = 10
    for (let i = 0; i < maxRedirects; i++) {
      const respuesta = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      })

      // Verificar si hay redirección (3xx)
      if (respuesta.status >= 300 && respuesta.status < 400) {
        const location = respuesta.headers.get('location')
        if (location) {
          // Si es una redirección relativa
          if (!location.startsWith('http')) {
            const parsed = new URL(currentUrl)
            currentUrl = parsed.protocol + '//' + parsed.host + location
          } else {
            currentUrl = location
          }

          // Intentar extraer coordenadas de la nueva URL
          coordinates = extraerCoordenadasDeUrl(currentUrl)
          if (coordinates) {
            return await responderConDireccion(coordinates)
          }
          continue
        }
      }
      
      // Si no es un redirect o no hay Location header, paramos
      break
    }

    // Si salimos del bucle y no encontramos coordenadas, intentar con redirect: 'follow'
    // como último recurso (por si acaso el backend es un redirect por JS)
    if (!coordinates) {
      const finalRes = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      })
      coordinates = extraerCoordenadasDeUrl(finalRes.url)
    }

    if (coordinates) {
      return await responderConDireccion(coordinates)
    }

    return NextResponse.json(
      { error: 'No se pudieron extraer coordenadas de la ubicación de Google Maps.' },
      { status: 422 }
    )
  } catch (error: any) {
    console.error('Error resolviendo URL acortada de Google Maps:', error)
    return NextResponse.json(
      { error: 'Error al intentar resolver la dirección de Google Maps en el servidor.' },
      { status: 500 }
    )
  }
}
