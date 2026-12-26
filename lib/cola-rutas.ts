// Una consulta por tramo. Cada mapa puede dejar de esperar sin interrumpir
// a otro que todavía usa la misma ruta. Si el último interesado cancela, se
// aborta la solicitud compartida; si todavía queda alguno, sigue en curso.
export function crearColaRutas<T>(limite: number) {
  const cupo = Math.max(1, Math.floor(limite))
  type Tarea = {
    iniciar: () => void
    controlador: AbortController
    promesa: Promise<T | null>
    consumidores: number
    iniciada: boolean
    cancelada: boolean
  }
  const porClave = new Map<string, Tarea>()
  const pendientes = new Set<Tarea>()
  let activas = 0

  function procesar() {
    for (const tarea of pendientes) {
      if (activas >= cupo) break
      pendientes.delete(tarea)
      if (tarea.cancelada) continue
      tarea.iniciada = true
      activas++
      tarea.iniciar()
    }
  }

  function crear(clave: string, ms: number, ejecutar: (signal: AbortSignal) => Promise<T | null>) {
    const controlador = new AbortController()
    let resolverTurno!: () => void
    const turno = new Promise<void>(resolver => { resolverTurno = resolver })
    const tarea = {
      iniciar: resolverTurno,
      controlador,
      consumidores: 0,
      iniciada: false,
      cancelada: false,
      promesa: Promise.resolve(null) as Promise<T | null>,
    }
    tarea.promesa = turno.then(async () => {
      let timeout: ReturnType<typeof setTimeout> | null = null
      try {
        if (tarea.cancelada && !tarea.iniciada) return null
        if (controlador.signal.aborted) return null
        timeout = setTimeout(() => controlador.abort(), ms)
        const resultado = await ejecutar(controlador.signal)
        return controlador.signal.aborted ? null : resultado
      } finally {
        if (timeout) clearTimeout(timeout)
        if (porClave.get(clave) === tarea) porClave.delete(clave)
        if (tarea.iniciada) activas--
        procesar()
      }
    })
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
          if (!tarea.iniciada) {
            tarea.cancelada = true
            pendientes.delete(tarea)
            tarea.iniciar()
          } else {
            tarea.controlador.abort()
          }
        }
        rechazar(new DOMException('Ruta cancelada', 'AbortError'))
      }
      signal.addEventListener('abort', cancelar, { once: true })
      tarea.promesa.then(resolver, rechazar).finally(() => signal.removeEventListener('abort', cancelar))
    })
  }
}
