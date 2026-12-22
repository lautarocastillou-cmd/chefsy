import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

if (!globalThis.__chefsyResolverPruebas) {
  globalThis.__chefsyResolverPruebas = true
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context)
      } catch (error) {
        if (error?.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.')) {
          return nextResolve(specifier + '.ts', context)
        }
        throw error
      }
    },
  })
}

const { crearSeguimientoPublico } = await import('../lib/seguimiento-publico.ts')
const { leerCanalVigente } = await import('../lib/rastreo-en-vivo.ts')

const HOY = 'chefsy-vivo-hoy'
const MANANA = 'chefsy-vivo-manana'
const CANAL_PEDIDO = 'chefsy-rastreo-ped1'

const asentar = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve()
}

function crearReloj(inicio = 100_000) {
  let ahora = inicio
  let siguienteId = 1
  const tiempos = new Map()
  const intervalos = new Map()

  const timers = {
    setTimeout(fn, ms) {
      const id = siguienteId++
      tiempos.set(id, { fn, at: ahora + Math.max(0, Number(ms) || 0) })
      return id
    },
    clearTimeout(id) { tiempos.delete(id) },
    setInterval(fn, ms) {
      const id = siguienteId++
      const periodo = Math.max(1, Number(ms) || 1)
      intervalos.set(id, { fn, ms: periodo, at: ahora + periodo })
      return id
    },
    clearInterval(id) { intervalos.delete(id) },
  }

  const siguienteEvento = () => {
    let elegido = null
    for (const [id, t] of tiempos) {
      if (!elegido || t.at < elegido.at) elegido = { tipo: 'timeout', id, ...t }
    }
    for (const [id, i] of intervalos) {
      if (!elegido || i.at < elegido.at) elegido = { tipo: 'interval', id, ...i }
    }
    return elegido
  }

  async function avanzarHasta(destino) {
    let vueltas = 0
    while (true) {
      if (++vueltas > 100_000) throw new Error('bucle de temporizadores')
      const evento = siguienteEvento()
      if (!evento || evento.at > destino) break
      ahora = Math.max(ahora, evento.at)
      if (evento.tipo === 'timeout') {
        tiempos.delete(evento.id)
        evento.fn()
      } else {
        evento.at += evento.ms
        intervalos.set(evento.id, { fn: evento.fn, ms: evento.ms, at: evento.at })
        evento.fn()
      }
      await asentar()
    }
    ahora = Math.max(ahora, destino)
    await asentar()
  }

  return {
    timers,
    get ahora() { return ahora },
    avanzar: (ms) => avanzarHasta(ahora + ms),
    avanzarHasta,
  }
}

function crearCanales(autoSuscribir = true) {
  let totalAperturas = 0
  let abiertos = 0
  const activos = new Map()
  const historial = new Map()
  const registrar = (nombre, registro) => {
    const lista = historial.get(nombre) ?? []
    lista.push(registro)
    historial.set(nombre, lista)
  }
  const quitarActivo = (nombre, registro) => {
    const set = activos.get(nombre)
    if (!set) return
    set.delete(registro)
    if (!set.size) activos.delete(nombre)
  }
  const abrirCanal = (nombre) => {
    totalAperturas++
    abiertos++
    const registro = {
      nombre, posicion: [], cambio: [], estados: [], cerrado: false,
    }
    registrar(nombre, registro)
    if (!activos.has(nombre)) activos.set(nombre, new Set())
    activos.get(nombre).add(registro)
    return {
      alPosicion(cb) { registro.posicion.push(cb) },
      alCambio(cb) { registro.cambio.push(cb) },
      suscribir(cb) {
        registro.estados.push(cb)
        if (autoSuscribir) cb('SUBSCRIBED')
      },
      cerrar() {
        if (registro.cerrado) return
        registro.cerrado = true
        abiertos--
        quitarActivo(nombre, registro)
      },
    }
  }
  const activosDe = (nombre) => [...(activos.get(nombre) ?? [])]
  return {
    cliente: { abrirCanal },
    activos: activosDe,
    todos: (nombre) => historial.get(nombre) ?? [],
    totalAperturas: () => totalAperturas,
    abiertos: () => abiertos,
    emitirPosicion(nombre, payload) {
      for (const r of activosDe(nombre)) for (const cb of r.posicion) cb(payload)
    },
    emitirCambio(nombre) {
      for (const r of activosDe(nombre)) for (const cb of r.cambio) cb()
    },
    emitirEstado(nombre, estado) {
      for (const r of activosDe(nombre)) for (const cb of r.estados) cb(estado)
    },
  }
}

function respuesta(body, opciones = {}) {
  const status = opciones.status ?? 200
  const headers = {
    'X-Canal-Vivo': opciones.canales === false ? '' : `${HOY},${MANANA}`,
    'X-Canal-Vivo-Vigente': opciones.vigente ?? HOY,
    ...(opciones.etag ? { ETag: opciones.etag } : {}),
    ...(opciones.headers ?? {}),
  }
  if (!headers['X-Canal-Vivo']) delete headers['X-Canal-Vivo']
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get(nombre) {
        const clave = Object.keys(headers).find(k => k.toLowerCase() === nombre.toLowerCase())
        return clave ? headers[clave] : null
      },
    },
    json: async () => body,
  }
}

function datos(extra = {}) {
  return {
    id: 'ped1',
    cliente: 'Ana',
    telefono: '****1234',
    estado: 'en_camino',
    cadete_id: 'juan',
    cadete_nombre: 'Juan',
    cadete_gps_activo: true,
    cadete_coordenadas: { latitud: -28.46, longitud: -65.79 },
    gps_t: 1_000,
    es_proxima_entrega: true,
    paradas_previas: 0,
    total_paradas: 1,
    parada_actual: 1,
    total_previos: 0,
    previos_entregados: 0,
    cadete_ocupado_en_otro_viaje: false,
    destino_coordenadas: { latitud: -28.47, longitud: -65.78 },
    local_coordenadas: { latitud: -28.4628, longitud: -65.7785 },
    tipoEntrega: 'delivery',
    productos: [],
    total: 1000,
    metodoPago: 'efectivo',
    direccion: 'Calle 1',
    observaciones: '',
    costoEnvio: 0,
    hora: '20:00',
    itinerario_paradas: [],
    ...extra,
  }
}

