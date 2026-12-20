import { NextResponse } from 'next/server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { esDomingoNegocio, obtenerEstadoHorarioLocal } from '@/lib/tiempo'
import { obtenerDeCache, leerConCache } from '@/lib/cache-servidor'
import { coincideIfNoneMatch, crearEtag } from '@/lib/http-etag'
import { obtenerCartaPedidosHabilitados } from '@/lib/carta-pedidos-bloqueo'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// La respuesta es idéntica para todos los visitantes, así que la responde la
// red de borde de Vercel y la función no se ejecuta en cada poll de la tienda.
// Los 10 s de s-maxage coinciden con la caché en memoria de abajo.
const CACHE_CONTROL_BORDE =
  'public, max-age=0, s-maxage=10, stale-while-revalidate=10, must-revalidate'

/**
 * GET /api/tienda/turno
 * Ruta pública para consultar si el turno / local está activo en tiempo real.
 * Utiliza caché en memoria de 10s y caché de borde (s-maxage) para que el
 * polling de la tienda no ejecute la función ni consulte Supabase en cada vuelta.
 */
export async function GET(request: Request) {
  try {
    const CACHE_KEY = 'turno_tienda_publico'
    const cacheado = obtenerDeCache<any>(CACHE_KEY)
    if (cacheado) {
      const etag = crearEtag(cacheado)
      const headersCache = {
        ETag: etag,
        'Cache-Control': CACHE_CONTROL_BORDE,
        'X-Chefsy-Cache': 'HIT',
      }
      if (coincideIfNoneMatch(request, etag)) {
        return new NextResponse(null, { status: 304, headers: headersCache })
      }
      return NextResponse.json(cacheado, { headers: headersCache })
    }

    const payload = await leerConCache(CACHE_KEY, 10, async () => {
      const supabase = obtenerSupabaseAdmin()
      const { data, error } = await supabase
        .from('turnos')
        .select('activo, tipo_turno, fecha_inicio')
        .eq('id', 1)
        .single()

      if (error) throw error
      // Si el turno es de prueba, para los clientes externos la tienda online permanece cerrada
      const esTurnoPrueba = data?.tipo_turno === 'prueba'
      const turnoActivoEnDb = !error && data && !esTurnoPrueba ? Boolean(data.activo) : false
      const estadoHorario = obtenerEstadoHorarioLocal(turnoActivoEnDb)

      const cartaHabilitada = await obtenerCartaPedidosHabilitados()
      return {
        cartaHabilitada,
        activo: esTurnoPrueba ? false : estadoHorario.abierto,
        esDomingo: estadoHorario.esDomingo,
        motivo: esTurnoPrueba ? 'turno_prueba' : estadoHorario.motivo,
        mensaje: esTurnoPrueba ? 'El local se encuentra cerrado temporalmente.' : estadoHorario.mensaje,
        tipoTurno: esTurnoPrueba ? null : (data?.tipo_turno || null),
        fechaInicio: esTurnoPrueba ? null : (data?.fecha_inicio || null),
      }
    })

    const etag = crearEtag(payload)
    const headersMiss = {
      ETag: etag,
      'Cache-Control': CACHE_CONTROL_BORDE,
      'X-Chefsy-Cache': 'MISS',
    }
    if (coincideIfNoneMatch(request, etag)) {
      return new NextResponse(null, { status: 304, headers: headersMiss })
    }
    return NextResponse.json(payload, { headers: headersMiss })
  } catch (error: any) {
    console.error('[API pública tienda/turno] Error:', error)
    return NextResponse.json(
      {
        activo: false,
        esDomingo: esDomingoNegocio(),
        motivo: 'error_conexion',
        mensaje: 'El local se encuentra cerrado temporalmente.',
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        },
      }
    )
  }
}
