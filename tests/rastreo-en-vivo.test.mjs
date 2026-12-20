import test from 'node:test'
import assert from 'node:assert/strict'
import { crearReproductorGps, prepararTrayecto } from '../lib/trayecto-gps.ts'
import { leerCanalesEnVivo, leerPuntoEnVivo, sincronizarCanales } from '../lib/rastreo-en-vivo.ts'
import { crearContadorRealtime } from '../lib/monitor-consumo.ts'

// Una moto a 40 km/h recorre 27,8 m entre dos muestras de 2,5 s. El circuito
// completo de un viaje corto: arranca, dobla, frena en un semáforo, sigue.
const origen = [-28.46, -65.79]
const metroLat = 1 / 111320
const punto = (metros, lng = origen[1]) => [origen[0] + metros * metroLat, lng]

test('con puntos cada 2,5 s la moto avanza en cada cuadro, sin quedarse quieta ni saltar', () => {
  // Es la cadencia real de la app del cadete: una muestra cada 2,5 s. A 36 km/h
  // son 25 m por muestra. Un cuadro de pantalla son 20 ms (el reproductor dibuja
  // cada 15 ms, redondeado acá a 20 para que entre exacto).
  const gps = crearReproductorGps(origen, 1000)
  const MUESTRA = 2500, CUADRO = 20
  let anterior = origen[0]
  let quietos = 0, saltos = 0
  for (let i = 0; i < 40; i++) {
    const objetivo = origen[0] + (i + 1) * MUESTRA * 0.01 / 111320
    assert.equal(gps.agregar([objetivo, origen[1]], 1000 + (i + 1) * MUESTRA, i * MUESTRA), true, 'toda la muestra entra')
    for (let t = CUADRO; t <= MUESTRA; t += CUADRO) {
      const estado = gps.avanzar(i * MUESTRA + t)
      if (!estado || estado.final) { quietos++; continue }
      const paso = (estado.punto[0] - anterior) * 111320
      if (paso > 1) saltos++
      assert.ok(estado.punto[0] >= anterior - 1e-12, 'nunca retrocede')
      anterior = estado.punto[0]
    }
  }
  // 40 muestras × 2,5 s = 100 s de viaje a 36 km/h = 1 km.
  assert.equal(saltos, 0, 'ningún salto de más de un metro entre cuadros')
  assert.ok(quietos <= 40, 'a lo sumo un cuadro quieto por muestra, al completar cada tramo')
  const recorridoKm = (anterior - origen[0]) * 111320 / 1000
  assert.ok(recorridoKm > 0.99 && recorridoKm < 1.0, 'recorrió el km completo, apenas por detrás del GPS real: ' + recorridoKm.toFixed(3))
})

test('dobla en una esquina avanzando parejo, sin quedarse quieta ni saltar', () => {
  // Como en producción: la marca de tiempo del GPS y el reloj de la pantalla
  // avanzan juntos. La moto va 50 m al Norte, dobla y sigue 50 m al Este.
  const cos = Math.cos(origen[0] * Math.PI / 180)
  const al = (norte, este) => [origen[0] + norte * metroLat, origen[1] + este / (111320 * cos)]
  const gps = crearReproductorGps(origen, 1000)
  const muestras = [al(25, 0), al(50, 0), al(50, 25), al(50, 50)]
  let pantalla = 0, anterior = origen, maxPaso = 0, quietos = 0
  for (const [i, p] of muestras.entries()) {
    assert.equal(gps.agregar(p, 1000 + (i + 1) * 2500, pantalla), true)
    for (let t = 16; t <= 2500; t += 16) {
      pantalla += 16
      const e = gps.avanzar(pantalla)
      if (!e || e.final) { quietos++; if (e) anterior = e.punto; continue }
      const paso = Math.hypot(e.punto[0] - anterior[0], (e.punto[1] - anterior[1]) * cos) * 111320
      maxPaso = Math.max(maxPaso, paso)
      anterior = e.punto
    }
  }
  assert.equal(quietos, 0, 'nunca se queda quieta mientras llegan muestras')
  assert.ok(maxPaso < 0.5, 'paso parejo por cuadro: ' + maxPaso.toFixed(3) + ' m')
  // Termina en la última muestra, apenas por detrás (el colchón que evita saltos).
  const distancia = Math.hypot(anterior[0] - al(50, 50)[0], (anterior[1] - al(50, 50)[1]) * cos) * 111320
  assert.ok(distancia < 4, 'a menos de 4 m de la última lectura: ' + distancia.toFixed(2))
})

