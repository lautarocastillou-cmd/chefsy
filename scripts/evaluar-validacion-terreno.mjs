#!/usr/bin/env node
// Bloque 9C.3 experimental: banco offline de validación de llegada y ETA.
// Lee un dataset histórico local privado (v1 o v2), evalúa de forma causal y
// resume métricas agregadas. Sin red, Supabase, OSRM ni coordenadas impresas.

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
const { evaluarDatasetValidacion, etiquetaHorizonte } = await import('../lib/validacion-terreno.ts')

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
const fmtMsRel = (absMs, inicioMs) => absMs === null || absMs === undefined ? 'N/D' : fmtMs(absMs - inicioMs)
const fmtPct = (v) => v === null || v === undefined ? 'N/D' : v.toFixed(1) + ' %'
const fmtM = (v) => v === null || v === undefined ? 'N/D' : v.toFixed(1) + ' m'
const fmtNum = (v, d = 1) => v === null || v === undefined ? 'N/D' : Number(v).toFixed(d)

function tablaMetricas(titulo, filas) {
  const lineas = []
  lineas.push('### ' + titulo)
  lineas.push('')
  lineas.push('| Grupo | n | Peso | MAE | Mediana | P90 | P95 | Sesgo | Adelanto medio | Retraso medio | Cobertura |')
  lineas.push('|---|---|---|---|---|---|---|---|---|---|---|')
  for (const [nombre, m] of filas) {
    lineas.push('| ' + [
      nombre,
      m.n,
      fmtNum(m.pesoTotal, 2),
      fmtMs(m.maeMs),
      fmtMs(m.medianaMs),
      fmtMs(m.p90Ms),
      fmtMs(m.p95Ms),
      fmtMs(m.sesgoMedioMs),
      fmtMs(m.adelantoMedioMs),
      fmtMs(m.retrasoMedioMs),
      m.coberturaPct === null ? 'N/D' : fmtPct(m.coberturaPct),
    ].join(' | ') + ' |')
  }
  lineas.push('')
  return lineas
}

