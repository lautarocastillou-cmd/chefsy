// ─────────────────────────────────────────────────────
// lib/puntos-servidor.ts
// Núcleo del programa de puntos «Chefsitos». Solo servidor.
//
// Toda mutación de puntos pasa por las funciones de la base (migración 012),
// que son transaccionales e idempotentes. Acá solo se les da forma y se
// traducen sus errores a mensajes para el cliente.
//
// La regla de acumulación vive en configuracion_operativa.prioridades.puntos:
//   puntos = floor(total / cadaPesos)
//   • cadaPesos 20  →  1 Chefsito cada $20
//   • cadaPesos 100 →  1 Chefsito cada $100
// Antes de dividir se descuenta el valor de los combos/promos (productos
// marcados como es_combo): se cobran, pero no suman. Ver migración 035.
//
// Solo se guarda `cadaPesos`. Antes la regla tenía dos campos (porcentaje +
// cada cuántos pesos) que definían lo mismo y confundían. Al leer se acepta
// el formato viejo y se traduce, para no perder la equivalencia de lo que ya
// estaba configurado.
// ─────────────────────────────────────────────────────

import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { CANTIDAD_ANUNCIO } from '@/lib/anuncio-chefsitos'
import { obtenerDeCache, guardarEnCache, invalidarCache } from '@/lib/cache-servidor'
import {
  calcularPuntosParaAjuste,
  decidirAjustePuntos,
  type UltimoMovimiento,
} from '@/lib/puntos-estado'

export interface ConfigPuntos {
  activo: boolean
  /** Cada cuántos pesos se gana 1 Chefsito. Mínimo 1. */
  cadaPesos: number
  anuncioActivo: boolean
  cantidadAnuncio: number
}

export const CONFIG_PUNTOS_DEFECTO: ConfigPuntos = {
  activo: true, cadaPesos: 20, anuncioActivo: true, cantidadAnuncio: CANTIDAD_ANUNCIO,
}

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
/**
 * Descarta valores imposibles y rellena los faltantes con el default.
 *
 * Acepta también el formato viejo (porcentaje + cadaPesos): en ese caso se
 * traduce a "cada cuántos pesos vale 1 Chefsito" para no cambiar la regla que
 * el local ya tenía configurada.
 */
export function sanitizarConfigPuntos(valor: unknown): ConfigPuntos {
  const v = (valor && typeof valor === 'object' ? valor : {}) as Record<string, unknown>
  const entero = (x: unknown, fallback: number, min: number, max: number) => {
    const n = Math.floor(Number(x))
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
  }

  let cadaPesos = entero(v.cadaPesos, CONFIG_PUNTOS_DEFECTO.cadaPesos, 1, 100000)

  // Formato viejo: "porcentaje % del total, en bloques de cadaPesos".
  // Equivale a 1 punto cada (100 / porcentaje * cadaPesos) pesos.
  const porcentajeViejo = v.porcentaje === undefined ? null : Number(v.porcentaje)
  if (porcentajeViejo !== null && Number.isFinite(porcentajeViejo) && porcentajeViejo > 0) {
    const equivalente = (100 / porcentajeViejo) * cadaPesos
    cadaPesos = entero(equivalente, CONFIG_PUNTOS_DEFECTO.cadaPesos, 1, 100000)
  }

  return {
    activo: v.activo === undefined ? CONFIG_PUNTOS_DEFECTO.activo : Boolean(v.activo),
    cadaPesos,
    anuncioActivo: v.anuncioActivo !== false,
    cantidadAnuncio: entero(v.cantidadAnuncio, CANTIDAD_ANUNCIO, 1, 100000),
  }
}

/**
 * Lee la regla de acumulación. Si la tabla no responde, devuelve el valor
 * por defecto: un pedido no se queda sin sumar puntos por un error acá.
 */