test('una lectura aislada que implica un salto imposible se retiene hasta que otra la confirme', () => {
  // 400 m en 5 s son 288 km/h: la moto no puede haberlos recorrido.
  const gps = crearReproductorGps(origen, 1000)
  assert.equal(gps.agregar(punto(400), 6000, 5000), false, 'no se dibuja un salto inverosímil')
  assert.equal(gps.pendiente(), false)
  // La lectura siguiente, cerca del salto, lo confirma: era real (volvió la señal).
  assert.equal(gps.agregar(punto(420), 8500, 5000), true)
  assert.equal(gps.pendiente(), true)
})

test('el reproductor avisa si queda movimiento pendiente', () => {
  const gps = crearReproductorGps(origen, 1000)
  assert.equal(gps.pendiente(), false)
  assert.ok(gps.agregar(punto(28), 3500, 10_000))
  assert.equal(gps.pendiente(), true)
  for (let t = 10_016; t < 20_000 && gps.pendiente(); t += 16) gps.avanzar(t)
  assert.equal(gps.pendiente(), false)
})

test('sigue pegado a la calle cuando la lectura cae cerca de la ruta', () => {
  const esquina = punto(100)
  const fin = punto(100, origen[1] + 100 / (111320 * Math.cos(origen[0] * Math.PI / 180)))
  // Lectura con 8 m de error lateral: está a menos de 15 m de la calle.
  const lecturaFinal = [fin[0] - 8 * metroLat, fin[1]]
  const t = prepararTrayecto(origen, lecturaFinal, [origen, esquina, fin], 0)
  assert.ok(Math.abs(t.posicion(0.25)[1] - origen[1]) * 111320 < 2, 'va recto por la primera calle')
  assert.ok(Math.abs(t.posicion(0.5)[0] - esquina[0]) * 111320 < 12, 'dobla por la esquina')
})

// ── Punto que llega por el canal ──────────────────────────────────────────────

test('un punto del canal se valida entero antes de tocar el mapa', () => {
  const valido = { latitud: -28.46, longitud: -65.79, t: 1700000000000, rumbo: 90, velocidad: 11.1, precision: 5, cadete_id: 'Juan' }
  assert.deepEqual(leerPuntoEnVivo(valido), { ...valido, cadete_id: 'juan', intervalo: null })
  for (const roto of [
    null, undefined, 'texto', 42,
    { ...valido, latitud: 'x' }, { ...valido, latitud: 91 }, { ...valido, longitud: 181 },
    { ...valido, t: NaN }, { ...valido, cadete_id: '' }, { ...valido, cadete_id: 7 },
  ]) assert.equal(leerPuntoEnVivo(roto), null)
  // Los opcionales ausentes o basura quedan en null y no rompen el punto.
  assert.deepEqual(leerPuntoEnVivo({ latitud: 1, longitud: 2, t: 3, cadete_id: 'a', rumbo: 'norte', velocidad: Infinity }),
    { latitud: 1, longitud: 2, t: 3, rumbo: null, velocidad: null, precision: null, cadete_id: 'a', intervalo: null })
})

test('la cadencia declarada viaja con el punto y se valida', () => {
  const base = { latitud: 1, longitud: 2, t: 3, cadete_id: 'a' }
  assert.equal(leerPuntoEnVivo({ ...base, intervalo: 15000 }).intervalo, 15000)
  assert.equal(leerPuntoEnVivo({ ...base, intervalo: 2500 }).intervalo, 2500)
  assert.equal(leerPuntoEnVivo({ ...base, intervalo: 10 }).intervalo, null, 'fuera de rango se descarta')
})

