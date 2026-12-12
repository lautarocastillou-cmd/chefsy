// ─────────────────────────────────────────────────────
// lib/puntos-servidor.ts
// Núcleo del programa de puntos «Chefsitos». Solo servidor.
//
// Toda mutación de puntos pasa por las funciones de la base (migración 012),
// que son transaccionales e idempotentes. Acá solo se les da forma y se
// traducen sus errores a mensajes para el cliente.
//
// La regla de acumulación vive en configuracion_operativa.prioridades.puntos:
//   puntos = floor(total * porcentaje / 100 / cadaPesos)
//   • porcentaje 5,  cadaPesos 1   →  5% del total
//   • porcentaje 100, cadaPesos 100 → 1 punto cada $100
// ─────────────────────────────────────────────────────

import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerDeCache, guardarEnCache, invalidarCache } from '@/lib/cache-servidor'

export interface ConfigPuntos {
  activo: boolean
  /** 0 a 100 */
  porcentaje: number
  /** Cada cuántos pesos vale un punto */
  cadaPesos: number
}

export const CONFIG_PUNTOS_DEFECTO: ConfigPuntos = { activo: true, porcentaje: 5, cadaPesos: 1 }

const CLAVE_CACHE = 'config_puntos'
const TTL_CACHE_SEG = 15

/**
 * Normaliza un teléfono a 10 dígitos nacionales. Tiene que dar el mismo
 * resultado que public.normalizar_telefono de la base.
 */
export function normalizarTelefono(telefono: unknown): string | null {
  let d = String(telefono ?? '').replace(/\D/g, '')

  // Se saca el prefijo de país y el de móvil/troncal, en ese orden.
  if (d.startsWith('54')) d = d.slice(2)
  if (d.startsWith('9') && d.length === 11) d = d.slice(1)
  if (d.startsWith('15') && d.length === 12) d = d.slice(2)
  if (d.startsWith('0') && d.length === 11) d = d.slice(1)

  // Un número nacional tiene exactamente 10 dígitos.
  return /^\d{10}$/.test(d) ? d : null
}
/** Descarta valores imposibles y rellena los faltantes con el default. */
export function sanitizarConfigPuntos(valor: unknown): ConfigPuntos {
  const v = (valor && typeof valor === 'object' ? valor : {}) as Record<string, unknown>
  const num = (x: unknown, fallback: number, min: number, max: number) => {
    const n = Number(x)
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
  }
  return {
    activo: v.activo === undefined ? CONFIG_PUNTOS_DEFECTO.activo : Boolean(v.activo),
    porcentaje: num(v.porcentaje, CONFIG_PUNTOS_DEFECTO.porcentaje, 0, 100),
    cadaPesos: num(v.cadaPesos, CONFIG_PUNTOS_DEFECTO.cadaPesos, 1, 100000),
  }
}

/**
 * Lee la regla de acumulación. Si la tabla no responde, devuelve el valor
 * por defecto: un pedido no se queda sin sumar puntos por un error acá.
 */
export async function obtenerConfigPuntos(): Promise<ConfigPuntos> {
  const cacheado = obtenerDeCache<ConfigPuntos>(CLAVE_CACHE)
  if (cacheado) return cacheado

  let config = CONFIG_PUNTOS_DEFECTO
  try {
    const supabase = obtenerSupabaseAdmin()
    const { data } = await supabase
      .from('configuracion_operativa')
      .select('prioridades')
      .eq('id', 1)
      .maybeSingle()
    config = sanitizarConfigPuntos((data as any)?.prioridades?.puntos)
  } catch {
    // se usa el default
  }

  guardarEnCache(CLAVE_CACHE, config, TTL_CACHE_SEG)
  return config
}

export function invalidarCacheConfigPuntos() {
  invalidarCache(CLAVE_CACHE)
}

/** Cuántos puntos vale un pedido de ese total. Nunca negativo. */
export function calcularPuntosPedido(total: number, config: ConfigPuntos): number {
  if (!config.activo) return 0
  const t = Number(total)
  if (!Number.isFinite(t) || t <= 0) return 0
  return Math.max(0, Math.floor((t * config.porcentaje) / 100 / config.cadaPesos))
}

