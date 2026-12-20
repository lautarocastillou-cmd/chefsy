type Punto = [number, number]

// Filtrar irregularidades de red sin arrastrar una pausa larga a los tramos siguientes.
export function ritmoGps(lapso: number, anterior: number, metros: number) {
  const regular = lapso >= 1000 && lapso <= 15000
  const ritmo = regular
    ? Math.min(10000, anterior ? anterior * 0.35 + lapso * 0.65 : lapso)
    : lapso > 15000 ? 0 : anterior
  // Tras una detención, no estirar unos pocos metros durante todo el intervalo.
  const duracion = Math.min(ritmo || 4000, Math.max(900, metros * 400))
  return { ritmo, duracion }
}

// Índice del segmento y fracción recorrida. Se calcula al recibir GPS, fuera del bucle de dibujo.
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
  // Conservar ambos extremos reales. Descartar vueltas, cruces ambiguos y desvíos.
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
