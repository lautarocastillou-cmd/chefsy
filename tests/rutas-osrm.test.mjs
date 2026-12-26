import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'

if (!globalThis.__chefsyResolverPruebas) {
  globalThis.__chefsyResolverPruebas = true
  const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith('@/')) {
        const rel = specifier.slice(2)
        const destino = path.join(raiz, rel.match(/\.[a-z]+$/i) ? rel : rel + '.ts')
        return nextResolve(pathToFileURL(destino).href, context)
      }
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

const { crearProxyOsrm, PROVEEDORES_OSRM } = await import('../lib/osrm-servidor.ts')
const { crearRecuperadorRuta, esperaReintentoRuta } = await import('../lib/reintento-rutas.ts')
const { PRESUPUESTO_RUTAS, CIRCUITO_RUTAS, parsearRetryAfterMs, normalizarCoordenadasRuta } = await import('../lib/rutas-comun.ts')
const { calcularDistanciaKm, obtenerDistanciaConduccion, solicitarRutaConduccionMovil, obtenerRutaConduccion, obtenerRutaMultiParada, calcularCostoEnvio } = await import('../lib/ubicacion.ts')

const asentar = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve()
}

function crearReloj(inicio = 1_000_000) {
  let ahora = inicio
  let siguienteId = 1
  const tiempos = new Map()
  const api = {
    ahora: () => ahora,
    setTimeout(fn, ms) {
      const id = siguienteId++
      tiempos.set(id, { fn, at: ahora + Math.max(0, Number(ms) || 0) })
      return id
    },
    clearTimeout(id) {
      tiempos.delete(id)
    },
  }
  async function avanzarHasta(destino) {
    let vueltas = 0
    while (true) {
      if (++vueltas > 100_000) throw new Error('bucle de temporizadores')
      let elegido = null
      for (const [id, t] of tiempos) {
        if (!elegido || t.at < elegido.at) elegido = { id, ...t }
      }
      if (!elegido || elegido.at > destino) break
      ahora = Math.max(ahora, elegido.at)
      tiempos.delete(elegido.id)
      elegido.fn()
      await asentar()
    }
    ahora = Math.max(ahora, destino)
    await asentar()
  }
  return {
    api,
    get ahora() { return ahora },
    avanzar: (ms) => avanzarHasta(ahora + ms),
    avanzarHasta,
    pendientes: () => tiempos.size,
  }
}

function crearEntorno(reloj, opciones = {}) {
  let visible = opciones.visibleInicial ?? true
  let online = opciones.onlineInicial ?? true
  let oyentes = null
  const rng = opciones.rng ?? (() => 0.5)
  return {
    entorno: {
      ahora: reloj.api.ahora,
      esVisible: () => visible,
      estaEnLinea: () => online,
      setTimeout: reloj.api.setTimeout,
      clearTimeout: reloj.api.clearTimeout,
      rng,
      suscribirEventos: (o) => {
        oyentes = o
        return () => { oyentes = null }
      },
    },
    setVisible(valor, notificar = true) {
      visible = valor
      if (notificar) oyentes?.alCambiarVisibilidad()
    },
    setOnline(valor, notificar = true) {
      online = valor
      if (notificar) oyentes?.alCambiarConexion()
    },
    notificarVisibilidad() { oyentes?.alCambiarVisibilidad() },
    notificarConexion() { oyentes?.alCambiarConexion() },
  }
}

function diferido() {
  let resolver
  let rechazar
  const promesa = new Promise((res, rej) => { resolver = res; rechazar = rej })
  return { promesa, resolver, rechazar }
}

function respuestaJson(cuerpo, opciones = {}) {
  const status = opciones.status ?? 200
  const cabeceras = Object.fromEntries(
    Object.entries(opciones.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]),
  )
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(nombre) {
        return cabeceras[String(nombre).toLowerCase()] ?? null
      },
    },
    async json() { return cuerpo },
  }
}

function respuestaHtml(status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get() { return null } },
    async json() { throw new SyntaxError('HTML inesperado') },
  }
}

function colgarHastaAbort(signal) {
  return new Promise((_, rechazar) => {
    const abortar = () => rechazar(Object.assign(new Error('abortado'), { name: 'AbortError' }))
    if (signal?.aborted) abortar()
    else signal?.addEventListener('abort', abortar, { once: true })
  })
}

const coordsBase = [[-65.78, -28.46], [-65.77, -28.45]]
const coordsEn = (n) => [[-65.78 - n * 0.001, -28.46], [-65.77 - n * 0.001, -28.45]]
const cuerpoProxy = (coordinates = coordsBase, distance = 1200) => ({ distance, coordinates })
const cuerpoRuta = (opciones = {}) => ({
  code: opciones.code ?? 'Ok',
  routes: opciones.sinRutas ? [] : [{
    distance: opciones.distance ?? 1200,
    geometry: opciones.sinGeometria ? undefined : {
      coordinates: opciones.coordinates ?? coordsBase,
    },
  }],
})
const esPrincipal = (url) => url.includes('routing.openstreetmap.de')

function crearProxy(fetch, reloj, extra = {}) {
  return crearProxyOsrm({
    fetch,
    reloj: reloj.api,
    basePrincipal: PROVEEDORES_OSRM.principal,
    baseRespaldo: PROVEEDORES_OSRM.respaldo,
    ...extra,
  })
}

test('11A.1: proveedor principal exitoso y caché de la instancia', async () => {
  const reloj = crearReloj()
  const llamadas = []
  const proxy = crearProxy(async (url, init) => {
    llamadas.push({ url, signal: init.signal })
    return respuestaJson(cuerpoRuta())
  }, reloj)
  const r1 = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: true })
  assert.equal(r1.estado, 'ok')
  assert.equal(r1.proveedor, 'principal')
  assert.equal(r1.cache, 'MISS')
  assert.equal(r1.distance, 1.2)
  assert.equal(r1.coordinates.length, 2)
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].url, `${PROVEEDORES_OSRM.principal}/route/v1/driving/-65.78,-28.46;-65.77,-28.45?overview=full&geometries=geojson`)

  reloj.avanzar(1000)
  const r2 = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: true })
  assert.equal(r2.estado, 'ok')
  assert.equal(r2.proveedor, 'cache')
  assert.equal(r2.cache, 'HIT')
  assert.equal(llamadas.length, 1)
  assert.equal(proxy.metricas().principalOk, 1)
  assert.equal(proxy.metricas().cacheHits, 1)
})

