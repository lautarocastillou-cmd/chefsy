import { TAMANO_MAXIMO_IMPORTACION_BYTES, distanciaMetros, type DatasetHistorial } from './historial-recorridos'
import { firmaCalendarioHistorial } from './reproductor-historial'

export const FORMATO_GEOMETRIAS_HISTORIAL = 'chefsy.geometrias-historial'
export const VERSION_GEOMETRIAS_HISTORIAL = 1
export const MAX_RECORRIDOS_GEOMETRIA = 1000
export const MAX_PUNTOS_POR_GEOMETRIA = 20_000
export const MAX_PUNTOS_TOTALES_GEOMETRIA = 250_000
export const TAMANO_MAXIMO_GEOMETRIAS_BYTES = TAMANO_MAXIMO_IMPORTACION_BYTES

export type PuntoGeometriaHistorial = [number, number]
export type GeometriaHistorial = {
  id: string
  calendario?: string
  puntos: PuntoGeometriaHistorial[]
}
export type DatasetGeometriasHistorial = {
  formato: string
  version: number
  generadoEn?: string
  origen?: string
  recorridos: GeometriaHistorial[]
}
export type GeometriasPorRecorrido = Record<string, readonly PuntoGeometriaHistorial[]>

const idValido = (valor: unknown): valor is string =>
  typeof valor === 'string' && valor.trim().length > 0 && valor.length <= 120 &&
  /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(valor)

export function parsearGeometriasHistorial(texto: string): DatasetGeometriasHistorial {
  if (typeof texto !== 'string') throw new Error('El archivo de geometrías no es texto válido')
  if (texto.length > TAMANO_MAXIMO_GEOMETRIAS_BYTES) {
    throw new Error('El archivo de geometrías supera el tamaño máximo permitido')
  }
  let crudo: unknown
  try {
    crudo = JSON.parse(texto)
  } catch {
    throw new Error('El archivo de geometrías no contiene JSON válido')
  }
  if (!crudo || typeof crudo !== 'object' || Array.isArray(crudo)) {
    throw new Error('El archivo de geometrías debe ser un objeto')
  }
  const obj = crudo as Record<string, unknown>
  if (obj.formato !== FORMATO_GEOMETRIAS_HISTORIAL) {
    throw new Error('Formato de geometrías no reconocido')
  }
  if (obj.version !== VERSION_GEOMETRIAS_HISTORIAL) {
    throw new Error('Versión de geometrías no soportada')
  }
  if (!Array.isArray(obj.recorridos)) throw new Error('El archivo de geometrías no contiene recorridos')
  if (obj.recorridos.length > MAX_RECORRIDOS_GEOMETRIA) {
    throw new Error('El archivo de geometrías contiene demasiados recorridos')
  }
  const vistos = new Set<string>()
  const recorridos: GeometriaHistorial[] = []
  let puntosTotales = 0
  for (let i = 0; i < obj.recorridos.length; i++) {
    const entrada = obj.recorridos[i] as Record<string, unknown> | null
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) {
      throw new Error('Geometría inválida en recorrido #' + (i + 1))
    }
    if (!idValido(entrada.id)) {
      throw new Error('Identificador de recorrido inválido en geometría #' + (i + 1))
    }
    if (vistos.has(entrada.id)) {
      throw new Error('Recorrido duplicado en archivo de geometrías #' + (i + 1))
    }
    vistos.add(entrada.id)
    if (!Array.isArray(entrada.puntos) || entrada.puntos.length < 2 || entrada.puntos.length > MAX_PUNTOS_POR_GEOMETRIA) {
      throw new Error('Cantidad de puntos inválida en geometría #' + (i + 1))
    }
    const puntos: PuntoGeometriaHistorial[] = []
    for (let j = 0; j < entrada.puntos.length; j++) {
      const par = entrada.puntos[j]
      if (!Array.isArray(par) || par.length < 2) {
        throw new Error('Punto inválido en geometría #' + (i + 1))
      }
      const lat = Number(par[0])
      const lng = Number(par[1])
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        throw new Error('Coordenada fuera de rango en geometría #' + (i + 1))
      }
      puntos.push([lat, lng])
    }
    puntosTotales += puntos.length
    if (puntosTotales > MAX_PUNTOS_TOTALES_GEOMETRIA) {
      throw new Error('El archivo de geometrías contiene demasiados puntos')
    }
    const calendario = entrada.calendario
    if (calendario !== undefined && (typeof calendario !== 'string' || !/^\d{1,6}:[a-f0-9]{2,16}$/.test(calendario))) {
      throw new Error('Referencia de calendario inválida')
    }
    recorridos.push({ id: entrada.id, puntos, ...(calendario ? { calendario } : {}) })
  }
  return {
    formato: FORMATO_GEOMETRIAS_HISTORIAL,
    version: VERSION_GEOMETRIAS_HISTORIAL,
    ...(typeof obj.generadoEn === 'string' ? { generadoEn: obj.generadoEn } : {}),
    ...(typeof obj.origen === 'string' ? { origen: obj.origen } : {}),
    recorridos,
  }
}

export function indexarGeometriasHistorial(dataset: DatasetGeometriasHistorial, historial?: DatasetHistorial): GeometriasPorRecorrido {
  const porId = historial && new Map(historial.recorridos.map(r => [r.id, r.muestras]))
  const mapa: GeometriasPorRecorrido = {}
  for (const recorrido of dataset.recorridos) {
    if (porId) {
      const muestras = porId.get(recorrido.id)
      const error = 'Las geometrías no corresponden a este historial. Generá el archivo para el historial seleccionado.'
      if (!muestras) throw new Error(error)
      if (recorrido.calendario) {
        if (firmaCalendarioHistorial(muestras) !== recorrido.calendario) throw new Error(error)
      } else {
        // Los primeros archivos v1 sólo permiten comprobar proximidad en los extremos.
        const cerca = (m: typeof muestras[number], [lat, lng]: PuntoGeometriaHistorial) =>
          distanciaMetros(m, { lat, lng }) <= 100
        if (!cerca(muestras[0], recorrido.puntos[0]) ||
            !cerca(muestras[muestras.length - 1], recorrido.puntos[recorrido.puntos.length - 1])) throw new Error(error)
      }
    }
    mapa[recorrido.id] = recorrido.puntos.map(p => [p[0], p[1]] as PuntoGeometriaHistorial)
  }
  return mapa
}

export function serializarGeometriasHistorial(dataset: DatasetGeometriasHistorial): string {
  return JSON.stringify(dataset, null, 2) + '\n'
}