function punto(t, extra = {}) {
  return {
    latitud: -28.46 + (t % 1000) / 1_000_000,
    longitud: -65.79,
    t,
    rumbo: 90,
    velocidad: 8,
    precision: 5,
    cadete_id: 'juan',
    intervalo: 5000,
    ...extra,
  }
}

async function montar({ primero = respuesta(datos()), responder, autoSuscribir = true, visibleInicial = true } = {}) {
  const reloj = crearReloj()
  const canales = crearCanales(autoSuscribir)
  const eventos = {
    pedidos: [], puntos: [], errores: [], reconectando: [], cargando: [],
    limpiezas: 0, finalizados: 0, avisos: 0,
  }
  let visible = visibleInicial
  const llamadas = []
  const fetch = (url, init) => {
    const numero = llamadas.length + 1
    llamadas.push({ numero, url, init, ahora: reloj.ahora })
    const cuerpo = numero === 1 ? primero : responder ? responder(numero, llamadas[llamadas.length - 1]) : primero
    if (cuerpo && typeof cuerpo.then === 'function') return cuerpo
    return Promise.resolve(cuerpo)
  }
  const control = crearSeguimientoPublico({
    pedidoId: 'ped1',
    canalPedido: CANAL_PEDIDO,
    fetch,
    crearCliente: () => canales.cliente,
    ahora: () => reloj.ahora,
    visible: () => visible,
    temporizadores: reloj.timers,
    avisarEscucha: () => { eventos.avisos++ },
    alPedido: (data, contexto) => eventos.pedidos.push({ data, contexto }),
    alPuntoEnVivo: (p) => eventos.puntos.push(p),
    alLimpiarPedido: () => { eventos.limpiezas++ },
    alError: (mensaje) => eventos.errores.push(mensaje),
    alReconectando: (valor) => eventos.reconectando.push(valor),
    alCargando: (valor) => eventos.cargando.push(valor),
    alFinalizarPedido: () => { eventos.finalizados++ },
  })
  await asentar()
  return {
    control, reloj, canales, eventos, llamadas,
    setVisible(valor) { visible = valor },
    diagnostico: () => control.diagnostico(),
  }
}

test('5.1: canal GPS vigente frente al futuro y cabecera explícita', () => {
  assert.equal(leerCanalVigente('chefsy-vivo-hoy', [HOY, MANANA]), HOY)
  assert.equal(leerCanalVigente(null, [HOY, MANANA]), HOY)
  assert.equal(leerCanalVigente('chefsy-pedidos', [HOY, MANANA]), HOY)
  assert.equal(leerCanalVigente('chefsy-vivo-hoy', []), HOY)
  assert.equal(leerCanalVigente('chefsy-pedidos', []), null)
})

test('5.1: GPS saludable cada 2,5 s mantiene polling económico sin consultas extra', async () => {
  const h = await montar({ autoSuscribir: true })
  assert.equal(h.diagnostico().canalGpsVigente, HOY)
  assert.equal(h.diagnostico().canalGpsVigenteConectado, true)
  assert.equal(h.diagnostico().canalGpsFuturo, MANANA)
  assert.equal(h.diagnostico().canalGpsFuturoConectado, true)

  // Primera posición real a los 2,5 s; a partir de ahí, una cada 2,5 s.
  for (let i = 1; i <= 28; i++) {
    const t = h.reloj.ahora + 2_500
    await h.reloj.avanzarHasta(t)
    h.canales.emitirPosicion(HOY, punto(2_000 + i * 2_500, { intervalo: 2_500 }))
    await asentar()
  }
  const enTiempo = h.llamadas.filter(l => l.ahora <= h.reloj.ahora)
  assert.ok(enTiempo.length <= 4, 'a lo sumo la inicial y las económicas de 30 s: ' + enTiempo.map(l => l.ahora).join(','))
  for (let i = 1; i < enTiempo.length; i++) {
    const salto = enTiempo[i].ahora - enTiempo[i - 1].ahora
    assert.ok(salto >= 29_000, 'nunca consulta de respaldo con GPS sano: salto ' + salto)
  }
  assert.equal(h.diagnostico().intervaloEsperadoGpsMs, 2_500)
  assert.equal(h.diagnostico().canalGpsVigenteConectado, true)
})

test('5.1: canal GPS conectado pero silencioso dispara el respaldo sin escalar a económico', async () => {
  let gpsT = 1_000
  const h = await montar({
    autoSuscribir: true,
    responder: () => {
      gpsT += 10_000
      return respuesta(datos({
        gps_t: gpsT,
        cadete_coordenadas: { latitud: -28.46 + (gpsT % 90_000) / 1_000_000, longitud: -65.79 },
      }))
    },
  })
  assert.equal(h.diagnostico().canalGpsVigenteConectado, true)
  await h.reloj.avanzar(100_000)
  assert.ok(h.llamadas.length >= 9, 'el respaldo consulta durante todo el silencio: ' + h.llamadas.length)
  const distancias = h.llamadas.slice(1).map((l, i) => l.ahora - h.llamadas[i].ahora)
  assert.ok(distancias.every(d => d <= 10_000 + 1), 'se mantiene en cadencia de respaldo: ' + distancias.join(','))
  const d = h.diagnostico()
  assert.equal(d.ultimaRecepcionRealtime, null, 'HTTP nunca alimenta la recepción Realtime')
  assert.notEqual(d.ultimaRecepcionHttp, null)
  assert.equal(d.intervaloEsperadoGpsMs, 5_000, 'la cadencia no se infiere de HTTP')
  assert.equal(d.canalGpsVigenteConectado, true)
  assert.equal(h.eventos.pedidos.length, h.llamadas.length)
})