test('11A.1: principal lento, respaldo efectivo y presupuesto acotado', async () => {
  const reloj = crearReloj()
  const llamadas = []
  const proxy = crearProxy(async (url, init) => {
    llamadas.push(url)
    if (esPrincipal(url)) return colgarHastaAbort(init.signal)
    return respuestaJson(cuerpoRuta({ distance: 1500 }))
  }, reloj)
  const promesa = proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: true })
  await asentar()
  assert.equal(llamadas.length, 1)
  await reloj.avanzar(PRESUPUESTO_RUTAS.proveedorPrincipalMs)
  const resultado = await promesa
  assert.equal(resultado.estado, 'ok')
  assert.equal(resultado.proveedor, 'respaldo')
  assert.equal(resultado.falloPrincipal, 'timeout')
  assert.equal(resultado.intentos, 2)
  assert.equal(resultado.distance, 1.5)
  assert.ok(resultado.duracionMs <= PRESUPUESTO_RUTAS.proxyTotalMs)
  assert.equal(llamadas.length, 2)
  assert.equal(reloj.pendientes(), 0)
})

test('11A.1: error inmediato pasa al respaldo sin consumir la espera y respeta presupuesto absoluto', async () => {
  const reloj = crearReloj()
  const llamadas = []
  const proxy = crearProxy(async (url) => {
    llamadas.push(url)
    if (esPrincipal(url)) throw new Error('red caída')
    return respuestaJson(cuerpoRuta({ distance: 900 }))
  }, reloj)
  const resultado = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: false })
  assert.equal(resultado.estado, 'ok')
  assert.equal(resultado.proveedor, 'respaldo')
  assert.equal(resultado.distance, 0.9)
  assert.equal(llamadas.length, 2)
  assert.equal(resultado.duracionMs, 0)

  const reloj2 = crearReloj()
  const proxy2 = crearProxy((url, init) => colgarHastaAbort(init.signal), reloj2, {
    presupuesto: { proveedorPrincipalMs: 4000, proveedorRespaldoMs: 4000, proxyTotalMs: 3000 },
  })
  const promesa = proxy2.resolverRuta({ coordenadas: coordsBase, conGeometria: false })
  await asentar()
  await reloj2.avanzar(3000)
  const agotado = await promesa
  assert.equal(agotado.estado, 'timeout')
  assert.equal(agotado.duracionMs, 3000)
  assert.equal(reloj2.pendientes(), 0)
})

test('11A.1: ambos proveedores caídos, HTML/JSON inválido y geometría inválida', async () => {
  const reloj = crearReloj()
  let llamadas = 0
  const proxy = crearProxy(async () => {
    llamadas++
    return respuestaJson(null, { status: 500 })
  }, reloj)
  const caido = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: true })
  assert.equal(caido.estado, 'error')
  assert.equal(caido.motivo, 'http')
  assert.equal(caido.intentos, 2)
  assert.equal(llamadas, 2)

  const reloj2 = crearReloj()
  const proxyHtml = crearProxy(async (url) => {
    if (esPrincipal(url)) return respuestaHtml()
    return { ok: true, status: 200, headers: { get: () => null }, async json() { throw new SyntaxError('json') } }
  }, reloj2)
  const invalida = await proxyHtml.resolverRuta({ coordenadas: coordsBase, conGeometria: true })
  assert.equal(invalida.estado, 'error')
  assert.equal(invalida.motivo, 'json')
  assert.equal(proxyHtml.metricas().respuestasInvalidas, 2)

  const reloj3 = crearReloj()
  let intentos = 0
  const proxyGeo = crearProxy(async (url) => {
    intentos++
    if (esPrincipal(url)) {
      return respuestaJson(cuerpoRuta({ sinGeometria: true }))
    }
    return respuestaJson(cuerpoRuta({ coordinates: [[200, -28], [-65.77, -28.45]] }))
  }, reloj3)
  const geoInvalida = await proxyGeo.resolverRuta({ coordenadas: coordsBase, conGeometria: true })
  assert.equal(geoInvalida.estado, 'error')
  assert.equal(geoInvalida.motivo, 'geometria')
  assert.equal(intentos, 2)

  const reloj4 = crearReloj()
  const proxyDist = crearProxy(async () => respuestaJson(cuerpoRuta({ distance: Number.NaN })), reloj4)
  const distanciaInvalida = await proxyDist.resolverRuta({ coordenadas: coordsBase, conGeometria: false })
  assert.equal(distanciaInvalida.estado, 'error')
  assert.equal(distanciaInvalida.motivo, 'distancia')
})

test('11A.1: NoRoute y NoSegment no penalizan circuito ni consultan respaldo', async () => {
  for (const codigo of ['NoRoute', 'NoSegment']) {
    const reloj = crearReloj()
    const llamadas = []
    const proxy = crearProxy(async (url) => {
      llamadas.push(url)
      return respuestaJson({ code: codigo })
    }, reloj)
    const resultado = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: true })
    assert.equal(resultado.estado, 'sin-ruta')
    assert.equal(resultado.permanente, true)
    assert.equal(resultado.motivo, codigo)
    assert.equal(llamadas.length, 1)
    assert.equal(proxy.metricas().fallosPrincipal, 0)
    assert.equal(proxy.estadoCircuitos().principal.fallos, 0)
  }
})

test('11A.1: Retry-After en 429 abre el circuito y luego habilita la sonda', async () => {
  const reloj = crearReloj()
  const llamadas = []
  let principalDisponible = false
  const proxy = crearProxy(async (url) => {
    llamadas.push(esPrincipal(url) ? 'principal' : 'respaldo')
    if (esPrincipal(url)) {
      if (!principalDisponible) return respuestaJson({}, { status: 429, headers: { 'Retry-After': '60' } })
      return respuestaJson(cuerpoRuta())
    }
    return respuestaJson(cuerpoRuta({ distance: 1800 }))
  }, reloj)

  const r1 = await proxy.resolverRuta({ coordenadas: coordsEn(1), conGeometria: false })
  assert.equal(r1.estado, 'ok')
  assert.equal(r1.proveedor, 'respaldo')
  assert.deepEqual(llamadas, ['principal', 'respaldo'])

  reloj.avanzar(1000)
  const r2 = await proxy.resolverRuta({ coordenadas: coordsEn(2), conGeometria: false })
  assert.equal(r2.estado, 'ok')
  assert.equal(r2.proveedor, 'respaldo')
  assert.deepEqual(llamadas, ['principal', 'respaldo', 'respaldo'])

  reloj.avanzar(60_000)
  principalDisponible = true
  const r3 = await proxy.resolverRuta({ coordenadas: coordsEn(3), conGeometria: false })
  assert.equal(r3.estado, 'ok')
  assert.equal(r3.proveedor, 'principal')
  assert.deepEqual(llamadas, ['principal', 'respaldo', 'respaldo', 'principal'])
  assert.equal(proxy.estadoCircuitos().principal.fallos, 0)
})

