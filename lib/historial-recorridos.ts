// Formato local versionado para recorridos históricos de Chefsy.
// Solo contiene datos geográficos y temporales observados, con identificadores
// anónimos. No incluye PII ni datos reconstruidos. Se usa en Node (script de
// preparación) y en el navegador (importación local de /maptest?modo=historial).

export const FORMATO_HISTORIAL = 'chefsy.historial-recorridos'
export const VERSION_HISTORIAL = 1
export const VERSION_HISTORIAL_V2 = 2
export const VERSIONES_HISTORIAL = [VERSION_HISTORIAL, VERSION_HISTORIAL_V2] as const
export type VersionHistorial = (typeof VERSIONES_HISTORIAL)[number]
export const MAX_RECORRIDOS = 2000
export const MAX_MUESTRAS_POR_RECORRIDO = 100_000
export const MIN_MUESTRAS_RECORRIDO = 2
export const TAMANO_MAXIMO_IMPORTACION_BYTES = 20 * 1024 * 1024
export const LIMITE_EXTRACCION_DEFECTO = 40
export const LIMITE_EXTRACCION_MAX = 200
export const UMBRAL_HUECO_OBSERVACION_MS = 15_000
export const UMBRAL_DETENCION_DISTANCIA_M = 15
export const UMBRAL_DETENCION_VELOCIDAD_MPS = 2

export const ETIQUETAS_PERMITIDAS = [
  'corto',
  'mediano',
  'largo',
  'individual',
  'simultaneo',
  'con-interrupciones',
  'detenido-prolongado',
] as const
export type EtiquetaRecorrido = (typeof ETIQUETAS_PERMITIDAS)[number]

export const ORIGENES_PERMITIDOS = [
  'extraccion-supabase',
  'archivo-local',
  'fixture-sintetico',
] as const
export type OrigenDataset = (typeof ORIGENES_PERMITIDOS)[number]

export type MuestraHistorial = {
  t: number
  lat: number
  lng: number
  /** Solo se incluye si la fuente lo traía; nunca se calcula ni se inventa. */
  precision?: number
}

export type RecorridoHistorial = {
  id: string
  observado: true
  reconstruido: false
  etiquetas: EtiquetaRecorrido[]
  muestras: MuestraHistorial[]
  /** Opcionales v2: datos observados del pedido, sin PII. */
  destino?: { lat: number; lng: number }
  enCaminoMs?: number
  /** Hora administrativa de entrega; se compara como dato secundario, nunca como verdad física. */
  entregadoMs?: number
  ordenEntrega?: number
  /** Agrupación anónima y transitoria para no duplicar peso de pedidos simultáneos. */
  grupoTrayectoria?: string
}

export type DatasetHistorial = {
  formato: typeof FORMATO_HISTORIAL
  version: VersionHistorial
  generadoEn: string
  origen: OrigenDataset
  advertencias: string[]
  recorridos: RecorridoHistorial[]
}

export const ADVERTENCIAS_HISTORIAL = [
  'El historial persistido tiene menor frecuencia que el flujo Realtime original.',
  'Las muestras son observadas; los huecos temporales se preservan sin interpolar.',
  'Cualquier movimiento o métrica generada por un motor sobre este historial es una reconstrucción simulada.',
  'Las coordenadas son sensibles y este archivo debe permanecer en almacenamiento local privado.',
]

export const ADVERTENCIAS_HISTORIAL_V2 = [
  ...ADVERTENCIAS_HISTORIAL,
  'Los campos v2 (destino, en_camino_at, entregado_at, orden_entrega y grupo anónimo) son observados; entregado_at es administrativo y no se usa como verdad física de llegada.',
]

export const ADVERTENCIAS_IMPORTACION_PRIVADA = [
  'Archivo procesado íntegramente en este navegador; no se subió a ningún servidor.',
  'Las coordenadas no se envían a mosaicos externos mientras esta opción permanezca desactivada.',
]

const CLAVES_PROHIBIDAS = new Set([
  'cliente', 'nombre', 'telefono', 'celular', 'direccion', 'email', 'correo',
  'total', 'importe', 'monto', 'precio', 'pedido_id', 'pedidoid', 'cadete_id',
  'cadeteid', 'usuarioid', 'usuario_id', 'originalid', 'id_original', 'dni',
  'documento', 'notas', 'observaciones', 'items', 'productos', 'pago',
  'metodopago', 'metodo_pago', 'service_role', 'service_role_key', 'token',
  'clave', 'password', 'contrasena', 'contraseña', 'coordenadas_entrega',
])

