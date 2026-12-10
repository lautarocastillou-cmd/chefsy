import type { ConfiguracionCarta, ProductoVinculadoCarta } from './carta-digital'

// Vinculación automática carta <-> productos de /productos.
// Compara cada zona (y cada variante) contra el catálogo con un puntaje
// determinístico (nombre + precio detectado en la lámina) y clasifica en
// "ya vinculada", "vinculada nueva" (match seguro), "ambigua" (hay
// candidatos pero ninguno seguro) o "sin match". La aplicación a la carta
// real queda siempre en manos del admin desde el panel de configuración.

export interface CandidatoVinculacion {
  productoId: string
  nombre: string
  precio: number
  score: number
}

export type EstadoVinculacionZona =
  | 'ya-vinculada'
  | 'vinculada-nueva'
  | 'ambigua'
  | 'sin-match'

export interface ResultadoVinculacionZona {
  clave: string
  hojaId: string
  tituloHoja: string
  zonaId: string
  nombreZona: string
  tipo: 'zona' | 'opcion'
  opcionId?: string
  etiquetaOpcion?: string
  estado: EstadoVinculacionZona
  productoId?: string
  nombreProducto?: string
  precioCatalogo?: number
  precioDetectado?: number
  precioCoincide: boolean | null
  productoInexistente?: boolean
  vinculoInconsistente?: boolean
  candidatos: CandidatoVinculacion[]
}

export interface InformeVinculacionCarta {
  resultados: ResultadoVinculacionZona[]
  resumen: {
    total: number
    yaVinculadas: number
    nuevas: number
    ambiguas: number
    sinMatch: number
    diferenciasPrecio: number
  }
}

const STOPWORDS = new Set([
  'de', 'del', 'la', 'el', 'los', 'las', 'con', 'y', 'en', 'a', 'al', 'un', 'una',
])

const UMBRAL_SEGURO = 78
const UMBRAL_CANDIDATO = 50
const MARGEN_AMBIGUEDAD = 12