test('11A.2: circuit breaker, enfriamiento progresivo y recuperación', async () => {
  const reloj = crearReloj()
  const llamadas = []
  let fallarPrincipal = true
  const proxy = crearProxy(async (url) => {
    llamadas.push(esPrincipal(url) ? 'principal' : 'respaldo')
    if (esPrincipal(url)) {
      if (fallarPrincipal) return respuestaJson({}, { status: 503 })
      return respuestaJson(cuerpoRuta())
    }
    return respuestaJson(cuerpoRuta({ distance: 1100 }))
  }, reloj)

  for (let i = 0; i < CIRCUITO_RUTAS.umbralFallos; i++) {
    const r = await proxy.resolverRuta({ coordenadas: coordsEn(10 + i), conGeometria: false })
    assert.equal(r.estado, 'ok')
    assert.equal(r.proveedor, 'respaldo')
  }
  assert.equal(proxy.estadoCircuitos().principal.abiertoHasta, 30_000 + reloj.ahora)

  reloj.avanzar(1000)
  const abierta = await proxy.resolverRuta({ coordenadas: coordsEn(20), conGeometria: false })
  assert.equal(abierta.proveedor, 'respaldo')
  assert.equal(llamadas.filter(x => x === 'principal').length, 3)

  reloj.avanzar(29_000)
  const sondaFallida = await proxy.resolverRuta({ coordenadas: coordsEn(21), conGeometria: false })
  assert.equal(sondaFallida.proveedor, 'respaldo')
  assert.equal(llamadas.filter(x => x === 'principal').length, 4)
  assert.equal(proxy.estadoCircuitos().principal.nivel, 1)

  reloj.avanzar(30_000)
  const sigueAbierta = await proxy.resolverRuta({ coordenadas: coordsEn(22), conGeometria: false })
  assert.equal(sigueAbierta.proveedor, 'respaldo')
  assert.equal(llamadas.filter(x => x === 'principal').length, 4)

  reloj.avanzar(30_000)
  fallarPrincipal = false
  const recuperada = await proxy.resolverRuta({ coordenadas: coordsEn(23), conGeometria: false })
  assert.equal(recuperada.estado, 'ok')
  assert.equal(recuperada.proveedor, 'principal')
  assert.equal(llamadas.filter(x => x === 'principal').length, 5)
  assert.equal(proxy.estadoCircuitos().principal.abiertoHasta, 0)
  assert.equal(proxy.estadoCircuitos().principal.nivel, 0)
})

test('11A.2: una sola sonda concurrente al vencer el circuito', async () => {
  const reloj = crearReloj()
  let llamadasPrincipal = 0
  let llamadasRespaldo = 0
  let sonda = null
  const proxy = crearProxy(async (url) => {
    if (esPrincipal(url)) {
      llamadasPrincipal++
      if (llamadasPrincipal <= 3) return respuestaJson({}, { status: 503 })
      sonda = diferido()
      return sonda.promesa
    }
    llamadasRespaldo++
    return respuestaJson(cuerpoRuta({ distance: 1000 }))
  }, reloj)

  for (let i = 0; i < 3; i++) {
    await proxy.resolverRuta({ coordenadas: coordsEn(30 + i), conGeometria: false })
  }
  reloj.avanzar(30_000)
  const p1 = proxy.resolverRuta({ coordenadas: coordsEn(40), conGeometria: false })
  await asentar()
  assert.equal(llamadasPrincipal, 4)
  const p2 = proxy.resolverRuta({ coordenadas: coordsEn(41), conGeometria: false })
  const p3 = proxy.resolverRuta({ coordenadas: coordsEn(42), conGeometria: false })
  const r2 = await p2
  const r3 = await p3
  assert.equal(r2.proveedor, 'respaldo')
  assert.equal(r3.proveedor, 'respaldo')
  assert.equal(llamadasPrincipal, 4)
  assert.equal(llamadasRespaldo, 5)
  sonda.resolver(respuestaJson(cuerpoRuta()))
  const r1 = await p1
  assert.equal(r1.estado, 'ok')
  assert.equal(r1.proveedor, 'principal')
  assert.equal(proxy.estadoCircuitos().principal.sondaEnCurso, false)
})

test('11A.2/11A.6: ambos circuitos abiertos fallan rápido y sin caché de errores', async () => {
  const reloj = crearReloj()
  let llamadas = 0
  const proxy = crearProxy(async () => {
    llamadas++
    return respuestaJson({}, { status: 500 })
  }, reloj)
  for (let i = 0; i < 3; i++) {
    const r = await proxy.resolverRuta({ coordenadas: coordsEn(50 + i), conGeometria: false })
    assert.equal(r.estado, 'error')
  }
  assert.equal(llamadas, 6)
  const rapida = await proxy.resolverRuta({ coordenadas: coordsEn(60), conGeometria: false })
  assert.equal(rapida.estado, 'circuito')
  assert.equal(rapida.intentos, 0)
  assert.equal(llamadas, 6)
  assert.equal(rapida.duracionMs, 0)
  assert.equal(rapida.retryAfterMs > 0, true)
  assert.equal(proxy.metricas().cacheMiss, 4)
  assert.equal(proxy.metricas().cacheHits, 0)
})

test('11A.1: cancelación voluntaria no penaliza circuito ni consulta respaldo', async () => {
  const reloj = crearReloj()
  const llamadas = []
  const proxy = crearProxy(async (url, init) => {
    llamadas.push(url)
    return colgarHastaAbort(init.signal)
  }, reloj)
  const control = new AbortController()
  const promesa = proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: true, signal: control.signal })
  await asentar()
  assert.equal(llamadas.length, 1)
  control.abort()
  const resultado = await promesa
  assert.equal(resultado.estado, 'cancelada')
  assert.equal(resultado.permanente, true)
  assert.equal(llamadas.length, 1)
  assert.equal(proxy.metricas().canceladas, 1)
  assert.equal(proxy.metricas().fallosPrincipal, 0)
  assert.equal(proxy.estadoCircuitos().principal.fallos, 0)
  assert.equal(reloj.pendientes(), 0)

  const proxyOk = crearProxy(async (url) => {
    if (esPrincipal(url)) return respuestaJson(cuerpoRuta())
    return respuestaJson(cuerpoRuta())
  }, reloj)
  for (let i = 0; i < 4; i++) {
    const r = await proxyOk.resolverRuta({ coordenadas: coordsEn(70 + i), conGeometria: false })
    assert.equal(r.proveedor, 'principal')
  }
})

