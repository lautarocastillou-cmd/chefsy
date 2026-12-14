import { obtenerConfigPuntos } from '@/lib/puntos-servidor'
import { textoAnuncio } from '@/lib/anuncio-chefsitos'

export async function GET() {
  const regla = await obtenerConfigPuntos()
  const texto = regla.activo && regla.anuncioActivo
    ? textoAnuncio(regla.cadaPesos, regla.cantidadAnuncio)
    : null
  return Response.json({ texto }, { headers: { 'Cache-Control': 'no-store' } })
}
