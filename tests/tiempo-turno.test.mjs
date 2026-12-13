import test from 'node:test'
import assert from 'node:assert/strict'
import {
  esDomingoArgentina,
  esDomingoNegocio,
  obtenerDiaSemanaNegocio,
  obtenerEstadoHorarioLocal,
  obtenerFechaNegocio,
} from '../lib/tiempo.ts'

// ─────────────────────────────────────────────────────
// El turno de la noche CRUZA la medianoche
//
// El local atiende de LUN a SAB, de 20:30 a 01:00. La noche del sabado
// sigue siendo la noche del sabado a las 00:30 del domingo.
//
// El bug: la regla de domingos miraba el dia del CALENDARIO. A las 00:10
// del domingo daba 'domingo' y el local se cerraba aunque el turno
// estuviera activo. Los pedidos entraban hasta las 23:58 y a las 00:00 la
// tienda se cerraba sola, en medio del turno.
// ─────────────────────────────────────────────────────

const sabadoNoche = '2026-12-12T23:50:00-03:00'
const domingoMadrugada = '2026-12-13T00:10:00-03:00'
const domingoMadrugadaTarde = '2026-12-13T02:00:00-03:00'
const domingoAmanecer = '2026-12-13T05:01:00-03:00'
const domingoDia = '2026-12-13T12:00:00-03:00'
const lunesMadrugada = '2026-12-14T00:30:00-03:00'

test('la madrugada del domingo sigue siendo la noche del sabado', () => {
  // El dia del calendario es domingo, pero la fecha de negocio es sabado.
  assert.equal(esDomingoArgentina(new Date(domingoMadrugada)), true)
  assert.equal(esDomingoNegocio(new Date(domingoMadrugada)), false)
  assert.equal(obtenerFechaNegocio(new Date(domingoMadrugada)), '2026-12-12')
  assert.equal(obtenerDiaSemanaNegocio(new Date(domingoMadrugada)), 6) // sabado
})

test('con el turno activo, el local abre de madrugada del domingo', () => {
  // Este es el caso del cliente: turno iniciado y sin pedidos posibles.
  for (const momento of [domingoMadrugada, domingoMadrugadaTarde]) {
    const estado = obtenerEstadoHorarioLocal(true, new Date(momento))
    assert.equal(estado.abierto, true, momento + ' deberia estar abierto')
    assert.equal(estado.motivo, 'abierto')
    assert.equal(estado.esDomingo, false)
  }
})

test('despues de las 05:00 el domingo es un dia nuevo y el local cierra', () => {
  const estado = obtenerEstadoHorarioLocal(true, new Date(domingoAmanecer))
  assert.equal(estado.abierto, false)
  assert.equal(estado.motivo, 'domingo')
  assert.equal(estado.esDomingo, true)
  assert.equal(obtenerFechaNegocio(new Date(domingoAmanecer)), '2026-12-13')
})

test('el domingo de dia el local esta cerrado', () => {
  const estado = obtenerEstadoHorarioLocal(true, new Date(domingoDia))
  assert.equal(estado.abierto, false)
  assert.equal(estado.motivo, 'domingo')
})

test('la madrugada del lunes es la noche del domingo: no se atiende', () => {
  // El local abre LUN a SAB de 20:30 a 01:00. La madrugada del lunes
  // pertenece al domingo, que no se atiende.
  assert.equal(esDomingoNegocio(new Date(lunesMadrugada)), true)
  const estado = obtenerEstadoHorarioLocal(true, new Date(lunesMadrugada))
  assert.equal(estado.abierto, false)
  assert.equal(estado.motivo, 'domingo')
})

test('sin turno activo el local esta cerrado, aunque sea sabado a la noche', () => {
  const estado = obtenerEstadoHorarioLocal(false, new Date(sabadoNoche))
  assert.equal(estado.abierto, false)
  assert.equal(estado.motivo, 'turno_cerrado')
})

test('un sabado a la noche con turno activo abre normalmente', () => {
  const estado = obtenerEstadoHorarioLocal(true, new Date(sabadoNoche))
  assert.equal(estado.abierto, true)
  assert.equal(estado.motivo, 'abierto')
})

test('el sabado a la noche y la madrugada del domingo son el mismo turno', () => {
  // Si el local esta abierto a las 23:50 del sabado, tiene que seguir
  // abierto a las 00:10 del domingo: es el MISMO turno, no uno nuevo.
  const antes = obtenerEstadoHorarioLocal(true, new Date(sabadoNoche))
  const despues = obtenerEstadoHorarioLocal(true, new Date(domingoMadrugada))
  assert.equal(antes.abierto, despues.abierto)
  assert.equal(antes.motivo, despues.motivo)
})