test('5.1: HTTP con posiciones nuevas y Realtime silencioso no declara recuperado el canal', async () => {
  let gpsT = 1_000
  const h = await montar({
    autoSuscribir: true,
    responder: () => {
      gpsT += 10_000
      return respuesta(datos({
        gps_t: gpsT,
        cadete_coordenadas: { latitud: -28.46 + (gpsT - 1_000) / 111_320, longitud: -65.79 },
      }))
    },
  })
  // Una única posición realtime y luego silencio total del canal.
  h.canales.emitirPosicion(HOY, punto(2_000, { intervalo: 5_000, velocidad: 8 }))
  await asentar()
  assert.equal(h.diagnostico().ultimaRecepcionRealtime, h.reloj.ahora)
  // Simulamos que el reloj del teléfono está adelantado: no afecta porque las
  // marcas del servidor nunca se comparan contra Date.now().
  await h.reloj.avanzar(140_000)
  const d = h.diagnostico()
  assert.equal(d.canalGpsVigenteConectado, true)
  assert.ok(d.edadRealtimeMs >= 140_000, 'la recepción Realtime sigue vieja')
  assert.ok(d.edadHttpMs !== null && d.edadHttpMs <= 10_000, 'HTTP sí trae posiciones frescas')
  const ultimas = h.llamadas.slice(-4)
  assert.equal(ultimas[3].ahora - ultimas[2].ahora, 10_000, 'el polling sigue en respaldo, no en 30/45 s')
  assert.equal(ultimas[2].ahora - ultimas[1].ahora, 10_000)
  assert.equal(ultimas[1].ahora - ultimas[0].ahora, 10_000)
  assert.equal(d.movimientoHttp, true, 'el movimiento HTTP se registra aparte')
})

test('5.1: al volver Realtime se recupera el modo económico sin consultas extra', async () => {
  const h = await montar({ autoSuscribir: true })
  h.canales.emitirPosicion(HOY, punto(2_000, { intervalo: 5_000, velocidad: 8 }))
  await asentar()
  // Silencio: el vigía consulta al vencer los 15 s de respaldo (5 s de intervalo).
  await h.reloj.avanzar(15_000)
  const trasRespaldo = h.llamadas.length
  assert.equal(trasRespaldo, 2, 'la consulta de respaldo ocurrió al vencer el umbral')
  assert.equal(h.diagnostico().esperaProgramada, 10_000)
  // Vuelve Realtime antes de que venza el próximo respaldo de 10 s.
  await h.reloj.avanzarHasta(h.reloj.ahora + 1_000)
  h.canales.emitirPosicion(HOY, punto(20_000, { intervalo: 5_000, velocidad: 8 }))
  await asentar()
  assert.equal(h.diagnostico().esperaProgramada, 30_000, 'vuelve la espera económica de 30 s')
  const antes = h.llamadas.length
  let t = h.reloj.ahora
  for (let i = 0; i < 11; i++) {
    t += 2_500
    await h.reloj.avanzarHasta(t)
    h.canales.emitirPosicion(HOY, punto(20_000 + i * 2_500, { intervalo: 5_000, velocidad: 8 }))
    await asentar()
  }
  assert.equal(h.llamadas.length, antes, 'no consulta mientras el GPS vuelve sano')
  await h.reloj.avanzarHasta(t + 2_500)
  assert.equal(h.llamadas.length, antes + 1, 'recién a los 30 s consulta la siguiente')
})

test('5.1: dispositivo adelantado 60 s no duplica consultas', async () => {
  // El reloj local va 60 s por delante de las marcas del servidor.
  const h = await montar({
    autoSuscribir: true,
    primero: respuesta(datos({ gps_t: 30_000 })),
  })
  for (let i = 1; i <= 16; i++) {
    await h.reloj.avanzar(2_500)
    // El servidor emite marcas 60 s atrasadas respecto del reloj del teléfono.
    h.canales.emitirPosicion(HOY, punto(35_000 + i * 2_500, { intervalo: 2_500, velocidad: 8 }))
    await asentar()
  }
  // 40 s de viaje sano: inicial + a lo sumo la económica de 30 s.
  assert.ok(h.llamadas.length <= 2, 'sin duplicación por reloj: ' + h.llamadas.map(l => l.ahora).join(','))
  assert.equal(h.diagnostico().canalGpsVigenteConectado, true)
})

test('5.1: dispositivo atrasado 60 s no demora la recuperación tras pérdida', async () => {
  const h = await montar({ autoSuscribir: true })
  // Servidor 60 s adelantado respecto del reloj del teléfono.
  h.canales.emitirPosicion(HOY, punto(60_000 + 1_000, { intervalo: 5_000, velocidad: 8 }))
  await asentar()
  const antes = h.llamadas.length
  const inicio = h.reloj.ahora
  await h.reloj.avanzar(15_000)
  assert.equal(h.llamadas.length, antes + 1, 'el vigía vence a los 15 s locales, sin esperar 60 s más')
  assert.equal(h.llamadas[antes].ahora - inicio, 15_000)
})

test('5.1: canal de hoy caído con el de mañana conectado se detecta como degradado', async () => {
  const h = await montar({ autoSuscribir: true })
  h.canales.emitirPosicion(HOY, punto(2_000, { intervalo: 5_000, velocidad: 8 }))
  await asentar()
  assert.equal(h.diagnostico().esperaProgramada, 30_000)
  // El canal de hoy falla; el de mañana sigue suscripto y no debe rescatarlo.
  h.canales.emitirEstado(HOY, 'CHANNEL_ERROR')
  await asentar()
  const d = h.diagnostico()
  assert.equal(d.canalGpsVigenteConectado, false)
  assert.equal(d.canalGpsFuturoConectado, true)
  assert.equal(d.esperaProgramada, 5_000, 'vuelve el respaldo rápido de en_camino próximo')
  const antes = h.llamadas.length
  await h.reloj.avanzar(5_000)
  assert.equal(h.llamadas.length, antes + 1)
  assert.equal(h.diagnostico().canalGpsVigenteConectado, false)
})

