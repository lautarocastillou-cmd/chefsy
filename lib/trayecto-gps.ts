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

type Dibujar = (lat: number, lng: number, rumbo: number, final: boolean, ahora: number, resincronizado?: boolean) => void

export type OpcionesReproductorGps = {
  intervaloEsperadoMs?: number
  bufferMinimoMs?: number
  bufferMaximoMs?: number
  velocidadMaximaMs?: number
  reanudacionMs?: number
  // Opciones experimentales de calibración. Sus valores por defecto conservan
  // exactamente el comportamiento productivo.
  factorConsumoDivisorMs?: number
  factorVelocidadMin?: number
  factorVelocidadMax?: number
  multiplicadorJitterBuffer?: number
  multiplicadorPerdidaBuffer?: number
  margenVencimientoMinMs?: number
  margenVencimientoJitter?: number
  margenVencimientoPerdida?: number
  frenadoMps2?: number
  velocidadFrenadoMinimaMs?: number
  tauAceleracionMs?: number
  tauFrenadoMs?: number
  transicionMinMs?: number
  transicionMaxMs?: number
  velocidadTransicionMaximaMs?: number
  toleranciaReanudacionMs?: number
  margenReanudacionAdaptativoMs?: number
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
  tipo: 'normal' | 'transicion' | 'resync'
}