export function normalizarTextoComparacion(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const CANON_TOKEN: Record<string, string> = {
  milanesa: 'mila',
  milanesas: 'mila',
  milas: 'mila',
  paty: 'burger',
  patys: 'burger',
  burgers: 'burger',
  hamburguesa: 'burger',
  hamburguesas: 'burger',
  muzza: 'muzzarella',
  muzarella: 'muzzarella',
  completa: 'completo',
  completas: 'completo',
  completos: 'completo',
}

function canonToken(tok: string): string {
  const canon = CANON_TOKEN[tok]
  if (canon) return canon
  if (tok.length > 4 && tok.endsWith('s')) return tok.slice(0, -1)
  return tok
}

function tokensSignificativos(normalizado: string): Set<string> {
  return new Set(
    normalizado
      .split(' ')
      .filter((tok) => tok.length >= 2 && !STOPWORDS.has(tok))
      .map(canonToken)
  )
}

// Texto de combo/promo de la lámina ("1 Lomo Especial, 1 Mila + Coca"): nombra
// varios ítems, así que solo puede vincularse a un producto combo con ese
// nombre exacto, nunca a un producto simple por similitud.
export function esTextoComboCandidato(texto: string): boolean {
  const limpio = texto.trim()
  const tieneVariosItems = limpio.includes('+') && limpio.includes(',')
  const empiezaConCantidad = /^\d+\s+\S+/.test(limpio)
  return (empiezaConCantidad && (limpio.includes('+') || limpio.includes(','))) || tieneVariosItems
}

export function esNombreGenericoPromo(texto: string): boolean {
  const t = normalizarTextoComparacion(texto)
  if (!t) return true
  if (/^(promocion|promociones|promo|combos?)\b/.test(t)) return true
  const tokens = t.split(' ').filter(Boolean)
  if (tokens.length <= 3) return true
  return /^(lomo|mila|milanesa|promo|promocion|combo)s?\b.*\b(especial|comun|chefsy|american|quesos|napolitana|completo|completa)s?$/.test(t)
}

export function claveComparacionCombo(texto: string): string {
  return normalizarTextoComparacion(texto)
    .split(' ')
    .filter((tok) => tok.length >= 2 && !STOPWORDS.has(tok))
    .map(canonToken)
    .sort()
    .join(' ')
}

export function puntuarCandidato(
  nombreZona: string,
  precioDetectado: number | undefined,
  producto: ProductoVinculadoCarta
): number {
  const nz = normalizarTextoComparacion(nombreZona)
  const np = normalizarTextoComparacion(producto.nombre)
  if (!nz || !np) return 0
  if (nz === np) return 100

  const tz = tokensSignificativos(nz)
  const tp = tokensSignificativos(np)
  if (tz.size === 0 || tp.size === 0) return 0

  let inter = 0
  tz.forEach((tok) => {
    if (tp.has(tok)) inter++
  })
  const dice = (2 * inter) / (tz.size + tp.size)
  let score = dice * 62

  if (np.includes(nz) || nz.includes(np)) score += 23
  if (inter === Math.min(tz.size, tp.size)) score += 12
  // Mismos tokens significativos tras canonicalizar sinónimos (Patys = Paty,
  // Milanesa = Mila): es el mismo plato aunque el texto difiera.
  if (inter === tz.size && inter === tp.size) score = Math.max(score, 85)
  // El producto está contenido casi completo en el texto de la zona/variante
  // ("Mila Común" dentro de "Lomo o Milanesa Común Milanesa").
  if (inter === tp.size && tp.size >= 2 && tz.size <= tp.size + 2) score = Math.max(score, 80)

  if (precioDetectado && precioDetectado > 0 && producto.precio > 0) {
    const diffRatio =
      Math.abs(producto.precio - precioDetectado) / Math.max(producto.precio, precioDetectado)
    if (diffRatio === 0) score += 15
    else if (diffRatio <= 0.05) score += 10
    else if (diffRatio <= 0.15) score += 5
    else if (diffRatio > 0.5) score -= 8
  }

  return Math.max(0, Math.min(100, Math.round(score)))
}

function similitudCadenas(a: string, b: string): number {
  if (a === b) return 1
  if (!a || !b) return 0
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  const curr = new Array<number>(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i
    for (let j = 1; j <= b.length; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + costo)
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j]
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length)
}

export function buscarCandidatosVinculacion(
  nombreZona: string,
  precioDetectado: number | undefined,
  productos: ProductoVinculadoCarta[],
  limite = 3
): CandidatoVinculacion[] {
  const nombreZonaNorm = normalizarTextoComparacion(nombreZona)
  return productos
    // Un producto inactivo nunca se propone: vincularlo dejaría la zona en
    // SIN STOCK (incluye los borradores creados desde la propia carta).
    .filter((p) => p.activo !== false)
    .map((p) => ({
      productoId: p.id,
      nombre: p.nombre,
      precio: p.precio,
      score: puntuarCandidato(nombreZona, precioDetectado, p),
      similitud: similitudCadenas(nombreZonaNorm, normalizarTextoComparacion(p.nombre)),
    }))
    .filter((c) => c.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.similitud - a.similitud ||
        a.nombre.localeCompare(b.nombre) ||
        a.productoId.localeCompare(b.productoId)
    )
    .slice(0, limite)
    .map(({ similitud: _similitud, ...candidato }) => candidato)
}

interface ContextoEvaluacion {
  clave: string
  hojaId: string
  tituloHoja: string
  zonaId: string
  nombreZona: string
  tipo: 'zona' | 'opcion'
  opcionId?: string
  etiquetaOpcion?: string
  textoBuscado: string
  productoIdActual?: string
  precioDetectado?: number
}

