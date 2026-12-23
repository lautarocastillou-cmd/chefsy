#!/usr/bin/env node
// Prepara geometrías privadas importables en /maptest a partir del dataset
// histórico local existente y OSRM exclusivamente en loopback.
// No consulta Supabase, no descarga mapas, no sigue redirecciones ni usa
// proveedores externos. No imprime coordenadas ni calles.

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

const {
  FORMATO_GEOMETRIAS_HISTORIAL,
  VERSION_GEOMETRIAS_HISTORIAL,
  TAMANO_MAXIMO_GEOMETRIAS_BYTES,
} = await import('../lib/geometrias-historial.ts')
const {
  parsearDatasetHistorial,
  TAMANO_MAXIMO_IMPORTACION_BYTES,
} = await import('../lib/historial-recorridos.ts')
const { firmaCalendarioHistorial } = await import('../lib/reproductor-historial.ts')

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
const BASE_ARG = opcion('base', 'http://127.0.0.1:5000')

function validarBaseLoopback(raw) {
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new Error('URL base de OSRM inválida')
  }
  if (url.protocol !== 'http:') throw new Error('La preparación local sólo usa HTTP en loopback')
  const host = url.hostname.toLowerCase()
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '[::1]' && host !== '::1') {
    throw new Error('La preparación local sólo permite OSRM en 127.0.0.1/localhost: nunca un servidor externo')
  }
  if (url.username || url.password) throw new Error('La URL de OSRM no debe incluir credenciales')
  return url.origin
}

function validarSalidaPrivada(archivo) {
  const abs = path.resolve(archivo)
  const relRepo = path.relative(RAIZ_REPO, abs)
  if (relRepo === '' || (!relRepo.startsWith('..') && !path.isAbsolute(relRepo))) {
    throw new Error('El archivo de geometrías no puede guardarse dentro del repositorio')
  }
  const publico = path.join(RAIZ_REPO, 'public')
  const relPublic = path.relative(publico, abs)
  if (relPublic === '' || (!relPublic.startsWith('..') && !path.isAbsolute(relPublic))) {
    throw new Error('El archivo de geometrías no puede guardarse dentro de public/')
  }
  return abs
}

async function buscarArchivoLocal() {
  if (ARCHIVO_ARG) return path.resolve(ARCHIVO_ARG)
  let nombres = []
  try {
    nombres = await readdir(DIRECTORIO_PRIVADO)
  } catch {
    throw new Error('No existe el directorio local de historiales')
  }
  const candidatos = nombres
    .filter(n => /^recorridos-\d{4}-\d{2}-\d{2}-\d{3}\.json$/.test(n))
    .sort()
    .reverse()
  if (!candidatos.length) throw new Error('No hay datasets históricos locales preparados')
  return path.join(DIRECTORIO_PRIVADO, candidatos[0])
}

async function escribirPrivado(contenido, salidaExplicita) {
  const contenidoBytes = Buffer.byteLength(contenido)
  if (contenidoBytes > TAMANO_MAXIMO_GEOMETRIAS_BYTES) {
    throw new Error('Las geometrías superan el tamaño máximo permitido para importación local')
  }
  if (salidaExplicita) {
    const salida = validarSalidaPrivada(salidaExplicita)
    await mkdir(path.dirname(salida), { recursive: true, mode: 0o700 })
    await writeFile(salida, contenido, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
    return salida
  }
  const fecha = new Date().toISOString().slice(0, 10)
  await mkdir(DIRECTORIO_PRIVADO, { recursive: true, mode: 0o700 })
  for (let seq = 1; seq <= 999; seq++) {
    const nombre = 'geometrias-' + fecha + '-' + String(seq).padStart(3, '0') + '.json'
    const salida = path.join(DIRECTORIO_PRIVADO, nombre)
    try {
      await writeFile(salida, contenido, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      return salida
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error
    }
  }
  throw new Error('No hay nombre disponible para el archivo privado de geometrías')
}

async function rutaLocal(base, origen, destino) {
  const coords = [origen, destino].map(p => p.lng.toFixed(6) + ',' + p.lat.toFixed(6)).join(';')
  const url = base + '/route/v1/driving/' + coords + '?overview=full&geometries=geojson&steps=false'
  let res
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'error' })
  } catch (error) {
    throw new Error('OSRM local no respondió para una geometría: ' + String(error?.message || error))
  }
  if (!res.ok) throw new Error('OSRM local devolvió HTTP ' + res.status)
  let data
  try {
    data = await res.json()
  } catch {
    throw new Error('OSRM local devolvió una respuesta no JSON')
  }
  if (data?.code !== 'Ok') throw new Error('OSRM local no pudo resolver una geometría (' + String(data?.code || 'sin code') + ')')
  const coordsRespuesta = data?.routes?.[0]?.geometry?.coordinates
  if (!Array.isArray(coordsRespuesta) || coordsRespuesta.length < 2) {
    throw new Error('OSRM local devolvió una geometría inválida')
  }
  const puntos = []
  for (const par of coordsRespuesta) {
    if (!Array.isArray(par) || par.length < 2) throw new Error('OSRM local devolvió un punto inválido')
    const lng = Number(par[0])
    const lat = Number(par[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new Error('OSRM local devolvió una coordenada fuera de rango')
    }
    puntos.push([lat, lng])
  }
  return puntos
}

async function main() {
  const base = validarBaseLoopback(BASE_ARG)
  const archivo = await buscarArchivoLocal()
  const infoArchivo = await stat(archivo)
  if (infoArchivo.size > TAMANO_MAXIMO_IMPORTACION_BYTES) {
    throw new Error('El dataset local supera el tamaño máximo permitido')
  }
  const dataset = parsearDatasetHistorial(await readFile(archivo, 'utf8'))
  if (!dataset.recorridos.length) throw new Error('El dataset no contiene recorridos')
  if (dataset.recorridos.length > 1000) throw new Error('El dataset contiene demasiados recorridos para geometrías')

  const recorridos = []
  let puntosTotales = 0
  let solicitudes = 0
  for (const recorrido of dataset.recorridos) {
    const muestras = recorrido.muestras
    if (muestras.length < 2) continue
    const puntos = await rutaLocal(base, muestras[0], muestras[muestras.length - 1])
    solicitudes++
    puntosTotales += puntos.length
    recorridos.push({ id: recorrido.id, calendario: firmaCalendarioHistorial(recorrido.muestras), puntos })
  }
  if (!recorridos.length) throw new Error('No se pudo obtener ninguna geometría')
  const documento = {
    formato: FORMATO_GEOMETRIAS_HISTORIAL,
    version: VERSION_GEOMETRIAS_HISTORIAL,
    generadoEn: new Date().toISOString(),
    origen: 'osrm-local-route-inicial',
    recorridos,
  }
  const contenido = JSON.stringify(documento, null, 2) + '\n'
  const salida = await escribirPrivado(contenido, SALIDA_ARG || '')
  console.log('Geometrías históricas escritas en ' + salida + ' (' + recorridos.length + ' recorridos, ' +
    puntosTotales + ' puntos, ' + solicitudes + ' solicitudes locales, ' + Buffer.byteLength(contenido) + ' bytes)')
}

main().catch((error) => {
  console.error('Error: ' + String(error?.message || error))
  process.exitCode = 1
})
