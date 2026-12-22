// Ensayo local de una ruta fija. El último registro sustituye al destino
// desconocido, por lo que se excluyen ambos extremos de las métricas.
import { readFile, stat } from 'node:fs/promises'
import { get } from 'node:http'
import { crearAjusteCalles } from '../lib/ajuste-calles.ts'
import { parsearDatasetHistorial, TAMANO_MAXIMO_IMPORTACION_BYTES } from '../lib/historial-recorridos.ts'

function rutaLocal(a, b) {
  const par = p => p.lng + ',' + p.lat
  return new Promise((resolve, reject) => {
    // Sin proxy, redirecciones, reintentos ni proveedores alternativos.
    const req = get({
      hostname: '127.0.0.1', port: 5000,
      path: '/route/v1/driving/' + par(a) + ';' + par(b) + '?overview=full&geometries=geojson&steps=false',
      signal: AbortSignal.timeout(10000),
    }, res => {
      let body = ''
      res.setEncoding('utf8')
      res.on('error', reject)
      res.on('data', parte => {
        body += parte
        if (body.length > 2_000_000) req.destroy(new Error('Respuesta demasiado grande'))
      })
      res.on('end', () => {
        try {
          if (res.statusCode !== 200) return reject(new Error('OSRM local no disponible'))
          const data = JSON.parse(body)
          if (data.code === 'NoRoute') return resolve([])
          const puntos = data.routes?.[0]?.geometry?.coordinates
          if (data.code !== 'Ok' || !Array.isArray(puntos)) return reject(new Error('Geometría inválida'))
          resolve(puntos.map(([lng, lat]) => [lat, lng]))
        } catch (error) { reject(error) }
      })
    })
    req.on('error', reject)
  })
}

async function main() {
  const archivo = process.argv[2]
  if (!archivo || (await stat(archivo)).size > TAMANO_MAXIMO_IMPORTACION_BYTES) {
    throw new Error('Falta archivo o supera el límite')
  }
  const { recorridos } = parsearDatasetHistorial(await readFile(archivo, 'utf8'))
  const motivos = {}
  let puntos = 0, avisos = 0, rutas = 0, solicitudes = 0, ms = 0
  for (const { muestras } of recorridos.slice(0, 10)) {
    if (muestras.length < 3) continue
    const ruta = await rutaLocal(muestras[0], muestras.at(-1))
    solicitudes++
    if (ruta.length >= 2) rutas++
    const ajustar = crearAjusteCalles(ruta)
    ajustar(muestras[0])
    for (const m of muestras.slice(1, -1)) {
      const inicio = performance.now()
      const resultado = ajustar(m)
      ms += performance.now() - inicio
      const motivo = resultado?.motivo ?? 'ignorado'
      motivos[motivo] = (motivos[motivo] ?? 0) + 1
      if (resultado?.sugerirRecalculo) avisos++
      puntos++
    }
  }
  console.log('Ruta fija a último registro, sin recalcular. Los pedidos pueden compartir segmentos.')
  console.log(JSON.stringify({ solicitudes, rutas, puntos, motivos, avisos, msPorMuestra: ms / (puntos || 1) }))
}

main().catch(() => {
  console.error('No se completó el ensayo. Verificá el JSON histórico local y OSRM en loopback.')
  process.exitCode = 1
})
