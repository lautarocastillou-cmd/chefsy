import { liderarConPrioridadVisible } from './liderazgo-pestanas'

/**
 * Comparte únicamente el aviso de invalidación. Cada pantalla obtiene los
 * datos con su sesión.
 *
 * Una sola pestaña sostiene la suscripción (Web Lock con prioridad a las
 * visibles) y avisa a las demás por BroadcastChannel: son cableadas locales,
 * no salen por la red.
 */
export function compartirSenal(nombre: string, suscribir: (avisar: () => void) => () => void, actualizar: () => void) {
  if (!navigator.locks || typeof BroadcastChannel === 'undefined') return suscribir(actualizar)
  let canal: BroadcastChannel
  try { canal = new BroadcastChannel(nombre) } catch { return suscribir(actualizar) }
  let cerrado = false
  let respaldo: (() => void) | undefined
  canal.onmessage = () => { if (!cerrado) actualizar() }
  const sesion = liderarConPrioridadVisible(nombre, () => {
    return suscribir(() => {
      if (cerrado) return
      canal.postMessage('actualizar')
      actualizar()
    })
  }, () => {
    // El candado no respondió: se escucha directo, como antes.
    if (!cerrado && !respaldo) respaldo = suscribir(actualizar)
  })
  return () => {
    cerrado = true
    sesion.cerrar()
    respaldo?.()
    canal.close()
  }
}