test('5.1: una respuesta HTTP atrasada no retrocede el marcador realtime', async () => {
  let resolverPendiente
  const h = await montar({
    autoSuscribir: true,
    primero: respuesta(datos({ gps_t: 1_000 })),
    responder: () => new Promise(resolve => { resolverPendiente = resolve }),
  })
  h.canales.emitirPosicion(HOY, punto(5_000, { intervalo: 5_000, latitud: -28.465, longitud: -65.785 }))
  await asentar()
  assert.equal(h.eventos.puntos.length, 1)
  // Pedimos una consulta HTTP por cambio de estado y la dejamos en vuelo.
  h.canales.emitirCambio(HOY)
  await h.reloj.avanzar(3_200)
  assert.equal(typeof resolverPendiente, 'function', 'la consulta quedó en vuelo')
  // Llega una posición realtime más nueva antes de que conteste HTTP.
  h.canales.emitirPosicion(HOY, punto(7_000, { intervalo: 5_000, latitud: -28.466, longitud: -65.786 }))
  await asentar()
  // El HTTP en vuelo responde con datos anteriores (gps_t 4000 < 7000).
  resolverPendiente(respuesta(datos({ gps_t: 4_000, cadete_coordenadas: { latitud: -28.45, longitud: -65.7 } })))
  await asentar()
  const ultimo = h.eventos.pedidos.at(-1)
  assert.equal(ultimo.contexto.conservarPunto, true, 'HTTP atrasado no reemplaza las coordenadas')
  assert.equal(ultimo.contexto.marcaGps, 7_000, 'el marcador no retrocede')
  assert.equal(h.diagnostico().ultimoPunto, 7_000)
  assert.equal(h.diagnostico().ultimoPuntoRealtime, 7_000)
})

test('5.1: una respuesta HTTP realmente anterior no retrocede el marcador', async () => {
  let resolverVieja
  let llamadas = 0
  const h = await montar({
    autoSuscribir: true,
    primero: respuesta(datos({ gps_t: 1_000 })),
    responder: () => {
      llamadas++
      if (llamadas === 1) return new Promise(resolve => { resolverVieja = resolve })
      return respuesta(datos({ gps_t: 4_000, cadete_coordenadas: { latitud: -28.45, longitud: -65.7 } }))
    },
  })
  h.canales.emitirPosicion(HOY, punto(8_000, { intervalo: 5_000, latitud: -28.466, longitud: -65.786 }))
  await asentar()
  h.canales.emitirCambio(HOY)
  await h.reloj.avanzar(3_200)
  assert.equal(typeof resolverVieja, 'function')
  resolverVieja(respuesta(datos({ gps_t: 4_000, cadete_coordenadas: { latitud: -28.45, longitud: -65.7 } })))
  await asentar()
  const contexto = h.eventos.pedidos.at(-1).contexto
  assert.equal(contexto.conservarPunto, true)
  assert.equal(contexto.marcaGps, 8_000)
  assert.equal(h.diagnostico().ultimoPunto, 8_000, 'conserva la marca realtime más nueva')
})

test('5.1: cambio de cadete reinicia salud, cadencia, movimiento y orden', async () => {
  let cuerpo = datos({ cadete_id: 'juan', gps_t: 1_000 })
  const h = await montar({
    autoSuscribir: true,
    responder: () => respuesta(cuerpo),
  })
  // Cadencia inferida 2,5 s y movimiento confirmado del cadete anterior.
  h.canales.emitirPosicion(HOY, punto(2_000, { intervalo: null, velocidad: 8 }))
  await asentar()
  h.canales.emitirPosicion(HOY, punto(4_500, { intervalo: null, velocidad: 8 }))
  await asentar()
  assert.equal(h.diagnostico().intervaloEsperadoGpsMs, 2_500)
  assert.ok(h.diagnostico().ultimaRecepcionRealtime !== null)
  assert.equal(h.diagnostico().movimientoRealtime, true)
  // Llega HTTP con otro cadete.
  cuerpo = datos({ cadete_id: 'maria', cadete_nombre: 'María', gps_t: 5_000, cadete_coordenadas: { latitud: -28.45, longitud: -65.7 } })
  h.canales.emitirCambio(HOY)
  await h.reloj.avanzar(3_200)
  const d = h.diagnostico()
  assert.equal(d.cadeteAsignado, 'maria')
  assert.equal(d.intervaloEsperadoGpsMs, 5_000, 'cadencia vuelve al valor inicial')
  assert.deepEqual(d.diferenciasRealtime, [])
  assert.equal(d.ultimaRecepcionRealtime, null)
  assert.equal(d.ultimoPuntoRealtime, 0)
  assert.equal(d.movimientoRealtime, null)
  assert.notEqual(d.ultimaRecepcionHttp, null)
  assert.equal(d.ultimoPunto, 5_000)
  // Un punto del cadete anterior ya no se dibuja.
  const puntosAntes = h.eventos.puntos.length
  h.canales.emitirPosicion(HOY, punto(9_000, { cadete_id: 'juan' }))
  await asentar()
  assert.equal(h.eventos.puntos.length, puntosAntes, 'descarta puntos del cadete anterior')
})

test('5.1: no lanza dos consultas simultáneas y el vigía no repite el episodio', async () => {
  let resolver
  let respuestaPendiente = false
  const h = await montar({
    autoSuscribir: true,
    primero: respuesta(datos({ gps_t: 1_000 })),
    responder: () => {
      if (!respuestaPendiente) {
        respuestaPendiente = true
        return new Promise(resolve => { resolver = resolve })
      }
      return respuesta(datos({ gps_t: 90_000 }))
    },
  })
  h.canales.emitirPosicion(HOY, punto(2_000, { intervalo: 5_000, velocidad: 8 }))
  await asentar()
  // Vence el vigía a los 15 s y deja una consulta en vuelo.
  await h.reloj.avanzar(15_000)
  assert.equal(h.llamadas.length, 2)
  assert.equal(h.diagnostico().consultaEnCurso, true)
  // Un aviso de cambio y 100 s no deben abrir otra consulta mientras sigue en vuelo.
  h.canales.emitirCambio(HOY)
  await h.reloj.avanzar(100_000)
  assert.equal(h.llamadas.length, 2, 'no hay dos consultas simultáneas ni otro vigía en el episodio')
  assert.equal(h.diagnostico().pendiente, true)
  resolver(respuesta(datos({ gps_t: 90_000 })))
  await asentar()
  assert.equal(h.diagnostico().consultaEnCurso, false)
  h.control.cerrar()
})