function evaluarVinculacion(
  ctx: ContextoEvaluacion,
  productosPorId: Map<string, ProductoVinculadoCarta>,
  productos: ProductoVinculadoCarta[]
): ResultadoVinculacionZona {
  const prodActual = ctx.productoIdActual ? productosPorId.get(ctx.productoIdActual) : undefined
  const vinculoRoto = Boolean(ctx.productoIdActual && !prodActual)
  const esCombo = esTextoComboCandidato(ctx.textoBuscado)
  const textoNorm = normalizarTextoComparacion(ctx.textoBuscado)
  const nombreProdNorm = prodActual ? claveComparacionCombo(prodActual.nombre) : ''
  const textoClaveCombo = claveComparacionCombo(ctx.textoBuscado)
  const promoGenerica = esNombreGenericoPromo(ctx.textoBuscado)
  const comboMalVinculado = Boolean(
    prodActual &&
      nombreProdNorm !== textoClaveCombo &&
      (promoGenerica || (esCombo && esTextoComboCandidato(prodActual.nombre)))
  )
  const base = {
    clave: ctx.clave,
    hojaId: ctx.hojaId,
    tituloHoja: ctx.tituloHoja,
    zonaId: ctx.zonaId,
    nombreZona: ctx.nombreZona,
    tipo: ctx.tipo,
    ...(ctx.opcionId ? { opcionId: ctx.opcionId } : {}),
    ...(ctx.etiquetaOpcion ? { etiquetaOpcion: ctx.etiquetaOpcion } : {}),
    ...(ctx.precioDetectado ? { precioDetectado: ctx.precioDetectado } : {}),
    ...(vinculoRoto ? { productoInexistente: true } : {}),
    ...(comboMalVinculado ? { vinculoInconsistente: true } : {}),
  }

  const compararPrecio = (precioCatalogo: number | undefined) => {
    if (!ctx.precioDetectado || !precioCatalogo) return null
    return precioCatalogo === ctx.precioDetectado
  }

  if (prodActual && !comboMalVinculado) {
    return {
      ...base,
      estado: 'ya-vinculada',
      productoId: prodActual.id,
      nombreProducto: prodActual.nombre,
      precioCatalogo: prodActual.precio,
      precioCoincide: compararPrecio(prodActual.precio),
      candidatos: [],
    }
  }
  // Sin vínculo, o vínculo a un producto que ya no existe: se clasifica igual
  // contra el catálogo (si hay match seguro, se propone re-vincular).

  const candidatosCrudos = buscarCandidatosVinculacion(ctx.textoBuscado, ctx.precioDetectado, productos)
  const candidatos = esCombo
    ? candidatosCrudos.filter((c) => claveComparacionCombo(c.nombre) === claveComparacionCombo(ctx.textoBuscado))
    : candidatosCrudos
  const mejor = candidatos[0]
  const segundo = candidatos[1]

  if (
    esCombo &&
    (!mejor || claveComparacionCombo(mejor.nombre) !== claveComparacionCombo(ctx.textoBuscado))
  ) {
    return { ...base, estado: 'sin-match', precioCoincide: null, candidatos }
  }

  if (mejor && mejor.score >= UMBRAL_SEGURO && (!segundo || mejor.score - segundo.score >= MARGEN_AMBIGUEDAD)) {
    return {
      ...base,
      estado: 'vinculada-nueva',
      productoId: mejor.productoId,
      nombreProducto: mejor.nombre,
      precioCatalogo: mejor.precio,
      precioCoincide: compararPrecio(mejor.precio),
      candidatos,
    }
  }
  if (mejor && mejor.score >= UMBRAL_CANDIDATO) {
    return { ...base, estado: 'ambigua', precioCoincide: null, candidatos }
  }
  return { ...base, estado: 'sin-match', precioCoincide: null, candidatos }
}