test('11A.1: respaldo completa dentro del presupuesto antes de cancelar al cliente', async () => {
  const reloj = crearReloj()
  let llamadasRespaldo = 0
  const proxy = crearProxy(async (url, init) => {
    if (esPrincipal(url)) return colgarHastaAbort(init.signal)
    llamadasRespaldo++
    return new Promise((resolver, rechazar) => {
      const t = reloj.api.setTimeout(() => resolver(respuestaJson(cuerpoRuta({ distance: 1300 }))), 500)
      init.signal.addEventListener('abort', () => {
        reloj.api.clearTimeout(t)
        rechazar(Object.assign(new Error('abortado'), { name: 'AbortError' }))
      }, { once: true })
    })
  }, reloj)
  const control = new AbortController()
  const promesa = proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: true, signal: control.signal })
  await asentar()
  await reloj.avanzar(2500)
  assert.equal(llamadasRespaldo, 1)
  await reloj.avanzar(500)
  const resultado = await promesa
  assert.equal(resultado.estado, 'ok')
  assert.equal(resultado.proveedor, 'respaldo')
  assert.equal(resultado.distance, 1.3)
  assert.ok(PRESUPUESTO_RUTAS.clienteIndividualMs > PRESUPUESTO_RUTAS.proxyTotalMs)
  assert.ok(PRESUPUESTO_RUTAS.clienteMultiparadaMs > PRESUPUESTO_RUTAS.clienteIndividualMs)
  control.abort()
  assert.equal(resultado.estado, 'ok')
})

test('11A.5: distancia y geometría usan claves de caché separadas', async () => {
  const reloj = crearReloj()
  let llamadas = 0
  const proxy = crearProxy(async () => {
    llamadas++
    return respuestaJson(cuerpoRuta({ distance: 1400 }))
  }, reloj)
  const distancia1 = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: false })
  assert.equal(distancia1.estado, 'ok')
  assert.equal(distancia1.coordinates, undefined)
  const distancia2 = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: false })
  assert.equal(distancia2.proveedor, 'cache')
  assert.equal(llamadas, 1)

  const geometria1 = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: true })
  assert.equal(geometria1.estado, 'ok')
  assert.equal(geometria1.cache, 'MISS')
  assert.equal(llamadas, 2)
  assert.ok(Array.isArray(geometria1.coordinates))
  const geometria2 = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: true })
  assert.equal(geometria2.proveedor, 'cache')
  assert.equal(geometria2.cache, 'HIT')
  assert.equal(llamadas, 2)

  const distancia3 = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: false })
  assert.equal(distancia3.proveedor, 'cache')
  assert.equal(distancia3.coordinates, undefined)
})

test('11A.1/11A.5: validación de coordenadas y Retry-After inválido', async () => {
  assert.equal(normalizarCoordenadasRuta([[0, 0]]), null)
  assert.equal(normalizarCoordenadasRuta([[181, 0], [0, 0]]), null)
  assert.equal(normalizarCoordenadasRuta([[-65.78, 91], [0, 0]]), null)
  assert.deepEqual(normalizarCoordenadasRuta([[-65.781234, -28.461234], [-65.77, -28.45]]), [
    [-65.78123, -28.46123], [-65.77, -28.45],
  ])
  assert.equal(parsearRetryAfterMs('60', 0), 60_000)
  assert.equal(parsearRetryAfterMs('no-es-fecha', 0), null)
  assert.equal(parsearRetryAfterMs(new Date(70_000).toUTCString(), 10_000), 60_000)
  assert.equal(parsearRetryAfterMs(null, 0), null)

  const reloj = crearReloj()
  const proxy = crearProxy(async (url) => {
    if (esPrincipal(url)) return respuestaJson({}, { status: 429, headers: { 'Retry-After': 'talisman' } })
    return respuestaJson(cuerpoRuta())
  }, reloj)
  const r = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: false })
  assert.equal(r.estado, 'ok')
  assert.equal(r.proveedor, 'respaldo')
  // Retry-After inválido no abre el circuito; el fallo cuenta normalmente.
  assert.equal(proxy.estadoCircuitos().principal.fallos, 1)
})

test('11A.7: caché acotada por tamaño y antigüedad', async () => {
  const reloj = crearReloj()
  let llamadas = 0
  const proxy = crearProxy(async () => {
    llamadas++
    return respuestaJson(cuerpoRuta())
  }, reloj, { cache: { maxEntradas: 2, ttlGeometriaMs: 1000, ttlDistanciaMs: 2000 } })
  await proxy.resolverRuta({ coordenadas: coordsEn(100), conGeometria: false })
  await proxy.resolverRuta({ coordenadas: coordsEn(101), conGeometria: false })
  await proxy.resolverRuta({ coordenadas: coordsEn(102), conGeometria: false })
  // La primera fue desalojada por tamaño.
  const recarga = await proxy.resolverRuta({ coordenadas: coordsEn(100), conGeometria: false })
  assert.equal(recarga.cache, 'MISS')
  assert.equal(llamadas, 4)

  reloj.avanzar(2001)
  const expirada = await proxy.resolverRuta({ coordenadas: coordsEn(102), conGeometria: false })
  assert.equal(expirada.cache, 'MISS')
  assert.equal(llamadas, 5)
})

test('11A.3: recuperador conserva geometría válida ante fallo y reinicia backoff tras éxito', async () => {
  const reloj = crearReloj()
  const entorno = crearEntorno(reloj, { rng: () => 0.5 })
  let llamadas = 0
  let fallar = false
  const aplicadas = []
  const recuperador = crearRecuperadorRuta({
    entorno: entorno.entorno,
    solicitar: async () => {
      llamadas++
      if (fallar) return { ok: false }
      return { ok: true, valor: 'ruta-' + llamadas }
    },
    alExito: valor => aplicadas.push(valor),
  })
  await recuperador.solicitar()
  assert.deepEqual(aplicadas, ['ruta-1'])
  fallar = true
  await recuperador.solicitar()
  assert.deepEqual(aplicadas, ['ruta-1'])
  assert.equal(recuperador.diagnostico().programado, true)
  await reloj.avanzar(3000)
  assert.deepEqual(aplicadas, ['ruta-1'], 'el fallo de recálculo no borra la ruta vigente')
  assert.equal(llamadas, 3)
  fallar = false
  await reloj.avanzar(8000)
  assert.equal(llamadas, 4)
  assert.equal(aplicadas[aplicadas.length - 1], 'ruta-4')
  assert.equal(recuperador.diagnostico().intentosFallidos, 0)
})

