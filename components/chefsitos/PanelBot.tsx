'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { AlertTriangle, BatteryMedium, Bot, CheckCircle2, Clock, MessageSquare, Power, QrCode, RefreshCw, RotateCcw, Smartphone, WifiOff } from 'lucide-react'

type EstadoBot = {
  estado: string
  numero: string | null
  nombre: string | null
  bateria: number | null
  detalle: string | null
  qr: string | null
  qr_actualizado_en: string | null
  version: string | null
  mensajes: number | null
  iniciado_en: string
  actualizado_en: string
  comando: string | null
}
type Evento = { id: number; tipo: string; detalle: string | null; creado_en: string }
type Datos = {
  estado: EstadoBot | null
  eventos: Evento[]
  mensajes24h: number
  ultimoMensaje: string | null
  configurado: { numero: string | null; token: boolean; url: string | null }
  ahora: string
}

const ruta = '/api/admin/puntos/bot'
const SEGUNDOS_SIN_SENAL = 120

const fecha = (valor: string) => new Date(valor).toLocaleString('es-AR', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
})

function hace(segundos: number) {
  const s = Math.max(0, Math.round(segundos))
  if (s < 60) return 'hace ' + s + ' s'
  if (s < 3600) return 'hace ' + Math.round(s / 60) + ' min'
  if (s < 86400) return 'hace ' + Math.round(s / 3600) + ' h'
  return 'hace ' + Math.round(s / 86400) + ' d'
}

const normalizar = (numero: string) => numero.replace(/\D/g, '').replace(/^549?/, '')

const etiquetas: Record<string, string> = {
  conectado: 'Se conectó',
  esperando_qr: 'Pidió un QR nuevo',
  reconectando: 'Se desconectó y está reintentando',
  desconectado: 'Se desconectó',
  detenido: 'Se detuvo manualmente',
  error: 'Error',
  iniciando: 'Arrancó',
  comando: 'Pedido del panel',
}

function diagnostico(d: Datos, reloj: number) {
  const e = d.estado
  if (!e) return {
    titulo: 'Sin datos', texto: 'El bot nunca envió un latido desde esta instalación.',
    clase: 'border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200',
  }
  const edad = (reloj - new Date(e.actualizado_en).getTime()) / 1000
  if (edad > SEGUNDOS_SIN_SENAL) return {
    titulo: 'Sin señal', texto: 'No llega un latido hace ' + hace(edad).replace('hace ', '') + '. La PC del local está apagada, sin internet o el proceso se cerró.',
    clase: 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
  }
  if (e.estado === 'conectado') return {
    titulo: 'Conectado', texto: 'El bot está respondiendo desde ' + (e.numero ? '+' + e.numero : 'la línea vinculada') + '.',
    clase: 'border-emerald-400 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200',
  }
  if (e.estado === 'esperando_qr') return {
    titulo: 'Esperando QR', texto: 'La sesión no está vinculada. Escaneá el código desde WhatsApp del local.',
    clase: 'border-sky-400 bg-sky-50 text-sky-900 dark:border-sky-700 dark:bg-sky-950/40 dark:text-sky-200',
  }
  if (e.estado === 'reconectando') return {
    titulo: 'Reconectando', texto: e.detalle || 'El bot está reintentando la conexión solo.',
    clase: 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
  }
  if (e.estado === 'detenido') return {
    titulo: 'Detenido', texto: e.detalle || 'El bot se cerró manualmente. Abrí Iniciar.cmd para levantarlo.',
    clase: 'border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200',
  }
  return {
    titulo: e.estado === 'iniciando' ? 'Iniciando' : 'Error',
    texto: e.detalle || (e.estado === 'iniciando' ? 'El bot está levantando WhatsApp Web.' : 'El bot reportó un problema.'),
    clase: e.estado === 'iniciando'
      ? 'border-sky-400 bg-sky-50 text-sky-900 dark:border-sky-700 dark:bg-sky-950/40 dark:text-sky-200'
      : 'border-red-400 bg-red-50 text-red-900 dark:border-red-700 dark:bg-red-950/40 dark:text-red-200',
  }
}

