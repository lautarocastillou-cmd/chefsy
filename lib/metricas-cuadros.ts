// Métricas de cuadros para el laboratorio visual.
// Registra la duración REAL de cada cuadro (sin recortes) y mantiene una
// ventana móvil para el FPS promedio. La ventana se reinicia al ocultar o
// recuperar la pestaña para que el tiempo en segundo plano no contamine.

export type ResumenCuadros = {
  fpsPromedio: number
  p95Ms: number
  p99Ms: number
  cuadros: number
  cuadrosSobre50Ms: number
  cuadrosSobre100Ms: number
  ventanaMs: number
}

export type MedidorCuadros = {
  registrar: (deltaMs: number, ahoraMs: number) => void
  reiniciar: () => void
  reiniciarVentana: () => void
  resumen: () => ResumenCuadros
}

export function crearMedidorCuadros(opciones: { ventanaMs?: number; maxMuestras?: number } = {}): MedidorCuadros {
  const ventanaMs = Math.max(500, opciones.ventanaMs ?? 1500)
  const maxMuestras = Math.max(60, opciones.maxMuestras ?? 20_000)
  let muestras: number[] = []
  let inicioMuestras = 0
  let eventos: { t: number; delta: number }[] = []
  let inicioEventos = 0
  let sumaVentana = 0
  let cuadrosSobre50Ms = 0
  let cuadrosSobre100Ms = 0

  const podar = (ahoraMs: number) => {
    const limite = ahoraMs - ventanaMs
    while (inicioEventos < eventos.length && eventos[inicioEventos].t < limite) {
      sumaVentana -= eventos[inicioEventos].delta
      inicioEventos++
    }
    if (inicioEventos > 512 && inicioEventos * 2 > eventos.length) {
      eventos = eventos.slice(inicioEventos)
      inicioEventos = 0
    }
    if (muestras.length - inicioMuestras > maxMuestras) {
      muestras = muestras.slice(muestras.length - maxMuestras)
      inicioMuestras = 0
    }
  }

  return {
    registrar(deltaMs, ahoraMs) {
      if (!Number.isFinite(deltaMs) || deltaMs < 0 || !Number.isFinite(ahoraMs)) return
      muestras.push(deltaMs)
      eventos.push({ t: ahoraMs, delta: deltaMs })
      sumaVentana += deltaMs
      if (deltaMs > 50) cuadrosSobre50Ms++
      if (deltaMs > 100) cuadrosSobre100Ms++
      podar(ahoraMs)
    },
    reiniciar() {
      muestras = []
      inicioMuestras = 0
      eventos = []
      inicioEventos = 0
      sumaVentana = 0
      cuadrosSobre50Ms = 0
      cuadrosSobre100Ms = 0
    },
    reiniciarVentana() {
      eventos = []
      inicioEventos = 0
      sumaVentana = 0
    },
    resumen() {
      const activos = eventos.slice(inicioEventos)
      const activosValidos = activos.filter(e => e.delta > 0)
      const sumaActiva = sumaVentana
      const fpsPromedio = sumaActiva > 0 ? activosValidos.length * 1000 / sumaActiva : 0
      const validos = muestras.slice(inicioMuestras).slice().sort((a, b) => a - b)
      const percentil = (p: number) => {
        if (!validos.length) return 0
        const indice = Math.min(validos.length - 1, Math.max(0, Math.ceil(p * validos.length) - 1))
        return validos[indice]
      }
      return {
        fpsPromedio,
        p95Ms: percentil(0.95),
        p99Ms: percentil(0.99),
        cuadros: muestras.length - inicioMuestras,
        cuadrosSobre50Ms,
        cuadrosSobre100Ms,
        ventanaMs,
      }
    },
  }
}
