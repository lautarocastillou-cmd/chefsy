// Bloque 9A experimental: detección causal de llegada real.
// No consulta red, Supabase ni almacena datos. Cada muestra se procesa en orden
// y la confirmación exige permanecer en la zona de destino, no sólo pasar cerca.

export type PuntoLlegada = { lat: number; lng: number }

export type MuestraLlegada = {
  lat: number
  lng: number
  t: number
  precision?: number | null
}

export type EstadoLlegada = 'sin-datos' | 'fuera' | 'aproximando' | 'en-zona' | 'confirmada'

export type MotivoLlegada =
  | 'sin-destino'
  | 'muestra-invalida'
  | 'tiempo-repetido'
  | 'precision-insuficiente'
  | 'fuera-zona'
  | 'aproximando'
  | 'recolectando'
  | 'confirmada'

export type ResultadoLlegada = {
  aceptada: boolean
  estado: EstadoLlegada
  confirmada: boolean
  distanciaM: number | null
  dentroRadioEntrada: boolean
  dentroZonaAmpliada: boolean
  tiempoEnZonaMs: number
  muestrasEnZona: number
  entradaEnMs: number | null
  confirmadaEnMs: number | null
  centroZona: PuntoLlegada | null
  motivo: MotivoLlegada
}

export type OpcionesDetectorLlegada = {
  radioEntradaM?: number
  radioZonaM?: number
  radioSalidaM?: number
  permanenciaMinMs?: number
  muestrasMinimas?: number
  dispersionMaximaM?: number
  radioConfirmacionM?: number
  desplazamientoMaximoM?: number
  huecoMaximoMs?: number
  precisionMaximaM?: number
}

export type DetectorLlegada = {
  procesar: (muestra: MuestraLlegada) => ResultadoLlegada
  estado: () => ResultadoLlegada
  reiniciar: () => void
}

export function distanciaEntrePuntosM(a: PuntoLlegada, b: PuntoLlegada): number {
  const metrosLat = 111_320
  const cos = Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180)
  return Math.hypot((b.lat - a.lat) * metrosLat, (b.lng - a.lng) * metrosLat * cos)
}

function puntoValido(p: PuntoLlegada | null | undefined): p is PuntoLlegada {
  return !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180
}

function medianaLlegada(valores: number[]): number | null {
  if (!valores.length) return null
  const ordenados = [...valores].sort((a, b) => a - b)
  const mitad = Math.floor(ordenados.length / 2)
  return ordenados.length % 2 === 1
    ? ordenados[mitad]
    : (ordenados[mitad - 1] + ordenados[mitad]) / 2
}