test('bloque 5: la sincronización de canales agrega los nuevos y retira los vencidos', () => {
  assert.deepEqual(sincronizarCanales([], ['a', 'b']), { agregar: ['a', 'b'], quitar: [] })
  assert.deepEqual(sincronizarCanales(['a', 'b'], ['b', 'c']), { agregar: ['c'], quitar: ['a'] })
  assert.deepEqual(sincronizarCanales(['a', 'b'], ['b', 'a']), { agregar: [], quitar: [] })
  assert.deepEqual(sincronizarCanales(['a'], []), { agregar: [], quitar: [] }, 'sin nombres conocidos no se toca nada')
  assert.deepEqual(sincronizarCanales([], ['a', 'a']), { agregar: ['a'], quitar: [] }, 'sin duplicados')
})

test('sólo se escuchan nombres de canal con la forma que arma el servidor', () => {
  assert.deepEqual(leerCanalesEnVivo('chefsy-vivo-abc123_-XYZ, chefsy-vivo-otro'), ['chefsy-vivo-abc123_-XYZ', 'chefsy-vivo-otro'])
  assert.deepEqual(leerCanalesEnVivo('chefsy-vivo-a,chefsy-vivo-a'), ['chefsy-vivo-a'], 'sin duplicados')
  for (const malo of ['', null, undefined, 'chefsy-pedidos', 'chefsy-vivo-', 'chefsy-vivo-con espacio', 'chefsy-vivo-' + 'a'.repeat(40), 'chefsy-vivo-<script>']) {
    assert.deepEqual(leerCanalesEnVivo(malo), [], 'no escucha: ' + malo)
  }
})

// ── Presupuesto global por bloques ─────────────────────────────────────────────

test('reserva un bloque, descuenta por categoría y distingue publicado de descontado', async () => {
  let reservas = 0
  const reservar = async (categoria, unidades) => {
    reservas++
    assert.equal(categoria, 'gps')
    assert.ok(unidades >= 1000)
    return 1000
  }
  const contador = crearContadorRealtime(reservar)
  assert.deepEqual(await contador.emitir(async () => {}, 1, 'gps'), { descontado: true, publicado: true })
  assert.equal(reservas, 1)
  let r = contador.resumen()
  assert.equal(r.categorias.gps.reservado, 1000)
  assert.equal(r.categorias.gps.usado, 3, 'un tema publicado estima 3 mensajes')
  assert.equal(r.categorias.gps.saldo, 997)
  assert.equal(r.mensajesEstimados, 3)
  assert.equal(r.modo, 'normal')
  await contador.emitir(async () => {}, 1, 'gps')
  assert.equal(reservas, 1, 'el segundo aviso usa el saldo local')
  assert.deepEqual(
    await contador.emitir(async () => { throw new Error('sin red') }, 1, 'gps'),
    { descontado: true, publicado: false })
  r = contador.resumen()
  assert.equal(r.publicacionesFallidas, 1)
  assert.equal(r.publicacionesExitosas, 2)
  assert.equal(r.categorias.gps.usado, 9)
})

test('sin presupuesto global no descuenta ni publica, y no insiste por cada punto', async () => {
  let llamadas = 0
  const contador = crearContadorRealtime(async () => {
    llamadas++
    return { otorgado: 0, reservadoGlobal: 800000, presupuesto: 800000 }
  })
  assert.deepEqual(await contador.emitir(async () => {}, 1, 'gps'), { descontado: false, publicado: false })
  for (let i = 0; i < 99; i++) {
    assert.deepEqual(await contador.emitir(async () => {}, 1, 'gps'), { descontado: false, publicado: false })
  }
  assert.equal(llamadas, 1, 'agotado el presupuesto no se consulta la RPC por punto')
  const r = contador.resumen()
  assert.equal(r.publicacionesEvitadas, 100)
  assert.equal(r.categorias.gps.usado, 0)
  assert.equal(r.modo, 'limite')
})

