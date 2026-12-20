import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { createHash } from 'node:crypto'
import { urlHojaPublica, servirHoja } from '../lib/hojas-publicas.ts'
import { leerConCache, invalidarCache } from '../lib/cache-servidor.ts'
import { crearMonitor } from '../lib/monitor-consumo.ts'

test('el monitor agrupa sin guardar nombres ni consultas, no consume cuerpos y descarta minutos vencidos', async () => {
  let ahora = 0
  const monitor = crearMonitor(() => ahora)
  const res = new Response('demo', { headers: { 'Content-Length': '4' } })
  monitor.registrar(origen + '/rest/v1/pedidos?cliente=privado', res)
  monitor.registrar(origen + '/rest/v1/pedidos', new Response('error', { status: 503 }))
  monitor.registrar(origen + '/rest/v1/privado')
  assert.equal(await res.text(), 'demo')
  const datos = monitor.resumen()
  assert.ok(!JSON.stringify(datos).includes('privado'))
  assert.deepEqual(datos.filas[0], { grupo: 'pedidos', solicitudes: 2, errores: 1, bytes: 4, sinTamano: 1 })
  ahora = 15 * 60000
  assert.deepEqual(monitor.resumen().filas, [])
})

test('el portal comparte consultas, entrega cambios al instante y los avisos no consultan extras', async () => {
  invalidarCache('')
  const lecturas = {}
  let estado = 'listo'
  const db = { from(tabla) {
    lecturas[tabla] = (lecturas[tabla] || 0) + 1
    return {
      select(campos) { this.campos = campos; return this },
      or() { return this }, eq() { return this }, in() { return this },
      async maybeSingle() { return { data: { activo: true } } },
      async order() {
        if (tabla === 'cadetes_pagos_extras') return { data: [] }
        return { data: [{ id: '1', estado, ...(this.campos.includes('productos') ? { productos: ['demo'] } : {}) }] }
      },
    }
  } }
  const codigo = readFileSync(new URL('../app/api/public/pedidos/route.ts', import.meta.url), 'utf8')
  const js = ts.transpile(codigo, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS })
  const mod = { exports: {}, Response, URL, console, require: () => ({
    createHash, leerConCache, invalidarCache, NextResponse: Response,
    verificarTokenFlutter: () => ({ autorizado: true }), obtenerFechaNegocio: () => 'hoy',
    obtenerSupabaseAdmin: () => db,
  }) }
  runInNewContext(js, mod)
  const pedir = (vista = '', etag = '') => mod.exports.GET(new Request('https://demo.test/?cadeteId=uno' + vista,
    { headers: { 'If-None-Match': etag } }))
  const [primera] = await Promise.all(Array.from({ length: 20 }, () => pedir()))
  assert.deepEqual(lecturas, { pedidos: 1, cadetes_pagos_extras: 1, turnos: 1, configuracion_operativa: 1 })
  const etag = primera.headers.get('etag')
  assert.ok(etag)
  assert.equal((await primera.json()).monto_base, 4000)
  assert.equal((await pedir('', etag)).status, 304)
  estado = 'en_camino'
  assert.equal((await (await pedir('', etag)).json()).pedidos[0].estado, estado)
  invalidarCache('reparto:extras:')
  const aviso = await (await pedir('&vista=avisos')).json()
  assert.deepEqual(aviso, { pedidos: [{ id: '1', estado }], turno_activo: true })
  assert.equal(lecturas.cadetes_pagos_extras, 1)
  await pedir()
  assert.equal(lecturas.cadetes_pagos_extras, 2)
})

const origen = 'https://demo.supabase.co'
const nombre = 'carta_1796439263133_mz5fum.webp'
const url = origen + '/storage/v1/object/public/images/' + nombre

test('sólo las láminas públicas versionadas de este proyecto usan la CDN', async () => {
  assert.equal(urlHojaPublica(url, origen), '/carta/hojas/' + nombre)
  for (const u of [url + '?token=1', url.replace('demo', 'otro'), url.replace('carta_', 'upload_'), '/logo.jpg']) {
    assert.equal(urlHojaPublica(u, origen), u)
  }
  let solicitudes = 0
  const descargar = async ruta => {
    solicitudes++
    assert.equal(ruta, url)
    return new Response('imagen', { headers: { 'content-type': 'image/webp', 'set-cookie': 'privado' } })
  }
  for (const archivo of ['../privado', 'carta_1234.png', 'carta_1796439263133_a.svg']) {
    assert.equal((await servirHoja(archivo, origen, descargar)).status, 404)
  }
  const res = await servirHoja(nombre, origen, descargar)
  assert.equal(solicitudes, 1)
  assert.equal(await res.text(), 'imagen')
  assert.equal(res.headers.get('set-cookie'), null)
  assert.match(res.headers.get('Vercel-CDN-Cache-Control'), /s-maxage=31536000/)
  const fallo = await servirHoja(nombre, origen, async () => new Response('html'))
  assert.equal(fallo.headers.get('cache-control'), 'no-store')
})

test('sincronizar el service worker no descarga las hojas ni borra las visitadas vigentes', async () => {
  const ruta = readFileSync(new URL('../app/carta/sw.js/route.ts', import.meta.url), 'utf8')
  const script = ruta.replace(/\r/g, '').split('const SW_SCRIPT = `')[1].split('`\n')[0]
  const eventos = {}, eliminadas = []
  const cache = { keys: async () => [{ url }, { url: url + '.vieja' }], delete: r => eliminadas.push(r.url) }
  runInNewContext(script, {
    self: { location: { origin: origen }, addEventListener: (k, fn) => { eventos[k] = fn } },
    caches: { open: async () => cache }, URL, fetch: () => assert.fail('precarga inesperada'),
  })
  let tarea
  eventos.message({ data: { type: 'SYNC_CARTA_ASSETS', urls: [url] }, waitUntil: p => { tarea = p } })
  await tarea
  assert.deepEqual(eliminadas, [url + '.vieja'])
})

test('extras separados por cadete y fecha, sin almacenar errores y con invalidación durante una lectura', async () => {
  const clave = 'reparto:extras:hoy:a'
  let lecturas = 0
  const cargar = async () => ++lecturas
  await Promise.all(Array.from({ length: 30 }, () => leerConCache(clave, 60, cargar)))
  assert.equal(await leerConCache(clave, 60, cargar), 1)
  assert.equal(await leerConCache('reparto:extras:hoy:b', 60, cargar), 2)
  assert.equal(await leerConCache('reparto:extras:ayer:a', 60, cargar), 3)
  invalidarCache('reparto:extras:')
  const anterior = leerConCache(clave, 60, async () => 100)
  invalidarCache('reparto:extras:')
  await anterior
  await assert.rejects(leerConCache(clave, 60, async () => { throw Error('red') }))
  assert.equal(await leerConCache(clave, 60, cargar), 4)
})
