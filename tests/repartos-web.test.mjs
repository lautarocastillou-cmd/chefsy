import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { NextRequest } from 'next/server.js'
import { SignJWT } from 'jose'

const require = createRequire(import.meta.url)
function cargar(ruta, deps = {}, entorno = {}) {
  const codigo = readFileSync(new URL('../' + ruta, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(codigo, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } })
  const modulo = {}
  new Function('exports', 'require', ...Object.keys(entorno), outputText)(
    modulo, id => deps[id] ?? require(id), ...Object.values(entorno))
  return modulo
}

test('reparto solo avanza con confirmación explícita del servidor y conserva la asignación', async () => {
  const { confirmarReparto } = cargar('lib/confirmar-reparto.ts')
  const pedido = { id: 'demo', cadete_id: 'moto', estado: 'en_camino' }
  const cambio = { estado: 'entregado', entregado_at: '2026-12-20T21:30:00Z' }
  for (const enviar of [
    async () => { throw new TypeError('Sin conexión') },
    async () => Response.json({ ok: false }),
    async () => Response.json({ error: 'Reasignado' }, { status: 409 }),
    async () => new Response('<html>login</html>'),
  ]) await assert.rejects(confirmarReparto(pedido, cambio, enviar))
  await confirmarReparto(pedido, cambio, async (url, opciones) => {
    assert.equal(url, '/api/admin/pedidos')
    assert.equal(opciones.redirect, 'error')
    assert.deepEqual(JSON.parse(opciones.body), {
      accion: 'actualizar_estado', id: 'demo', asignado: 'moto', previo: 'en_camino', ...cambio,
    })
    return Response.json({ ok: true })
  })
})

test('un turno en pausa sigue asignable sin GPS en vivo hasta los 30 minutos o el apagado', async () => {
  const ahora = Date.now()
  const filas = [179, 180, 1799, 1800, 60, 300].map((edad, i) => ({
    id: String(i), gps_activo: i !== 4, lat: i === 5 ? null : -28, lng: -65,
    updated_at: new Date(ahora - edad * 1000).toISOString(),
  }))
  const db = { from: tabla => ({ select: () => tabla === 'cadetes' ? { data: filas } : {
    eq: () => ({ order: () => ({ data: filas.map(f => ({ usuario: f.id, nombre: f.id })) }) }),
  } }) }
  const { GET } = cargar('app/api/admin/cadetes/route.ts', {
    '@/lib/auth-server': { obtenerSesion: () => ({ rol: 'admin' }) },
    '@/lib/supabase-admin': { obtenerSupabaseAdmin: () => db },
    '@/lib/cache-servidor': { obtenerDeCache() {}, guardarEnCache() {} },
    '@/lib/gps-viaje': {}, '@/lib/tramo-cadete': {}, '@/lib/cadetes-broadcast': {},
  }, { Date: class extends Date { static now() { return ahora } } })
  const lista = await (await GET(new Request('https://example.org/api/admin/cadetes'))).json()
  assert.deepEqual(lista.filter(c => c.asignable).map(c => c.id), ['0', '1', '2'])
  assert.deepEqual(lista.filter(c => c.gps_activo || c.online).map(c => c.id), ['0'])
})

test('proxy separa torre, repartos y GPS sin redirigir APIs a HTML', async () => {
  const secreto = 'prueba-local'
  const { proxy } = cargar('proxy.ts', {}, { process: { env: { CHEFSY_JWT_SECRET: secreto } } })
  async function pedir(ruta, rol, method = 'GET') {
    const req = new NextRequest('https://example.org' + ruta, { method })
    if (rol) req.cookies.set('chefsy-token', await new SignJWT({ rol })
      .setProtectedHeader({ alg: 'HS256' }).setAudience('chefsy:admin')
      .setExpirationTime('1h').sign(new TextEncoder().encode(secreto)))
    return proxy(req)
  }
  assert.equal((await pedir('/repartos')).status, 200)
  assert.equal((await pedir('/repartos', 'cadete')).status, 200)
  assert.equal((await pedir('/cadeteria', 'cadete')).headers.get('location'), 'https://example.org/repartos')
  assert.equal((await pedir('/cadeteria', 'admin')).status, 200)
  assert.equal((await pedir('/maptest?modo=simulacion&perfil=calibrado', 'admin')).status, 200)
  assert.equal((await pedir('/maptest?modo=flota', 'cadete')).headers.get('location'), 'https://example.org/repartos')
  assert.equal((await pedir('/repartos', 'admin')).headers.get('location'), 'https://example.org/cadeteria')
  assert.equal((await pedir('/api/admin/cadetes', 'cadete', 'POST')).status, 200)
  assert.equal((await pedir('/api/admin/cadetes', 'cadete')).status, 403)
  assert.equal((await pedir('/api/admin/cadetes/pagos-extras', 'cadete', 'POST')).status, 403)
  assert.equal((await pedir('/api/admin/torre-control', 'cadete')).status, 403)
  assert.equal((await pedir('/api/admin/cadetes', null, 'POST')).status, 401)
})

