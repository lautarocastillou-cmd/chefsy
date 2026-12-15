'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, ShieldCheck } from 'lucide-react'

type Solicitud = {
  id: string
  telefono: string
  recuperacion: boolean
  pedidoId?: string | null
  codigo: string
  creadoEn: string
  envio?: string
  cliente?: string
}

const fecha = (valor: string) => new Date(valor).toLocaleString('es-AR', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
})
const ruta = '/api/admin/puntos/solicitud'

export default function PanelSolicitudesPin() {
  const [lista, actualizar] = useState<Solicitud[]>([])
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
    <p className="text-xs">El bot envía el enlace automáticamente. El cliente lo abre desde WhatsApp y elige su PIN. Si el envío sigue en espera, revisá la conexión del bot.</p>
    {error && <p role="alert" className="text-red-500">{error}</p>}
    {!lista.length && <p className="text-xs">{ocupado?'Cargando…':'No hay solicitudes pendientes.'}</p>}
    {lista.map(s=><article key={s.id} className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{s.telefono} · {s.pedidoId ? 'Registro con compra' : s.recuperacion ? 'Recuperación' : 'Registro'}{s.cliente ? ' · ' + s.cliente : ''}</strong>
        <span className="font-mono">Ref. {s.codigo}</span>
      </div>
      <p className="text-xs">{fecha(s.creadoEn)} · {s.envio === 'fallido' ? 'Envío sin confirmar' : s.envio === 'enviado' ? 'Enlace enviado' : s.envio === 'enviando' ? 'Enviando enlace' : 'En espera'}</p>
      <button disabled={ocupado} onClick={()=>void rechazar(s)} className="text-xs font-bold">Cancelar solicitud</button>
    </article>)}
  </section>
}
