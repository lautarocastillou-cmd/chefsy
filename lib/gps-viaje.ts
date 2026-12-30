
import type { SupabaseClient } from '@supabase/supabase-js'
import { guardarEnCache, obtenerDeCache, leerConCache } from './cache-servidor'
import { intervaloViaje } from './consumo'
import { modoPresupuesto } from './monitor-consumo'
import { emitirSenal } from './realtime-senal'
import {
  canalActualFlota,
  canalActualPedido,
  canalesFlota as canalesFlotaConSecreto,
  canalesPedido,
} from './canales-vivo'

type Viaje = { id:string; cadete_id:string; coordenadas:{latitud:number;longitud:number}|null }
type Muestra = { latitud:number; longitud:number; t:number }

/** Lo que viaja por el canal en vivo: la posición y nada que identifique a personas. */
export type PuntoEnVivo = {
  latitud:number
  longitud:number
  /** Marca de tiempo del servidor, en milisegundos. Ordena las muestras del lado del cliente. */
  t:number
  rumbo:number|null
  velocidad:number|null
  precision:number|null
  cadete_id:string
  /** Cadencia vigente del GPS (sigue el presupuesto): la pantalla juzga la salud del flujo contra este valor. */
  intervalo:number
}

// ── Canales con secreto ──────────────────────────────────────────────────────
// Un broadcast llega a cualquiera que conozca el nombre del canal, y los
// canales privados de Supabase exigen una sesión propia de Supabase (acá la
// sesión es del panel). Para publicar coordenadas hace falta entonces un nombre
// que no se pueda adivinar: el del pedido ya es un UUID, pero la flota no.
//
//   chefsy-vivo-<hash(día, secreto, dominio:clave)> con dominios separados:
//   "pedido" para el seguimiento público y "flota-admin"/"v1" para la torre.
//
// Solo lo recibe quien se lo entrega una API: la de rastreo, con el id del
// pedido, o la de la torre, con sesión de administrador. En el enlace público
// del cliente la misma posición ya era visible para quien tiene ese id, así
// que no se expone nada nuevo; lo que cambia es que ya no hace falta volver a
// pedirla. Sin secreto configurado no se publica ninguna coordenada y los
// mapas siguen por su reloj de respaldo.
// La clave es CANAL_VIVO_SECRETO y no tiene respaldo a propósito: derivar el
// nombre de la service_role ataría los canales a la clave maestra de la base.
// Si falta, no hay canal en vivo y los mapas siguen por su reloj de respaldo.
const SECRETO = process.env.CANAL_VIVO_SECRETO || ''
if (process.env.NODE_ENV === 'production' && !SECRETO) {
  console.warn('[GPS] CANAL_VIVO_SECRETO no está definida: la posición en vivo no se publica y los mapas usan el reloj de respaldo.')
}

/**
 * Canales públicos de un pedido (hoy y mañana) para que la pantalla se
 * suscriba a ambos y sobreviva a la rotación diaria. La publicación, en
 * cambio, va sólo al vigente: ver avisarGps.
 */
export function canalesVivo(clave: string, ahora = Date.now()) {
  return canalesPedido(clave, SECRETO, ahora)
}

/** Canal vigente hoy de un pedido: el único en el que se publica. Se manda explícito para juzgar su salud sin depender del orden de la lista. */
export function canalVivoVigente(clave: string, ahora = Date.now()) {
  return canalActualPedido(clave, SECRETO, ahora)
}

/** Canales de la flota entera (hoy y mañana). Sólo se entregan a administradores con sesión. */
export const canalesFlota = (ahora = Date.now()) => canalesFlotaConSecreto(SECRETO, ahora)

export async function prepararGps(db:SupabaseClient,id:string,lat:number,lng:number) {
  const clave='gps:viajes:'+id
  const viajes = await leerConCache<Viaje[] | null>(clave, 15, async () => {
    const {data,error}=await db.from('pedidos').select('id,cadete_id,coordenadas')
      .eq('estado','en_camino').eq('archivado',false).eq('tipoEntrega','delivery')
      .ilike('cadete_id',id)
    if(error || !data) return null
    return data.filter(v=>v.cadete_id.toLowerCase()===id)
  }, valor => valor !== null)
  if (!viajes) return {intervaloMs:5000, viajes:[]}
  const base = intervaloViaje(lat, lng, viajes.map((v) => v.coordenadas))
  // Degradación por presupuesto GPS: en ahorro/emergencia el cadete mismo
  // espacía sus envíos en la próxima respuesta, sin tocar la app.
  const modo = modoPresupuesto('gps')
  const intervaloMs =
    modo === 'ahorro' ? Math.max(base, 8000) : modo === 'emergencia' || modo === 'limite' ? Math.max(base, 15000) : base
  return { intervaloMs, viajes }
}

