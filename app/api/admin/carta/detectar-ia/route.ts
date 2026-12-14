// ─────────────────────────────────────────────────────
// app/api/admin/carta/detectar-ia/route.ts
// Detecta platos, precios, bounding boxes y coincidencias
// con el catálogo de Chefsy usando Gemini 3.8 Flash Vision.
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { GoogleGenAI } from '@google/genai'
import { obtenerSesion } from '@/lib/auth-server'
import { responderError } from '@/lib/api-error'
import { obtenerProductosParaCartaServidor } from '@/lib/carta-digital-servidor'
import { limpiarTextoPlano } from '@/lib/carta-digital'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MODELO_VISION = 'gemini-3.5-flash-lite'
const MAX_BYTES_IMAGEN = 12 * 1024 * 1024

const HOSTS_IMAGEN_PERMITIDOS = [
  'bdwgglizirgyuxfwssvc.supabase.co',
  'res.cloudinary.com',
  'images.unsplash.com',
  'chefsy.xyz',
  'www.chefsy.xyz',
]

function validarUrlImagenPermitida(urlCruda: string, originRequest: string): string | null {
  const limpia = urlCruda.trim()
  if (!limpia || limpia.length > 2048) return null

  try {
    const parsed = limpia.startsWith('/')
      ? new URL(limpia, originRequest)
      : new URL(limpia)

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null

    const originHost = new URL(originRequest).hostname.toLowerCase()
    const host = parsed.hostname.toLowerCase()
    const permitido =
      host === originHost ||
      HOSTS_IMAGEN_PERMITIDOS.includes(host) ||
      host.endsWith('.supabase.co')

    if (!permitido) return null
    return parsed.toString()
  } catch {
    return null
  }
}

function detectarMimeImagen(headerContentType: string | null, url: string): string {
  const ct = (headerContentType || '').split(';')[0].trim().toLowerCase()
  if (ct === 'image/jpeg' || ct === 'image/png' || ct === 'image/webp' || ct === 'image/gif') {
    return ct
  }
  const lower = url.toLowerCase()
  if (lower.includes('.png')) return 'image/png'
  if (lower.includes('.webp')) return 'image/webp'
  return 'image/jpeg'
}

const SCHEMA_RESPUESTA = {
  type: 'object',
  properties: {
    zonas: {
      type: 'array',
      description: 'Lista de platos o productos pedibles detectados en la hoja de la carta.',
      items: {
        type: 'object',
        properties: {
          nombre: {
            type: 'string',
            description: 'Nombre limpio del plato incluyendo contexto de sección si aplica (ej: "Pizza Muzzarella", "Media Pizza Especial"). Sin puntos suspensivos ni precios.',
          },
          precioDetectado: {
            type: ['number', 'null'],
            description: 'Precio numérico detectado en la carta si aparece (ej: 10000), o null si no figura.',
          },
          box_2d: {
            type: 'array',
            description: 'Bounding box [ymin, xmin, ymax, xmax] en coordenadas normalizadas de 0 a 1000 cubriendo el bloque táctil del producto (nombre y precio, y su breve descripción si no invade otro plato).',
            items: { type: 'number' },
            minItems: 4,
            maxItems: 4,
          },
          productoId: {
            type: ['string', 'null'],
            description: 'ID exacto del producto del catálogo de Chefsy si coincide con certeza en nombre y tamaño/precio (cuando NO tiene variantes); si no hay coincidencia segura o tiene variantes, null.',
          },
          preguntaOpciones: {
            type: ['string', 'null'],
            description: 'Solo si el plato pertenece a una sección combinada donde el cliente debe elegir variante (ej: LOMOS / MILANESAS -> "¿Lomo o Milanesa?", SIMPLE / DOBLE -> "¿Simple o Doble?"). Si el plato es único y sin ambigüedad, null.',
          },
          opciones: {
            type: ['array', 'null'],
            description: 'Solo si el plato tiene variantes en la misma fila/sección (ej: Lomo y Milanesa). Si no tiene variantes, null.',
            items: {
              type: 'object',
              properties: {
                etiqueta: {
                  type: 'string',
                  description: 'Etiqueta corta del botón (ej: "Lomo", "Milanesa", "Simple", "Doble").',
                },
                nombrePedido: {
                  type: 'string',
                  description: 'Nombre completo para el pedido (ej: "Lomo Completo", "Milanesa Completa").',
                },
                productoId: {
                  type: ['string', 'null'],
                  description: 'ID exacto del producto en el catálogo de Chefsy para esta variante si coincide con certeza; si no, null.',
                },
              },
              required: ['etiqueta', 'nombrePedido', 'productoId'],
            },
          },
        },
        required: ['nombre', 'precioDetectado', 'box_2d', 'productoId', 'preguntaOpciones', 'opciones'],
      },
    },
  },
  required: ['zonas'],
}