const normalizarTextoClave = (clave: string) =>
  clave.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

const PISO_TIMESTAMP_VALIDO = Date.UTC(2000, 0, 1)
const TECHO_TIMESTAMP_VALIDO = Date.UTC(2100, 0, 1)

export function normalizarTimestamp(valor: unknown): number | null {
  let ms: number | null = null
  if (typeof valor === 'number' && Number.isFinite(valor)) {
    // Acepta epoch en milisegundos o en segundos; nunca inventa el valor.
    ms = Math.abs(valor) >= 1e11 ? Math.round(valor) : Math.round(valor * 1000)
  } else if (typeof valor === 'string') {
    const texto = valor.trim()
    if (!texto) return null
    if (/^\d+(?:\.\d+)?$/.test(texto)) {
      const n = Number(texto)
      if (!Number.isFinite(n)) return null
      ms = Math.abs(n) >= 1e11 ? Math.round(n) : Math.round(n * 1000)
    } else {
      const parsed = Date.parse(texto)
      if (Number.isFinite(parsed)) ms = Math.round(parsed)
    }
  }
  if (ms === null || !Number.isFinite(ms)) return null
  if (ms < PISO_TIMESTAMP_VALIDO || ms >= TECHO_TIMESTAMP_VALIDO) return null
  return ms
}

const numeroFinito = (valor: unknown): number | null => {
  if (typeof valor === 'number' && Number.isFinite(valor)) return valor
  if (typeof valor === 'string' && valor.trim() !== '') {
    const n = Number(valor)
    return Number.isFinite(n) ? n : null
  }
  return null
}

export function normalizarCoordenada(valor: unknown): { lat: number; lng: number } | null {
  if (Array.isArray(valor)) {
    if (valor.length < 2) return null
    const lat = numeroFinito(valor[0])
    const lng = numeroFinito(valor[1])
    return validarCoordenadas(lat, lng)
  }
  if (!valor || typeof valor !== 'object') return null
  const obj = valor as Record<string, unknown>
  const lat = numeroFinito(obj.lat ?? obj.latitud ?? obj.latitude)
  const lng = numeroFinito(obj.lng ?? obj.longitud ?? obj.longitude ?? obj.lon)
  return validarCoordenadas(lat, lng)
}

function validarCoordenadas(lat: number | null, lng: number | null) {
  if (lat === null || lng === null) return null
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  if (lat === 0 && lng === 0) return null
  return { lat, lng }
}

function normalizarPrecisionOpcional(valor: unknown): number | undefined {
  if (valor === undefined || valor === null || valor === '') return undefined
  const n = numeroFinito(valor)
  if (n === null || n <= 0 || n > 100_000) return undefined
  return n
}

export type ResultadoNormalizacionMuestras = {
  muestras: MuestraHistorial[]
  rechazadas: number
  duplicadas: number
  conflictosTimestamp: number
  reordenadas: number
  precisionOmitida: number
}

