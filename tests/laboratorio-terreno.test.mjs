import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('9C.4: laboratorio histórico integra destino, llegada estimada, referencia y entrega administrativa por separado', async () => {
  const ui = await readFile(new URL('../components/maptest/ReproductorHistorial.tsx', import.meta.url), 'utf8')
  for (const patron of [
    /evaluarDatasetValidacion/,
    /evaluarRecorridoValidacion/,
    /capaValidacionTerrenoRef/,
    /Destino verificado/,
    /Llegada estimada \(detector\)/,
    /Parada retrospectiva \(aprox\.\)/,
    /Reposo 15 s de referencia/,
    /Referencia retrospectiva/,
    /Entrega administrativa \(secundaria\)/,
    /Anticipación respecto a reposo/,
    /Falso positivo \/ llegada perdida/,
    /Revisión manual/,
    /Resumen offline · banco de validación/,
    /Marcar revisado manualmente/,
    /Revisados manualmente en esta sesión/,
    /Calibración \/ validación · MAE confirmación/,
    /Sin destino verificable/,
    /ETA N\/D/,
    /v1 o v2/,
    /L\.circle\(/,
    /fillColor: '#ef4444'/,
    /fillColor: '#a855f7'/,
    /fillColor: '#22c55e'/,
    /marcas\.push/,
  ]) assert.match(ui, patron)
  assert.doesNotMatch(ui, /\bfetch\s*\(/)
  assert.doesNotMatch(ui, /XMLHttpRequest|createClient|@supabase\//)
  assert.doesNotMatch(ui, /\/route\/v1\/|\/match\/v1\/|127\.0\.0\.1:5000/)
  assert.match(ui, /md:/, 'layout responsive con paneles y hoja móvil')
})
