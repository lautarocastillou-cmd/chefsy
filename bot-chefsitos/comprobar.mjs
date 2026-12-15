import { existsSync } from 'node:fs'
import { endpoint } from './respuesta.mjs'

const token = process.env.CHEFSITOS_BOT_TOKEN
if (!token || token.length < 32) throw new Error('Falta CHEFSITOS_BOT_TOKEN.')
const url = endpoint(process.env.CHEFSITOS_URL)
const navegador = [
  process.env.CHEFSITOS_BROWSER_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find(ruta => ruta && existsSync(ruta))
console.log(navegador ? 'Navegador disponible.' : 'Se usará el navegador de Puppeteer si está instalado.')
try {
  // Una solicitud inválida comprueba la autenticación sin emitir códigos.
  const respuesta = await fetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (respuesta.status !== 400) {
    console.error('El servidor no aceptó la comprobación. Revisá la URL y el token del servidor.')
    process.exitCode = 1
  } else console.log('Servidor accesible y token aceptado. No se envió ningún mensaje.')
} catch {
  console.error('Servidor no disponible. Revisá CHEFSITOS_URL y reiniciá el servidor tras configurar el token.')
  process.exitCode = 1
}
