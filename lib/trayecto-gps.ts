type Punto = [number, number]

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
  // Búsqueda binaria sobre la distancia acumulada: el bucle de dibujo no recorre
  // la geometría completa en cada cuadro, ni siquiera con rutas largas.
  function indiceDe(recorrido: number) {
    let lo = 0
    let hi = acumulada.length - 1
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1
      if (acumulada[mid] <= recorrido) lo = mid
      else hi = mid
    }
    return lo
  }
  function posicion(fraccion: number): Punto {
    if (fraccion >= 1) return fin
    if (fraccion <= 0) return inicio
    const recorrido = metros * fraccion
    if (!usarRuta) {
      return [
        inicio[0] + (fin[0] - inicio[0]) * fraccion,
        inicio[1] + (fin[1] - inicio[1]) * fraccion,
      ]
    }
    const i = indiceDe(recorrido)
    const origen = puntos[i]
    const destino = puntos[i + 1] ?? fin
    const t = (recorrido - acumulada[i]) / (acumulada[i + 1] - acumulada[i] || 1)
    return [origen[0] + (destino[0] - origen[0]) * t, origen[1] + (destino[1] - origen[1]) * t]
  }
  return { metros, posicion }
}

type Dibujar = (lat: number, lng: number, rumbo: number, final: boolean, ahora: number) => void

export type OpcionesReproductorGps = {
  intervaloEsperadoMs?: number
  bufferMinimoMs?: number
  bufferMaximoMs?: number
  velocidadMaximaMs?: number
  reanudacionMs?: number
}

export type ExtraMuestraGps = {
  precision?: number | null
  velocidad?: number | null
  intervalo?: number | null
}

export type CalidadSenal = 'excelente' | 'buena' | 'variable' | 'irregular' | 'sin-senal'

type Tramo = {
  camino: ReturnType<typeof prepararTrayecto>
  ms: number
  recorrido: number
  tipo: 'normal' | 'transicion' | 'salto'
}

const numeroFinito = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

const limitar = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

