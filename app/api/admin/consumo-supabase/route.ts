import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { resumenConsumo, resumenRealtime } from '@/lib/monitor-consumo'

function modoSegunPorcentaje(pct: number) {
  if (pct >= 100) return 'limite'
  if (pct >= 90) return 'emergencia'
  if (pct >= 75) return 'ahorro'
  if (pct >= 60) return 'preventivo'
  return 'normal'
}

export async function GET() {
  const headers = { 'Cache-Control': 'private, no-store' }
  if ((await obtenerSesion())?.rol !== 'admin') {
    return Response.json({ error: 'Acceso denegado' }, { status: 403, headers })
  }
  const local = resumenRealtime()
  let realtime: ReturnType<typeof resumenRealtime> & { modoGlobal?: string; ultimaSyncGlobal?: string } = { ...local }
  try {
    // Estado compartido del período actual: es lo que manda sobre el resumen
    // de la instancia que atendió esta consulta.
    const ahora = new Date()
    const periodo = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), 1)).toISOString().slice(0, 10)
    const { data, error } = await obtenerSupabaseAdmin()
      .from('presupuesto_realtime')
      .select('categoria,presupuesto,reservado')
      .eq('periodo', periodo)
    if (!error && data?.length) {
      const categorias = { ...local.categorias }
      let modoGlobal: string | undefined
      for (const fila of data) {
        const cat = fila.categoria as keyof typeof categorias
        const detalle = categorias[cat]
        if (!detalle) continue
        const reservadoGlobal = Number(fila.reservado || 0)
        const presupuesto = Number(fila.presupuesto || detalle.presupuesto)
        categorias[cat] = {
          ...detalle,
          presupuesto,
          reservadoGlobal,
          restanteGlobal: Math.max(0, presupuesto - reservadoGlobal),
        }
        if (cat === 'gps' && presupuesto > 0) {
          modoGlobal = modoSegunPorcentaje((reservadoGlobal * 100) / presupuesto)
        }
      }
      realtime = { ...local, categorias, modoGlobal, ultimaSyncGlobal: new Date().toISOString() }
    }
  } catch {
    // Sin tabla todavía: se muestra el resumen local de esta instancia.
  }
  return Response.json({ ...resumenConsumo(), realtime }, { headers })
}