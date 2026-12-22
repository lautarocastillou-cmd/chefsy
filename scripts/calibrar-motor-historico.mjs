#!/usr/bin/env node
// Banco de calibración offline con el dataset histórico local existente.
// No consulta Supabase ni servicios externos. No modifica el motor productivo:
// sólo evalúa opciones explícitas con los valores predeterminados intactos.

import { registerHooks } from 'node:module'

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

import { readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { parsearDatasetHistorial } = await import('../lib/historial-recorridos.ts')
const {
  construirPerspectivaCalibracion,
  evaluarCandidatoCalibracion,
  evaluarObjetivosHistoricos,
  evaluarBaselineSintetico,
  evaluarMatrizSintetica,
  verificarIntegridadSintetica,
  evaluarCadenciasSinteticas,
  OBJETIVOS_CALIBRACION,
} = await import('../lib/calibracion-historial.ts')

const argumentos = process.argv.slice(2)
const opcion = (nombre, defecto) => {
  const prefijo = '--' + nombre + '='
  const encontrado = argumentos.find(a => a.startsWith(prefijo))
  return encontrado ? encontrado.slice(prefijo.length) : defecto
}
const RAIZ_REPO = path.resolve(fileURLToPath(new URL('../', import.meta.url)))
const DIRECTORIO_PRIVADO = path.join(homedir(), '.chefsy', 'historial-local')
const ARCHIVO_ARG = opcion('archivo', '')
const SALIDA_ARG = opcion('salida', '')
const RAPIDO = argumentos.includes('--rapido')
const SALIDA_JSON = argumentos.includes('--json')

function validarSalidaPrivada(archivo) {
  const abs = path.resolve(archivo)
  const relRepo = path.relative(RAIZ_REPO, abs)
  if (relRepo === '' || (!relRepo.startsWith('..') && !path.isAbsolute(relRepo))) {
    throw new Error('El informe no puede guardarse dentro del repositorio')
  }
  const publico = path.join(RAIZ_REPO, 'public')
  const relPublic = path.relative(publico, abs)
  if (relPublic === '' || (!relPublic.startsWith('..') && !path.isAbsolute(relPublic))) {
    throw new Error('El informe no puede guardarse dentro de public/')
  }
  return abs
}

async function buscarArchivoLocal() {
  if (ARCHIVO_ARG) return path.resolve(ARCHIVO_ARG)
  let nombres = []
  try {
    nombres = await readdir(DIRECTORIO_PRIVADO)
  } catch {
    throw new Error('No existe el directorio local de historiales: ' + DIRECTORIO_PRIVADO)
  }
  const candidatos = nombres
    .filter(n => /^recorridos-\d{4}-\d{2}-\d{2}-\d{3}\.json$/.test(n))
    .sort()
    .reverse()
  if (!candidatos.length) throw new Error('No hay datasets históricos locales preparados')
  return path.join(DIRECTORIO_PRIVADO, candidatos[0])
}

const TMAX = 30_000
const ETAPAS = [
  {
    id: 'tolerancia_reanudacion',
    titulo: 'Tolerancia de reanudación alrededor de 15 s',
    configs: [
      ['baseline', {}],
      ['tol-250ms', { toleranciaReanudacionMs: 250 }],
      ['tol-500ms', { toleranciaReanudacionMs: 500 }],
      ['tol-1000ms', { toleranciaReanudacionMs: 1000 }],
      ['tol-2000ms', { toleranciaReanudacionMs: 2000 }],
    ],
  },
  {
    id: 'reserva_y_buffer',
    titulo: 'Reserva mínima/máxima y buffer adaptativo',
    configs: [
      ['baseline', {}],
      ['buffer-min-600', { bufferMinimoMs: 600 }],
      ['buffer-min-1000', { bufferMinimoMs: 1000 }],
      ['buffer-min-1500', { bufferMinimoMs: 1500 }],
      ['buffer-min-2000', { bufferMinimoMs: 2000 }],
      ['buffer-max-5000', { bufferMaximoMs: 5000 }],
      ['buffer-max-15000', { bufferMaximoMs: 15_000 }],
      ['jitter-buffer-x1', { multiplicadorJitterBuffer: 1 }],
      ['jitter-buffer-x4', { multiplicadorJitterBuffer: 4 }],
      ['perdida-buffer-x0.5', { multiplicadorPerdidaBuffer: 0.5 }],
      ['perdida-buffer-x1.5', { multiplicadorPerdidaBuffer: 1.5 }],
    ],
  },
  {
    id: 'consumo_cola',
    titulo: 'Consumo gradual de cola y recuperación de atraso',
    configs: [
      ['baseline', {}],
      ['divisor-700', { factorConsumoDivisorMs: 700 }],
      ['divisor-3000', { factorConsumoDivisorMs: 3000 }],
      ['divisor-5000', { factorConsumoDivisorMs: 5000 }],
      ['factor-max-1.0', { factorVelocidadMax: 1.0 }],
      ['factor-max-1.2', { factorVelocidadMax: 1.2 }],
      ['factor-min-0.85', { factorVelocidadMin: 0.85 }],
      ['factor-min-1.0', { factorVelocidadMin: 1.0 }],
      ['vel-max-22', { velocidadMaximaMs: 22 }],
    ],
  },
  {
    id: 'frenado_y_reapertura',
    titulo: 'Frenado progresivo, reapertura del movimiento y transición',
    configs: [
      ['baseline', {}],
      ['frenado-3', { frenadoMps2: 3 }],
      ['frenado-12', { frenadoMps2: 12 }],
      ['tau-acel-120', { tauAceleracionMs: 120 }],
      ['tau-acel-300', { tauAceleracionMs: 300 }],
      ['tau-freno-100', { tauFrenadoMs: 100 }],
      ['tau-freno-180', { tauFrenadoMs: 180 }],
      ['transicion-max-30s', { transicionMaxMs: TMAX }],
      ['transicion-vel-10', { transicionMaxMs: TMAX, velocidadTransicionMaximaMs: 10 }],
      ['transicion-vel-6', { transicionMaxMs: TMAX, velocidadTransicionMaximaMs: 6 }],
      ['transicion-vel-4', { transicionMaxMs: TMAX, velocidadTransicionMaximaMs: 4 }],
      ['transicion-vel-3', { transicionMaxMs: TMAX, velocidadTransicionMaximaMs: 3 }],
      ['transicion-vel-2', { transicionMaxMs: TMAX, velocidadTransicionMaximaMs: 2 }],
    ],
  },
  {
    id: 'margen_adaptativo',
    titulo: 'Margen temporal adaptativo',
    configs: [
      ['baseline', {}],
      ['margen-250', { margenReanudacionAdaptativoMs: 250 }],
      ['margen-500', { margenReanudacionAdaptativoMs: 500 }],
      ['margen-1000', { margenReanudacionAdaptativoMs: 1000 }],
      ['margen-2000', { margenReanudacionAdaptativoMs: 2000 }],
    ],
  },
]

const FINALISTAS = [
  {
    id: 'espera-minima',
    nombre: 'Espera mínima',
    opciones: { transicionMaxMs: TMAX, velocidadTransicionMaximaMs: 2, toleranciaReanudacionMs: 1000, factorVelocidadMin: 0.95 },
  },
  {
    id: 'espera-equilibrada',
    nombre: 'Espera equilibrada',
    opciones: { transicionMaxMs: TMAX, velocidadTransicionMaximaMs: 2.5, toleranciaReanudacionMs: 1000, factorVelocidadMin: 0.95 },
  },
  {
    id: 'equilibrada',
    nombre: 'Equilibrada',
    opciones: { transicionMaxMs: TMAX, velocidadTransicionMaximaMs: 3, toleranciaReanudacionMs: 1000, factorVelocidadMin: 0.95 },
  },
  {
    id: 'latencia-baja',
    nombre: 'Latencia baja',
    opciones: { transicionMaxMs: TMAX, velocidadTransicionMaximaMs: 3.25, toleranciaReanudacionMs: 1000, factorVelocidadMin: 0.95 },
  },
  {
    id: 'latencia-minima',
    nombre: 'Latencia mínima',
    opciones: { transicionMaxMs: TMAX, velocidadTransicionMaximaMs: 3.5, toleranciaReanudacionMs: 1000, factorVelocidadMin: 0.95 },
  },
]
const ID_RECOMENDADO = 'equilibrada'

const fmtMs = (v, dec = 0) => v === null || v === undefined || !Number.isFinite(v) ? 'N/D' : v.toFixed(dec)
const fmtSeg = (v, dec = 2) => v === null || v === undefined || !Number.isFinite(v) ? 'N/D' : (v / 1000).toFixed(dec)
const fmtNum = (v, dec = 2) => v === null || v === undefined || !Number.isFinite(v) ? 'N/D' : v.toFixed(dec)
const pctMejora = (cand, base) => base > 0 ? ((base - cand) / base * 100).toFixed(1) + '%' : 'N/D'

function sanitizarEvaluacion(e) {
  return {
    ...e,
    porRuta: e.porRuta.map(r => ({
      id: r.id, etiquetas: r.etiquetas, duracionObservadaMs: r.duracionObservadaMs,
      distanciaM: r.distanciaM, motor: r.motor,
    })),
  }
}

async function main() {
  const inicio = performance.now()
  const archivo = await buscarArchivoLocal()
  const datosArchivo = await stat(archivo)
  const dataset = parsearDatasetHistorial(await readFile(archivo, 'utf8'))
  const perspectiva = construirPerspectivaCalibracion(dataset)

  const baseActual = evaluarCandidatoCalibracion(perspectiva, {}, 'actual-sin-cambios', 'actual')
  const legado = evaluarCandidatoCalibracion(perspectiva, {}, 'anterior', 'legado')

  const etapas = []
  for (const etapa of ETAPAS) {
    const filas = []
    for (const [nombre, opciones] of etapa.configs) {
      const ev = evaluarCandidatoCalibracion(perspectiva, opciones, nombre, 'actual')
      filas.push({
        nombre,
        opciones,
        pedido: ev.porPedido,
        unico: ev.segmentosUnicos,
      })
    }
    etapas.push({ id: etapa.id, titulo: etapa.titulo, filas })
  }

  const baselineSintetico = evaluarBaselineSintetico({})
  const integridadBase = verificarIntegridadSintetica({})
  const cadenciasBase = evaluarCadenciasSinteticas({})
  let matrizBase = null
  if (!RAPIDO) matrizBase = evaluarMatrizSintetica({})

  const agregarRegresionesMatriz = (matriz, base, regresiones) => {
    const revisarEscenario = (nombre, cand, ref) => {
      const relativo = (valor, baseValor) => baseValor > 0 ? (valor - baseValor) / baseValor : null
      const agregarSi = (etiqueta, actual, referencia, tolerancia = 0.01, absoluta = 0) => {
        const margen = Math.max(absoluta, referencia > 0 ? referencia * tolerancia : 0)
        if (actual > referencia + margen) {
          const rel = relativo(actual, referencia)
          const detalle = rel === null ? '' : ' (' + (rel >= 0 ? '+' : '') + (rel * 100).toFixed(1) + '%)'
          regresiones.push(etiqueta + ' ' + nombre + ': ' + fmtNum(actual, 2) + ' vs ' + fmtNum(referencia, 2) + detalle)
        }
      }
      agregarSi('espera de datos', cand.esperaDatosMediaMs, ref.esperaDatosMediaMs, 0.01)
      agregarSi('latencia visual', cand.latenciaVisualMediaMs, ref.latenciaVisualMediaMs, 0.01)
      agregarSi('resyncs', cand.resincronizacionesMedias, ref.resincronizacionesMedias, 0.01)
      agregarSi('salto sin resync', cand.saltoNoResyncMaxMedioM, ref.saltoNoResyncMaxMedioM, 0.02, 0.01)
      agregarSi('salto visual', cand.saltoVisualMaxMedioM, ref.saltoVisualMaxMedioM, 0.02, 0.01)
      agregarSi('vibración en reposo', cand.vibracionDetencionMediaMs, ref.vibracionDetencionMediaMs, 0, 0.5)
      agregarSi('congelamiento con cola', cand.congelamientoColaMediaMs, ref.congelamientoColaMediaMs, 0, 0.5)
      if (cand.movimientoFicticioTotalMs > 0.01) {
        regresiones.push('movimiento ficticio ' + nombre + ': ' + fmtNum(cand.movimientoFicticioTotalMs, 4) + ' ms')
      }
      agregarSi('desviación de trayectoria', cand.desviacionTrayectoriaMediaM, ref.desviacionTrayectoriaMediaM, 0.1, 0.01)
      agregarSi('CPU', cand.procesamientoPromedioMsPaso, ref.procesamientoPromedioMsPaso, 0.3, 0.0001)
    }
    revisarEscenario('limpia', matriz.limpio, base.limpio)
    revisarEscenario('estrés', matriz.estres, base.estres)
  }

  const finalistas = []
  for (const finalista of FINALISTAS) {
    const ev = evaluarCandidatoCalibracion(perspectiva, finalista.opciones, finalista.id, 'actual')
    const objetivos = evaluarObjetivosHistoricos(ev, baseActual)
    const baseline = evaluarBaselineSintetico(finalista.opciones)
    const integridad = verificarIntegridadSintetica(finalista.opciones)
    const cadencias = evaluarCadenciasSinteticas(finalista.opciones)
    let matriz = null
    const regresiones = []
    if (!baseline.cumpleReferencia) {
      regresiones.push('baseline sintético sin ruido alterado (Δlat ' +
        fmtMs(baseline.maxDeltaLatenciaMs, 1) + ' ms, Δsalto ' +
        fmtNum(baseline.maxDeltaSaltoM, 4) + ' m)')
    }
    const fallasIntegridad = integridad.filter(i => !i.ok).map(i => i.nombre)
    if (fallasIntegridad.length) {
      regresiones.push('falla integridad sintética 6F/6F.5: ' + fallasIntegridad.join(', '))
    }
    if (!RAPIDO && matrizBase) {
      matriz = evaluarMatrizSintetica(finalista.opciones)
      if (!matriz.limpio.mismasMuestras || !matriz.limpio.calendarioIgual ||
          !matriz.estres.mismasMuestras || !matriz.estres.calendarioIgual) {
        regresiones.push('calendario o muestras distintas en matriz')
      }
      agregarRegresionesMatriz(matriz, matrizBase, regresiones)
    }
    finalistas.push({
      id: finalista.id,
      nombre: finalista.nombre,
      opciones: finalista.opciones,
      evaluacion: ev,
      objetivos,
      objetivosCumplidos: objetivos.filter(o => o.ok).length,
      baselineSintetico: baseline,
      integridad,
      cadencias,
      matriz,
      regresiones,
    })
  }

  finalistas.sort((a, b) => {
    if (b.objetivosCumplidos !== a.objetivosCumplidos) return b.objetivosCumplidos - a.objetivosCumplidos
    const wa = a.evaluacion.porPedido.esperaMovimientoMs
    const wb = b.evaluacion.porPedido.esperaMovimientoMs
    return wa - wb
  })

  const duracionTrabajoMs = performance.now() - inicio
  const reporte = {
    dataset: {
      archivo: path.basename(archivo),
      bytesArchivo: datosArchivo.size,
      recorridos: dataset.recorridos.length,
      formato: dataset.formato,
      version: dataset.version,
    },
    perspectiva: {
      totales: perspectiva.totales,
      grupos: perspectiva.grupos,
      foldCalibracion: perspectiva.foldCalibracion,
      foldValidacion: perspectiva.foldValidacion,
      recorridosPedido: perspectiva.recorridosPedido.map(r => r.id),
      recorridosUnicos: perspectiva.recorridosUnicos.map(r => r.id),
    },
    objetivo: OBJETIVOS_CALIBRACION,
    baseActual: sanitizarEvaluacion(baseActual),
    legado: sanitizarEvaluacion(legado),
    integridadBase,
    cadenciasBase,
    recomendacionExperimental: ID_RECOMENDADO,
    etapas,
    finalistas: finalistas.map(f => ({
      id: f.id,
      nombre: f.nombre,
      opciones: f.opciones,
      evaluacion: sanitizarEvaluacion(f.evaluacion),
      objetivos: f.objetivos,
      objetivosCumplidos: f.objetivosCumplidos,
      baselineSintetico: f.baselineSintetico,
      integridad: f.integridad,
      cadencias: f.cadencias,
      matriz: f.matriz,
      matrizBase: RAPIDO ? null : matrizBase,
      regresiones: f.regresiones,
    })),
    duracionTrabajoMs,
    ejecucionRapida: RAPIDO,
  }

  if (SALIDA_JSON) {
    const contenido = JSON.stringify(reporte, null, 2) + '\n'
    if (SALIDA_ARG) {
      const salida = validarSalidaPrivada(SALIDA_ARG)
      await mkdir(path.dirname(salida), { recursive: true, mode: 0o700 })
      await writeFile(salida, contenido, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      console.log('Calibración JSON escrita en ' + salida)
    } else process.stdout.write(contenido)
    return
  }

  const lineas = []
  lineas.push('# Calibración experimental — motor GPS histórico')
  lineas.push('')
  lineas.push('- Dataset local: ' + path.basename(archivo) + ' (' + datosArchivo.size + ' bytes, ' + dataset.recorridos.length + ' recorridos). Sin extracción adicional ni Supabase.')
  lineas.push('- Perspectiva por pedido: ' + perspectiva.recorridosPedido.length + ' recorridos, ' + perspectiva.totales.posicionesPedido + ' posiciones, ' + perspectiva.totales.segmentosPedido + ' segmentos.')
  lineas.push('- Perspectiva por segmento GPS único: ' + perspectiva.recorridosUnicos.length + ' recorridos representativos, ' + perspectiva.totales.posicionesUnicas + ' posiciones únicas, ' + perspectiva.totales.segmentosUnicos + ' segmentos únicos; ' + perspectiva.totales.segmentosDuplicados + ' segmentos repetidos evitados; ' + (perspectiva.totales.segundosCompartidosDuplicadosMs / 1000).toFixed(1) + ' s compartidos dejados de duplicar.')
  lineas.push('- Folds agrupados por componentes compartidos: calibración=[' + perspectiva.foldCalibracion.join(', ') + '] · validación=[' + perspectiva.foldValidacion.join(', ') + ']. Ningún grupo compartido cruza ambos folds.')
  lineas.push('- Duración total del banco: ' + (duracionTrabajoMs / 1000).toFixed(2) + ' s' + (RAPIDO ? ' (modo --rapido sin matriz sintética).' : '.'))
  lineas.push('- Sin coordenadas ni datos personales; solo IDs anónimos y agregados.')
  lineas.push('')
  lineas.push('## Objetivos experimentales')
  lineas.push('')
  lineas.push('Espera durante movimiento <=150 s (base ' + fmtSeg(baseActual.porPedido.esperaMovimientoMs, 2) + ' s); resyncs <=2 (base ' + baseActual.porPedido.resincronizaciones + '); congelamiento con cola <=0 ms; pendiente final <=0,01 m; latencia ponderada <=13,2 s (base ' + fmtSeg(baseActual.porPedido.latenciaPonderadaMs, 2) + ' s).')
  lineas.push('')
  lineas.push('## Exploración por etapas (resultado por pedido y por segmento único)')
  for (const etapa of etapas) {
    lineas.push('')
    lineas.push('### ' + etapa.titulo)
    lineas.push('')
    lineas.push('| Config | Espera mov. pedido / único (s) | Resync pedido / único | Latencia pond. pedido / único (s) | Congelado (ms) | Pendiente final (m) | Salto sin resync máx. pedido / único (m/s) |')
    lineas.push('|---|---:|---:|---:|---:|---:|---:|')
    for (const f of etapa.filas) {
      lineas.push('| ' + [
        f.nombre,
        fmtSeg(f.pedido.esperaMovimientoMs, 1) + ' / ' + fmtSeg(f.unico.esperaMovimientoMs, 1),
        String(f.pedido.resincronizaciones) + ' / ' + String(f.unico.resincronizaciones),
        fmtSeg(f.pedido.latenciaPonderadaMs, 2) + ' / ' + fmtSeg(f.unico.latenciaPonderadaMs, 2),
        fmtMs(f.pedido.congelamientoColaMs, 0),
        fmtNum(f.pedido.distanciaPendienteFinalM, 2),
        fmtNum(f.pedido.mayorSaltoSinResyncMaxMps, 2) + ' / ' + fmtNum(f.unico.mayorSaltoSinResyncMaxMps, 2),
      ].join(' | ') + ' |')
    }
  }
  lineas.push('')
  lineas.push('## Referencias: motor anterior y actual sin cambios')
  lineas.push('')
  lineas.push('| Motor | Espera mov. pedido / único (s) | Resync pedido / único | Latencia pond. pedido / único (s) | Atraso pond. (m) | Antigüedad pond. (s) | Congelado (ms) | Pendiente final (m) | Muestras rechazadas | Vaciado (s) | Salto sin resync máx. pedido / único (m/s) |')
  lineas.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
  for (const [nombre, ev] of [['Legado', legado], ['Actual sin cambios', baseActual]]) {
    lineas.push('| ' + [
      nombre,
      fmtSeg(ev.porPedido.esperaMovimientoMs, 1) + ' / ' + fmtSeg(ev.segmentosUnicos.esperaMovimientoMs, 1),
      String(ev.porPedido.resincronizaciones) + ' / ' + String(ev.segmentosUnicos.resincronizaciones),
      fmtSeg(ev.porPedido.latenciaPonderadaMs, 2) + ' / ' + fmtSeg(ev.segmentosUnicos.latenciaPonderadaMs, 2),
      fmtNum(ev.porPedido.atrasoPonderadoM, 2),
      fmtSeg(ev.porPedido.antiguedadPonderadaMs, 1),
      fmtMs(ev.porPedido.congelamientoColaMs, 0),
      fmtNum(ev.porPedido.distanciaPendienteFinalM, 2),
      String(ev.porPedido.muestrasRechazadas),
      fmtSeg(ev.porPedido.tiempoVaciadoMs, 1),
      fmtNum(ev.porPedido.mayorSaltoSinResyncMaxMps, 2) + ' / ' + fmtNum(ev.segmentosUnicos.mayorSaltoSinResyncMaxMps, 2),
    ].join(' | ') + ' |')
  }
  lineas.push('')
  lineas.push('## Cinco finalistas (ordenados por objetivos cumplidos y continuidad)')
  lineas.push('')
  lineas.push('| # | Configuración | Parámetros | Espera mov. pedido (s) | Mejora espera | Resync pedido | Latencia pond. pedido (s) | Congelado (ms) | Pendiente final (m) | Salto sin resync máx. (m/s) | Objetivos | Vaciado pedido (s) | Atraso pond. (m) |')
  lineas.push('|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|')
  finalistas.forEach((f, i) => {
    const m = f.evaluacion.porPedido
    lineas.push('| ' + [
      String(i + 1),
      f.nombre + ' (' + f.id + ')' + (f.id === ID_RECOMENDADO ? ' — recomendada' : ''),
      JSON.stringify(f.opciones),
      fmtSeg(m.esperaMovimientoMs, 1),
      pctMejora(m.esperaMovimientoMs, baseActual.porPedido.esperaMovimientoMs),
      String(m.resincronizaciones),
      fmtSeg(m.latenciaPonderadaMs, 2),
      fmtMs(m.congelamientoColaMs, 0),
      fmtNum(m.distanciaPendienteFinalM, 2),
      fmtNum(m.mayorSaltoSinResyncMaxMps, 2),
      f.objetivosCumplidos + '/' + f.objetivos.length,
      fmtSeg(m.tiempoVaciadoMs, 1),
      fmtNum(m.atrasoPonderadoM, 2),
    ].join(' | ') + ' |')
  })
  const recomendada = finalistas.find(f => f.id === ID_RECOMENDADO)
  if (recomendada) {
    const rm = recomendada.evaluacion.porPedido
    lineas.push('')
    lineas.push('Recomendación experimental (NO activada en producción): **' + recomendada.nombre + '** (' + recomendada.id + '). ' +
      'Espera durante movimiento ' + fmtSeg(rm.esperaMovimientoMs, 1) + ' s (' + pctMejora(rm.esperaMovimientoMs, baseActual.porPedido.esperaMovimientoMs) + ' menos), ' +
      'latencia ponderada ' + fmtSeg(rm.latenciaPonderadaMs, 2) + ' s (base ' + fmtSeg(baseActual.porPedido.latenciaPonderadaMs, 2) + ' s), ' +
      'resyncs ' + rm.resincronizaciones + ' (base ' + baseActual.porPedido.resincronizaciones + '), congelado ' + fmtMs(rm.congelamientoColaMs, 0) + ' ms, ' +
      'pendiente final ' + fmtNum(rm.distanciaPendienteFinalM, 2) + ' m, objetivos ' + recomendada.objetivosCumplidos + '/' + recomendada.objetivos.length + '.')
  }
  lineas.push('')
  lineas.push('### Validación en laboratorio sintético')
  lineas.push('')
  lineas.push('Matriz de 256 comparaciones por escenario: intervalos 2,5/5/8/15 s · jitter 0/1/3/5 s · pérdida 0/10/30/60 % · 1/20 cadetes (90 s simulados, semilla 20261220). ' +
    'Limpia sin eventos; estrés con semáforos, detención prolongada, recuperación de señal, corrección brusca, desvío, fuera de orden y cambio de cadete. ' +
    'Integridad = duplicados, timestamps atrasados, latidos, ráfagas, cola preservada en resync y pestaña oculta (6F/6F.5).')
  lineas.push('')
  lineas.push('| Configuración | Baseline sin ruido (Δlat / Δsalto) | Integridad 6F/6F.5 | Limpia: espera / latencia · resyncs · salto sin resync | Estrés: espera / latencia · resyncs · vibración · salto sin resync | Mov. ficticio limpio / estrés (ms) | CPU estrés (ms/paso) | Regresiones y tradeoffs |')
  lineas.push('|---|---|---|---|---|---:|---:|---|')
  const filaValidacion = (nombre, baseline, integridad, matriz, regresiones) => {
    const integ = integridad.every(i => i.ok) ? 'sí' : 'no (' + integridad.filter(i => !i.ok).map(i => i.nombre).join(', ') + ')'
    const limpio = matriz
      ? fmtSeg(matriz.limpio.esperaDatosMediaMs, 2) + ' / ' + fmtSeg(matriz.limpio.latenciaVisualMediaMs, 2) + ' s · ' +
        fmtNum(matriz.limpio.resincronizacionesMedias, 2) + ' · ' + fmtNum(matriz.limpio.saltoNoResyncMaxMedioM, 2) + ' m'
      : 'no ejecutada (--rapido)'
    const estres = matriz
      ? fmtSeg(matriz.estres.esperaDatosMediaMs, 2) + ' / ' + fmtSeg(matriz.estres.latenciaVisualMediaMs, 2) + ' s · ' +
        fmtNum(matriz.estres.resincronizacionesMedias, 2) + ' · ' + fmtMs(matriz.estres.vibracionDetencionMediaMs, 1) + ' ms · ' +
        fmtNum(matriz.estres.saltoNoResyncMaxMedioM, 2) + ' m'
      : 'no ejecutada (--rapido)'
    const fict = matriz ? fmtNum(matriz.limpio.movimientoFicticioTotalMs, 4) + ' / ' + fmtNum(matriz.estres.movimientoFicticioTotalMs, 4) : 'N/D'
    const cpu = matriz ? fmtNum(matriz.estres.procesamientoPromedioMsPaso, 4) : 'N/D'
    const reg = regresiones.length ? regresiones.join('; ') : 'ninguna'
    return '| ' + [
      nombre,
      baseline,
      integ,
      limpio,
      estres,
      fict,
      cpu,
      reg,
    ].join(' | ') + ' |'
  }
  const baseNoRuido = baselineSintetico.cumpleReferencia
    ? 'sí'
    : 'no (Δlat ' + fmtMs(baselineSintetico.maxDeltaLatenciaMs, 1) + ' ms / Δsalto ' + fmtNum(baselineSintetico.maxDeltaSaltoM, 4) + ' m)'
  lineas.push(filaValidacion(
    'Actual sin cambios', baseNoRuido, integridadBase, matrizBase,
    matrizBase ? [] : ['matriz no ejecutada'],
  ))
  for (const f of finalistas) {
    const delta = (f.baselineSintetico.cumpleReferencia ? 'sí' : 'no') +
      ' (' + fmtMs(f.baselineSintetico.maxDeltaLatenciaMs, 1) + ' ms / ' + fmtNum(f.baselineSintetico.maxDeltaSaltoM, 4) + ' m)'
    lineas.push(filaValidacion(
      f.id + (f.id === ID_RECOMENDADO ? ' (recomendada)' : ''),
      delta,
      f.integridad,
      f.matriz,
      f.regresiones,
    ))
  }
  lineas.push('')
  lineas.push('Referencia baseline sin ruido actual (2,5/5/8/15 s): ' +
    baselineSintetico.intervalos.map(i => fmtSeg(i.latenciaMs, 2) + ' s / ' + fmtNum(i.mayorSaltoM, 2) + ' m / ' + i.resincronizaciones + ' resync').join(' · ') + '.')
  lineas.push('')
  lineas.push('### Variaciones de cadencia en laboratorio sintético')
  lineas.push('')
  lineas.push('Escenario de estrés: 5 cadetes, jitter 1,2 s, pérdida 10 %, intervalos 3/10/12 s, 60 s simulados. Formato: espera / latencia / salto sin resync.')
  lineas.push('')
  lineas.push('| Configuración | 3 s | 10 s | 12 s |')
  lineas.push('|---|---:|---:|---:|')
  const fmtCad = c => fmtSeg(c.esperaDatosMs, 2) + ' s / ' + fmtSeg(c.latenciaMs, 2) + ' s / ' + fmtNum(c.saltoNoResyncM, 2) + ' m'
  lineas.push('| Actual sin cambios | ' + cadenciasBase.intervalos.map(fmtCad).join(' | ') + ' |')
  for (const f of finalistas) {
    lineas.push('| ' + f.id + (f.id === ID_RECOMENDADO ? ' (recomendada)' : '') + ' | ' +
      f.cadencias.intervalos.map(fmtCad).join(' | ') + ' |')
  }
  lineas.push('')
  lineas.push('### Pliegues agrupados y robustez por grupos compartidos')
  lineas.push('')
  lineas.push('| Configuración | Calibración pedido espera/latencia/resync | Validación pedido espera/latencia/resync | Calibración único espera/latencia/resync | Validación único espera/latencia/resync | Robustez (excluir grupo compartido) espera mín–máx (s) |')
  lineas.push('|---|---:|---:|---:|---:|---:|')
  for (const f of finalistas) {
    const cal = f.evaluacion.folds.calibracion
    const val = f.evaluacion.folds.validacion
    const rob = f.evaluacion.robustezGruposCompartidos.map(r => r.porPedido.esperaMovimientoMs)
    const robMin = rob.length ? Math.min(...rob) : NaN
    const robMax = rob.length ? Math.max(...rob) : NaN
    lineas.push('| ' + [
      f.id,
      fmtSeg(cal.porPedido.esperaMovimientoMs, 1) + ' / ' + fmtSeg(cal.porPedido.latenciaPonderadaMs, 2) + ' / ' + cal.porPedido.resincronizaciones,
      fmtSeg(val.porPedido.esperaMovimientoMs, 1) + ' / ' + fmtSeg(val.porPedido.latenciaPonderadaMs, 2) + ' / ' + val.porPedido.resincronizaciones,
      fmtSeg(cal.segmentosUnicos.esperaMovimientoMs, 1) + ' / ' + fmtSeg(cal.segmentosUnicos.latenciaPonderadaMs, 2) + ' / ' + cal.segmentosUnicos.resincronizaciones,
      fmtSeg(val.segmentosUnicos.esperaMovimientoMs, 1) + ' / ' + fmtSeg(val.segmentosUnicos.latenciaPonderadaMs, 2) + ' / ' + val.segmentosUnicos.resincronizaciones,
      fmtSeg(robMin, 1) + ' – ' + fmtSeg(robMax, 1),
    ].join(' | ') + ' |')
  }
  lineas.push('')
  lineas.push('## Límites del banco')
  lineas.push('')
  lineas.push('- Muestra piloto de 10 pedidos y 442 posiciones únicas: insuficiente para generalización; los resultados son orientativos para 7D.')
  lineas.push('- Las métricas de motor son reconstrucción simulada sobre el historial persistido, no Realtime productivo.')
  lineas.push('- Cada recorrido se simula completo para preservar continuidad temporal; la perspectiva única elige representantes por grupo compartido y no corta segmentos.')
  lineas.push('- No se modificó el motor productivo ni sus defaults; no se activa ninguna configuración automáticamente.')
  lineas.push('- No se ejecutó ninguna consulta adicional a Supabase ni a servicios externos.')
  lineas.push('')

  const contenido = lineas.join('\n')
  if (SALIDA_ARG) {
    const salida = validarSalidaPrivada(SALIDA_ARG)
    await mkdir(path.dirname(salida), { recursive: true, mode: 0o700 })
    await writeFile(salida, contenido, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    console.log('Informe de calibración escrito en ' + salida + ' (' + Buffer.byteLength(contenido) + ' bytes)')
  } else process.stdout.write(contenido)
}

main().catch((error) => {
  console.error('Error: ' + String(error?.message || error))
  process.exitCode = 1
})