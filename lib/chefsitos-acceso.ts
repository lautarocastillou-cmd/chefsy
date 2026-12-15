import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'
import { cookies } from 'next/headers'
import { obtenerEstadoHorarioLocal } from '@/lib/tiempo'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'

export async function chefsitosHabilitadoParaSesion() {
  return (await obtenerSesion())?.rol === 'admin'
}

const sesion = 'chefsy-club'
const solicitud = 'chefsy-alta-club'
const audiencia = 'chefsy:chefsitos'
const opciones = {
  path: '/api/puntos', httpOnly: true, sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
}

function clave() {
  const secreto = process.env.CHEFSY_JWT_SECRET
  if (!secreto) throw new Error('Falta configurar la sesión')
  return new TextEncoder().encode(secreto + ':chefsitos')
}

/** La sesion del club dura siete dias desde el ultimo uso. */
const DIAS_SESION_CLUB = 7

async function firmarClub(telefono: string, version: string) {
  return await new SignJWT({ version }).setSubject(telefono)
    .setProtectedHeader({ alg: 'HS256' }).setAudience(audiencia)
    .setIssuedAt().setExpirationTime(`${DIAS_SESION_CLUB}d`).sign(clave())
}

export async function iniciarClub(telefono: string, version: string) {
  const token = await firmarClub(telefono, version)
  const jar = await cookies()
  jar.set(sesion, token, { ...opciones, maxAge: DIAS_SESION_CLUB * 86400 })
  jar.set(solicitud, '', { ...opciones, maxAge: 0 })
}

/**
 * Renueva la cookie cuando el socio sigue usando el club.
 *
 * Sin esto la sesion vence a los siete dias del ingreso, por mas que el
 * cliente entre todos los dias: el token lleva una expiracion fija y
 * nadie lo reemitia. Con la renovacion, los siete dias se cuentan desde
 * el ultimo uso.
 */
export async function renovarClub(telefono: string, version: string) {
  const token = await firmarClub(telefono, version)
  const jar = await cookies()
  jar.set(sesion, token, { ...opciones, maxAge: DIAS_SESION_CLUB * 86400 })
}

export async function cerrarClub() {
  const jar = await cookies()
  for (const nombre of [sesion, solicitud]) jar.set(nombre, '', { ...opciones, maxAge: 0 })
}

export function nuevoNavegador() {
  const secreto = randomBytes(32).toString('hex')
  return { secreto, huella: createHash('sha256').update(secreto).digest('hex') }
}

export async function recordarSolicitud(secreto: string) {
  const jar = await cookies()
  jar.set(solicitud, secreto, { ...opciones, maxAge: secreto ? 86400 : 0 })
}

export async function huellaSolicitud() {
  const valor = (await cookies()).get(solicitud)?.value
  return valor && /^[a-f0-9]{64}$/.test(valor) ? createHash('sha256').update(valor).digest('hex') : null
}

export async function leerSolicitud() {
  const huella = await huellaSolicitud()
  if (!huella) return null
  const { data, error } = await obtenerSupabaseAdmin().rpc('club_estado_verificacion', { huella })
  if (error) throw error
  return data
}

export function resumenCodigo(referencia: string, codigo: string) {
  return createHmac('sha256', clave()).update('whatsapp:' + referencia + ':' + codigo).digest('hex')
}

export async function emitirCodigo(tel: string, referencia: string, actor: string) {
  const db = obtenerSupabaseAdmin()
  const {data: fila, error: lectura} = await db.from('puntos_solicitudes_pin').select('pedido_id')
    .eq('codigo',referencia).eq('telefono',tel).eq('estado','pendiente').maybeSingle()
  if (lectura) throw lectura
  if (!fila) return null
  const enlace = !!fila.pedido_id
  const codigo = enlace ? randomBytes(32).toString('hex') : randomInt(1000000).toString().padStart(6, '0')
  const { data, error } = await obtenerSupabaseAdmin().rpc('club_emitir_codigo', {
    tel, referencia, actor, resumen: resumenCodigo(referencia, codigo),
  })
  if (error) throw error
  if (data === true && enlace) {
    const origen = new URL(process.env.CHEFSITOS_URL || 'https://chefsy.xyz')
    if (origen.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(origen.hostname)) throw new Error('URL inválida')
    return '¡Gracias por tu pedido! Completá tu registro en Chefsitos desde este enlace personal de un solo uso. Vence en 10 minutos. No lo compartas.\n' +
      origen.origin + '/chefsitos#alta=' + referencia + '.' + codigo
  }
  return data === true ? 'Chefsitos · Tu código es ' + codigo + '. Vence en 10 minutos. Ingresalo solo en Chefsy. Nunca lo compartas. Si no lo pediste, ignorá este mensaje.' : null
}

export async function socioActual() {
  const token = (await cookies()).get(sesion)?.value
  if (!token) return null
  const jwt = await jwtVerify(token, clave(), { audience: audiencia, algorithms: ['HS256'] }).catch(() => null)
  const telefono = jwt?.payload.sub
  const version = jwt?.payload.version
  if (!telefono || !/^\d{10}$/.test(telefono) || typeof version !== 'string') return null
  // El filtro por version_pin es lo que invalida la sesion cuando el PIN
  // cambia: si no coincide, no hay fila y el socio no existe.
  const { data, error } = await obtenerSupabaseAdmin().from('puntos_cuentas')
    .select('telefono, nombre, creado_en').eq('telefono', telefono).eq('version_pin', version).maybeSingle()
  if (error) throw error
  if (!data) return null
  return { ...data, version }
}

export async function localAbiertoParaCanjes() {
  const { data, error } = await obtenerSupabaseAdmin().from('turnos')
    .select('activo, tipo_turno').eq('id', 1).single()
  if (error || !data) throw new Error('No se pudo consultar el turno')
  return data.tipo_turno !== 'prueba' && obtenerEstadoHorarioLocal(data.activo).abierto
}
