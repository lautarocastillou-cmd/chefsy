import whatsapp from 'whatsapp-web.js'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { endpoint, endpointEstado, enviarSiguiente } from './respuesta.mjs'

const token = process.env.CHEFSITOS_BOT_TOKEN
if (!token || token.length < 32) throw new Error('Configurá CHEFSITOS_BOT_TOKEN en el bot y el servidor.')
const destino = endpoint(process.env.CHEFSITOS_URL)
const urlEstado = endpointEstado(process.env.CHEFSITOS_URL)
const version = (() => {
  try { return JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version || null } catch { return null }
})()
const carpeta = join(process.env.LOCALAPPDATA || homedir(), 'Chefsy', 'BotChefsitos')
const navegadores = [
  process.env.CHEFSITOS_BROWSER_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean)
const executablePath = navegadores.find(ruta => existsSync(ruta))

const LATIDO_MS = 45_000
const CONSULTA_MS = 4_000
const ESPERAS_RECONEXION_MS = [10_000, 30_000, 60_000, 120_000, 300_000]

let client = null
let estado = 'iniciando'
let detalle = 'Iniciando WhatsApp Web.'
let qr = null
let numero = null
let nombre = null
let bateria = null
let mensajes = 0
let conectado = false
let trabajando = false
let reintentos = 0
let corriendo = true
let cerrando = false
let temporizadorReconexion = null
let cadenaClientes = Promise.resolve()
let latiendo = false
let latidoPendiente = false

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

async function enviarLatido(espera = 12_000) {
  try {
    if (estado === 'conectado' && client) await leerLinea()
    const res = await fetch(urlEstado, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(espera),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        estado, numero, nombre, bateria, detalle,
        qr: estado === 'esperando_qr' ? qr : null,
        version, mensajes,
      }),
    })
    if (res.status === 204 || !res.ok) return
    const data = await res.json().catch(() => null)
    if (data?.comando === 'reconectar' && corriendo) await reconectar('Reconexión pedida desde el panel.')
  } catch {
    // Sin conexión con el servidor: el próximo latido lo reintenta.
  }
}

async function latir() {
  if (latiendo) { latidoPendiente = true; return }
  latiendo = true
  try {
    do {
      latidoPendiente = false
      await enviarLatido()
    } while (latidoPendiente)
  } finally {
    latiendo = false
  }
}

function informar(nuevo, motivo = null) {
  estado = nuevo
  detalle = motivo
  void latir()
}

const soloDigitos = valor => String(valor || '').replace(/\D/g, '')

async function leerLinea() {
  try {
    const info = client?.info
    const wid = info?.wid
    if (wid) {
      let usuario = soloDigitos(wid.user)
      const serializado = wid._serialized || (wid.user ? wid.user + '@c.us' : '')
      if (serializado.endsWith('@lid') && typeof client.getContactLidAndPhone === 'function') {
        const ids = await client.getContactLidAndPhone([serializado]).catch(() => []) || []
        const pn = ids.find(id => id?.lid === serializado)?.pn
        if (pn) usuario = soloDigitos(String(pn).replace(/@.*$/, ''))
      }
      if (/^\d{10,15}$/.test(usuario)) numero = usuario
    }
    if (info?.pushname) nombre = String(info.pushname).slice(0, 120)
    try {
      const nivel = await client?.pupPage?.evaluate(() =>
        typeof navigator.getBattery === 'function'
          ? navigator.getBattery().then(b => Math.round(b.level * 100))
          : null)
      if (Number.isInteger(nivel) && nivel >= 0 && nivel <= 100) bateria = nivel
    } catch { /* batería opcional */ }
  } catch { /* datos opcionales */ }
}

