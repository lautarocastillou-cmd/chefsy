import { guardarEnCache, obtenerDeCache, invalidarCache } from '@/lib/cache-servidor'
import { prepararGps, avisarGps } from '@/lib/gps-viaje'
import { registrarTramo } from '@/lib/tramo-cadete'
import { NextResponse } from 'next/server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerSesion } from '@/lib/auth-server'
import { notificarCambioCadete } from '@/lib/cadetes-broadcast'

// ── GET: Obtener lista de cadetes con estado GPS/Turno en tiempo real ────────
export async function GET(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || sesion.rol !== 'admin') {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
    }

    const lista=obtenerDeCache<unknown[]>('cadetes:lista')
    if(lista && !new URL(request.url).searchParams.has('actual')) return NextResponse.json(lista,{headers:{'Cache-Control':'private, no-store'}})
    const supabase = obtenerSupabaseAdmin()

    // 1. Obtener usuarios con rol cadete
    const { data: usuarios, error: errUsuarios } = await supabase
      .from('usuarios')
      .select('usuario, nombre')
      .eq('rol', 'cadete')
      .order('nombre', { ascending: true })

    if (errUsuarios) throw errUsuarios

    // 2. Obtener estado de GPS / turno en vivo desde la tabla cadetes
    const { data: cadetesGPS, error: errorGps } = await supabase
      .from('cadetes')
      .select('id, gps_activo, lat, lng, updated_at, bateria')
    if (errorGps) throw errorGps

    const gpsMap = new Map<string, any>()
    for (const c of (cadetesGPS || []) as any[]) {
      gpsMap.set(String(c.id || '').toLowerCase(), c)
    }

    // Umbral para considerar que un cadete está "en vivo" (reportó GPS recientemente).
    // Debe coincidir con el criterio de /api/admin/torre-control (180 s) para que el
    // selector de cadetes de pedidos y la pantalla /cadeteria muestren el mismo estado.
    const UMBRAL_ONLINE_SEG = 180
    // Safari suspende el GPS en segundo plano. Mismo margen que la
    // reanudación de useGpsReparto, sin prolongar la vigencia del punto.
    const MARGEN_ASIGNACION_SEG = 30 * 60
    const ahora = Date.now()

    // 3. Mapear con información de turno / GPS
    const cadetes = (usuarios || []).map((u: any) => {
      const infoGps = gpsMap.get(String(u.usuario || '').toLowerCase())
      const updatedAt = infoGps?.updated_at ? new Date(infoGps.updated_at).getTime() : 0
      const haceSegundos = updatedAt ? (ahora - updatedAt) / 1000 : 999999
      const numLat = infoGps?.lat != null ? Number(infoGps.lat) : null
      const numLng = infoGps?.lng != null ? Number(infoGps.lng) : null
      const tieneCoordsValidas =
        numLat !== null && numLng !== null && Number.isFinite(numLat) && Number.isFinite(numLng)
      // Online si reportó en los últimos 3 minutos, gps_activo es true y tiene coordenadas válidas.
      // Solo leer el booleano de la BD (como se hacía antes) muestra online a cadetes que
      // dejaron de emitir posición hace rato, lo que desincronizaba el selector con /cadeteria.
      const turnoAbierto = infoGps?.gps_activo === true && tieneCoordsValidas && haceSegundos >= 0
      const gpsActivo = turnoAbierto && haceSegundos < UMBRAL_ONLINE_SEG

      return {
        id: u.usuario,
        nombre: u.nombre,
        gps_activo: gpsActivo,
        asignable: turnoAbierto && haceSegundos < MARGEN_ASIGNACION_SEG,
        online: gpsActivo,
        segundos_offline: updatedAt ? Math.floor(haceSegundos) : null,
        bateria: infoGps?.bateria ?? null,
        lat: tieneCoordsValidas ? numLat : null,
        lng: tieneCoordsValidas ? numLng : null,
        updated_at: infoGps?.updated_at ?? null,
      }
    })

    if(cadetesGPS) guardarEnCache('cadetes:lista',cadetes,10)
    return NextResponse.json(cadetes,{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('[API Cadetes] Error GET:', error)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}

function esCoordenadaValida(lat: any, lng: any): boolean {
  if (lat === null || lat === undefined || lat === '' || typeof lat === 'boolean') return false
  if (lng === null || lng === undefined || lng === '' || typeof lng === 'boolean') return false
  const nLat = Number(lat)
  const nLng = Number(lng)
  return Number.isFinite(nLat) && Number.isFinite(nLng) && nLat >= -90 && nLat <= 90 && nLng >= -180 && nLng <= 180
}

// ── POST: Actualizar posición GPS del cadete autenticado ─────────────────────
export async function POST(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || (sesion.rol !== 'cadete' && sesion.rol !== 'admin')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }

    const body = await request.json()
    const { lat, lng, gps_activo, heading, speed, accuracy } = body || {}
    const cadeteId = String(sesion.usuario).trim().toLowerCase()
    const numero = (v: unknown) => typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN
    const extrasGps = {
      rumbo: Number.isFinite(numero(heading)) ? numero(heading) : null,
      velocidad: Number.isFinite(numero(speed)) ? numero(speed) : null,
      precision: Number.isFinite(numero(accuracy)) ? Number(accuracy) : null,
    }

    const supabase = obtenerSupabaseAdmin()
    const camposActualizar: any = {
      id: cadeteId,
      nombre: sesion.nombre || cadeteId,
      activo: true,
      updated_at: new Date().toISOString(),
    }

    const coordenadasValidas = esCoordenadaValida(lat, lng)

    if (coordenadasValidas) {
      camposActualizar.lat = Number(lat)
      camposActualizar.lng = Number(lng)
    }

    if (gps_activo !== undefined) {
      camposActualizar.gps_activo = Boolean(gps_activo)
    }

    const web = sesion.rol === 'cadete'
    const inicio = web && body.iniciar === true && gps_activo === true
    if (web && (typeof gps_activo !== 'boolean' || (gps_activo && !coordenadasValidas))) {
      return NextResponse.json({ error: 'Posicion incompleta' }, { status: 400 })
    }
    if (web && body.usuario !== sesion.usuario) {
      return NextResponse.json({ error: 'Cambio de cuenta' }, { status: 403 })
    }
    if (inicio) camposActualizar.apagado_por_admin = false
    if (web && gps_activo) {
      camposActualizar.accuracy = extrasGps.precision
      camposActualizar.speed = extrasGps.velocidad
      camposActualizar.heading = extrasGps.rumbo
    }
    const plan = gps_activo===true && coordenadasValidas
      ? await prepararGps(supabase,cadeteId,Number(lat),Number(lng)) : null
    const clave='gps:guardado:'+cadeteId
    if(gps_activo===false) {
      invalidarCache(clave)
      invalidarCache('gps:punto:'+cadeteId)
    }
    // Con un viaje en camino la muestra se publica en vivo y la base se escribe
    // cada 8 s. Antes, apenas vencía esa ventana (caché de 8 s), volvía a
    // escribir: con la cadencia de 2 a 5 s del navegador, era casi cada muestra.
    // Sin viaje en camino no hay marca: el próximo arranque escribe desde el primer punto.
    if(!plan?.viajes.length) invalidarCache(clave)
    const haceMenosDeOchoSegundos = () => {
      const guardado = obtenerDeCache<{ t: number }>(clave)
      return Boolean(guardado && Date.now() - guardado.t < 8000)
    }
    if(!inicio && plan?.viajes.length && haceMenosDeOchoSegundos() && !body.bufferPuntos?.length){
      await avisarGps(cadeteId,Number(lat),Number(lng),plan,extrasGps)
      return NextResponse.json({ok:true,intervaloMs:plan.intervaloMs})
    }
    if (web && !inicio) {
      // Un ping tardio nunca puede volver a activar un turno cerrado en la torre.
      const { data, error } = await supabase.from('cadetes').update(camposActualizar)
        .eq('id', cadeteId).eq('gps_activo', true).select('id')
      if (error) throw error
      if (gps_activo && !data?.length) {
        invalidarCache(clave)
        return NextResponse.json({ ok: false, comando: 'apagar_gps' }, { status: 409 })
      }
    } else {
      const { error } = await supabase.from('cadetes').upsert(camposActualizar, { onConflict: 'id' })
      if (error) throw error
    }

    if(plan){
      guardarEnCache(clave,{t:Date.now()},8)
      await avisarGps(cadeteId,Number(lat),Number(lng),plan,extrasGps)
    }
    // Avisar al panel que este cadete se movió. Fire-and-forget: si falla, el
    // poll de respaldo de useCadetes lo recupera igual.
    invalidarCache('cadetes:lista')
    await notificarCambioCadete(cadeteId, inicio || gps_activo===false?'turno':'gps')

    // Grabar Breadcrumb Trail en pedidos en camino si el GPS está activo y las coordenadas son válidas
    if (Boolean(camposActualizar.gps_activo) && coordenadasValidas && (plan?.viajes.length || body.bufferPuntos?.length || plan?.intervaloMs!==45000)) {
      try {
        const ahoraIso = new Date().toISOString()
        const puntosAProcesar: Array<{ lat: number; lng: number; t: string; speed?: number | null }> = []

        if (Array.isArray(body.bufferPuntos) && body.bufferPuntos.length > 0) {
          const bufferSeguro = body.bufferPuntos.slice(-100)
          for (const p of bufferSeguro) {
            if (esCoordenadaValida(p?.lat, p?.lng)) {
              puntosAProcesar.push({
                lat: Number(p.lat),
                lng: Number(p.lng),
                t: typeof p.t === 'string' && p.t ? p.t : ahoraIso,
                speed: p.speed != null && p.speed !== '' && typeof p.speed !== 'boolean' && Number.isFinite(Number(p.speed)) ? Number(p.speed) : null,
              })
            }
          }
        }

        const ultimoEnBuffer = puntosAProcesar[puntosAProcesar.length - 1]
        const puntoActual = {
          lat: Number(lat),
          lng: Number(lng),
          t: ahoraIso,
          speed: null,
        }

        if (
          !ultimoEnBuffer ||
          Math.abs(ultimoEnBuffer.lat - puntoActual.lat) > 0.00001 ||
          Math.abs(ultimoEnBuffer.lng - puntoActual.lng) > 0.00001
        ) {
          puntosAProcesar.push(puntoActual)
        }

        await registrarTramo(supabase,cadeteId,puntosAProcesar)
      } catch (errBreadcrumb) {
        console.error('[API Cadetes] Error registrando breadcrumb:', errBreadcrumb)
      }
    }

    return NextResponse.json({ ok: true, intervaloMs:plan?.intervaloMs })
  } catch (error: any) {
    console.error('[API Cadetes] Error POST:', error)
    return NextResponse.json({ error: 'No se pudo guardar la ubicacion' }, { status: 500 })
  }
}
