import { prepararGps, avisarGps } from '@/lib/gps-viaje'
import { invalidarCache } from '@/lib/cache-servidor'
import { registrarTramo } from '@/lib/tramo-cadete'
import { NextResponse } from 'next/server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { verificarTokenFlutter } from '@/lib/auth-flutter'
import { obtenerSesion } from '@/lib/auth-server'
import { notificarCambioCadete } from '@/lib/cadetes-broadcast'

const DISTANCIA_MINIMA_MOVIMIENTO_METROS = 8

function esCoordenadaValida(lat: any, lng: any): boolean {
  if (lat === null || lat === undefined || lat === '' || typeof lat === 'boolean') return false
  if (lng === null || lng === undefined || lng === '' || typeof lng === 'boolean') return false
  const nLat = Number(lat)
  const nLng = Number(lng)
  return Number.isFinite(nLat) && Number.isFinite(nLng) && nLat >= -90 && nLat <= 90 && nLng >= -180 && nLng <= 180
}

function distanciaMetros(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const radioTierra = 6371000
  const aLat = (lat2 - lat1) * Math.PI / 180
  const aLng = (lng2 - lng1) * Math.PI / 180
  const origenLat = lat1 * Math.PI / 180
  const destinoLat = lat2 * Math.PI / 180
  const a = Math.sin(aLat / 2) ** 2 +
    Math.cos(origenLat) * Math.cos(destinoLat) * Math.sin(aLng / 2) ** 2
  return 2 * radioTierra * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}



