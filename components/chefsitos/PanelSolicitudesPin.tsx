'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Send, ShieldCheck } from 'lucide-react'

type Solicitud = {
  id: string
  telefono: string
  recuperacion: boolean
  pedidoId?: string | null
  codigo: string
  creadoEn: string
  envio?: string
  envios?: number
  cliente?: string
}

const fecha = (valor: string) => new Date(valor).toLocaleString('es-AR', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
})
const ruta = '/api/admin/puntos/solicitud'
const estados: Record<string, string> = {
  fallido: 'Envío sin confirmar', enviado: 'Enlace enviado', enviando: 'Enviando enlace',
  pausado: 'Pendiente de reenvío manual', vencido: 'Enlace vencido', cola: 'En cola',
}

export default function PanelSolicitudesPin() {
  const [lista, actualizar] = useState<Solicitud[]>([])
  const [ocupado, esperar] = useState(false)
  const [error, fallar] = useState('')
  const [enCola, marcar] = useState('')

  const cargar = useCallback(async () => {
    marcar('')
    esperar(true)
    fallar('')
    try {
      const res = await fetch(ruta, { cache: 'no-store' })
      const data = await res.json()
      if (!res.ok) throw new Error()
      actualizar(data.solicitudes)
    } catch {
      fallar('No pudimos cargar las solicitudes.')
    } finally { esperar(false) }
  }, [])
  useEffect(() => {
    const inicio = setTimeout(() => void cargar(), 0)
    return () => clearTimeout(inicio)
  }, [cargar])

  async function reenviar(s: Solicitud) {
    if ((s.envio === 'enviado' || s.envio === 'fallido') &&
      !window.confirm('¿Reenviar a ' + s.telefono + '? El enlace anterior dejará de funcionar.')) return
    esperar(true)
    fallar('')
    try {
      const res = await fetch(ruta, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'reenviar', id: s.id, codigo: s.codigo, envios: s.envios }),
      })
      const data = await res.json()
      if (!res.ok || !data.enCola) { fallar(data.error || 'Actualizá la lista.'); return }
      actualizar(filas => filas.map(f => f.id === s.id ? { ...f, envio: 'cola' } : f))
      marcar(s.id)
    } catch {
      fallar('No pudimos confirmar el reenvío. Actualizá la lista.')
    } finally { esperar(false) }
  }

  async function rechazar(s: Solicitud) {
    if (!window.confirm('¿Cancelar el enlace de ' + s.telefono + '?')) return
    esperar(true)
    fallar('')
    try {
      const res = await fetch(ruta, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'rechazar', codigo: s.codigo }),
      })
      const data = await res.json()
      if (!res.ok) { fallar(data.error); return }
      window.dispatchEvent(new Event('chefsy:solicitudes'))
      await cargar()
    } catch {
      fallar('No pudimos procesar la solicitud.')
    } finally { esperar(false) }
  }

  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-900">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 font-bold"><ShieldCheck size={18}/> Verificación de WhatsApp</h3>
      <button type="button" disabled={ocupado} onClick={()=>{ void cargar() }} className="flex items-center gap-2 rounded-lg border p-2 text-xs">
        <RefreshCw size={14} className={ocupado?'animate-spin':''}/> Actualizar
      </button>
    </div>
    <p className="text-xs">Las solicitudes nuevas esperan al bot hasta 24 horas. El enlace dura 10 minutos desde su emisión. Usá Actualizar para consultar el envío.</p>
    {lista.some(s => s.envios == null) && <p role="alert">Aplicá la migración 040 en Supabase para habilitar reenvíos.</p>}
    {error && <p role="alert" className="text-red-500">{error}</p>}
    {!lista.length && <p className="text-xs">{ocupado?'Cargando…':'No hay solicitudes pendientes.'}</p>}
    {lista.map(s=><article key={s.id} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{s.telefono} · {s.pedidoId ? 'Registro con compra' : s.recuperacion ? 'Recuperación' : 'Registro'}{s.cliente ? ' · ' + s.cliente : ''}</strong>
        <span className="font-mono">Ref. {s.codigo}</span>
      </div>
      <p className="text-xs">{fecha(s.creadoEn)} · {estados[s.envio ?? ''] ?? 'En espera'}</p>
      {enCola === s.id && <p role="status">Reenvío en cola. El bot lo procesará cuando esté conectado.</p>}
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" disabled={ocupado || enCola === s.id || s.envios == null || s.envios >= 4 || s.envio === 'enviando'}
          onClick={()=>void reenviar(s)} className="flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
          <Send size={14}/>{(s.envios ?? 0) >= 4 ? 'Límite de envíos alcanzado' : 'Reenviar por WhatsApp'}
        </button>
        <button type="button" disabled={ocupado} onClick={()=>void rechazar(s)} className="text-xs font-bold">Cancelar solicitud</button>
      </div>
    </article>)}
  </section>
}
