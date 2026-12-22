type Punto = [number, number]

// ├ìndice del segmento y fracci├│n recorrida. Se calcula al recibir GPS, fuera del bucle de dibujo.
export function proyectarGps(p: Punto, ruta: Punto[], desde: number) {
  const cos = Math.cos(p[0] * Math.PI / 180)
  let error = Infinity
  let avance = 0
  for (let i = Math.max(0, desde - 1); i < ruta.length - 1; i++) {
    const a = ruta[i], b = ruta[i + 1]
    const x = (p[1] - a[1]) * cos, y = p[0] - a[0]
    const dx = (b[1] - a[1]) * cos, dy = b[0] - a[0]
    const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)))
    const d = (x - dx * t) ** 2 + (y - dy * t) ** 2
    if (d < error) {
      error = d
      avance = i + t
    }
  }
  return { avance, error: Math.sqrt(error) * 111320 }
}

export function prepararTrayecto(inicio: Punto, fin: Punto, ruta: Punto[], desde: number) {
  const cos = Math.cos(inicio[0] * Math.PI / 180)
  const distancia = (a: Punto, b: Punto) =>
    111320 * Math.hypot(a[0] - b[0], (a[1] - b[1]) * cos)
  const directa = distancia(inicio, fin)
  const a = proyectarGps(inicio, ruta, desde)
  const b = proyectarGps(fin, ruta, desde)
  const primero = Math.floor(a.avance)
  const coincide = directa >= 8 && a.error <= 15 && b.error <= 15 && b.avance > a.avance
  // Conservar ambos extremos reales. Descartar vueltas, cruces ambiguos y desv├¡os.
  const puntos = coincide ? [inicio, ...ruta.slice(primero + 1, Math.ceil(b.avance)), fin] : [inicio, fin]
  const acumulada = [0]
  for (let i = 1; i < puntos.length; i++) {
    acumulada.push(acumulada[i - 1] + distancia(puntos[i - 1], puntos[i]))
  }
  const total = acumulada[acumulada.length - 1]
  const usarRuta = coincide && total <= directa * 1.65
  const metros = usarRuta ? total : directa
  function posicion(fraccion: number): Punto {
    if (fraccion >= 1) return fin
    if (fraccion <= 0) return inicio
    const recorrido = metros * fraccion
    let i = 0
    if (usarRuta) while (i < puntos.length - 2 && acumulada[i + 1] <= recorrido) i++
    const origen = puntos[i], destino = usarRuta ? puntos[i + 1] : fin
    const t = usarRuta ? (recorrido - acumulada[i]) / (acumulada[i + 1] - acumulada[i] || 1) : fraccion
    return [origen[0] + (destino[0] - origen[0]) * t, origen[1] + (destino[1] - origen[1]) * t]
  }
  return { metros, posicion }
}

type Dibujar = (lat: number, lng: number, rumbo: number, final: boolean, ahora: number) => void

// El reloj del GPS ordena las muestras. El reloj de pantalla solo controla el dibujo.
export function crearReproductorGpsLegado(origen: Punto, marca: number, rumbo = 0) {
  type Tramo = { camino: ReturnType<typeof prepararTrayecto>; ms: number; recorrido: number }
  const cola: Tramo[] = []
  let destino = origen
  let visible = origen
  let llegada = performance.now()
  let cuadro = llegada
  let velocidad = 0
  let sospechoso: Punto | undefined
  let raf: number | null = null
  let pintar: Dibujar
  let intervalo = 15

  function agregar(fin: Punto, t: number, ahora: number, ruta: Punto[] = [], indice = 0) {
    if (t && marca && t <= marca) return false
    if (!fin.every(Number.isFinite) || Math.abs(fin[0]) > 90 || Math.abs(fin[1]) > 180) return false
    const lapso = t && marca ? t - marca : ahora - llegada
    let camino = prepararTrayecto(destino, fin, ruta, indice)
    if (camino.metros < 1) return false
    // Esperar una segunda lectura cercana antes de aceptar un salto inveros├¡mil.
    if (camino.metros > 60 + Math.max(1000, lapso) * 0.035 &&
        (!sospechoso || prepararTrayecto(sospechoso, fin, [], 0).metros > 100)) {
      sospechoso = fin
      return false
    }
    sospechoso = undefined
    if (!cola.length) cuadro = ahora
    // Acotar la memoria ante una r├ífaga excepcional, conservando la posici├│n visible.
    if (cola.length >= 8) {
      cola.length = 0
      camino = prepararTrayecto(visible, fin, ruta, indice)
    }
    const ms = Math.max(1000, Math.min(30000, lapso, camino.metros * 1000))
    cola.push({ camino, ms, recorrido: 0 })
    destino = fin
    marca = t || marca
    llegada = ahora
    return true
  }

  function avanzar(ahora: number, completar = false) {
    const tramo = cola[0]
    if (!tramo) return
    // Un bloqueo de la interfaz no debe convertirse en un avance de varios segundos.
    const dt = Math.min(64, Math.max(0, ahora - cuadro))
    cuadro = ahora
    const { camino, ms } = tramo
    const pendiente = cola.reduce((s, c) => s + c.ms * (1 - c.recorrido / c.camino.metros), 0)
    // Reservar una fracci├│n de segundo para absorber variaciones de red. Si hay
    // m├ís tramos en espera, recuperar el exceso gradualmente, incluso en tramos largos.
    const reserva = Math.min(600, ms * 0.15)
    const recuperar = Math.min(1.6, Math.max(1, 1 + (pendiente - ms - reserva) / 1200))
    const objetivo = Math.min(22, camino.metros * 1000 / ms * recuperar)
    velocidad += (objetivo - velocidad) * (1 - Math.exp(-dt / 240))
    tramo.recorrido += velocidad * dt / 1000
    // Evitar repetir un cuadro al quedar una fracci├│n de mil├¡metro por redondeo.
    const progreso = camino.metros - tramo.recorrido < 0.001 ? 1 : tramo.recorrido / camino.metros
    visible = completar ? destino : camino.posicion(progreso)
    const margen = Math.min(0.15, 4 / camino.metros)
    const a = camino.posicion(progreso - margen), b = camino.posicion(progreso + margen)
    const angulo = Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI
    rumbo = (rumbo + ((angulo - rumbo + 540) % 360 - 180) * (1 - Math.exp(-dt / 130)) + 360) % 360
    if (completar) cola.length = 0
    else if (progreso >= 1) cola.shift()
    if (!cola.length) velocidad = 0
    return { punto: visible, rumbo, final: !cola.length }
  }

  function detener() {
    if (raf !== null) cancelAnimationFrame(raf)
    raf = null
    document.removeEventListener('visibilitychange', ocultar)
  }
  function ocultar() {
    if (document.hidden) paso(performance.now(), true)
  }
  function paso(ahora: number, completar = false) {
    if (completar || ahora - cuadro >= intervalo) {
      const estado = avanzar(ahora, completar)
      if (estado) pintar(...estado.punto, estado.rumbo, estado.final, ahora)
    }
    if (!cola.length) detener()
    else raf = requestAnimationFrame(paso)
  }
  function reproducir(dibujar: Dibujar, ligero: boolean) {
    pintar = dibujar
    intervalo = ligero ? 32 : 15
    if (document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      paso(performance.now(), true)
    } else if (raf === null && cola.length) {
      document.addEventListener('visibilitychange', ocultar)
      raf = requestAnimationFrame(paso)
    }
  }
  return { agregar, avanzar, reproducir, detener, pendiente: () => cola.length > 0 }
}