export async function POST(request: Request) {
  try {
    const authFlutter = verificarTokenFlutter(request)
    if (!authFlutter.autorizado) {
      // Si no viene con token móvil, verificar si es una sesión de staff (ej: panel o dev tools de admin)
      const sesion = await obtenerSesion()
      if (!sesion || (sesion.rol !== 'admin' && sesion.rol !== 'cajero')) {
        return authFlutter.errorResponse || NextResponse.json({ error: 'No autorizado' }, { status: 401 })
      }
    }

    const body = await request.json()
    const { cadeteId, lat, lng, accuracy, heading, speed, gps_activo, batteryLevel, iniciar_gps_manual, bufferPuntos } = body || {}
    const idNormalizado = String(cadeteId || '').trim().toLowerCase()
    if (!idNormalizado) {
      return NextResponse.json({ error: 'cadeteId inválido' }, { status: 400 })
    }

    const adminClient = obtenerSupabaseAdmin()

    // Si el cadete mandó explícitamente gps_activo=false (ej: apagó el toggle en la app)
    if (gps_activo === false) {
      invalidarCache('gps:punto:'+idNormalizado)
      await adminClient
        .from('cadetes')
        .update({
          gps_activo: false,
          ...(batteryLevel !== undefined && batteryLevel !== null ? { bateria: Math.round(Number(batteryLevel)) } : {}),
          updated_at: new Date().toISOString()
        })
        .ilike('id', idNormalizado)

      await notificarCambioCadete(idNormalizado,'turno')
      return NextResponse.json({ success: true, gps_activo: false })
    }

    if (!esCoordenadaValida(lat, lng)) {
      return NextResponse.json({ error: 'Coordenadas inválidas' }, { status: 400 })
    }

    const numLat = Number(lat)
    const numLng = Number(lng)

    // 1. Verificar estado actual en tabla cadetes
    const { data: cadeteExistente, error: errorEstado } = await adminClient
      .from('cadetes')
      .select('id, lat, lng, gps_activo, apagado_por_admin, updated_at, bateria')
      .ilike('id', idNormalizado)
      .maybeSingle()
    if (errorEstado) return NextResponse.json({ success: false }, { status: 503 })

    // Si el Administrador ejecutó un Kill Switch desde Torre de Control:
    if (cadeteExistente?.apagado_por_admin && !iniciar_gps_manual) {
      invalidarCache('gps:punto:'+idNormalizado)
      // Limpiar la orden pendiente para que el cadete pueda volver a encenderlo cuando quiera
      await adminClient
        .from('cadetes')
        .update({
          gps_activo: false,
          apagado_por_admin: false,
          updated_at: new Date().toISOString()
        })
        .eq('id', cadeteExistente.id)

      // Responder con la orden de apagado para que la app móvil detenga el servicio
      return NextResponse.json({
        success: true,
        gps_activo: false,
        comando: 'apagar_gps'
      })
    }

    // Si el GPS del cadete está apagado y llega un paquete residual de fondo (sin iniciar_gps_manual explícito),
    // no reactivarlo y ordenar a la app detener el servicio de segundo plano
    if (cadeteExistente && cadeteExistente.gps_activo === false && !iniciar_gps_manual) {
      return NextResponse.json({
        success: true,
        gps_activo: false,
        comando: 'apagar_gps'
      })
    }

    const estadoGpsFinal = gps_activo === false ? false : true

    const velocidadActual = speed !== undefined && speed !== null && Number.isFinite(Number(speed)) ? Number(speed) : 0
    const velocidadBufferMax = Array.isArray(bufferPuntos)
      ? Math.max(0, ...bufferPuntos.map((p: any) => (Number.isFinite(Number(p?.speed)) ? Number(p.speed) : 0)))
      : 0
    const enMovimiento = velocidadActual > 0.5 || velocidadBufferMax > 0.5

    // Si el cadete está en marcha (speed > 0.5 m/s, aprox ~1.8 km/h), el umbral se reduce a 3.5m
    // para registrar giros en esquinas, bocacalles y frenadas suaves sin descartar puntos.
    // Si está quieto (en el local o semáforo), se mantiene en 8m para filtrar el drift del sensor GPS.
    const umbralDistancia = enMovimiento ? 3.5 : DISTANCIA_MINIMA_MOVIMIENTO_METROS

    const coordenadaAnteriorValida = esCoordenadaValida(
      (cadeteExistente as any)?.lat,
      (cadeteExistente as any)?.lng
    )
    const distanciaDesdeUltimoPunto = coordenadaAnteriorValida
      ? distanciaMetros(Number((cadeteExistente as any).lat), Number((cadeteExistente as any).lng), numLat, numLng)
      : Number.POSITIVE_INFINITY
    const bufferTieneMovimiento = Array.isArray(bufferPuntos) && bufferPuntos.some((p: any) => {
      if (!esCoordenadaValida(p?.lat, p?.lng)) return false
      if (!coordenadaAnteriorValida) return true
      return distanciaMetros(
        Number((cadeteExistente as any).lat),
        Number((cadeteExistente as any).lng),
        Number(p.lat),
        Number(p.lng)
      ) >= umbralDistancia
    })
    const hayMovimientoSignificativo = !cadeteExistente ||
      distanciaDesdeUltimoPunto >= umbralDistancia ||
      bufferTieneMovimiento
    const cambioEstadoGps = cadeteExistente?.gps_activo !== estadoGpsFinal

    // Un heartbeat quieto solo conserva presencia, GPS y batería. La posición
    // se escribe cuando hubo movimiento real, evitando actualizar coordenadas,
    // breadcrumbs y Realtime varias veces por minuto en el mismo lugar.
    const edad=Date.now()-Date.parse(cadeteExistente?.updated_at??'')
    const cambioBateria=batteryLevel!=null && Math.abs(Math.round(Number(batteryLevel))-(cadeteExistente?.bateria??-100))>=5
    if (!iniciar_gps_manual && !hayMovimientoSignificativo && !cambioEstadoGps && !cambioBateria && edad>=0 && edad<45_000) {
      return NextResponse.json({success:true,gps_activo:estadoGpsFinal,comando:'continuar'})
    }
    const plan=await prepararGps(adminClient,idNormalizado,numLat,numLng)
    if(estadoGpsFinal && hayMovimientoSignificativo && plan.viajes.length && edad>=0 && edad<8000
        && !iniciar_gps_manual && !cambioEstadoGps && !cambioBateria && !bufferPuntos?.length){
      await avisarGps(idNormalizado,numLat,numLng,plan)
      return NextResponse.json({success:true,gps_activo:true,comando:'continuar',intervaloMs:plan.intervaloMs})
    }
    const camposActualizar: any = {
      gps_activo: estadoGpsFinal,
      apagado_por_admin: false,
      updated_at: new Date().toISOString()
    }

    if (hayMovimientoSignificativo) {
      camposActualizar.lat = numLat
      camposActualizar.lng = numLng
      camposActualizar.accuracy = accuracy !== undefined && accuracy !== null && Number.isFinite(Number(accuracy)) ? Number(accuracy) : null
      camposActualizar.heading = heading !== undefined && heading !== null && Number.isFinite(Number(heading)) ? Number(heading) : null
      camposActualizar.speed = speed !== undefined && speed !== null && Number.isFinite(Number(speed)) ? Number(speed) : null
    }

    if (batteryLevel !== undefined && batteryLevel !== null) {
      camposActualizar.bateria = Math.round(Number(batteryLevel))
    }

    if (cadeteExistente) {
      const { error: updateError } = await adminClient
        .from('cadetes')
        .update(camposActualizar)
        .eq('id', cadeteExistente.id)
      
      if (updateError) return NextResponse.json({success:false},{status:503})
    } else {
      const { error: insertError } = await adminClient
        .from('cadetes')
        .insert({
          id: idNormalizado,
          nombre: idNormalizado,
          activo: true,
          ...camposActualizar
        })
      
      if (insertError) return NextResponse.json({success:false},{status:503})
    }

    if(estadoGpsFinal && hayMovimientoSignificativo) await avisarGps(idNormalizado,numLat,numLng,plan)
    // Avisar solo por movimiento o cambio de estado. Los heartbeats quietos
    // siguen actualizando updated_at para presencia, pero no despiertan a todos
    // los paneles conectados mediante Realtime.
    if (hayMovimientoSignificativo || cambioEstadoGps) {
      await notificarCambioCadete(idNormalizado, cambioEstadoGps||iniciar_gps_manual?'turno':'gps')
    }

    // 2. Grabar Breadcrumb Trail en pedidos activos en viaje (en_camino) solo si GPS está activo
    if (estadoGpsFinal && hayMovimientoSignificativo && (plan.intervaloMs!==45000 || bufferPuntos?.length)) {
      try {
        const ahoraIso = new Date().toISOString()

        // Construir lista secuencial de puntos para el breadcrumb
        const puntosAProcesar: Array<{ lat: number; lng: number; t: string; speed?: number | null }> = []

        // Si vino un buffer de puntos offline capturados previamente (limitado a los últimos 100 para evitar abusos)
        if (Array.isArray(bufferPuntos) && bufferPuntos.length > 0) {
          const bufferSeguro = bufferPuntos.slice(-100)
          for (const p of bufferSeguro) {
            if (esCoordenadaValida(p?.lat, p?.lng)) {
              const pSpeed = p?.speed != null && p?.speed !== '' && typeof p?.speed !== 'boolean' && Number.isFinite(Number(p.speed)) ? Number(p.speed) : null
              puntosAProcesar.push({
                lat: Number(p.lat),
                lng: Number(p.lng),
                t: typeof p.t === 'string' && p.t ? p.t : ahoraIso,
                speed: pSpeed
              })
            }
          }
        }

        // Asegurar que el punto actual forme parte de la cola (al final) si no estaba ya
        const ultimoEnBuffer = puntosAProcesar[puntosAProcesar.length - 1]
        const puntoActual = {
          lat: numLat,
          lng: numLng,
          t: ahoraIso,
          speed: speed != null && Number.isFinite(Number(speed)) ? Number(speed) : null
        }

        if (
          !ultimoEnBuffer ||
          Math.abs(ultimoEnBuffer.lat - puntoActual.lat) > 0.00001 ||
          Math.abs(ultimoEnBuffer.lng - puntoActual.lng) > 0.00001
        ) {
          puntosAProcesar.push(puntoActual)
        }

        await registrarTramo(adminClient,idNormalizado,puntosAProcesar)
      } catch (errBreadcrumb) {
        console.error('[API Ubicacion] Error registrando breadcrumb:', errBreadcrumb)
      }
    }

    return NextResponse.json({
      success: true,
      gps_activo: estadoGpsFinal,
      intervaloMs:plan.intervaloMs,
      comando: estadoGpsFinal ? 'continuar' : 'apagar_gps'
    })
  } catch (err) {
    console.error('Error procesando ubicación:', err)
    return NextResponse.json({ error: 'Petición inválida' }, { status: 400 })
  }
}
