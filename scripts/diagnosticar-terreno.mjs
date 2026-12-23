#!/usr/bin/env node
// Bloque 9D experimental: diagnóstico offline de permanencia, ETA en
// simultáneos, políticas de confianza y evaluación por grupos. Sin red,
// Supabase, OSRM ni coordenadas en la salida.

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
const { evaluarDatasetValidacion, evaluarPorGruposIndependientes } = await import('../lib/validacion-terreno.ts')
const { diagnosticarPermanenciaDataset } = await import('../lib/diagnostico-permanencia.ts')
const { diagnosticarEtaDataset, ALTERNATIVAS_ETA } = await import('../lib/diagnostico-eta.ts')
const { evaluarConfianzaDataset, POLITICAS_CONFIANZA } = await import('../lib/confianza-terreno.ts')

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
const DETALLE_ID = opcion('detalle-id', '')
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
  if (!candidatos.length) {
    throw new Error('No hay datasets históricos locales preparados en ' + DIRECTORIO_PRIVADO)
  }
  return path.join(DIRECTORIO_PRIVADO, candidatos[0])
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
const fmtNum = (v, d = 1) => v === null || v === undefined || !Number.isFinite(v) ? 'N/D' : Number(v).toFixed(d)
const fmtPct = (v) => v === null || v === undefined ? 'N/D' : v.toFixed(1) + ' %'
const fmtM = (v) => v === null || v === undefined ? 'N/D' : Number(v).toFixed(1) + ' m'