export default function PanelBot() {
  const [reloj, actualizarReloj] = useState(0)
  const [datos, recibir] = useState<Datos | null>(null)
  const [cargando, cargar] = useState(false)
  const [error, fallar] = useState('')
  const [aviso, avisar] = useState('')
  const [enviando, bloquear] = useState(false)
  const consultando = useRef(false)

  const consultar = useCallback(async (silencioso = false) => {
    if (consultando.current || document.hidden || !navigator.onLine) return
    consultando.current = true
    actualizarReloj(Date.now())
    if (!silencioso) cargar(true)
    if (!silencioso) fallar('')
    try {
      const res = await fetch(ruta, { cache: 'no-store', signal: AbortSignal.timeout(12000) })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error)
      recibir(data)
      fallar('')
    } catch (err) {
      if (!silencioso) fallar(err instanceof Error && err.message ? err.message : 'No pudimos consultar el estado del bot.')
    } finally {
      consultando.current = false
      if (!silencioso) cargar(false)
    }
  }, [])

  useEffect(() => {
    const inicio = setTimeout(() => void consultar(), 0)
    const reloj = setInterval(() => void consultar(true), 15000)
    const volver = () => void consultar(true)
    window.addEventListener('online', volver)
    document.addEventListener('visibilitychange', volver)
    return () => {
      clearTimeout(inicio)
      clearInterval(reloj)
      window.removeEventListener('online', volver)
      document.removeEventListener('visibilitychange', volver)
    }
  }, [consultar])

  async function reconectar() {
    if (!window.confirm('¿Pedirle al bot que reinicie la conexión con WhatsApp? Se ejecuta en el próximo latido (hasta 45 segundos).')) return
    bloquear(true)
    avisar('')
    try {
      const res = await fetch(ruta, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'reconectar' }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error)
      avisar('Pedido enviado. El bot lo aplica en su próximo latido (hasta 45 segundos).')
      await consultar(true)
    } catch (err) {
      fallar(err instanceof Error && err.message ? err.message : 'No pudimos enviar el pedido.')
    } finally { bloquear(false) }
  }

  const e = datos?.estado ?? null
  const estado = datos ? diagnostico(datos, reloj) : null
  const edad = e ? (reloj - new Date(e.actualizado_en).getTime()) / 1000 : null
  const qrVigente = !!e?.qr && e.estado === 'esperando_qr'
  const numeroDistinto = !!e?.numero && !!datos?.configurado.numero && normalizar(e.numero) !== normalizar(datos.configurado.numero)

  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-900">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 font-bold"><Bot size={18}/> Bot de WhatsApp</h3>
      <div className="flex items-center gap-2">
        {datos && <span className="text-xs text-slate-500">Se actualiza solo cada 15 s</span>}
        <button type="button" disabled={cargando} onClick={() => void consultar()}
          className="flex items-center gap-2 rounded-lg border p-2 text-xs">
          <RefreshCw size={14} className={cargando ? 'animate-spin' : ''}/> Actualizar
        </button>
      </div>
    </div>

    {error && <p role="alert" className="text-red-500">{error}</p>}
    {aviso && <p role="status" className="text-emerald-700 dark:text-emerald-300">{aviso}</p>}
    {!datos && !error && <p className="text-xs">Consultando estado…</p>}

    {datos && estado && <>
      <div className={'flex items-start gap-3 rounded-xl border p-3 ' + estado.clase}>
        {estado.titulo === 'Conectado' ? <CheckCircle2 size={20} className="mt-0.5 shrink-0"/>
          : estado.titulo === 'Sin señal' ? <WifiOff size={20} className="mt-0.5 shrink-0"/>
          : estado.titulo === 'Esperando QR' ? <QrCode size={20} className="mt-0.5 shrink-0"/>
          : estado.titulo === 'Reconectando' || estado.titulo === 'Iniciando' ? <Power size={20} className="mt-0.5 shrink-0"/>
          : <AlertTriangle size={20} className="mt-0.5 shrink-0"/>}
        <div>
          <b className="block">{estado.titulo}</b>
          <span className="text-xs">{estado.texto}</span>
          {e?.detalle && (e.estado === 'reconectando' || e.estado === 'error' || e.estado === 'detenido') &&
            <span className="mt-1 block text-xs opacity-80">{e.detalle}</span>}
        </div>
      </div>

      {numeroDistinto && <p role="alert" className="flex items-start gap-2 rounded-lg border border-amber-400 bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        <AlertTriangle size={15} className="mt-0.5 shrink-0"/>
        La línea vinculada ({e?.numero}) no coincide con el número configurado para la app ({datos.configurado.numero}). Los clientes escribirían a otro número.
      </p>}

      {qrVigente && <div className="flex flex-col items-center gap-3 rounded-xl border border-sky-300 bg-sky-50 p-4 dark:border-sky-800 dark:bg-sky-950/30">
        <b className="flex items-center gap-2"><QrCode size={16}/> Escaneá este código desde WhatsApp del local</b>
        <div className="rounded-lg bg-white p-3">
          <QRCodeSVG value={e!.qr!} size={220} level="M" bgColor="#ffffff" fgColor="#000000" title="Vincular WhatsApp del local"/>
        </div>
        <ol className="list-decimal space-y-1 pl-5 text-xs">
          <li>En el teléfono de la línea, abrí WhatsApp → <b>Dispositivos vinculados</b>.</li>
          <li>Tocá <b>Vincular un dispositivo</b> y apuntá al código.</li>
          <li>El código se renueva solo cada pocos segundos; si vence, esperá el siguiente.</li>
        </ol>
        <span className="text-xs text-slate-500">Último QR recibido {e?.qr_actualizado_en ? hace((reloj - new Date(e.qr_actualizado_en).getTime()) / 1000) : 'hace un momento'}</span>
      </div>}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">
          <small className="flex items-center gap-1 text-slate-500"><Smartphone size={13}/> Línea</small>
          <b className="block">{e?.numero ? '+' + e.numero : 'Sin vincular'}</b>
          {e?.nombre && <span className="text-xs text-slate-500">{e.nombre}</span>}
        </div>
        <div className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">
          <small className="flex items-center gap-1 text-slate-500"><BatteryMedium size={13}/> Batería</small>
          <b className="block">{e?.bateria != null ? e.bateria + '%' : 'Sin datos'}</b>
        </div>
        <div className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">
          <small className="flex items-center gap-1 text-slate-500"><Clock size={13}/> Última señal</small>
          <b className="block">{e && edad != null ? hace(edad) : '—'}</b>
        </div>
        <div className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">
          <small className="flex items-center gap-1 text-slate-500"><Power size={13}/> Conectado desde</small>
          <b className="block">{e?.estado === 'conectado' ? fecha(e.iniciado_en) : '—'}</b>
        </div>
        <div className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">
          <small className="flex items-center gap-1 text-slate-500"><MessageSquare size={13}/> Respondidos</small>
          <b className="block">{e?.mensajes != null ? e.mensajes : '—'}</b>
          <span className="text-xs text-slate-500">desde que arrancó</span>
        </div>
        <div className="rounded-lg border border-slate-200 p-2 dark:border-slate-700">
          <small className="flex items-center gap-1 text-slate-500"><MessageSquare size={13}/> Últimas 24 h</small>
          <b className="block">{datos.mensajes24h}</b>
          <span className="text-xs text-slate-500">{datos.ultimoMensaje ? 'Último ' + fecha(datos.ultimoMensaje) : 'Sin mensajes'}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={enviando || !e} onClick={() => void reconectar()}
          className="inline-flex items-center gap-2 rounded-lg border border-amber-500 px-3 py-2 text-xs font-semibold text-amber-800 disabled:opacity-50 dark:text-amber-300">
          <RotateCcw size={14} className={enviando ? 'animate-spin' : ''}/> Reconectar bot
        </button>
        <span className="text-xs text-slate-500">
          {e?.version ? 'Versión ' + e.version : ''}{datos.configurado.url ? ' · Servidor ' + datos.configurado.url : ''}
          {datos.configurado.token ? '' : ' · Falta CHEFSITOS_BOT_TOKEN en el servidor'}
        </span>
      </div>

      <div className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
        <b className="mb-1 block">Si el bot se cayó</b>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Si dice <b>Sin señal</b>: en la PC del local abrí <code>bot-chefsitos\Iniciar.cmd</code> y dejá abiertas la consola y la ventana de Edge.</li>
          <li>Si dice <b>Esperando QR</b>: escaneá el código de arriba desde WhatsApp → Dispositivos vinculados.</li>
          <li>Si dice <b>Reconectando</b>: esperá; el bot reintenta solo. Podés forzar con <b>Reconectar bot</b>.</li>
          <li>Cuando se reconecte, el bot retomará los envíos pendientes que sigan vigentes.</li>
        </ol>
      </div>

      <div>
        <b className="mb-2 block">Últimos eventos</b>
        {!datos.eventos.length && <p className="text-xs text-slate-500">Todavía no hay eventos.</p>}
        <div className="space-y-1">
          {datos.eventos.slice(0, 15).map(ev => <div key={ev.id} className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-slate-200 px-2 py-1 text-xs dark:border-slate-700">
            <span><b>{etiquetas[ev.tipo] || ev.tipo}</b>{ev.detalle ? ' · ' + ev.detalle : ''}</span>
            <span className="text-slate-500">{fecha(ev.creado_en)}</span>
          </div>)}
        </div>
      </div>
    </>}
  </section>
}