export function normalizarMuestrasHistorial(crudas: unknown[]): ResultadoNormalizacionMuestras {
  if (!Array.isArray(crudas)) {
    return { muestras: [], rechazadas: 0, duplicadas: 0, conflictosTimestamp: 0, reordenadas: 0, precisionOmitida: 0 }
  }
  type Intermedia = { t: number; lat: number; lng: number; precision?: number; orden: number }
  const validas: Intermedia[] = []
  let rechazadas = 0
  let precisionOmitida = 0
  for (let i = 0; i < crudas.length; i++) {
    const cruda = crudas[i]
    if (!cruda || typeof cruda !== 'object' || Array.isArray(cruda)) {
      rechazadas++
      continue
    }
    const obj = cruda as Record<string, unknown>
    const coord = normalizarCoordenada(obj)
    const t = normalizarTimestamp(obj.t ?? obj.timestamp ?? obj.time ?? obj.fecha)
    if (!coord || t === null) {
      rechazadas++
      continue
    }
    const precisionCruda = obj.precision ?? obj.accuracy
    const precision = normalizarPrecisionOpcional(precisionCruda)
    if (precisionCruda !== undefined && precisionCruda !== null && precisionCruda !== '' && precision === undefined) {
      precisionOmitida++
    }
    validas.push({
      t, lat: coord.lat, lng: coord.lng, orden: i,
      ...(precision !== undefined ? { precision } : {}),
    })
  }
  const ordenadas = [...validas].sort((a, b) => a.t - b.t || a.orden - b.orden)
  let reordenadas = 0
  for (let i = 0; i < ordenadas.length; i++) {
    if (ordenadas[i].orden !== validas[i].orden) {
      reordenadas++
    }
  }
  const muestras: MuestraHistorial[] = []
  let duplicadas = 0
  let conflictosTimestamp = 0
  for (const punto of ordenadas) {
    const previa = muestras[muestras.length - 1]
    if (previa && previa.t === punto.t) {
      if (previa.lat === punto.lat && previa.lng === punto.lng) {
        duplicadas++
      } else {
        conflictosTimestamp++
      }
      continue
    }
    muestras.push({
      t: punto.t, lat: punto.lat, lng: punto.lng,
      ...(punto.precision !== undefined ? { precision: punto.precision } : {}),
    })
  }
  return { muestras, rechazadas, duplicadas, conflictosTimestamp, reordenadas, precisionOmitida }
}

export function distanciaMetros(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const cos = Math.cos((a.lat * Math.PI) / 180)
  return 111_320 * Math.hypot(a.lat - b.lat, (a.lng - b.lng) * cos)
}

const percentil = (ordenados: number[], q: number): number | null => {
  if (!ordenados.length) return null
  const i = (ordenados.length - 1) * q
  const lo = Math.floor(i)
  const hi = Math.ceil(i)
  return lo === hi ? ordenados[lo] : ordenados[lo] + (ordenados[hi] - ordenados[lo]) * (i - lo)
}

export type ClaseIntervaloHistorial = 'movimiento' | 'detencion' | 'hueco'

export type ResumenObservadoRecorrido = {
  puntos: number
  inicioMs: number
  finMs: number
  duracionMs: number
  distanciaM: number
  intervaloMedianoMs: number | null
  intervaloP95Ms: number | null
  intervaloMaximoMs: number | null
  huecosMas10s: number
  huecosMas15s: number
  huecosMas30s: number
  huecosMas60s: number
  tienePrecision: boolean
  /** Movimiento respaldado por GPS, sin huecos de observación. */
  movimientoObservadoMs: number
  /** Muestras consistentes sin desplazamiento relevante. */
  detencionObservadaMs: number
  /** Intervalo largo sin registros suficientes; no implica caída de conexión. */
  huecoObservacionMs: number
}

export function clasificarIntervaloHistorial(
  anterior: MuestraHistorial,
  actual: MuestraHistorial,
): ClaseIntervaloHistorial {
  const dt = actual.t - anterior.t
  if (!(dt > 0)) return 'detencion'
  if (dt > UMBRAL_HUECO_OBSERVACION_MS) return 'hueco'
  const dist = distanciaMetros(anterior, actual)
  if (dist <= UMBRAL_DETENCION_DISTANCIA_M && (dist / dt) * 1000 <= UMBRAL_DETENCION_VELOCIDAD_MPS) {
    return 'detencion'
  }
  return 'movimiento'
}

