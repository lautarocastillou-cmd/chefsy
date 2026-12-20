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

// ── Avisos por Realtime: presupuesto global por bloques ─────────────────────
// Supabase cobra un mensaje por envío y uno por pantalla que lo recibe. El
// servidor no sabe cuántas hay escuchando: se estima con tres por tema
// publicado. El contador local por instancia no alcanza como límite global
// (Vercel reparte instancias y cada una reinicia su memoria), así que cada
// instancia reserva bloques de presupuesto compartido contra Supabase (RPC
// reservar_presupuesto_realtime) y descuenta de su saldo local en memoria,
// sin una consulta a la base por punto GPS.
//
// Categorías separadas para que el tracking nunca consuma lo reservado a
// pedidos/cocina/caja. El total reservable (1,4 M) deja 600 mil de margen
// dentro de la cuota de 2 M del plan gratuito. Si la reserva global falla
// (p. ej. migración todavía no aplicada), se sigue con el tope local por
// categoría y se marca respaldoLocal para verlo en el panel.

export type CategoriaPresupuesto = 'gps' | 'operaciones' | 'otros'
/** descontado: se cobró presupuesto. publicado: el endpoint aceptó el envío. */
export type ResultadoEmision = { descontado: boolean; publicado: boolean }
export type ReservadorGlobal = (categoria: CategoriaPresupuesto, unidades: number) => Promise<number>
export type ModoPresupuesto = 'normal' | 'preventivo' | 'ahorro' | 'emergencia' | 'limite'

const PRESUPUESTOS: Record<CategoriaPresupuesto, number> = {
  gps: 800_000,
  operaciones: 400_000,
  otros: 200_000,
}
const CUOTA_MENSUAL = 2_000_000
const MENSAJES_POR_TEMA = 3
const TAM_BLOQUE = 1000

export function crearContadorRealtime(reservarGlobalCtor?: ReservadorGlobal) {
  type EstadoCategoria = { saldo: number; reservado: number; usado: number }
  const categorias: Record<CategoriaPresupuesto, EstadoCategoria> = {
    gps: { saldo: 0, reservado: 0, usado: 0 },
    operaciones: { saldo: 0, reservado: 0, usado: 0 },
    otros: { saldo: 0, reservado: 0, usado: 0 },
  }
  let exitosas = 0
  let fallidas = 0
  let evitadas = 0
  let respaldoLocal = false
  let cola: Promise<void> = Promise.resolve()

  function conCola<T>(fn: () => Promise<T>): Promise<T> {
    const run = cola.then(fn, fn)
    cola = run.then(() => undefined, () => undefined)
    return run
  }
  function modoDe(categoria: CategoriaPresupuesto): ModoPresupuesto {
    const { reservado } = categorias[categoria]
    const presupuesto = PRESUPUESTOS[categoria]
    if (reservado >= presupuesto) return 'limite'
    const pct = reservado / presupuesto
    if (pct >= 0.9) return 'emergencia'
    if (pct >= 0.75) return 'ahorro'
    if (pct >= 0.6) return 'preventivo'
    return 'normal'
  }
  async function reservarBloque(
    categoria: CategoriaPresupuesto,
    minimo: number,
    reservarGlobal?: ReservadorGlobal,
  ) {
    const estado = categorias[categoria]
    const bloque = Math.max(TAM_BLOQUE, minimo)
    let otorgado = 0
    let falloReserva = false
    const reservar = reservarGlobal ?? reservarGlobalCtor
    if (reservar) {
      try {
        otorgado = await reservar(categoria, bloque)
      } catch {
        falloReserva = true
      }
    }
    if (!reservar || falloReserva) {
      if (!respaldoLocal) {
        respaldoLocal = true
        console.warn('[Realtime] Reserva global no disponible: se usa el tope local por instancia.')
      }
      otorgado = Math.min(bloque, Math.max(0, PRESUPUESTOS[categoria] - estado.reservado))
    }
    estado.saldo += otorgado
    estado.reservado += otorgado
    return otorgado
  }

  return {
    modo: modoDe,
    disponible: (categoria: CategoriaPresupuesto = 'gps') =>
      categorias[categoria].reservado < PRESUPUESTOS[categoria],
    /**
     * Descuenta presupuesto antes de enviar: si la red falla igual quedó
     * descontado (conservador), pero el campo publicado distingue ese caso.
     */
    async emitir(
      enviar: () => Promise<void>,
      canales = 1,
      categoria: CategoriaPresupuesto = 'otros',
      reservarGlobal?: ReservadorGlobal,
    ): Promise<ResultadoEmision> {
      const unidades = Math.max(1, canales) * MENSAJES_POR_TEMA
      const estado = categorias[categoria]
      if (estado.saldo < unidades) {
        await conCola(async () => {
          if (estado.saldo < unidades) await reservarBloque(categoria, unidades, reservarGlobal)
        })
      }
      if (estado.saldo < unidades) {
        evitadas++
        return { descontado: false, publicado: false }
      }
      estado.saldo -= unidades
      estado.usado += unidades
      try {
        await enviar()
        exitosas++
        return { descontado: true, publicado: true }
      } catch (error) {
        fallidas++
        console.warn('[Realtime] No se pudo emitir la señal:', error)
        return { descontado: true, publicado: false }
      }
    },
    resumen() {
      const detalle = (categoria: CategoriaPresupuesto) => {
        const e = categorias[categoria]
        return {
          presupuesto: PRESUPUESTOS[categoria],
          reservado: e.reservado,
          usado: e.usado,
          saldo: e.saldo,
          restante: Math.max(0, PRESUPUESTOS[categoria] - e.reservado),
          modo: modoDe(categoria),
        }
      }
      const porCategoria = {
        gps: detalle('gps'),
        operaciones: detalle('operaciones'),
        otros: detalle('otros'),
      }
      return {
        categorias: porCategoria,
        modo: modoDe('gps'),
        mensajesEstimados: porCategoria.gps.usado + porCategoria.operaciones.usado + porCategoria.otros.usado,
        reservadoTotal: porCategoria.gps.reservado + porCategoria.operaciones.reservado + porCategoria.otros.reservado,
        presupuestoTotal:
          PRESUPUESTOS.gps + PRESUPUESTOS.operaciones + PRESUPUESTOS.otros,
        cuotaMensual: CUOTA_MENSUAL,
        publicacionesExitosas: exitosas,
        publicacionesFallidas: fallidas,
        publicacionesEvitadas: evitadas,
        respaldoLocal,
      }
    },
  }
}

const realtime = proceso.chefsyRealtime ??= crearContadorRealtime()
export const realtimeDisponible = (categoria: CategoriaPresupuesto = 'gps') => realtime.disponible(categoria)
export const modoPresupuesto = (categoria: CategoriaPresupuesto = 'gps') => realtime.modo(categoria)
export const emitirContado = (
  enviar: () => Promise<void>,
  canales = 1,
  categoria: CategoriaPresupuesto = 'otros',
  reservarGlobal?: ReservadorGlobal,
): Promise<ResultadoEmision> => realtime.emitir(enviar, canales, categoria, reservarGlobal)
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
