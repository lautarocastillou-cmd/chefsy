// ─────────────────────────────────────────────────────────────────────────────
// lib/realtime-senal.ts
// Emisor genérico de señales de "cambió algo" para el panel en vivo.
//
// POR QUÉ EXISTE
// Las tablas de negocio están cerradas a `anon` por RLS (ver supabase/migrations/).
// Eso rompe `postgres_changes`, que NO pasa por route handlers: Supabase Realtime
// autentica contra la base directamente y un JWT anónimo no alcanza.
//
// La solución es separar "señal" de "dato":
//   1. El servidor avisa QUE algo cambió, sin decir QUÉ.
//   2. El panel recibe la señal y refetchea los datos por un route handler
//      normal, que sí valida sesión.
//
// El broadcast NO filtra información: quien conoce el nombre del canal recibe
// todo lo que se publique en él. Por eso hay dos clases de canal:
//
//   1. Canales de nombre fijo (chefsy-pedidos, chefsy-cadetes): el payload es
//      mínimo a propósito y el cliente ignora su contenido para volver a pedir
//      los datos al servidor con su sesión. Si se le agrega un campo con datos
//      de personas o de ubicación, esto vuelve a ser una fuga.
//   2. Canales con secreto en el nombre (ver lib/gps-viaje.ts): pueden llevar
//      coordenadas porque solo los entrega una API con sesión o un enlace
//      único de seguimiento. La ubicación en vivo de un cadete es un dato
//      sensible: nunca publicarla en un canal de la clase 1.
// ─────────────────────────────────────────────────────────────────────────────

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { emitirContado } from './monitor-consumo'

function obtenerUrlYClave(): { url: string; clave: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  // La service_role es la única que puede emitir por el endpoint de broadcast.
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !clave) return null
  return { url, clave }
}

/**
 * Emite una señal de cambio en un canal. Fire-and-forget: si falla, el panel
 * igual refresca por su poll de respaldo, así que nunca debe romper la
 * operación que la disparó.
 *
 * Devuelve false cuando no se envió: sin configuración, por un error de red o
 * porque este mes ya se emitió demasiado (ver crearContadorRealtime). Quien
 * necesita saber si el aviso llegó debe mirar el retorno y no dar nada por
 * enviado.
 */
export async function emitirSenal(
  canal: string,
  evento: string,
  payload: Record<string, unknown>,
  adicional?: string | string[]
): Promise<boolean> {
  const topics = [canal, ...(Array.isArray(adicional) ? adicional : adicional ? [adicional] : [])]
  return emitirSenales(topics.map((topic) => ({ topic, event: evento, payload })))
}

/**
 * Envía varios mensajes con payloads distintos en **una sola** solicitud HTTP
 * al endpoint de broadcast. Supabase cobra por mensaje publicado (uno por
 * tema), así que agrupar no cambia el costo de Realtime, pero sí reduce las
 * conexiones salientes del servidor.
 */
export async function emitirSenales(
  mensajes: { topic: string; event: string; payload: Record<string, unknown> }[]
): Promise<boolean> {
  if (!mensajes.length) return false
  const config = obtenerUrlYClave()
  if (!config) return false

  const enviar = async () => {
    const res = await fetch(`${config.url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: config.clave,
        Authorization: `Bearer ${config.clave}`,
      },
      body: JSON.stringify({ messages: mensajes }),
      // Sin plazo el envío podía colgar la posición del cadete hasta que venza el socket.
      signal: AbortSignal.timeout(4000),
    })
    // El endpoint de broadcast responde 200 aunque un canal no tenga oyentes.
    if (!res.ok) throw new Error('Realtime respondió ' + res.status)
  }

  return emitirContado(enviar, mensajes.length)
}

/**
 * Cliente anónimo SOLO para escuchar broadcasts. No consulta filas de ninguna
 * tabla, así que no necesita ninguna política RLS de SELECT.
 */
export function crearClienteEscucha(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const clave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !clave) return null

  return createClient(url, clave, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 20 } },
  })
}