export function analizarVinculacionesCarta(
  config: ConfiguracionCarta,
  productos: ProductoVinculadoCarta[]
): InformeVinculacionCarta {
  const productosPorId = new Map(productos.map((p) => [p.id, p]))
  const resultados: ResultadoVinculacionZona[] = []
  let numeroImagen = 0

  for (const hoja of config.hojas) {
    if (hoja.tipo === 'titulo' || hoja.activa === false) continue
    numeroImagen++
    const tituloHoja = hoja.titulo.trim() || `Hoja ${numeroImagen}`
    const tituloReal =
      hoja.titulo.trim() && !/^hoja\s*\d+$/i.test(hoja.titulo.trim()) ? hoja.titulo.trim() : ''
    for (const zona of hoja.zonasPedido || []) {
      // Renglones genéricos de la lámina ("Común", "Especial") sin contexto no
      // empatan con nada: se les antepone el título real de la sección.
      const textoZonaBase =
        tituloReal && tokensSignificativos(normalizarTextoComparacion(zona.nombre)).size < 2
          ? `${tituloReal} ${zona.nombre}`
          : zona.nombre
      if (zona.opciones && zona.opciones.length > 0) {
        for (const opcion of zona.opciones) {
          // El nombrePedido de la IA suele repetir ambas variantes ("Lomo o
          // Milanesa Común Milanesa"): se sacan las etiquetas hermanas para
          // que compare solo contra su variante ("Milanesa Común Milanesa").
          let textoOpcion = opcion.nombrePedido || `${textoZonaBase} ${opcion.etiqueta}`.trim()
          const esComboOpcion = esTextoComboCandidato(textoOpcion)
          for (const hermana of esComboOpcion ? [] : zona.opciones) {
            if (hermana.id === opcion.id) continue
            const tokensHermana = new Set(
              normalizarTextoComparacion(hermana.etiqueta).split(' ').filter(Boolean)
            )
            if (tokensHermana.size === 0) continue
            textoOpcion = textoOpcion
              .split(/\s+/)
              .filter((palabra) => !tokensHermana.has(normalizarTextoComparacion(palabra)))
              .join(' ')
          }
          resultados.push(
            evaluarVinculacion(
              {
                clave: `${hoja.id}:${zona.id}:${opcion.id}`,
                hojaId: hoja.id,
                tituloHoja,
                zonaId: zona.id,
                nombreZona: zona.nombre,
                tipo: 'opcion',
                opcionId: opcion.id,
                etiquetaOpcion: opcion.etiqueta,
                textoBuscado: textoOpcion,
                productoIdActual: opcion.productoId,
              },
              productosPorId,
              productos
            )
          )
        }
      } else {
        resultados.push(
          evaluarVinculacion(
            {
              clave: `${hoja.id}:${zona.id}`,
              hojaId: hoja.id,
              tituloHoja,
              zonaId: zona.id,
              nombreZona: zona.nombre,
              tipo: 'zona',
              textoBuscado: textoZonaBase,
              productoIdActual: zona.productoId,
              precioDetectado: zona.precioDetectado,
            },
            productosPorId,
            productos
          )
        )
      }
    }
  }

  const resumen: InformeVinculacionCarta['resumen'] = {
    total: resultados.length,
    yaVinculadas: resultados.filter((r) => r.estado === 'ya-vinculada').length,
    nuevas: resultados.filter((r) => r.estado === 'vinculada-nueva').length,
    ambiguas: resultados.filter((r) => r.estado === 'ambigua').length,
    sinMatch: resultados.filter((r) => r.estado === 'sin-match').length,
    diferenciasPrecio: resultados.filter((r) => r.precioCoincide === false).length,
  }

  return { resultados, resumen }
}
export interface InferenciaCategoria {
  categoriaId: string
  motivo: 'producto-similar' | 'texto' | 'defecto'
  score: number
}

