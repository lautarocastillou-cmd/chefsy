// Sólo contadores por minuto. Nunca guardar parámetros, cuerpos, cabeceras ni identificadores.
type Conteo = { solicitudes: number; errores: number; bytes: number; sinTamano: number }
const vacio = (): Conteo => ({ solicitudes: 0, errores: 0, bytes: 0, sinTamano: 0 })
const grupos = new Set(['pedidos', 'cadetes', 'cadetes_pagos_extras', 'turnos', 'configuracion_operativa',
  'productos', 'carta_eventos', 'usuarios', 'puntos_solicitudes_pin', 'puntos_movimientos', 'premios'])

function grupoDe(url: string) {
  const ruta = new URL(url).pathname
  if (ruta.startsWith('/storage/v1/object/public/images/carta_')) return 'Láminas de la carta'
  if (ruta.startsWith('/storage/')) return 'Otros archivos'
  if (ruta === '/rest/v1/rpc/agregar_tramo_cadete') return 'Historial GPS'
  if (ruta.startsWith('/rest/v1/rpc/')) return 'Otras funciones SQL'
  const nombre = ruta.slice('/rest/v1/'.length)
  return ruta.startsWith('/rest/v1/') && grupos.has(nombre) ? nombre : 'Otros'
}

export function crearMonitor(ahora = Date.now) {
  const inicio = ahora()
  const minutos = new Map<number, Map<string, Conteo>>()
  function ventana() {
    const minuto = Math.floor(ahora() / 60000)
    for (const m of minutos.keys()) if (m <= minuto - 15) minutos.delete(m)
    return minuto
  }
  function registrar(url: string, res?: Response) {
    const m = ventana()
    const grupo = grupoDe(url)
    const cubo = minutos.get(m) ?? new Map<string, Conteo>()
    minutos.set(m, cubo)
    const c = cubo.get(grupo) ?? vacio()
    cubo.set(grupo, c)
    c.solicitudes++
    if (!res || res.status >= 400) c.errores++
    const n = res?.headers.get('content-length')
    if (n && Number.isSafeInteger(Number(n)) && Number(n) >= 0) c.bytes += Number(n)
    else if (res?.body) c.sinTamano++
  }
  function resumen() {
    const minuto = ventana()
    const totales = new Map<string, Conteo>()
    for (const cubo of minutos.values()) {
      for (const [grupo, c] of cubo) {
        const suma = totales.get(grupo) ?? vacio()
        suma.solicitudes += c.solicitudes
        suma.errores += c.errores
        suma.bytes += c.bytes
        suma.sinTamano += c.sinTamano
        totales.set(grupo, suma)
      }
    }
    const filas = Array.from(totales, ([grupo, c]) => ({ grupo, ...c }))
      .sort((a, b) => b.solicitudes - a.solicitudes)
    return { desde: Math.max(inicio, (minuto - 14) * 60000), hasta: ahora(), filas }
  }
  return { registrar, resumen }
}

type Proceso = typeof globalThis & {
  chefsyConsumo?: ReturnType<typeof crearMonitor>
  chefsyRealtime?: ReturnType<typeof crearContadorRealtime>
}
const proceso = globalThis as Proceso
const monitor = proceso.chefsyConsumo ??= crearMonitor()
export const resumenConsumo = monitor.resumen

// ── Avisos por Realtime ──────────────────────────────────────────────────────
// Supabase cobra un mensaje por cada aviso enviado más uno por cada pantalla que
// lo reciba. El servidor no sabe cuántas hay escuchando: se estima con tres,
// generoso para un local con pocas motos en calle y una o dos cajas abiertas.
// El límite cuenta avisos, no bytes, y se mide por instancia: Vercel puede
// repartir los envíos entre varias. Cada una frena su parte y la Usage de
// Supabase sigue siendo la cifra que manda.
const OYENTES_POR_AVISO = 3
const CUOTA_MENSUAL = 2_000_000
// Se deja de avisar antes de llegar al tope para que no se corte el servicio.
const UMBRAL_AVISOS = Math.floor(CUOTA_MENSUAL * 0.7 / OYENTES_POR_AVISO)
const DIAS_VENTANA = 30

export function crearContadorRealtime(ahora = Date.now) {
  const dias = new Map<number, number>()
  function ventana() {
    const dia = Math.floor(ahora() / 86_400_000)
    for (const d of dias.keys()) if (d <= dia - DIAS_VENTANA) dias.delete(d)
    return dia
  }
  function emitidos() {
    const dia = ventana()
    let total = 0
    for (const n of dias.values()) total += n
    return { dia, total }
  }
  return {
    /** Falso cuando ya se emitió de más este mes: conviene volver al reloj de respaldo. */
    disponible: () => emitidos().total < UMBRAL_AVISOS,
    /**
     * Cuenta los avisos antes de enviarlos. Se cobra uno por canal publicado, y
     * una sola llamada puede publicar en varios. Si después falla la red, ya
     * quedó contado: se prefiere frenarse un poco antes antes que pasarse.
     */
    async emitir(enviar: () => Promise<void>, canales = 1) {
      const { dia, total } = emitidos()
      if (total + canales > UMBRAL_AVISOS) return false
      dias.set(dia, (dias.get(dia) ?? 0) + canales)
      await ejecutarMedido(enviar)
      return true
    },
    resumen() {
      const { total } = emitidos()
      return {
        avisos: total,
        mensajesEstimados: total * OYENTES_POR_AVISO,
        cuotaMensual: CUOTA_MENSUAL,
        umbralAvisos: UMBRAL_AVISOS,
      }
    },
  }
}

// La señal es una optimización, nunca una garantía: un fallo acá no puede
// interrumpir la posición que la disparó.
async function ejecutarMedido(enviar: () => Promise<void>) {
  try {
    await enviar()
  } catch (error) {
    console.warn('[Realtime] No se pudo emitir la señal:', error)
  }
}

const realtime = proceso.chefsyRealtime ??= crearContadorRealtime()
export const realtimeDisponible = () => realtime.disponible()
export const emitirContado = (enviar: () => Promise<void>, canales = 1) => realtime.emitir(enviar, canales)
export const resumenRealtime = () => realtime.resumen()

export const fetchMedido: typeof fetch = async (input, init) => {
  let res: Response | undefined
  try {
    res = await fetch(input, init)
    return res
  } finally {
    // Un fallo de instrumentación nunca debe interrumpir un pedido.
    try {
      monitor.registrar(typeof input === 'string' ? input : 'url' in input ? input.url : input.href, res)
    } catch { /* sin reintentos ni registros adicionales */ }
  }
}
