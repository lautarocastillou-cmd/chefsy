import { NextResponse } from 'next/server'
import { unirConsultas } from '@/lib/consumo'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import {
  type ConCorreccion, problemaNombre, problemaTelefono, aplicarCorreccion, relacionAgenda, consolidarSugerenciasClientes,
  CuentaClienteFuente,
  PedidoClienteFuente,
} from '@/lib/motor-clientes'
import { obtenerDeCache, guardarEnCache } from '@/lib/cache-servidor'
import { obtenerMapaNotasCRM } from '@/lib/crm-notas-servidor'

export const dynamic = 'force-dynamic'

const CACHE_KEY_SUGERENCIAS = 'clientes_sugerencias_cache'

const consultar = unirConsultas<string>()

export async function GET() {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || (sesion.rol !== 'admin' && sesion.rol !== 'cajero')) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const cached = obtenerDeCache<string>(CACHE_KEY_SUGERENCIAS)
    const resultado = cached ?? await consultar(CACHE_KEY_SUGERENCIAS, cargarSugerencias)
    return new NextResponse(resultado, {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'private, max-age=30',
        'X-Chefsy-Cache': cached ? 'HIT' : 'MISS',
      }
    })
  } catch (error: unknown) {
    console.error('[API Clientes Sugerencias] Error:', error)
    return NextResponse.json({ error: 'Error al obtener sugerencias' }, { status: 500 })
  }
}

async function cargarSugerencias() {
  const supabase = obtenerSupabaseAdmin()

  // El CRM necesita el historial completo para no perder clientes antiguos.
  async function cargarPedidos(extra = relacionAgenda) {
    const resultado = await supabase.from('pedidos')
      .select('cliente, telefono, direccion, coordenadas, metodoPago, tipoEntrega, total, observaciones, productos, estado, created_at' + extra)
      .not('es_prueba', 'is', true)
      .or('turno_tipo.is.null,turno_tipo.neq.prueba')
      .order('created_at', { ascending: false })
      .overrideTypes<ConCorreccion<PedidoClienteFuente>[], {merge:false}>()
    if (extra && resultado.error?.code === 'PGRST200') return cargarPedidos('')
    return resultado
  }
  const [resPedidos, resCuentas, notasMap] = await Promise.all([
    cargarPedidos(),
    supabase
      .from('clientes')
      .select('id, nombre, telefono'),
    obtenerMapaNotasCRM().catch((err) => {
      console.warn('[API Clientes Sugerencias] Error cargando notas CRM:', err)
      return {}
    }),
  ])

  const { data: pedidos, error: errPedidos } = resPedidos
  const { data: cuentasClientes, error: errCuentas } = resCuentas

  if (errPedidos) {
    console.error('[API Clientes Sugerencias] Error en pedidos:', errPedidos)
    throw errPedidos
  }

  if (errCuentas) {
    console.error('[API Clientes Sugerencias] Error en cuentas:', errCuentas)
    throw errCuentas
  }

  const resultado = JSON.stringify(consolidarSugerenciasClientes(
    (cuentasClientes || []) as CuentaClienteFuente[],
    (pedidos || []).map(aplicarCorreccion).filter(p => !problemaNombre(p.cliente) && !problemaTelefono(p.telefono)),
    notasMap,
  ))

  guardarEnCache(CACHE_KEY_SUGERENCIAS, resultado, 30) // 30s en caché de servidor
  return resultado
}
