// Bloque 10A experimental: presentador puro y determinista de ETA para cliente.
// Transforma estimaciones causales en mensajes estables; nunca afirma entrega
// por GPS, nunca muestra segundos ni ETA vencida como vigente.

export const BLOQUE_PRESENTADOR_ETA = '10A presentador experimental de ETA'

export const UMBRAL_SENAL_ATRASADA_BASE_MS = 15_000
export const UMBRAL_SENAL_PERDIDA_BASE_MS = 60_000
export const MARGEN_VENCIMIENTO_ETA_MS = 30_000
export const HISTERESIS_RANGO_MS = 15_000
export const HISTERESIS_RANGO_BRUSCO_MS = 30_000
export const DELTA_BRUSCO_MINUTOS = 2
export const HISTERESIS_ESTADO_MS = 8_000

export type EstadoCliente =
  | 'sin-informacion'
  | 'en-camino-confiable'
  | 'en-camino-sin-confianza'
  | 'proximo-al-destino'
  | 'llegando'
  | 'senal-atrasada'
  | 'senal-perdida'
  | 'cercania-confirmada'
  | 'entregado-administrativamente'

export type RangoMinutos = { min: number; max: number }

export type EstimacionParaPresentador = {
  estado?: string | null
  etaLlegadaMs: number | null
  distanciaRestanteM: number | null
  confianza: 'alta' | 'media' | 'baja'
  motivo?: string | null
  llegada?: {
    confirmada?: boolean
    dentroRadioEntrada?: boolean
    estado?: string
    confirmadaEnMs?: number | null
    distanciaM?: number | null
    muestrasEnZona?: number
    tiempoEnZonaMs?: number
  } | null
}

export type EntradaPresentadorEta = {
  ahoraMs: number
  ultimaMuestraMs: number | null
  intervaloEsperadoMs?: number | null
  entregadoAdministrativamente?: boolean
  /** Oculta la ETA aunque haya estimación (política combinada experimental). */
  forzarSinEta?: boolean
  /** Presentación conservadora: sólo usa ETA si la confianza es alta. */
  exigirConfianzaAlta?: boolean
  estimacion: EstimacionParaPresentador | null
}

export type EstadoPresentadorEta = {
  cercaDesdeMs?: number | null
  estado: EstadoCliente
  rangoVisible: RangoMinutos | null
  pendienteRango: { rango: RangoMinutos; desdeMs: number } | null
  pendienteEstado: { estado: EstadoCliente; desdeMs: number } | null
}

export type SalidaPresentadorEta = {
  estado: EstadoCliente
  mensaje: string
  rangoMinutos: RangoMinutos | null
  mostrarEta: boolean
  etaVencida: boolean
  confianza: 'alta' | 'media' | 'baja' | 'sin-datos'
  motivos: string[]
}

export const ESTADO_PRESENTADOR_INICIAL: EstadoPresentadorEta = {
  estado: 'sin-informacion',
  rangoVisible: null,
  pendienteRango: null,
  pendienteEstado: null,
}

const limitar = (valor: number, min: number, max: number) => Math.max(min, Math.min(max, valor))

export function calcularRangoMinutos(etaMs: number, confianza: 'alta' | 'media' | 'baja'): RangoMinutos {
  const etaSeguro = Math.max(0, Number.isFinite(etaMs) ? etaMs : 0)
  const ratio = confianza === 'alta' ? 0.12 : confianza === 'media' ? 0.22 : 0.35
  const extra = confianza === 'alta' ? 10_000 : confianza === 'media' ? 20_000 : 30_000
  const margen = etaSeguro * ratio + extra
  const min = Math.max(1, Math.round((etaSeguro - margen) / 60_000))
  const max = Math.max(min, Math.max(1, Math.round((etaSeguro + margen) / 60_000)))
  return { min, max }
}

function mensajeDeRango(rango: RangoMinutos): string {
  return rango.min === rango.max
    ? 'Llega en ' + rango.min + ' min'
    : 'Llega en ' + rango.min + '–' + rango.max + ' min'
}

