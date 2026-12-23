import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'

test('8B cierre: escenario experimental de flota con fixtures sintéticos y proyección pública aislada', async () => {
  const component = await fs.readFile(new URL('../components/maptest/EscenarioFlotaExperimental.tsx', import.meta.url), 'utf8')
  const page = await fs.readFile(new URL('../app/maptest/page.tsx', import.meta.url), 'utf8')
  for (const patron of [
    /construirGeometriaComunCadete/,
    /agruparPolilineasUnicas/,
    /proyectarItinerarioPublico/,
    /Fixture sintético/,
    /Fixtures sintéticos claramente identificados/,
    /El dataset histórico real no contiene todas las paradas/,
    /Una línea principal por cadete/,
    /Sólo se destaca la próxima parada o el pedido enfocado/,
    /proyeccionPublica\.destino/,
    /vista === 'publica'/,
    /sintetico-alfa-1/,
  ]) {
    assert.match(component, patron)
  }
  assert.doesNotMatch(component, /\bfetch\s*\(/)
  assert.doesNotMatch(component, /XMLHttpRequest|createClient|@supabase\//)
  assert.doesNotMatch(component, /tileLayer|127\.0\.0\.1:5000|\/route\/v1\//)
  assert.doesNotMatch(component, /historial-recorridos/)
  assert.match(component, /L\.polyline\(/)
  assert.match(component, /if \(vista === 'publica'\)[\s\S]{0,900}proyeccionPublica\.destino[\s\S]{0,600}return/)
  assert.match(page, /modo === 'flota'/)
  assert.match(page, /EscenarioFlotaExperimental/)
  assert.match(page, /import\('@\/components\/maptest\/EscenarioFlotaExperimental'\)/)
})