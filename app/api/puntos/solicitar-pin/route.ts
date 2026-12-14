import { randomInt } from 'node:crypto'
import { NextResponse } from 'next/server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerIpCliente, verificarRateLimit } from '@/lib/rate-limit'
import { recordarSolicitud } from '@/lib/chefsitos-acceso'
import { esPinValido, telefonoSocio, generarCodigoActivacion, nombreSocio } from '@/lib/puntos-pin'

const headers = { 'Cache-Control': 'private, no-store' }
function fallo(error: string, status = 400) {
  return NextResponse.json({ error }, { status, headers })
}

export async function POST(request: Request) {
  try {
    if (!request.headers.get('content-type')?.startsWith('application/json')) return fallo('Solicitud inválida.')
    const body = await request.json().catch(() => null)
    const telefono = telefonoSocio(body?.telefono)
    const nombre = nombreSocio(body?.nombre)
    const recuperar = body?.recuperar === true
    if (!telefono) return fallo('Ingresá el código de área y el número, sin 0 ni 15.')
    if (!recuperar && !nombre) return fallo('Ingresá tu nombre, de 2 a 60 caracteres.')
    if (!esPinValido(body.pin)) return fallo('Elegí un PIN de 4 dígitos.')
    if (!verificarRateLimit('alta-club:' + obtenerIpCliente(request), 12, 600).permitido ||
        !verificarRateLimit('alta-tel:' + telefono, 3, 600).permitido) {
      return fallo('Demasiadas solicitudes. Esperá 10 minutos.', 429)
    }
    const db = obtenerSupabaseAdmin()
    for (let intento = 0; intento < 3; intento++) {
      const codigo = generarCodigoActivacion(() => randomInt(65536) / 65536)
      const { data, error } = await db.rpc('club_solicitar_acceso', {
        tel: telefono, nombre_cliente: nombre, pin: body.pin, codigo_nuevo: codigo, recuperar,
      })
      if (error?.code === '23505') continue
      // PostgREST puede anteponer texto al mensaje de la excepcion: se
      // compara solo el codigo, no el mensaje entero.
      const codigoError = String(error?.message ?? '').trim().split('\n')[0].trim()
      // El mensaje no dice si el numero tiene PIN: responder distinto segun
      // el caso deja enumerar toda la base de clientes. Se responde siempre
      // lo mismo y el cliente deduce el estado por lo que ve en pantalla.
      if (codigoError === 'MODO_INVALIDO') return fallo(
        recuperar
          ? 'Para restablecer el PIN primero tenés que haber entrado alguna vez con tu PIN actual.'
          : 'Con este numero ya hay un PIN. Iniciá sesion, o pedí restablecerlo si lo olvidaste.', 409)
      if (codigoError === 'LIMITE') return fallo('Esperá 10 minutos antes de pedir otro código.', 429)
      if (codigoError === 'DATOS_INVALIDOS') return fallo('Revisá los datos del formulario.', 400)
      if (error || !data) break
      await recordarSolicitud(data)
      return NextResponse.json({ codigo, telefono, estado: 'pendiente', recuperacion: recuperar }, { headers })
    }
  } catch {
    console.error('[Chefsitos] No se pudo registrar la solicitud')
  }
  return fallo('No pudimos generar el código. Probá de nuevo en unos minutos.', 503)
}