export async function POST(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || sesion.rol !== 'admin') {
      return NextResponse.json(
        { error: 'Acceso denegado. Operación reservada para administradores.' },
        { status: 403 }
      )
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim()
    if (!apiKey) {
      return NextResponse.json(
        { error: 'Falta configurar GEMINI_API_KEY en el servidor.' },
        { status: 503 }
      )
    }

    const body = await request.json().catch(() => null)
    const imagenUrlCruda = typeof body?.imagenUrl === 'string' ? body.imagenUrl : ''
    const urlValidada = validarUrlImagenPermitida(imagenUrlCruda, request.url)
    if (!urlValidada) {
      return NextResponse.json(
        { error: 'URL de imagen inválida o no permitida.' },
        { status: 400 }
      )
    }

    const [resImagen, productos] = await Promise.all([
      fetch(urlValidada, { cache: 'no-store' }),
      obtenerProductosParaCartaServidor(),
    ])

    if (!resImagen.ok) {
      return NextResponse.json(
        { error: `No se pudo descargar la imagen de la carta (${resImagen.status}).` },
        { status: 422 }
      )
    }

    const arrayBuffer = await resImagen.arrayBuffer()
    if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_BYTES_IMAGEN) {
      return NextResponse.json(
        { error: 'La imagen está vacía o supera el tamaño máximo permitido (12 MB).' },
        { status: 400 }
      )
    }

    const base64Imagen = Buffer.from(arrayBuffer).toString('base64')
    const mimeType = detectarMimeImagen(resImagen.headers.get('content-type'), urlValidada)

    const catalogoCompacto = productos.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      precio: p.precio,
    }))
    const idsCatalogoValidos = new Set(productos.map((p) => p.id))
    const precioPorId = new Map(productos.map((p) => [p.id, p.precio]))

    const prompt = [
      'Analizá esta hoja de una carta gastronómica y detectá ÚNICAMENTE los productos o platos individuales que un cliente puede pedir.',
      '',
      'Reglas estrictas:',
      '1. IGNORÁ títulos generales ("Menú", "Carta"), encabezados de sección ("PIZZAS", "MEDIA PIZZA", "BEBIDAS"), logos y notas al pie. Si CHEFSY aparece en una fila con precio y descripción, es un plato. Incluilo con su propio recuadro sin superponerlo a la fila anterior.',
      '2. Usá el contexto de la sección para dar nombres claros y sin ambigüedad (por ejemplo, si un ítem "Muzzarella" está bajo "MEDIA PIZZA", nombralo "Media Pizza Muzzarella"; si está bajo "PIZZAS", "Pizza Muzzarella").',
      '3. Limpiá puntos suspensivos, guiones y precios del campo "nombre".',
      '4. Para cada producto, devolvé su bounding box en `box_2d` como [ymin, xmin, ymax, xmax] en escala 0 a 1000, ajustada a su fila/bloque táctil (nombre + precio, y su descripción si corresponde, sin superponerse con otros productos ni con la otra columna).',
      '5. Si el producto está en una sección combinada (por ejemplo "LOMOS / MILANESAS", "SÁNDWICH / AL PLATO", "SIMPLE / DOBLE" o tiene dos precios en el mismo renglón para dos formatos), devolvé `preguntaOpciones` (ej: "¿Lomo o Milanesa?") y `opciones` con cada variante (`etiqueta`, `nombrePedido` completo y su `productoId` del catálogo). Si el plato es único (como una pizza individual en su propia lista), dejá `preguntaOpciones: null` y `opciones: null`.',
      '6. Si el producto (o cada variante) coincide claramente con uno del catálogo de Chefsy abajo (teniendo en cuenta nombre, variante/tamaño y precio), devolvé su `id` exacto en `productoId`; si no hay match seguro, devolvé null.',
      '7. Los combos/promociones que nombran varios ítems (ej: "1 Lomo Especial, 1 Mila especial + Coca 600ml") NUNCA coinciden con un producto simple: devolvé su nombre completo tal cual la lámina y `productoId: null`, salvo que exista un producto combo del catálogo con ese nombre exacto.',
      '',
      'Catálogo actual de Chefsy (JSON):',
      JSON.stringify(catalogoCompacto),
    ].join('\n')

    const client = new GoogleGenAI({ apiKey })
    const interaction = await client.interactions.create({
      model: MODELO_VISION,
      store: false,
      generation_config: {
        thinking_level: 'minimal',
      },
      input: [
        {
          type: 'user_input',
          content: [
            {
              type: 'image',
              data: base64Imagen,
              mime_type: mimeType,
              resolution: 'high',
            },
            {
              type: 'text',
              text: prompt,
            },
          ],
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: SCHEMA_RESPUESTA,
      },
    })

    const textoSalida = interaction.output_text?.trim()
    if (!textoSalida) {
      return NextResponse.json(
        { error: 'La IA no devolvió resultados para esta hoja.' },
        { status: 502 }
      )
    }

    let parsed: { zonas?: any[] }
    try {
      parsed = JSON.parse(textoSalida)
    } catch {
      const bloqueJson = textoSalida.match(/\{[\s\S]*\}/)?.[0]
      if (!bloqueJson) {
        return NextResponse.json(
          { error: 'No se pudo interpretar la respuesta estructurada de la IA.' },
          { status: 502 }
        )
      }
      parsed = JSON.parse(bloqueJson)
    }

    const crudos = Array.isArray(parsed?.zonas) ? parsed.zonas : []
    const ahora = Date.now()
    const sugerencias = crudos.slice(0, 40).flatMap((item, idx) => {
      if (!item || typeof item !== 'object') return []
      const nombre = limpiarTextoPlano(item.nombre, 80, '')
      const box: number[] = Array.isArray(item.box_2d) ? item.box_2d.map(Number) : []
      if (!nombre || box.length !== 4 || box.some((n: number) => !Number.isFinite(n))) return []

      const [ymin, xmin, ymax, xmax] = box
      const x = Math.max(0, Math.min(99, (xmin / 1000) * 100))
      const y = Math.max(0, Math.min(99, (ymin / 1000) * 100))
      const ancho = Math.min(100 - x, ((xmax - xmin) / 1000) * 100)
      const alto = Math.min(100 - y, ((ymax - ymin) / 1000) * 100)
      if (ancho < 1.5 || alto < 1 || ancho > 92 || alto > 60) return []

      const productoIdRaw = typeof item.productoId === 'string' ? item.productoId.trim() : ''
      const productoId = productoIdRaw && idsCatalogoValidos.has(productoIdRaw) ? productoIdRaw : undefined
      const precioNum = typeof item.precioDetectado === 'number' && Number.isFinite(item.precioDetectado) && item.precioDetectado > 0
        ? Math.round(item.precioDetectado)
        : undefined

      const opcionesCrudas = Array.isArray(item.opciones) ? item.opciones : []
      const opciones = opcionesCrudas.slice(0, 6).flatMap((op: any, opIdx: number) => {
        if (!op || typeof op !== 'object') return []
        const etiqueta = limpiarTextoPlano(op.etiqueta, 40, '')
        if (!etiqueta) return []
        const nombrePedido = limpiarTextoPlano(op.nombrePedido, 80, '')
        const opProdIdRaw = typeof op.productoId === 'string' ? op.productoId.trim() : ''
        const opProdId = opProdIdRaw && idsCatalogoValidos.has(opProdIdRaw) ? opProdIdRaw : undefined
        return [{
          id: `op-${ahora}-${idx}-${opIdx}`,
          etiqueta,
          ...(nombrePedido ? { nombrePedido } : {}),
          ...(opProdId ? { productoId: opProdId } : {}),
        }]
      })
      const preguntaOpciones =
        opciones.length > 0
          ? limpiarTextoPlano(item.preguntaOpciones, 60, '¿Cómo lo preferís?')
          : undefined

      const precioCatalogoMatcheado = productoId ? precioPorId.get(productoId) : undefined
      const confianza =
        productoId && precioNum
          ? precioCatalogoMatcheado === precioNum
            ? 95
            : precioCatalogoMatcheado
              ? 70
              : 85
          : productoId
            ? 85
            : precioNum
              ? 55
              : 45

      return [{
        id: `ia-${ahora}-${idx}`,
        nombre,
        x: Math.round(x * 100) / 100,
        y: Math.round(y * 100) / 100,
        ancho: Math.round(ancho * 100) / 100,
        alto: Math.round(alto * 100) / 100,
        ...(productoId && opciones.length === 0 ? { productoId } : {}),
        ...(preguntaOpciones ? { preguntaOpciones } : {}),
        ...(opciones.length > 0 ? { opciones } : {}),
        ...(precioNum ? { precioDetectado: precioNum } : {}),
        confianza,
        origen: 'ia' as const,
      }]
    })

    return NextResponse.json({
      ok: true,
      modelo: MODELO_VISION,
      sugerencias,
    })
  } catch (err) {
    return responderError(err, {
      contexto: '[API Carta Detectar IA]',
      mensaje: 'No se pudo analizar la carta con IA. Probá de nuevo o usá OCR local.',
    })
  }
}
