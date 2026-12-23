#!/usr/bin/env node
// Prepara datasets locales privados de recorridos históricos de Chefsy.
//
// Modos:
//   node scripts/preparar-recorridos-historicos.mjs --entrada=crudo.json
//   node --env-file=.env.local scripts/preparar-recorridos-historicos.mjs --extraer --limite=40
//
// --entrada procesa un JSON local (arreglo de filas tipo pedidos.ruta_historial)
// sin red. --extraer es una lectura única, limitada y de solo lectura contra
// Supabase; no se ejecuta automáticamente y no guarda identificadores originales.
// El archivo resultante queda fuera del repositorio en ~/.chefsy/historial-local
// (configurable con --salida=<directorio fuera del repo y de public/>).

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

import { readFile, writeFile, mkdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const {
  FORMATO_HISTORIAL,
  LIMITE_EXTRACCION_DEFECTO,
  LIMITE_EXTRACCION_MAX,
  VERSION_HISTORIAL_V2,
  prepararDatasetDesdeFilasPedidos,
  serializarDatasetHistorial,
  tamanoJsonBytes,
  ORIGENES_PERMITIDOS,
} = await import('../lib/historial-recorridos.ts')

const argumentos = process.argv.slice(2)
const opcion = (nombre, defecto) => {
  const prefijo = '--' + nombre + '='
  const encontrado = argumentos.find(arg => arg.startsWith(prefijo))
  return encontrado ? encontrado.slice(prefijo.length) : defecto
}
const entero = (valor, defecto, min, max) => {
  const n = Number.parseInt(String(valor), 10)
  if (!Number.isFinite(n)) return defecto
  return Math.max(min, Math.min(max, n))
}

const RAIZ_REPO = path.resolve(fileURLToPath(new URL('../', import.meta.url)))
const DIRECTORIO_DEFECTO = path.join(homedir(), '.chefsy', 'historial-local')
const ENTRADA = opcion('entrada', '')
const EXTRAER = argumentos.includes('--extraer')
const PLANIFICAR = argumentos.includes('--planificar-extraccion')
const VERSION_CRUDA = entero(opcion('version', '1'), 1, 1, 2)
const VERSION = VERSION_CRUDA === VERSION_HISTORIAL_V2 ? VERSION_HISTORIAL_V2 : 1
const LIMITE_DEFECTO = EXTRAER ? 10 : LIMITE_EXTRACCION_DEFECTO
const LIMITE_MAX = (EXTRAER || PLANIFICAR) && VERSION === VERSION_HISTORIAL_V2 ? 20 : LIMITE_EXTRACCION_MAX
const LIMITE_POR_DEFECTO = (EXTRAER || PLANIFICAR) && VERSION === VERSION_HISTORIAL_V2 ? 20 : LIMITE_DEFECTO
const LIMITE = entero(opcion('limite', String(LIMITE_POR_DEFECTO)), LIMITE_POR_DEFECTO, 1, LIMITE_MAX)
const SALIDA_CRUDA = opcion('salida', DIRECTORIO_DEFECTO)
const ORIGEN_ARG = opcion('origen', '')
const FECHA_ARG = opcion('fecha', '')

const fechaLocalIso = (d) => {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dia = String(d.getDate()).padStart(2, '0')
  return y + '-' + m + '-' + dia
}
const FECHA = FECHA_ARG || fechaLocalIso(new Date())
if (!/^\d{4}-\d{2}-\d{2}$/.test(FECHA) || !Number.isFinite(Date.parse(FECHA + 'T00:00:00Z'))) {
  throw new Error('La fecha de salida debe tener formato YYYY-MM-DD')
}

async function escribirArchivoExclusivo(directorio, fecha, texto) {
  for (let n = 1; n <= 999; n++) {
    const nombre = 'recorridos-' + fecha + '-' + String(n).padStart(3, '0') + '.json'
    const archivo = path.join(directorio, nombre)
    try {
      await writeFile(archivo, texto, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      return archivo
    } catch (error) {
      if (error?.code === 'EEXIST') continue
      throw error
    }
  }
  throw new Error('Se agotaron los nombres disponibles para la fecha ' + fecha)
}

function validarDirectorioPrivado(dir) {
  const abs = path.resolve(dir)
  const relRepo = path.relative(RAIZ_REPO, abs)
  if (relRepo === '' || (!relRepo.startsWith('..') && !path.isAbsolute(relRepo))) {
    throw new Error('El directorio de salida debe quedar fuera del repositorio para no exponer coordenadas en Git o en el bundle')
  }
  const publico = path.join(RAIZ_REPO, 'public')
  const relPublic = path.relative(publico, abs)
  if (relPublic === '' || (!relPublic.startsWith('..') && !path.isAbsolute(relPublic))) {
    throw new Error('El directorio de salida no puede estar dentro de public/')
  }
  return abs
}

async function leerFilasLocales(archivo) {
  if (!archivo) throw new Error('Falta --entrada=<archivo.json>')
  const texto = await readFile(path.resolve(archivo), 'utf8')
  let valor
  try {
    valor = JSON.parse(texto)
  } catch {
    throw new Error('La entrada local no contiene JSON válido')
  }
  if (Array.isArray(valor)) return valor
  if (valor && typeof valor === 'object' && Array.isArray(valor.filas)) return valor.filas
  throw new Error('La entrada local debe ser un arreglo de filas o un objeto con .filas')
}

async function extraerDeSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const clave = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !clave) {
    throw new Error('Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY para --extraer (usar --env-file=.env.local)')
  }
  const { createClient } = await import('@supabase/supabase-js')
  const cliente = createClient(url, clave, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, redirect: 'error' }) },
  })
  // Una sola consulta de solo lectura, columnas mínimas, límite configurable.
  // No se selecciona SELECT *, ni datos de cliente/dirección/importe.
  const consulta = VERSION === VERSION_HISTORIAL_V2
    ? cliente
      .from('pedidos')
      .select('cadete_id,ruta_historial,coordenadas,en_camino_at,entregado_at,orden_entrega')
    : cliente
      .from('pedidos')
      .select('cadete_id,ruta_historial,en_camino_at,entregado_at')
  const { data, error } = await consulta
    .eq('estado', 'entregado')
    .eq('tipoEntrega', 'delivery')
    .not('entregado_at', 'is', null)
    .order('entregado_at', { ascending: false })
    .limit(LIMITE)
    .retry(false)
  if (error) throw new Error('Error de lectura de pedidos: ' + (error.code || 'conexión no disponible'))
  return data || []
}

