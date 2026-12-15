import { randomInt } from 'node:crypto'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerIpCliente, verificarRateLimit } from '@/lib/rate-limit'
import { huellaSolicitud, nuevoNavegador, leerSolicitud, recordarSolicitud, resumenCodigo, enlaceAutorizacion } from '@/lib/chefsitos-acceso'
import { esPinValido, esCodigoValido, telefonoSocio, generarCodigoActivacion, nombreSocio } from '@/lib/puntos-pin'

const headers = { 'Cache-Control': 'private, no-store' }
function fallo(error: string, status = 400) {
  return Response.json({ error }, { status, headers })
}
const vencida = () => fallo('La solicitud ya no está activa. Volvé a empezar.', 410)

export async function POST(request: Request) {
  try {
    if (!request.headers.get('content-type')?.startsWith('application/json')) return fallo('Solicitud inválida.')
    const body = await request.json().catch(() => null)
    // Una pestaña abierta antes del despliegue todavía envía el formulario anterior.
    if (body?.accion == null && body?.telefono && body?.pin != null) {
      return fallo('Actualizamos el registro. Recargá la página y elegí Crear cuenta para verificar tu WhatsApp.', 409)
    }
    const ip = obtenerIpCliente(request)
    const db = obtenerSupabaseAdmin()
    if (body?.accion === 'iniciar') {
      const telefono = telefonoSocio(body.telefono)
      if (!telefono) return fallo('Ingresá el código de área y el número, sin 0 ni 15.')
      if (body.pin != null || body.repetir != null) return fallo('Primero verificá tu WhatsApp.')
      if (!verificarRateLimit('alta-club:' + ip, 12, 600).permitido ||
          !verificarRateLimit('alta-tel:' + telefono, 3, 600).permitido) {
        return fallo('Esperá 10 minutos antes de pedir otro código.', 429)
      }
      const { secreto, huella } = nuevoNavegador()
      for (let intento = 0; intento < 3; intento++) {
        const referencia = generarCodigoActivacion(() => randomInt(65536) / 65536)
        const { error } = await db.rpc('club_iniciar_verificacion', { tel: telefono, referencia, huella })
        if (error?.code === '23505') continue
        if (error?.message === 'LIMITE') return fallo('Hay una solicitud reciente. Continuá en el navegador original o esperá 10 minutos.', 429)
        if (error) throw error
        await recordarSolicitud(secreto)
        let enlaceAutorizacionCliente: string | undefined
        try { enlaceAutorizacionCliente = enlaceAutorizacion(referencia, telefono) } catch { /* sin enlace: sigue el código de 6 dígitos */ }
        return Response.json({ codigo: referencia, telefono, estado: 'pendiente', enlaceAutorizacion: enlaceAutorizacionCliente }, { headers })
      }
      return fallo('No pudimos iniciar la solicitud. Intentá de nuevo.', 503)
    }

    const referencia = body?.referencia
    if (!esCodigoValido(referencia)) return fallo('Iniciá la verificación con tu WhatsApp.')
    if (body.accion === 'abrir-alta') {
      if (typeof body.token !== 'string' || !/^[a-f0-9]{64}$/.test(body.token)) return vencida()
      if (!verificarRateLimit('alta-enlace:' + ip,20,600).permitido) return fallo('Esperá unos minutos.',429)
      const navegador = nuevoNavegador()
      const {data, error} = await db.rpc('club_abrir_alta', {
        referencia, resumen: resumenCodigo(referencia,body.token), huella:navegador.huella,
      })
      if (error) throw error
      if (!data) return fallo('Este enlace venció o ya se usó. Podés iniciar sesión o pedir otro código desde Crear cuenta.',410)
      await recordarSolicitud(data.estado === 'verificada' ? navegador.secreto : '')
      return Response.json(data,{headers})
    }
    const huella = await huellaSolicitud()
    if (!huella) return vencida()
    if (!verificarRateLimit('verificacion-club:' + ip, 40, 600).permitido) return fallo('Esperá unos minutos e intentá de nuevo.', 429)
    if (body.accion === 'cancelar') {
      const { error } = await db.rpc('club_cancelar_verificacion', { huella, referencia })
      if (error) throw error
      return Response.json({ ok: true }, { headers })
    }
    if (body.accion === 'verificar') {
      if (typeof body.codigo !== 'string' || !/^[0-9]{6}$/.test(body.codigo) || body.pin != null) return fallo('Ingresá los 6 dígitos del mensaje.')
      const { data, error } = await db.rpc('club_verificar_codigo', {
        huella, referencia, resumen: resumenCodigo(referencia, body.codigo),
      })
      if (error) throw error
      if (data === 'incorrecto') return fallo('El código no coincide. Revisá el último mensaje.')
      if (data === 'vencido') return fallo('El código todavía no se emitió o venció. Pedilo de nuevo por WhatsApp.')
      if (data !== 'verificada') return vencida()
      const verificada = await leerSolicitud()
      if (verificada?.estado !== 'verificada') return vencida()
      return Response.json(verificada, { headers })
    }
    if (body.accion === 'completar') {
      if (!esPinValido(body.pin) || body.pin !== body.repetir) return fallo('Ingresá el mismo PIN de 4 dígitos en ambos campos.')
      const { data, error } = await db.rpc('club_completar_pin', {
        huella, referencia, nombre_cliente: nombreSocio(body.nombre), pin: body.pin,
      })
      if (error) throw error
      if (data === 'nombre') return fallo('Ingresá tu nombre, de 2 a 60 caracteres.')
      if (data !== 'ok') return vencida()
      await recordarSolicitud('')
      return Response.json({ ok: true }, { headers })
    }
    return fallo('Solicitud inválida.')
  } catch (error) {
    const codigo = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
    console.error('[Chefsitos] Falló la verificación de WhatsApp', /^[A-Z0-9]{5,12}$/.test(codigo) ? codigo : 'SIN_CODIGO')
    return fallo('No pudimos conectar con Chefsitos. Volvé a intentar.', 503)
  }
}
