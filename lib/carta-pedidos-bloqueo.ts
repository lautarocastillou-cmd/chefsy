import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { invalidarCache } from '@/lib/cache-servidor'

const CACHE_KEY = 'carta_pedidos_habilitados'
const TTL_SEGUNDOS = 10

export async function obtenerCartaPedidosHabilitados(): Promise<boolean> {
  const cacheado = (globalThis as any).__chefsyCacheCartaPedidos as
    | { valor: boolean; expira: number }
    | undefined
  const ahora = Date.now()
  if (cacheado && cacheado.expira > ahora) return cacheado.valor

  let valor = true
  try {
    const supabase = obtenerSupabaseAdmin()
    const { data } = await supabase
      .from('configuracion_operativa')
      .select('prioridades')
      .eq('id', 1)
      .maybeSingle()
    const prioridades = (data as any)?.prioridades || {}
    valor = prioridades.cartaPedidosHabilitados !== false
  } catch {
    valor = true
  }

  ;(globalThis as any).__chefsyCacheCartaPedidos = { valor, expira: ahora + TTL_SEGUNDOS * 1000 }
  return valor
}

export async function guardarCartaPedidosHabilitados(habilitado: boolean): Promise<boolean> {
  const supabase = obtenerSupabaseAdmin()
  const { data: actual } = await supabase
    .from('configuracion_operativa')
    .select('prioridades')
    .eq('id', 1)
    .maybeSingle()

  const prioridades = { ...(((actual as any)?.prioridades as any) || {}), cartaPedidosHabilitados: habilitado }
  const { error } = await supabase
    .from('configuracion_operativa')
    .upsert({ id: 1, limites: (actual as any)?.limites || {}, prioridades } as any, { onConflict: 'id' })
  if (error) throw error

  ;(globalThis as any).__chefsyCacheCartaPedidos = { valor: habilitado, expira: Date.now() + TTL_SEGUNDOS * 1000 }
  try {
    invalidarCache('turno_tienda_publico')
  } catch {}
  return habilitado
}