function mensajeDeEstado(estado: EstadoCliente, rango: RangoMinutos | null): string {
  switch (estado) {
    case 'sin-informacion':
      return 'Estamos esperando información del cadete.'
    case 'en-camino-confiable':
      return rango ? mensajeDeRango(rango) : 'Tu pedido sigue en camino.'
    case 'en-camino-sin-confianza':
      return 'Tu pedido sigue en camino.'
    case 'proximo-al-destino':
      return rango ? mensajeDeRango(rango) : 'Tu pedido está cerca.'
    case 'llegando':
      return 'Tu pedido está llegando.'
    case 'senal-atrasada':
      return 'Actualizando ubicación…'
    case 'senal-perdida':
      return 'Sin señal reciente. Tu pedido sigue en camino.'
    case 'cercania-confirmada':
      return 'El cadete está cerca de tu domicilio.'
    case 'entregado-administrativamente':
      return '¡Pedido entregado!'
  }
}

export function mostrarRangoEnEstado(estado: EstadoCliente): boolean {
  return estado === 'en-camino-confiable' || estado === 'proximo-al-destino'
}

function calcularDeseo(entrada: EntradaPresentadorEta, permanenciaCercaMs: number): {
  estado: EstadoCliente
  rango: RangoMinutos | null
  etaVencida: boolean
  urgente: boolean
  confianza: 'alta' | 'media' | 'baja' | 'sin-datos'
  motivos: string[]
} {
  const motivos: string[] = []
  const estimacion = entrada.estimacion
  const confianza = estimacion?.confianza ?? 'sin-datos'
  const intervalo = limitar(entrada.intervaloEsperadoMs ?? 15_000, 1000, 120_000)
  const atrasadaMs = Math.max(UMBRAL_SENAL_ATRASADA_BASE_MS, intervalo * 2)
  const perdidaMs = Math.max(UMBRAL_SENAL_PERDIDA_BASE_MS, intervalo * 4)
  const retrasoMs = entrada.ultimaMuestraMs !== null && Number.isFinite(entrada.ultimaMuestraMs)
    ? Math.max(0, entrada.ahoraMs - entrada.ultimaMuestraMs)
    : null
  const eta = estimacion?.etaLlegadaMs
  const etaValida = typeof eta === 'number' && Number.isFinite(eta) && eta >= 0
  const etaVencida = Boolean(etaValida && entrada.ultimaMuestraMs !== null &&
    Number.isFinite(entrada.ultimaMuestraMs) &&
    entrada.ahoraMs > entrada.ultimaMuestraMs + (eta as number) + MARGEN_VENCIMIENTO_ETA_MS)
  if (etaVencida) motivos.push('eta-vencida')

  if (entrada.entregadoAdministrativamente) {
    motivos.push('entrega-administrativa')
    return { estado: 'entregado-administrativamente', rango: null, etaVencida: false, urgente: true, confianza, motivos }
  }
  if (entrada.ultimaMuestraMs === null || retrasoMs === null) {
    motivos.push('sin-muestras')
    return { estado: 'sin-informacion', rango: null, etaVencida: false, urgente: true, confianza, motivos }
  }
  if (retrasoMs > perdidaMs) {
    motivos.push('senal-perdida')
    return { estado: 'senal-perdida', rango: null, etaVencida, urgente: true, confianza, motivos }
  }
  if (retrasoMs > atrasadaMs) {
    motivos.push('senal-atrasada')
    return { estado: 'senal-atrasada', rango: null, etaVencida, urgente: true, confianza, motivos }
  }

  const llegada = estimacion?.llegada
  const distancia = llegada?.distanciaM ?? estimacion?.distanciaRestanteM ?? null
  if (estimacion?.motivo === 'precision-baja' || entrada.forzarSinEta) {
    motivos.push(entrada.forzarSinEta ? 'forzado-sin-eta' : 'confianza-insuficiente')
    return { estado: 'en-camino-sin-confianza', rango: null, etaVencida, urgente: true, confianza, motivos }
  }
  if (llegada?.confirmada === true || estimacion?.estado === 'llegada-confirmada') {
    // El detector conserva la confirmación histórica aunque el cadete se aleje.
    if (llegada?.distanciaM != null && llegada.distanciaM > 150) {
      motivos.push('fuera-de-zona')
      return { estado: 'en-camino-sin-confianza', rango: null, etaVencida, urgente: true, confianza, motivos }
    }
    motivos.push('cercania-confirmada')
    return { estado: 'cercania-confirmada', rango: null, etaVencida, urgente: true, confianza, motivos }
  }
  const muyCerca = (distancia !== null && distancia <= 120) ||
    estimacion?.llegada?.dentroRadioEntrada === true ||
    estimacion?.llegada?.estado === 'en-zona'
  if (muyCerca) {
    motivos.push('muy-cerca')
    // La proximidad por sí sola también ocurre en semáforos y cruces de paso.
    const evidencia = permanenciaCercaMs >= 15_000 && llegada?.estado === 'en-zona' &&
      (llegada.muestrasEnZona ?? 0) >= 2 && (llegada.tiempoEnZonaMs ?? 0) >= 15_000
    return { estado: evidencia ? 'llegando' : 'proximo-al-destino', rango: null, etaVencida, urgente: true, confianza, motivos }
  }

  const confiable = estimacion !== null && !etaVencida && etaValida &&
    (entrada.exigirConfianzaAlta ? estimacion.confianza === 'alta' : estimacion.confianza !== 'baja') &&
    estimacion.motivo !== 'precision-baja' &&
    estimacion.estado !== 'sin-datos'
  if (!confiable) {
    if (etaVencida) motivos.push('eta-no-vigente')
    else if (estimacion === null) motivos.push('sin-estimacion')
    else if (estimacion.confianza === 'baja' || estimacion.motivo === 'precision-baja') motivos.push('confianza-insuficiente')
    else if (entrada.exigirConfianzaAlta) motivos.push('confianza-no-alta')
    else motivos.push('sin-eta')
    const estado = distancia !== null && distancia <= 300 ? 'proximo-al-destino' : 'en-camino-sin-confianza'
    return { estado, rango: null, etaVencida, urgente: true, confianza, motivos }
  }

  const rango = calcularRangoMinutos(eta as number, estimacion!.confianza)
  if ((distancia !== null && distancia <= 300) || rango.max <= 4) {
    return { estado: 'proximo-al-destino', rango, etaVencida: false, urgente: false, confianza, motivos }
  }
  return { estado: 'en-camino-confiable', rango, etaVencida: false, urgente: false, confianza, motivos }
}

