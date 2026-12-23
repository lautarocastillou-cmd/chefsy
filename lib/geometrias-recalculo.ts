import { TAMANO_MAXIMO_IMPORTACION_BYTES } from './historial-recorridos'
import { firmaCalendarioHistorial } from './reproductor-historial'
import { distanciaMetros, type DatasetHistorial } from './historial-recorridos'
import type { PuntoGeometriaHistorial } from './geometrias-historial'

export const FORMATO_GEOMETRIAS_RECALCULO = 'chefsy.geometrias-recalculo'
export const VERSION_GEOMETRIAS_RECALCULO = 1
export const MAX_ESTRATEGIAS_RECALCULO = 10
export const MAX_EVENTOS_RECALCULO = 20
export const MAX_PUNTOS_POR_GEOMETRIA_RECALCULO = 20_000
export const MAX_PUNTOS_TOTALES_RECALCULO = 500_000
export const TAMANO_MAXIMO_RECALCULO_BYTES = TAMANO_MAXIMO_IMPORTACION_BYTES

export type TipoEventoGeometriaRecalculo = 'inicial' | 'recalculo'

export type EventoGeometriaRecalculo = {
  tSolicitudRelMs: number
  tActivacionRelMs: number
  tipo: TipoEventoGeometriaRecalculo
  estado: 'ok' | 'fallback'
  puntos: PuntoGeometriaHistorial[]
  motivo?: string
}

export type EstrategiaGeometriaRecalculo = {
  id: string
  maxRecalculos: number
  eventos: EventoGeometriaRecalculo[]
}

export type RecorridoGeometriasRecalculo = {
  id: string
  calendario?: string
  estrategias: EstrategiaGeometriaRecalculo[]
}

export type DatasetGeometriasRecalculo = {
  formato: string
  version: number
  generadoEn?: string
  origen?: string
  latenciaSimuladaMs?: number
  recorridos: RecorridoGeometriasRecalculo[]
}

export type EstrategiasPorRecorrido = Record<string, EstrategiaGeometriaRecalculo[]>

const idValido = (valor: unknown): valor is string =>
  typeof valor === 'string' && valor.trim().length > 0 && valor.length <= 120 &&
  /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(valor)

const esNumeroFinitoNoNegativo = (valor: unknown): valor is number =>
  typeof valor === 'number' && Number.isFinite(valor) && valor >= 0

