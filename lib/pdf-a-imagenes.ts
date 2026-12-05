'use client'

// ─────────────────────────────────────────────────────
// lib/pdf-a-imagenes.ts
// Convierte cada página de un archivo PDF en una imagen PNG
// de alta nitidez directamente en el navegador usando pdfjs-dist
// con worker local (/pdf/pdf.worker.min.mjs, sin CDN externos).
// ─────────────────────────────────────────────────────

export function esArchivoPdf(archivo: File): boolean {
  return archivo.type === 'application/pdf' || /\.pdf$/i.test(archivo.name)
}

export interface OpcionesConversionPdf {
  maxPaginas?: number
  anchoObjetivoPx?: number
  maxLadoPx?: number
  onProgreso?: (paginaActual: number, totalAProcesar: number) => void
}

export interface ResultadoConversionPdf {
  archivos: File[]
  totalPaginasPdf: number
  omitidasPorLimite: number
}

function canvasABlobPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob)
        else reject(new Error('No se pudo exportar la página del PDF como imagen.'))
      },
      'image/png'
    )
  })
}

export async function convertirPdfAImagenes(
  archivo: File,
  opciones: OpcionesConversionPdf = {}
): Promise<ResultadoConversionPdf> {
  const anchoObjetivoPx = opciones.anchoObjetivoPx ?? 1600
  const maxLadoPx = opciones.maxLadoPx ?? 2600

  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf/pdf.worker.min.mjs'

  const buffer = await archivo.arrayBuffer()
  const tareaCarga = pdfjs.getDocument({
    data: new Uint8Array(buffer),
  })

  const pdf = await tareaCarga.promise
  const totalPaginasPdf = pdf.numPages
  const limite =
    typeof opciones.maxPaginas === 'number' && opciones.maxPaginas > 0
      ? Math.min(totalPaginasPdf, opciones.maxPaginas)
      : totalPaginasPdf
  const omitidasPorLimite = Math.max(0, totalPaginasPdf - limite)

  const nombreBase = archivo.name
    .replace(/\.pdf$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 40) || 'carta'

  const archivos: File[] = []

  try {
    for (let num = 1; num <= limite; num++) {
      opciones.onProgreso?.(num, limite)
      const pagina = await pdf.getPage(num)

      try {
        const viewportBase = pagina.getViewport({ scale: 1 })
        const escalaDeseada = anchoObjetivoPx / Math.max(viewportBase.width, 1)
        const escalaMaxLado =
          maxLadoPx / Math.max(viewportBase.width, viewportBase.height, 1)
        const escala = Math.max(1.1, Math.min(escalaDeseada, escalaMaxLado, 2.6))

        const viewport = pagina.getViewport({ scale: escala })
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(viewport.width))
        canvas.height = Math.max(1, Math.round(viewport.height))

        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, canvas.width, canvas.height)
        }

        await pagina.render({ canvas, viewport }).promise

        const blob = await canvasABlobPng(canvas)
        const numeroPad = String(num).padStart(2, '0')
        archivos.push(
          new File([blob], `${nombreBase}_pag_${numeroPad}.png`, {
            type: 'image/png',
            lastModified: Date.now(),
          })
        )

        // Liberar memoria de canvas inmediatamente entre páginas
        canvas.width = 0
        canvas.height = 0
      } finally {
        pagina.cleanup()
      }
    }
  } finally {
    await tareaCarga.destroy()
  }

  return { archivos, totalPaginasPdf, omitidasPorLimite }
}
