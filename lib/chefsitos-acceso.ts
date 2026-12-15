import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'
import { cookies } from 'next/headers'
import { obtenerEstadoHorarioLocal } from '@/lib/tiempo'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { nombresPorTelefono } from '@/lib/motor-clientes'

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

/** La sesión vence tras siete días sin actividad y, como máximo, a los 90 días. */
const DIAS_SESION_CLUB = 7
const DIAS_MAXIMOS_SESION_CLUB = 90
const SEGUNDOS_DIA = 86400

async function firmarClub(telefono: string, version: string, inicioSesion = Math.floor(Date.now() / 1000)) {
  return await new SignJWT({ version, inicioSesion }).setSubject(telefono)
    .setProtectedHeader({ alg: 'HS256' }).setAudience(audiencia)
    .setIssuedAt().setExpirationTime(`${DIAS_SESION_CLUB}d`).sign(clave())
}

export async function iniciarClub(telefono: string, version: string) {
  const token = await firmarClub(telefono, version)
  const jar = await cookies()
  jar.set(sesion, token, { ...opciones, maxAge: DIAS_SESION_CLUB * SEGUNDOS_DIA })
  jar.set(solicitud, '', { ...opciones, maxAge: 0 })
}

/**
 * Renueva la cookie cuando el socio sigue usando el club.
 *
 * Sin esto la sesion vence a los siete dias del ingreso, por mas que el
 * cliente entre todos los días. La fecha de inicio original se conserva
 * para aplicar también el límite absoluto de 90 días.
 */
export async function renovarClub(telefono: string, version: string, inicioSesion: number) {
  const token = await firmarClub(telefono, version, inicioSesion)
  const jar = await cookies()
  const restante = inicioSesion + DIAS_MAXIMOS_SESION_CLUB * SEGUNDOS_DIA - Math.floor(Date.now() / 1000)
  jar.set(sesion, token, { ...opciones, maxAge: Math.min(DIAS_SESION_CLUB * SEGUNDOS_DIA, restante) })
}

async function expirarSesionClub() {
  const jar = await cookies()
  jar.set(sesion, '', { ...opciones, maxAge: 0 })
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
  // Con la solicitud pendiente, el cliente puede incluir en su mensaje de
  // WhatsApp el enlace para que el local la autorice con sesión de admin.
  if (data?.codigo && data?.telefono && data.estado === 'pendiente') {
    try { data.enlaceAutorizacion = enlaceAutorizacion(data.codigo, data.telefono) } catch { /* sin enlace: sigue el código de 6 dígitos */ }
  }
  return data
}

export function resumenCodigo(referencia: string, codigo: string) {
  return createHmac('sha256', clave()).update('whatsapp:' + referencia + ':' + codigo).digest('hex')
}

function origenChefsitos() {
  const origen = new URL(process.env.CHEFSITOS_URL || 'https://chefsy.xyz')
  if (origen.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(origen.hostname)) throw new Error('URL inválida')
  return origen
}

/**
 * Firma del enlace de autorización que el cliente incluye en su mensaje de
 * WhatsApp. Es determinista por solicitud (referencia + teléfono): no se
 * guarda en la base y no se puede fabricar para otra solicitud sin el
 * secreto del servidor. El vencimiento real lo impone la base: la solicitud
 * solo se puede autorizar mientras siga pendiente y dentro de las 24 h.
 * La firma sola no autoriza nada: hace falta la sesión de administrador.
 */
export function firmaAutorizacion(referencia: string, telefono: string) {
  return createHmac('sha256', clave()).update('autorizar:' + referencia + ':' + telefono).digest('hex')
}

export function autorizacionValida(referencia: unknown, telefono: unknown, token: unknown): boolean {
  if (typeof referencia !== 'string' || typeof telefono !== 'string' || typeof token !== 'string') return false
  if (!/^[a-f0-9]{64}$/.test(token)) return false
  const esperada = Buffer.from(firmaAutorizacion(referencia, telefono), 'hex')
  const recibida = Buffer.from(token, 'hex')
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida)
}

/** Enlace absoluto (para el chat) que lleva al local a autorizar la solicitud. */
export function enlaceAutorizacion(referencia: string, telefono: string): string {
  return origenChefsitos().origin + '/chefsitos/autorizar?r=' + encodeURIComponent(referencia) +
    '&tel=' + encodeURIComponent(telefono) + '&t=' + firmaAutorizacion(referencia, telefono)
}

/**
 * Autoriza la solicitud sin código de 6 dígitos. Solo debe llamarse con la
 * sesión de administrador ya verificada por el endpoint que lo invoca.
 */
