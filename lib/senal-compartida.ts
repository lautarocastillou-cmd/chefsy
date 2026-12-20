import { liderarConPrioridadVisible } from './liderazgo-pestanas'

/**
 * Comparte únicamente el aviso de invalidación. Cada pantalla obtiene los
 * datos con su sesión.
 *
 * Una sola pestaña sostiene la suscripción (Web Lock con prioridad a las
 * visibles) y avisa a las demás por BroadcastChannel: son cableadas locales,
 * no salen por la red. La ruta directa (sin Web Locks o ante un rechazo del
 * candado) también se suspende en segundo plano y vuelve al mostrarse.
 */
export function compartirSenal(nombre: string, suscribir: (avisar: () => void) => () => void, actualizar: () => void) {
  // Suscripción directa con suspensión en oculto.
  const directa = (avisar: () => void) => {
    let cerrarSub: (() => void) | undefined
    let cerrado = false
    const abrir = () => {
      if (cerrado || cerrarSub) return
      if (typeof document !== 'undefined' && document.hidden) return
      cerrarSub = suscribir(avisar)
    }
    const alCambiarVisibilidad = () => {
      if (typeof document === 'undefined') return
      if (document.hidden) {
        const cerrar = cerrarSub
        cerrarSub = undefined
        cerrar?.()
      } else abrir()
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', alCambiarVisibilidad)
    abrir()
    return () => {
      cerrado = true
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', alCambiarVisibilidad)
      const cerrar = cerrarSub
      cerrarSub = undefined
      cerrar?.()
    }
  }

  if (typeof navigator === 'undefined' || !navigator.locks || typeof BroadcastChannel === 'undefined') return directa(actualizar)
  let canal: BroadcastChannel
  try { canal = new BroadcastChannel(nombre) } catch { return directa(actualizar) }
  let cerrado = false
  let respaldo: (() => void) | undefined
  let respaldoActivo = false
  canal.onmessage = () => { if (!cerrado && !respaldoActivo) actualizar() }
  const sesion = liderarConPrioridadVisible(nombre, () => {
    respaldoActivo = false
    respaldo?.()
    respaldo = undefined
    return suscribir(() => {
      if (cerrado) return
      canal.postMessage('actualizar')
      actualizar()
    })
  }, () => {
    // El candado no respondió: se escucha directo, como antes.
    if (!cerrado && !respaldo) {
      respaldoActivo = true
      respaldo = directa(actualizar)
    }
  })
  return () => {
    cerrado = true
    respaldoActivo = false
    sesion.cerrar()
    respaldo?.()
    respaldo = undefined
    canal.close()
  }
}
