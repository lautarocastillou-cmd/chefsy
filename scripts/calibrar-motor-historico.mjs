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
  evaluarSenalAdversa,
  seleccionarPerfilCalibrado,
  OBJETIVOS_CALIBRACION,
} = await import('../lib/calibracion-historial.ts')
const { PERFILES_MOTOR_GPS } = await import('../lib/perfil-motor-gps.ts')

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

const OPCIONES_BASE_CIERRE = {
  transicionMaxMs: TMAX,
  velocidadTransicionMaximaMs: 3,
  toleranciaReanudacionMs: 1000,
}
const VARIANTES_CIERRE = [0.65, 0.8, 0.95].map(factorVelocidadMin => ({
  id: 'factor-' + factorVelocidadMin.toFixed(2),
  etiqueta: 'Factor mínimo ' + factorVelocidadMin.toFixed(2),
  opciones: { ...OPCIONES_BASE_CIERRE, factorVelocidadMin },
}))
const OPCIONES_SENAL_ADVERSA_RAPIDA = {
  semillas: [10],
  intervalosGpsMs: [2500],
  duracionMs: 15_000,
}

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
  const configSenalAdversa = RAPIDO ? OPCIONES_SENAL_ADVERSA_RAPIDA : {}
  const senalAdversaBase = evaluarSenalAdversa({}, configSenalAdversa)
  let matrizBase = null
  if (!RAPIDO) matrizBase = evaluarMatrizSintetica({})

  const agregarRegresionesMatriz = (matriz, base, regresiones, criticas) => {
    const revisarEscenario = (nombre, cand, ref) => {
      const agregarSi = (etiqueta, actual, referencia, tolerancia, absoluta, critica) => {
        const margen = Math.max(absoluta, referencia > 0 ? referencia * tolerancia : 0)
        if (actual > referencia + margen) {
          const rel = referencia > 0 ? (actual - referencia) / referencia : null
          const detalle = rel === null ? '' : ' (' + (rel >= 0 ? '+' : '') + (rel * 100).toFixed(1) + '%)'
          const mensaje = etiqueta + ' ' + nombre + ': ' + fmtNum(actual, 2) + ' vs ' +
            fmtNum(referencia, 2) + detalle
          regresiones.push(mensaje)
          if (critica) criticas.push(mensaje)
        }
      }
      agregarSi('espera de datos', cand.esperaDatosMediaMs, ref.esperaDatosMediaMs, 0.01, 0, false)
      agregarSi('latencia visual', cand.latenciaVisualMediaMs, ref.latenciaVisualMediaMs, 0.01, 0, false)
      agregarSi('resyncs', cand.resincronizacionesMedias, ref.resincronizacionesMedias, 0.01, 0, false)
      agregarSi('congelamiento con cola', cand.congelamientoColaMediaMs, ref.congelamientoColaMediaMs, 0, 0.5, true)
      agregarSi('salto sin resync', cand.saltoNoResyncMaxMedioM, ref.saltoNoResyncMaxMedioM, 0.02, 0.01, true)
      agregarSi('salto visual', cand.saltoVisualMaxMedioM, ref.saltoVisualMaxMedioM, 0.02, 0.01, true)
      agregarSi('vibración en reposo', cand.vibracionDetencionMediaMs, ref.vibracionDetencionMediaMs, 0, 0.5, true)
      agregarSi('desviación de trayectoria', cand.desviacionTrayectoriaMediaM, ref.desviacionTrayectoriaMediaM, 0.1, 0.01, true)
      agregarSi('CPU', cand.procesamientoPromedioMsPaso, ref.procesamientoPromedioMsPaso, 0.3, 0.0001, true)
      if (cand.movimientoFicticioTotalMs > 0.01) {
        const mensaje = 'movimiento ficticio ' + nombre + ': ' +
          fmtNum(cand.movimientoFicticioTotalMs, 4) + ' ms'
        regresiones.push(mensaje)
        criticas.push(mensaje)
      }
    }
    revisarEscenario('limpia', matriz.limpio, base.limpio)
    revisarEscenario('estrés', matriz.estres, base.estres)
  }

  const variantes = []
  for (const definicion of VARIANTES_CIERRE) {
    const ev = evaluarCandidatoCalibracion(perspectiva, definicion.opciones, definicion.id, 'actual')
    const objetivos = evaluarObjetivosHistoricos(ev, baseActual)
    const baseline = evaluarBaselineSintetico(definicion.opciones)
    const integridad = verificarIntegridadSintetica(definicion.opciones)
    const cadencias = evaluarCadenciasSinteticas(definicion.opciones)
    const senalAdversa = evaluarSenalAdversa(definicion.opciones, configSenalAdversa)
    let matriz = null
    const regresiones = []
    const regresionesCriticas = []
    if (!baseline.cumpleReferencia) {
      const mensaje = 'baseline sintético sin ruido alterado (Δlat ' +
        fmtMs(baseline.maxDeltaLatenciaMs, 1) + ' ms, Δsalto ' +
        fmtNum(baseline.maxDeltaSaltoM, 4) + ' m)'
      regresiones.push(mensaje)
      regresionesCriticas.push(mensaje)
    }
    const fallasIntegridad = integridad.filter(i => !i.ok).map(i => i.nombre)
    if (fallasIntegridad.length) {
      const mensaje = 'falla integridad sintética 6F/6F.5: ' + fallasIntegridad.join(', ')
      regresiones.push(mensaje)
      regresionesCriticas.push(mensaje)
    }
    if (!RAPIDO && matrizBase) {
      matriz = evaluarMatrizSintetica(definicion.opciones)
      if (!matriz.limpio.mismasMuestras || !matriz.limpio.calendarioIgual ||
          !matriz.estres.mismasMuestras || !matriz.estres.calendarioIgual) {
        const mensaje = 'calendario o muestras distintas en matriz'
        regresiones.push(mensaje)
        regresionesCriticas.push(mensaje)
      }
      agregarRegresionesMatriz(matriz, matrizBase, regresiones, regresionesCriticas)
    }
    variantes.push({
      id: definicion.id,
      etiqueta: definicion.etiqueta,
      opciones: definicion.opciones,
      evaluacion: ev,
      objetivos,
      objetivosCumplidos: objetivos.filter(o => o.ok).length,
      objetivosTotal: objetivos.length,
      baselineSintetico: baseline,
      integridad,
      cadencias,
      matriz,
      senalAdversa,
      regresiones,
      regresionesCriticas,
    })
  }

  const seleccion = seleccionarPerfilCalibrado({
    latenciaPonderadaMs: baseActual.porPedido.latenciaPonderadaMs,
    senalAdversaEsperaGlobalMs: senalAdversaBase.esperaDatosMediaGlobalMs,
  }, variantes.map(v => ({
    id: v.id,
    opciones: v.opciones,
    esperaMovimientoMs: v.evaluacion.porPedido.esperaMovimientoMs,
    latenciaPonderadaMs: v.evaluacion.porPedido.latenciaPonderadaMs,
    resincronizaciones: v.evaluacion.porPedido.resincronizaciones,
    objetivosCumplidos: v.objetivosCumplidos,
    objetivosTotal: v.objetivosTotal,
    baselineOk: v.baselineSintetico.cumpleReferencia,
    integridadOk: v.integridad.every(i => i.ok),
    matrizOk: RAPIDO || (Boolean(v.matriz) && v.regresionesCriticas.length === 0),
    regresionesCriticas: v.regresionesCriticas,
    senalAdversaEsperaGlobalMs: v.senalAdversa.esperaDatosMediaGlobalMs,
  })))
  const varianteSeleccionada = variantes.find(v => v.id === seleccion.id) ?? null
  const mismoPerfil = (a, b) => JSON.stringify(
    Object.entries(a).sort(([x], [y]) => x.localeCompare(y)),
  ) === JSON.stringify(Object.entries(b).sort(([x], [y]) => x.localeCompare(y)))
  const seleccionCoincidePerfilCentral = varianteSeleccionada !== null &&
    mismoPerfil(varianteSeleccionada.opciones, PERFILES_MOTOR_GPS.calibrado)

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
    senalAdversaBase,
    criteriosSeleccion: seleccion.criterios,
    seleccion: {
      id: seleccion.id,
      opciones: varianteSeleccionada?.opciones ?? null,
      motivos: seleccion.motivos,
      provisional: RAPIDO,
      coincidePerfilCentralizado: seleccionCoincidePerfilCentral,
    },
    perfilCalibradoCentral: PERFILES_MOTOR_GPS.calibrado,
    etapas,
    variantes: variantes.map(v => ({
      id: v.id,
      etiqueta: v.etiqueta,
      opciones: v.opciones,
      evaluacion: sanitizarEvaluacion(v.evaluacion),
      objetivos: v.objetivos,
      objetivosCumplidos: v.objetivosCumplidos,
      baselineSintetico: v.baselineSintetico,
      integridad: v.integridad,
      cadencias: v.cadencias,
      senalAdversa: v.senalAdversa,
      matriz: v.matriz,
      matrizBase: RAPIDO ? null : matrizBase,
      regresiones: v.regresiones,
      regresionesCriticas: v.regresionesCriticas,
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
  lineas.push('## Tres variantes de cierre — resultados históricos')
  lineas.push('')
  lineas.push('| Configuración | Parámetros | Espera pedido / único (s) | Resync pedido / único | Latencia pond. pedido / único (s) | Atraso pond. (m) | Corrección mediana / máx. (m) | Congelado (ms) | Pendiente final (m) | Vaciado pedido (s) | Objetivos |')
  lineas.push('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|')
  const filaHistorica = (nombre, params, ev, etiquetaObjetivos) => {
    const m = ev.porPedido
    const u = ev.segmentosUnicos
    return '| ' + [
      nombre,
      params,
      fmtSeg(m.esperaMovimientoMs, 1) + ' / ' + fmtSeg(u.esperaMovimientoMs, 1),
      String(m.resincronizaciones) + ' / ' + String(u.resincronizaciones),
      fmtSeg(m.latenciaPonderadaMs, 2) + ' / ' + fmtSeg(u.latenciaPonderadaMs, 2),
      fmtNum(m.atrasoPonderadoM, 2),
      fmtNum(m.correccionDistanciaMedianaM, 2) + ' / ' + fmtNum(m.correccionDistanciaMaximaM, 2),
      fmtMs(m.congelamientoColaMs, 0),
      fmtNum(m.distanciaPendienteFinalM, 2),
      fmtSeg(m.tiempoVaciadoMs, 1),
      etiquetaObjetivos,
    ].join(' | ') + ' |'
  }
  lineas.push(filaHistorica('Actual sin cambios', '{}', baseActual, '—'))
  for (const v of variantes) {
    lineas.push(filaHistorica(
      v.etiqueta + ' (' + v.id + ')',
      JSON.stringify(v.opciones),
      v.evaluacion,
      v.objetivosCumplidos + '/' + v.objetivosTotal,
    ))
  }
  lineas.push('')
  lineas.push('### Matriz sintética completa — 256 combinaciones por escenario')
  lineas.push('')
  lineas.push('Intervalos 2,5/5/8/15 s · jitter 0/1/3/5 s · pérdida 0/10/30/60 % · 1/20 cadetes (90 s simulados, semilla 20261220). Limpia sin eventos; estrés con semáforos, detención prolongada, recuperación de señal, corrección brusca, desvío, fuera de orden y cambio de cadete. Integridad = 7 controles 6F/6F.5. En modo --rapido la matriz no se ejecuta.')
  lineas.push('')
  lineas.push('| Configuración | Baseline sin ruido | Integridad 6F/6F.5 | Limpia: espera / latencia (s) | Resyncs | Salto sin resync (m) | Salto visual (m) | Congelado (ms) | Mov. ficticio (ms) | Trayectoria / velocidad | CPU (ms/paso) |')
  lineas.push('|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|')
  const filaMatrizLimpia = (nombre, baseline, integridad, matriz) => {
    const b = baseline.cumpleReferencia ? 'sí' : 'no'
    const integ = integridad.every(i => i.ok) ? 'sí' : 'no'
    if (!matriz) {
      return '| ' + [nombre, b, integ, 'no ejecutada (--rapido)', 'N/D', 'N/D', 'N/D', 'N/D', 'N/D', 'N/D', 'N/D'].join(' | ') + ' |'
    }
    const m = matriz.limpio
    return '| ' + [
      nombre, b, integ,
      fmtSeg(m.esperaDatosMediaMs, 2) + ' / ' + fmtSeg(m.latenciaVisualMediaMs, 2),
      fmtNum(m.resincronizacionesMedias, 2),
      fmtNum(m.saltoNoResyncMaxMedioM, 2),
      fmtNum(m.saltoVisualMaxMedioM, 2),
      fmtMs(m.congelamientoColaMediaMs, 1),
      fmtNum(m.movimientoFicticioTotalMs, 4),
      fmtNum(m.desviacionTrayectoriaMediaM, 2) + ' m · ' + fmtNum(m.desviacionVelocidadMediaKmh, 2) + ' km/h',
      fmtNum(m.procesamientoPromedioMsPaso, 4),
    ].join(' | ') + ' |'
  }
  lineas.push(filaMatrizLimpia('Actual sin cambios', baselineSintetico, integridadBase, matrizBase))
  for (const v of variantes) {
    lineas.push(filaMatrizLimpia(v.etiqueta, v.baselineSintetico, v.integridad, v.matriz))
  }
  lineas.push('')
  lineas.push('| Configuración | Estrés: espera / latencia (s) | Resyncs | Vibración (ms) | Congelado (ms) | Salto sin resync (m) | Salto visual (m) | Mov. ficticio (ms) | Trayectoria / velocidad | CPU (ms/paso) | Regresiones y tradeoffs |')
  lineas.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|')
  const filaMatrizEstres = (nombre, matriz, regresiones) => {
    const reg = regresiones.length ? regresiones.join('; ') : 'ninguna'
    if (!matriz) {
      return '| ' + [nombre, 'no ejecutada (--rapido)', 'N/D', 'N/D', 'N/D', 'N/D', 'N/D', 'N/D', 'N/D', 'N/D', reg].join(' | ') + ' |'
    }
    const m = matriz.estres
    return '| ' + [
      nombre,
      fmtSeg(m.esperaDatosMediaMs, 2) + ' / ' + fmtSeg(m.latenciaVisualMediaMs, 2),
      fmtNum(m.resincronizacionesMedias, 2),
      fmtMs(m.vibracionDetencionMediaMs, 1),
      fmtMs(m.congelamientoColaMediaMs, 1),
      fmtNum(m.saltoNoResyncMaxMedioM, 2),
      fmtNum(m.saltoVisualMaxMedioM, 2),
      fmtNum(m.movimientoFicticioTotalMs, 4),
      fmtNum(m.desviacionTrayectoriaMediaM, 2) + ' m · ' + fmtNum(m.desviacionVelocidadMediaKmh, 2) + ' km/h',
      fmtNum(m.procesamientoPromedioMsPaso, 4),
      reg,
    ].join(' | ') + ' |'
  }
  lineas.push(filaMatrizEstres('Actual sin cambios', matrizBase, []))
  for (const v of variantes) {
    lineas.push(filaMatrizEstres(v.etiqueta, v.matriz, v.regresiones))
  }
  lineas.push('')
  lineas.push('Baseline sin ruido actual (2,5/5/8/15 s): ' +
    baselineSintetico.intervalos.map(i => fmtSeg(i.latenciaMs, 2) + ' s / ' + fmtNum(i.mayorSaltoM, 2) + ' m / ' + i.resincronizaciones + ' resync').join(' · ') + '.')
  lineas.push('')
  lineas.push('### Robustez ante señal adversa')
  lineas.push('')
  lineas.push('Laboratorio: 90 s, 40 km/h, 1 cadete, sin semáforos, semillas 10–15, jitter 3 s, pérdida 30 %. Métrica: espera media de datos por intervalo GPS (ms).' + (RAPIDO ? ' En modo --rapido se usa una muestra reducida.' : ''))
  lineas.push('')
  lineas.push('| Configuración | Espera 2,5 s | Espera 5 s | Espera 8 s | Media global | Δ espera vs actual | Latencia media global | Resync medio | Mov. ficticio medio |')
  lineas.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|')
  const filaAdversa = (nombre, adv) => {
    const porIntervalo = intervalo => {
      const item = adv.intervalos.find(i => i.intervaloGpsMs === intervalo)
      return item ? fmtMs(item.esperaDatosMediaMs, 0) + ' ms' : 'N/D'
    }
    const delta = senalAdversaBase.esperaDatosMediaGlobalMs > 0
      ? ((adv.esperaDatosMediaGlobalMs / senalAdversaBase.esperaDatosMediaGlobalMs - 1) * 100)
      : NaN
    const deltaTexto = Number.isFinite(delta) ? (delta >= 0 ? '+' : '') + delta.toFixed(1) + '%' : 'N/D'
    return '| ' + [
      nombre,
      porIntervalo(2500),
      porIntervalo(5000),
      porIntervalo(8000),
      fmtMs(adv.esperaDatosMediaGlobalMs, 0) + ' ms',
      deltaTexto,
      fmtMs(adv.latenciaMediaGlobalMs, 0) + ' ms',
      fmtNum(adv.resincronizacionesMediaGlobal, 2),
      fmtNum(adv.movimientoFicticioMedioGlobalMs, 4) + ' ms',
    ].join(' | ') + ' |'
  }
  lineas.push(filaAdversa('Actual sin cambios', senalAdversaBase))
  for (const v of variantes) {
    lineas.push(filaAdversa(v.etiqueta, v.senalAdversa))
  }
  lineas.push('')
  lineas.push('### Selección reproducible')
  lineas.push('')
  lineas.push('Criterios sin depender del ID: (1) 6/6 objetivos históricos; (2) baseline sin ruido sin alterar; (3) integridad 6F/6F.5; (4) matriz 256 sin regresiones críticas —muestras/calendario, movimiento ficticio, vibración, saltos, congelamiento, trayectoria o CPU—; (5) incremento de latencia histórica <= ' +
    seleccion.criterios.incrementoLatenciaHistoricaMaxMs + ' ms; (6) regresión media de espera en señal adversa <= +' +
    seleccion.criterios.regresionEsperaAdversaMaxPct + '% sobre actual. Desempate: menor espera adversa media, luego menor latencia histórica y luego menor espera histórica.')
  if (RAPIDO) lineas.push('')
  if (RAPIDO) lineas.push('Nota: en --rapido la matriz y la señal adversa son reducidas; esta selección es preliminar y no reemplaza la ejecución completa.')
  lineas.push('')
  lineas.push('| Configuración | Elegible | Motivos |')
  lineas.push('|---|---|---|')
  for (const motivo of seleccion.motivos) {
    lineas.push('| ' + [
      motivo.id,
      motivo.elegible ? 'sí' : 'no',
      motivo.razones.length ? motivo.razones.join('; ') : 'cumple todos los criterios',
    ].join(' | ') + ' |')
  }
  lineas.push('')
  if (varianteSeleccionada) {
    const rm = varianteSeleccionada.evaluacion.porPedido
    lineas.push((RAPIDO ? 'Selección preliminar' : 'Selección reproducible') + ' (NO activada en producción): **' +
      varianteSeleccionada.etiqueta + '** (' + varianteSeleccionada.id + ') con ' +
      JSON.stringify(varianteSeleccionada.opciones) + '. Espera histórica ' +
      fmtSeg(rm.esperaMovimientoMs, 1) + ' s (' +
      pctMejora(rm.esperaMovimientoMs, baseActual.porPedido.esperaMovimientoMs) + ' menos), latencia ' +
      fmtSeg(rm.latenciaPonderadaMs, 2) + ' s (base ' + fmtSeg(baseActual.porPedido.latenciaPonderadaMs, 2) +
      ' s), resyncs ' + rm.resincronizaciones + ', congelado ' + fmtMs(rm.congelamientoColaMs, 0) +
      ' ms, pendiente final ' + fmtNum(rm.distanciaPendienteFinalM, 2) + ' m, objetivos ' +
      varianteSeleccionada.objetivosCumplidos + '/' + varianteSeleccionada.objetivosTotal + '.')
    lineas.push('Perfil centralizado calibrado: ' + JSON.stringify(PERFILES_MOTOR_GPS.calibrado) +
      ' · coincide con la selección: ' + (seleccionCoincidePerfilCentral ? 'sí' : 'no') + '.')
  } else {
    lineas.push('Sin selección: ninguna variante cumplió todos los criterios con los datos de esta ejecución.')
  }
  lineas.push('')
  lineas.push('### Variaciones de cadencia en laboratorio sintético')
  lineas.push('')
  lineas.push('Escenario de estrés: 5 cadetes, jitter 1,2 s, pérdida 10 %, intervalos 3/10/12 s, 60 s simulados. Formato: espera / latencia / salto sin resync.')
  lineas.push('')
  lineas.push('| Configuración | 3 s | 10 s | 12 s |')
  lineas.push('|---|---:|---:|---:|')
  const fmtCad = c => fmtSeg(c.esperaDatosMs, 2) + ' s / ' + fmtSeg(c.latenciaMs, 2) + ' s / ' + fmtNum(c.saltoNoResyncM, 2) + ' m'
  lineas.push('| Actual sin cambios | ' + cadenciasBase.intervalos.map(fmtCad).join(' | ') + ' |')
  for (const v of variantes) {
    lineas.push('| ' + v.etiqueta + ' | ' + v.cadencias.intervalos.map(fmtCad).join(' | ') + ' |')
  }
  lineas.push('')
  lineas.push('### Pliegues agrupados y robustez por grupos compartidos')
  lineas.push('')
  lineas.push('| Configuración | Calibración pedido espera/latencia/resync | Validación pedido espera/latencia/resync | Calibración único espera/latencia/resync | Validación único espera/latencia/resync | Robustez (excluir grupo compartido) espera mín–máx (s) |')
  lineas.push('|---|---:|---:|---:|---:|---:|')
  for (const v of variantes) {
    const cal = v.evaluacion.folds.calibracion
    const val = v.evaluacion.folds.validacion
    const rob = v.evaluacion.robustezGruposCompartidos.map(r => r.porPedido.esperaMovimientoMs)
    const robMin = rob.length ? Math.min(...rob) : NaN
    const robMax = rob.length ? Math.max(...rob) : NaN
    lineas.push('| ' + [
      v.id,
      fmtSeg(cal.porPedido.esperaMovimientoMs, 1) + ' / ' + fmtSeg(cal.porPedido.latenciaPonderadaMs, 2) + ' / ' + cal.porPedido.resincronizaciones,
      fmtSeg(val.porPedido.esperaMovimientoMs, 1) + ' / ' + fmtSeg(val.porPedido.latenciaPonderadaMs, 2) + ' / ' + val.porPedido.resincronizaciones,
      fmtSeg(cal.segmentosUnicos.esperaMovimientoMs, 1) + ' / ' + fmtSeg(cal.segmentosUnicos.latenciaPonderadaMs, 2) + ' / ' + cal.segmentosUnicos.resincronizaciones,
      fmtSeg(val.segmentosUnicos.esperaMovimientoMs, 1) + ' / ' + fmtSeg(val.segmentosUnicos.latenciaPonderadaMs, 2) + ' / ' + val.segmentosUnicos.resincronizaciones,
      fmtSeg(robMin, 1) + ' – ' + fmtSeg(robMax, 1),
    ].join(' | ') + ' |')
  }
  lineas.push('## Límites del banco')
  lineas.push('')
  lineas.push('- Muestra piloto de 10 pedidos y 442 posiciones únicas: insuficiente para generalización; los resultados son orientativos para 7D.')
  lineas.push('- Las métricas de motor son reconstrucción simulada sobre el historial persistido, no Realtime productivo.')
  lineas.push('- Cada recorrido se simula completo para preservar continuidad temporal; la perspectiva única elige representantes por grupo compartido y no corta segmentos.')
  lineas.push('- El motor productivo conserva los defaults anteriores; el perfil calibrado queda definido de forma centralizada y reversible, sin activarse hasta la auditoría final de activación.')
  lineas.push('- La selección no depende del ID: se calcula con los criterios de objetivos, baseline, integridad, matriz, latencia histórica y señal adversa.')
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