export function resumirRecorrido(muestras: MuestraHistorial[]): ResumenObservadoRecorrido {
  if (!muestras.length) {
    return {
      puntos: 0, inicioMs: 0, finMs: 0, duracionMs: 0, distanciaM: 0,
      intervaloMedianoMs: null, intervaloP95Ms: null, intervaloMaximoMs: null,
      huecosMas10s: 0, huecosMas15s: 0, huecosMas30s: 0, huecosMas60s: 0,
      tienePrecision: false, movimientoObservadoMs: 0, detencionObservadaMs: 0, huecoObservacionMs: 0,
    }
  }
  const intervalos: number[] = []
  let distanciaM = 0
  let huecosMas10s = 0
  let huecosMas15s = 0
  let huecosMas30s = 0
  let huecosMas60s = 0
  let movimientoObservadoMs = 0
  let detencionObservadaMs = 0
  let huecoObservacionMs = 0
  for (let i = 1; i < muestras.length; i++) {
    const dt = muestras[i].t - muestras[i - 1].t
    if (dt > 0) {
      intervalos.push(dt)
      if (dt > 10_000) huecosMas10s++
      if (dt > 15_000) huecosMas15s++
      if (dt > 30_000) huecosMas30s++
      if (dt > 60_000) huecosMas60s++
      const clase = clasificarIntervaloHistorial(muestras[i - 1], muestras[i])
      if (clase === 'hueco') huecoObservacionMs += dt
      else if (clase === 'detencion') detencionObservadaMs += dt
      else movimientoObservadoMs += dt
    }
    distanciaM += distanciaMetros(muestras[i - 1], muestras[i])
  }
  const ordenados = [...intervalos].sort((a, b) => a - b)
  return {
    puntos: muestras.length,
    inicioMs: muestras[0].t,
    finMs: muestras[muestras.length - 1].t,
    duracionMs: muestras[muestras.length - 1].t - muestras[0].t,
    distanciaM,
    intervaloMedianoMs: percentil(ordenados, 0.5),
    intervaloP95Ms: percentil(ordenados, 0.95),
    intervaloMaximoMs: ordenados.length ? ordenados[ordenados.length - 1] : null,
    huecosMas10s, huecosMas15s, huecosMas30s, huecosMas60s,
    tienePrecision: muestras.some(m => m.precision !== undefined),
    movimientoObservadoMs, detencionObservadaMs, huecoObservacionMs,
  }
}

export function clasificarRecorrido(muestras: MuestraHistorial[]): EtiquetaRecorrido[] {
  const resumen = resumirRecorrido(muestras)
  const etiquetas: EtiquetaRecorrido[] = []
  if (resumen.distanciaM <= 1500) etiquetas.push('corto')
  else if (resumen.distanciaM <= 4000) etiquetas.push('mediano')
  else etiquetas.push('largo')
  if (resumen.huecosMas15s > 0) etiquetas.push('con-interrupciones')
  let estacionarioMs = 0
  let detenidoProlongado = false
  for (let i = 1; i < muestras.length; i++) {
    const dt = muestras[i].t - muestras[i - 1].t
    const dist = distanciaMetros(muestras[i - 1], muestras[i])
    if (dt > 0 && dist <= 20) {
      estacionarioMs += dt
      if (estacionarioMs >= 60_000) detenidoProlongado = true
    } else {
      estacionarioMs = 0
    }
  }
  if (detenidoProlongado) etiquetas.push('detenido-prolongado')
  return etiquetas
}

const CLAVES_PII = (clave: string) => CLAVES_PROHIBIDAS.has(normalizarTextoClave(clave))

function revisarPII(valor: unknown, ruta: string) {
  if (!valor || typeof valor !== 'object') return
  if (Array.isArray(valor)) {
    for (let i = 0; i < valor.length; i++) revisarPII(valor[i], ruta + '[' + i + ']')
    return
  }
  for (const [clave, hijo] of Object.entries(valor as Record<string, unknown>)) {
    if (CLAVES_PII(clave)) {
      throw new Error('Datos personales no permitidos en el historial (' + ruta + '.' + clave + ')')
    }
    revisarPII(hijo, ruta + '.' + clave)
  }
}

function exigirObjeto(valor: unknown, contexto: string): Record<string, unknown> {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) {
    throw new Error(contexto + ': se esperaba un objeto')
  }
  return valor as Record<string, unknown>
}

function exigirClavesPermitidas(obj: Record<string, unknown>, permitidas: string[], contexto: string) {
  const set = new Set(permitidas)
  for (const clave of Object.keys(obj)) {
    if (!set.has(clave)) {
      throw new Error(contexto + ': campo no permitido "' + clave + '"')
    }
  }
}

function validarEtiquetas(valor: unknown, contexto: string): EtiquetaRecorrido[] {
  if (!Array.isArray(valor)) throw new Error(contexto + '.etiquetas debe ser un arreglo')
  const vistas = new Set<string>()
  const salida: EtiquetaRecorrido[] = []
  for (const etiqueta of valor) {
    if (typeof etiqueta !== 'string' || !(ETIQUETAS_PERMITIDAS as readonly string[]).includes(etiqueta)) {
      throw new Error(contexto + '.etiquetas contiene una etiqueta desconocida')
    }
    if (!vistas.has(etiqueta)) {
      vistas.add(etiqueta)
      salida.push(etiqueta as EtiquetaRecorrido)
    }
  }
  return salida
}