function imprimirResumen(dataset, resumen, estimadoBytes, realesBytes, archivo) {
  console.log('Dataset histórico local preparado (formato ' + FORMATO_HISTORIAL + ', versión ' + dataset.version + ')')
  if (dataset.version === VERSION_HISTORIAL_V2) {
    console.log('Metadatos v2: destinos=' + resumen.recorridosConDestino + ', sinDestino=' + resumen.recorridosSinDestino +
      ', gruposAnonimos=' + resumen.recorridosConGrupo + ', enCamino=' + resumen.recorridosConEnCamino +
      ', entregadoAdministrativo=' + resumen.recorridosConEntregado)
  }
  console.log('Origen: ' + dataset.origen + ' — recorridos: ' + resumen.rutasValidas +
    ' — descartados: ' + resumen.rutasDescartadas)
  console.log('Cantidad de muestras: entrada=' + resumen.puntosEntrada + ', válidas=' + resumen.puntosValidos +
    ', inválidas=' + resumen.puntosInvalidos + ', duplicadas=' + resumen.duplicadosEliminados +
    ', conflictos de timestamp=' + resumen.conflictosTimestamp + ', reordenadas=' + resumen.puntosReordenados)
  console.log('Duración observada total: ' + (resumen.duracionTotalObservadaMs / 1000).toFixed(1) +
    ' s — huecos de observación > 15 s: ' + resumen.huecosObservacion15s)
  console.log('Por etiqueta: ' + (Object.keys(resumen.porEtiqueta).sort().map(k => k + '=' + resumen.porEtiqueta[k]).join(', ') || 'ninguna'))
  console.log('Tamaño estimado del JSON: ' + estimadoBytes + ' bytes — tamaño real escrito: ' + realesBytes + ' bytes')
  console.log('Archivo local privado: ' + archivo)
  console.log('Las muestras son observadas; no se inventaron timestamps, precisión ni velocidad.')
}

