'use client'

import { useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Loader2, ShieldCheck } from 'lucide-react'

const ruta = '/api/admin/puntos/solicitud'

export default function AutorizarSolicitud({ telefono, codigo, token }: {
  telefono: string
  codigo: string
  token: string
}) {
  const [ocupado, esperar] = useState(false)
  const [hecho, confirmar] = useState(false)
  const [error, fallar] = useState('')

  async function autorizar() {
    esperar(true)
    fallar('')
    try {
      const res = await fetch(ruta, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion: 'autorizar', codigo, telefono, token }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) { fallar(data?.error || 'No se pudo autorizar la solicitud.'); return }
      confirmar(true)
    } catch {
      fallar('No pudimos conectar. Revisá tu conexión y reintentá.')
    } finally { esperar(false) }
  }

  if (hecho) return <div className="space-y-4">
    <p className="flex items-center gap-2 font-bold text-emerald-400" role="status">
      <CheckCircle2 size={20} /> Solicitud autorizada
    </p>
    <p className="text-sm text-stone-300">
      El cliente ya puede elegir su PIN en su navegador, sin código. Tiene 5 minutos desde la autorización.
    </p>
    <Link href="/chefsitos-admin?seccion=Solicitudes"
      className="inline-flex items-center gap-2 rounded-lg bg-stone-100 px-4 py-2 text-sm font-bold text-stone-950">
      Ver panel de solicitudes
    </Link>
  </div>

  return <div className="space-y-3">
    {error && <p role="alert" className="text-sm font-bold text-red-400">{error}</p>}
    <button type="button" disabled={ocupado} onClick={() => void autorizar()}
      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-3 font-bold text-white disabled:opacity-50">
      {ocupado ? <Loader2 size={18} className="animate-spin" /> : <ShieldCheck size={18} />}
      {ocupado ? 'Autorizando…' : 'Autorizar este WhatsApp'}
    </button>
  </div>
}