function crearCliente() {
  const cliente = new whatsapp.Client({
    authStrategy: new whatsapp.LocalAuth({ dataPath: join(carpeta, 'perfil') }),
    webVersionCache: { type: 'local', path: join(carpeta, 'cache') },
    puppeteer: { headless: false, ...(executablePath ? { executablePath } : {}) },
  })
  cliente.on('qr', texto => {
    if (client !== cliente || !corriendo) return
    qr = texto
    informar('esperando_qr', 'Escaneá el QR desde el panel o la ventana del navegador.')
    console.log('Vinculá el WhatsApp del local escaneando el QR desde el panel o la ventana del navegador.')
  })
  cliente.on('ready', () => {
    if (client !== cliente || !corriendo) return
    conectado = true
    reintentos = 0
    qr = null
    console.log('Chefsitos está listo para enviar enlaces y avisos.')
    void leerLinea().finally(() => { if (client === cliente && conectado && corriendo) informar('conectado', null) })
    void consultar()
  })
  cliente.on('auth_failure', error => {
    if (client !== cliente || !corriendo) return
    conectado = false
    console.error('No se pudo vincular WhatsApp.', error || '')
    programarReconexion('Falló la vinculación de WhatsApp')
  })
  cliente.on('disconnected', motivo => {
    if (client !== cliente || !corriendo) return
    conectado = false
    console.error('WhatsApp desconectado.', motivo || '')
    programarReconexion('WhatsApp desconectado' + (motivo ? ' (' + motivo + ')' : ''))
  })
  const falloInicio = error => {
    if (client !== cliente || !corriendo) return
    conectado = false
    console.error('No se pudo iniciar WhatsApp Web.', error?.stack || error?.message || error)
    programarReconexion('No se pudo iniciar WhatsApp Web')
  }
  try {
    cliente.initialize().catch(falloInicio)
  } catch (error) {
    falloInicio(error)
  }
  return cliente
}

async function cerrarCliente() {
  const viejo = client
  client = null
  if (!viejo) return
  try { await viejo.destroy() } catch { /* ya estaba cerrado */ }
}

function crearYArrancar() {
  cadenaClientes = cadenaClientes.catch(() => {}).then(async () => {
    if (!corriendo || cerrando) return
    await cerrarCliente()
    if (!corriendo || cerrando) return
    client = crearCliente()
  })
  return cadenaClientes
}

function programarReconexion(motivo) {
  if (!corriendo || cerrando || temporizadorReconexion) return
  const espera = ESPERAS_RECONEXION_MS[Math.min(reintentos, ESPERAS_RECONEXION_MS.length - 1)]
  reintentos += 1
  informar('reconectando', motivo + '. Reintento en ' + Math.round(espera / 1000) + ' s.')
  temporizadorReconexion = setTimeout(() => {
    temporizadorReconexion = null
    void crearYArrancar()
  }, espera)
}

async function reconectar(motivo) {
  if (!corriendo || cerrando) return
  if (temporizadorReconexion) {
    clearTimeout(temporizadorReconexion)
    temporizadorReconexion = null
  }
  reintentos = 0
  conectado = false
  qr = null
  informar('reconectando', motivo)
  await crearYArrancar()
}

async function consultar() {
  if (!conectado || trabajando || !client || !corriendo) return
  trabajando = true
  try {
    if (await enviarSiguiente(client, emitir)) {
      mensajes += 1
      console.log('Mensaje enviado.')
    }
  } catch {
    console.error('No se pudo completar el envío. Revisá la conexión y el número de WhatsApp.')
  } finally {
    trabajando = false
  }
}

const intervaloLatido = setInterval(() => { if (!cerrando) void latir() }, LATIDO_MS)
const intervaloConsulta = setInterval(() => void consultar(), CONSULTA_MS)

void latir()
void crearYArrancar()

async function apagar() {
  if (cerrando) return
  cerrando = true
  corriendo = false
  conectado = false
  clearInterval(intervaloLatido)
  clearInterval(intervaloConsulta)
  if (temporizadorReconexion) {
    clearTimeout(temporizadorReconexion)
    temporizadorReconexion = null
  }
  estado = 'detenido'
  detalle = 'El bot se cerró manualmente.'
  qr = null
  await enviarLatido(3000)
  await cerrarCliente()
  process.exit(0)
}
process.once('SIGINT', () => void apagar())
process.once('SIGTERM', () => void apagar())
