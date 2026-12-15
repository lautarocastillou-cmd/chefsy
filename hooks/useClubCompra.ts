'use client'

import { useEffect, useState } from 'react'
import type { ExtraCarta, ReglaCompra, SocioCompra } from '@/lib/club-carta'

type Resumen = { cuenta: SocioCompra | null; regla: ReglaCompra; premios: ExtraCarta[] }

// La carta y la tienda consultan la misma sesión HttpOnly que el club.
// Solo se mantiene la proyección del carrito mientras está visible.
export function useClubCompra(abierto:boolean, conExtras = false) {
  const [resumen, guardar] = useState<Resumen | null>(null)
  const [revision, revisar] = useState(0)
  const [error, fallar] = useState(false)
  useEffect(()=>{
    if (!abierto) {
      const limpiar = setTimeout(()=>{guardar(null);fallar(false)},0)
      return ()=>clearTimeout(limpiar)
    }
    let ctrl: AbortController | undefined
    async function consultar() {
      ctrl?.abort()
      ctrl = new AbortController()
      const signal = AbortSignal.any([ctrl.signal,AbortSignal.timeout(12000)])
      let parcial: Resumen | null = null
      try {
        const res = await fetch('/api/puntos/cuenta', {method:'POST',headers:{'Content-Type':'application/json'},
          body: JSON.stringify({accion:'compra'}),cache:'no-store',signal})
        if (!res.ok) throw new Error()
        const {cuenta,regla} = await res.json()
        if (signal.aborted) return
        parcial = {cuenta,regla,premios:[]}
        if (conExtras && regla.activo && Array.isArray(cuenta?.club?.pedidos)) {
          const r = await fetch('/api/puntos/premios',{cache:'no-store',signal})
          if (!r.ok) throw new Error()
          const data = await r.json()
          parcial.premios = data.abierto && data.activo!==false ? data.premios : []
        }
        if (!signal.aborted) {
          guardar(parcial)
          fallar(false)
        }
      } catch {
        if (!signal.aborted || signal.reason?.name === 'TimeoutError') {
          guardar(parcial)
          fallar(true)
        }
      }
    }
    const canal = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('chefsitos')
    const cambiar = () => { guardar(null); void consultar() }
    if (canal) canal.onmessage = cambiar
    const volver = () => { if (!document.hidden) void consultar() }
    document.addEventListener('visibilitychange',volver)
    const inicio = setTimeout(cambiar,0)
    return ()=>{clearTimeout(inicio);ctrl?.abort();canal?.close();document.removeEventListener('visibilitychange',volver)}
  },[abierto,conExtras,revision])
  return { resumen:abierto ? resumen : null, error, recargar:()=>revisar(r=>r+1) }
}
