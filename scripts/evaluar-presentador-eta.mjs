#!/usr/bin/env node
// Bloque 10C experimental: evaluación offline de estabilidad del presentador
// de ETA sobre escenarios sintéticos y dataset v2 privado local.
// Sin red, Supabase, OSRM ni coordenadas en la salida.

import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, nextResolve) {
    try { return nextResolve(specifier, context) } catch (error) {
      if (error?.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.')) return nextResolve(specifier + '.ts', context)
      throw error
    }
  },
})

import { readFile, stat, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { parsearDatasetHistorial } = await import('../lib/historial-recorridos.ts')
const { ESCENARIOS_LLEGADA, generarEscenarioLlegada } = await import('../lib/escenarios-llegada.ts')
const { VARIANTES_PRESENTADOR } = await import('../lib/presentador-secuencia.ts')
const {
  PASO_EVALUACION_ESTABILIDAD_MS,
  agregarMetricasEstabilidad,
  evaluarEstabilidadDataset,
  evaluarEstabilidadEscenarioLlegada,
} = await import('../lib/estabilidad-presentador.ts')

const argumentos = process.argv.slice(2)
const opcion = (nombre, defecto) => {
  const prefijo = '--' + nombre + '='
  const encontrado = argumentos.find(a => a.startsWith(prefijo))
  return encontrado ? encontrado.slice(prefijo.length) : defecto
}
const RAIZ_REPO = path.resolve(fileURLToPath(new URL('../', import.meta.url)))
const ARCHIVO_ARG = opcion('archivo', '')
const SALIDA_ARG = opcion('salida', '')
const PASO_ARG = Number.parseInt(opcion('paso-ms', String(PASO_EVALUACION_ESTABILIDAD_MS)), 10)
const PASO_MS = Number.isFinite(PASO_ARG) && PASO_ARG >= 250 ? Math.min(PASO_ARG, 5000) : PASO_EVALUACION_ESTABILIDAD_MS
const SALIDA_JSON = argumentos.includes('--json')

function validarSalidaPrivada(archivo) {
  const abs = path.resolve(archivo)
  const relRepo = path.relative(RAIZ_REPO, abs)
  if (relRepo === '' || (!relRepo.startsWith('..') && !path.isAbsolute(relRepo))) {
    throw new Error('El informe debe quedar fuera del repositorio y de public/')
  }
  const publico = path.join(RAIZ_REPO, 'public')
  const relPublic = path.relative(publico, abs)
  if (relPublic === '' || (!relPublic.startsWith('..') && !path.isAbsolute(relPublic))) {
    throw new Error('El informe debe quedar fuera del repositorio y de public/')
  }
  return abs
}

const fmtMs = (ms) => {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'N/D'
  if (Math.abs(ms) < 59_950) return (ms / 1000 >= 0 ? '' : '-') + Math.abs(ms / 1000).toFixed(1) + ' s'
  const signo = ms < 0 ? '-' : ''
  const total = Math.round(Math.abs(ms) / 1000)
  const min = Math.floor(total / 60)
  const seg = total % 60
  return signo + min + ' min ' + seg + ' s'
}
const fmtPct = (v) => v === null || v === undefined ? 'N/D' : v.toFixed(1) + ' %'
const fmtNum = (v, d = 2) => v === null || v === undefined || !Number.isFinite(v) ? 'N/D' : Number(v).toFixed(d)

const VARIANTES = [
  { id: 'actual', nombre: 'Actual' },
  { id: 'combinada', nombre: 'Política combinada' },
  { id: 'conservadora', nombre: 'Conservadora' },
]

function escenariosSinteticos() {
  const lista = []
  for (const intervaloMs of [2500, 5000, 8000, 15000]) {
    lista.push({ id: 'normal_' + intervaloMs, nombre: 'Normal · ' + (intervaloMs / 1000) + ' s',
      escenario: generarEscenarioLlegada('normal', { intervaloMs }) })
  }
  lista.push({ id: 'latidos_45s', nombre: 'Latidos cada 45 s', escenario: generarEscenarioLlegada('latidos_45s') })
  for (const definicion of ESCENARIOS_LLEGADA) {
    if (definicion.id === 'normal' || definicion.id === 'latidos_45s') continue
    lista.push({ id: definicion.id, nombre: definicion.nombre, escenario: generarEscenarioLlegada(definicion.id, { intervaloMs: 5000 }) })
  }
  return lista
}

function filaMetricas(nombre, m) {
  return '| ' + [
    nombre,
    fmtNum(m.cambiosEtaPorMinuto), fmtNum(m.cambiosEstadoPorMinuto),
    m.incrementosBruscos, m.mayorIncrementoMinutos,
    fmtPct(m.tiempoEtaVisiblePct), fmtMs(m.tiempoEtaVencidaMs), fmtMs(m.tiempoEtaVencidaVisibleMs),
    m.transicionesIncorrectasLlegada, m.falsasConfirmacionesEntrega,
    m.eventosSenalPerdida + ' / ' + m.recuperacionesSenal,
    fmtMs(m.tiempoRecuperacionSenalMedianaMs),
  ].join(' | ') + ' |'
}

const CABECERA = '| Caso / variante | Cambios ETA/min | Cambios estado/min | Bruscos >2 min | Mayor incr. | ETA visible | Referencia vencida | Vencida visible | Llegada sin respaldo | Falsa entrega | Pérdidas / recup. | Recup. mediana |'
const SEPARADOR = '|---|---|---|---|---|---|---|---|---|---|---|---|'

function renderizarInforme(reporte) {
  const lineas = []
  lineas.push('# Evaluación experimental 10C — estabilidad del presentador')
  lineas.push('')
  lineas.push('- Paso de evaluación: ' + reporte.meta.pasoEvaluacionMs + ' ms · sin Supabase, sin red, sin OSRM y sin coordenadas.')
  lineas.push('- Los bancos 9A–9D no se modifican; esta evaluación es sólo del presentador y sus políticas experimentales.')
  lineas.push('- Variantes: actual, política combinada causal y presentación conservadora (confianza alta).')
  lineas.push('')
  lineas.push('## Agregado de escenarios sintéticos')
  lineas.push('')
  lineas.push(CABECERA)
  lineas.push(SEPARADOR)
  for (const variante of VARIANTES) {
    lineas.push(filaMetricas(variante.nombre, reporte.sintetico.agregado[variante.id]))
  }
  lineas.push('')
  lineas.push('## Detalle de escenarios sintéticos')
  lineas.push('')
  lineas.push(CABECERA)
  lineas.push(SEPARADOR)
  for (const esc of reporte.sintetico.escenarios) {
    for (const variante of VARIANTES) {
      lineas.push(filaMetricas(esc.nombre + ' · ' + variante.nombre, esc.variantes[variante.id]))
    }
  }
  lineas.push('')
  if (reporte.dataset) {
    lineas.push('## Dataset v2 privado local')
    lineas.push('')
    lineas.push('- Archivo: ' + reporte.dataset.meta.archivo + ' (v' + reporte.dataset.meta.version + ') · recorridos evaluables: ' + reporte.dataset.evaluables)
    lineas.push('')
    lineas.push(CABECERA)
    lineas.push(SEPARADOR)
    for (const variante of VARIANTES) {
      lineas.push(filaMetricas('Agregado real · ' + variante.nombre, reporte.dataset.agregado[variante.id]))
    }
    lineas.push('')
    lineas.push('### Detalle por recorrido (dataset real)')
    lineas.push('')
    lineas.push(CABECERA)
    lineas.push(SEPARADOR)
    for (const registro of reporte.dataset.registros) {
      for (const variante of VARIANTES) {
        lineas.push(filaMetricas(registro.id + ' · ' + variante.nombre, registro.variantes[variante.id]))
      }
    }
    lineas.push('')
  } else {
    lineas.push('## Dataset v2 privado local')
    lineas.push('')
    lineas.push('- No se pasó --archivo; se evaluaron únicamente escenarios sintéticos.')
    lineas.push('')
  }
  lineas.push('## Notas de interpretación')
  lineas.push('')
  lineas.push('- Cambios ETA/min cuenta cambios entre rangos visibles consecutivos; cambios de estado/min cuenta cambios de estado del cliente.')
  lineas.push('- Los incrementos bruscos miden aumentos mayores a 2 minutos entre rangos visibles consecutivos; la histéresis exige evidencia sostenida.')
  lineas.push('- Tiempo con ETA vencida mide intervalos donde la referencia temporal ya pasó y el presentador no debe mostrar ETA vigente.')
  lineas.push('- Vencida visible cuenta solo el tiempo en que se muestra una ETA ya vencida. Llegada sin respaldo cuenta los avisos sin referencia compatible y requiere revisión manual.')
  lineas.push('- Falsa confirmación de entrega sólo ocurriría si el presentador muestra entregado sin marca administrativa; el presentador nunca marca entregado por GPS.')
  lineas.push('')
  return lineas.join('\n')
}

async function main() {
  const inicio = performance.now()
  const sinteticos = escenariosSinteticos().map(entrada => {
    const resultado = evaluarEstabilidadEscenarioLlegada(entrada.escenario, { pasoMs: PASO_MS })
    return { id: entrada.id, nombre: entrada.nombre, variantes: resultado.variantes }
  })
  const agregadoSintetico = agregarMetricasEstabilidad(sinteticos.map(s => ({
    bloque: '', pasoEvaluacionMs: PASO_MS, eventos: 0, variantes: s.variantes,
  })))
  let datasetReporte = null
  if (ARCHIVO_ARG) {
    const archivo = path.resolve(ARCHIVO_ARG)
    const datos = await stat(archivo)
    const dataset = parsearDatasetHistorial(await readFile(archivo, 'utf8'))
    const evaluacion = evaluarEstabilidadDataset(dataset, { pasoMs: PASO_MS })
    datasetReporte = {
      meta: { archivo: path.basename(archivo), bytesArchivo: datos.size, version: dataset.version, formato: dataset.formato },
      evaluables: evaluacion.evaluables,
      agregado: evaluacion.agregado,
      registros: evaluacion.registros.map(r => ({ id: r.id, variantes: r.resultado.variantes })),
    }
  }
  const reporte = {
    bloque: '10C estabilidad del presentador experimental',
    meta: { pasoEvaluacionMs: PASO_MS, duracionAnalisisMs: performance.now() - inicio },
    sintetico: { escenarios: sinteticos, agregado: agregadoSintetico },
    dataset: datasetReporte,
  }
  const contenido = SALIDA_JSON ? JSON.stringify(reporte, null, 2) + '\n' : renderizarInforme(reporte)
  if (SALIDA_ARG) {
    const salida = validarSalidaPrivada(SALIDA_ARG)
    await mkdir(path.dirname(salida), { recursive: true, mode: 0o700 })
    await writeFile(salida, contenido, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    console.log('Informe local escrito en ' + salida + ' (' + Buffer.byteLength(contenido) + ' bytes)')
  } else {
    process.stdout.write(contenido)
  }
}

main().catch((error) => {
  console.error('Error: ' + String(error?.message || error))
  process.exitCode = 1
})