test('5.1: pestaña oculta no consulta ni escucha y al volver recupera la ubicación vigente', async () => {
  let gpsT = 1_000
  const h = await montar({
    autoSuscribir: true,
    responder: () => {
      gpsT += 5_000
      return respuesta(datos({ gps_t: gpsT }))
    },
  })
  h.canales.emitirPosicion(HOY, punto(2_000, { intervalo: 5_000, velocidad: 8 }))
  await asentar()
  const consultasPrevias = h.llamadas.length
  const avisosPrevios = h.eventos.avisos
  h.setVisible(false)
  h.control.reanudar()
  await asentar()
  await h.reloj.avanzar(180_000)
  assert.equal(h.llamadas.length, consultasPrevias, 'oculta no consulta HTTP')
  assert.equal(h.eventos.avisos, avisosPrevios, 'oculta no avisa escucha')
  assert.equal(h.canales.abiertos(), 0, 'oculta cierra canales')
  // Un mensaje remanente del canal no puede mover el mapa oculto.
  const puntosPrevios = h.eventos.puntos.length
  h.canales.emitirPosicion(HOY, punto(50_000, { intervalo: 5_000 }))
  await asentar()
  assert.equal(h.eventos.puntos.length, puntosPrevios)
  h.setVisible(true)
  h.control.reanudar()
  await asentar()
  assert.equal(h.llamadas.length, consultasPrevias + 1, 'al volver consulta de inmediato')
  const ultimo = h.eventos.pedidos.at(-1)
  assert.equal(ultimo.data.gps_t, gpsT, 'recupera la ubicación vigente del servidor')
  assert.equal(h.diagnostico().canalGpsVigenteConectado, true, 're-suscribe los canales')
})

test('5.1: 304 no inventa una nueva posición GPS y conserva el ETag', async () => {
  let numero = 0
  const h = await montar({
    autoSuscribir: true,
    primero: respuesta(datos({ gps_t: 1_000 }), { etag: '"abc"' }),
    responder: () => {
      numero++
      if (numero === 1) return respuesta({}, { status: 304, etag: '"abc"' })
      return respuesta(datos({ gps_t: 1_000 }), { etag: '"abc"' })
    },
  })
  const pedidosAntes = h.eventos.pedidos.length
  const httpAntes = h.diagnostico().ultimaRecepcionHttp
  const puntosAntes = h.eventos.puntos.length
  // Forzamos la consulta económica con un cambio y hacemos que responda 304.
  h.canales.emitirCambio(HOY)
  await h.reloj.avanzar(3_200)
  assert.equal(h.llamadas.at(-1).init.headers['If-None-Match'], '"abc"')
  assert.equal(h.eventos.pedidos.length, pedidosAntes, '304 no dispara alPedido')
  assert.equal(h.eventos.puntos.length, puntosAntes, '304 no inventa punto')
  assert.equal(h.diagnostico().ultimaRecepcionHttp, httpAntes, '304 no actualiza recepción HTTP')
  assert.equal(h.diagnostico().estado, 'en_camino')
})

test('5.1: terminal cierra canales y deja de consultar', async () => {
  const h = await montar({
    autoSuscribir: true,
    responder: () => respuesta(datos({ estado: 'entregado', gps_t: 2_000 }), { canales: false }),
  })
  h.canales.emitirCambio(HOY)
  await h.reloj.avanzar(3_200)
  assert.equal(h.eventos.finalizados, 1)
  assert.equal(h.canales.abiertos(), 0)
  const consultas = h.llamadas.length
  await h.reloj.avanzar(100_000)
  assert.equal(h.llamadas.length, consultas, 'no hay más consultas tras finalizar')
  h.control.cerrar()
})

test('6A: HTTP atrasado con GPS inactivo no apaga ni retrocede una posición realtime', async () => {
  const h = await montar({
    autoSuscribir: true,
    primero: respuesta(datos({
      gps_t: 1_000,
      cadete_coordenadas: { latitud: -28.46, longitud: -65.79 },
    })),
    responder: () => respuesta(datos({
      gps_t: 1_200,
      cadete_gps_activo: false,
      cadete_coordenadas: { latitud: -28.45, longitud: -65.7 },
    })),
  })
  h.canales.emitirPosicion(HOY, punto(5_000, {
    intervalo: 5_000, velocidad: 8, latitud: -28.465, longitud: -65.785,
  }))
  await asentar()
  const httpAntes = h.diagnostico().ultimaRecepcionHttp
  h.canales.emitirCambio(CANAL_PEDIDO)
  await h.reloj.avanzar(3_200)
  const ultimo = h.eventos.pedidos.at(-1)
  assert.equal(ultimo.contexto.conservarPunto, true, 'conserva las coordenadas realtime más nuevas')
  assert.equal(ultimo.contexto.conservarEstadoGps, true, 'no aplica el GPS inactivo atrasado')
  assert.equal(ultimo.contexto.marcaGps, 5_000)
  assert.equal(ultimo.data.cadete_gps_activo, false, 'la respuesta cruda sí trae el estado viejo')
  const previo = { coords: { latitud: -28.465, longitud: -65.785 }, activo: true }
  const coordsAplicadas = ultimo.contexto.conservarPunto
    ? previo.coords
    : ultimo.data.cadete_coordenadas
  const activoAplicado = ultimo.contexto.conservarEstadoGps
    ? previo.activo
    : ultimo.data.cadete_gps_activo
  assert.deepEqual(coordsAplicadas, previo.coords)
  assert.equal(activoAplicado, true)
  const d = h.diagnostico()
  assert.equal(d.ultimoPunto, 5_000)
  assert.equal(d.gpsActivoConfirmado, true)
  assert.equal(d.ultimaRecepcionHttp, httpAntes, 'una respuesta atrasada no cuenta como recepción nueva')
})

