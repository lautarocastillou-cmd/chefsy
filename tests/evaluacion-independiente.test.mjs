import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

if (!globalThis.__chefsyResolverPruebas) {
  globalThis.__chefsyResolverPruebas = true
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try { return nextResolve(specifier, context) } catch (error) {
        if (error?.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.')) return nextResolve(specifier + '.ts', context)
        throw error
      }
    },
  })
}

const val = await import('../lib/validacion-terreno.ts')
const { LAT, escenarioNormal } = await import('./ayudas-terreno.mjs')

test('9D.4: evaluación por grupos conserva el split original y deja un grupo fuera por vez', () => {
  const a = escenarioNormal()
  a.id = 'local-0001'
  a.etiquetas = ['mediano', 'simultaneo']
  a.grupoTrayectoria = 'grupo-001'
  const b = escenarioNormal()
  b.id = 'local-0002'
  b.etiquetas = ['mediano', 'simultaneo']
  b.grupoTrayectoria = 'grupo-001'
  const c = escenarioNormal()
  c.id = 'local-0003'
  c.etiquetas = ['mediano', 'individual']
  c.grupoTrayectoria = 'grupo-002'
  const dataset = {
    formato: 'chefsy.historial-recorridos', version: 2,
    generadoEn: '2026-12-23T12:00:00.000Z', origen: 'fixture-sintetico', advertencias: ['Privado'],
    recorridos: [a, b, c],
  }
  const resultado = val.evaluarDatasetValidacion(dataset)
  const antes = JSON.stringify({
    calibracion: resultado.metricas.calibracion,
    validacion: resultado.metricas.validacion,
  })
  const grupos = val.evaluarPorGruposIndependientes(dataset, resultado)
  const despues = JSON.stringify({
    calibracion: resultado.metricas.calibracion,
    validacion: resultado.metricas.validacion,
  })
  assert.equal(despues, antes, 'no recalcula ni modifica el split original')
  assert.equal(grupos.bloque, '9D.4 evaluacion independiente por grupos')
  assert.equal(grupos.totalGrupos, 2)
  assert.deepEqual(grupos.grupos.map(g => g.grupo), ['grupo-001', 'grupo-002'])
  const g1 = grupos.grupos.find(g => g.grupo === 'grupo-001')
  const g2 = grupos.grupos.find(g => g.grupo === 'grupo-002')
  assert.equal(g1.recorridos, 2)
  assert.equal(g2.recorridos, 1)
  assert.equal(g1.evaluacionGrupo.llegada.n, 2 * resultado.recorridos.find(r => r.id === 'local-0001').observaciones.filter(o => o.tipo === 'llegada' && o.horizonteMs === null).length)
  assert.equal(g1.evaluacionResto.llegada.n, resultado.recorridos.find(r => r.id === 'local-0003').observaciones.filter(o => o.tipo === 'llegada' && o.horizonteMs === null).length)
  assert.equal(g2.evaluacionGrupo.llegada.n, g1.evaluacionResto.llegada.n)
  assert.equal(g2.evaluacionResto.llegada.n, g1.evaluacionGrupo.llegada.n)
  assert.equal(g1.evaluacionGrupo.llegada.maeMs, g1.evaluacionResto.llegada.maeMs)
  const splitsOriginales = new Set(resultado.recorridos.filter(r => ['local-0001', 'local-0002'].includes(r.id)).map(r => r.split))
  assert.deepEqual(new Set(g1.splits), splitsOriginales, 'los splits por grupo se conservan')
  assert.ok(grupos.limitaciones.some(l => /no constituye validación definitiva/i.test(l)))
  assert.ok(grupos.limitaciones.some(l => /No hay calibración ni reentrenamiento/i.test(l)))
  const validacionVacia = resultado.metricas.validacion.llegada.n === 0 && resultado.metricas.validacion.confirmacion.n === 0
  assert.equal(grupos.limitaciones.some(l => /validación independiente de campo/i.test(l)), validacionVacia)
  assert.equal(JSON.stringify(grupos).includes(String(LAT)), false, 'sin coordenadas')
  assert.equal(/"lat"|"lng"/.test(JSON.stringify(grupos)), false)
})