test('alta manual confirma el turno, y muestras tardías respetan el apagado de torre', async () => {
  let fila
  const avisos = []
  const db = { from: () => ({
    upsert: datos => { fila = datos; return {} },
    update(datos) {
      const filtros = {}
      return {
        eq(k, v) { filtros[k] = v; return this },
        select() {
          if (!Object.entries(filtros).every(([k,v]) => fila[k] === v)) return { data: [] }
          Object.assign(fila, datos)
          return { data: [{ id: fila.id }] }
        },
      }
    },
  }) }
  const { POST } = cargar('app/api/admin/cadetes/route.ts', {
    '@/lib/auth-server': { obtenerSesion: () => ({ usuario: 'Moto', rol: 'cadete' }) },
    '@/lib/supabase-admin': { obtenerSupabaseAdmin: () => db },
    '@/lib/cache-servidor': { invalidarCache() {}, guardarEnCache() {} },
    '@/lib/gps-viaje': { prepararGps: () => ({ viajes: [], intervaloMs: 45000 }), avisarGps() {} },
    '@/lib/tramo-cadete': {},
    '@/lib/cadetes-broadcast': { notificarCambioCadete: (...args) => avisos.push(args) },
  })
  const enviar = datos => POST({ json: () => ({ usuario: 'Moto', gps_activo: true, lat: -28, lng: -65, ...datos }) })
  assert.equal((await enviar({ usuario: 'otro', iniciar: true })).status, 403)
  assert.equal((await enviar({ lat: null, iniciar: true })).status, 400)
  assert.equal((await enviar({ iniciar: true, accuracy: 7 })).status, 200)
  assert.equal(fila.accuracy, 7)
  assert.deepEqual(avisos, [['moto', 'turno']])
  assert.equal((await enviar({ lat: -28.1 })).status, 200)
  fila.gps_activo = false
  assert.equal((await enviar({ lat: -28.2 })).status, 409)
  assert.equal(fila.lat, -28.1)
  assert.equal(fila.gps_activo, false)
})

test('Safari simulado: confirmación real, pausa, posición nueva y cierre', async () => {
  let ahora = Date.now()
  const envios = [], estados = [], watchers = new Map()
  const doc = new EventTarget()
  const win = Object.assign(new EventTarget(), { isSecureContext: true })
  let limpiar, siguiente = 0, confirmar
  const { useGpsReparto } = cargar('hooks/useGpsReparto.ts', {
    react: {
      useState(v) { const i = estados.push(v) - 1; return [v, x => { estados[i] = x }] },
      useRef: current => ({ current }),
      useEffect(fn) { limpiar = fn() },
    },
  }, {
    document: doc, window: win, sessionStorage: new Map(),
    Date: { now: () => ahora },
    navigator: { geolocation: {
      watchPosition(fn) { watchers.set(++siguiente, fn); return siguiente },
      clearWatch(id) { watchers.delete(id) },
    } },
    fetch: async (_, opts) => {
      envios.push(JSON.parse(opts.body))
      if (envios.length === 1) await new Promise(resolve => { confirmar = resolve })
      return Response.json({ ok: true, intervaloMs: 5000 })
    },
  })
  const gps = useGpsReparto('moto', false)
  const punto = { timestamp: ahora, coords: { latitude: -28, longitude: -65, accuracy: 5 } }
  try {
    gps.activar()
    const anterior = watchers.get(1)
    anterior(punto)
    assert.equal(estados[0], 'enviando')
    confirmar()
    await new Promise(setImmediate)
    assert.equal(estados[0], 'activo')
    assert.equal(envios[0].iniciar, true)
    ahora += 6000
    anterior(punto)
    await new Promise(setImmediate)
    assert.equal(envios.length, 1, 'la misma lectura no se vuelve a publicar al vencer la cadencia')
    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
    assert.equal(watchers.size, 0)
    doc.hidden = false
    doc.dispatchEvent(new Event('visibilitychange'))
    anterior(punto)
    assert.equal(envios.length, 1)
    watchers.get(2)(punto)
    await new Promise(setImmediate)
    assert.equal(envios[1].iniciar, false)
    win.dispatchEvent(new Event('offline'))
    assert.equal(estados[0], 'esperando')
    assert.equal(watchers.size, 0)
    win.dispatchEvent(new Event('online'))
    watchers.get(3)(punto)
    await new Promise(setImmediate)
    assert.equal(envios[2].gps_activo, true)
    await gps.apagar()
    assert.equal(watchers.size, 0)
    assert.equal(envios[3].gps_activo, false)
  } finally { limpiar() }
})

test('reabrir el QR del día conserva el vencimiento y llega a repartos', async () => {
  let cookie
  const deps = {
    'next/headers': { cookies: () => ({ set: c => { cookie = c } }) },
    '@/lib/supabase-admin': {},
  }
  const auth = cargar('lib/auth-server.ts', deps, { process: { env: { CHEFSY_JWT_SECRET: 'local' } } })
  const { GET } = cargar('app/api/auth/qr/route.ts', { ...deps, '@/lib/auth-server': auth })
  const token = await auth.firmarToken({ usuario: 'moto', nombre: 'Moto', rol: 'cadete', soloHoy: true })
  const payload = await auth.verificarToken(token)
  assert.equal(new Date(payload.exp * 1000).toISOString().slice(11), '03:00:00.000Z')
  assert.ok(payload.exp > payload.iat && payload.exp - payload.iat <= 86400)
  for (let i = 0; i < 2; i++) {
    const res = await GET(new Request('https://example.org/api/auth/qr?token=' + token))
    assert.equal(res.headers.get('location'), 'https://example.org/repartos')
    assert.equal(cookie.value, token)
    assert.ok(cookie.maxAge <= payload.exp - payload.iat)
  }
})