test('RPC caída: el GPS no se otorga presupuesto local, operaciones sí con tope', async () => {
  const contador = crearContadorRealtime(async () => { throw new Error('rpc caida') })
  assert.deepEqual(await contador.emitir(async () => {}, 1, 'gps'), { descontado: false, publicado: false })
  assert.deepEqual(await contador.emitir(async () => {}, 1, 'operaciones'), { descontado: true, publicado: true })
  const r = contador.resumen()
  assert.equal(r.respaldoLocal, true)
  assert.equal(r.categorias.gps.reservado, 0)
  assert.equal(r.categorias.operaciones.reservado, 1000)
})

test('el modo se calcula contra el total global que devuelve la reserva', async () => {
  const contador = crearContadorRealtime(async () => ({
    otorgado: 1000,
    reservadoGlobal: 700000,
    presupuesto: 800000,
  }))
  await contador.emitir(async () => {}, 1, 'gps')
  const r = contador.resumen()
  assert.equal(r.categorias.gps.reservadoGlobal, 700000)
  assert.equal(r.categorias.gps.restanteGlobal, 100000)
  assert.equal(contador.modo('gps'), 'ahorro')
  assert.equal(r.modo, 'ahorro')
})

test('ocho instancias convergen al límite cuando el presupuesto global se agota', async () => {
  let totalGlobal = 700000
  const reservar = async () => {
    totalGlobal = Math.min(800000, totalGlobal + 100000)
    return { otorgado: 1000, reservadoGlobal: totalGlobal, presupuesto: 800000 }
  }
  const instancias = Array.from({ length: 8 }, () => crearContadorRealtime(reservar))
  for (const instancia of instancias) {
    // Cada una reserva su bloque y aprende el total global de ese momento.
    await instancia.emitir(async () => {}, 1, 'gps')
  }
  assert.equal(totalGlobal, 800000)
  // Al agotar cada una su saldo local y pedir una nueva reserva, todas
  // aprenden el total global y convergen al límite, sin pasarse del tope.
  for (const instancia of instancias) {
    for (let i = 0; i < 340; i++) await instancia.emitir(async () => {}, 1, 'gps')
    assert.equal(instancia.modo('gps'), 'limite')
    assert.equal(instancia.resumen().categorias.gps.reservadoGlobal, 800000)
  }
})

test('al cambiar de mes el contador local se reinicia', async () => {
  let ahora = Date.UTC(2026, 11, 1, 12)
  const contador = crearContadorRealtime(async () => 1000, () => ahora)
  await contador.emitir(async () => {}, 1, 'gps')
  assert.equal(contador.resumen().categorias.gps.reservado, 1000)
  ahora = Date.UTC(2027, 0, 1, 12)
  const r = contador.resumen()
  assert.equal(r.categorias.gps.reservado, 0)
  assert.equal(r.categorias.gps.usado, 0)
  assert.equal(r.modo, 'normal')
  assert.equal(r.publicacionesExitosas, 0)
})
test('cien pedidos simultáneos al agotarse consultan la RPC una sola vez', async () => {
  let llamadas = 0
  const contador = crearContadorRealtime(async () => {
    llamadas++
    return { otorgado: 0, reservadoGlobal: 800000, presupuesto: 800000 }
  })
  const resultados = await Promise.all(
    Array.from({ length: 100 }, () => contador.emitir(async () => {}, 1, 'gps')))
  assert.ok(resultados.every((r) => r.descontado === false && r.publicado === false))
  assert.equal(llamadas, 1, 'el bloqueo se rechequea dentro de la cola serializada')
  assert.equal(contador.resumen().publicacionesEvitadas, 100)
  assert.equal(contador.modo('gps'), 'limite')
})