test('6A: un empate de marca temporal no reemplaza coordenadas realtime', async () => {
  const h = await montar({
    autoSuscribir: true,
    primero: respuesta(datos({ gps_t: 1_000 })),
    responder: () => respuesta(datos({
      gps_t: 5_000,
      cadete_gps_activo: true,
      cadete_coordenadas: { latitud: -28.44, longitud: -65.7 },
    })),
  })
  h.canales.emitirPosicion(HOY, punto(5_000, {
    intervalo: 5_000, velocidad: 8, latitud: -28.465, longitud: -65.785,
  }))
  await asentar()
  h.canales.emitirCambio(CANAL_PEDIDO)
  await h.reloj.avanzar(3_200)
  const ultimo = h.eventos.pedidos.at(-1)
  assert.equal(ultimo.data.gps_t, 5_000)
  assert.deepEqual(ultimo.data.cadete_coordenadas, { latitud: -28.44, longitud: -65.7 })
  assert.equal(ultimo.contexto.conservarPunto, true, 'misma marca: conserva el punto realtime')
  assert.equal(ultimo.contexto.marcaGps, 5_000)
  assert.equal(h.diagnostico().ultimoPunto, 5_000)
})

test('6A: desactivación vigente del GPS se respeta y una reactivación vieja no la pisa', async () => {
  let cuerpo = datos({ gps_t: 1_000 })
  const h = await montar({
    autoSuscribir: true,
    primero: respuesta(cuerpo),
    responder: () => respuesta(cuerpo),
  })
  h.canales.emitirPosicion(HOY, punto(5_000, {
    intervalo: 5_000, velocidad: 8, latitud: -28.465, longitud: -65.785,
  }))
  await asentar()
  // Desactivación explícita más nueva que el último punto.
  cuerpo = datos({
    gps_t: 6_000,
    cadete_gps_activo: false,
    cadete_coordenadas: { latitud: -28.46, longitud: -65.79 },
  })
  h.canales.emitirCambio(CANAL_PEDIDO)
  await h.reloj.avanzar(3_200)
  let ultimo = h.eventos.pedidos.at(-1)
  assert.equal(ultimo.contexto.conservarEstadoGps, false, 'el apagado vigente sí se aplica')
  assert.equal(ultimo.contexto.conservarPunto, true, 'conserva la última posición confirmada')
  assert.equal(ultimo.contexto.marcaGps, 5_000)
  assert.equal(h.diagnostico().gpsActivoConfirmado, false)
  // Respuesta atrasada que dice GPS activo en un timestamp anterior.
  cuerpo = datos({
    gps_t: 5_500,
    cadete_gps_activo: true,
    cadete_coordenadas: { latitud: -28.44, longitud: -65.7 },
  })
  h.canales.emitirCambio(CANAL_PEDIDO)
  await h.reloj.avanzar(3_200)
  ultimo = h.eventos.pedidos.at(-1)
  assert.equal(ultimo.contexto.conservarEstadoGps, true, 'no reactiva con un dato viejo')
  assert.equal(ultimo.contexto.conservarPunto, true)
  assert.equal(h.diagnostico().gpsActivoConfirmado, false)
  // Reactivación válida posterior.
  cuerpo = datos({
    gps_t: 7_000,
    cadete_gps_activo: true,
    cadete_coordenadas: { latitud: -28.45, longitud: -65.78 },
  })
  h.canales.emitirCambio(CANAL_PEDIDO)
  await h.reloj.avanzar(3_200)
  ultimo = h.eventos.pedidos.at(-1)
  assert.equal(ultimo.contexto.conservarEstadoGps, false)
  assert.equal(ultimo.contexto.conservarPunto, false)
  assert.equal(ultimo.contexto.marcaGps, 7_000)
  const d = h.diagnostico()
  assert.equal(d.gpsActivoConfirmado, true)
  assert.equal(d.ultimoPunto, 7_000)
})

test('6A: un punto del canal futuro no rescata al vigente caído y sí lo promueve en rotación normal', async () => {
  const h = await montar({ autoSuscribir: true })
  h.canales.emitirPosicion(HOY, punto(2_000, { intervalo: 5_000, velocidad: 8 }))
  await asentar()
  assert.equal(h.diagnostico().esperaProgramada, 30_000)
  h.canales.emitirEstado(HOY, 'CHANNEL_ERROR')
  await asentar()
  assert.equal(h.diagnostico().canalGpsVigenteConectado, false)
  assert.equal(h.diagnostico().canalGpsFuturoConectado, true)
  assert.equal(h.diagnostico().esperaProgramada, 5_000)

  const puntosAntes = h.eventos.puntos.length
  const recepcionAntes = h.diagnostico().ultimaRecepcionRealtime
  h.canales.emitirPosicion(MANANA, punto(2_500, { intervalo: 5_000, velocidad: 8 }))
  await asentar()
  assert.equal(h.eventos.puntos.length, puntosAntes, 'descarta el punto del canal no vigente')
  assert.equal(h.diagnostico().ultimaRecepcionRealtime, recepcionAntes)
  assert.equal(h.diagnostico().esperaProgramada, 5_000, 'no recupera el modo económico')
  assert.equal(h.diagnostico().canalGpsVigente, HOY)

  // Rotación normal: el vigente está sano y el futuro empieza a transmitir.
  h.canales.emitirEstado(HOY, 'SUBSCRIBED')
  await asentar()
  h.canales.emitirPosicion(MANANA, punto(3_000, { intervalo: 5_000, velocidad: 8 }))
  await asentar()
  assert.equal(h.eventos.puntos.length, puntosAntes + 1, 'acepta el punto tras promover el canal')
  const d = h.diagnostico()
  assert.equal(d.canalGpsVigente, MANANA)
  assert.equal(d.canalGpsFuturo, null)
  assert.equal(d.canalGpsVigenteConectado, true)
})

