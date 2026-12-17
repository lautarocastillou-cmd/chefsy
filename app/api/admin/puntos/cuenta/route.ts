// ─────────────────────────────────────────────────────
// app/api/admin/puntos/cuenta/route.ts
// Consulta ampliada de una cuenta de Chefsitos para administración.
//
// A diferencia de /api/puntos/cuenta (que ve el cliente), esta versión
// incluye el motivo de cada ajuste manual y quién lo hizo. Solo admin.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { normalizarTelefono, MENSAJES_PUNTOS, obtenerConfigPuntos } from '@/lib/puntos-servidor'

export const dynamic = 'force-dynamic'

const NO_CACHE = { 'Cache-Control': 'no-store' }

type ResultadoBusqueda = { nombre: string; telefono: string; existe: boolean; tienePin: boolean }

/** Comparación tolerante a mayúsculas y tildes, igual que en el panel. */
function normalizarTexto(valor: string): string {
  return valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

function puntajeNombre(nombre: string, buscado: string): number {
  const normalizado = normalizarTexto(nombre)
  if (normalizado === buscado) return 0
  if (normalizado.startsWith(buscado)) return 1
  // Cada palabra del nombre que empieza con lo buscado cuenta casi como inicio.
  if (normalizado.split(/\s+/).some((palabra) => palabra.startsWith(buscado))) return 2
  return 3
}

/**
 * Busca clientes por nombre en las cuentas de Chefsitos, las cuentas de
 * cliente y los pedidos. Sirve para acreditar sin conocer el teléfono:
 * quien solo compró todavía no tiene cuenta, pero su número está en el pedido.
 */
async function buscarPorNombre(nombreCrudo: string) {
  const buscado = normalizarTexto(nombreCrudo)
  const supabase = obtenerSupabaseAdmin()
  const encontrados = new Map<string, ResultadoBusqueda>()
  const patrón = '%' + nombreCrudo.trim().replace(/[\\%_]/g, '\\$&') + '%'

  const agregar = (nombre: unknown, telCrudo: unknown, existe: boolean, tienePin: boolean) => {
    if (typeof nombre !== 'string' || !normalizarTexto(nombre).includes(buscado)) return
    const telefono = normalizarTelefono(telCrudo)
    if (!telefono || encontrados.has(telefono)) return
    encontrados.set(telefono, { nombre: nombre.trim(), telefono, existe, tienePin })
  }

  const [cuentas, clientesCuenta, porPedido, recientes] = await Promise.all([
    supabase.from('puntos_cuentas').select('nombre, telefono, pin_hash').ilike('nombre', patrón).limit(50),
    supabase.from('clientes').select('nombre, telefono').ilike('nombre', patrón).limit(50),
    supabase.from('pedidos').select('cliente, telefono').ilike('cliente', patrón)
      .not('es_prueba', 'is', true).order('created_at', { ascending: false }).limit(50),
    // El ilike no iguala tildes ("jose" no encuentra "José"): se revisan
    // además los pedidos recientes y se filtra en memoria.
    supabase.from('pedidos').select('cliente, telefono')
      .not('es_prueba', 'is', true).order('created_at', { ascending: false }).limit(1000),
  ])
  if (cuentas.error) throw cuentas.error

  for (const fila of cuentas.data ?? []) agregar(fila.nombre, fila.telefono, true, Boolean(fila.pin_hash))
  for (const fila of clientesCuenta.data ?? []) agregar(fila.nombre, fila.telefono, encontrados.has(normalizarTelefono(fila.telefono) ?? ''), false)
  for (const fila of porPedido.data ?? []) agregar(fila.cliente, fila.telefono, encontrados.has(normalizarTelefono(fila.telefono) ?? ''), false)
  for (const fila of recientes.data ?? []) agregar(fila.cliente, fila.telefono, encontrados.has(normalizarTelefono(fila.telefono) ?? ''), false)

  return [...encontrados.values()]
    .sort((a, b) =>
      puntajeNombre(a.nombre, buscado) - puntajeNombre(b.nombre, buscado) ||
      Number(b.existe) - Number(a.existe) ||
      a.nombre.localeCompare(b.nombre, 'es'))
    .slice(0, 10)
}

export async function POST(request: Request) {
  const sesion = await obtenerSesion()
  if (!sesion || sesion.rol !== 'admin') {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403, headers: NO_CACHE })
  }

  const body = await request.json().catch(() => null)
  const nombreBuscado = typeof body?.nombre === 'string' ? body.nombre.trim() : ''
  if (nombreBuscado) {
    if (nombreBuscado.length < 2) {
      return NextResponse.json({ error: 'Escribí al menos 2 letras del nombre.' }, { status: 400, headers: NO_CACHE })
    }
    try {
      const resultados = await buscarPorNombre(nombreBuscado.slice(0, 60))
      return NextResponse.json({ resultados }, { headers: NO_CACHE })
    } catch (err) {
      console.error('[Admin Puntos Cuenta] Busqueda por nombre:', err)
      return NextResponse.json({ error: 'No pudimos buscar por nombre.' }, { status: 500, headers: NO_CACHE })
    }
  }

  const telefono = normalizarTelefono(body?.telefono)
  if (!telefono) {
    return NextResponse.json({ error: MENSAJES_PUNTOS.TELEFONO_INVALIDO }, { status: 400, headers: NO_CACHE })
  }

  try {
    const supabase = obtenerSupabaseAdmin()

    const [{ data: movimientos, error: errorMovimientos }, { data: saldoReal, error: errorSaldo }, { data: cuenta, error: errorCuenta }] =
      await Promise.all([
        supabase
          .from('puntos_movimientos')
          .select('tipo, concepto, puntos, saldo_resultante, creado_en, creado_por, nota, pedido_id')
          .eq('telefono', telefono)
          .order('creado_en', { ascending: false })
          .limit(20),
        supabase.rpc('saldo_puntos', { p_telefono: telefono }),
        supabase
          .from('puntos_cuentas')
          .select('nombre, pin_hash')
          .eq('telefono', telefono)
          .maybeSingle(),
      ])

    if (errorMovimientos) throw errorMovimientos
    if (errorSaldo) throw errorSaldo
    if (errorCuenta) throw errorCuenta

    // La regla acompaña la cuenta para que el panel pueda acreditar por
    // producto con la misma cifra que usa la base.
    const regla = await obtenerConfigPuntos()

    return NextResponse.json(
      {
        telefono,
        nombre: cuenta?.nombre ?? null,
        existe: Boolean(cuenta),
        tienePin: Boolean(cuenta?.pin_hash),
        saldo: Number(saldoReal) || 0,
        regla: { activo: regla.activo, cadaPesos: regla.cadaPesos },
        movimientos: (movimientos ?? []).map((m) => ({
          tipo: m.tipo,
          concepto: m.concepto,
          puntos: Number(m.puntos) || 0,
          saldoResultante: m.saldo_resultante === null ? null : Number(m.saldo_resultante),
          fecha: m.creado_en,
          creadoPor: m.creado_por ?? null,
          nota: m.nota ?? null,
          pedidoId: m.pedido_id ?? null,
        })),
      },
      { headers: NO_CACHE }
    )
  } catch (err) {
    console.error('[Admin Puntos Cuenta] Error:', err)
    return NextResponse.json({ error: 'No pudimos consultar la cuenta.' }, { status: 500, headers: NO_CACHE })
  }
}
