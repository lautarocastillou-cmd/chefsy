export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { invalidarCache } from '@/lib/cache-servidor'
import { coincideIfNoneMatch, crearEtag } from '@/lib/http-etag'

export async function GET(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
    }

    const supabase = obtenerSupabaseAdmin()
    const { data, error } = await supabase.from('turnos').select('*').eq('id', 1).single()
    
    if (error || !data) {
      console.error('[API Turno] Error de base de datos:', error)
      // Si falla, devolvemos un estado inactivo por defecto
      return NextResponse.json({
        activo: false,
        cajaInicial: 0,
        fechaInicio: null
      }, {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate'
        }
      })
    }
    
    const tipoTurnoCalculado = (data.tipo_turno as string) || 'noche'

    const payloadTurno = {
      activo: data.activo,
      cajaInicial: data.caja_inicial,
      fechaInicio: data.fecha_inicio,
      tipoTurno: tipoTurnoCalculado
    }
    const etagTurno = crearEtag(payloadTurno)
    const headersTurno = {
      ETag: etagTurno,
      'Cache-Control': 'private, no-cache, max-age=0',
      'Vary': 'Cookie',
    }
    if (coincideIfNoneMatch(request, etagTurno)) {
      return new NextResponse(null, { status: 304, headers: headersTurno })
    }
    return NextResponse.json(payloadTurno, { headers: headersTurno })
  } catch (error: any) {
    console.error('[API Turno] Error al leer estado del turno:', error)
    return NextResponse.json({ error: 'Error al leer el turno.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const sesion = await obtenerSesion()
  if (!sesion) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
  }
  if (sesion.rol !== 'admin') {
    return NextResponse.json(
      { error: 'Acceso denegado. Operación reservada para administradores.' },
      { status: 403 }
    )
  }

  try {
    const body = await request.json()
    const { activo, cajaInicial, fechaInicio, tipoTurno } = body

    if (typeof activo !== 'boolean') {
      return NextResponse.json({ error: 'Campo "activo" requerido y debe ser booleano.' }, { status: 400 })
    }

    let cajaInicialNum = 0
    if (cajaInicial !== undefined && cajaInicial !== null) {
      cajaInicialNum = Number(cajaInicial)
      if (isNaN(cajaInicialNum) || !Number.isFinite(cajaInicialNum) || cajaInicialNum < 0 || cajaInicialNum > 10000000) {
        return NextResponse.json({ error: 'Caja inicial inválida (debe ser un número finito entre 0 y 10.000.000).' }, { status: 400 })
      }
    }

    const supabase = obtenerSupabaseAdmin()
    
    // 1. Intentar upsert con tipo_turno
    const payloadConTipo: any = { 
      id: 1, 
      activo, 
      caja_inicial: cajaInicialNum, 
      fecha_inicio: typeof fechaInicio === 'string' && fechaInicio.trim() ? fechaInicio.trim() : null,
      tipo_turno: typeof tipoTurno === 'string' && tipoTurno.trim() ? tipoTurno.trim() : 'noche'
    }

    let { error } = await supabase.from('turnos').upsert(payloadConTipo)

    // 2. Si la columna tipo_turno no existe en Supabase (PGRST204), reintentar sin ese campo
    if (error && (error.message?.includes('tipo_turno') || error.code === 'PGRST204')) {
      const payloadSinTipo = {
        id: 1,
        activo,
        caja_inicial: cajaInicial,
        fecha_inicio: fechaInicio
      }
      const reintento = await supabase.from('turnos').upsert(payloadSinTipo)
      error = reintento.error
    }

    if (error) throw error

    // Invalidar caché en memoria de inmediato para que clientes y cadetes vean el cambio al instante
    invalidarCache('turno')
    invalidarCache('cache_turno_y_config_cadetes')

    return NextResponse.json({ ok: true })
  } catch (error: any) {
    console.error('[API Turno] Error al escribir estado del turno:', error)
    return NextResponse.json(
      { error: error?.message || 'Error al guardar el turno en Supabase.' },
      { status: 500 }
    )
  }
}