test('11A.3/11A.4: invalidar al cambiar viaje descarta respuesta tardía y aplica solo la nueva', async () => {
  const reloj = crearReloj()
  const entorno = crearEntorno(reloj)
  const pendientes = []
  const aplicadas = []
  let descartes = 0
  let llamadas = 0
  const recuperador = crearRecuperadorRuta({
    entorno: entorno.entorno,
    solicitar: (signal) => {
      llamadas++
      const p = diferido()
      pendientes.push({ p, signal })
      return p.promesa
    },
    alExito: valor => aplicadas.push(valor),
    alDescartar: () => { descartes++ },
  })
  const primera = recuperador.solicitar()
  await asentar()
  assert.equal(llamadas, 1)
  recuperador.invalidar()
  assert.equal(pendientes[0].signal.aborted, true)
  pendientes[0].p.resolver({ ok: true, valor: 'geometria-vieja' })
  await primera
  await asentar()
  assert.deepEqual(aplicadas, [])
  assert.equal(descartes, 1)

  const segunda = recuperador.solicitar()
  await asentar()
  assert.equal(llamadas, 2)
  pendientes[1].p.resolver({ ok: true, valor: 'geometria-nueva' })
  await segunda
  assert.deepEqual(aplicadas, ['geometria-nueva'])
  assert.equal(recuperador.diagnostico().generacion, 1)
})

test('11A.3: backoff con jitter acotado y frecuencia sostenida', async () => {
  assert.equal(esperaReintentoRuta(0, () => 0.5), 3000)
  assert.equal(esperaReintentoRuta(1, () => 0.5), 8000)
  assert.equal(esperaReintentoRuta(2, () => 0.5), 20_000)
  assert.equal(esperaReintentoRuta(3, () => 0.5), 52_500)
  assert.equal(esperaReintentoRuta(0, () => 0), 2550)
  assert.equal(esperaReintentoRuta(0, () => 1), 3450)
  assert.equal(esperaReintentoRuta(10, () => 0), 45_000)
  assert.equal(esperaReintentoRuta(10, () => 1), 60_000)

  const reloj = crearReloj()
  const entorno = crearEntorno(reloj, { rng: () => 0.5 })
  const tiempos = []
  const recuperador = crearRecuperadorRuta({
    entorno: entorno.entorno,
    solicitar: async () => {
      tiempos.push(reloj.ahora)
      return { ok: false }
    },
    alExito: () => {},
  })
  const base = reloj.ahora
  await recuperador.solicitar()
  await reloj.avanzar(3000)
  await reloj.avanzar(8000)
  await reloj.avanzar(20_000)
  await reloj.avanzar(52_500)
  assert.deepEqual(tiempos, [base, base + 3000, base + 11_000, base + 31_000, base + 83_500])
  assert.equal(recuperador.diagnostico().intentosFallidos, 5)
  assert.equal(reloj.pendientes(), 1)
})

test('11A.3: respeta Retry-After del servidor antes de reintentar', async () => {
  const reloj = crearReloj()
  const entorno = crearEntorno(reloj, { rng: () => 0.5 })
  const tiempos = []
  const recuperador = crearRecuperadorRuta({
    entorno: entorno.entorno,
    solicitar: async () => {
      tiempos.push(reloj.ahora)
      if (tiempos.length === 1) return { ok: false, retryAfterMs: 60_000, permanente: false }
      return { ok: true, valor: 'ok' }
    },
    alExito: () => {},
  })
  const base = reloj.ahora
  await recuperador.solicitar()
  await reloj.avanzar(59_999)
  assert.equal(tiempos.length, 1)
  await reloj.avanzar(1)
  assert.deepEqual(tiempos, [base, base + 60_000])
  assert.equal(recuperador.diagnostico().necesitaRuta, false)
})

test('11A.3: error permanente no se reintenta', async () => {
  const reloj = crearReloj()
  const entorno = crearEntorno(reloj)
  let llamadas = 0
  const recuperador = crearRecuperadorRuta({
    entorno: entorno.entorno,
    solicitar: async () => {
      llamadas++
      return { ok: false, permanente: true }
    },
    alExito: () => {},
  })
  await recuperador.solicitar()
  assert.equal(recuperador.diagnostico().programado, false)
  await recuperador.solicitar()
  await reloj.avanzar(120_000)
  assert.equal(llamadas, 1)
})

test('11A.3: pestaña oculta suspende temporizadores y al volver reintenta', async () => {
  const reloj = crearReloj()
  const entorno = crearEntorno(reloj, { rng: () => 0.5 })
  let llamadas = 0
  const recuperador = crearRecuperadorRuta({
    entorno: entorno.entorno,
    solicitar: async () => {
      llamadas++
      return { ok: false }
    },
    alExito: () => {},
  })
  await recuperador.solicitar()
  assert.equal(llamadas, 1)
  assert.equal(recuperador.diagnostico().programado, true)
  entorno.setVisible(false)
  assert.equal(recuperador.diagnostico().programado, false)
  assert.equal(reloj.pendientes(), 0)
  await reloj.avanzar(120_000)
  assert.equal(llamadas, 1)
  entorno.setVisible(true)
  await asentar()
  assert.equal(llamadas, 2)
})

test('11A.3: ocultar aborta vuelo en curso y descarta su respuesta', async () => {
  const reloj = crearReloj()
  const entorno = crearEntorno(reloj)
  const pendiente = diferido()
  let llamadas = 0
  const aplicadas = []
  const recuperador = crearRecuperadorRuta({
    entorno: entorno.entorno,
    solicitar: async () => {
      llamadas++
      return pendiente.promesa
    },
    alExito: valor => aplicadas.push(valor),
  })
  const p1 = recuperador.solicitar()
  await asentar()
  entorno.setVisible(false)
  assert.equal(recuperador.diagnostico().enVuelo, false)
  pendiente.resolver({ ok: true, valor: 'tarde' })
  await p1
  await asentar()
  assert.deepEqual(aplicadas, [])
  entorno.setVisible(true)
  await asentar()
  assert.equal(llamadas, 2)
})