test('cien pedidos simultáneos con la RPC caída consultan una sola vez y el GPS no publica', async () => {
  let llamadas = 0
  const contador = crearContadorRealtime(async () => {
    llamadas++
    throw new Error('rpc caida')
  })
  const resultados = await Promise.all(
    Array.from({ length: 100 }, () => contador.emitir(async () => {}, 1, 'gps')))
  assert.ok(resultados.every((r) => r.publicado === false))
  assert.equal(llamadas, 1)
  assert.equal(contador.modo('gps'), 'desconocido')
  assert.equal(contador.resumen().respaldoLocal, true)
})

test('al recuperarse la RPC el modo desconocido se limpia', async () => {
  let ahora = Date.UTC(2026, 11, 1, 12)
  let caida = true
  const contador = crearContadorRealtime(async () => {
    if (caida) throw new Error('rpc caida')
    return { otorgado: 1000, reservadoGlobal: 1000, presupuesto: 800000 }
  }, () => ahora)
  assert.deepEqual(await contador.emitir(async () => {}, 1, 'gps'), { descontado: false, publicado: false })
  assert.equal(contador.modo('gps'), 'desconocido')
  caida = false
  ahora += 16000
  assert.deepEqual(await contador.emitir(async () => {}, 1, 'gps'), { descontado: true, publicado: true })
  assert.equal(contador.modo('gps'), 'normal')
  assert.equal(contador.resumen().respaldoLocal, false)
  assert.equal(contador.resumen().categorias.gps.reservado, 1000)
})

test('la contingencia de operaciones ante RPC caída tiene tope por episodio', async () => {
  const contador = crearContadorRealtime(async () => { throw new Error('rpc caida') })
  let ultimo = { descontado: true, publicado: true }
  let exitosos = 0
  for (let i = 0; i < 10000 && ultimo.publicado; i++) {
    ultimo = await contador.emitir(async () => {}, 1, 'operaciones')
    if (ultimo.publicado) exitosos++
  }
  assert.equal(ultimo.publicado, false, 'agotada la contingencia deja de publicar')
  assert.ok(exitosos > 0 && exitosos <= 7000)
  assert.ok(contador.resumen().categorias.operaciones.reservado <= 20000)
})
test('contingencia de operaciones agotada no vuelve a consultar la RPC por punto', async () => {
  let llamadas = 0
  const contador = crearContadorRealtime(async () => {
    llamadas++
    throw new Error('rpc caida')
  })
  let ultimo = { publicado: true }
  let exitosos = 0
  for (let i = 0; i < 10000 && ultimo.publicado; i++) {
    ultimo = await contador.emitir(async () => {}, 1, 'operaciones')
    if (ultimo.publicado) exitosos++
  }
  assert.equal(ultimo.publicado, false)
  assert.ok(exitosos > 0)
  const llamadasTrasAgotar = llamadas
  const resultados = await Promise.all(
    Array.from({ length: 100 }, () => contador.emitir(async () => {}, 1, 'operaciones')))
  assert.ok(resultados.every((r) => r.publicado === false))
  assert.equal(llamadas, llamadasTrasAgotar, 'bloqueada la categoría, no hay RPC por emisión')
})

test('un agotamiento confirmado no se reabre con contingencia local', async () => {
  let ahora = Date.UTC(2026, 11, 1, 12)
  let estadoReserva = 'agotado'
  const contador = crearContadorRealtime(async () => {
    if (estadoReserva === 'agotado') {
      return { otorgado: 0, reservadoGlobal: 400000, presupuesto: 400000 }
    }
    throw new Error('rpc caida')
  }, () => ahora)
  assert.deepEqual(await contador.emitir(async () => {}, 1, 'operaciones'), { descontado: false, publicado: false })
  ahora += 61000
  estadoReserva = 'caida'
  assert.deepEqual(await contador.emitir(async () => {}, 1, 'operaciones'), { descontado: false, publicado: false })
  assert.equal(contador.modo('operaciones'), 'limite')
})