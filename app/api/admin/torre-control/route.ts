import { compararParadas } from '@/lib/tramo-visible'
import { UBICACION_LOCAL } from '@/lib/ubicacion'
import { notificarCambioCadete } from '@/lib/cadetes-broadcast'
// ─────────────────────────────────────────────────────
// app/api/admin/torre-control/route.ts
// Obtiene la ubicación en vivo de todos los cadetes y sus pedidos activos.
// Permite apagar manualmente el GPS de un cadete desde Torre de Control.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { unirConsultas } from '@/lib/consumo'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerSesion } from '@/lib/auth-server'
import { responderError } from '@/lib/api-error'
import { obtenerDeCache, guardarEnCache, invalidarCache } from '@/lib/cache-servidor'
import { canalesFlota, registrarOyente } from '@/lib/gps-viaje'

// Varias pestañas de /cadeteria abiertas comparten una sola tanda de
// consultas. Más corta que el poll (8 s): una sola pestaña no pierde frescura.
const CACHE_KEY_TORRE = 'torre_control'
const TTL_TORRE_SEG = 8

function crearEtag(torreData: unknown[]) {
  // segundos_offline cambia aunque la base no haya cambiado. Se excluye del
  // fingerprint para que el polling pueda responder 304 de forma estable.
  const estable = torreData.map((cadete: any) => ({
    ...cadete,
    segundos_offline: undefined,
  }))
  const hash = createHash('sha1').update(JSON.stringify(estable)).digest('hex')
  return `"${hash}"`
}

type DatosTorre = { cuerpo: string; etag: string }
const consultarTorre = unirConsultas<DatosTorre>()

export async function GET(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || sesion.rol !== 'admin') {
      return NextResponse.json({ error: 'Acceso denegado' }, { status: 401 })
    }

    // Que el panel de cadetería esté consultando ya significa que hay alguien
    // mirando la flota: renueva la escucha sin un aviso extra.
    registrarOyente('flota')
    const { cuerpo, etag } = obtenerDeCache<DatosTorre>(CACHE_KEY_TORRE)
      ?? await consultarTorre(CACHE_KEY_TORRE, cargarTorre)
    // El nombre del canal en vivo de la flota va en una cabecera y nunca en el
    // cuerpo: el cuerpo se cachea y firma el ETag, y el nombre cambia por día.
    // Solo esta ruta, con sesión de administrador, lo entrega.
    const headers = { ETag: etag, 'Cache-Control': 'private, no-cache, max-age=0', 'X-Canal-Flota': canalesFlota().join(',') }
    if (request.headers.get('if-none-match') === etag) {
      return new NextResponse(null, { status: 304, headers })
    }
    return new NextResponse(cuerpo, { headers: { ...headers, 'Content-Type': 'application/json' } })
  } catch (error) {
    console.error('[API Torre Control] Error:', error)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}

