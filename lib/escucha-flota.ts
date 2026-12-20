// Escucha del canal en vivo de la flota para la torre de control.
// Lo que viaja por el canal se valida en lib/rastreo-en-vivo.ts.
import { crearClienteEscucha } from './pedidos-broadcast'
import { leerPuntoEnVivo, type PuntoEnVivo } from './rastreo-en-vivo'

/**
 * Escucha el canal en vivo de la flota y entrega cada punto a "recibir".
 *
 * Los nombres de canal cambian a la medianoche. Se piden con "canales" cada 30 s
 * y se escuchan los nuevos sin tirar los anteriores.
 *
 * Con varias pestañas de cadetería abiertas, una sola sostiene el socket (el
 * candado es un Web Lock) y reenvía cada punto a las demás por BroadcastChannel.
 * Ese canal es local al equipo: las coordenadas no vuelven a salir por la red, y
 * Supabase cuenta un mensaje por navegador en lugar de uno por pestaña. Si la
 * pestaña que escuchaba se cierra, el navegador le pasa el candado a otra.
 *
 * Devuelve la función que deja de escuchar.
 */
export function escucharPuntosFlota(recibir: (punto: PuntoEnVivo) => void, canales: () => string[]) {
  const CANDADO = 'chefsy:flota:vivo'
  if (!navigator.locks || typeof BroadcastChannel === 'undefined') return suscribir(recibir, canales)
  let local: BroadcastChannel
  try { local = new BroadcastChannel(CANDADO) } catch { return suscribir(recibir, canales) }
  const ctrl = new AbortController()
  let cerrarEscucha: (() => void) | undefined
  let liberar: (() => void) | undefined
  local.onmessage = e => {
    const punto = leerPuntoEnVivo(e.data)
    if (punto) recibir(punto)
  }
  // Mientras otra pestaña tenga el candado, esta queda en cola y recibe los puntos
  // reenviados. En cuanto aquella se cierra, el navegador le pasa el candado y
  // arranca su propio socket: nunca se queda muda.
  void navigator.locks.request(CANDADO, { signal: ctrl.signal }, () => {
    if (ctrl.signal.aborted) return
    cerrarEscucha = suscribir(punto => { local.postMessage(punto); recibir(punto) }, canales)
    return new Promise<void>(resolver => { liberar = resolver })
  }).catch(() => { /* se canceló al desmontar */ })
  return () => {
    ctrl.abort()
    cerrarEscucha?.()
    liberar?.()
    local.close()
  }
}

function suscribir(recibir: (punto: PuntoEnVivo) => void, canales: () => string[]) {
  const cliente = crearClienteEscucha()
  if (!cliente) return () => {}
  const vivos = new Map<string, ReturnType<typeof cliente.channel>>()
  const escuchar = () => {
    for (const nombre of canales()) {
      if (vivos.has(nombre)) continue
      const canal = cliente.channel(nombre)
      canal.on('broadcast', { event: 'posicion' }, ({ payload }) => {
        const punto = leerPuntoEnVivo(payload)
        if (punto) recibir(punto)
      }).subscribe()
      vivos.set(nombre, canal)
    }
  }
  escuchar()
  const reloj = setInterval(escuchar, 30_000)
  return () => {
    clearInterval(reloj)
    for (const canal of vivos.values()) void cliente.removeChannel(canal)
  }
}
