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
// dentro de la cuota de 2 M del plan gratuito. La RPC devuelve además el
// estado global del período: el modo de cada instancia se calcula contra
// ese total compartido, no contra lo que reservó ella sola.
//
// Ante una caída de la RPC, el GPS no se otorga presupuesto local nuevo
// (sin saldo previo no publica y reintenta espaciado); las categorías
// operativas sí tienen contingencia local acotada. Todo queda avisado en
// respaldoLocal para verlo en el panel.

export type CategoriaPresupuesto = 'gps' | 'operaciones' | 'otros'
/** descontado: se cobró presupuesto. publicado: el endpoint aceptó el envío. */
export type ResultadoEmision = { descontado: boolean; publicado: boolean }
export type EstadoReservaGlobal = {
  otorgado: number
  reservadoGlobal: number
  presupuesto: number
  periodo?: string
}
/** La RPC vigente devuelve el estado global; la anterior sólo el otorgado. */
export type ReservadorGlobal = (
  categoria: CategoriaPresupuesto,
  unidades: number,
) => Promise<number | EstadoReservaGlobal>
export type ModoPresupuesto = 'normal' | 'preventivo' | 'ahorro' | 'emergencia' | 'limite' | 'desconocido'

const PRESUPUESTOS: Record<CategoriaPresupuesto, number> = {
  gps: 800_000,
  operaciones: 400_000,
  otros: 200_000,
}
const CUOTA_MENSUAL = 2_000_000
const MENSAJES_POR_TEMA = 3
const TAM_BLOQUE = 1000
const BLOQUEO_AGOTADO_MS = 60_000
const BLOQUEO_FALLO_MS = 15_000
// Contingencia local acotada cuando la RPC no responde: sólo operaciones y
// otros, y sólo hasta estos mensajes estimados por episodio de caída. El GPS
// no tiene contingencia: sin reserva global sana no se autoasigna nada.
const LIMITE_RESPALDO: Record<CategoriaPresupuesto, number> = { gps: 0, operaciones: 20000, otros: 5000 }

