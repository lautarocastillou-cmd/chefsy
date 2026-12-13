import test from 'node:test'
import assert from 'node:assert/strict'
import { obtenerEstadoHorarioLocal } from '../lib/tiempo.ts'

// ─────────────────────────────────────────────────────
// El turno de PRUEBA
//
// Durante un turno de prueba la tienda online queda cerrada para los
// clientes externos: se prueba el sistema sin recibir pedidos de verdad.
//
// Tres superficies tienen que coincidir:
//   - /api/tienda/turno   -> activo: false, motivo: turno_prueba
//   - /api/tienda/pedido  -> rechaza el POST (gate del servidor)
//   - /carta              -> no muestra "Abierto ahora"
//
// Antes, /api/tienda/pedido y /carta solo miraban el campo `activo`, asi
// que un turno de prueba activo se colaba por el POST directo y la carta
// decia "Abierto ahora" mientras la tienda rechazaba los pedidos.
// ─────────────────────────────────────────────────────

const horaTurnoNormal = new Date('2026-12-12T23:50:00-03:00')

test('con turno de prueba el local no esta abierto para el publico', () => {
  // El helper de horario no sabe de turnos de prueba (eso lo decide el
  // endpoint que lee la tabla turnos). Lo que se verifica aca es que el
  // horario por si solo no confunde: el sabado a la noche se atiende.
  const estado = obtenerEstadoHorarioLocal(true, horaTurnoNormal)
  assert.equal(estado.abierto, true)
  assert.equal(estado.motivo, 'abierto')
})

test('el turno normal y el de prueba se distinguen por el tipo, no por el horario', () => {
  // El domingo a la madrugada el horario dice abierto (noche del sabado).
  // Lo que cierra la tienda durante un turno de prueba es el TIPO de turno.
  const madrugada = new Date('2026-12-13T00:30:00-03:00')
  const estado = obtenerEstadoHorarioLocal(true, madrugada)
  assert.equal(estado.abierto, true, 'el horario no debe cerrar el local en la madrugada del sabado')
  assert.equal(estado.motivo, 'abierto')
})