type SospechaGps = {
  punto: Punto
  tServidor: number
  llegadaMs: number
  precision: number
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
  let sospechoso: SospechaGps | undefined
  let ultimaLlegadaMonotonaMs = -Infinity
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
  const factorConsumoDivisorMs = Math.max(1, numeroFinito(opciones.factorConsumoDivisorMs) ?? 1400)
  const factorVelocidadMin = limitar(numeroFinito(opciones.factorVelocidadMin) ?? 0.65, 0, 5)
  const factorVelocidadMax = limitar(
    Math.max(factorVelocidadMin, numeroFinito(opciones.factorVelocidadMax) ?? 1.45),
    factorVelocidadMin, 5,
  )
  const multiplicadorJitterBuffer = Math.max(0, numeroFinito(opciones.multiplicadorJitterBuffer) ?? 2)
  const multiplicadorPerdidaBuffer = Math.max(0, numeroFinito(opciones.multiplicadorPerdidaBuffer) ?? 1)
  const margenVencimientoMinMs = Math.max(0, numeroFinito(opciones.margenVencimientoMinMs) ?? 250)
  const margenVencimientoJitter = Math.max(0, numeroFinito(opciones.margenVencimientoJitter) ?? 1.25)
  const margenVencimientoPerdida = Math.max(0, numeroFinito(opciones.margenVencimientoPerdida) ?? 1.1)
  const frenadoMps2 = Math.max(0.5, numeroFinito(opciones.frenadoMps2) ?? 6)
  const velocidadFrenadoMinimaMs = Math.max(0, numeroFinito(opciones.velocidadFrenadoMinimaMs) ?? 0.18)
  const tauAceleracionMs = Math.max(1, numeroFinito(opciones.tauAceleracionMs) ?? 220)
  const tauFrenadoMs = Math.max(1, numeroFinito(opciones.tauFrenadoMs) ?? 140)
  const transicionMinMs = Math.max(0, numeroFinito(opciones.transicionMinMs) ?? 300)
  const transicionMaxMs = Math.max(
    transicionMinMs, numeroFinito(opciones.transicionMaxMs) ?? 2500,
  )
  const velocidadTransicionMaximaMs = Math.max(
    0.5, numeroFinito(opciones.velocidadTransicionMaximaMs) ?? velocidadMaximaMs * 0.9,
  )
  const toleranciaReanudacionMs = Math.max(0, numeroFinito(opciones.toleranciaReanudacionMs) ?? 0)
  const margenReanudacionAdaptativoMs = Math.max(
    0, numeroFinito(opciones.margenReanudacionAdaptativoMs) ?? 0,
  )
  let colchonObjetivoMs = bufferMinimoMs
  let perdidaRecienteMs = 0
  let ultimaTransicion = false
  let ultimoPasoMs = 0
  let resincronizaciones = 0

  const esSenalVencida = (edadMuestra: number) => {
    // La pérdida real se juzga contra la cadencia más el jitter y los huecos
    // ya observados; si no, el propio jitter dispararía frenadas falsas.
    const margenRed = Math.max(
      margenVencimientoMinMs,
      Math.min(15_000, jitterMs * margenVencimientoJitter + perdidaRecienteMs * margenVencimientoPerdida),
    )
    return edadMuestra > intervaloEsperadoMs + margenRed
  }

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
    const intervaloPrevio = intervaloEsperadoMs
    const declarado = numeroFinito(extra?.intervalo)
    if (declarado !== null && declarado >= 1000 && declarado <= 60_000) {
      intervaloEsperadoMs = declarado
    } else if (lapsoServidor >= 1000 && lapsoServidor <= 60_000) {
      intervaloEsperadoMs = muestrasAceptadas === 0
        ? Math.round(lapsoServidor)
        : Math.round(limitar(intervaloEsperadoMs * 0.7 + lapsoServidor * 0.3, 1000, 60_000))
    }
    let irregularidad = 0
    if (ultimaLlegadaMs !== null && lapsoServidor >= 0) {
      const gapLlegada = ahoraLocal - ultimaLlegadaMs
      if (gapLlegada > 0) irregularidad = Math.min(15_000, Math.abs(lapsoServidor - gapLlegada))
    }
    // Un hueco mayor que la cadencia esperada indica pérdida o silencio parcial
    // del emisor. Se conserva un colchón extra unos cuantos ciclos para no
    // congelar la moto con el próximo paquete perdido.
    const hueco = muestrasAceptadas > 0 && lapsoServidor > intervaloPrevio * 1.45
      ? Math.min(15_000, lapsoServidor - intervaloPrevio)
      : 0
    if (hueco > 0) {
      const reservaPerdida = Math.min(bufferMaximoMs, Math.min(hueco, intervaloPrevio * 1.1))
      perdidaRecienteMs = Math.max(perdidaRecienteMs * 0.85, reservaPerdida)
    } else {
      perdidaRecienteMs *= 0.88
      if (perdidaRecienteMs < 80) perdidaRecienteMs = 0
    }
    const observado = Math.max(irregularidad, hueco * 0.6)
    if (ultimaLlegadaMs !== null || hueco > 0) {
      jitterMs = jitterMs * 0.7 + Math.min(15_000, observado) * 0.3
    }
    const ratio = (jitterMs + perdidaRecienteMs * 0.35) / Math.max(1000, intervaloEsperadoMs)
    calidad = ratio <= 0.06 ? 'excelente'
      : ratio <= 0.16 ? 'buena'
      : ratio <= 0.35 ? 'variable'
      : 'irregular'
    const precision = numeroFinito(extra?.precision)
    const extraPrecision = precision !== null && precision > 15
      ? Math.min(1000, (precision - 15) * 20)
      : 0
    colchonObjetivoMs = limitar(
      bufferMinimoMs + jitterMs * multiplicadorJitterBuffer + perdidaRecienteMs * multiplicadorPerdidaBuffer + extraPrecision,
      bufferMinimoMs,
      bufferMaximoMs,
    )
    ultimaLlegadaMs = ahoraLocal
  }

  const crearSospecha = (
    punto: Punto,
    tServidor: number,
    llegadaMs: number,
    precision: number,
  ): SospechaGps => ({
    punto: [punto[0], punto[1]],
    tServidor,
    llegadaMs,
    precision,
  })

  const vigenciaSospechaMs = (sospecha: SospechaGps) => {
    // La ventana crece con la cadencia esperada, el jitter observado y la
    // incertidumbre de la lectura; una sospecha vieja no confirma un salto.
    const margenRed = Math.min(20_000, jitterMs * 2 + perdidaRecienteMs * 1.5)
    const margenPrecision = Math.min(15_000, sospecha.precision * 120)
    const base = Math.max(10_000, intervaloEsperadoMs * 2.5)
    return limitar(base + margenRed + margenPrecision, 8_000, 60_000)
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
    const llegadaMonotona = Math.max(ahora, ultimaLlegadaMonotonaMs)
    ultimaLlegadaMonotonaMs = llegadaMonotona
    if (!fin.every(Number.isFinite) || Math.abs(fin[0]) > 90 || Math.abs(fin[1]) > 180) return false
    const lapso = t && marcaServidor ? t - marcaServidor : Math.max(0, ahora - llegada)
    const lapsoSeguro = Number.isFinite(lapso) && lapso > 0 ? lapso : 1000
    const directa = prepararTrayecto(destino, fin, [], 0).metros
    if (directa < 1) {
      // Latido quieto o duplicado: el emisor sigue vivo aunque no cambie la
      // posición; actualizar tiempos evita que el próximo movimiento parezca
      // una recuperación gigantesca tras una detención prolongada. También es
      // una lectura válida que contradice cualquier salto pendiente.
      sospechoso = undefined
      marcaServidor = t || marcaServidor
      llegada = ahora
      ultimaActividadMs = ahora
      actualizarCalidad(lapso, ahora, extra)
      return false
    }

    const margenAdaptativo = margenReanudacionAdaptativoMs > 0
      ? Math.min(margenReanudacionAdaptativoMs, jitterMs * 1.5 + Math.min(perdidaRecienteMs, 5000) * 0.2)
      : 0
    const umbralReanudacion = Math.max(reanudacionBaseMs, intervaloEsperadoMs * 1.5) +
      toleranciaReanudacionMs + margenAdaptativo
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
      if (cola.length === 0 && directa <= umbralRuido && velocidadImplicada < velocidadTolerada) {
        // Microdesplazamiento filtrado: sigue siendo una lectura válida cerca
        // de la posición confirmada e invalida una sospecha pendiente.
        sospechoso = undefined
        marcaServidor = t || marcaServidor
        llegada = ahora
        ultimaActividadMs = ahora
        actualizarCalidad(lapso, ahora, extra)
        return false
      }
    }

    let camino = prepararTrayecto(destino, fin, ruta, indice)
    if (camino.metros < 1) return false

    // Validación independiente de la geometría: distancia contra tiempo
    // transcurrido (con margen por precisión) y velocidad física plausible.
    // Un punto extraordinario debe ser confirmado por otra muestra cercana,
    // incluso si el salto llega después de un silencio o no hay ruta OSRM.
    const precisionMetros = numeroFinito(extra?.precision) ?? 0
    const margenPrecisionM = Math.min(30, Math.max(0, precisionMetros * 0.5))
    const umbralSalto = 60 + Math.max(1000, lapso) * 0.035 + margenPrecisionM
    const fueraDeRutaM = ruta.length >= 2 ? proyectarGps(fin, ruta, indice).error : 0
    const sospechaPorRuta = reanudacion && fueraDeRutaM > 120 && camino.metros > 100
    const sospechaPorVelocidad = camino.metros > umbralSalto
    if (sospechaPorVelocidad || sospechaPorRuta) {
      const nuevaSospecha = crearSospecha(
        fin, t || marcaServidor, llegadaMonotona, precisionMetros,
      )
      if (!sospechoso) {
        sospechoso = nuevaSospecha
        return false
      }
      // Una confirmación debe ser una lectura independiente y estrictamente
      // posterior; un duplicado o un timestamp atrasado no confirman nada.
      if (!t || t <= sospechoso.tServidor || ahora < sospechoso.llegadaMs ||
          llegadaMonotona < sospechoso.llegadaMs) {
        return false
      }
      const precisionSospecha = Math.max(sospechoso.precision, precisionMetros)
      const toleranciaConfirmacion = Math.max(
        100, Math.min(250, 100 + precisionSospecha * 1.25),
      )
      const distanciaSospecha = prepararTrayecto(sospechoso.punto, fin, [], 0).metros
      if (distanciaSospecha <= toleranciaConfirmacion) {
        const deltaSospechaSeg = Math.max(0, (t - sospechoso.tServidor) / 1000)
        const velocidadParMaxMs = Math.max(45, velocidadMaximaMs * 1.8)
        const ruidoPar = Math.max(15, Math.min(toleranciaConfirmacion, 15 + precisionSospecha * 2))
        const distanciaPermitidaPar = Math.min(
          toleranciaConfirmacion,
          ruidoPar + velocidadParMaxMs * deltaSospechaSeg,
        )
        // Consistencia física frente al último punto confirmado: dos lecturas
        // nuevas no convierten en real un teletransporte imposible. El margen
        // es amplio (216 km/h) para no bloquear recuperaciones legítimas tras
        // silencios largos, pero descarta duplicados inmediatos de 1 km.
        const velocidadRecuperacionMaxMs = Math.max(60, velocidadMaximaMs * 2.4)
        const deltaBaseMs = Math.max(0, t - marcaServidor)
        const distanciaBase = prepararTrayecto(destino, fin, [], 0).metros
        const distanciaPermitidaBase = velocidadRecuperacionMaxMs * (deltaBaseMs / 1000) +
          Math.min(50, precisionSospecha * 0.5)
        const vigente = llegadaMonotona - sospechoso.llegadaMs <=
          vigenciaSospechaMs(sospechoso)
        const consistencia = distanciaSospecha <= distanciaPermitidaPar &&
          distanciaBase <= distanciaPermitidaBase
        if (vigente && consistencia) {
          sospechoso = undefined
          // Confirmación aceptada: sigue el flujo normal (resync/transición).
        } else {
          sospechoso = nuevaSospecha
          return false
        }
      } else {
        sospechoso = nuevaSospecha
        return false
      }
    } else {
      // Cualquier lectura aceptada (o no sospechosa) deja sin efecto una
      // sospecha anterior.
      sospechoso = undefined
    }

    const intervaloReferencia = numeroFinito(extra?.intervalo) ??
      (muestrasAceptadas === 0 ? lapsoSeguro : intervaloEsperadoMs)
    const lapsoNormal = Math.min(lapsoSeguro, Math.max(1000, intervaloReferencia * 2))
    const msNormal = Math.max(1000, Math.min(30_000, lapsoNormal, camino.metros * 1000))
    const velocidadNormal = camino.metros * 1000 / msNormal
    // Umbrales coherentes y no redundantes: la recuperación grande se define
    // desde 60 m con velocidad imposible; el salto absoluto desde 600 m.
    const UMBRAL_RESYNC_REANUDACION_M = 60
    const UMBRAL_RESYNC_ABSOLUTO_M = 600
    const EPSILON_M = 0.01
    const superaUmbralReanudacion = camino.metros > UMBRAL_RESYNC_REANUDACION_M + EPSILON_M
    const recuperacionGrande = superaUmbralReanudacion &&
      velocidadNormal > velocidadMaximaMs * 1.25
    const requiereResync = recuperacionGrande ||
      (reanudacion && superaUmbralReanudacion) ||
      camino.metros > UMBRAL_RESYNC_ABSOLUTO_M + EPSILON_M
    const requiereTransicion = !requiereResync && reanudacion

    if (requiereResync) {
      cola.length = 0
      const caminoResync = prepararTrayecto(visible, fin, [], 0)
      cola.push({ camino: caminoResync, ms: 1, recorrido: 0, tipo: 'resync' })
      ultimaTransicion = true
      velocidad = 0
      cuadro = ahora
    } else if (requiereTransicion) {
      cola.length = 0
      const caminoTrans = prepararTrayecto(visible, fin, [], 0)
      const msTransicion = limitar(
        caminoTrans.metros * 1000 / Math.max(1, velocidadTransicionMaximaMs),
        transicionMinMs, transicionMaxMs,
      )
      cola.push({ camino: caminoTrans, ms: msTransicion, recorrido: 0, tipo: 'transicion' })
      ultimaTransicion = true
      if (velocidad > 0) velocidad = Math.min(velocidad, velocidadMaximaMs * 0.9)
      cuadro = ahora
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
      // Al completar de golpe (pestaña oculta o reduced-motion) se consolida
      // la cola en la última posición confirmada, sin retroceder ni perder
      // muestras posteriores. Si había una resincronización pendiente, el
      // control lógico también se informa.
      const ultimo = cola[cola.length - 1] ?? tramo
      const margen = Math.min(0.15, 4 / Math.max(1, ultimo.camino.metros))
      const a = ultimo.camino.posicion(Math.max(0, 1 - margen))
      const b = ultimo.camino.posicion(1)
      const dx = (b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180)
      const dy = b[0] - a[0]
      if (Math.hypot(dx, dy) > 1e-12) {
        const angulo = Math.atan2(dx, dy) * 180 / Math.PI
        const delta = ((angulo - rumbo + 540) % 360) - 180
        rumbo = (rumbo + delta + 360) % 360
      }
      const resyncsEnCola = cola.filter(t => t.tipo === 'resync').length
      visible = destino
      cola.length = 0
      velocidad = 0
      resincronizaciones += resyncsEnCola
      return {
        punto: visible,
        rumbo,
        final: true,
        resincronizado: resyncsEnCola > 0,
      }
    }

    if (tramo.tipo === 'resync') {
      // Consumir sólo este tramo. Puede haber muestras posteriores ya
      // aceptadas en la cola: se conservan y continúan desde esta posición.
      const inicioTramo = tramo.camino.posicion(0)
      const finTramo = tramo.camino.posicion(1)
      visible = finTramo
      const dx = (finTramo[1] - inicioTramo[1]) * Math.cos(inicioTramo[0] * Math.PI / 180)
      const dy = finTramo[0] - inicioTramo[0]
      if (Math.hypot(dx, dy) > 1e-12) rumbo = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360
      cola.shift()
      velocidad = 0
      resincronizaciones++
      return {
        punto: visible,
        rumbo,
        final: !cola.length,
        resincronizado: true,
      }
    }

    const edadMuestra = Math.max(0, ahora - llegada)
    const sinSenal = esSenalVencida(edadMuestra)
    const tiempoHastaProxima = sinSenal ? 0 : Math.max(0, intervaloEsperadoMs - edadMuestra)
    const pendienteMs = pendienteNominalMs()
    let factor = 1
    if (!sinSenal) {
      const objetivoPendiente = tiempoHastaProxima + colchonObjetivoMs
      factor = limitar(
        1 + (pendienteMs - objetivoPendiente) / factorConsumoDivisorMs,
        factorVelocidadMin, factorVelocidadMax,
      )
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
      const frenado = Math.sqrt(2 * frenadoMps2 * Math.max(0, restante))
      objetivo = Math.min(objetivo, Math.max(velocidadFrenadoMinimaMs, frenado))
    }

    const tau = objetivo > velocidad ? tauAceleracionMs : tauFrenadoMs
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
    return { punto: visible, rumbo, final: !cola.length, resincronizado: false }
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
      if (estado) pintar(...estado.punto, estado.rumbo, estado.final, ahora, Boolean(estado.resincronizado))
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
      resincronizaciones,
      perdidaRecienteMs,
      dtMs: ultimoPasoMs,
    }),
  }
}