// ── ¿Hay alguien mirando? ─────────────────────────────────────────────────────
// Supabase cobra un mensaje por cada aviso enviado, lo reciba o no una pantalla.
// Si el cliente ya cerró el seguimiento y no hay ningún panel de cadetería
// abierto, publicar es tirar cuota: la moto sigue emitiendo igual mientras viaja.
// Las pantallas avisan que están escuchando (al suscribirse y cada minuto, o
// con cada consulta de la torre). Si en esta instancia pasan dos minutos sin
// ningún aviso, se deja de publicar y la posición sólo se guarda en la base, que
// es lo que leen los relojes de respaldo.
//
// Se mira el conjunto y no cada pedido a propósito. El registro vive en la
// memoria de cada instancia y Vercel puede recibir el aviso de una pantalla en
// una instancia distinta de la que recibe el GPS del cadete. Frenar un pedido
// concreto por "no lo está mirando nadie" dejaría mudo a un cliente que sí está
// mirando. Con el conjunto, el peor caso es publicar de más un rato, que es
// exactamente lo que pasaba antes.
const VIDA_OYENTE_MS = 120_000
let ultimoAvisoOyente = 0

/** Una pantalla avisa que está escuchando. */
export function registrarOyente(_clave: string, ahora = Date.now()) {
  ultimoAvisoOyente = ahora
}

const alguienEscucha = (ahora: number) => ultimoAvisoOyente === 0 || ahora - ultimoAvisoOyente < VIDA_OYENTE_MS

export function recienteGps(id:string) {
  return obtenerDeCache<Muestra>('gps:punto:'+id)
}

/**
 * Publica una posición en vivo. Devuelve true si salió el aviso.
 *
 * Una sola publicación por muestra, en un canal por cada pedido del cadete más
 * el canal de la flota. Todos con nombre no adivinable:
 *   - canal del pedido: lo dibuja el mapa del cliente apenas llega, sin volver a
 *     consultar nada. El nombre se le entrega a esa pantalla junto con los
 *     datos del pedido (ver /api/public/rastreo).
 *   - canal de la flota: lo dibuja la torre de control, que escucha un solo
 *     canal para todas las motos en lugar de uno por cadete.
 *
 * La pantalla que no está escuchando (o que se quedó sin cuota de mensajes)
 * sigue por su reloj de respaldo, que lee la última posición guardada.
 */
export async function avisarGps(
  id:string, lat:number, lng:number, plan:Awaited<ReturnType<typeof prepararGps>>,
  extra:{rumbo?:number|null; velocidad?:number|null; precision?:number|null} = {},
) {
  // Una invalidación puede ocurrir mientras se lee el plan, se guarda el
  // cadete o se espera presupuesto. Comparar la referencia no consulta la DB.
  const vigente = () => obtenerDeCache<Viaje[]>('gps:viajes:'+id) === plan.viajes
  if(!plan.viajes.length || !vigente()) return false
  const t=Date.now()
  const anterior=recienteGps(id)
  if(anterior && t-anterior.t<plan.intervaloMs-150) return false
  // La vigencia de la muestra sigue al intervalo vigente: con cadencia de
  // ahorro/emergencia (8/15 s) una vida de 7 s dejaba publicar antes de tiempo.
  guardarEnCache('gps:punto:'+id,{latitud:lat,longitud:lng,t},Math.min(60,Math.max(7,Math.ceil(plan.intervaloMs/1000)+5)))
  // Sin nadie mirando no se publica. En cuanto una pantalla avisa que escucha,
  // el siguiente punto vuelve a salir en vivo.
  if(!alguienEscucha(t)) return false
  const punto:PuntoEnVivo = {
    latitud:lat, longitud:lng, t, cadete_id:id,
    rumbo:finito(extra.rumbo), velocidad:finito(extra.velocidad), precision:finito(extra.precision),
    intervalo:plan.intervaloMs,
  }
  // Sólo el canal vigente de hoy: las pantallas escuchan hoy y mañana, pero
  // publicar en ambos duplicaba cada punto y cada recepción.
  const canales = [
    ...plan.viajes.map((v) => canalActualPedido(v.id, SECRETO, t)),
    canalActualFlota(SECRETO, t),
  ].filter((n): n is string => n !== null)
  if (!canales.length) return false
  const resultado = await emitirSenal(canales[0], 'posicion', { ...punto }, canales.slice(1), 'gps', vigente)
  return resultado.publicado
}

const finito=(v:number|null|undefined)=>typeof v==='number'&&Number.isFinite(v)?v:null

// La lista en memoria solo decide a quién avisar. Validar la asignación
// vigente antes de entregar un punto, incluso si el emisor sigue conectado.
export async function leerGps(db:SupabaseClient,pedido:string) {
  const {data}=await db.from('pedidos').select('cadete_id')
    .eq('id',pedido).eq('estado','en_camino').eq('archivado',false).eq('tipoEntrega','delivery').maybeSingle()
  if(!data?.cadete_id) return null
  const id=String(data.cadete_id).trim().toLowerCase()
  const punto=recienteGps(id)
  if(punto) return { ...punto, cadete_id:data.cadete_id }
  const {data:fila}=await db.from('cadetes').select('lat,lng,updated_at')
    .eq('id',id).eq('gps_activo',true).maybeSingle()
  if(fila?.lat==null||fila.lng==null) return null
  return {latitud:Number(fila.lat),longitud:Number(fila.lng),t:Date.parse(fila.updated_at),cadete_id:data.cadete_id}
}