test('11A.3: recuperación de conexión reintenta y respeta bloqueo vigente', async () => {
  const reloj = crearReloj()
  const entorno = crearEntorno(reloj, { onlineInicial: true, rng: () => 0.5 })
  let llamadas = 0
  const recuperador = crearRecuperadorRuta({
    entorno: entorno.entorno,
    solicitar: async () => {
      llamadas++
      return { ok: false }
    },
    alExito: () => {},
  })
  await recuperador.solicitar()
  assert.equal(llamadas, 1)
  entorno.setOnline(false)
  assert.equal(recuperador.diagnostico().programado, false)
  await reloj.avanzar(60_000)
  assert.equal(llamadas, 1)
  entorno.setOnline(true)
  await asentar()
  assert.equal(llamadas, 2)

  let llamadas2 = 0
  const entorno2 = crearEntorno(reloj, { onlineInicial: true, rng: () => 0.5 })
  const recuperador2 = crearRecuperadorRuta({
    entorno: entorno2.entorno,
    solicitar: async () => {
      llamadas2++
      if (llamadas2 === 1) return { ok: false, retryAfterMs: 10_000 }
      return { ok: true, valor: 'ok' }
    },
    alExito: () => {},
  })
  await recuperador2.solicitar()
  entorno2.setOnline(false)
  entorno2.setOnline(true)
  await asentar()
  assert.equal(llamadas2, 1, 'respeta Retry-After al recuperar conexión')
  await reloj.avanzar(10_000)
  assert.equal(llamadas2, 2)
})

test('11A.3: GPS frecuente no dispara solicitudes adicionales', async () => {
  const reloj = crearReloj()
  const entorno = crearEntorno(reloj, { rng: () => 0.5 })
  let llamadas = 0
  const pendiente = diferido()
  const recuperador = crearRecuperadorRuta({
    entorno: entorno.entorno,
    solicitar: () => {
      llamadas++
      return pendiente.promesa
    },
    alExito: () => {},
  })
  const solicitudes = Array.from({ length: 12 }, () => recuperador.solicitar())
  await asentar()
  assert.equal(llamadas, 1)
  pendiente.resolver({ ok: true, valor: 'ruta' })
  await Promise.all(solicitudes)
  await asentar()
  assert.equal(recuperador.diagnostico().programado, false)

  let reintentos = 0
  const entorno2 = crearEntorno(reloj, { rng: () => 0.5 })
  const recuperador2 = crearRecuperadorRuta({
    entorno: entorno2.entorno,
    solicitar: async () => {
      reintentos++
      return { ok: false }
    },
    alExito: () => {},
  })
  await recuperador2.solicitar()
  assert.equal(reintentos, 1)
  assert.equal(recuperador2.diagnostico().programado, true)
  for (let i = 0; i < 1_000; i++) await recuperador2.solicitar()
  await reloj.avanzar(2999)
  assert.equal(reintentos, 1, 'el backoff no se adelanta por notificaciones repetidas')
  await reloj.avanzar(1)
  assert.equal(reintentos, 2)
})

test('11A.3: cierre de viaje durante una solicitud aborta y no reintenta', async () => {
  const reloj = crearReloj()
  const entorno = crearEntorno(reloj)
  const pendiente = diferido()
  let llamadas = 0
  const aplicadas = []
  const recuperador = crearRecuperadorRuta({
    entorno: entorno.entorno,
    solicitar: (signal) => {
      llamadas++
      pendiente.signal = signal
      return pendiente.promesa
    },
    alExito: valor => aplicadas.push(valor),
  })
  const p = recuperador.solicitar()
  await asentar()
  recuperador.detener()
  assert.equal(pendiente.signal.aborted, true)
  pendiente.resolver({ ok: true, valor: 'tarde' })
  await p
  await asentar()
  assert.deepEqual(aplicadas, [])
  assert.equal(recuperador.diagnostico().activo, false)
  await recuperador.solicitar()
  await reloj.avanzar(120_000)
  assert.equal(llamadas, 1)
  assert.equal(reloj.pendientes(), 0)
})

test('11A.5: dos consumidores comparten consulta; uno cancela y el otro obtiene la ruta', async () => {
  const fetchOriginal = globalThis.fetch
  let llamadas = 0
  let senalInterna = null
  const pendiente = diferido()
  globalThis.fetch = (url, init) => {
    llamadas++
    senalInterna = init?.signal
    return pendiente.promesa
  }
  try {
    const a = { latitud: -28.46, longitud: -65.50 }
    const b = { latitud: -28.45, longitud: -65.49 }
    const c1 = new AbortController()
    const p1 = obtenerRutaConduccion(a, b, c1.signal)
    const p2 = obtenerRutaConduccion(a, b)
    await asentar()
    assert.equal(llamadas, 1)
    c1.abort()
    await assert.rejects(p1, { name: 'AbortError' })
    assert.equal(senalInterna.aborted, false, 'cancelar uno no aborta la consulta compartida')
    pendiente.resolver(respuestaJson(cuerpoProxy([[-65.50, -28.46], [-65.49, -28.45]])))
    const r2 = await p2
    assert.ok(r2 && r2.puntos.length >= 2)
    assert.equal(llamadas, 1)
  } finally {
    globalThis.fetch = fetchOriginal
  }
})

test('11A.5: dos consumidores cancelan y se cancela la solicitud compartida', async () => {
  const fetchOriginal = globalThis.fetch
  let llamadas = 0
  let senalInterna = null
  globalThis.fetch = (url, init) => new Promise((_, rechazar) => {
    llamadas++
    senalInterna = init?.signal
    const abortar = () => rechazar(Object.assign(new Error('abortado'), { name: 'AbortError' }))
    if (senalInterna?.aborted) abortar()
    else senalInterna?.addEventListener('abort', abortar, { once: true })
  })
  try {
    const a = { latitud: -28.46, longitud: -65.40 }
    const b = { latitud: -28.45, longitud: -65.39 }
    const c1 = new AbortController()
    const c2 = new AbortController()
    const p1 = obtenerRutaConduccion(a, b, c1.signal)
    const p2 = obtenerRutaConduccion(a, b, c2.signal)
    await asentar()
    assert.equal(llamadas, 1)
    c1.abort()
    await assert.rejects(p1, { name: 'AbortError' })
    assert.equal(senalInterna.aborted, false)
    c2.abort()
    await assert.rejects(p2, { name: 'AbortError' })
    assert.equal(senalInterna.aborted, true)
    await asentar()
  } finally {
    globalThis.fetch = fetchOriginal
  }
})

