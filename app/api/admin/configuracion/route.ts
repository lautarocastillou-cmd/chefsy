import { NextResponse } from 'next/server'
import { responderError } from '@/lib/api-error'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import configuracionFallback from '@/config/operacion.json'
import { coincideIfNoneMatch, crearEtag } from '@/lib/http-etag'
import { invalidarCacheConfigPuntos, sanitizarConfigPuntos } from '@/lib/puntos-servidor'

// ─────────────────────────────────────────────────────
// app/api/admin/configuracion/route.ts
// Lee y escribe la configuración operativa desde Supabase.
// Fallback a config/operacion.json si la tabla no responde.
// ─────────────────────────────────────────────────────

export async function GET(request: Request) {
  const sesion = await obtenerSesion()
  if (!sesion) {
    return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
  }

  try {
    const supabase = obtenerSupabaseAdmin()

    const { data, error } = await supabase
      .from('configuracion_operativa')
      .select('*')
      .eq('id', 1)
      .single()

    if (error || !data) {
      console.warn('[API Config] Supabase no disponible, usando fallback local:', error?.message)
      return NextResponse.json(configuracionFallback)
    }

    const prioridades = data.prioridades || {}
    const portalCadeteriaHabilitado = prioridades.portalCadeteriaHabilitado !== undefined 
      ? Boolean(prioridades.portalCadeteriaHabilitado) 
      : (configuracionFallback as any).portalCadeteriaHabilitado ?? true

    const montoBaseCadete = prioridades.montoBaseCadete !== undefined
      ? Number(prioridades.montoBaseCadete)
      : (configuracionFallback as any).montoBaseCadete ?? 4000

    const alertaCriticaFlotante = prioridades.alertaCriticaFlotante !== undefined
      ? prioridades.alertaCriticaFlotante
      : (configuracionFallback as any).alertaCriticaFlotante ?? {
          habilitada: true,
          tiempoCocinaMinutos: 25,
          tiempoListoMinutos: 12,
          tiempoTotalMinutos: 40,
          tiempoAplazoMinutos: 5,
          sonidoHabilitado: true,
        }

    const autocompletadoClientesHabilitado = prioridades.autocompletadoClientesHabilitado !== undefined
      ? Boolean(prioridades.autocompletadoClientesHabilitado)
      : (configuracionFallback as any).autocompletadoClientesHabilitado ?? true

    // La regla de Chefsitos se devuelve siempre en su formato canónico
    // (un solo campo "cadaPesos"), aunque en la base esté guardada con el
    // formato viejo. Así la UI nunca tiene que leer dos campos.
    const prioridadesConPuntos = {
      ...prioridades,
      puntos: sanitizarConfigPuntos((prioridades as any)?.puntos),
    }

    const payloadConfig = {
      limites: data.limites || configuracionFallback.limites,
      prioridades: prioridadesConPuntos,
      montoBaseCadete,
      portalCadeteriaHabilitado,
      alertaCriticaFlotante,
      autocompletadoClientesHabilitado,
    }
    const etagConfig = crearEtag(payloadConfig)
    const headersConfig = {
      ETag: etagConfig,
      'Cache-Control': 'private, no-cache, max-age=0',
      'Vary': 'Cookie',
    }
    if (coincideIfNoneMatch(request, etagConfig)) {
      return new NextResponse(null, { status: 304, headers: headersConfig })
    }
    return NextResponse.json(payloadConfig, { headers: headersConfig })
  } catch (error: any) {
    console.error('[API Config] Error al leer la configuración:', error)
    // Fallback al JSON estático en caso de error inesperado
    return NextResponse.json(configuracionFallback)
  }
}

