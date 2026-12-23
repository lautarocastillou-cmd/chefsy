'use client'

import { useRef, useState } from 'react'
import { alternativaWhatsApp } from '@/lib/confirmacion-compra'

export default function RespaldoWhatsApp({ enlace }: { enlace: string }) {
  const campo = useRef<HTMLTextAreaElement>(null)
  const [aviso, avisar] = useState('')
  const destino = alternativaWhatsApp(enlace)
  if (!destino) return null

  return (
    <details className="rounded-xl border border-current/20 p-3 text-left text-sm">
      <summary className="cursor-pointer font-bold">¿WhatsApp no abre o te pide iniciar sesión?</summary>
      <p className="my-2">Tu pedido ya está registrado. Abrí la app o copiá el mensaje y envialo al <b>+{destino.numero}</b>.</p>
      <div className="flex flex-wrap gap-2">
        <a href={destino.app} className="rounded-lg bg-emerald-800 p-3 font-bold text-white">Abrir en la app</a>
        <button type="button" className="rounded-lg border px-3 py-2 font-bold" onClick={async () => {
          try {
            await navigator.clipboard.writeText(destino.texto)
            avisar('Mensaje copiado. Pegalo en el chat del local.')
          } catch {
            campo.current?.focus()
            campo.current?.select()
            avisar('Copiá el texto del recuadro y pegalo en el chat del local.')
          }
        }}>Copiar mensaje</button>
      </div>
      <p role="status" className="my-2">{aviso}</p>
      <textarea ref={campo} aria-label="Mensaje del pedido" readOnly rows={4} value={destino.texto}
        className="w-full rounded-lg border bg-white p-2 text-base text-stone-900" />
    </details>
  )
}