export function crearContadorRealtime(
  reservarGlobalCtor?: ReservadorGlobal,
  ahora: () => number = Date.now,
) {
  type EstadoCategoria = { saldo: number; reservado: number; usado: number }
  type EstadoGlobal = { reservadoGlobal: number; presupuesto: number; actualizadoEn: number }
  const categorias: Record<CategoriaPresupuesto, EstadoCategoria> = {
    gps: { saldo: 0, reservado: 0, usado: 0 },
    operaciones: { saldo: 0, reservado: 0, usado: 0 },
    otros: { saldo: 0, reservado: 0, usado: 0 },
  }
  const globalPorCategoria: Partial<Record<CategoriaPresupuesto, EstadoGlobal>> = {}
  const bloqueosHasta: Record<CategoriaPresupuesto, number> = { gps: 0, operaciones: 0, otros: 0 }
  const colas: Record<CategoriaPresupuesto, Promise<void>> = {
    gps: Promise.resolve(),
    operaciones: Promise.resolve(),
    otros: Promise.resolve(),
  }
  let exitosas = 0
  let fallidas = 0
  let evitadas = 0
  const fallosReserva: Record<CategoriaPresupuesto, number> = { gps: 0, operaciones: 0, otros: 0 }
  const respaldoUsado: Record<CategoriaPresupuesto, number> = { gps: 0, operaciones: 0, otros: 0 }
  let ultimoFalloReservaEn: number | null = null
  let periodoActual: number | null = null

  function periodoDe(ts: number) {
    const fecha = new Date(ts)
    return fecha.getUTCFullYear() * 100 + fecha.getUTCMonth()
  }
  function sincronizarPeriodo() {
    const periodo = periodoDe(ahora())
    if (periodoActual === null) {
      periodoActual = periodo
      return
    }
    if (periodo === periodoActual) return
    periodoActual = periodo
    for (const cat of Object.keys(categorias) as CategoriaPresupuesto[]) {
      categorias[cat] = { saldo: 0, reservado: 0, usado: 0 }
      delete globalPorCategoria[cat]
      bloqueosHasta[cat] = 0
    }
    exitosas = 0
    fallidas = 0
    evitadas = 0
    for (const cat of Object.keys(fallosReserva) as CategoriaPresupuesto[]) {
      fallosReserva[cat] = 0
      respaldoUsado[cat] = 0
    }
    ultimoFalloReservaEn = null
  }
  function pctGlobal(categoria: CategoriaPresupuesto) {
    const local = categorias[categoria].reservado / PRESUPUESTOS[categoria]
    const global = globalPorCategoria[categoria]
    if (!global) return local
    // Dentro del mismo período el total global sólo crece: quedarse con el
    // mayor entre lo último conocido y lo reservado localmente es seguro.
    return Math.max(local, global.reservadoGlobal / global.presupuesto)
  }
  function modoDe(categoria: CategoriaPresupuesto): ModoPresupuesto {
    sincronizarPeriodo()
    const global = globalPorCategoria[categoria]
    const presupuesto = global?.presupuesto ?? PRESUPUESTOS[categoria]
    const reservado = Math.max(categorias[categoria].reservado, global?.reservadoGlobal ?? 0)
    if (reservado >= presupuesto) return 'limite'
    // Presupuesto y salud son ejes distintos: con la RPC caída el modo es
    // desconocido aunque el porcentaje conocido parezca normal.
    if (fallosReserva[categoria] > 0) return 'desconocido'
    const pct = pctGlobal(categoria)
    if (pct >= 0.9) return 'emergencia'
    if (pct >= 0.75) return 'ahorro'
    if (pct >= 0.6) return 'preventivo'
    return 'normal'
  }
  function esperaBackoff(fallos: number) {
    const base = fallos <= 1 ? BLOQUEO_FALLO_MS : fallos === 2 ? 30000 : fallos === 3 ? 60000 : 120000
    return base + Math.floor(Math.random() * 1000)
  }
  function conCola<T>(categoria: CategoriaPresupuesto, fn: () => Promise<T>): Promise<T> {
    const run = colas[categoria].then(fn, fn)
    colas[categoria] = run.then(() => undefined, () => undefined)
    return run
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
        const respuesta = await reservar(categoria, bloque)
        if (typeof respuesta === 'number') {
          otorgado = respuesta
        } else {
          otorgado = respuesta.otorgado || 0
          globalPorCategoria[categoria] = {
            reservadoGlobal: respuesta.reservadoGlobal,
            presupuesto: respuesta.presupuesto || PRESUPUESTOS[categoria],
            actualizadoEn: ahora(),
          }
        }
      } catch {
        falloReserva = true
      }
      if (!falloReserva) {
        fallosReserva[categoria] = 0
        respaldoUsado[categoria] = 0
      }
    }
    if (!reservar || falloReserva) {
      fallosReserva[categoria]++
      ultimoFalloReservaEn = ahora()
      if (fallosReserva[categoria] === 1) {
        console.warn('[Realtime] Reserva global no disponible para ' + categoria + '.')
      }
      if (categoria === 'gps') {
        // Sin RPC sana no hay presupuesto GPS nuevo: se publica sólo con
        // saldo ya reservado y se reintenta espaciado, no por punto.
        bloqueosHasta[categoria] = ahora() + esperaBackoff(fallosReserva[categoria])
        return 0
      }
      // Un agotamiento ya confirmado por la RPC no se reabre con contingencia:
      // una caída posterior de la comunicación no resucita presupuesto.
      const globalConocido = globalPorCategoria[categoria]
      if (globalConocido && globalConocido.reservadoGlobal >= globalConocido.presupuesto) {
        bloqueosHasta[categoria] = ahora() + esperaBackoff(fallosReserva[categoria])
        return 0
      }
      const cupoRespaldo = Math.max(0, LIMITE_RESPALDO[categoria] - respaldoUsado[categoria])
      otorgado = Math.min(bloque, cupoRespaldo)
      respaldoUsado[categoria] += otorgado
      if (otorgado === 0) {
        bloqueosHasta[categoria] = ahora() + esperaBackoff(fallosReserva[categoria])
      }
    } else if (otorgado === 0) {
      // La RPC confirmó agotamiento: no volver a preguntar por cada punto.
      bloqueosHasta[categoria] = ahora() + BLOQUEO_AGOTADO_MS
    }
    estado.saldo += otorgado
    estado.reservado += otorgado
    return otorgado
  }

  return {
    modo: modoDe,
    disponible: (categoria: CategoriaPresupuesto = 'gps') => {
      sincronizarPeriodo()
      const global = globalPorCategoria[categoria]
      if (global) return global.reservadoGlobal < global.presupuesto
      return categorias[categoria].reservado < PRESUPUESTOS[categoria]
    },
    /**
     * Descuenta presupuesto antes de enviar: si la red falla igual quedó
     * descontado (conservador), pero el campo publicado distingue ese caso.
     */
    async emitir(
      enviar: () => Promise<void>,
      canales = 1,
      categoria: CategoriaPresupuesto = 'otros',
      reservarGlobal?: ReservadorGlobal,
      vigente?: () => boolean,
    ): Promise<ResultadoEmision> {
      sincronizarPeriodo()
      const unidades = Math.max(1, canales) * MENSAJES_POR_TEMA
      const estado = categorias[categoria]
      if (estado.saldo < unidades && ahora() < bloqueosHasta[categoria]) {
        evitadas++
        return { descontado: false, publicado: false }
      }
      if (estado.saldo < unidades) {
        await conCola(categoria, async () => {
          if (estado.saldo >= unidades) return
          if (ahora() < bloqueosHasta[categoria]) return
          await reservarBloque(categoria, unidades, reservarGlobal)
        })
      }
      if (estado.saldo < unidades || (vigente && !vigente())) {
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
      sincronizarPeriodo()
      const detalle = (categoria: CategoriaPresupuesto) => {
        const e = categorias[categoria]
        const global = globalPorCategoria[categoria]
        return {
          presupuesto: PRESUPUESTOS[categoria],
          reservado: e.reservado,
          usado: e.usado,
          saldo: e.saldo,
          restante: Math.max(0, PRESUPUESTOS[categoria] - e.reservado),
          reservadoGlobal: global ? global.reservadoGlobal : null,
          restanteGlobal: global ? Math.max(0, global.presupuesto - global.reservadoGlobal) : null,
          globalActualizadoEn: global ? new Date(global.actualizadoEn).toISOString() : null,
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
        respaldoLocal: Object.values(fallosReserva).some((n) => n > 0),
        ultimoFalloReservaEn: ultimoFalloReservaEn === null ? null : new Date(ultimoFalloReservaEn).toISOString(),
        fallosReservaConsecutivos: { ...fallosReserva },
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
  vigente?: () => boolean,
): Promise<ResultadoEmision> => realtime.emitir(enviar, canales, categoria, reservarGlobal, vigente)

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
export const resumenRealtime = () => realtime.resumen()