function construirSalida(
  estado: EstadoCliente,
  rango: RangoMinutos | null,
  etaVencida: boolean,
  confianza: 'alta' | 'media' | 'baja' | 'sin-datos',
  motivos: string[],
): SalidaPresentadorEta {
  const rangoEfectivo = mostrarRangoEnEstado(estado) ? rango : null
  const mensaje = mensajeDeEstado(estado, rangoEfectivo)
  return {
    estado,
    mensaje,
    rangoMinutos: rangoEfectivo,
    mostrarEta: rangoEfectivo !== null,
    etaVencida,
    confianza,
    motivos: [...new Set(motivos)],
  }
}

export function actualizarPresentadorEta(
  entrada: EntradaPresentadorEta,
  estadoPrevio?: EstadoPresentadorEta | null,
): { estado: EstadoPresentadorEta; salida: SalidaPresentadorEta } {
  const prev = estadoPrevio ?? ESTADO_PRESENTADOR_INICIAL
  const zona = entrada.estimacion?.llegada
  const sello = entrada.ultimaMuestraMs
  // Solo las muestras GPS pueden acreditar permanencia, nunca los cuadros de animación.
  const cercaDesdeMs = sello !== null && zona?.estado === 'en-zona' && zona.distanciaM != null &&
    zona.distanciaM <= 60 && !entrada.forzarSinEta && entrada.estimacion?.motivo !== 'precision-baja'
    ? Math.max(prev.cercaDesdeMs ?? sello, sello - (zona.tiempoEnZonaMs ?? 0)) : null
  const deseo = calcularDeseo(entrada, cercaDesdeMs !== null && sello !== null ? sello - cercaDesdeMs : 0)
  const ahora = Number.isFinite(entrada.ahoraMs) ? entrada.ahoraMs : 0

  let estadoFinal = prev.estado
  let pendienteEstado = prev.pendienteEstado
  if (deseo.urgente || prev.estado === 'sin-informacion' ||
      prev.estado === 'senal-atrasada' || prev.estado === 'senal-perdida') {
    estadoFinal = deseo.estado
    pendienteEstado = null
  } else if (deseo.estado === prev.estado) {
    pendienteEstado = null
  } else if (!pendienteEstado || pendienteEstado.estado !== deseo.estado) {
    pendienteEstado = { estado: deseo.estado, desdeMs: ahora }
  } else if (ahora - pendienteEstado.desdeMs >= HISTERESIS_ESTADO_MS) {
    estadoFinal = deseo.estado
    pendienteEstado = null
  } else {
    estadoFinal = prev.estado
  }

  let rangoVisible = prev.rangoVisible
  let pendienteRango = prev.pendienteRango
  if (deseo.rango === null || deseo.urgente) {
    rangoVisible = null
    pendienteRango = null
  } else if (!rangoVisible || estadoFinal === 'sin-informacion') {
    rangoVisible = deseo.rango
    pendienteRango = null
  } else if (deseo.rango.min === rangoVisible.min && deseo.rango.max === rangoVisible.max) {
    pendienteRango = null
  } else {
    const brusco = Math.abs(deseo.rango.min - rangoVisible.min) > DELTA_BRUSCO_MINUTOS ||
      Math.abs(deseo.rango.max - rangoVisible.max) > DELTA_BRUSCO_MINUTOS
    const requerido = brusco ? HISTERESIS_RANGO_BRUSCO_MS : HISTERESIS_RANGO_MS
    if (!pendienteRango || pendienteRango.rango.min !== deseo.rango.min || pendienteRango.rango.max !== deseo.rango.max) {
      pendienteRango = { rango: deseo.rango, desdeMs: ahora }
    } else if (ahora - pendienteRango.desdeMs >= requerido) {
      rangoVisible = deseo.rango
      pendienteRango = null
    }
  }

  // Un estado sin ETA no puede conservar un rango anterior.
  if (!mostrarRangoEnEstado(estadoFinal)) {
    rangoVisible = null
    pendienteRango = null
  }
  // Si el estado sigue en confiable pero el deseo ya perdió rango por vencimiento
  // o por política, se degrada de inmediato para no mostrar una ETA vencida.
  if (deseo.urgente && (deseo.estado === 'en-camino-sin-confianza' || deseo.estado === 'proximo-al-destino') &&
      mostrarRangoEnEstado(estadoFinal) && rangoVisible === null) {
    estadoFinal = deseo.estado
    pendienteEstado = null
  }

  const salida = construirSalida(
    estadoFinal,
    rangoVisible,
    deseo.etaVencida,
    deseo.confianza,
    deseo.motivos,
  )
  return {
    estado: {
      estado: estadoFinal,
      cercaDesdeMs,
      rangoVisible: salida.rangoMinutos,
      pendienteRango,
      pendienteEstado,
    },
    salida,
  }
}

export function presentarEta(
  entrada: EntradaPresentadorEta,
  estadoPrevio?: EstadoPresentadorEta | null,
): { estado: EstadoPresentadorEta; salida: SalidaPresentadorEta } {
  return actualizarPresentadorEta(entrada, estadoPrevio)
}