test('11A.5: caché cliente evita duplicados, no guarda errores y expira', async () => {
  const fetchOriginal = globalThis.fetch
  const dateOriginal = Date.now
  let ahora = dateOriginal()
  Date.now = () => ahora
  let llamadas = 0
  let respuesta = respuestaJson(cuerpoProxy([[-65.30, -28.46], [-65.29, -28.45]]))
  globalThis.fetch = async () => {
    llamadas++
    return respuesta
  }
  try {
    const a = { latitud: -28.46, longitud: -65.30 }
    const b = { latitud: -28.45, longitud: -65.29 }
    const r1 = await obtenerRutaConduccion(a, b)
    assert.ok(r1 && r1.puntos.length >= 2)
    const r2 = await obtenerRutaConduccion(a, b)
    assert.ok(r2 && r2.puntos.length >= 2)
    assert.equal(llamadas, 1)

    ahora += 300_001
    await obtenerRutaConduccion(a, b)
    assert.equal(llamadas, 2)

    respuesta = respuestaJson(cuerpoProxy([]))
    const a2 = { latitud: -28.46, longitud: -65.20 }
    const b2 = { latitud: -28.45, longitud: -65.19 }
    assert.equal(await obtenerRutaConduccion(a2, b2), null)
    assert.equal(await obtenerRutaConduccion(a2, b2), null)
    assert.equal(llamadas, 4, 'una respuesta inválida no se cachea como ruta exitosa')
  } finally {
    globalThis.fetch = fetchOriginal
    Date.now = dateOriginal
  }
})

test('11A.7: rutas multiparada mantienen contrato y usan el proxy', async () => {
  const fetchOriginal = globalThis.fetch
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(String(url))
    return respuestaJson(cuerpoProxy(
      [[-65.60, -28.30], [-65.595, -28.295], [-65.59, -28.29]],
      2.5,
    ))
  }
  try {
    const waypoints = [
      { latitud: -28.30, longitud: -65.60 },
      { latitud: -28.295, longitud: -65.595 },
      { latitud: -28.29, longitud: -65.59 },
    ]
    const ruta = await obtenerRutaMultiParada(waypoints)
    assert.ok(ruta && ruta.puntos.length >= 2)
    assert.equal(ruta.distanciaKm, 2.5)
    assert.equal(urls.length, 1)
    const url = new URL(urls[0], 'http://localhost')
    assert.equal(url.pathname, '/api/resolve-maps')
    assert.equal(url.searchParams.get('puntos'), '-65.6,-28.3;-65.595,-28.295;-65.59,-28.29')
    assert.equal(url.searchParams.get('geometria'), 'true')

    const dos = await obtenerRutaMultiParada(waypoints.slice(0, 2))
    assert.ok(dos && dos.puntos.length >= 2)
    assert.equal(urls.length, 2)
    const url2 = new URL(urls[1], 'http://localhost')
    assert.equal(url2.searchParams.get('origenLon'), '-65.6')
    assert.equal(url2.searchParams.get('destinoLat'), '-28.295')
    assert.equal(url2.searchParams.get('geometria'), 'true')
  } finally {
    globalThis.fetch = fetchOriginal
  }
})

test('11A.7: cálculo de precios de envío permanece intacto', () => {
  assert.equal(calcularCostoEnvio(0), 1500)
  assert.equal(calcularCostoEnvio(1), 1500)
  assert.equal(calcularCostoEnvio(1.01), 2000)
  assert.equal(calcularCostoEnvio(2), 2000)
  assert.equal(calcularCostoEnvio(2.01), 2500)
  assert.equal(calcularCostoEnvio(3), 2500)
  assert.equal(calcularCostoEnvio(3.01), 3500)
  assert.equal(calcularCostoEnvio(4), 3500)
  assert.equal(calcularCostoEnvio(4.01), 4000)
  assert.equal(calcularCostoEnvio(5), 4000)
  assert.equal(calcularCostoEnvio(5.01), 4500)
  assert.equal(calcularCostoEnvio(6), 4500)
  assert.equal(calcularCostoEnvio(6.01), 5000)
  assert.equal(calcularCostoEnvio(7), 5000)
  assert.equal(calcularCostoEnvio(7.01), 5500)
  assert.equal(calcularCostoEnvio(8), 5500)
  assert.equal(calcularCostoEnvio(8.01), 6000)
  assert.equal(calcularCostoEnvio(20), 6000)
})

