#!/usr/bin/env node
// Analiza exclusivamente un dataset histórico local ya preparado.
// Reutiliza lib/historial-recorridos.ts, lib/reproductor-historial.ts y lib/analisis-historial.ts.
// Sin Supabase, fetch, credenciales, OSRM ni tiles externos.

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
  parsearDatasetHistorial,
} = await import('../lib/historial-recorridos.ts')
const {
  analizarDatasetHistorial,
  renderizarInformeMarkdown,
} = await import('../lib/analisis-historial.ts')

const argumentos = process.argv.slice(2)
const opcion = (nombre, defecto) => {
  const prefijo = '--' + nombre + '='
  const encontrado = argumentos.find(arg => arg.startsWith(prefijo))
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

async function main() {
  const inicio = performance.now()
  const archivo = await buscarArchivoLocal()
  const datos = await stat(archivo)
  const texto = await readFile(archivo, 'utf8')
  const dataset = parsearDatasetHistorial(texto)
  const analisis = analizarDatasetHistorial(dataset)
  const duracionAnalisisMs = performance.now() - inicio
  const meta = {
    archivo: path.basename(archivo),
    bytesArchivo: datos.size,
    duracionAnalisisMs,
    registrosEnArchivo: dataset.recorridos.length,
    notaEgress: 'El tamaño del JSON local no equivale necesariamente al egress real de Supabase.',
  }
  const contenido = SALIDA_JSON
    ? JSON.stringify({ ...analisis, meta }, null, 2) + '\n'
    : renderizarInformeMarkdown(analisis, {
      archivo: meta.archivo,
      bytesArchivo: meta.bytesArchivo,
      duracionAnalisisMs,
    })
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