/** Mensajes de las excepciones de la base, para mostrar tal cual. */
export const MENSAJES_PUNTOS: Record<string, string> = {
  TELEFONO_INVALIDO: 'Ingresá un número de teléfono válido.',
  SIN_PIN: 'Todavía no creaste tu PIN de Chefsitos. Tocá «Crear PIN» para hacerlo.',
  PIN_INCORRECTO: 'El PIN es incorrecto.',
  PIN_INVALIDO: 'El PIN tiene que tener 4 dígitos.',
  SIN_PEDIDOS_ENTREGADOS: 'Para crear el PIN necesitás tener al menos un pedido entregado con este número.',
  SALDO_INSUFICIENTE: 'No tenés Chefsitos suficientes para este premio.',
  SIN_STOCK: 'Este premio no tiene stock por ahora.',
  PREMIO_NO_DISPONIBLE: 'Este premio no está disponible.',
  CANJE_YA_PROCESADO: 'Este canje ya fue realizado.',
}

/** Traduce el error de una RPC de puntos a un mensaje y un estado HTTP. */
export function traducirErrorPuntos(error: { message: string } | null) {
  const clave = String(error?.message ?? '').trim().split('\n')[0].trim()
  if (clave in MENSAJES_PUNTOS) {
    const estado = clave === 'PIN_INCORRECTO' ? 401 : clave === 'SALDO_INSUFICIENTE' ? 402 : 400
    return { mensaje: MENSAJES_PUNTOS[clave], codigo: clave, estado }
  }
  console.error('[Puntos] error no reconocido de la base:', clave || error)
  return { mensaje: 'No pudimos procesar los Chefsitos. Intentá de nuevo.', codigo: 'ERROR', estado: 500 }
}

/**
 * Acredita los puntos de un pedido. Se llama DESPUÉS de insertarlo: si esto
 * falla, el pedido igual quedó registrado. No lanza.
 */
export async function acreditarPuntosDePedido(args: {
  telefono: string
  nombre?: string | null
  pedidoId: string
  total: number
}): Promise<{ puntos: number; ok: boolean; error?: string }> {
  try {
    const tel = normalizarTelefono(args.telefono)
    if (!tel) return { puntos: 0, ok: false, error: 'telefono_invalido' }
    const puntos = calcularPuntosPedido(args.total, await obtenerConfigPuntos())
    if (puntos <= 0) return { puntos: 0, ok: true }

    const { error } = await obtenerSupabaseAdmin().rpc('acreditar_puntos_pedido', {
      p_telefono: tel,
      p_pedido_id: args.pedidoId,
      p_puntos: puntos,
      p_nombre: args.nombre ?? null,
    })
    if (error) return { puntos: 0, ok: false, error: error.message }
    return { puntos, ok: true }
  } catch (e: any) {
    return { puntos: 0, ok: false, error: e?.message ?? String(e) }
  }
}

/**
 * Si un pedido pasa a «cancelado» se le quitan al cliente los puntos que le
 * sumó; si vuelve desde cancelado, se los devuelve.
 */
export async function ajustarPuntosPorEstado(args: {
  telefono: string
  nombre?: string | null
  pedidoId: string
  total: number
  estadoAnterior: string | null | undefined
  estadoNuevo: string
}): Promise<void> {
  const eraCancelado = args.estadoAnterior === 'cancelado'
  const esCancelado = args.estadoNuevo === 'cancelado'
  if (eraCancelado === esCancelado) return

  try {
    const tel = normalizarTelefono(args.telefono)
    if (!tel) return
    const admin = obtenerSupabaseAdmin()
    const puntos = calcularPuntosPedido(args.total, await obtenerConfigPuntos())

    // La base revierte/repone el monto real del libro. Si la regla de
    // puntos ahora vale 0, igual hay que avisarle para que saque lo que
    // se acreditó en su momento; por eso el mínimo es 1 (la base ignora
    // ese número cuando ya hay un movimiento del pedido).
    if (!esCancelado && puntos <= 0) {
      // Al reactivar, solo tiene sentido si antes se había cancelado. Si
      // nunca se acreditó, no se inventa un punto.
      const { data: ultimo } = await admin
        .from('puntos_movimientos')
        .select('concepto')
        .eq('pedido_id', args.pedidoId)
        .in('concepto', ['pedido', 'cancelacion'])
        .order('creado_en', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (ultimo?.concepto !== 'cancelacion') return
    }

    const esReversion = esCancelado
    const { error } = await admin.rpc(
      esReversion ? 'revertir_puntos_pedido' : 'acreditar_puntos_pedido',
      {
        p_telefono: tel,
        p_pedido_id: args.pedidoId,
        p_puntos: Math.max(1, puntos),
        ...(esReversion ? {} : { p_nombre: args.nombre ?? null }),
      }
    )
    if (error) console.error(`[Puntos] ajuste por estado falló para ${args.pedidoId}:`, error.message)
  } catch (e: any) {
    console.error('[Puntos] error ajustando por estado:', e?.message ?? e)
  }
}