export async function POST(request: Request) {
  // Validar sesión del administrador
  const sesion = await obtenerSesion()
  if (!sesion || sesion.rol !== 'admin') {
    return NextResponse.json(
      { error: 'Acceso denegado. Operación reservada para administradores.' },
      { status: 401 }
    )
  }

  try {
    const body = await request.json()
    const {
      limites,
      prioridades,
      montoBaseCadete,
      portalCadeteriaHabilitado,
      alertaCriticaFlotante,
      autocompletadoClientesHabilitado,
    } = body

    if (!limites || !prioridades) {
      return NextResponse.json(
        { error: 'Datos incompletos. Se requieren limites y prioridades.' },
        { status: 400 }
      )
    }

    const supabase = obtenerSupabaseAdmin()

    // Se conservan las claves que este formulario no envía (por ejemplo, la
    // regla de Chefsitos): un guardado desde una pantalla vieja no las borra.
    const { data: filaActual } = await supabase
      .from('configuracion_operativa')
      .select('prioridades')
      .eq('id', 1)
      .maybeSingle()
    const prioridadesActuales = (filaActual?.prioridades && typeof filaActual.prioridades === 'object')
      ? filaActual.prioridades as Record<string, unknown>
      : {}

    // Un guardado parcial (por ejemplo, solo la regla de Chefsitos) no debe
    // resetear el monto del cadete ni el portal: si el body no los trae, se
    // heredan los valores que ya estaban guardados en la base.
    const habilitado = portalCadeteriaHabilitado !== undefined
      ? Boolean(portalCadeteriaHabilitado)
      : prioridades?.portalCadeteriaHabilitado !== undefined
        ? Boolean(prioridades.portalCadeteriaHabilitado)
        : prioridadesActuales.portalCadeteriaHabilitado !== undefined
          ? Boolean(prioridadesActuales.portalCadeteriaHabilitado)
          : true
    const monto = Number(montoBaseCadete ?? prioridades?.montoBaseCadete ?? prioridadesActuales.montoBaseCadete ?? 4000)
    const alerta = {
      ...((configuracionFallback as any).alertaCriticaFlotante || {}),
      ...((prioridadesActuales.alertaCriticaFlotante as any) || {}),
      ...(prioridades?.alertaCriticaFlotante || {}),
      ...(alertaCriticaFlotante || {}),
    }
    const autocompletado = autocompletadoClientesHabilitado !== undefined
      ? Boolean(autocompletadoClientesHabilitado)
      : (prioridades.autocompletadoClientesHabilitado !== undefined
        ? Boolean(prioridades.autocompletadoClientesHabilitado)
        : prioridadesActuales.autocompletadoClientesHabilitado !== undefined
          ? Boolean(prioridadesActuales.autocompletadoClientesHabilitado)
          : true)

    // La regla de Chefsitos se guarda normalizada: un solo campo "cadaPesos".
    // Si viene el formato viejo (porcentaje + cadaPesos), se traduce.
    const puntosGuardados = sanitizarConfigPuntos(
      (prioridades as any)?.puntos ?? (prioridadesActuales as any)?.puntos
    )

    // Guardar dentro de JSONB prioridades (compatible 100% con Postgres sin columnas extra)
    const prioridadesActualizadas = typeof prioridades === 'object' && prioridades !== null
      ? {
          ...prioridadesActuales,
          ...prioridades,
          puntos: puntosGuardados,
          montoBaseCadete: monto,
          portalCadeteriaHabilitado: habilitado,
          alertaCriticaFlotante: alerta,
          autocompletadoClientesHabilitado: autocompletado,
        }
      : {
          ...prioridadesActuales,
          puntos: puntosGuardados,
          montoBaseCadete: monto,
          portalCadeteriaHabilitado: habilitado,
          alertaCriticaFlotante: alerta,
          autocompletadoClientesHabilitado: autocompletado,
        }

    const { error } = await supabase
      .from('configuracion_operativa')
      .upsert(
        {
          id: 1,
          limites,
          prioridades: prioridadesActualizadas,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'id' }
      )

    if (error) {
      return responderError(error, {
        contexto: '[API Config] guardando en Supabase',
        mensaje: 'No se pudo guardar la configuración. Probá de nuevo.',
      })
    }

    // La regla de Chefsitos se cachea 15 s: si el admin la cambia, el
    // próximo pedido tiene que usar el valor nuevo, no el viejo.
    invalidarCacheConfigPuntos()

    return NextResponse.json({
      ok: true,
      portalCadeteriaHabilitado: habilitado,
      montoBaseCadete: monto,
      alertaCriticaFlotante: alerta,
      autocompletadoClientesHabilitado: autocompletado,
    })
  } catch (error: any) {
    console.error('[API Config] Error al procesar la solicitud:', error)
    return NextResponse.json(
      { error: 'Error interno al procesar la configuración.' },
      { status: 500 }
    )
  }
}
