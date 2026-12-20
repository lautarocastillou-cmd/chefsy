/**
 * Liderazgo entre pestañas con prioridad a las visibles (Web Locks).
 *
 * Una sola pestaña sostiene la suscripción y las demás la esperan en la cola
 * del candado. La cola es FIFO por antigüedad, así que sin esta capa el
 * liderazgo quedaba en la primera pestaña abierta aunque pasara oculta por
 * horas, con sus temporizadores estrangulados por el navegador.
 *
 * La regla es simple: quien adquiere el candado estando oculta lo suelta al
 * instante, y quien lo tiene y se oculta lo cede. Los relevos avanzan por la
 * cola hasta la primera pestaña visible; si todas están ocultas, nadie
 * sostiene la suscripción (se suspende la actividad innecesaria) y al volver
 * a ser visible se pide el candado de nuevo.
 *
 * La función iniciar corre sólo en la pestaña líder y devuelve la limpieza de
 * la suscripción. Sin Web Locks se ejecuta directo, como antes.
 */
export function liderarConPrioridadVisible(
  nombre: string,
  iniciar: () => () => void,
  alFallarCandado?: () => void,
): { cerrar: () => void; esLider: () => boolean } {
  let cerrado = false
  let lider = false
  let pedida = false
  let ctrl: AbortController | undefined
  let liberar: (() => void) | undefined
  let limpiar: (() => void) | undefined

  const soltarSuscripcion = () => {
    const fn = limpiar
    limpiar = undefined
    fn?.()
  }

  const pedir = () => {
    if (cerrado || pedida || typeof document === 'undefined' || document.hidden) return
    if (typeof navigator === 'undefined' || !navigator.locks) {
      // Sin Web Locks: escucha directa que se suelta al ocultarse.
      pedida = true
      lider = true
      try { limpiar = iniciar() } catch { limpiar = undefined }
      return
    }
    pedida = true
    const miCtrl = new AbortController()
    ctrl = miCtrl
    let concedido = false
    let solicitud: Promise<unknown>
    try {
      solicitud = Promise.resolve(navigator.locks.request(nombre, { signal: miCtrl.signal }, async () => {
        if (cerrado || miCtrl.signal.aborted) return
        concedido = true
        // Oculta al adquirir: suelta al instante y el candado pasa a la siguiente.
        if (document.hidden) return
        lider = true
        try { limpiar = iniciar() } catch { limpiar = undefined }
        await new Promise<void>((resolver) => { liberar = resolver })
        lider = false
        liberar = undefined
        soltarSuscripcion()
      }))
    } catch {
      ctrl = undefined
      pedida = false
      if (!cerrado && !miCtrl.signal.aborted) alFallarCandado?.()
      return
    }
    void solicitud.catch(() => {
      if (!cerrado && !miCtrl.signal.aborted) alFallarCandado?.()
    }).finally(() => {
      if (ctrl !== miCtrl) return
      ctrl = undefined
      pedida = false
      // Si el candado se soltó porque esta pestaña se ocultó un instante y ya
      // volvió a ser visible, hay que pedirlo de nuevo: nadie lo sostiene.
      // También si la solicitud en cola se abortó por ocultarse y ya volvió.
      if ((concedido || miCtrl.signal.aborted) && !cerrado && !lider && typeof document !== 'undefined' && !document.hidden) pedir()
    })
  }

  const ceder = () => {
    if (lider) {
      if (liberar) { liberar(); return }
      // Escucha directa sin candado: se suelta y se vuelve a pedir al mostrarse.
      lider = false
      pedida = false
      soltarSuscripcion()
      return
    }
    // En cola: abortar saca esta pestaña de la fila sin molestar a las demás.
    ctrl?.abort()
  }

  const alCambiarVisibilidad = () => {
    if (cerrado) return
    if (document.hidden) ceder()
    else pedir()
  }

  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', alCambiarVisibilidad)
  pedir()

  return {
    esLider: () => lider,
    cerrar: () => {
      if (cerrado) return
      cerrado = true
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', alCambiarVisibilidad)
      ctrl?.abort()
      liberar?.()
      soltarSuscripcion()
      lider = false
    },
  }
}