export async function autorizarSolicitudAdmin(telefono: string, referencia: string, actor: string): Promise<boolean> {
  const { data, error } = await obtenerSupabaseAdmin().rpc('club_autorizar_solicitud', { tel: telefono, referencia, actor })
  if (error) throw error
  return data === true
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
  if (data !== true) return null
  const mensaje = enlace
    ? '¡Gracias por tu pedido! Completá tu registro en Chefsitos desde este enlace personal de un solo uso. Vence en 10 minutos. No lo compartas.\n' +
      origenChefsitos().origin + '/chefsitos#alta=' + referencia + '.' + codigo
    : 'Chefsitos · Tu código es ' + codigo + '. Vence en 10 minutos. Ingresalo solo en Chefsy. Nunca lo compartas. Si no lo pediste, ignorá este mensaje.'
  // Registro para el panel de mensajes: best-effort, nunca corta la respuesta.
  try {
    const { error: registro } = await db.from('mensajes_bot').insert({
      telefono: tel, referencia, texto: mensaje,
      origen: actor === 'Bot del local' ? 'bot' : 'admin', actor,
    })
    if (registro) console.error('[Chefsitos] No se registró el mensaje', registro.code)
  } catch { /* sin registro: el mensaje igual se devuelve */ }
  return mensaje
}

/**
 * Nombre con el que el local ya conoce a cada número: el del pedido más
 * reciente (así se arma /clientes) o el de su cuenta de cliente. Sirve para
 * que al verificar un WhatsApp se vea si quien se registra ya es cliente.
 * Nunca lanza: si la búsqueda falla, la solicitud se muestra sin nombre.
 */
export async function nombresDeClientes(telefonos: string[]): Promise<Map<string, string>> {
  const buscados = [...new Set(telefonos.filter(Boolean))]
  const encontrados = new Map<string, string>()
  if (!buscados.length) return encontrados
  const db = obtenerSupabaseAdmin()
  try {
    const tamano = 1000
    for (let desde = 0; desde < tamano * 10 && encontrados.size < buscados.length; desde += tamano) {
      const { data, error } = await db.from('pedidos')
        .select('cliente, telefono')
        .not('es_prueba', 'is', true)
        .or('turno_tipo.is.null,turno_tipo.neq.prueba')
        .order('created_at', { ascending: false })
        .range(desde, desde + tamano - 1)
      if (error) throw error
      if (!data?.length) break
      const faltantes = buscados.filter(t => !encontrados.has(t))
      for (const [tel, nombre] of nombresPorTelefono(
        data.map(p => ({ nombre: p.cliente, telefono: p.telefono })), faltantes)) {
        encontrados.set(tel, nombre)
      }
      if (data.length < tamano) break
    }
  } catch { /* sin pedidos: se sigue con las cuentas de clientes */ }
  if (encontrados.size < buscados.length) {
    try {
      const { data, error } = await db.from('clientes')
        .select('nombre, telefono')
        .order('created_at', { ascending: false })
      if (!error && data) {
        const faltantes = buscados.filter(t => !encontrados.has(t))
        for (const [tel, nombre] of nombresPorTelefono(data, faltantes)) encontrados.set(tel, nombre)
      }
    } catch { /* opcional: sin nombre, la pantalla muestra solo el número */ }
  }
  return encontrados
}

export async function socioActual() {
  const token = (await cookies()).get(sesion)?.value
  if (!token) return null
  const jwt = await jwtVerify(token, clave(), { audience: audiencia, algorithms: ['HS256'] }).catch(() => null)
  if (!jwt) {
    await expirarSesionClub()
    return null
  }
  const telefono = jwt?.payload.sub
  const version = jwt?.payload.version
  // Los tokens anteriores al límite absoluto usan su emisión más reciente
  // como inicio, así se mantienen compatibles durante la actualización.
  const inicioSesion = jwt.payload.inicioSesion ?? jwt.payload.iat
  if (!telefono || !/^\d{10}$/.test(telefono) || typeof version !== 'string' ||
      typeof inicioSesion !== 'number' || !Number.isSafeInteger(inicioSesion)) {
    await expirarSesionClub()
    return null
  }
  if (Math.floor(Date.now() / 1000) >= inicioSesion + DIAS_MAXIMOS_SESION_CLUB * SEGUNDOS_DIA) {
    await expirarSesionClub()
    return null
  }
  // El filtro por version_pin es lo que invalida la sesion cuando el PIN
  // cambia: si no coincide, no hay fila y el socio no existe.
  const { data, error } = await obtenerSupabaseAdmin().from('puntos_cuentas')
    .select('telefono, nombre, creado_en').eq('telefono', telefono).eq('version_pin', version).maybeSingle()
  if (error) throw error
  if (!data) return null
  await renovarClub(telefono, version, inicioSesion)
  return { ...data, version, inicioSesion }
}

export async function localAbiertoParaCanjes() {
  const { data, error } = await obtenerSupabaseAdmin().from('turnos')
    .select('activo, tipo_turno').eq('id', 1).single()
  if (error || !data) throw new Error('No se pudo consultar el turno')
  return data.tipo_turno !== 'prueba' && obtenerEstadoHorarioLocal(data.activo).abierto
}
