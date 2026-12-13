import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { generarFallbackJpegCarta, optimizarImagenWebP } from '@/lib/imagen/optimizarImagen'
import { responderError } from '@/lib/api-error'

export async function POST(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || sesion.rol !== 'admin') {
      return NextResponse.json({ error: 'Acceso denegado. Se requiere sesión de administrador.' }, { status: 403 })
    }

    const contentType = request.headers.get('content-type') || ''
    const url = new URL(request.url)
    
    let buffer: Buffer
    let mimeType: string
    let ext: string
    let oldUrl: string | null = url.searchParams.get('oldUrl')
    let oldFallbackUrl: string | null = url.searchParams.get('oldFallbackUrl')
    let modo: string | null = url.searchParams.get('modo')

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData()
      if (!oldUrl) oldUrl = formData.get('oldUrl') as string | null
      if (!oldFallbackUrl) oldFallbackUrl = formData.get('oldFallbackUrl') as string | null
      if (!modo) modo = formData.get('modo') as string | null
      const file = formData.get('file') as File | null
      if (!file) {
        return NextResponse.json({ error: 'Archivo requerido.' }, { status: 400 })
      }
      buffer = Buffer.from(await file.arrayBuffer())
      mimeType = file.type || ''
      const nameParts = file.name ? file.name.split('.') : []
      ext = nameParts.length > 1 ? (nameParts.pop()?.toLowerCase() || 'png') : 'png'
    } else if (contentType.includes('application/json')) {
      const body = await request.json()
      const imagen = body.imagen || body.base64
      if (!oldUrl) oldUrl = body.oldUrl || null

      if (!imagen) {
        return NextResponse.json({ error: 'Imagen requerida.' }, { status: 400 })
      }

      if (imagen.includes(';base64,')) {
        const parts = imagen.split(';base64,')
        mimeType = parts[0].replace('data:', '') || 'image/jpeg'
        buffer = Buffer.from(parts[1], 'base64')
        ext = mimeType.split('/')[1] || 'jpg'
      } else {
        mimeType = 'image/jpeg'
        buffer = Buffer.from(imagen, 'base64')
        ext = 'jpg'
      }
    } else {
      const arrayBuffer = await request.arrayBuffer()
      buffer = Buffer.from(arrayBuffer)
      if (buffer.length === 0) {
        return NextResponse.json({ error: 'Archivo requerido.' }, { status: 400 })
      }
      mimeType = contentType
      ext = mimeType.split('/')[1] || 'bin'
      const fileNameHeader = request.headers.get('x-file-name')
      if (fileNameHeader) {
        const nameParts = decodeURIComponent(fileNameHeader).split('.')
        if (nameParts.length > 1) {
          ext = nameParts.pop()?.toLowerCase() || ext
        }
      }
    }

    const esVideo = mimeType.startsWith('video/') || ['mp4', 'webm', 'mov'].includes(ext)
    const esHeic = ['heic', 'heif', 'hevc', 'h265'].includes(ext) || mimeType.includes('heic') || mimeType.includes('heif') || mimeType.includes('hevc')
    const esModoCarta = modo === 'carta'

    let anchoOptimizado: number | undefined
    let altoOptimizado: number | undefined

    if (!esVideo) {
      // Para hojas de carta preservamos mayor resolución vertical y calidad WebP
      // para que precios y tipografía se lean nítidos en celular sin hacer zoom.
      const optimizada = await optimizarImagenWebP(
        buffer,
        esModoCarta
          ? { maxAncho: 1600, maxAlto: 2800, calidad: 86, esHeic }
          : { maxAncho: 1200, maxAlto: 1200, calidad: 78, esHeic }
      )
      buffer = optimizada.buffer
      mimeType = optimizada.contentType
      ext = optimizada.ext
      anchoOptimizado = optimizada.ancho
      altoOptimizado = optimizada.alto
    }

    const prefijoArchivo = esModoCarta ? 'carta' : 'upload'
    const baseIdArchivo = `${prefijoArchivo}_${Date.now()}_${Math.random().toString(36).substring(7)}`
    const fileName = `${baseIdArchivo}.${ext}`

    const supabaseAdmin = obtenerSupabaseAdmin()

    const archivosViejosABorrar = [oldUrl, oldFallbackUrl]
      .filter((u): u is string => Boolean(u && u.includes('supabase.co')))
      .map((u) => u.split('/').pop()?.split('?')[0] || '')
      .filter(Boolean)

    if (archivosViejosABorrar.length > 0) {
      try {
        await supabaseAdmin.storage.from('images').remove(archivosViejosABorrar)
      } catch (e) {
        console.error('[Upload API] Error al borrar archivos antiguos:', e)
      }
    }

    const { error } = await supabaseAdmin.storage
      .from('images')
      .upload(fileName, buffer, {
        contentType: mimeType,
        cacheControl: '31536000',
        upsert: true
      })

    if (error) {
      return responderError(error, {
        contexto: '[Upload API] subiendo a Supabase Storage',
        mensaje: 'No se pudo subir la imagen. Probá de nuevo.',
      })
    }

    const { data: publicData } = supabaseAdmin.storage
      .from('images')
      .getPublicUrl(fileName)

    // Para hojas de carta en WebP generamos además un fallback JPEG progresivo
    // destinado a navegadores muy antiguos sin soporte WebP (iOS <= 13, WebViews viejos).
    let urlFallback: string | undefined
    if (esModoCarta && !esVideo && ext === 'webp') {
      const fallbackJpg = await generarFallbackJpegCarta(buffer, 82)
      if (fallbackJpg) {
        const fileNameJpg = `${baseIdArchivo}.${fallbackJpg.ext}`
        const { error: errJpg } = await supabaseAdmin.storage
          .from('images')
          .upload(fileNameJpg, fallbackJpg.buffer, {
            contentType: fallbackJpg.contentType,
            cacheControl: '31536000',
            upsert: true,
          })
        if (!errJpg) {
          const { data: pubJpg } = supabaseAdmin.storage
            .from('images')
            .getPublicUrl(fileNameJpg)
          urlFallback = pubJpg.publicUrl
        }
      }
    }

    return NextResponse.json({
      url: publicData.publicUrl,
      urlFallback,
      urlOriginal: publicData.publicUrl,
      urlTransformada: publicData.publicUrl,
      ancho: anchoOptimizado,
      alto: altoOptimizado,
      tamanoBytes: buffer.length,
    })
  } catch (err: any) {
    return responderError(err, {
      contexto: '[Upload API] error interno',
      mensaje: 'No se pudo subir la imagen. Probá de nuevo.',
    })
  }
}