function renderizarInforme(reporte) {
  const { permanencia, eta, confianza, grupos } = reporte
  const lineas = []
  lineas.push('# Diagnóstico experimental 9D — terreno')
  lineas.push('')
  lineas.push('- Archivo: ' + reporte.meta.archivo + ' (formato ' + reporte.meta.formato + ' v' + reporte.meta.version + ')')
  lineas.push('- Recorridos: ' + reporte.meta.recorridos + ' · muestras: ' + reporte.meta.muestras + ' · tiempo: ' + reporte.meta.duracionAnalisisMs.toFixed(1) + ' ms')
  lineas.push('- Sin Supabase, sin OSRM, sin red y sin coordenadas en el informe. Diagnóstico offline y experimental.')
  lineas.push('')

  lineas.push('## 9D.1 — Diagnóstico retrospectivo de permanencia')
  lineas.push('')
  lineas.push('- Permanencia compatible: ' + permanencia.permanenciaCompatible +
    ' · evidencia física cerca del destino sin permanencia compatible: ' + permanencia.evidenciaFisicaSinParadaCompatible +
    ' · evidencia insuficiente: ' + permanencia.evidenciaInsuficiente +
    ' · ausencia de parada compatible: ' + permanencia.ausenciaDeParadaCompatible +
    ' · sin destino: ' + permanencia.sinDestino)
  lineas.push('- Casos para revisión manual: ' + permanencia.casosRevisionManual +
    ' · con destino verificable: ' + permanencia.conDestinoVerificable +
    ' · distancia mínima mediana: ' + fmtM(permanencia.minDistanciaMedianaM) +
    ' · P90: ' + fmtM(permanencia.minDistanciaP90M))
  lineas.push('- Muestras dentro de 90 m: ' + permanencia.muestrasDentro90Total +
    ' · dentro de 60 m: ' + permanencia.muestrasDentro60Total +
    ' · huecos >15 s cerca del destino: ' + permanencia.huecosCercaDestinoMas15sTotal)
  lineas.push('- ' + permanencia.nota)
  lineas.push('')
  lineas.push('| Recorrido | Clasificación evidencia | Categoría 9C | Puntos | Dist. mín. | Dentro 90/60 m | Racha 90/60 m | Huecos cerca >15 s | Dispersión ≤60 m | Aprox. med. | Alej. med. | Mejor racha quieta | Motivos |')
  lineas.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|')
  for (const r of permanencia.recorridos) {
    const racha = r.mejorRachaQuieta
      ? r.mejorRachaQuieta.muestras + ' muestras/' + fmtMs(r.mejorRachaQuieta.duracionMs) +
        ' · d=' + fmtM(r.mejorRachaQuieta.distanciaCentroDestinoM) + ' · disp=' + fmtM(r.mejorRachaQuieta.dispersionM) +
        (r.mejorRachaQuieta.compatibleConReferencia ? ' · compatible' : ' · no compatible')
      : 'N/D'
    lineas.push('| ' + [
      r.id, r.clasificacionEvidencia, r.categoriaValidacion, r.puntos, fmtM(r.distanciaMinimaM),
      r.muestrasDentro90M + '/' + r.muestrasDentro60M,
      fmtMs(r.rachaDentro90Ms) + '/' + fmtMs(r.rachaDentro60Ms),
      r.huecosCercaDestinoMas15s + (r.mayorHuecoCercaDestinoMs === null ? '' : ' (máx ' + fmtMs(r.mayorHuecoCercaDestinoMs) + ')'),
      fmtM(r.dispersionMuestrasCerca60M),
      fmtNum(r.velocidadAproximacionMedianaMs, 2) + ' m/s',
      fmtNum(r.velocidadAlejamientoMedianaMs, 2) + ' m/s',
      racha,
      r.motivos.join(', ') || '—',
    ].join(' | ') + ' |')
  }
  lineas.push('')

  lineas.push('## 9D.2 — Diagnóstico causal del ETA y pedidos simultáneos')
  lineas.push('')
  lineas.push('- Recorridos con destino: ' + eta.conDestinoVerificable + ' · con entrada de referencia: ' + eta.conEntradaReferencia + ' · sin destino: ' + eta.sinDestino)
  lineas.push('- ' + eta.nota)
  lineas.push('')
  lineas.push('| Alternativa | n | Peso | MAE | Mediana | P90 | P95 | Sesgo |')
  lineas.push('|---|---|---|---|---|---|---|---|')
  for (const alternativa of ALTERNATIVAS_ETA) {
    const m = eta.metricasGlobales[alternativa.id]
    lineas.push('| ' + [
      alternativa.nombre, m.n, fmtNum(m.pesoTotal, 2), fmtMs(m.maeMs), fmtMs(m.medianaMs),
      fmtMs(m.p90Ms), fmtMs(m.p95Ms), fmtMs(m.sesgoMedioMs),
    ].join(' | ') + ' |')
  }
  lineas.push('')
  lineas.push('### Horizontes por alternativa (MAE / n)')
  lineas.push('')
  lineas.push('| Horizonte | ' + ALTERNATIVAS_ETA.map(a => a.nombre).join(' | ') + ' |')
  lineas.push('|---|' + '---|'.repeat(ALTERNATIVAS_ETA.length))
  for (const h of eta.metricasPorHorizonte) {
    lineas.push('| ' + h.etiqueta + ' | ' + ALTERNATIVAS_ETA.map(a => {
      const m = h.metricas[a.id]
      return m.n ? fmtMs(m.maeMs) + ' / ' + m.n : 'N/D'
    }).join(' | ') + ' |')
  }
  lineas.push('')
  if (eta.casosCriticos.length) {
    lineas.push('### Casos críticos (error absoluto ≥ 5 min)')
    lineas.push('')
    lineas.push('| Recorrido | Horizonte | Error actual | ' + ALTERNATIVAS_ETA.filter(a => a.id !== 'actual').map(a => 'Error ' + a.nombre).join(' | ') + ' | t muestra | Dist. destino | Hueco previo | Sin progreso causal | Vel. actual | Muestras 45 s |')
    lineas.push('|---|---|---|---|---|---|---|---|---|---|---|')
    for (const c of eta.casosCriticos) {
      const alt = ALTERNATIVAS_ETA.filter(a => a.id !== 'actual').map(a => fmtMs(c.errorPorAlternativa[a.id]))
      lineas.push('| ' + [
        c.id, c.etiquetaHorizonte, fmtMs(c.errorActualMs), ...alt,
        fmtMs(c.tRelMuestraMs), fmtM(c.contexto.distanciaDestinoM),
        c.contexto.huecoPrevioMs === null ? 'N/D' : fmtMs(c.contexto.huecoPrevioMs),
        fmtMs(c.contexto.sinProgresoCausalMs), c.contexto.velocidadActualMs === null ? 'N/D' : fmtNum(c.contexto.velocidadActualMs, 2) + ' m/s',
        c.contexto.muestrasEnVentana45s,
      ].join(' | ') + ' |')
    }
    lineas.push('')
  }
  if (DETALLE_ID) {
    const detalle = eta.recorridos.find(r => r.id === DETALLE_ID)
    if (detalle) {
      lineas.push('### Detalle causal — ' + DETALLE_ID)
      lineas.push('')
      lineas.push('- Categoría: ' + detalle.categoria + ' · peso: ' + fmtNum(detalle.peso, 3) +
        ' · entrada referencia: ' + fmtMs(detalle.tRelEntradaReferenciaMs) +
        ' · huecos >15 s antes de entrada: ' + detalle.contexto.huecosMayores15sAntesDeEntrada +
        ' · mayor hueco previo: ' + fmtMs(detalle.contexto.mayorHuecoPrevioMs) +
        ' · detención causal máxima: ' + fmtMs(detalle.contexto.sinProgresoMaximoAntesDeEntradaMs))
      lineas.push('')
      lineas.push('| Horizonte | t muestra | Restante ref. | Error actual | ' + ALTERNATIVAS_ETA.filter(a => a.id !== 'actual').map(a => 'Error ' + a.nombre).join(' | ') + ' | Dist. destino | Hueco previo | Sin progreso causal | Vel. actual | Fuente vel. |')
      lineas.push('|---|---|---|---|---|---|---|---|---|---|---|')
      for (const m of detalle.muestrasHorizonte) {
        lineas.push('| ' + [
          m.etiqueta, fmtMs(m.tRelMs), fmtMs(m.restanteReferenciaMs), fmtMs(m.predicciones.actual?.errorMs),
          ...ALTERNATIVAS_ETA.filter(a => a.id !== 'actual').map(a => fmtMs(m.predicciones[a.id]?.errorMs)),
          fmtM(m.contexto.distanciaDestinoM),
          m.contexto.huecoPrevioMs === null ? 'N/D' : fmtMs(m.contexto.huecoPrevioMs),
          fmtMs(m.contexto.sinProgresoCausalMs),
          m.contexto.velocidadActualMs === null ? 'N/D' : fmtNum(m.contexto.velocidadActualMs, 2) + ' m/s',
          m.contexto.fuenteVelocidadActual,
        ].join(' | ') + ' |')
      }
      lineas.push('')
    }
  }

  lineas.push('## 9D.3 — Políticas de confianza: error y disponibilidad')
  lineas.push('')
  lineas.push('- ' + confianza.nota)
  lineas.push('- Recorridos: ' + confianza.totalRecorridos + ' · señal insuficiente: ' + confianza.recorridosSenalInsuficiente)
  for (const [titulo, bloque] of [['ETA de entrada', confianza.llegada], ['ETA de confirmación', confianza.confirmacion]]) {
    lineas.push('')
    lineas.push('### ' + titulo + ' (base n=' + bloque.totalObservacionesBase + ', peso=' + fmtNum(bloque.pesoBase, 2) + ')')
    lineas.push('')
    lineas.push('| Política | Disponibilidad | n disponible | Peso disponible | MAE | Mediana | P90 | P95 | Cobertura rango usado | Amplitud mediana | Amplitud P90 |')
    lineas.push('|---|---|---|---|---|---|---|---|---|---|---|')
    for (const p of bloque.politicas) {
      lineas.push('| ' + [
        p.politica.nombre, fmtPct(p.disponibilidadPct), p.nDisponible, fmtNum(p.pesoDisponible, 2),
        fmtMs(p.maeMs), fmtMs(p.medianaMs), fmtMs(p.p90Ms), fmtMs(p.p95Ms),
        fmtPct(p.coberturaRangoUsadoPct), fmtMs(p.amplitudRangoUsadaMedianaMs),
        fmtMs(p.amplitudRangoUsadaP90Ms),
      ].join(' | ') + ' |')
    }
  }
  lineas.push('')

  lineas.push('## 9D.4 — Evaluación por grupos anónimos')
  lineas.push('')
  lineas.push('- ' + grupos.nota)
  lineas.push('- Grupos: ' + grupos.totalGrupos)
  lineas.push('')
  lineas.push('| Grupo | Recorridos | Evaluables | Splits | Entrada n grupo / resto | Entrada MAE grupo / resto | Confirmación n grupo / resto | Confirmación MAE grupo / resto |')
  lineas.push('|---|---|---|---|---|---|---|---|')
  for (const g of grupos.grupos) {
    lineas.push('| ' + [
      g.grupo, g.recorridos, g.recorridosEvaluables, g.splits.join(', ') || '—',
      g.evaluacionGrupo.llegada.n + ' / ' + g.evaluacionResto.llegada.n,
      fmtMs(g.evaluacionGrupo.llegada.maeMs) + ' / ' + fmtMs(g.evaluacionResto.llegada.maeMs),
      g.evaluacionGrupo.confirmacion.n + ' / ' + g.evaluacionResto.confirmacion.n,
      fmtMs(g.evaluacionGrupo.confirmacion.maeMs) + ' / ' + fmtMs(g.evaluacionResto.confirmacion.maeMs),
    ].join(' | ') + ' |')
  }
  lineas.push('')
  for (const limitacion of grupos.limitaciones) lineas.push('- ' + limitacion)
  lineas.push('')
  return lineas.join('\n')
}

