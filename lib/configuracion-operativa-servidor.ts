// Server-only: lectura de la configuración operativa desde Supabase.
// Misma lógica de merge que GET /api/admin/configuracion (fallback al JSON
// estático solo si la tabla no responde); se comparte para poder precargar
// la config real en el servidor sin pasar por la API interna.
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import configuracionFallback from '@/config/operacion.json'

export interface ConfiguracionOperativaServidor {
  limites: typeof configuracionFallback.limites
  prioridades: Record<string, any>
  montoBaseCadete: number
  portalCadeteriaHabilitado: boolean
  alertaCriticaFlotante: {
    habilitada: boolean
    tiempoCocinaMinutos: number
    tiempoListoMinutos: number
    tiempoTotalMinutos: number
    tiempoAplazoMinutos: number
    sonidoHabilitado: boolean
  }
  autocompletadoClientesHabilitado: boolean
}

export async function obtenerConfiguracionOperativaServidor(): Promise<ConfiguracionOperativaServidor> {
  const fallback = configuracionFallback as unknown as ConfiguracionOperativaServidor
  try {
    const supabase = obtenerSupabaseAdmin()
    const { data, error } = await supabase
      .from('configuracion_operativa')
      .select('*')
      .eq('id', 1)
      .single()

    if (error || !data) {
      console.warn('[Config Servidor] Supabase no disponible, usando fallback local:', error?.message)
      return fallback
    }

    const prioridades = data.prioridades || {}
    return {
      limites: data.limites || configuracionFallback.limites,
      prioridades,
      portalCadeteriaHabilitado:
        prioridades.portalCadeteriaHabilitado !== undefined
          ? Boolean(prioridades.portalCadeteriaHabilitado)
          : fallback.portalCadeteriaHabilitado ?? true,
      montoBaseCadete:
        prioridades.montoBaseCadete !== undefined
          ? Number(prioridades.montoBaseCadete)
          : fallback.montoBaseCadete ?? 4000,
      alertaCriticaFlotante:
        prioridades.alertaCriticaFlotante !== undefined
          ? prioridades.alertaCriticaFlotante
          : fallback.alertaCriticaFlotante,
      autocompletadoClientesHabilitado:
        prioridades.autocompletadoClientesHabilitado !== undefined
          ? Boolean(prioridades.autocompletadoClientesHabilitado)
          : fallback.autocompletadoClientesHabilitado ?? true,
    }
  } catch (error: any) {
    console.error('[Config Servidor] Error al leer la configuración:', error)
    return fallback
  }
}
