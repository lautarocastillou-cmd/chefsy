// Escucha del canal en vivo de la flota para la torre de control.
// Lo que viaja por el canal se valida en lib/rastreo-en-vivo.ts.
import { crearClienteEscucha } from './pedidos-broadcast'
import { liderarConPrioridadVisible } from './liderazgo-pestanas'
import { leerPuntoEnVivo, sincronizarCanales, type PuntoEnVivo } from './rastreo-en-vivo'

export type EscuchaFlota = {
  cerrar: () => void
  /**
   * Incorpora al instante los nombres de canal recién recibidos (vienen en la
   * cabecera de cada consulta a la torre). Sin esto la suscripción inicial
   * esperaba hasta el próximo chequeo de 30 s para enterarse del canal de hoy.
   */
  actualizarCanales: (nombres: string[]) => void
}

/**
 * Escucha el canal en vivo de la flota y entrega cada punto a "recibir".
 *
 * Los nombres de canal cambian a la medianoche. Se piden con "canales" cada
 * 30 s, se escuchan los nuevos al instante cuando llegan por cabecera y se
 * retiran los vencidos: una torre abierta todo el día no acumula canales.
 *
 * Con varias pestañas de cadetería abiertas, una sola sostiene el socket (el
 * candado es un Web Lock, con prioridad a las pestañas visibles) y reenvía
 * cada punto a las demás por BroadcastChannel. Ese canal es local al equipo:
 * las coordenadas no vuelven a salir por la red, y Supabase cuenta un mensaje
 * por navegador en lugar de uno por pestaña. Si la pestaña que escuchaba se
 * cierra u oculta, el liderazgo pasa a otra visible.
 */
export function escucharPuntosFlota(recibir: (punto: PuntoEnVivo) => void, canales: () => string[]): EscuchaFlota {
  const CANDADO = 'chefsy:flota:vivo'
  let conocidos: string[] = []
  const obtenerCanales = () => {
    const nuevos = canales()
    if (nuevos.length) conocidos = nuevos
    return conocidos
  }
  const directa = (): EscuchaFlota => {
    const escucha = suscribir(recibir, obtenerCanales)
    return {
      cerrar: escucha.cerrar,
      actualizarCanales: (nombres) => {
        if (nombres.length) conocidos = nombres
        escucha.actualizarCanales(conocidos)
      },
    }
  }
  if (!navigator.locks || typeof BroadcastChannel === 'undefined') return directa()
  let local: BroadcastChannel
  try { local = new BroadcastChannel(CANDADO) } catch { return directa() }
  local.onmessage = e => {
    const punto = leerPuntoEnVivo(e.data)
    if (punto) recibir(punto)
  }
  let activa: EscuchaFlota | undefined
  const sesion = liderarConPrioridadVisible(CANDADO, () => {
    const escucha = suscribir(punto => { local.postMessage(punto); recibir(punto) }, obtenerCanales)
    activa = escucha
    return () => {
      if (activa === escucha) activa = undefined
      escucha.cerrar()
    }
  })
  return {
    cerrar: () => {
      sesion.cerrar()
      local.close()
    },
    actualizarCanales: (nombres) => {
      if (nombres.length) conocidos = nombres
      // Si esta pestaña no lidera, los nombres quedan guardados y los toma la
      // suscripción en cuanto gane el liderazgo.
      activa?.actualizarCanales(obtenerCanales())
    },
  }
}

function suscribir(recibir: (punto: PuntoEnVivo) => void, canales: () => string[]): EscuchaFlota {
  const cliente = crearClienteEscucha()
  if (!cliente) return { cerrar: () => {}, actualizarCanales: () => {} }
  const vivos = new Map<string, ReturnType<typeof cliente.channel>>()
  let vigente = true
  const escuchar = () => {
    if (!vigente) return
    const { agregar, quitar } = sincronizarCanales([...vivos.keys()], canales())
    for (const nombre of quitar) {
      const canal = vivos.get(nombre)
      if (!canal) continue
      vivos.delete(nombre)
      void cliente.removeChannel(canal)
    }
    for (const nombre of agregar) {
      const canal = cliente.channel(nombre)
      canal.on('broadcast', { event: 'posicion' }, ({ payload }) => {
        if (!vigente || vivos.get(nombre) !== canal) return
        const punto = leerPuntoEnVivo(payload)
        if (punto) recibir(punto)
      }).subscribe()
      vivos.set(nombre, canal)
    }
  }
  escuchar()
  const reloj = setInterval(escuchar, 30_000)
  return {
    actualizarCanales: () => escuchar(),
    cerrar: () => {
      vigente = false
      clearInterval(reloj)
      for (const canal of vivos.values()) void cliente.removeChannel(canal)
      vivos.clear()
    },
  }
}