test('6A: con el canal de cambios del pedido caído no se reprograma la espera económica', async () => {
  const h = await montar({ autoSuscribir: true })
  h.canales.emitirPosicion(HOY, punto(2_000, { intervalo: 5_000, velocidad: 8 }))
  await asentar()
  assert.equal(h.diagnostico().esperaProgramada, 30_000)
  h.canales.emitirEstado(CANAL_PEDIDO, 'CHANNEL_ERROR')
  await asentar()
  assert.equal(h.diagnostico().canalPedidoConectado, false)
  assert.equal(h.diagnostico().esperaProgramada, 5_000)
  const puntos = h.eventos.puntos.length
  h.canales.emitirPosicion(HOY, punto(4_500, { intervalo: 5_000, velocidad: 8 }))
  await asentar()
  assert.equal(h.eventos.puntos.length, puntos + 1, 'el marcador sigue recibiendo GPS')
  assert.equal(h.diagnostico().esperaProgramada, 5_000, 'el respaldo sigue corto por el canal de pedido caído')
  const antes = h.llamadas.length
  await h.reloj.avanzar(5_000)
  assert.equal(h.llamadas.length, antes + 1)
  assert.equal(h.diagnostico().esperaProgramada, 5_000)
})

test('6A: detención prolongada economiza consultas y el movimiento reanuda el ritmo', async () => {
  let gpsT = 1_000
  const h = await montar({
    autoSuscribir: true,
    primero: respuesta(datos({ gps_t: gpsT })),
    responder: () => {
      gpsT += 10_000
      return respuesta(datos({
        gps_t: gpsT,
        cadete_gps_activo: true,
        cadete_coordenadas: { latitud: -28.46, longitud: -65.79 },
      }))
    },
  })
  await h.reloj.avanzar(2_500)
  // Posición detenida: velocidad cero y misma ubicación.
  h.canales.emitirPosicion(HOY, punto(4_500, {
    intervalo: 5_000, velocidad: 0, latitud: -28.46, longitud: -65.79,
  }))
  await asentar()
  assert.equal(h.diagnostico().detencionFase, 'candidata')
  assert.equal(h.diagnostico().esperaProgramada, 30_000)

  await h.reloj.avanzar(297_500) // 5 minutos desde la consulta inicial
  const tiempos = h.llamadas.map(l => l.ahora - 100_000)
  assert.ok(h.llamadas.length <= 10, 'la moto quieta no consume como un respaldo de 10 s: ' + tiempos.join(','))
  assert.equal(h.diagnostico().detencionFase, 'confirmada')
  assert.equal(h.diagnostico().detencionProlongada, true)
  assert.equal(h.diagnostico().ultimoPunto, 4_500, 'no retrocede el marcador por HTTP mientras está detenida')
  const ultimosSaltos = tiempos.slice(-4).map((t, i, arr) => i ? t - arr[i - 1] : 0).slice(1)
  assert.ok(ultimosSaltos.every(s => s === 60_000), 'la detención prolongada usa 60 s: ' + tiempos.join(','))

  // Llega una posición que demuestra movimiento: el marcador reacciona ya.
  const puntos = h.eventos.puntos.length
  h.canales.emitirPosicion(HOY, punto(120_000, {
    intervalo: 5_000, velocidad: 9, latitud: -28.455, longitud: -65.785,
  }))
  await asentar()
  assert.equal(h.eventos.puntos.length, puntos + 1, 'el punto de movimiento se aplica de inmediato')
  const d = h.diagnostico()
  assert.equal(d.detencionFase, 'ninguna')
  assert.equal(d.movimientoRealtime, true)
  assert.equal(d.esperaProgramada, 30_000, 'vuelve la cadencia económica normal de circulación')
})

test('6A: movimiento observado por HTTP sale de la detención y actualiza la moto', async () => {
  let gpsT = 1_000
  let movido = false
  const h = await montar({
    autoSuscribir: true,
    primero: respuesta(datos({ gps_t: gpsT })),
    responder: () => {
      gpsT += 10_000
      return respuesta(datos({
        gps_t: gpsT,
        cadete_gps_activo: true,
        cadete_coordenadas: movido
          ? { latitud: -28.455, longitud: -65.78 }
          : { latitud: -28.46, longitud: -65.79 },
      }))
    },
  })
  await h.reloj.avanzar(2_500)
  h.canales.emitirPosicion(HOY, punto(4_500, {
    intervalo: 5_000, velocidad: 0, latitud: -28.46, longitud: -65.79,
  }))
  await asentar()
  await h.reloj.avanzar(30_000) // primera consulta: línea base HTTP
  await h.reloj.avanzar(10_000) // segunda consistente: confirma detención
  assert.equal(h.diagnostico().detencionFase, 'confirmada')
  movido = true
  const antes = h.llamadas.length
  await h.reloj.avanzar(45_000)
  assert.equal(h.llamadas.length, antes + 1)
  const d = h.diagnostico()
  assert.equal(d.detencionFase, 'ninguna', 'el desplazamiento HTTP cancela la detención')
  const ultimo = h.eventos.pedidos.at(-1)
  assert.equal(ultimo.contexto.conservarPunto, false, 'actualiza al recibir movimiento por HTTP')
  assert.deepEqual(ultimo.data.cadete_coordenadas, { latitud: -28.455, longitud: -65.78 })
  assert.equal(d.esperaProgramada, 10_000, 'sin Realtime vuelve al respaldo corto para seguir el movimiento')
})