const SINONIMOS_CATEGORIA: Array<{ claves: string[]; palabras: string[] }> = [
  { claves: ['burger', 'burgers', 'paty', 'patys', 'hamburguesa', 'hamburguesas'], palabras: ['burger', 'burgers', 'paty', 'patys', 'hamburguesa', 'hamburguesas', 'smash', 'cheese'] },
  { claves: ['pizza', 'pizzas'], palabras: ['pizza', 'pizzas', 'muzza', 'muzzarella', 'napolitana', 'fugazzeta'] },
  { claves: ['lomo', 'lomos', 'sandwich', 'sandwiches'], palabras: ['lomo', 'lomito', 'sandwich'] },
  { claves: ['mila', 'milas', 'milanesa', 'milanesas'], palabras: ['milanesa', 'milanesas', 'mila', 'milas'] },
  { claves: ['bebida', 'bebidas', 'gaseosa', 'gaseosas'], palabras: ['bebida', 'bebidas', 'gaseosa', 'coca', 'fanta', 'sprite', 'jugo', 'agua', 'cerveza'] },
  { claves: ['empanada', 'empanadas'], palabras: ['empanada', 'empanadas'] },
  { claves: ['ensalada', 'ensaladas'], palabras: ['ensalada', 'ensaladas'] },
  { claves: ['papas', 'papa'], palabras: ['papas', 'papa', 'fritas'] },
]

/**
 * Infierde la categoría para un producto nuevo de la carta:
 * 1) la del producto existente más parecido (el plato ya vive ahí),
 * 2) palabras del plato/sección contra nombre de categoría (+ sinónimos),
 * 3) la primera categoría activa como último recurso.
 */
export function inferirCategoriaParaProductoCarta(params: {
  nombre: string
  tituloSeccion?: string
  precio?: number
  productos: Array<{ id: string; nombre: string; precio: number; categoriaId: string }>
  categorias: Array<{ id: string; nombre: string }>
}): InferenciaCategoria {
  const { nombre, tituloSeccion, precio, productos, categorias } = params
  if (categorias.length === 0) {
    return { categoriaId: '', motivo: 'defecto', score: 0 }
  }
  const idsCategorias = new Set(categorias.map((c) => c.id))

  let mejorProducto: { score: number; categoriaId: string } | null = null
  for (const p of productos) {
    if (!p.categoriaId || !idsCategorias.has(p.categoriaId)) continue
    const score = puntuarCandidato(nombre, precio && precio > 0 ? precio : undefined, p as any)
    if (!mejorProducto || score > mejorProducto.score) {
      mejorProducto = { score, categoriaId: p.categoriaId }
    }
  }
  if (mejorProducto && mejorProducto.score >= 55) {
    return { categoriaId: mejorProducto.categoriaId, motivo: 'producto-similar', score: mejorProducto.score }
  }

  const texto = `${tituloSeccion || ''} ${nombre}`
  const tokensTexto = tokensSignificativos(normalizarTextoComparacion(texto))
  let mejorTexto: { score: number; categoriaId: string } | null = null
  for (const cat of categorias) {
    const nombreCat = normalizarTextoComparacion(cat.nombre)
    const tokensCat = tokensSignificativos(nombreCat)
    let score = 0
    tokensTexto.forEach((tok) => {
      if (tokensCat.has(tok)) score += 3
    })
    if (nombreCat && texto && normalizarTextoComparacion(texto).includes(nombreCat)) score += 4
    for (const grupo of SINONIMOS_CATEGORIA) {
      const platoTieneClave = grupo.palabras.some((palabra) => tokensTexto.has(palabra))
      const categoriaEsClave = grupo.claves.some((clave) => tokensCat.has(clave))
      if (platoTieneClave && categoriaEsClave) score += 5
    }
    if (!mejorTexto || score > mejorTexto.score) {
      mejorTexto = { score, categoriaId: cat.id }
    }
  }
  if (mejorTexto && mejorTexto.score > 0) {
    return { categoriaId: mejorTexto.categoriaId, motivo: 'texto', score: mejorTexto.score }
  }

  return { categoriaId: categorias[0].id, motivo: 'defecto', score: 0 }
}