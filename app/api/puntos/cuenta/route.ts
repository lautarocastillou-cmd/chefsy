import { NextResponse } from 'next/server'
import { inicial } from '@/lib/club-chefsitos'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerIpCliente, verificarRateLimit } from '@/lib/rate-limit'
import { obtenerConfigPuntos, traducirErrorPuntos } from '@/lib/puntos-servidor'
import { cerrarClub, iniciarClub, leerSolicitud, renovarClub, socioActual } from '@/lib/chefsitos-acceso'
import { esPinValido, telefonoSocio, nombreSocio } from '@/lib/puntos-pin'

const headers = { 'Cache-Control': 'private, no-store' }
function respuesta(datos: object, status = 200) {
  return NextResponse.json(datos, { status, headers })
}
function fallo(error: string, status = 400) {
  return respuesta({ error }, status)
}

export async function POST(request: Request) {
  try {
    if (!request.headers.get('content-type')?.startsWith('application/json')) return fallo('Solicitud inválida.')
    const body = await request.json().catch(() => null)
    const accion = body?.accion
    if (accion === 'salir') {
      await cerrarClub()
      return respuesta({ ok: true })
    }
    const ip = obtenerIpCliente(request)
    const db = obtenerSupabaseAdmin()
    if (accion === 'ingresar') {
      const tel = telefonoSocio(body.telefono)
      if (!tel || !esPinValido(body.pin)) return fallo('Revisá tu teléfono con código de área y el PIN de 4 dígitos.')
      if (!verificarRateLimit('club-login:' + ip, 25, 900).permitido) return fallo('Esperá 15 minutos e intentá nuevamente.', 429)
      const { data, error } = await db.rpc('club_ingresar', { tel, pin: body.pin })
      // PostgREST puede anteponer texto al mensaje de la excepcion: se
      // compara solo el codigo, no el mensaje entero.
      const codigoError = String(error?.message ?? '').trim().split('\n')[0].trim()
      if (codigoError === 'LIMITE') return fallo('Demasiados intentos. Volvé a probar en 15 minutos.', 429)
      if (error) throw error
      if (!data) return fallo('Revisá el teléfono y el PIN. Si lo olvidaste, elegí «Olvidé mi PIN».', 401)
      await iniciarClub(tel, data)
      return respuesta({ ok: true })
    }

    // La accion 'sesion' la usa el poll de la pantalla y el chequeo al
    // volver de la pestana: va con su propio presupuesto. Las demas acciones
    // comparten otro, para que el poll no consuma el del cliente.
    const esPoll = accion === 'sesion' || accion === 'compra'
    const claveConsulta = esPoll ? 'club-sesion:' : 'club-consulta:'
    if (!verificarRateLimit(claveConsulta + ip, esPoll ? 120 : 60, 600).permitido) return fallo('Esperá unos minutos para actualizar.', 429)
    const socio = await socioActual()
    if (!socio) {
      if (accion === 'compra') return respuesta({ cuenta:null, regla:await obtenerConfigPuntos() })
      if (accion === 'sesion') {
        const [solicitud, regla] = await Promise.all([leerSolicitud(), obtenerConfigPuntos()])
        return respuesta({ cuenta: null, solicitud, regla })
      }
      return respuesta({ error: 'Volvé a iniciar sesión.', codigo: 'SESION' }, 401)
    }
    const telefono = socio.telefono
    // El socio sigue usando el club: la sesion se renueva por si sola.
    await renovarClub(telefono, socio.version)

    if (accion === 'pin') {
      if (!esPinValido(body.pin) || !esPinValido(body.pinActual)) return fallo('El PIN debe tener 4 dígitos.')
      if (body.pin === body.pinActual) return fallo('Elegí un PIN distinto al actual.')
      if (!verificarRateLimit('club-pin:' + telefono, 5, 900).permitido) return fallo('Volvé a probar en 15 minutos.', 429)
      const { error } = await db.rpc('definir_pin_puntos', {
        p_telefono: telefono, p_pin_nuevo: body.pin, p_pin_actual: body.pinActual,
      })
      if (error) {
        const traducido = traducirErrorPuntos(error)
        return fallo(traducido.mensaje, traducido.estado)
      }
      await cerrarClub()
      return respuesta({ ok: true })
    }
    if (accion === 'perfil') {
      const nombre = nombreSocio(body.nombre)
      if (!nombre) return fallo('Ingresá tu nombre, de 2 a 60 caracteres.')
      const { error } = await db.from('puntos_cuentas').update({ nombre, actualizado_en: new Date().toISOString() })
        .eq('telefono', telefono).select('telefono').single()
      if (error) throw error
      return respuesta({ nombre })
    }
    const elegir = accion === 'objetivo'
    if (!elegir && accion !== 'consultar' && !esPoll) return fallo('Acción desconocida.')
    if (elegir && body.premio !== null &&
        (typeof body.premio !== 'string' || !body.premio.trim() || body.premio.length > 160)) return fallo('Premio inválido.')

    const [movimientos, saldo, perfil, regla] = await Promise.all([
      accion === 'compra' ? { data:[],error:null } : db.from('puntos_movimientos').select('concepto, puntos, creado_en')
        .eq('telefono', telefono).order('creado_en', { ascending: false }).limit(20),
      db.rpc('saldo_puntos', { p_telefono: telefono }),
      db.rpc('club_perfil', { tel: telefono, elegir, premio: elegir ? body.premio : null }),
      obtenerConfigPuntos(),
    ])
    if (elegir && (perfil.error?.message === 'OBJETIVO' || (!perfil.error && !perfil.data))) {
      return fallo('Ese objetivo ya no está disponible. Actualizá la tienda.', 409)
    }
    if (movimientos.error || saldo.error || perfil.error || saldo.data == null || !Number.isSafeInteger(Number(saldo.data))) {
      throw new Error('Cuenta no disponible')
    }
    return respuesta({
      regla,
      cuenta: {
        telefono, nombre: socio.nombre, desde: socio.creado_en, saldo: Number(saldo.data),
        club: perfil.data ? {
          ...perfil.data,
          niveles: perfil.data.niveles ?? inicial().niveles,
          opciones: perfil.data.opciones ?? {},
          premios: perfil.data.premios ?? {},
          misiones: perfil.data.misiones ?? [],
          avisos: perfil.data.avisos ?? [],
          cadaPesos: regla.cadaPesos,
        } : null,
        movimientos: movimientos.data.map(m => ({ concepto: m.concepto, puntos: m.puntos, fecha: m.creado_en })),
      },
    })
  } catch {
    console.error('[Chefsitos] No se pudo completar la operación de cuenta')
    return fallo('No pudimos conectar con Chefsitos. Volvé a intentar en unos minutos.', 503)
  }
}