test('6A: primer aviso inmediato, cierre de GPS al quedar sin cadete y restauración al reasignar', async () => {
  let cuerpo = datos({
    gps_t: 1_000,
    cadete_id: 'juan',
    cadete_gps_activo: true,
  })
  let conCanales = true
  const h = await montar({
    autoSuscribir: true,
    primero: respuesta(cuerpo),
    responder: () => respuesta(cuerpo, { canales: conCanales }),
  })
  assert.equal(h.eventos.avisos, 1, 'primer aviso de presencia inmediato tras confirmar viaje y canal')
  assert.equal(h.canales.activos(HOY).length, 1)
  assert.equal(h.canales.activos(MANANA).length, 1)
  assert.equal(h.canales.activos(CANAL_PEDIDO).length, 1)

  // Respuesta válida sin cadete asignado ni canales GPS.
  cuerpo = datos({
    gps_t: 2_000,
    cadete_id: null,
    cadete_nombre: null,
    cadete_gps_activo: false,
    cadete_coordenadas: null,
  })
  conCanales = false
  h.canales.emitirCambio(CANAL_PEDIDO)
  await h.reloj.avanzar(3_200)
  assert.equal(h.canales.activos(HOY).length, 0, 'cierra canal GPS de hoy')
  assert.equal(h.canales.activos(MANANA).length, 0, 'cierra canal GPS de mañana')
  assert.equal(h.canales.activos(CANAL_PEDIDO).length, 1, 'mantiene el canal de cambios del pedido')
  assert.equal(h.eventos.avisos, 1, 'no envía más presencia sin GPS')
  assert.equal(h.diagnostico().cadeteAsignado, null)
  assert.equal(h.diagnostico().esperaProgramada, 30_000, 'sin cadete: respaldo lento mientras el canal de cambios siga vivo')
  const consultas = h.llamadas.length
  await h.reloj.avanzar(60_000)
  assert.equal(h.eventos.avisos, 1, 'suspende presencia durante la espera')
  assert.ok(h.llamadas.length <= consultas + 2, 'no consulta cada 10 s sin cadete')

  // Nuevo cadete asignado: vuelve a escuchar los canales GPS.
  cuerpo = datos({
    gps_t: 4_000,
    cadete_id: 'maria',
    cadete_nombre: 'María',
    cadete_gps_activo: true,
    cadete_coordenadas: { latitud: -28.45, longitud: -65.78 },
  })
  conCanales = true
  h.canales.emitirCambio(CANAL_PEDIDO)
  await h.reloj.avanzar(3_200)
  assert.equal(h.canales.activos(HOY).length, 1)
  assert.equal(h.canales.activos(MANANA).length, 1)
  assert.equal(h.canales.activos(CANAL_PEDIDO).length, 1)
  assert.equal(h.diagnostico().cadeteAsignado, 'maria')
  assert.equal(h.eventos.avisos, 2, 'reanuda la presencia al confirmar el nuevo cadete')
  assert.equal(h.diagnostico().gpsActivoConfirmado, true)

  // Vuelve a preparación: suspende la escucha GPS sin cerrar el canal del pedido.
  cuerpo = datos({
    estado: 'en_cocina',
    gps_t: 5_000,
    cadete_id: 'maria',
    cadete_nombre: 'María',
    cadete_gps_activo: true,
  })
  conCanales = false
  h.canales.emitirCambio(CANAL_PEDIDO)
  await h.reloj.avanzar(3_200)
  assert.equal(h.canales.activos(HOY).length, 0, 'suspende GPS al volver a preparación')
  assert.equal(h.canales.activos(MANANA).length, 0)
  assert.equal(h.canales.activos(CANAL_PEDIDO).length, 1)
  h.control.cerrar()
})

test('6D.3: reasignación a nuevo cadete aplica su posición aunque su gps_t sea anterior al anterior', async () => {
  let cuerpo = datos({ cadete_id: 'juan', gps_t: 1_000, cadete_coordenadas: { latitud: -28.46, longitud: -65.79 } })
  const h = await montar({
    autoSuscribir: true,
    primero: respuesta(cuerpo),
    responder: () => respuesta(cuerpo),
  })
  h.canales.emitirPosicion(HOY, punto(5_000, {
    intervalo: 5_000, velocidad: 8, latitud: -28.465, longitud: -65.785,
  }))
  await asentar()
  assert.equal(h.diagnostico().ultimoSelloGps, 5_000)
  cuerpo = datos({
    cadete_id: 'maria',
    cadete_nombre: 'María',
    gps_t: 1_200,
    cadete_gps_activo: true,
    cadete_coordenadas: { latitud: -28.45, longitud: -65.7 },
  })
  h.canales.emitirCambio(CANAL_PEDIDO)
  await h.reloj.avanzar(3_200)
  const ultimo = h.eventos.pedidos.at(-1)
  assert.equal(h.diagnostico().cadeteAsignado, 'maria')
  assert.equal(ultimo.contexto.conservarPunto, false, 'la nueva asignación no conserva coordenadas del cadete anterior')
  assert.equal(ultimo.contexto.conservarEstadoGps, false)
  assert.equal(ultimo.contexto.marcaGps, 1_200)
  assert.equal(h.diagnostico().ultimoPunto, 1_200)
  assert.deepEqual(ultimo.data.cadete_coordenadas, { latitud: -28.45, longitud: -65.7 })
})

test('6D.3: primera respuesta HTTP tras detención prolongada actualiza la moto y sale del modo detenido', async () => {
  let gpsT = 1_000
  let movido = false
  const h = await montar({
    autoSuscribir: true,
    primero: respuesta(datos({ gps_t: gpsT })),
    responder: () => {
      gpsT += 10_000
      return respuesta(datos({
        gps_t: gpsT,
        cadete_gps_activo: true,
        cadete_coordenadas: movido
          ? { latitud: -28.455, longitud: -65.78 }
          : { latitud: -28.46, longitud: -65.79 },
      }))
    },
  })
  await h.reloj.avanzar(2_500)
  h.canales.emitirPosicion(HOY, punto(4_500, {
    intervalo: 5_000, velocidad: 0, latitud: -28.46, longitud: -65.79,
  }))
  await asentar()
  await h.reloj.avanzar(30_000)
  await h.reloj.avanzar(10_000)
  assert.equal(h.diagnostico().detencionFase, 'confirmada')
  await h.reloj.avanzar(45_000)
  assert.equal(h.diagnostico().detencionProlongada, true)
  const antes = h.llamadas.length
  movido = true
  await h.reloj.avanzar(60_000)
  assert.equal(h.llamadas.length, antes + 1, 'la primera respuesta tras la detención prolongada sale del modo económico')
  const d = h.diagnostico()
  assert.equal(d.detencionFase, 'ninguna')
  const ultimo = h.eventos.pedidos.at(-1)
  assert.equal(ultimo.contexto.conservarPunto, false, 'actualiza la posición real de la moto')
  assert.deepEqual(ultimo.data.cadete_coordenadas, { latitud: -28.455, longitud: -65.78 })
  assert.equal(d.esperaProgramada, 10_000, 'sin Realtime vuelve al respaldo corto')
})
