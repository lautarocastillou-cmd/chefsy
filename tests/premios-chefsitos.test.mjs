import test from 'node:test'
import assert from 'node:assert/strict'
import { organizarPremios } from '../lib/premios-chefsitos.ts'

const premio = (precioPuntos, disponible = true) => ({ precioPuntos, disponible })
const catalogo = Object.freeze([premio(100, false), premio(700), premio(300), premio(400), premio(200)])

test('prioriza canjeables y mantiene el orden del catálogo dentro de cada grupo', () => {
  const vista = organizarPremios(catalogo, 300, true)
  assert.deepEqual(vista.ordenados.map(p => p.precioPuntos), [300,200,700,400,100])
  assert.equal(vista.proximo, catalogo[3])
  assert.equal(vista.progreso, 75)
  assert.equal(vista.listos, 2)
})

test('pausa y carga no prometen canjes ni muestran metas', () => {
  assert.deepEqual(organizarPremios(catalogo, 900, false),
    { ordenados: [], listos: 0, proximo: null, progreso: 0 })
})

test('el porcentaje no anticipa el premio por redondeo', () => {
  assert.equal(organizarPremios(catalogo, 699, true).progreso, 99)
  assert.equal(organizarPremios(catalogo, 700, true).proximo, null)
  assert.equal(organizarPremios(catalogo, 700, true).listos, 4)
})

test('sin stock o catálogo vacío no hay objetivo', () => {
  for (const lista of [[], [premio(10,false)]]) {
    assert.equal(organizarPremios(lista, 0, true).proximo, null)
  }
})
