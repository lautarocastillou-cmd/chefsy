// Una consulta por tramo. Cada mapa puede dejar de esperar sin interrumpir
// a otro que todavía usa la misma ruta.
export function crearColaRutas<T>(limite: number) {
  type Tarea = {
    iniciar: () => void
    controlador: AbortController
    promesa: Promise<T | null>
    consumidores: number
  }
  const porClave = new Map<string, Tarea>()
  const pendientes = new Set<Tarea>()
  let activas = 0

  function procesar() {
    for (const tarea of pendientes) {
      if (activas >= limite) break
      pendientes.delete(tarea)
      activas++
      tarea.iniciar()
    }
  }

  function crear(clave: string, ms: number, ejecutar: (signal: AbortSignal) => Promise<T | null>) {
    const controlador = new AbortController()
    let iniciar!: () => void
    const turno = new Promise<void>(resolver => { iniciar = resolver })
    const promesa = turno.then(async () => {
      const timeout = setTimeout(() => controlador.abort(), ms)
      try {
        return controlador.signal.aborted ? null : await ejecutar(controlador.signal)
      } finally {
        clearTimeout(timeout)
        if (porClave.get(clave) === tarea) porClave.delete(clave)
        activas--
        procesar()
      }
    })
    const tarea: Tarea = { iniciar, controlador, promesa, consumidores: 0 }
    porClave.set(clave, tarea)
    pendientes.add(tarea)
    procesar()
    return tarea
  }

  return async (clave: string, signal: AbortSignal | undefined, ms: number,
    ejecutar: (signal: AbortSignal) => Promise<T | null>) => {
    if (signal?.aborted) throw new DOMException('Ruta cancelada', 'AbortError')
    const tarea = porClave.get(clave) ?? crear(clave, ms, ejecutar)
    tarea.consumidores++
    if (!signal) return tarea.promesa
    return new Promise<T | null>((resolver, rechazar) => {
      const cancelar = () => {
        if (--tarea.consumidores === 0 && porClave.get(clave) === tarea) {
          porClave.delete(clave)
          pendientes.delete(tarea)
          tarea.controlador.abort()
        }
        rechazar(new DOMException('Ruta cancelada', 'AbortError'))
      }
      signal.addEventListener('abort', cancelar, { once: true })
      tarea.promesa.then(resolver, rechazar).finally(() => signal.removeEventListener('abort', cancelar))
    })
  }
}