function validarPuntos(puntos: unknown, indiceEvento: number, permitirVacio: boolean): PuntoGeometriaHistorial[] {
  if (!Array.isArray(puntos)) throw new Error('Puntos inválidos en evento de recálculo #' + (indiceEvento + 1))
  if ((!permitirVacio && puntos.length < 2) || puntos.length > MAX_PUNTOS_POR_GEOMETRIA_RECALCULO) {
    throw new Error('Cantidad de puntos inválida en evento de recálculo #' + (indiceEvento + 1))
  }
  const salida: PuntoGeometriaHistorial[] = []
  for (const par of puntos) {
    if (!Array.isArray(par) || par.length < 2) {
      throw new Error('Punto inválido en evento de recálculo #' + (indiceEvento + 1))
    }
    const lat = Number(par[0])
    const lng = Number(par[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new Error('Coordenada fuera de rango en evento de recálculo #' + (indiceEvento + 1))
    }
    salida.push([lat, lng])
  }
  return salida
}

export function parsearGeometriasRecalculo(texto: string): DatasetGeometriasRecalculo {
  if (typeof texto !== 'string') throw new Error('El archivo de recálculo no es texto válido')
  if (texto.length > TAMANO_MAXIMO_RECALCULO_BYTES) {
    throw new Error('El archivo de recálculo supera el tamaño máximo permitido')
  }
  let crudo: unknown
  try {
    crudo = JSON.parse(texto)
  } catch {
    throw new Error('El archivo de recálculo no contiene JSON válido')
  }
  if (!crudo || typeof crudo !== 'object' || Array.isArray(crudo)) {
    throw new Error('El archivo de recálculo debe ser un objeto')
  }
  const obj = crudo as Record<string, unknown>
  if (obj.formato !== FORMATO_GEOMETRIAS_RECALCULO) throw new Error('Formato de recálculo no reconocido')
  if (obj.version !== VERSION_GEOMETRIAS_RECALCULO) throw new Error('Versión de recálculo no soportada')
  if (!Array.isArray(obj.recorridos) || !obj.recorridos.length) {
    throw new Error('El archivo de recálculo no contiene recorridos')
  }
  if (obj.recorridos.length > 1000) throw new Error('El archivo de recálculo contiene demasiados recorridos')

  const idsRecorridos = new Set<string>()
  const recorridos: RecorridoGeometriasRecalculo[] = []
  let puntosTotales = 0
  for (let i = 0; i < obj.recorridos.length; i++) {
    const entrada = obj.recorridos[i] as Record<string, unknown> | null
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) {
      throw new Error('Recorrido inválido en archivo de recálculo #' + (i + 1))
    }
    if (!idValido(entrada.id)) throw new Error('Identificador de recorrido inválido en recálculo #' + (i + 1))
    if (idsRecorridos.has(entrada.id)) throw new Error('Recorrido duplicado en archivo de recálculo #' + (i + 1))
    idsRecorridos.add(entrada.id)
    const calendario = entrada.calendario
    if (calendario !== undefined &&
        (typeof calendario !== 'string' || !/^\d{1,6}:[a-f0-9]{2,16}$/.test(calendario))) {
      throw new Error('Referencia de calendario inválida en recálculo #' + (i + 1))
    }
    if (!Array.isArray(entrada.estrategias) || !entrada.estrategias.length ||
        entrada.estrategias.length > MAX_ESTRATEGIAS_RECALCULO) {
      throw new Error('Estrategias inválidas en recorrido #' + (i + 1))
    }
    const idsEstrategias = new Set<string>()
    const estrategias: EstrategiaGeometriaRecalculo[] = []
    for (let j = 0; j < entrada.estrategias.length; j++) {
      const est = entrada.estrategias[j] as Record<string, unknown> | null
      if (!est || typeof est !== 'object' || Array.isArray(est)) {
        throw new Error('Estrategia inválida en recálculo #' + (i + 1))
      }
      if (!idValido(est.id)) throw new Error('Identificador de estrategia inválido en recálculo #' + (i + 1))
      if (idsEstrategias.has(est.id)) throw new Error('Estrategia duplicada en recálculo #' + (i + 1))
      idsEstrategias.add(est.id)
      const maxRecalculos = est.maxRecalculos
      if (typeof maxRecalculos !== 'number' || !Number.isInteger(maxRecalculos) ||
          maxRecalculos < 0 || maxRecalculos > 10) {
        throw new Error('Presupuesto de estrategia inválido en recálculo #' + (i + 1))
      }
      if (!Array.isArray(est.eventos) || !est.eventos.length || est.eventos.length > MAX_EVENTOS_RECALCULO) {
        throw new Error('Eventos inválidos en estrategia de recálculo #' + (i + 1))
      }
      let anteriorActivacion = -Infinity
      let anteriorSolicitud = -Infinity
      const eventos: EventoGeometriaRecalculo[] = []
      for (let k = 0; k < est.eventos.length; k++) {
        const ev = est.eventos[k] as Record<string, unknown> | null
        if (!ev || typeof ev !== 'object' || Array.isArray(ev)) {
          throw new Error('Evento inválido en estrategia de recálculo #' + (i + 1))
        }
        const tipo = ev.tipo
        if (tipo !== 'inicial' && tipo !== 'recalculo') {
          throw new Error('Tipo de evento inválido en recálculo #' + (i + 1))
        }
        const estado = ev.estado === undefined ? 'ok' : ev.estado
        if (estado !== 'ok' && estado !== 'fallback') {
          throw new Error('Estado de evento inválido en recálculo #' + (i + 1))
        }
        if (!esNumeroFinitoNoNegativo(ev.tSolicitudRelMs) || !esNumeroFinitoNoNegativo(ev.tActivacionRelMs)) {
          throw new Error('Instantes de evento inválidos en recálculo #' + (i + 1))
        }
        if (ev.tActivacionRelMs < ev.tSolicitudRelMs) {
          throw new Error('Activación anterior a solicitud en recálculo #' + (i + 1))
        }
        if (ev.tSolicitudRelMs < anteriorSolicitud || ev.tActivacionRelMs < anteriorActivacion) {
          throw new Error('Eventos desordenados en recálculo #' + (i + 1))
        }
        anteriorSolicitud = ev.tSolicitudRelMs
        anteriorActivacion = ev.tActivacionRelMs
        if (tipo === 'inicial' && (k !== 0 || ev.tActivacionRelMs > 0)) {
          throw new Error('Evento inicial inválido en recálculo #' + (i + 1))
        }
        if (tipo === 'inicial' && estado !== 'ok') {
          throw new Error('El evento inicial debe ser válido en recálculo #' + (i + 1))
        }
        const puntos = validarPuntos(ev.puntos, k, estado === 'fallback')
        puntosTotales += puntos.length
        if (puntosTotales > MAX_PUNTOS_TOTALES_RECALCULO) {
          throw new Error('El archivo de recálculo contiene demasiados puntos')
        }
        eventos.push({
          tSolicitudRelMs: ev.tSolicitudRelMs,
          tActivacionRelMs: ev.tActivacionRelMs,
          tipo,
          estado,
          puntos,
          ...(typeof ev.motivo === 'string' && ev.motivo.length <= 120 ? { motivo: ev.motivo } : {}),
        })
      }
      estrategias.push({ id: est.id, maxRecalculos, eventos })
    }
    recorridos.push({
      id: entrada.id,
      ...(calendario ? { calendario } : {}),
      estrategias,
    })
  }
  return {
    formato: FORMATO_GEOMETRIAS_RECALCULO,
    version: VERSION_GEOMETRIAS_RECALCULO,
    ...(typeof obj.generadoEn === 'string' ? { generadoEn: obj.generadoEn } : {}),
    ...(typeof obj.origen === 'string' ? { origen: obj.origen } : {}),
    ...(typeof obj.latenciaSimuladaMs === 'number' && Number.isFinite(obj.latenciaSimuladaMs) && obj.latenciaSimuladaMs >= 0
      ? { latenciaSimuladaMs: obj.latenciaSimuladaMs } : {}),
    recorridos,
  }
}