function imprimirPlanExtraccion() {
  const columnas = VERSION === VERSION_HISTORIAL_V2
    ? 'cadete_id,ruta_historial,coordenadas,en_camino_at,entregado_at,orden_entrega'
    : 'cadete_id,ruta_historial,en_camino_at,entregado_at'
  const estimadoPorPedido = 54 * 70 + 200
  const estimadoTotal = LIMITE * estimadoPorPedido
  console.log('Plan de extracción piloto (no ejecutado)')
  console.log('- Versión del dataset: ' + VERSION + ' — formato ' + FORMATO_HISTORIAL)
  console.log('- Consultas de lectura: 1 (sin N+1)')
  console.log('- Tabla y filtros: pedidos · estado=entregado · tipoEntrega=delivery · entregado_at no nulo · orden entregado_at descendente')
  console.log('- Columnas mínimas: ' + columnas)
  console.log('- Límite máximo de filas: ' + LIMITE + ' (piloto v2 máximo 20)')
  console.log('- Tamaño previsto orientativo: ~' + estimadoPorPedido + ' bytes/pedido × ' + LIMITE +
    ' = ~' + estimadoTotal + ' bytes de JSON crudo sin compresión')
  console.log('- No guarda nombres, teléfonos, direcciones textuales, importes, credenciales ni IDs originales en el dataset preparado.')
  console.log('- Requiere autorización e informe previo antes de ejecutar; usar --extraer para ejecutar en una etapa posterior.')
}

async function main() {
  if (PLANIFICAR) {
    imprimirPlanExtraccion()
    return
  }
  if (!ENTRADA && !EXTRAER) {
    console.log('Uso offline:  node scripts/preparar-recorridos-historicos.mjs --entrada=<filas.json> [--version=1|2] [--limite=40] [--salida=<dir privado>]')
    console.log('Uso extracción piloto: node --env-file=.env.local scripts/preparar-recorridos-historicos.mjs --extraer --limite=10 [--version=2] [--salida=<dir privado>]')
    console.log('Plan sin red: node scripts/preparar-recorridos-historicos.mjs --version=2 --planificar-extraccion --limite=20')
    console.log('Directorio privado por defecto: ' + DIRECTORIO_DEFECTO + ' (archivos fechados y sin sobrescritura)')
    return
  }
  if (ENTRADA && EXTRAER) throw new Error('Usar un solo modo: --entrada o --extraer')
  const directorio = validarDirectorioPrivado(SALIDA_CRUDA)
  if (EXTRAER) imprimirPlanExtraccion()
  const filas = ENTRADA ? await leerFilasLocales(ENTRADA) : await extraerDeSupabase()
  const origen = ORIGEN_ARG && ORIGENES_PERMITIDOS.includes(ORIGEN_ARG)
    ? ORIGEN_ARG
    : (EXTRAER ? 'extraccion-supabase' : 'archivo-local')
  const { dataset, resumen } = prepararDatasetDesdeFilasPedidos(filas, { limite: LIMITE, origen, version: VERSION })
  if (!dataset.recorridos.length) {
    throw new Error('No se encontraron recorridos históricos válidos en las filas de entrada')
  }
  const texto = serializarDatasetHistorial(dataset)
  const estimadoBytes = tamanoJsonBytes(dataset)
  await mkdir(directorio, { recursive: true, mode: 0o700 })
  const archivo = await escribirArchivoExclusivo(directorio, FECHA, texto)
  const datos = await stat(archivo)
  imprimirResumen(dataset, resumen, estimadoBytes, datos.size, archivo)
}

main().catch((error) => {
  console.error('Error: ' + String(error?.message || error))
  process.exitCode = 1
})