export function validarDatasetHistorial(valor: unknown): DatasetHistorial {
  revisarPII(valor, 'dataset')
  const raiz = exigirObjeto(valor, 'dataset')
  exigirClavesPermitidas(
    raiz,
    ['formato', 'version', 'generadoEn', 'origen', 'advertencias', 'recorridos'],
    'dataset',
  )
  if (raiz.formato !== FORMATO_HISTORIAL) {
    throw new Error('Formato de historial inválido')
  }
  if (raiz.version !== VERSION_HISTORIAL && raiz.version !== VERSION_HISTORIAL_V2) {
    throw new Error('Versión de historial no soportada: ' + String(raiz.version))
  }
  const version = raiz.version as VersionHistorial
  if (typeof raiz.generadoEn !== 'string' || !Number.isFinite(Date.parse(raiz.generadoEn))) {
    throw new Error('dataset.generadoEn debe ser una fecha ISO válida')
  }
  if (typeof raiz.origen !== 'string' || !(ORIGENES_PERMITIDOS as readonly string[]).includes(raiz.origen)) {
    throw new Error('dataset.origen inválido')
  }
  if (!Array.isArray(raiz.advertencias) || raiz.advertencias.some(a => typeof a !== 'string' || !a.trim())) {
    throw new Error('dataset.advertencias debe ser un arreglo de textos')
  }
  if (!Array.isArray(raiz.recorridos)) throw new Error('dataset.recorridos debe ser un arreglo')
  if (raiz.recorridos.length > MAX_RECORRIDOS) {
    throw new Error('El historial supera el máximo de recorridos permitido')
  }
  const ids = new Set<string>()
  const recorridos: RecorridoHistorial[] = []
  for (let i = 0; i < raiz.recorridos.length; i++) {
    const contexto = 'recorridos[' + i + ']'
    const r = exigirObjeto(raiz.recorridos[i], contexto)
    const clavesRecorrido = version === VERSION_HISTORIAL_V2
      ? ['id', 'observado', 'reconstruido', 'etiquetas', 'muestras', 'destino', 'enCaminoMs', 'entregadoMs', 'ordenEntrega', 'grupoTrayectoria']
      : ['id', 'observado', 'reconstruido', 'etiquetas', 'muestras']
    exigirClavesPermitidas(r, clavesRecorrido, contexto)
    if (typeof r.id !== 'string' || !/^(local|rec)-[A-Za-z0-9_-]{1,48}$/.test(r.id)) {
      throw new Error(contexto + '.id debe ser un identificador local anónimo (local-... o rec-...)')
    }
    if (ids.has(r.id)) throw new Error(contexto + '.id duplicado')
    ids.add(r.id)
    if (r.observado !== true) throw new Error(contexto + '.observado debe ser true')
    if (r.reconstruido !== false) {
      throw new Error(contexto + ': este formato solo admite datos observados; una reconstrucción debe marcarse como simulada y separarse')
    }
    const etiquetas = validarEtiquetas(r.etiquetas, contexto)
    if (!Array.isArray(r.muestras)) throw new Error(contexto + '.muestras debe ser un arreglo')
    if (r.muestras.length < MIN_MUESTRAS_RECORRIDO) {
      throw new Error(contexto + ': se requieren al menos ' + MIN_MUESTRAS_RECORRIDO + ' muestras')
    }
    if (r.muestras.length > MAX_MUESTRAS_POR_RECORRIDO) {
      throw new Error(contexto + ': demasiadas muestras')
    }
    let tPrevio = -Infinity
    const muestras: MuestraHistorial[] = []
    for (let j = 0; j < r.muestras.length; j++) {
      const contextoMuestra = contexto + '.muestras[' + j + ']'
      const m = exigirObjeto(r.muestras[j], contextoMuestra)
      exigirClavesPermitidas(m, ['t', 'lat', 'lng', 'precision'], contextoMuestra)
      if (typeof m.t !== 'number' || !Number.isFinite(m.t)) {
        throw new Error(contextoMuestra + ': timestamp ausente o inválido')
      }
      const t = normalizarTimestamp(m.t)
      if (t === null) throw new Error(contextoMuestra + ': timestamp fuera de rango')
      const coord = normalizarCoordenada({ lat: m.lat, lng: m.lng })
      if (!coord) throw new Error(contextoMuestra + ': coordenadas inválidas')
      if (t <= tPrevio) {
        throw new Error(contextoMuestra + ': las muestras deben estar ordenadas y sin timestamps duplicados')
      }
      tPrevio = t
      let precision: number | undefined
      if (m.precision !== undefined) {
        if (typeof m.precision !== 'number' || !Number.isFinite(m.precision) || m.precision <= 0 || m.precision > 100_000) {
          throw new Error(contextoMuestra + ': precisión inválida')
        }
        precision = m.precision
      }
      muestras.push({ t, lat: coord.lat, lng: coord.lng, ...(precision !== undefined ? { precision } : {}) })
    }
    const extras: Partial<RecorridoHistorial> = {}
    if (version === VERSION_HISTORIAL_V2) {
      if (r.destino !== undefined) {
        const destino = normalizarCoordenada(r.destino)
        if (!destino) throw new Error(contexto + '.destino: coordenadas de destino inválidas')
        extras.destino = destino
      }
      for (const [clave, campo] of [['enCaminoMs', 'enCaminoMs'], ['entregadoMs', 'entregadoMs']] as const) {
        if (r[clave] === undefined) continue
        const valor = normalizarTimestamp(r[clave])
        if (valor === null) throw new Error(contexto + '.' + campo + ': timestamp inválido')
        extras[campo] = valor
      }
      if (r.ordenEntrega !== undefined) {
        if (typeof r.ordenEntrega !== 'number' || !Number.isFinite(r.ordenEntrega) ||
            !Number.isInteger(r.ordenEntrega) || r.ordenEntrega < 0 || r.ordenEntrega > 1_000_000) {
          throw new Error(contexto + '.ordenEntrega: entero no negativo esperado')
        }
        extras.ordenEntrega = r.ordenEntrega
      }
      if (r.grupoTrayectoria !== undefined) {
        if (typeof r.grupoTrayectoria !== 'string' || !/^grupo-[A-Za-z0-9_-]{1,32}$/.test(r.grupoTrayectoria)) {
          throw new Error(contexto + '.grupoTrayectoria: identificador anónimo esperado (grupo-...)')
        }
        extras.grupoTrayectoria = r.grupoTrayectoria
      }
    }
    recorridos.push({
      id: r.id,
      observado: true,
      reconstruido: false,
      etiquetas,
      muestras,
      ...extras,
    })
  }
  return {
    formato: FORMATO_HISTORIAL,
    version,
    generadoEn: new Date(raiz.generadoEn).toISOString(),
    origen: raiz.origen as OrigenDataset,
    advertencias: [...raiz.advertencias],
    recorridos,
  }
}

