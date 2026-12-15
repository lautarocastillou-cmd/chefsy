import whatsapp from 'whatsapp-web.js'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { endpoint, responder } from './respuesta.mjs'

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
  return (await res.json()).mensaje
}

client.on('qr', () => console.log('Vinculá el WhatsApp del local desde el QR en la ventana del navegador.'))
client.on('ready', () => console.log('Chefsitos está listo. Mantené abiertas ambas ventanas.'))
client.on('auth_failure', () => console.error('No se pudo vincular WhatsApp. Revisá los dispositivos vinculados.'))
client.on('disconnected', () => console.error('WhatsApp desconectado. Reiniciá el bot o usá el envío manual.'))
client.on('message', msg => {
  responder(client, msg, emitir).catch(() => console.error('No se pudo responder. Revisá el panel de solicitudes.'))
})
process.once('SIGINT', async () => {
  await client.destroy()
  process.exit(0)
})
client.initialize().catch(error => {
  console.error('No se pudo iniciar WhatsApp Web. Usá el envío manual.', error?.stack || error?.message || error)
  process.exit(1)
})
