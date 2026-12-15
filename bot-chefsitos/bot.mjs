import whatsapp from 'whatsapp-web.js'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { endpoint, enviarSiguiente } from './respuesta.mjs'

const token = process.env.CHEFSITOS_BOT_TOKEN
if (!token || token.length < 32) throw new Error('Configurá CHEFSITOS_BOT_TOKEN en el bot y el servidor.')
const destino = endpoint(process.env.CHEFSITOS_URL)
const carpeta = join(process.env.LOCALAPPDATA || homedir(), 'Chefsy', 'BotChefsitos')
const navegadores = [
  process.env.CHEFSITOS_BROWSER_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean)
const executablePath = navegadores.find(ruta => existsSync(ruta))
const client = new whatsapp.Client({
  authStrategy: new whatsapp.LocalAuth({ dataPath: join(carpeta, 'perfil') }),
  webVersionCache: { type: 'local', path: join(carpeta, 'cache') },
  puppeteer: { headless: false, ...(executablePath ? { executablePath } : {}) },
})

async function emitir(datos) {
  const res = await fetch(destino, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(datos),
  })
  if (res.status === 204) return null
  if (!res.ok) throw new Error('Servidor no disponible')
  return res.json()
}

client.on('qr', () => console.log('Vinculá el WhatsApp del local desde el QR en la ventana del navegador.'))
let conectado = false
let trabajando = false
async function consultar() {
  if (!conectado || trabajando) return
  trabajando = true
  try {
    if (await enviarSiguiente(client, emitir)) console.log('Enlace enviado.')
  } catch {
    console.error('No se pudo completar el envío. Revisá la conexión y el número de WhatsApp.')
  } finally {
    trabajando = false
  }
}
client.on('ready', () => {
  conectado = true
  console.log('Chefsitos está listo para enviar enlaces.')
  void consultar()
})
setInterval(consultar, 4000)
client.on('auth_failure', () => { conectado = false; console.error('Revisá la vinculación de WhatsApp.') })
client.on('disconnected', () => { conectado = false; console.error('WhatsApp desconectado. Reiniciá el bot.') })
process.once('SIGINT', async () => {
  await client.destroy()
  process.exit(0)
})
client.initialize().catch(error => {
  console.error('No se pudo iniciar WhatsApp Web.', error?.stack || error?.message || error)
  process.exit(1)
})