export function parsearDatasetHistorial(texto: string): DatasetHistorial {
  if (typeof texto !== 'string') throw new Error('El archivo debe ser texto JSON')
  if (new TextEncoder().encode(texto).length > TAMANO_MAXIMO_IMPORTACION_BYTES) {
    throw new Error('El archivo supera el tamaño máximo permitido para importación local')
  }
  let valor: unknown
  try {
    valor = JSON.parse(texto)
  } catch {
    throw new Error('El archivo no contiene JSON válido')
  }
  return validarDatasetHistorial(valor)
}

export function serializarDatasetHistorial(dataset: DatasetHistorial) {
  const validado = validarDatasetHistorial(dataset)
  return JSON.stringify(validado, null, 2) + '\n'
}

export function tamanoJsonBytes(valor: unknown) {
  return new TextEncoder().encode(JSON.stringify(valor)).length
}

export type OpcionesPrepararFilas = {
  limite?: number
  ahora?: Date
  origen?: OrigenDataset
  /** v1 por defecto (compatibilidad); v2 agrega destino y metadatos observados opcionales. */
  version?: VersionHistorial
}

export type ResumenPreparacion = {
  filasEntradas: number
  rutasValidas: number
  rutasDescartadas: number
  puntosEntrada: number
  puntosValidos: number
  puntosInvalidos: number
  duplicadosEliminados: number
  conflictosTimestamp: number
  puntosReordenados: number
  duracionTotalObservadaMs: number
  huecosObservacion15s: number
  porEtiqueta: Record<string, number>
  version: VersionHistorial
  recorridosConDestino: number
  recorridosSinDestino: number
  recorridosConGrupo: number
  recorridosConEnCamino: number
  recorridosConEntregado: number
}