async function cargarTorre(): Promise<DatosTorre> {
    const supabase = obtenerSupabaseAdmin()

    // Las tres consultas son independientes. Ejecutarlas en paralelo reduce la
    // latencia total del polling al tiempo de la consulta más lenta, en lugar
    // de sumar las tres latencias.
    const [cadetesResult, usuariosResult, pedidosResult] = await Promise.all([
      supabase
        .from('cadetes')
        .select('id, lat, lng, gps_activo, bateria, updated_at, speed, heading, accuracy'),
      supabase
        .from('usuarios')
        .select('usuario, nombre, rol')
        .eq('rol', 'cadete'),
      supabase
        .from('pedidos')
        .select('id, cliente, direccion, coordenadas, estado, total, cadete_id, cadete_nombre, created_at, orden_entrega')
        .in('estado', ['listo', 'en_camino'])
        .eq('archivado', false),
    ])

    if (cadetesResult.error) throw cadetesResult.error
    if (usuariosResult.error) throw usuariosResult.error
    if (pedidosResult.error) throw pedidosResult.error

    const cadetesData = cadetesResult.data
    const usuariosData = usuariosResult.data
    const pedidosData = pedidosResult.data

    // 4. Combinar datos: Todos los usuarios cadetes + cualquier registro en tabla cadetes
    const cadetesMap = new Map<string, any>()
    const usuariosPorId = new Map(
      (usuariosData || []).map((usuario: any) => [String(usuario.usuario || '').toLowerCase(), usuario])
    )
    const pedidosPorCadete = new Map<string, any[]>()

    for (const pedido of pedidosData || []) {
      const idCadete = String(pedido.cadete_id || '').toLowerCase()
      if (!idCadete) continue
      const pedidos = pedidosPorCadete.get(idCadete) || []
      pedidos.push(pedido)
      pedidosPorCadete.set(idCadete, pedidos)
    }

    // Cada grupo se ordena una sola vez antes de construir la respuesta.
    // Además de ser más explícito, evita ordenar dentro del map de cadetes.
    for (const pedidos of pedidosPorCadete.values()) {
      pedidos.sort((a,b)=>compararParadas(a,b,UBICACION_LOCAL))
    }

    // Agregar todos los usuarios con rol cadete
    for (const u of usuariosData || []) {
      const idLower = String(u.usuario || '').toLowerCase()
      cadetesMap.set(idLower, {
        id: u.usuario,
        nombre: u.nombre || u.usuario,
      })
    }

    // Agregar o enriquecer con todos los registros de la tabla cadetes
    for (const c of (cadetesData || []) as any[]) {
      const idLower = String(c.id || '').toLowerCase()
      const u = usuariosPorId.get(idLower)
      const entry = cadetesMap.get(idLower) || {
        id: c.id,
        nombre: u?.nombre || c.nombre || c.id,
      }
      entry.cadeteDb = c
      cadetesMap.set(idLower, entry)
    }

    const ahora = Date.now()
    const torreData = Array.from(cadetesMap.values()).map((entry) => {
      const cadete = entry.cadeteDb
      const idLower = String(entry.id || '').toLowerCase()
      
      // Buscar todos los pedidos activos asignados al cadete
      const pedidosCadete = pedidosPorCadete.get(idLower) || []

      const pedidosActivos = pedidosCadete.map((p: any, idx: number) => {
        let coords: { latitud: number; longitud: number } | null = null
        if (
          p.coordenadas &&
          typeof p.coordenadas === 'object' &&
          Number.isFinite(Number(p.coordenadas.latitud)) &&
          Number.isFinite(Number(p.coordenadas.longitud))
        ) {
          coords = {
            latitud: Number(p.coordenadas.latitud),
            longitud: Number(p.coordenadas.longitud),
          }
        }
        return {
          ...p,
          parada_num: idx + 1,
          coordenadas: coords,
        }
      })

      const pedidoActivo = pedidosActivos[0] || null

      const updatedAt = cadete?.updated_at ? new Date(cadete.updated_at).getTime() : 0
      const haceSegundos = updatedAt ? (ahora - updatedAt) / 1000 : 999999
      const numLat = cadete?.lat != null ? Number(cadete.lat) : null
      const numLng = cadete?.lng != null ? Number(cadete.lng) : null
      const tieneCoordsValidas = numLat !== null && numLng !== null && Number.isFinite(numLat) && Number.isFinite(numLng)
      // Online si reportó en los últimos 3 minutos y gps_activo es true con coordenadas válidas
      const gpsActivo = Boolean(cadete?.gps_activo && haceSegundos < 180 && tieneCoordsValidas)

      return {
        id: entry.id,
        nombre: entry.nombre,
        lat: tieneCoordsValidas ? numLat : null,
        lng: tieneCoordsValidas ? numLng : null,
        accuracy: cadete?.accuracy??null,
        speed: cadete?.speed != null && Number.isFinite(Number(cadete.speed)) ? Number(cadete.speed) : null,
        heading: cadete?.heading != null && Number.isFinite(Number(cadete.heading)) ? Number(cadete.heading) : null,
        gps_activo: gpsActivo,
        gps_activo_db: Boolean(cadete?.gps_activo),
        bateria: cadete?.bateria != null && Number.isFinite(Number(cadete.bateria)) ? Number(cadete.bateria) : null,
        updated_at: cadete?.updated_at ?? null,
        segundos_offline: updatedAt ? Math.floor(haceSegundos) : null,
        pedidoActivo: pedidoActivo,
        pedidosActivos: pedidosActivos,
      }
    })

    // Ordenar: primero los que tienen GPS activo, luego por última actualización
    torreData.sort((a: any, b: any) => {
      if (a.gps_activo && !b.gps_activo) return -1
      if (!a.gps_activo && b.gps_activo) return 1
      const dateA = a.updated_at ? new Date(a.updated_at).getTime() : 0
      const dateB = b.updated_at ? new Date(b.updated_at).getTime() : 0
      return dateB - dateA
    })

    const respuesta = { cuerpo: JSON.stringify(torreData), etag: crearEtag(torreData) }
    guardarEnCache(CACHE_KEY_TORRE, respuesta, TTL_TORRE_SEG)
    return respuesta
}

// ── POST: Apagar manualmente el GPS de un cadete (Kill Switch Admin) ──────────
export async function POST(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || sesion.rol !== 'admin') {
      return NextResponse.json(
        { error: 'Acceso denegado. Operación reservada para administradores.' },
        { status: 403 }
      )
    }

    const body = await request.json()
    const { cadeteId, accion } = body || {}

    if (!cadeteId || accion !== 'apagar_gps') {
      return NextResponse.json(
        { error: 'Parámetros inválidos. Solo se permite apagar el GPS.' },
        { status: 400 }
      )
    }

    const supabase = obtenerSupabaseAdmin()
    const idNormalizado = String(cadeteId).trim().toLowerCase()

    // Forzar gps_activo a false y registrar orden de apagado remoto
    const { error } = await supabase
      .from('cadetes')
      .update({
        gps_activo: false,
        apagado_por_admin: true,
        updated_at: new Date().toISOString()
      })
      .ilike('id', idNormalizado)

    if (error) {
      console.error('[API Torre Control POST] Error al apagar GPS:', error.message)
      return responderError(error, { contexto: '[API Torre Control POST] apagando GPS' })
    }

    // El kill switch tiene que verse en el panel sin esperar a que venza la caché.
    invalidarCache(CACHE_KEY_TORRE)
    invalidarCache('cadetes:lista')
    invalidarCache('gps:punto:'+idNormalizado)
    invalidarCache('gps:guardado:'+idNormalizado)
    await notificarCambioCadete(idNormalizado,'turno')

    return NextResponse.json({
      ok: true,
      mensaje: `GPS apagado manualmente para el cadete ${cadeteId}`
    })
  } catch (err: any) {
    console.error('[API Torre Control POST]:', err)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}