test('11A.4/11A.7: mapas reales integran recuperador, invalidación y sin OSRM directo', async () => {
  const leer = (ruta) => fs.readFile(new URL(ruta, import.meta.url), 'utf8')
  const [seguimiento, torreLeaflet, torreMapLibre, modal, rutaApi, servidor] = await Promise.all([
    leer('../components/ubicacion/MapaSeguimiento.tsx'),
    leer('../components/torre-control/MapaGlobalLeaflet.tsx'),
    leer('../components/torre-control/MapaGlobalMapLibre.tsx'),
    leer('../components/cadeteria/ModalBreadcrumbTrail.tsx'),
    leer('../app/api/resolve-maps/route.ts'),
    leer('../lib/osrm-servidor.ts'),
  ])
  assert.match(seguimiento, /crearRecuperadorRuta/)
  assert.match(seguimiento, /solicitarRutaConduccion/)
  assert.match(seguimiento, /identidadRutaRef/)
  assert.match(seguimiento, /cambioIdentidad[\s\S]{0,180}rutaGeometriaRef\.current = \[\]/)
  assert.match(seguimiento, /recuperador.detener()/)
  assert.doesNotMatch(seguimiento, /Date.now()-ultimoRecalculoRef.current>30000/)
  assert.match(torreLeaflet, /crearRecuperadorRuta/)
  assert.match(torreLeaflet, /solicitarRutaConduccion/)
  assert.match(torreLeaflet, /detenerRecuperadorRuta/)
  assert.match(torreLeaflet, /if \(!mismoTramo\) \{[\s\S]{0,180}delete rutasGeometriaRef\.current/)
  assert.doesNotMatch(torreLeaflet, /!hayGeometria && !haySolicitudEnCurso && tiempoDesdeUltimaSolicitud>=30000/)
  assert.match(torreMapLibre, /crearRecuperadorRuta/)
  assert.match(torreMapLibre, /solicitarRutaConduccion/)
  assert.match(torreMapLibre, /if \(itinerarioCambio\) \{[\s\S]{0,180}delete geometriaRutaRef\.current/)
  assert.doesNotMatch(torreMapLibre, /!tieneGeometria && !haySolicitudEnCurso/)
  assert.doesNotMatch(modal, /router\.project-osrm\.org/)
  assert.match(modal, /obtenerRutaConduccion/)
  assert.match(modal, /controladorRuta\.abort()/)
  assert.doesNotMatch(seguimiento, /routing\.openstreetmap\.de|router\.project-osrm\.org/)
  assert.doesNotMatch(torreLeaflet, /routing\.openstreetmap\.de|router\.project-osrm\.org/)
  assert.doesNotMatch(torreMapLibre, /routing\.openstreetmap\.de|router\.project-osrm\.org/)
  assert.match(rutaApi, /X-Chefsy-Ruta-Proveedor/)
  assert.match(rutaApi, /X-Chefsy-Cache/)
  assert.match(rutaApi, /Server-Timing/)
  assert.match(rutaApi, /private, max-age=/)
  assert.match(servidor, /routing\.openstreetmap\.de/)
  assert.match(servidor, /router\.project-osrm\.org/)
  assert.doesNotMatch(servidor, /127\.0\.0\.1:5000/)
})

test('11A: una respuesta previa no anula Retry-After ni se recorta a 120 s', async () => {
  const reloj = crearReloj()
  const tardia = diferido()
  let n = 0
  const proxy = crearProxy(async url => {
    if (!esPrincipal(url)) return respuestaJson(cuerpoRuta())
    n++
    if (n === 1) return tardia.promesa
    return respuestaJson({}, { status: 429, headers: { 'Retry-After': '300' } })
  }, reloj)
  const pedir = i => proxy.resolverRuta({ coordenadas: coordsEn(i), conGeometria: false })
  const primera = pedir(1)
  await pedir(2)
  tardia.resolver(respuestaJson(cuerpoRuta()))
  await primera
  await reloj.avanzar(121_000)
  assert.equal((await pedir(3)).proveedor, 'respaldo')
  assert.equal(n, 2)
})

test('11A: dos 429 informan la primera reapertura desde la primera falla', async () => {
  const reloj = crearReloj()
  const proxy = crearProxy(async url => respuestaJson({}, {
    status: 429, headers: { 'Retry-After': esPrincipal(url) ? '240' : '180' },
  }), reloj)
  const resultado = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: true })
  assert.equal(resultado.retryAfterMs, 180_000)
})

test('11A: NoSegment HTTP 400 bloquea el origen hasta que se aleje el cadete', async t => {
  const reloj = crearReloj()
  const proxy = crearProxy(async () => respuestaJson({code:'NoSegment'}, {status:400}), reloj)
  const fallo = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria: true })
  assert.equal(fallo.estado, 'sin-ruta')
  let n = 0
  t.mock.method(globalThis, 'fetch', async () => ++n === 1
    ? respuestaJson({}, {status:502, headers:{'X-Chefsy-Ruta-Estado':fallo.estado,'X-Chefsy-Ruta-Permanente':'1'}})
    : respuestaJson(cuerpoProxy()))
  let origen = { latitud:-28.432, longitud:-65.721 }
  const destino = { latitud:-28.44, longitud:-65.73 }
  let exitos = 0
  const rec = crearRecuperadorRuta({
    entorno: crearEntorno(reloj).entorno,
    solicitar: signal => solicitarRutaConduccionMovil(() => ({ origen, destino }), signal),
    alExito: () => { exitos++ },
  })
  await rec.solicitar()
  origen = {...origen, latitud:-28.4321}
  for (let i=0;i<20;i++) rec.revisarOrigen()
  assert.equal(reloj.pendientes(),0)
  origen = {...origen, latitud:-28.433}
  rec.revisarOrigen()
  await reloj.avanzar(9999)
  assert.equal(n,1)
  await reloj.avanzar(1)
  await asentar()
  assert.equal(n,2)
  assert.equal(exitos,1)
  rec.detener()
})

test('11A: coordenadas nulas no se convierten en un punto de longitud cero', async () => {
  assert.equal(normalizarCoordenadasRuta([[null,1],[1,2]]),null)
  const proxy = crearProxy(async url => respuestaJson(cuerpoRuta({
    coordinates: esPrincipal(url) ? [[null,1],[1,2]] : coordsBase,
  })),crearReloj())
  const resultado = await proxy.resolverRuta({ coordenadas: coordsBase, conGeometria:true })
  assert.equal(resultado.proveedor,'respaldo')
})

test('11A: un AbortError de transporte sin cancelar el consumidor se recupera', async () => {
  const reloj = crearReloj()
  let n = 0
  const rec = crearRecuperadorRuta({
    entorno: crearEntorno(reloj).entorno,
    solicitar: async () => {
      if (!n++) throw new DOMException('timeout','AbortError')
      return {ok:true,valor:1}
    },
    alExito: () => {},
  })
  await rec.solicitar()
  await reloj.avanzar(3000)
  assert.equal(n,2)
  rec.detener()
})

test('11A: el plazo de distancia rige aun con una senal externa y conserva el fallback', async t => {
  const origen = { latitud:-28.432, longitud:-65.721 }
  const destino = { latitud:-28.44, longitud:-65.73 }
  const control = new AbortController()
  let interna
  t.mock.timers.enable({apis:['setTimeout']})
  t.mock.method(globalThis, 'fetch', (_, {signal}) => {
    interna = signal
    return colgarHastaAbort(signal)
  })
  const distancia = obtenerDistanciaConduccion(origen, destino, control.signal)
  t.mock.timers.tick(PRESUPUESTO_RUTAS.clienteDistanciaMs)
  assert.equal(interna.aborted, true)
  assert.equal(control.signal.aborted, false)
  assert.equal(await distancia, calcularDistanciaKm(origen, destino) * 1.25)
})

test('11A: una excepcion sincrona no deja el recuperador ocupado', async () => {
  const reloj = crearReloj()
  let n = 0
  const rec = crearRecuperadorRuta({
    entorno: crearEntorno(reloj).entorno,
    solicitar: () => {
      if (!n++) throw new Error('transporte')
      return Promise.resolve({ok:true,valor:1})
    },
    alExito: () => {},
  })
  await rec.solicitar()
  assert.equal(rec.diagnostico().enVuelo,false)
  await reloj.avanzar(3000)
  assert.equal(n,2)
  rec.detener()
})