export function prepararDatasetDesdeFilasPedidos(
  filas: unknown[],
  opciones: OpcionesPrepararFilas = {},
): { dataset: DatasetHistorial; resumen: ResumenPreparacion } {
  if (!Array.isArray(filas)) throw new Error('Las filas de entrada deben ser un arreglo')
  const limiteCrudo = Number.isFinite(opciones.limite) ? Math.trunc(opciones.limite!) : LIMITE_EXTRACCION_DEFECTO
  const limite = Math.max(1, Math.min(LIMITE_EXTRACCION_MAX, limiteCrudo))
  const version: VersionHistorial = opciones.version === VERSION_HISTORIAL_V2 ? VERSION_HISTORIAL_V2 : VERSION_HISTORIAL
  const origen = opciones.origen && (ORIGENES_PERMITIDOS as readonly string[]).includes(opciones.origen)
    ? opciones.origen
    : 'archivo-local'
  const ahora = opciones.ahora instanceof Date && Number.isFinite(opciones.ahora.getTime())
    ? opciones.ahora
    : new Date()

  const resumen: ResumenPreparacion = {
    filasEntradas: filas.length,
    rutasValidas: 0,
    rutasDescartadas: 0,
    puntosEntrada: 0,
    puntosValidos: 0,
    puntosInvalidos: 0,
    duplicadosEliminados: 0,
    conflictosTimestamp: 0,
    puntosReordenados: 0,
    duracionTotalObservadaMs: 0,
    huecosObservacion15s: 0,
    porEtiqueta: {},
    version,
    recorridosConDestino: 0,
    recorridosSinDestino: 0,
    recorridosConGrupo: 0,
    recorridosConEnCamino: 0,
    recorridosConEntregado: 0,
  }

  type Candidato = {
    indice: number
    cadeteTransitorio: string | null
    ventanaInicio: number | null
    ventanaFin: number | null
    muestras: MuestraHistorial[]
    etiquetasBase: EtiquetaRecorrido[]
    destino: { lat: number; lng: number } | null
    enCaminoMs: number | null
    entregadoMs: number | null
    ordenEntrega: number | null
  }
  const candidatos: Candidato[] = []

  for (let i = 0; i < filas.length; i++) {
    const fila = filas[i]
    if (!fila || typeof fila !== 'object' || Array.isArray(fila)) {
      resumen.rutasDescartadas++
      continue
    }
    const obj = fila as Record<string, unknown>
    const crudos = Array.isArray(obj.ruta_historial) ? obj.ruta_historial : []
    resumen.puntosEntrada += crudos.length
    const normalizado = normalizarMuestrasHistorial(crudos)
    resumen.puntosInvalidos += normalizado.rechazadas
    resumen.duplicadosEliminados += normalizado.duplicadas
    resumen.conflictosTimestamp += normalizado.conflictosTimestamp
    resumen.puntosReordenados += normalizado.reordenadas
    if (normalizado.muestras.length < MIN_MUESTRAS_RECORRIDO) {
      resumen.rutasDescartadas++
      continue
    }
    const cadeteCrudo = obj.cadete_id
    const cadeteTransitorio = typeof cadeteCrudo === 'string' || typeof cadeteCrudo === 'number'
      ? String(cadeteCrudo)
      : null
    const ventanaInicio = normalizarTimestamp(obj.en_camino_at)
    const ventanaFin = normalizarTimestamp(obj.entregado_at)
    const destino = normalizarCoordenada(obj.coordenadas)
    const ordenCrudo = numeroFinito(obj.orden_entrega)
    const ordenEntrega = ordenCrudo !== null && Number.isInteger(ordenCrudo) && ordenCrudo >= 0
      ? ordenCrudo
      : null
    if (version === VERSION_HISTORIAL_V2 && obj.es_prueba === true) {
      resumen.rutasDescartadas++
      continue
    }
    candidatos.push({
      indice: i,
      cadeteTransitorio,
      ventanaInicio,
      ventanaFin,
      muestras: normalizado.muestras,
      etiquetasBase: clasificarRecorrido(normalizado.muestras),
      destino,
      enCaminoMs: ventanaInicio,
      entregadoMs: ventanaFin,
      ordenEntrega,
    })
  }

  const seleccionados = candidatos.slice(0, limite)
  const gruposPorCadete = new Map<string, string>()
  for (const c of seleccionados) {
    if (!c.cadeteTransitorio || gruposPorCadete.has(c.cadeteTransitorio)) continue
    gruposPorCadete.set(c.cadeteTransitorio, 'grupo-' + String(gruposPorCadete.size + 1).padStart(3, '0'))
  }
  const recorridos: RecorridoHistorial[] = []
  for (let k = 0; k < seleccionados.length; k++) {
    const c = seleccionados[k]
    let simultaneo = false
    if (c.cadeteTransitorio && c.ventanaInicio !== null && c.ventanaFin !== null && c.ventanaFin > c.ventanaInicio) {
      for (let j = 0; j < seleccionados.length; j++) {
        if (j === k) continue
        const otro = seleccionados[j]
        if (otro.cadeteTransitorio !== c.cadeteTransitorio) continue
        if (otro.ventanaInicio === null || otro.ventanaFin === null || otro.ventanaFin <= otro.ventanaInicio) continue
        if (c.ventanaInicio < otro.ventanaFin && otro.ventanaInicio < c.ventanaFin) {
          simultaneo = true
          break
        }
      }
    }
    const etiquetasSet = new Set<EtiquetaRecorrido>(c.etiquetasBase)
    etiquetasSet.add(simultaneo ? 'simultaneo' : 'individual')
    const etiquetas = ETIQUETAS_PERMITIDAS.filter(e => etiquetasSet.has(e))
    const id = 'local-' + String(recorridos.length + 1).padStart(4, '0')
    const extrasV2: Partial<RecorridoHistorial> = {}
    if (version === VERSION_HISTORIAL_V2) {
      if (c.destino) extrasV2.destino = { ...c.destino }
      if (c.enCaminoMs !== null) extrasV2.enCaminoMs = c.enCaminoMs
      if (c.entregadoMs !== null) extrasV2.entregadoMs = c.entregadoMs
      if (c.ordenEntrega !== null) extrasV2.ordenEntrega = c.ordenEntrega
      if (c.cadeteTransitorio) {
        const grupo = gruposPorCadete.get(c.cadeteTransitorio)
        if (grupo) extrasV2.grupoTrayectoria = grupo
      }
    }
    const recorrido: RecorridoHistorial = {
      id,
      observado: true,
      reconstruido: false,
      etiquetas,
      muestras: c.muestras.map(m => ({ ...m })),
      ...extrasV2,
    }
    recorridos.push(recorrido)
    resumen.rutasValidas++
    resumen.puntosValidos += c.muestras.length
    if (recorrido.destino) resumen.recorridosConDestino++
    else resumen.recorridosSinDestino++
    if (recorrido.grupoTrayectoria) resumen.recorridosConGrupo++
    if (recorrido.enCaminoMs !== undefined) resumen.recorridosConEnCamino++
    if (recorrido.entregadoMs !== undefined) resumen.recorridosConEntregado++
    const metricasRuta = resumirRecorrido(c.muestras)
    resumen.duracionTotalObservadaMs += metricasRuta.duracionMs
    resumen.huecosObservacion15s += metricasRuta.huecosMas15s
    for (const etiqueta of etiquetas) resumen.porEtiqueta[etiqueta] = (resumen.porEtiqueta[etiqueta] ?? 0) + 1
  }

  const dataset: DatasetHistorial = {
    formato: FORMATO_HISTORIAL,
    version,
    generadoEn: ahora.toISOString(),
    origen,
    advertencias: version === VERSION_HISTORIAL_V2 ? [...ADVERTENCIAS_HISTORIAL_V2] : [...ADVERTENCIAS_HISTORIAL],
    recorridos,
  }
  return { dataset, resumen }
}
