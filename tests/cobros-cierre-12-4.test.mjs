import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import * as pedidoCompra from '../lib/pedido-compra.ts'
import * as auditoriaNoche from '../lib/auditoria-noche.ts'

const requireReal = createRequire(import.meta.url)

function cargar(ruta, deps = {}) {
  const codigo = readFileSync(new URL('../' + ruta, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(codigo, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  })
  const modulo = {}
  new Function('exports', 'require', outputText)(
    modulo,
    id => {
      if (id in deps) return deps[id]
      if (id.startsWith('node:')) return requireReal(id)
      throw new Error('Dependencia no simulada: ' + id)
    },
  )
  return modulo
}

// Fake con updates reales sobre filas en memoria: soporta eq/is/in/not,
// select posterior al update (estilo PostgREST) y un gancho que muta la
// fila entre la lectura y el update para simular otro operador.
const pagosDesglose = cargar('lib/pagos-desglose.ts', { './auditoria-noche': auditoriaNoche })

function crearDbFake() {
  const estado = {
    pedidos: new Map(),
    turnos: new Map([[1, { id: 1, activo: true, tipo_turno: 'noche', caja_inicial: 1000 }]]),
    consumos: [],
    inserts: [],
    updates: [],
    upserts: [],
    rpcs: [],
    avisos: [],
    fallarAviso: false,
    ganchoAntesDeUpdate: null,
  }

  const filasDe = tabla => {
    if (tabla === 'pedidos') return [...estado.pedidos.values()]
    if (tabla === 'turnos') return [...estado.turnos.values()]
    if (tabla === 'consumos_personal') return estado.consumos
    if (tabla === 'configuracion_tienda') return [{ id: 1, promo_popup: { activo: true } }]
    return []
  }

  function builder(tabla) {
    const ctx = { tabla, accion: 'select', filtros: [], payload: null, devolverFilas: false, modoSingle: null }
    const coincide = fila => ctx.filtros.every(([op, col, val]) => {
      if (op === 'gte') return Date.parse(fila[col]) >= Date.parse(val)
      if (op === 'lt') return Date.parse(fila[col]) < Date.parse(val)
      if (op === 'eq') return fila[col] === val
      if (op === 'neq') return fila[col] !== val
      if (op === 'is') return val === null ? fila[col] == null : fila[col] === val
      if (op === 'in') return val.includes(fila[col])
      if (op === 'not') return fila[col] !== val
      return true
    })
    const ejecutar = () => {
      if (estado.fallo === tabla + ':' + ctx.accion) return { data: null, error: { message: 'fallo simulado' } }
      const filas = filasDe(tabla)
      if (ctx.accion === 'insert') {
        if (tabla === 'pedidos' && estado.pedidos.has(ctx.payload.id)) {
          return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "pedidos_pkey"' } }
        }
        estado.inserts.push(ctx.payload)
        if (tabla === 'pedidos') estado.pedidos.set(ctx.payload.id, { ...ctx.payload })
        return { data: null, error: null }
      }
      if (ctx.accion === 'upsert') {
        estado.upserts.push(ctx.payload)
        return { data: null, error: null }
      }
      if (ctx.accion === 'update') {
        if (estado.ganchoAntesDeUpdate) {
          const gancho = estado.ganchoAntesDeUpdate
          estado.ganchoAntesDeUpdate = null
          gancho()
        }
        const afectadas = filasDe(tabla).filter(coincide)
        for (const fila of afectadas) Object.assign(fila, ctx.payload)
        estado.updates.push({ tabla, payload: ctx.payload, aplicadas: afectadas.length })
        return ctx.devolverFilas ? { data: afectadas.map(f => ({ ...f })), error: null } : { data: null, error: null }
      }
      if (ctx.accion === 'delete') {
        for (const fila of filasDe(tabla).filter(coincide)) {
          if (tabla === 'pedidos') estado.pedidos.delete(fila.id)
          if (tabla === 'turnos') estado.turnos.delete(fila.id)
        }
        return { data: null, error: null }
      }
      const encontradas = filas.filter(coincide)
      if (ctx.modoSingle === 'single') {
        return encontradas[0]
          ? { data: encontradas[0], error: null }
          : { data: null, error: { code: 'PGRST116', message: 'no rows' } }
      }
      if (ctx.modoSingle === 'maybeSingle') return { data: encontradas[0] ?? null, error: null }
      return { data: encontradas, error: null, count: encontradas.length }
    }
    const api = {
      select() { if (ctx.accion === 'update') ctx.devolverFilas = true; else ctx.accion = 'select'; return api },
      update(payload) { ctx.accion = 'update'; ctx.payload = payload; return api },
      insert(payload) { ctx.accion = 'insert'; ctx.payload = payload; return api },
      upsert(payload) { ctx.accion = 'upsert'; ctx.payload = payload; return api },
      delete() { ctx.accion = 'delete'; return api },
      gte(col, val) { ctx.filtros.push(['gte', col, val]); return api },
      lt(col, val) { ctx.filtros.push(['lt', col, val]); return api },
      eq(col, val) { ctx.filtros.push(['eq', col, val]); return api },
      neq(col, val) { ctx.filtros.push(['neq', col, val]); return api },
      is(col, val) { ctx.filtros.push(['is', col, val]); return api },
      in(col, vals) { ctx.filtros.push(['in', col, vals]); return api },
      not(col, op, val) { if (op === 'is') ctx.filtros.push(['not', col, val]); return api },
      or() { return api },
      ilike() { return api },
      order() { return api },
      limit() { return api },
      single() { ctx.modoSingle = 'single'; return Promise.resolve().then(ejecutar) },
      maybeSingle() { ctx.modoSingle = 'maybeSingle'; return Promise.resolve().then(ejecutar) },
      then(resolve, reject) { return Promise.resolve().then(ejecutar).then(resolve, reject) },
    }
    return api
  }

  const supabase = {
    from(tabla) { return builder(tabla) },
    async rpc(nombre, args) { estado.rpcs.push({ nombre, args }); return { data: null, error: null } },
  }
  return { supabase, estado }
}

function filaPedido({ extra = {} } = {}) {
  return {
    id: 'venta-1',
    cliente: 'Cliente Prueba',
    telefono: '3834123456',
    tipoEntrega: 'delivery',
    metodoPago: 'efectivo',
    total: 10000,
    costoEnvio: 1500,
    montoEfectivo: null,
    montoTransferencia: null,
    montoTarjeta: null,
    estado: 'entregado',
    pago_confirmado: false,
    es_prueba: false,
    turno_tipo: 'noche',
    fecha: '2026-12-28',
    archivado: false,
    productos: [{ id: 'f1', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 8500 }],
    ...extra,
  }
}

function cargarRutaAdmin({ db }) {
  const deps = {
    'next/server': {
      NextResponse: Object.assign(
        class extends Response {},
        { json: (body, init = {}) => new Response(JSON.stringify(body), { status: init.status ?? 200, headers: { 'content-type': 'application/json', ...(init.headers || {}) } }) },
      ),
    },
    '@/lib/supabase-admin': { obtenerSupabaseAdmin: () => db.supabase },
    '@/lib/cache-servidor': { invalidarCache: clave => { if (clave === 'gps:viajes:') db.estado.invalidoViajes = true } },
    '@/lib/auth-server': { obtenerSesion: async () => ({ rol: 'admin', usuario: 'test' }) },
    '@/lib/pedidos-broadcast': { notificarCambioPedido: async (id, tipo, gps) => {
      db.estado.gps = gps
      db.estado.avisos.push({ id, tipo })
      if (db.estado.fallarAviso) throw new Error('sin red')
    } },
    '@/lib/webpush': { enviarNotificacionCadete: async () => {} },
    '@/lib/stock-motor': { registrarVentaKardex: async () => {}, restituirVentaKardex: async () => {} },
    '@/lib/tiempo': { obtenerFechaNegocio: () => '2026-12-28', obtenerEstadoHorarioLocal: () => ({ abierto: true }) },
    '@/lib/promo-flash': { contarUnificarPromoFlashEnItems: () => 0 },
    '@/lib/promo-flash-servidor': { verificarYAutoDesactivarPromoFlashServidor: async () => null },
    '@/lib/pagos-desglose': pagosDesglose,
    '@/lib/http-etag': { coincideIfNoneMatch: () => false, crearEtag: () => 'etag-test' },
    '@/lib/puntos-combos-servidor': { marcarItemsSinChefsitos: async items => items },
    '@/lib/motor-clientes': { aplicarCorreccion: p => p, relacionAgenda: () => null },
    '@/lib/consumo': { unirConsultas: (...consultas) => consultas[0] },
    '@/lib/pedido-compra': pedidoCompra,
  }
  deps['@/lib/promo-flash'] = { contarUnidadesPromoFlashEnItems: () => 0 }
  return cargar('app/api/admin/pedidos/route.ts', deps)
}

async function postAdmin(route, body) {
  const respuesta = await route.POST(new Request('http://localhost/api/admin/pedidos', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: respuesta.status, body: await respuesta.json() }
}

test('12.4 reproducción: el pago mixto con faltante o excedente se rechaza sin tocar la venta', async () => {
  const db = crearDbFake()
  db.estado.pedidos.set('venta-1', filaPedido())
  const route = cargarRutaAdmin({ db })

  const faltante = await postAdmin(route, {
    accion: 'cambiar_metodo_pago', id: 'venta-1', metodoPago: 'mixto',
    montoEfectivo: 4000, montoTransferencia: 5000,
  })
  assert.equal(faltante.status, 400)
  let fila = db.estado.pedidos.get('venta-1')
  assert.equal(fila.metodoPago, 'efectivo')
  assert.equal(fila.montoEfectivo, null)

  const excedente = await postAdmin(route, {
    accion: 'cambiar_metodo_pago', id: 'venta-1', metodoPago: 'mixto',
    montoEfectivo: 4000, montoTransferencia: 7000,
  })
  assert.equal(excedente.status, 400)
  fila = db.estado.pedidos.get('venta-1')
  assert.equal(fila.metodoPago, 'efectivo')
})

test('12.4: el mixto exacto se guarda y pasar a un único medio limpia los montos', async () => {
  const db = crearDbFake()
  db.estado.pedidos.set('venta-1', filaPedido())
  const route = cargarRutaAdmin({ db })

  const exacto = await postAdmin(route, {
    accion: 'cambiar_metodo_pago', id: 'venta-1', metodoPago: 'mixto',
    montoEfectivo: 4000, montoTransferencia: 6000,
  })
  assert.equal(exacto.status, 200)
  let fila = db.estado.pedidos.get('venta-1')
  assert.equal(fila.metodoPago, 'mixto')
  assert.equal(fila.montoEfectivo, 4000)
  assert.equal(fila.montoTransferencia, 6000)
  assert.equal(fila.montoTarjeta, 0)

  const unico = await postAdmin(route, { accion: 'cambiar_metodo_pago', id: 'venta-1', metodoPago: 'transferencia' })
  assert.equal(unico.status, 200)
  fila = db.estado.pedidos.get('venta-1')
  assert.equal(fila.metodoPago, 'transferencia')
  assert.equal(fila.montoEfectivo, null)
  assert.equal(fila.montoTransferencia, null)
  assert.equal(fila.montoTarjeta, null)
})

test('12.4: cambiar el método de un pedido inexistente devuelve 404 y no un éxito falso', async () => {
  const db = crearDbFake()
  const route = cargarRutaAdmin({ db })
  const res = await postAdmin(route, { accion: 'cambiar_metodo_pago', id: 'no-existe', metodoPago: 'efectivo' })
  assert.equal(res.status, 404)
})

test('12.4: dos operadores en carrera no se pisan el método de pago en silencio', async () => {
  const db = crearDbFake()
  db.estado.pedidos.set('venta-1', filaPedido())
  const route = cargarRutaAdmin({ db })
  db.estado.ganchoAntesDeUpdate = () => {
    const fila = db.estado.pedidos.get('venta-1')
    fila.metodoPago = 'tarjeta'
  }
  const res = await postAdmin(route, {
    accion: 'cambiar_metodo_pago', id: 'venta-1', metodoPago: 'mixto',
    montoEfectivo: 4000, montoTransferencia: 6000,
  })
  assert.equal(res.status, 409)
  assert.equal(db.estado.pedidos.get('venta-1').metodoPago, 'tarjeta')
})

test('12.4: confirmar_pago exige booleano y pedido existente', async () => {
  const db = crearDbFake()
  db.estado.pedidos.set('venta-1', filaPedido())
  const route = cargarRutaAdmin({ db })

  const inexistente = await postAdmin(route, { accion: 'confirmar_pago', id: 'no-existe', pago_confirmado: true })
  assert.equal(inexistente.status, 404)

  const noBooleano = await postAdmin(route, { accion: 'confirmar_pago', id: 'venta-1', pago_confirmado: 'sí' })
  assert.equal(noBooleano.status, 400)
  assert.equal(db.estado.pedidos.get('venta-1').pago_confirmado, false)

  const valido = await postAdmin(route, { accion: 'confirmar_pago', id: 'venta-1', pago_confirmado: true })
  assert.equal(valido.status, 200)
  assert.equal(db.estado.pedidos.get('venta-1').pago_confirmado, true)
})

test('12.4: editar no puede descuadrar un mixto ni resucitar montos al volver a un único medio', async () => {
  const db = crearDbFake()
  db.estado.pedidos.set('venta-1', filaPedido({
    extra: { metodoPago: 'mixto', montoEfectivo: 4000, montoTransferencia: 6000, montoTarjeta: 0 },
  }))
  const route = cargarRutaAdmin({ db })

  const descuadrado = await postAdmin(route, { accion: 'editar', id: 'venta-1', pedido: { total: 12000 } })
  assert.equal(descuadrado.status, 400)
  assert.equal(db.estado.pedidos.get('venta-1').total, 10000)

  const inexistente = await postAdmin(route, { accion: 'editar', id: 'no-existe', pedido: { total: 5000 } })
  assert.equal(inexistente.status, 404)

  const unico = await postAdmin(route, { accion: 'editar', id: 'venta-1', pedido: { metodoPago: 'efectivo' } })
  assert.equal(unico.status, 200)
  const fila = db.estado.pedidos.get('venta-1')
  assert.equal(fila.metodoPago, 'efectivo')
  assert.equal(fila.montoEfectivo, null)
  assert.equal(fila.montoTransferencia, null)
})

test('12.4: el alta administrativa mixta descuadrada se rechaza antes de insertar', async () => {
  const db = crearDbFake()
  const route = cargarRutaAdmin({ db })
  const res = await postAdmin(route, {
    accion: 'crear',
    pedido: {
      id: 'venta-nueva', cliente: 'Cliente Mostrador', telefono: '3834123456',
      tipoEntrega: 'mostrador', metodoPago: 'mixto', total: 10000, costoEnvio: 0,
      montoEfectivo: 4000, montoTransferencia: 5000,
      productos: [{ id: 'f1', idCatalogo: 'prod-comun', nombre: 'Burger Común', cantidad: 1, precio: 10000 }],
    },
  })
  assert.equal(res.status, 400)
  assert.equal(db.estado.inserts.length, 0)
  assert.equal(db.estado.pedidos.has('venta-nueva'), false)
})

test('12.4: el cierre separa envío, anula canceladas y de prueba, y el canje no suma efectivo', async () => {
  const db = crearDbFake()
  db.estado.pedidos.set('a', filaPedido({ extra: { id: 'a' } }))
  db.estado.pedidos.set('b', filaPedido({
    extra: { id: 'b', costoEnvio: 0, metodoPago: 'mixto', montoEfectivo: 4000, montoTransferencia: 6000, montoTarjeta: 0 },
  }))
  db.estado.pedidos.set('c', filaPedido({ extra: { id: 'c', total: 5000, metodoPago: 'transferencia', estado: 'cancelado' } }))
  db.estado.pedidos.set('d', filaPedido({ extra: { id: 'd', es_prueba: true } }))
  db.estado.pedidos.set('e', filaPedido({
    extra: { id: 'e', total: 8000, costoEnvio: 0, metodoPago: 'puntos' },
  }))
  const route = cargarRutaAdmin({ db })
  const res = await postAdmin(route, {
    accion: 'finalizar_turno', ids: ['a', 'b', 'c', 'e'],
    snapshot: { fecha: '2026-12-28', turno_tipo: 'noche', caja_inicial: 1000 },
  })
  assert.equal(res.status, 200)
  assert.equal(db.estado.upserts.length, 1)
  const cierre = db.estado.upserts[0]
  assert.equal(cierre.efectivo_ventas, 14000)
  assert.equal(cierre.transferencia_total, 6000)
  assert.equal(cierre.tarjeta_total, 0)
  assert.equal(cierre.facturacion_neta, 8500 + 10000 + 8000)
  assert.equal(cierre.costo_envios_cadetes, 1500)
  assert.equal(cierre.total_pedidos, 3)
  assert.equal(cierre.pedidos_cancelados, 1)
  assert.equal(cierre.monto_cancelados, 5000)
  assert.equal(cierre.efectivo_rendir, 1000 + 14000)
  assert.equal(db.estado.invalidoViajes,true)
})

function cargarRutaPublica({ db }) {
  const deps = {
    'next/server': {
      NextResponse: {
        json: (body, init = {}) => new Response(JSON.stringify(body), {
          status: init.status ?? 200,
          headers: { 'content-type': 'application/json', ...(init.headers || {}) },
        }),
      },
    },
    '@/lib/supabase-admin': { obtenerSupabaseAdmin: () => db.supabase },
    '@/lib/auth-flutter': { verificarTokenFlutter: () => ({ autorizado: true }) },
    '@/lib/cache-servidor': { invalidarCache: () => {}, leerConCache: async () => null },
    '@/lib/tiempo': { obtenerFechaNegocio: () => '2026-12-28' },
    '@/lib/stock-motor': { registrarVentaKardex: async () => {}, restituirVentaKardex: async () => {} },
    '@/lib/pagos-desglose': pagosDesglose,
    '@/lib/pedidos-broadcast': {
      notificarCambioPedido: async (id, tipo) => {
        db.estado.avisos.push({ id, tipo })
        if (db.estado.fallarAviso) throw new Error('realtime caído simulado')
      },
    },
  }
  return cargar('app/api/public/pedidos/route.ts', deps)
}

async function postPublico(route, body) {
  const respuesta = await route.POST(new Request('http://localhost/api/public/pedidos', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
  return { status: respuesta.status, body: await respuesta.json() }
}

test('12.4: la ruta pública valida existencia, mixto y pago_confirmado sin romper la compra si Realtime falla', async () => {
  const db = crearDbFake()
  db.estado.pedidos.set('venta-1', filaPedido({ extra: { estado: 'en_camino' } }))
  const route = cargarRutaPublica({ db })

  const inexistente = await postPublico(route, { accion: 'cambiar_metodo_pago', id: 'no-existe', metodoPago: 'tarjeta' })
  assert.equal(inexistente.status, 404)

  const mixtoSinMontos = await postPublico(route, { accion: 'cambiar_metodo_pago', id: 'venta-1', metodoPago: 'mixto' })
  assert.equal(mixtoSinMontos.status, 400)
  assert.equal(db.estado.pedidos.get('venta-1').metodoPago, 'efectivo')

  const pagoString = await postPublico(route, { accion: 'cambiar_metodo_pago', id: 'venta-1', pago_confirmado: 'false' })
  assert.equal(pagoString.status, 400)
  assert.equal(db.estado.pedidos.get('venta-1').pago_confirmado, false)

  const mixtoExacto = await postPublico(route, {
    accion: 'cambiar_metodo_pago', id: 'venta-1', metodoPago: 'mixto',
    montoEfectivo: 4000, montoTransferencia: 6000,
  })
  assert.equal(mixtoExacto.status, 200)
  let fila = db.estado.pedidos.get('venta-1')
  assert.equal(fila.metodoPago, 'mixto')
  assert.equal(fila.montoEfectivo, 4000)

  const unico = await postPublico(route, { accion: 'cambiar_metodo_pago', id: 'venta-1', metodoPago: 'tarjeta' })
  assert.equal(unico.status, 200)
  fila = db.estado.pedidos.get('venta-1')
  assert.equal(fila.montoEfectivo, null)

  db.estado.fallarAviso = true
  const conFalloAviso = await postPublico(route, { accion: 'cambiar_metodo_pago', id: 'venta-1', metodoPago: 'efectivo' })
  assert.equal(conFalloAviso.status, 200)
  assert.equal(db.estado.pedidos.get('venta-1').metodoPago, 'efectivo')
})
const idVenta = 'venta-1'
const mixto = { accion: 'cambiar_metodo_pago', id: idVenta, metodoPago: 'mixto', montoEfectivo: 4000, montoTransferencia: 6000 }
function ventaActiva(extra = {}) {
  const db = crearDbFake()
  const venta = filaPedido({ extra })
  db.estado.pedidos.set(idVenta, venta)
  return { db, venta, admin: body => postAdmin(cargarRutaAdmin({ db }), body),
    cadete: body => postPublico(cargarRutaPublica({ db }), body) }
}
for (const actor of ['admin', 'cadete']) {
  test('12.4: ' + actor + ' no guarda un mixto calculado con un total anterior', async () => {
    const caso = ventaActiva()
    caso.db.estado.ganchoAntesDeUpdate = () => { caso.venta.total = 12000 }
    assert.equal((await caso[actor](mixto)).status, 409)
    assert.equal(caso.venta.metodoPago, 'efectivo')
    assert.equal(caso.db.estado.avisos.length, 0)
  })
  test('12.4: ' + actor + ' no cobra pedidos cancelados o archivados', async () => {
    for (const estado of [{ estado: 'cancelado' }, { archivado: true }]) {
      const caso = ventaActiva(estado)
      assert.ok((await caso[actor](mixto)).status >= 400)
      assert.ok((await caso[actor]({ accion: actor === 'admin' ? 'confirmar_pago' : 'cambiar_metodo_pago',
        id: idVenta, pago_confirmado: true })).status >= 400)
      assert.equal(caso.venta.pago_confirmado, false)
    }
  })
  test('12.4: ' + actor + ' distingue una lectura fallida de una fila ausente', async () => {
    const caso = ventaActiva()
    caso.db.estado.fallo = 'pedidos:select'
    assert.equal((await caso[actor](mixto)).status, 503)
  })
}
test('12.4: editar no sobreescribe el pago que cambió mientras se editaba', async () => {
  const caso = ventaActiva()
  caso.db.estado.ganchoAntesDeUpdate = () => { caso.venta.metodoPago = 'tarjeta' }
  assert.equal((await caso.admin({ accion: 'editar', id: idVenta, pedido: { total: 12000 } })).status, 409)
  assert.equal(caso.venta.total, 10000)
})
test('12.4: entrega y cobro forman un solo cambio o se rechazan juntos', async () => {
  const caso = ventaActiva({ estado: 'en_camino', cadete_id: 'cad' })
  caso.db.estado.ganchoAntesDeUpdate = () => { caso.venta.metodoPago = 'tarjeta' }
  assert.equal((await caso.cadete({ ...mixto, accion: 'actualizar_estado', estado: 'entregado' })).status, 409)
  assert.equal(caso.venta.estado, 'en_camino')
  assert.equal(caso.venta.metodoPago, 'tarjeta')
})
test('12.4: montos negativos, booleanos y fracciones no se convierten a pesos válidos', async () => {
  for (const invalido of [-1, false, 0.2, []]) {
    const caso = ventaActiva()
    assert.equal((await caso.admin({ accion: 'editar', id: idVenta, pedido: {
      metodoPago: 'mixto', montoEfectivo: 10000, montoTarjeta: invalido } })).status, 400)
  }
})
test('12.4: un aviso fallido tras cobrar no convierte el éxito en error', async () => {
  const caso = ventaActiva()
  caso.db.estado.fallarAviso = true
  assert.equal((await caso.admin(mixto)).status, 200)
})
for (const fallo of ['pedidos:select','consumos_personal:select','cierres_diarios:upsert','turnos:update','pedidos:update']) {
  test('12.4: cierre no informa éxito si falla ' + fallo, async () => {
    const caso = ventaActiva()
    caso.db.estado.fallo = fallo
    const r = await caso.admin({ accion: 'finalizar_turno', ids: [idVenta], snapshot: { fecha: '2026-12-28', turno_tipo: 'noche' } })
    assert.ok(r.status >= 500)
    if (fallo !== 'turnos:update') assert.equal(caso.venta.archivado, false)
    assert.equal(caso.db.estado.turnos.get(1).activo, true)
  })
}

test('12.4: un cierre de prueba no archiva ventas reales ni apaga el turno', async () => {
  const caso = ventaActiva()
  const r = await caso.admin({ accion: 'finalizar_turno', ids: [idVenta], snapshot: { fecha: '2026-12-28', turno_tipo: 'prueba' } })
  assert.equal(r.status, 409)
  assert.equal(caso.venta.archivado, false)
  assert.equal(caso.db.estado.turnos.get(1).activo, true)
  assert.equal(caso.db.estado.upserts.length, 0)
})

test('12.4: una prueba real se archiva sin facturar', async () => {
  const caso = ventaActiva({ es_prueba: true, turno_tipo: 'prueba' })
  caso.db.estado.turnos.get(1).tipo_turno = 'prueba'
  const r = await caso.admin({ accion: 'finalizar_turno', ids: [idVenta], snapshot: { fecha: '2026-12-28', turno_tipo: 'prueba' } })
  assert.equal(r.status, 200)
  assert.equal(caso.venta.archivado, true)
  assert.equal(caso.db.estado.turnos.get(1).activo, false)
  assert.equal(caso.db.estado.upserts.length, 0)
})

test('12.4: un cierre tardio con inicio conocido no apaga el turno siguiente', async () => {
  const caso = ventaActiva()
  caso.db.estado.turnos.get(1).fecha_inicio = '2026-12-29T20:00:00Z'
  const r = await caso.admin({ accion: 'finalizar_turno', ids: [idVenta], snapshot: {
    fecha: '2026-12-28', turno_tipo: 'noche', inicioTurno: '2026-12-28T20:00:00Z',
  } })
  assert.equal(r.status, 409)
  assert.equal(caso.db.estado.turnos.get(1).activo, true)
})

test('13B.2: POS en camino, asignación con y sin anterior y confirmación de pago', async()=>{
  const db=crearDbFake()
  const route=cargarRutaAdmin({db})
  const pedido=filaPedido({extra:{estado:'en_camino',cadete_id:'uno'}})
  assert.equal((await postAdmin(route,{accion:'crear',pedido})).status,200)
  assert.deepEqual(db.estado.gps,{cadetesGps:['uno']})
  assert.equal((await postAdmin(route,{accion:'asignar_cadete',id:idVenta,anterior:'uno',cadete_id:'dos'})).status,200)
  assert.deepEqual(db.estado.gps,{cadetesGps:['uno','dos']})
  assert.equal((await postAdmin(route,{accion:'asignar_cadete',id:idVenta,cadete_id:'tres'})).status,200)
  assert.deepEqual(db.estado.gps,{})
  assert.equal((await postAdmin(route,{accion:'confirmar_pago',id:idVenta,pago_confirmado:true})).status,200)
  assert.deepEqual(db.estado.gps,{gpsIrrelevante:true})
})

test('13B.2: editar destino durante reasignación no pisa la asignación vigente',async()=>{
  const caso=ventaActiva({estado:'en_camino',cadete_id:'uno'})
  caso.db.estado.ganchoAntesDeUpdate=()=>{caso.venta.cadete_id='dos'}
  const r=await caso.admin({accion:'editar',id:idVenta,pedido:{cadete_id:'tres',coordenadas:{latitud:-28.46,longitud:-65.77}}})
  assert.equal(r.status,409)
  assert.equal(caso.venta.cadete_id,'dos')
  assert.equal(caso.db.estado.avisos.length,0)
})
