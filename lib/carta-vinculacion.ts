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

function tokensSignificativos(normalizado: string): Set<string> {
  return new Set(
    normalizado
      .split(' ')
      .filter((tok) => tok.length >= 2 && !STOPWORDS.has(tok))
  )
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

export function buscarCandidatosVinculacion(
  nombreZona: string,
  precioDetectado: number | undefined,
  productos: ProductoVinculadoCarta[],
  limite = 3
): CandidatoVinculacion[] {
  return productos
    .map((p) => ({
      productoId: p.id,
      nombre: p.nombre,
      precio: p.precio,
      score: puntuarCandidato(nombreZona, precioDetectado, p),
    }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || a.nombre.localeCompare(b.nombre) || a.productoId.localeCompare(b.productoId))
    .slice(0, limite)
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
  }

  const compararPrecio = (precioCatalogo: number | undefined) => {
    if (!ctx.precioDetectado || !precioCatalogo) return null
    return precioCatalogo === ctx.precioDetectado
  }

  if (ctx.productoIdActual) {
    const prod = productosPorId.get(ctx.productoIdActual)
    if (prod) {
      return {
        ...base,
        estado: 'ya-vinculada',
        productoId: prod.id,
        nombreProducto: prod.nombre,
        precioCatalogo: prod.precio,
        precioCoincide: compararPrecio(prod.precio),
        candidatos: [],
      }
    }
    return {
      ...base,
      estado: 'sin-match',
      precioCoincide: null,
      productoInexistente: true,
      candidatos: buscarCandidatosVinculacion(ctx.textoBuscado, ctx.precioDetectado, productos),
    }
  }

  const candidatos = buscarCandidatosVinculacion(ctx.textoBuscado, ctx.precioDetectado, productos)
  const mejor = candidatos[0]
  const segundo = candidatos[1]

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
    for (const zona of hoja.zonasPedido || []) {
      if (zona.opciones && zona.opciones.length > 0) {
        for (const opcion of zona.opciones) {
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
                textoBuscado: opcion.nombrePedido || `${zona.nombre} ${opcion.etiqueta}`.trim(),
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
              textoBuscado: zona.nombre,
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