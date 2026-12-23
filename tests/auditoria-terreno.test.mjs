import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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

const hist = await import('../lib/historial-recorridos.ts')
const LAT = -28.4628
const LNG = -65.7785
const T0 = Date.UTC(2026, 11, 23, 12, 0, 0)
const puntoNorte = (norte) => ({
  lat: LAT + norte / 111_320,
  lng: LNG + norte / (111_320 * Math.cos(LAT * Math.PI / 180)),
})
const muestra = (tRel, norte) => ({ t: T0 + tRel, ...puntoNorte(norte) })

test('9C.1: auditoría offline informa columnas disponibles y falta de destinos locales sin red', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'chefsy-auditoria-'))
  try {
    const script = fileURLToPath(new URL('../scripts/auditar-datos-terreno.mjs', import.meta.url))
    const v2Dir = path.join(dir, 'v2')
    await mkdir(v2Dir, { recursive: true })
    const v2 = {
      formato: hist.FORMATO_HISTORIAL,
      version: hist.VERSION_HISTORIAL_V2,
      generadoEn: '2026-12-23T12:00:00.000Z',
      origen: 'fixture-sintetico',
      advertencias: [...hist.ADVERTENCIAS_HISTORIAL],
      recorridos: [
        {
          id: 'local-0001', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
          muestras: [muestra(0, 0), muestra(5000, 20), muestra(10_000, 40)],
          destino: puntoNorte(40), enCaminoMs: T0, entregadoMs: T0 + 30_000,
          ordenEntrega: 1, grupoTrayectoria: 'grupo-001',
        },
        {
          id: 'local-0002', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
          muestras: [muestra(0, 0), muestra(5000, 20), muestra(10_000, 40)],
        },
      ],
    }
    await writeFile(path.join(v2Dir, 'recorridos-2026-12-23-001.json'), hist.serializarDatasetHistorial(v2), 'utf8')
    const v1Dir = path.join(dir, 'v1')
    await mkdir(v1Dir, { recursive: true })
    const v1 = hist.prepararDatasetDesdeFilasPedidos([{
      ruta_historial: [{ t: T0, ...puntoNorte(0) }, { t: T0 + 5000, ...puntoNorte(30) }],
    }], { origen: 'archivo-local' }).dataset
    await writeFile(path.join(v1Dir, 'recorridos-2026-12-23-001.json'), hist.serializarDatasetHistorial(v1), 'utf8')

    const correr = (args) => new Promise((resolve) => {
      execFile(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' } }, (error, stdout, stderr) => {
        resolve({ status: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout, stderr })
      })
    })
    const rV2 = await correr([`--dir=${v2Dir}`, '--json'])
    assert.equal(rV2.status, 0, rV2.stderr)
    const reporteV2 = JSON.parse(rV2.stdout)
    assert.equal(reporteV2.bloque, '9C.1 auditoria de datos')
    assert.equal(reporteV2.esquema.tablas, 31)
    assert.equal(reporteV2.esquema.columnas.ruta_historial, true)
    assert.equal(reporteV2.esquema.columnas.coordenadas, true)
    assert.equal(reporteV2.esquema.columnas.orden_entrega, true)
    assert.equal(reporteV2.esquema.precisionGps.rutaHistorialPersistidaLlevaPrecision, false)
    assert.equal(reporteV2.locales.archivos[0].version, 2)
    assert.equal(reporteV2.locales.archivos[0].conDestino, 1)
    assert.equal(reporteV2.locales.archivos[0].conEntregado, 1)
    assert.equal(rV2.stdout.includes(String(LAT)), false, 'no imprime coordenadas')
    assert.doesNotMatch(rV2.stdout, /PEDIDO|CADETE/)

    const rV1 = await correr([`--dir=${v1Dir}`, '--json'])
    assert.equal(rV1.status, 0, rV1.stderr)
    const reporteV1 = JSON.parse(rV1.stdout)
    assert.equal(reporteV1.locales.archivos[0].version, 1)
    assert.equal(reporteV1.locales.archivos[0].conDestino, 0)
    assert.equal(reporteV1.locales.destinosVerificables, 0)
    assert.match(reporteV1.locales.nota, /destinos verificables/)

    const rTexto = await correr([`--dir=${v1Dir}`])
    assert.equal(rTexto.status, 0, rTexto.stderr)
    assert.match(rTexto.stdout, /Auditoría de datos para validación de terreno/)
    assert.match(rTexto.stdout, /Destinos verificables en datos locales: 0/)
    assert.match(rTexto.stdout, /una única lectura y máximo 20 pedidos/)
    const fuente = await readFile(script, 'utf8')
    assert.doesNotMatch(fuente, /@supabase\/|createClient|\bfetch\s*\(/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