export function crearDetectorLlegada(
  destino: PuntoLlegada | null | undefined,
  opciones: OpcionesDetectorLlegada = {},
): DetectorLlegada {
  const destinoValido = puntoValido(destino) ? { lat: destino.lat, lng: destino.lng } : null
  const radioEntradaM = Math.max(1, opciones.radioEntradaM ?? 90)
  const radioZonaM = Math.max(radioEntradaM, opciones.radioZonaM ?? 150)
  const radioSalidaM = Math.max(radioZonaM, opciones.radioSalidaM ?? 180)
  const permanenciaMinMs = Math.max(0, opciones.permanenciaMinMs ?? 15_000)
  const muestrasMinimas = Math.max(1, Math.floor(opciones.muestrasMinimas ?? 3))
  const dispersionMaximaM = Math.max(0, opciones.dispersionMaximaM ?? 40)
  const radioConfirmacionM = Math.min(radioEntradaM, Math.max(1, opciones.radioConfirmacionM ?? 60))
  const desplazamientoMaximoM = Math.max(0, opciones.desplazamientoMaximoM ?? 20)
  const huecoMaximoMs = Math.max(1, opciones.huecoMaximoMs ?? 60_000)
  const precisionMaximaM = Math.max(0, opciones.precisionMaximaM ?? 60)

  type PuntoCluster = { lat: number; lng: number; t: number }
  let anteriorT = -Infinity
  let ultimaMuestraValidaT = -Infinity
  let estadoActual: EstadoLlegada = 'sin-datos'
  let confirmada = false
  let entradaMs: number | null = null
  let confirmadaEnMs: number | null = null
  let centroZona: PuntoLlegada | null = null
  let cluster: PuntoCluster[] = []
  let ultimaDistanciaM: number | null = null
  let ultimoMotivo: MotivoLlegada = destinoValido ? 'aproximando' : 'sin-destino'

  const construir = (
    aceptada: boolean,
    estado: EstadoLlegada,
    motivo: MotivoLlegada,
    distanciaM: number | null,
    opcionesResultado: Partial<ResultadoLlegada> = {},
  ): ResultadoLlegada => ({
    aceptada,
    estado,
    confirmada,
    distanciaM,
    dentroRadioEntrada: distanciaM !== null && distanciaM <= radioEntradaM,
    dentroZonaAmpliada: distanciaM !== null && distanciaM <= radioZonaM,
    tiempoEnZonaMs: entradaMs !== null && anteriorT >= entradaMs ? Math.max(0, (confirmadaEnMs ?? anteriorT) - entradaMs) : 0,
    muestrasEnZona: cluster.length,
    entradaEnMs: entradaMs,
    confirmadaEnMs,
    centroZona,
    motivo,
    ...opcionesResultado,
  })

  const limpiarCluster = () => {
    cluster = []
    entradaMs = null
    centroZona = null
  }

  const estado = (): ResultadoLlegada => construir(
    false,
    estadoActual,
    ultimoMotivo,
    ultimaDistanciaM,
    {
      tiempoEnZonaMs: entradaMs !== null && anteriorT >= entradaMs ? Math.max(0, (confirmadaEnMs ?? anteriorT) - entradaMs) : 0,
      muestrasEnZona: cluster.length,
      entradaEnMs: entradaMs,
      confirmadaEnMs,
      centroZona,
    },
  )

  const procesar = (m: MuestraLlegada): ResultadoLlegada => {
    if (!m || !Number.isFinite(m.lat) || !Number.isFinite(m.lng) || !Number.isFinite(m.t) ||
        Math.abs(m.lat) > 90 || Math.abs(m.lng) > 180) {
      return construir(false, estadoActual, 'muestra-invalida', ultimaDistanciaM)
    }
    if (m.t <= anteriorT) {
      return construir(false, estadoActual, 'tiempo-repetido', ultimaDistanciaM)
    }
    anteriorT = m.t
    if (!destinoValido) {
      estadoActual = 'sin-datos'
      ultimoMotivo = 'sin-destino'
      ultimaDistanciaM = null
      return construir(true, 'sin-datos', 'sin-destino', null)
    }

    const distanciaM = distanciaEntrePuntosM(m, destinoValido)
    ultimaDistanciaM = distanciaM

    if (confirmada) {
      ultimoMotivo = 'confirmada'
      return construir(true, 'confirmada', 'confirmada', distanciaM)
    }

    const precision = m.precision
    const precisionInvalida = precision !== null && precision !== undefined &&
      (!Number.isFinite(precision) || precision < 0)
    const precisionInsuficiente = precisionInvalida ||
      (typeof precision === 'number' && Number.isFinite(precision) && precision > precisionMaximaM)

    if (precisionInsuficiente) {
      limpiarCluster()
      estadoActual = distanciaM <= radioZonaM ? 'aproximando' : 'fuera'
      ultimoMotivo = 'precision-insuficiente'
      return construir(true, estadoActual, 'precision-insuficiente', distanciaM)
    }

    if (ultimaMuestraValidaT !== -Infinity && m.t - ultimaMuestraValidaT > huecoMaximoMs) {
      limpiarCluster()
    }
    ultimaMuestraValidaT = m.t

    if (distanciaM > radioZonaM) {
      limpiarCluster()
      estadoActual = distanciaM > radioSalidaM ? 'fuera' : 'aproximando'
      ultimoMotivo = estadoActual === 'fuera' ? 'fuera-zona' : 'aproximando'
      return construir(true, estadoActual, ultimoMotivo, distanciaM)
    }

    // Conservar sólo la secuencia reciente compatible con una parada.
    // Al agregar un punto basta contrastarlo con los anteriores del grupo.
    const punto = { lat: m.lat, lng: m.lng, t: m.t }
    cluster.push(punto)
    let inicio = Math.max(0, cluster.length - 256)
    for (let i = cluster.length - 2; i >= inicio; i--) {
      if (distanciaEntrePuntosM(cluster[i], punto) > dispersionMaximaM) {
        inicio = i + 1
        break
      }
    }
    // La permanencia no tiene duración máxima. El hueco se mide entre lecturas.
    while (inicio < cluster.length && (
      distanciaEntrePuntosM(cluster[inicio], destinoValido) > radioEntradaM ||
      (m.t - cluster[inicio].t >= permanenciaMinMs &&
        distanciaEntrePuntosM(cluster[inicio], punto) > desplazamientoMaximoM)
    )) inicio++
    if (inicio) cluster = cluster.slice(inicio)
    entradaMs = cluster[0]?.t ?? null
    if (entradaMs === null) {
      estadoActual = 'aproximando'
      ultimoMotivo = 'aproximando'
      return construir(true, estadoActual, ultimoMotivo, distanciaM)
    }
    estadoActual = 'en-zona'
    if (cluster.length >= muestrasMinimas && m.t - entradaMs >= permanenciaMinMs) {
      const centro = {
        lat: medianaLlegada(cluster.map(pt => pt.lat))!,
        lng: medianaLlegada(cluster.map(pt => pt.lng))!,
      }
      if (distanciaEntrePuntosM(centro, destinoValido) > radioConfirmacionM || distanciaM > radioEntradaM) {
        ultimoMotivo = 'recolectando'
        return construir(true, estadoActual, ultimoMotivo, distanciaM)
      }
      centroZona = centro
      confirmada = true
      confirmadaEnMs = m.t
      estadoActual = 'confirmada'
      ultimoMotivo = 'confirmada'
      return construir(true, 'confirmada', 'confirmada', distanciaM)
    }

    ultimoMotivo = 'recolectando'
    return construir(true, 'en-zona', 'recolectando', distanciaM)
  }

  const reiniciar = () => {
    anteriorT = -Infinity
    ultimaMuestraValidaT = -Infinity
    estadoActual = 'sin-datos'
    confirmada = false
    entradaMs = null
    confirmadaEnMs = null
    centroZona = null
    cluster = []
    ultimaDistanciaM = null
    ultimoMotivo = destinoValido ? 'aproximando' : 'sin-destino'
  }

  return { procesar, estado, reiniciar }
}