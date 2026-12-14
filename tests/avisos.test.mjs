import test from 'node:test'
import assert from 'node:assert/strict'
import { crearAvisos } from '../lib/avisos.ts'

const ahora = Date.parse('2026-12-14T20:00:00Z')
const base = {
  id: 'a',
  telefono: '3830001234',
  creado_en: new Date(ahora).toISOString(),
}
const alta = {
  ...base,
  nombre: 'Ana',
  estado: 'pendiente',
  recuperacion: false,
  activado_en: null,
}

test('registro y recuperación muestran solo la terminación y no exponen códigos', () => {
  for (const recuperacion of [false, true]) {
    const [a] = crearAvisos(
      [{ ...alta, recuperacion, codigo: 'NO_PUBLICAR' }],
      [],
      [],
      ahora,
    )
    assert.equal(a.importante, true)
    assert.equal(a.destino, 'Solicitudes')
    assert.match(a.detalle, /1234/)
    assert.doesNotMatch(JSON.stringify(a), /3830001234|NO_PUBLICAR/)
    assert.match(a.titulo, recuperacion ? /PIN/ : /Registro/)
  }
})
test('una solicitud vence a las 24 h y un cambio de estado genera otro aviso', () => {
  const [a] = crearAvisos([alta], [], [], ahora + 86400000)
  assert.equal(a.importante, false)
  assert.match(a.titulo, /vencido/)
  const [b] = crearAvisos([{ ...alta, estado: 'aprobada' }], [], [], ahora)
  assert.notEqual(a.id, b.id)
  assert.equal(b.destino, 'Socios')
})
test('los ajustes, reversiones de canjes y saldos negativos se destacan', () => {
  for (const [concepto, saldo, importante] of [
    ['pedido', 30, false],
    ['canje', 0, false],
    ['ajuste_admin', 5, true],
    ['cancelacion', -5, true],
    ['canje_revertido', 4, true],
  ]) {
    const [m] = crearAvisos(
      [],
      [{ ...base, concepto, puntos: -5, saldo_resultante: saldo }],
      [],
      ahora,
    )
    assert.equal(m.importante, importante)
    assert.equal(m.puntos, -5)
  }
})
test('stock agotado y última unidad se distinguen sin inventar fecha', () => {
  const [a, b] = crearAvisos(
    [],
    [],
    [0, 1].map((stock) => ({ id: 'p', producto_nombre: 'Pizza', stock })),
    ahora,
  )
  assert.notEqual(a.id, b.id)
  assert.equal(a.fecha, null)
  assert.equal(a.titulo, 'Premio agotado')
  assert.equal(b.titulo, 'Queda 1 unidad')
})
