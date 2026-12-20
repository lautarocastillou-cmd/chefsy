import { leerConCache } from '@/lib/cache-servidor'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { crearAvisos } from '@/lib/avisos'

const headers = { 'Cache-Control': 'private, no-store' }
export async function GET() {
  const sesion = await obtenerSesion()
  if (sesion?.rol !== 'admin')
    return Response.json({ error: 'No autorizado' }, { status: 403, headers })
  try {
    const datos = await leerConCache('admin:avisos', 0, async () => {
      const db = obtenerSupabaseAdmin()
      const ahora = Date.now()
      const desde = new Date(ahora - 7 * 86400000).toISOString()
      const [sol, mov, stock] = await Promise.all([
        db
          .from('puntos_solicitudes_pin')
          .select('id,estado,telefono,nombre,recuperacion,creado_en,activado_en')
          .gte('creado_en', desde)
          .order('creado_en', { ascending: false })
          .limit(100),
        db
          .from('puntos_movimientos')
          .select('id,telefono,concepto,puntos,saldo_resultante,creado_en')
          .gte('creado_en', desde)
          .order('creado_en', { ascending: false })
          .limit(100),
        db
          .from('premios')
          .select('id,producto_nombre,stock')
          .eq('activo', true)
          .lte('stock', 3)
          .order('stock')
          .limit(50),
      ])
      if (sol.error || mov.error || stock.error)
        throw new Error('Consulta incompleta')
      return { avisos: crearAvisos(sol.data, mov.data, stock.data, ahora), ahora }
    })
    return Response.json(datos, { headers })
  } catch {
    return Response.json(
      { error: 'No se pudo consultar la actividad' },
      { status: 503, headers },
    )
  }
}