function renderizarInforme(resultado, meta) {
  const lineas = []
  lineas.push('# Evaluación experimental 9C.3 — validación de terreno')
  lineas.push('')
  lineas.push('- Archivo: ' + meta.archivo + ' (formato ' + meta.formato + ' v' + meta.version + ', origen ' + meta.origen + ')')
  lineas.push('- Recorridos: ' + resultado.totalRecorridos + ' · muestras procesadas: ' + meta.muestras + ' · tiempo: ' + meta.duracionAnalisisMs.toFixed(1) + ' ms')
  lineas.push('- ' + resultado.notaReferencia)
  lineas.push('- Sin Supabase, sin OSRM, sin red y sin coordenadas en el informe.')
  lineas.push('')
  lineas.push('## Cobertura y casos')
  lineas.push('')
  lineas.push('- Con destino verificable: ' + resultado.conDestinoVerificable + ' / ' + resultado.totalRecorridos)
  lineas.push('- Sin destino verificable (ETA N/D): ' + resultado.sinDestino)
  lineas.push('- Referencias retrospectivas disponibles: ' + resultado.referenciasDisponibles)
  lineas.push('- Evidencia sin parada compatible: ' + resultado.sinParada)
  lineas.push('- Casos indeterminados: ' + resultado.indeterminados + ' · señal insuficiente: ' + resultado.senalInsuficiente)
  lineas.push('- Posibles falsos positivos sin parada compatible: ' + resultado.falsosPositivos)
  lineas.push('- Llegadas perdidas: ' + resultado.llegadasPerdidas)
  lineas.push('- Confirmaciones anticipadas respecto a 15 s de reposo aproximado: ' + resultado.confirmacionesAnticipadas +
    ' · con reposo completo: ' + resultado.confirmacionesReposoCompleto)
  lineas.push('- Anticipación mediana respecto a reposo aproximado (positiva = antes): ' + fmtMs(resultado.anticipacionRespectoAReposoMedianaMs))
  lineas.push('- Casos sugeridos para revisión manual: ' + resultado.revisionManual)
  if (resultado.totalRecorridos > 0 && resultado.sinDestino === resultado.totalRecorridos) {
    lineas.push('- Historial real sin destinos verificables: ETA N/D. No se usa el último GPS como destino ni entregado_at para calibrar.')
  }
  lineas.push('')
  lineas.push('## Métricas ETA')
  for (const tipo of ['llegada', 'confirmacion']) {
    const casos = resultado.recorridos.filter(r => r.observaciones.some(o => o.tipo === tipo && o.horizonteMs === null))
    const validacion = casos.filter(r => r.split === 'validacion').length
    lineas.push('- ETA de ' + (tipo === 'llegada' ? 'entrada' : 'confirmación') +
      ' — ' + casos.length + (casos.length === 1 ? ' recorrido evaluado, ' : ' recorridos evaluados, ') +
      validacion + ' en validación. Las muestras no son viajes independientes.')
  }
  lineas.push('')
  lineas.push(...tablaMetricas('Global', [
    ['ETA de entrada', resultado.metricas.llegada],
    ['ETA de confirmación', resultado.metricas.confirmacion],
  ]))
  lineas.push('### Horizontes (muestras suficientes)')
  lineas.push('')
  lineas.push('| Horizonte | n entrada | MAE entrada | P90 entrada | n confirmación | MAE confirmación | P90 confirmación |')
  lineas.push('|---|---|---|---|---|---|---|')
  for (const h of resultado.metricas.horizontes) {
    lineas.push('| ' + [
      etiquetaHorizonte(h.horizonteMs), h.llegada.n, fmtMs(h.llegada.maeMs), fmtMs(h.llegada.p90Ms),
      h.confirmacion.n, fmtMs(h.confirmacion.maeMs), fmtMs(h.confirmacion.p90Ms),
    ].join(' | ') + ' |')
  }
  lineas.push('')
  lineas.push(...tablaMetricas('Según tiempo restante (confirmación)', resultado.metricas.porTiempoRestante
    .map(g => [g.bucket, g.confirmacion])))
  lineas.push(...tablaMetricas('Según cadencia GPS (confirmación)', resultado.metricas.porCadencia
    .map(g => [g.bucket, g.confirmacion])))
  lineas.push(...tablaMetricas('Individual vs simultáneo (confirmación)', [
    ['individual', resultado.metricas.individual.confirmacion],
    ['simultaneo (peso compartido)', resultado.metricas.simultaneo.confirmacion],
  ]))
  lineas.push(...tablaMetricas('Separación calibración / validación (confirmación, reproducible; sin calibrar)', [
    ['calibracion', resultado.metricas.calibracion.confirmacion],
    ['validacion', resultado.metricas.validacion.confirmacion],
  ]))
  lineas.push('## Detalle por recorrido')
  lineas.push('')
  lineas.push('| Recorrido | Categoría | Destino | Puntos | Cadencia | Entrada radio | Parada ref. | Reposo 15 s | Confirmación detector | Entrega admin. | Revisión |')
  lineas.push('|---|---|---|---|---|---|---|---|---|---|---|')
  for (const r of resultado.recorridos) {
    lineas.push('| ' + [
      r.id,
      r.categoria,
      r.destinoVerificable ? 'sí' : 'no',
      r.puntos,
      r.cadenciaMedianaMs === null ? 'N/D' : fmtMs(r.cadenciaMedianaMs),
      fmtMsRel(r.referencia.entradaRadioMs, r.inicioMs),
      fmtMsRel(r.referencia.primeraDetencionCompatibleMs, r.inicioMs),
      fmtMsRel(r.referencia.reposo15sMs, r.inicioMs),
      fmtMsRel(r.llegadaEstimada.confirmadaEnMs, r.inicioMs),
      fmtMsRel(r.entregaAdministrativa.entregadoMs, r.inicioMs),
      r.revisionManual.sugerida ? r.revisionManual.motivos.join(' · ') : 'no',
    ].join(' | ') + ' |')
  }
  lineas.push('')
  return lineas.join('\n')
}

async function main() {
  const inicio = performance.now()
  const archivo = await buscarArchivoLocal()
  const datos = await stat(archivo)
  const texto = await readFile(archivo, 'utf8')
  const dataset = parsearDatasetHistorial(texto)
  const resultado = evaluarDatasetValidacion(dataset)
  const duracionAnalisisMs = performance.now() - inicio
  const meta = {
    archivo: path.basename(archivo),
    bytesArchivo: datos.size,
    formato: dataset.formato,
    version: dataset.version,
    origen: dataset.origen,
    muestras: dataset.recorridos.reduce((n, r) => n + r.muestras.length, 0),
    duracionAnalisisMs,
    notaEgress: 'El tamaño del JSON local no equivale necesariamente al egress real de Supabase.',
  }
  const sanitizarPunto = (punto) => punto ? { presente: true } : null
  const resultadoSinCoordenadas = {
    ...resultado,
    recorridos: resultado.recorridos.map(r => ({
      ...r,
      destino: r.destino ? { verificado: true } : null,
      referencia: { ...r.referencia, centro: sanitizarPunto(r.referencia.centro) },
      llegadaEstimada: {
        ...r.llegadaEstimada,
        centroZona: sanitizarPunto(r.llegadaEstimada.centroZona),
        posicionConfirmacion: sanitizarPunto(r.llegadaEstimada.posicionConfirmacion),
      },
    })),
  }
  const contenido = SALIDA_JSON
    ? JSON.stringify({ ...resultadoSinCoordenadas, meta }, null, 2) + '\n'
    : renderizarInforme(resultado, meta)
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
