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

export async function recordarSolicitud(id: string) {
  const jar = await cookies()
  jar.set(solicitud, id, { ...opciones, maxAge: 86400 })
}

export async function leerSolicitud() {
  const id = (await cookies()).get(solicitud)?.value
  if (!id || !/^[a-f0-9-]{36}$/i.test(id)) return null
  const { data, error } = await obtenerSupabaseAdmin().from('puntos_solicitudes_pin')
    .select('estado, codigo, telefono, creado_en').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data || Date.parse(data.creado_en) <= Date.now() - 86400000) return null
  return data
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
