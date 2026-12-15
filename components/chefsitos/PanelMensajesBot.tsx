'use client'

import { useCallback, useEffect, useState } from 'react'
import { Bot, RefreshCw, Search, User } from 'lucide-react'

type Mensaje = {
  id: number
  telefono: string
  referencia: string
  texto: string
  origen: 'bot' | 'admin'
  actor: string
  enviado_en: string
  cliente: string | null
}

const fecha = (valor: string) => new Date(valor).toLocaleString('es-AR', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
})

export default function PanelMensajesBot() {
  const [lista, actualizar] = useState<Mensaje[]>([])
  const [ocupado, esperar] = useState(false)
  const [error, fallar] = useState('')
  const [filtro, aplicar] = useState('')
  const [consulta, buscar] = useState('')

  const cargar = useCallback(async () => {
    esperar(true)
    fallar('')
    try {
      const url = '/api/admin/puntos/mensajes' + (consulta ? '?buscar=' + encodeURIComponent(consulta) : '')
      const res = await fetch(url, { cache: 'no-store' })
      const data = await res.json().catch(() => null)
      if (!res.ok) throw new Error(data?.error)
      actualizar(data.mensajes)
    } catch (err) {
      fallar(err instanceof Error && err.message ? err.message : 'No pudimos cargar los mensajes.')
    } finally { esperar(false) }
  }, [consulta])

  useEffect(() => {
    const inicio = setTimeout(() => void cargar(), 0)
    return () => clearTimeout(inicio)
  }, [cargar])

  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-900">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 font-bold"><Bot size={18}/> Mensajes del bot</h3>
      <button type="button" disabled={ocupado} onClick={()=>void cargar()} className="flex items-center gap-2 rounded-lg border p-2 text-xs">
        <RefreshCw size={14} className={ocupado?'animate-spin':''}/> Actualizar
      </button>
    </div>
    <p className="text-xs">Cada código o enlace de verificación que prepara el bot o un administrador queda registrado acá, con el texto exacto y el número de destino. El bot envía desde el propio WhatsApp del local; acá no se reenvía nada.</p>
    <form className="flex flex-wrap gap-2" onSubmit={e=>{ e.preventDefault(); buscar(filtro.trim()) }}>
      <label className="flex flex-1 items-center gap-2 rounded-lg border border-slate-300 px-3 dark:border-slate-600">
        <Search size={15}/>
        <input value={filtro} onChange={e=>aplicar(e.target.value)} placeholder="Buscar por número o referencia"
          className="w-full bg-transparent py-2 outline-none" inputMode="search"/>
      </label>
      <button type="submit" className="rounded-lg bg-chefsy px-3 py-2 font-semibold text-white">Buscar</button>
      {consulta && <button type="button" onClick={()=>{ aplicar(''); buscar('') }} className="rounded-lg border px-3 py-2 text-xs">Limpiar</button>}
    </form>
    {error && <p role="alert" className="text-red-500">{error}</p>}
    {!lista.length && <p className="text-xs">{ocupado ? 'Cargando…' : consulta ? 'Sin resultados para «' + consulta + '».' : 'Todavía no se envió ningún mensaje.'}</p>}
    {lista.map(m=><article key={m.id} className="space-y-1 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="flex items-center gap-2">
          {m.origen === 'bot' ? <Bot size={15}/> : <User size={15}/>}
          {m.telefono}{m.cliente ? ' · ' + m.cliente : ''}
        </strong>
        <span className={'rounded px-2 py-0.5 text-xs font-bold ' + (m.origen === 'bot'
          ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300')}>
          {m.origen === 'bot' ? 'Bot' : 'Administrador'}
        </span>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {fecha(m.enviado_en)} · {m.actor} · Ref. {m.referencia}
      </p>
      <p className="whitespace-pre-line rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-800/60">{m.texto}</p>
    </article>)}
  </section>
}