export async function obtenerConfigPuntos(): Promise<ConfigPuntos> {
  const cacheado = obtenerDeCache<ConfigPuntos>(CLAVE_CACHE)
  if (cacheado) return cacheado

  // Si falla la lectura, conservamos el cálculo de respaldo sin publicitarlo.
  let config = { ...CONFIG_PUNTOS_DEFECTO, anuncioActivo: false }
  try {
    const supabase = obtenerSupabaseAdmin()
    const { data, error } = await supabase
      .from('configuracion_operativa')
      .select('prioridades')
      .eq('id', 1)
      .maybeSingle()
    if (!error) config = sanitizarConfigPuntos((data as any)?.prioridades?.puntos)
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
  const cada = Math.max(1, Math.floor(Number(config.cadaPesos) || CONFIG_PUNTOS_DEFECTO.cadaPesos))
  return Math.max(0, Math.floor(t / cada))
}

/** Mensajes de las excepciones de la base, para mostrar tal cual. */
export const MENSAJES_PUNTOS: Record<string, string> = {
  TELEFONO_INVALIDO: 'Ingresá un número de teléfono válido.',
  SIN_PIN: 'Todavía no tenés un PIN de Chefsitos. Creá tu cuenta y pedí el código por WhatsApp. Tus Chefsitos se siguen acumulando.',
  PIN_INCORRECTO: 'El PIN es incorrecto.',
  YA_TIENE_PIN: 'Esta cuenta ya tiene PIN. Para cambiarlo, el cliente tiene que saber el PIN actual.',
  PIN_INVALIDO: 'El PIN tiene que tener 4 dígitos.',
  SIN_PEDIDOS_ENTREGADOS: 'Para crear el PIN necesitás tener al menos un pedido entregado con este número.',
  PIN_DEBE_FIJARLO_EL_LOCAL: 'Todavía no tenés un PIN. Creá tu cuenta y pedí el código por WhatsApp. Mientras tanto tus Chefsitos se siguen acumulando.',
  CODIGO_INVALIDO: 'El codigo de activacion no tiene el formato correcto.',
  CODIGO_NO_ENCONTRADO: 'No hay ninguna solicitud con ese codigo.',
  SOLICITUD_YA_RESUELTA: 'Esa solicitud ya se resolvio antes.',
  SOLICITUD_VENCIDA: 'Esa solicitud vencio. Proponá un PIN nuevo.',
  SALDO_INSUFICIENTE: 'No tenés Chefsitos suficientes para este premio.',
  CANJE_CANCELADO: 'Este canje se canceló. Volvé a consultar tu saldo.',
  NIVEL_INSUFICIENTE: 'Este premio requiere un nivel superior.',
  CANJES_PAUSADOS: 'Los canjes están en pausa. Tu saldo sigue guardado.',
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
  console.error('[Puntos] Error de base de datos sin clasificar')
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

    const { data, error } = await obtenerSupabaseAdmin().rpc('acreditar_puntos_pedido', {
      p_telefono: tel,
      p_pedido_id: args.pedidoId,
      p_puntos: puntos,
      p_nombre: args.nombre ?? null,
    })
    if (error) return { puntos: 0, ok: false, error: error.message }

    // La base devuelve lo que acreditó DE VERDAD. Si el pedido ya estaba
    // acreditado devuelve 0, y en ese caso no hay que tocar la columna del
    // pedido: el crédito ya existía de antes. Si devuelve un número, ese
    // es el monto real que entró al libro y es el que va en el pedido.
    const acreditado = Number(data) || 0
    return { puntos: acreditado, ok: true }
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
  try {
    const tel = normalizarTelefono(args.telefono)
    if (!tel) return
    const admin = obtenerSupabaseAdmin()

    // Qué último movimiento tiene este pedido en el libro. Define si hay
    // algo que revertir o que reponer. Si nunca se tocó el libro, no hay
    // nada que mover: reactivar un pedido que nunca acreditó puntos no
    // puede inventar un crédito (si lo hiciera, el saldo quedaría
    // inflado para siempre, porque la reversión solo revierte lo que
    // Finds acreditó).
    const { data: ultimo } = await admin
      .from('puntos_movimientos')
      .select('concepto')
      .eq('pedido_id', args.pedidoId)
      .in('concepto', ['pedido', 'cancelacion'])
      .order('creado_en', { ascending: false })
      .limit(1)
      .maybeSingle()

    const ultimoMovimiento: UltimoMovimiento =
      ultimo?.concepto === 'pedido'
        ? 'pedido'
        : ultimo?.concepto === 'cancelacion'
          ? 'cancelacion'
          : null

    const ajuste = decidirAjustePuntos({
      estadoAnterior: args.estadoAnterior,
      estadoNuevo: args.estadoNuevo,
      ultimoMovimiento,
    })

    if (ajuste === 'nada') return

    // La base revierte/repone el monto real del libro. Si la regla de
    // puntos ahora vale 0, igual hay que avisarle para que saque lo que
    // se acreditó en su momento; por eso el mínimo es 1 (la base ignora
    // ese número cuando ya hay un movimiento del pedido).
    const puntos = calcularPuntosParaAjuste({
      puntosCalculados: calcularPuntosPedido(args.total, await obtenerConfigPuntos()),
      ajuste,
    })

    const esReversion = ajuste === 'revertir'
    const { error } = await admin.rpc(
      esReversion ? 'revertir_puntos_pedido' : 'acreditar_puntos_pedido',
      {
        p_telefono: tel,
        p_pedido_id: args.pedidoId,
        p_puntos: puntos,
        ...(esReversion ? {} : { p_nombre: args.nombre ?? null }),
      }
    )
    if (error) console.error(`[Puntos] ajuste por estado falló para ${args.pedidoId}:`, error.message)
  } catch (e: any) {
    console.error('[Puntos] error ajustando por estado:', e?.message ?? e)
  }
}