export function indexarEstrategiasRecalculo(
  dataset: DatasetGeometriasRecalculo,
  historial?: DatasetHistorial,
): EstrategiasPorRecorrido {
  const porId = historial && new Map(historial.recorridos.map(r => [r.id, r.muestras]))
  const mapa: EstrategiasPorRecorrido = {}
  for (const recorrido of dataset.recorridos) {
    if (porId) {
      const muestras = porId.get(recorrido.id)
      const error = 'Las estrategias no corresponden a este historial. Generá el archivo para el historial seleccionado.'
      if (!muestras) throw new Error(error)
      if (recorrido.calendario) {
        if (firmaCalendarioHistorial(muestras) !== recorrido.calendario) throw new Error(error)
      } else {
        const inicial = recorrido.estrategias[0]?.eventos[0]?.puntos
        const ultimaEstrategia = recorrido.estrategias[0]?.eventos.filter(e => e.estado === 'ok').at(-1)
        const final = ultimaEstrategia?.puntos.at(-1)
        const cerca = (m: typeof muestras[number], [lat, lng]: PuntoGeometriaHistorial) =>
          distanciaMetros(m, { lat, lng }) <= 100
        if (!inicial?.length || !final || !cerca(muestras[0], inicial[0]) ||
            !cerca(muestras[muestras.length - 1], final)) throw new Error(error)
      }
    }
    mapa[recorrido.id] = recorrido.estrategias
  }
  return mapa
}

export function serializarGeometriasRecalculo(dataset: DatasetGeometriasRecalculo): string {
  return JSON.stringify(dataset, null, 2) + '\n'
}