async function main() {
  const inicio = performance.now()
  const archivo = await buscarArchivoLocal()
  const datos = await stat(archivo)
  const dataset = parsearDatasetHistorial(await readFile(archivo, 'utf8'))
  const evaluacion = evaluarDatasetValidacion(dataset)
  const permanencia = diagnosticarPermanenciaDataset(dataset, evaluacion)
  const eta = diagnosticarEtaDataset(dataset, evaluacion)
  const confianza = evaluarConfianzaDataset(dataset, evaluacion)
  const grupos = evaluarPorGruposIndependientes(dataset, evaluacion)
  const duracionAnalisisMs = performance.now() - inicio
  const meta = {
    archivo: path.basename(archivo),
    bytesArchivo: datos.size,
    formato: dataset.formato,
    version: dataset.version,
    origen: dataset.origen,
    recorridos: dataset.recorridos.length,
    muestras: dataset.recorridos.reduce((n, r) => n + r.muestras.length, 0),
    duracionAnalisisMs,
  }
  const reporte = {
    bloque: '9D diagnostico offline de terreno',
    meta,
    politicasConfianza: POLITICAS_CONFIANZA,
    permanencia,
    eta,
    confianza,
    grupos,
  }
  const contenido = SALIDA_JSON
    ? JSON.stringify(reporte, null, 2) + '\n'
    : renderizarInforme(reporte)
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
