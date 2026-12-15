'use client'

import { useCallback, useEffect, useState } from 'react'
import { MessageCircle, RefreshCw, ShieldCheck } from 'lucide-react'

type Solicitud = {
  id: string
  telefono: string
  recuperacion: boolean
  pedidoId?: string | null
  codigo: string
  creadoEn: string
  emitidoEn: string | null
  envios: number
  tokenAutorizacion?: string
  cliente?: string
}

const fecha = (valor: string) => new Date(valor).toLocaleString('es-AR', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
})
const ruta = '/api/admin/puntos/solicitud'

export default function PanelSolicitudesPin() {
  const [lista, actualizar] = useState<Solicitud[]>([])
  const [envio, preparar] = useState<{id:string; enlace:string} | null>(null)
  const [ocupado, esperar] = useState(false)
  const [error, fallar] = useState('')

  const cargar = useCallback(async () => {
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

  async function resolver(s: Solicitud, accion: 'preparar' | 'rechazar' | 'autorizar') {
    if (accion === 'rechazar' && !window.confirm('¿Cerrar la solicitud de ' + s.telefono + '?')) return
    if (accion === 'autorizar' && !window.confirm('¿Autorizar el WhatsApp ' + s.telefono + ' (ref. ' + s.codigo + ')? Confirmá que el mensaje llegó desde ese mismo número. El cliente va a poder crear su PIN sin código.')) return
    esperar(true)
    fallar('')
    preparar(null)
    try {
      const res = await fetch(ruta, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion, codigo:s.codigo, telefono:s.telefono, token:s.tokenAutorizacion }),
      })
      const data = await res.json()
      if (!res.ok) { fallar(data.error); return }
      if (accion === 'preparar') preparar({ id:s.id, enlace:data.enlace })
      window.dispatchEvent(new Event('chefsy:solicitudes'))
      await cargar()
    } catch {
      fallar('No pudimos procesar la solicitud.')
    } finally { esperar(false) }
  }

  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-900">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 font-bold"><ShieldCheck size={18}/> Verificación de WhatsApp</h3>
      <button type="button" disabled={ocupado} onClick={()=>{ preparar(null); void cargar() }} className="flex items-center gap-2 rounded-lg border p-2 text-xs">
        <RefreshCw size={14} className={ocupado?'animate-spin':''}/> Actualizar
      </button>
    </div>
    <p className="text-xs">Si el bot no respondió, cotejá el número del remitente y la referencia del chat. Prepará la respuesta y enviala al número indicado. O tocá «Autorizar sin código» si el mensaje llegó desde el mismo número de la solicitud: el cliente pasa a elegir su PIN sin código. Nunca pidas el PIN ni el código de respuesta.</p>
    {error && <p role="alert" className="text-red-500">{error}</p>}
    {!lista.length && <p className="text-xs">{ocupado?'Cargando…':'No hay solicitudes pendientes.'}</p>}
    {lista.map(s=><article key={s.id} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{s.telefono} · {s.pedidoId ? 'Registro con compra' : s.recuperacion ? 'Recuperación' : 'Registro'}{s.cliente ? ' · ' + s.cliente : ''}</strong>
        <span className="font-mono">Ref. {s.codigo}</span>
      </div>
      <p className="text-xs">{fecha(s.creadoEn)} · {s.emitidoEn ? 'Última respuesta preparada el ' + fecha(s.emitidoEn) : 'Sin respuesta'}</p>
      <div className="flex flex-wrap gap-3">
        {envio?.id === s.id ?
          <a href={envio.enlace} target="_blank" rel="noopener noreferrer" onClick={()=>setTimeout(()=>preparar(null),0)}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 font-semibold text-white">
            <MessageCircle size={15}/> Abrir WhatsApp y enviar
          </a> :
          <button disabled={ocupado || s.envios>=3} onClick={()=>void resolver(s,'preparar')}
            className="rounded-lg bg-chefsy px-3 py-2 font-semibold text-white disabled:opacity-50">
            {s.envios>=3 ? 'Límite de envíos' : s.pedidoId ? (s.emitidoEn ? 'Generar otro enlace' : 'Preparar enlace') : s.emitidoEn ? 'Generar otro código' : 'Preparar código'}
          </button>}
        <button disabled={ocupado || !s.tokenAutorizacion} onClick={()=>void resolver(s,'autorizar')} className="rounded-lg border border-emerald-700 px-3 py-2 font-semibold text-emerald-700 disabled:opacity-50">Autorizar sin código</button>
        <button disabled={ocupado} onClick={()=>void resolver(s,'rechazar')} className="px-2 text-xs font-bold">Rechazar</button>
      </div>
      {envio?.id===s.id && <p className="text-xs">Falta enviar el mensaje en WhatsApp. Vence en 10 minutos.</p>}
    </article>)}
  </section>
}