// El reloj del GPS ordena las muestras. El reloj de pantalla controla el dibujo.
//
// El reproductor mantiene una cola corta de tramos y un colchón temporal
// adaptativo. En una red estable el colchón es mínimo para no retrasar la moto;
// cuando la llegada de muestras es irregular, el colchón crece (hasta el tope
// configurado) para absorber ráfagas, huecos y jitter sin frenar entre cada
// coordenada. Si la señal se corta, el colchón se consume, la marcha se frena
// cerca del último punto confirmado y nunca se extrapola fuera de la cola.
export function crearReproductorGps(
  origen: Punto,
  marca: number,
  rumbo = 0,
  opciones: OpcionesReproductorGps = {},
) {
  const cola: Tramo[] = []
  let destino: Punto = origen
  let visible: Punto = origen
  const arranque = performance.now()
  let llegada = arranque
  let cuadro = arranque
  let velocidad = 0
  let sospechoso: Punto | undefined
  let raf: number | null = null
  let pintar: Dibujar = () => {}
  let intervalo = 15
  let escuchando = false

  let marcaServidor = marca
  let ultimaLlegadaMs: number | null = null
  let ultimaActividadMs = arranque
  let muestrasAceptadas = 0
  let intervaloEsperadoMs = limitar(
    numeroFinito(opciones.intervaloEsperadoMs) ?? 5000, 1000, 60_000,
  )
  let jitterMs = 0
  let calidad: CalidadSenal = 'excelente'
  const bufferMinimoMs = limitar(opciones.bufferMinimoMs ?? 300, 0, 5000)
  const bufferMaximoMs = limitar(
    Math.max(bufferMinimoMs, opciones.bufferMaximoMs ?? 10_000), bufferMinimoMs, 20_000,
  )
  const velocidadMaximaMs = limitar(opciones.velocidadMaximaMs ?? 25, 5, 50)
  const reanudacionBaseMs = limitar(opciones.reanudacionMs ?? 15_000, 3000, 120_000)
  let colchonObjetivoMs = bufferMinimoMs
  let ultimaTransicion = false
  let ultimoPasoMs = 0

  const esSenalVencida = (edadMuestra: number) =>
    edadMuestra > intervaloEsperadoMs + Math.max(80, Math.min(600, intervaloEsperadoMs * 0.05))

  const pendienteNominalMs = () => {
    let total = 0
    for (let i = 0; i < cola.length; i++) {
      const t = cola[i]
      const restante = t.camino.metros > 0
        ? Math.max(0, t.camino.metros - t.recorrido) / t.camino.metros
        : 0
      total += t.ms * restante
    }
    return total
  }

  function actualizarCalidad(lapsoServidor: number, ahoraLocal: number, extra?: ExtraMuestraGps) {
    const declarado = numeroFinito(extra?.intervalo)
    if (declarado !== null && declarado >= 1000 && declarado <= 60_000) {
      intervaloEsperadoMs = declarado
    } else if (lapsoServidor >= 1000 && lapsoServidor <= 60_000) {
      intervaloEsperadoMs = muestrasAceptadas === 0
        ? Math.round(lapsoServidor)
        : Math.round(limitar(intervaloEsperadoMs * 0.7 + lapsoServidor * 0.3, 1000, 60_000))
    }
    if (ultimaLlegadaMs !== null && lapsoServidor >= 0) {
      const gapLlegada = ahoraLocal - ultimaLlegadaMs
      if (gapLlegada > 0) {
        const irregularidad = Math.min(15_000, Math.abs(lapsoServidor - gapLlegada))
        jitterMs = jitterMs * 0.7 + irregularidad * 0.3
      }
    }
    const ratio = jitterMs / Math.max(1000, intervaloEsperadoMs)
    calidad = ratio <= 0.06 ? 'excelente'
      : ratio <= 0.16 ? 'buena'
      : ratio <= 0.35 ? 'variable'
      : 'irregular'
    const precision = numeroFinito(extra?.precision)
    const extraPrecision = precision !== null && precision > 25 ? Math.min(1200, precision * 20) : 0
    colchonObjetivoMs = limitar(
      bufferMinimoMs + jitterMs * 4 + extraPrecision, bufferMinimoMs, bufferMaximoMs,
    )
    ultimaLlegadaMs = ahoraLocal
  }

  function agregar(
    fin: Punto,
    t: number,
    ahora: number,
    ruta: Punto[] = [],
    indice = 0,
    extra?: ExtraMuestraGps,
  ) {
    if (t && marcaServidor && t <= marcaServidor) return false
    if (!fin.every(Number.isFinite) || Math.abs(fin[0]) > 90 || Math.abs(fin[1]) > 180) return false
    const lapso = t && marcaServidor ? t - marcaServidor : Math.max(0, ahora - llegada)
    const lapsoSeguro = Number.isFinite(lapso) && lapso > 0 ? lapso : 1000
    const directa = prepararTrayecto(destino, fin, [], 0).metros
    if (directa < 1) return false

    const umbralReanudacion = Math.max(reanudacionBaseMs, intervaloEsperadoMs * 2.5)
    const actividadMs = ahora - ultimaActividadMs
    const reanudacion = muestrasAceptadas > 0 && actividadMs > umbralReanudacion

    // Ruido GPS en reposo: microdesplazamientos lentos no mueven la moto.
    if (!reanudacion) {
      const velocidadImplicada = directa * 1000 / lapsoSeguro
      const precision = numeroFinito(extra?.precision)
      const umbralRuido = precision !== null && precision >= 30
        ? Math.min(30, Math.max(8, precision * 1.2))
        : 8
      const velocidadTolerada = precision !== null && precision >= 30 ? 8 : 3
      if (directa <= umbralRuido && velocidadImplicada < velocidadTolerada) {
        ultimaActividadMs = ahora
        return false
      }
    }

    let camino = prepararTrayecto(destino, fin, ruta, indice)
    if (camino.metros < 1) return false

    // Esperar una segunda lectura cercana antes de aceptar un salto inverosímil.
    const umbralSalto = 60 + Math.max(1000, lapso) * 0.035
    if (!reanudacion && camino.metros > umbralSalto &&
        (!sospechoso || prepararTrayecto(sospechoso, fin, [], 0).metros > 100)) {
      sospechoso = fin
      return false
    }
    sospechoso = undefined

    const msNormal = Math.max(1000, Math.min(30_000, lapsoSeguro, camino.metros * 1000))
    const velocidadNormal = camino.metros * 1000 / msNormal
    const recuperacionGrande = camino.metros > 250 && velocidadNormal > velocidadMaximaMs * 1.25
    const saltoNecesario = reanudacion && camino.metros > 1000

    if (reanudacion || recuperacionGrande) {
      // Volver después de mucho tiempo o confirmar un desplazamiento enorme no
      // debe reproducir historial ni recorrer kilómetros en cámara lenta.
      cola.length = 0
      if (saltoNecesario) {
        const caminoSalto = prepararTrayecto(visible, fin, [], 0)
        cola.push({ camino: caminoSalto, ms: 1, recorrido: 0, tipo: 'salto' })
        ultimaTransicion = true
        velocidad = 0
        cuadro = ahora
      } else {
        const msTransicion = limitar(300 + Math.sqrt(Math.max(1, camino.metros)) * 18, 300, 900)
        const caminoTrans = prepararTrayecto(visible, fin, [], 0)
        cola.push({ camino: caminoTrans, ms: msTransicion, recorrido: 0, tipo: 'transicion' })
        ultimaTransicion = caminoTrans.metros > 40
        if (velocidad > 0) velocidad = Math.min(velocidad, caminoTrans.metros * 1000 / msTransicion)
        cuadro = ahora
      }
    } else {
      if (!cola.length) cuadro = ahora
      // Acotar memoria ante una ráfaga excepcional, conservando la posición visible.
      if (cola.length >= 32) {
        cola.length = 0
        camino = prepararTrayecto(visible, fin, ruta, indice)
        cuadro = ahora
      }
      cola.push({ camino, ms: msNormal, recorrido: 0, tipo: 'normal' })
      ultimaTransicion = false
    }

    actualizarCalidad(lapso, ahora, extra)
    destino = fin
    marcaServidor = t || marcaServidor
    llegada = ahora
    ultimaActividadMs = ahora
    muestrasAceptadas++
    return true
  }

  function avanzar(ahora: number, completar = false) {
    const tramo = cola[0]
    if (!tramo) return
    const dt = Math.min(64, Math.max(0, ahora - cuadro))
    cuadro = ahora
    ultimoPasoMs = dt

    if (completar) {
      const margen = Math.min(0.15, 4 / Math.max(1, tramo.camino.metros))
      const a = tramo.camino.posicion(Math.max(0, 1 - margen))
      const b = tramo.camino.posicion(1)
      const dx = (b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180)
      const dy = b[0] - a[0]
      if (Math.hypot(dx, dy) > 1e-12) {
        const angulo = Math.atan2(dx, dy) * 180 / Math.PI
        const delta = ((angulo - rumbo + 540) % 360) - 180
        rumbo = (rumbo + delta + 360) % 360
      }
      visible = destino
      cola.length = 0
      velocidad = 0
      return { punto: visible, rumbo, final: true }
    }

    if (tramo.tipo === 'salto') {
      visible = tramo.camino.posicion(1)
      const dx = (destino[1] - tramo.camino.posicion(0)[1]) * Math.cos(destino[0] * Math.PI / 180)
      const dy = destino[0] - tramo.camino.posicion(0)[0]
      if (Math.hypot(dx, dy) > 1e-12) rumbo = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360
      cola.length = 0
      velocidad = 0
      return { punto: visible, rumbo, final: true }
    }

    const edadMuestra = Math.max(0, ahora - llegada)
    const sinSenal = esSenalVencida(edadMuestra)
    const tiempoHastaProxima = sinSenal ? 0 : Math.max(0, intervaloEsperadoMs - edadMuestra)
    const pendienteMs = pendienteNominalMs()
    let factor = 1
    if (!sinSenal) {
      const objetivoPendiente = tiempoHastaProxima + colchonObjetivoMs
      factor = limitar(1 + (pendienteMs - objetivoPendiente) / 1400, 0.65, 1.45)
    }
    const velocidadNominal = tramo.camino.metros * 1000 / tramo.ms
    let objetivo = tramo.tipo === 'transicion'
      ? velocidadNominal
      : Math.min(velocidadMaximaMs, velocidadNominal) * factor

    if (sinSenal) {
      // Frenado progresivo hacia el último punto confirmado. La distancia
      // restante acota la velocidad para no estirar la animación sin fin.
      let restante = 0
      for (const t of cola) {
        restante += Math.max(0, t.camino.metros - t.recorrido)
      }
      const frenado = Math.sqrt(2 * 4.5 * Math.max(0, restante))
      objetivo = Math.min(objetivo, Math.max(0.18, frenado))
    }

    const tau = objetivo > velocidad ? 220 : 140
    velocidad += (objetivo - velocidad) * (1 - Math.exp(-dt / Math.max(1, tau)))
    tramo.recorrido += velocidad * dt / 1000

    const progreso = tramo.camino.metros - tramo.recorrido < 0.001
      ? 1
      : tramo.recorrido / tramo.camino.metros
    visible = tramo.camino.posicion(progreso)
    const margen = Math.min(0.15, 4 / Math.max(1, tramo.camino.metros))
    const a = tramo.camino.posicion(progreso - margen)
    const b = tramo.camino.posicion(progreso + margen)
    const dx = (b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180)
    const dy = b[0] - a[0]
    if (Math.hypot(dx, dy) > 1e-12) {
      const angulo = Math.atan2(dx, dy) * 180 / Math.PI
      const delta = ((angulo - rumbo + 540) % 360) - 180
      rumbo = (rumbo + delta * (1 - Math.exp(-dt / 140)) + 360) % 360
    }

    if (progreso >= 1) cola.shift()
    if (!cola.length) {
      visible = destino
      velocidad = 0
    }
    return { punto: visible, rumbo, final: !cola.length }
  }

  function detener() {
    if (raf !== null) cancelAnimationFrame(raf)
    raf = null
    if (escuchando) {
      document.removeEventListener('visibilitychange', ocultar)
      escuchando = false
    }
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
      if (!escuchando) {
        document.addEventListener('visibilitychange', ocultar)
        escuchando = true
      }
      raf = requestAnimationFrame(paso)
    }
  }
  const sinSenalActual = () => muestrasAceptadas > 0 &&
    esSenalVencida(Math.max(0, cuadro - llegada))

  return {
    agregar,
    avanzar,
    reproducir,
    detener,
    pendiente: () => cola.length > 0,
    metricas: () => ({
      cola: cola.length,
      pendienteNominalMs: pendienteNominalMs(),
      colchonObjetivoMs,
      intervaloEsperadoMs,
      jitterMs,
      calidad: (sinSenalActual() ? 'sin-senal' : calidad) as CalidadSenal,
      velocidad,
      rumbo,
      ultimaTransicion,
      dtMs: ultimoPasoMs,
    }),
  }
}
