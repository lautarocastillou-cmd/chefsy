import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

function cargar(ruta, entorno = {}, deps = {}) {
  const codigo = readFileSync(new URL('../' + ruta, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(codigo, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } })
  const modulo = {}
  new Function('exports', 'require', ...Object.keys(entorno), outputText)(
    modulo, id => deps[id] ?? {}, ...Object.values(entorno))
  return modulo
}

const compra = cargar('lib/confirmacion-compra.ts')

test('el mensaje alternativo conserva notas, saltos, signos y enlaces sin agregar parámetros', () => {
  const { construirEnlaceWhatsAppPedido } = cargar('lib/whatsapp-pedido.ts')
  const texto = '2 especiales + papas\n50% & café 🛵 https://example.com/?foo=1&text=2'
  const salida = compra.alternativaWhatsApp(construirEnlaceWhatsAppPedido('+54 9 111 222 3333', texto))
  assert.equal(salida.texto, texto)
  const app = new URL(salida.app)
  assert.deepEqual([...app.searchParams], [['phone', '5491112223333'], ['text', texto]])
  assert.equal(compra.alternativaWhatsApp('https://example.com/123456?text=hola'), null)
  assert.equal(compra.alternativaWhatsApp('https://wa.me/123456/otro?text=hola'), null)
  assert.doesNotThrow(() => construirEnlaceWhatsAppPedido('123456', '\ud800'))
})

test('la carta genera identificadores válidos en navegadores sin randomUUID', () => {
  const { idPedidoCarta } = cargar('lib/confirmacion-compra.ts', {crypto: {getRandomValues: b => b.fill(255)}})
  assert.equal(idPedidoCarta(), 'carta-ffffffff-ffff-4fff-bfff-ffffffffffff')
})

test('tienda acepta reintentos confirmados y rechaza HTML de login, errores y otros pedidos', async () => {
  for (const [body, valido] of [['<html>Login</html>', false], ['{"ok":true,"id":"otro"}', false],
    ['{"ok":false,"id":"pedido"}', false], ['{"ok":true,"id":"pedido","yaProcesado":true}', true]]) {
    const { insertarPedidoLocal } = cargar('servicios/supabase/pedidos.ts', {
      fetch: async (url, opciones) => {
        assert.equal(opciones.redirect, 'error')
        return new Response(body)
      }
    }, {'@/lib/confirmacion-compra': compra})
    const resultado = insertarPedidoLocal({id: 'pedido'})
    if (valido) await resultado
    else await assert.rejects(resultado, /verificar el registro/)
  }
})

test('el club opcional permite continuar como invitado con canal bloqueado y sin AbortSignal.any', async () => {
  for (const caso of ['invitado', 'timeout', 'desmontaje']) {
    const cambios = []
    let limpiar
    const timers = new Map()
    const { useClubCompra } = cargar('hooks/useClubCompra.ts', {
      AbortSignal: {}, BroadcastChannel: class { constructor() { throw Error('bloqueado') } },
      document: {addEventListener() {}, removeEventListener() {}},
      setTimeout(fn, ms) { timers.set(ms, fn); return ms },
      clearTimeout(ms) { timers.delete(ms) },
      fetch: async (_, {signal}) => caso === 'invitado'
        ? Response.json({cuenta:null, regla:{activo:true}})
        : new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('abort'))))
    }, {react: {
      useState: valor => [valor, nuevo => cambios.push(nuevo)],
      useEffect: fn => { limpiar = fn() }
    }})
    useClubCompra(true, true)
    timers.get(0)()
    if (caso === 'timeout') timers.get(12000)()
    if (caso === 'desmontaje') limpiar()
    await new Promise(resolve => setImmediate(resolve))
    if (caso === 'invitado') assert.deepEqual(cambios, [null, {cuenta:null, regla:{activo:true}, premios:[]}, false])
    if (caso === 'timeout') assert.deepEqual(cambios, [null, null, true])
    if (caso === 'desmontaje') assert.deepEqual(cambios, [null])
    assert.equal(timers.has(12000), false)
  }
})
