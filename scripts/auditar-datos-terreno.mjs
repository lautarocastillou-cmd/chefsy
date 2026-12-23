#!/usr/bin/env node
// Bloque 9C.1 experimental: auditoría de datos disponibles para validar llegada y ETA.
// Lee el esquema verificado del repositorio y datasets históricos locales privados.
// No consulta Supabase, no hace red y no imprime coordenadas ni identificadores.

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

import { readFile, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { parsearDatasetHistorial } = await import('../lib/historial-recorridos.ts')

const args = process.argv.slice(2)
const opt = (nombre, defecto) => {
  const prefijo = '--' + nombre + '='
  const encontrado = args.find(a => a.startsWith(prefijo))
  return encontrado ? encontrado.slice(prefijo.length) : defecto
}
const RAIZ = path.resolve(fileURLToPath(new URL('../', import.meta.url)))
const ESQUEMA = path.resolve(opt('esquema', path.join(RAIZ, 'datos', 'esquema-verificado.json')))
const DIRECTORIO = path.resolve(opt('dir', path.join(homedir(), '.chefsy', 'historial-local')))
const SALIDA_JSON = args.includes('--json')

const COLUMNAS_PEDIDOS = [
  'ruta_historial', 'coordenadas', 'en_camino_at', 'entregado_at', 'orden_entrega',
  'cadete_id', 'estado', 'tipoEntrega', 'created_at', 'listo_at', 'reparto_at',
  'cadete_coordenadas', 'ubicacion_cadete',
]
const COLUMNAS_CADETES_RELEVANTES = ['lat', 'lng', 'accuracy', 'updated_at']

function normalizarClave(clave) {
  return clave.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

async function auditarEsquema() {
  let esquema
  try {
    esquema = JSON.parse(await readFile(ESQUEMA, 'utf8'))
  } catch {
    return { disponible: false, motivo: 'No se pudo leer el esquema verificado local', tablas: 0, columnas: {}, precisionGps: {} }
  }
  const tablas = esquema?.tablas ?? {}
  const pedidos = Array.isArray(tablas.pedidos) ? tablas.pedidos : []
  const cadetes = Array.isArray(tablas.cadetes) ? tablas.cadetes : []
  const columnasPedidos = {}
  for (const columna of COLUMNAS_PEDIDOS) columnasPedidos[columna] = pedidos.includes(columna)
  const columnasCadetes = {}
  for (const columna of COLUMNAS_CADETES_RELEVANTES) columnasCadetes[columna] = cadetes.includes(columna)
  const columnasPrecisionPedidos = pedidos.filter(c => /prec|accuracy|gps_precision/i.test(c) && normalizarClave(c) !== 'gps_activo')
  return {
    disponible: true,
    fuente: 'datos/esquema-verificado.json',
    tablas: Object.keys(tablas).length,
    columnas: columnasPedidos,
    columnasCadetes,
    precisionGps: {
      enPedidos: columnasPrecisionPedidos,
      rutaHistorialPersistidaLlevaPrecision: false,
      nota: 'La precisión (accuracy) llega por el API de ubicación en vivo y cadetes.accuracy, pero ruta_historial sólo persiste lat/lng/t y velocidad opcional; no se puede reconstruir precisión histórica por muestra.',
    },
  }
}

function resumirRecorridoDataset(recorrido) {
  const muestras = Array.isArray(recorrido?.muestras) ? recorrido.muestras : []
  const etiquetas = Array.isArray(recorrido?.etiquetas) ? recorrido.etiquetas : []
  return {
    puntos: muestras.length,
    conPrecision: muestras.some(m => m && typeof m.precision === 'number'),
    conDestino: Boolean(recorrido?.destino),
    conEnCamino: typeof recorrido?.enCaminoMs === 'number',
    conEntregado: typeof recorrido?.entregadoMs === 'number',
    conOrdenEntrega: typeof recorrido?.ordenEntrega === 'number',
    conGrupoTrayectoria: typeof recorrido?.grupoTrayectoria === 'string',
    etiquetas,
    inicioMs: muestras.length ? muestras[0].t : null,
    finMs: muestras.length ? muestras[muestras.length - 1].t : null,
  }
}

async function auditarLocales() {
  let nombres = []
  try {
    nombres = await readdir(DIRECTORIO)
  } catch {
    return { directorioDisponible: false, archivos: [], totalArchivos: 0, nota: 'No existe directorio local de historiales.' }
  }
  const archivos = nombres
    .filter(n => /^recorridos-\d{4}-\d{2}-\d{2}-\d{3}\.json$/.test(n))
    .sort()
  const resumenes = []
  for (const nombre of archivos) {
    const ruta = path.join(DIRECTORIO, nombre)
    const datos = await stat(ruta)
    try {
      const dataset = parsearDatasetHistorial(await readFile(ruta, 'utf8'))
      const recorridos = dataset.recorridos.map(resumirRecorridoDataset)
      const suma = (campo) => recorridos.filter(r => r[campo]).length
      resumenes.push({
        archivo: nombre,
        bytes: datos.size,
        formato: dataset.formato,
        version: dataset.version,
        origen: dataset.origen,
        recorridos: dataset.recorridos.length,
        muestrasTotales: recorridos.reduce((n, r) => n + r.puntos, 0),
        conPrecision: recorridos.filter(r => r.conPrecision).length,
        conDestino: suma('conDestino'),
        conEnCamino: suma('conEnCamino'),
        conEntregado: suma('conEntregado'),
        conOrdenEntrega: suma('conOrdenEntrega'),
        conGrupoTrayectoria: suma('conGrupoTrayectoria'),
        etiquetas: recorridos.reduce((acc, r) => {
          for (const etiqueta of r.etiquetas) acc[etiqueta] = (acc[etiqueta] ?? 0) + 1
          return acc
        }, {}),
      })
    } catch (error) {
      resumenes.push({
        archivo: nombre,
        bytes: datos.size,
        formato: 'inválido',
        version: null,
        origen: null,
        recorridos: 0,
        muestrasTotales: 0,
        errorLectura: String(error?.message || error),
      })
    }
  }
  const totalArchivos = resumenes.length
  const ultimo = resumenes[resumenes.length - 1] ?? null
  return {
    directorioDisponible: true,
    archivos: resumenes,
    totalArchivos,
    ultimo,
    destinosVerificables: resumenes.reduce((n, r) => n + (r.conDestino ?? 0), 0),
    nota: ultimo && (ultimo.conDestino ?? 0) === 0
      ? 'Los datos locales existentes no contienen destinos verificables; ETA debe mostrarse N/D hasta contar con dataset v2 o extracción piloto autorizada.'
      : 'Revisar por archivo: los campos opcionales v2 sólo se usan si están presentes.',
  }
}

function renderizarTexto(reporte) {
  const lineas = []
  lineas.push('# Auditoría de datos para validación de terreno (9C.1)')
  lineas.push('')
  lineas.push('- Sin consultas Supabase, sin red y sin coordenadas ni identificadores en la salida.')
  lineas.push('- Esquema verificado: ' + (reporte.esquema.disponible ? reporte.esquema.fuente + ' (' + reporte.esquema.tablas + ' tablas)' : 'no disponible'))
  lineas.push('')
  lineas.push('## Columnas disponibles en pedidos')
  lineas.push('')
  lineas.push('| Columna | Disponible |')
  lineas.push('|---|---|')
  for (const [columna, disponible] of Object.entries(reporte.esquema.columnas ?? {})) {
    lineas.push('| ' + columna + ' | ' + (disponible ? 'sí' : 'no') + ' |')
  }
  lineas.push('')
  lineas.push('## Precisión GPS histórica')
  lineas.push('')
  lineas.push('- Columnas tipo precisión en pedidos: ' +
    ((reporte.esquema.precisionGps?.enPedidos ?? []).join(', ') || 'ninguna'))
  lineas.push('- cadetes relevante: ' + Object.entries(reporte.esquema.columnasCadetes ?? {})
    .map(([k, v]) => k + '=' + (v ? 'sí' : 'no')).join(', '))
  lineas.push('- ' + (reporte.esquema.precisionGps?.nota ?? 'Sin datos'))
  lineas.push('')
  lineas.push('## Datasets locales')
  lineas.push('')
  if (!reporte.locales.directorioDisponible) {
    lineas.push('- Directorio local no disponible.')
  } else if (reporte.locales.totalArchivos === 0) {
    lineas.push('- Sin archivos de recorridos locales.')
  } else {
    lineas.push('| Archivo | Versión | Origen | Recorridos | Muestras | Con destino | Con entregado | Con precisión |')
    lineas.push('|---|---|---|---|---|---|---|---|')
    for (const a of reporte.locales.archivos) {
      lineas.push('| ' + [
        a.archivo, a.version ?? 'N/D', a.origen ?? 'N/D', a.recorridos, a.muestrasTotales,
        a.conDestino ?? 'N/D', a.conEntregado ?? 'N/D', a.conPrecision ?? 'N/D',
      ].join(' | ') + ' |')
    }
  }
  lineas.push('')
  lineas.push('## Diagnóstico')
  lineas.push('')
  lineas.push('- Destinos verificables en datos locales: ' + (reporte.locales.destinosVerificables ?? 0) + '.')
  lineas.push('- ' + reporte.locales.nota)
  lineas.push('- Si faltan destinos, la extracción piloto preparada es de una única lectura y máximo 20 pedidos con columnas mínimas, sin ejecutar contra producción en esta etapa.')
  lineas.push('')
  return lineas.join('\n')
}

const esquema = await auditarEsquema()
const locales = await auditarLocales()
const reporte = { bloque: '9C.1 auditoria de datos', esquema, locales }
if (SALIDA_JSON) {
  process.stdout.write(JSON.stringify(reporte, null, 2) + '\n')
} else {
  process.stdout.write(renderizarTexto(reporte))
}
