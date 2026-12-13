'use client'

import { useEffect, useState, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { MapPin, X } from 'lucide-react'
import { PedidoActivo } from '@/tipos'
import { generarIdentificadorPedido } from '@/lib/utils'
import {
  guardarPedidoActivo,
  leerPedidoActivo,
  leerTodosPedidosActivos,
  limpiarPedidoActivo,
} from '@/lib/pedidoActivo'

// Re-exportamos para que los imports existentes no se rompan
export type { PedidoActivo }
export { guardarPedidoActivo, leerPedidoActivo, leerTodosPedidosActivos, limpiarPedidoActivo }

// ── Componente Botón Flotante ─────────────────────────────────────────────────
export default function BotonPedidoFlotante() {
  const [pedido, setPedido] = useState<PedidoActivo | null>(null)
  const [cantidadExtra, setCantidadExtra] = useState(0)
  const [visible, setVisible] = useState(false)
  const [cerrado, setCerrado] = useState(false)
  const router = useRouter()

  const sincronizar = () => {
    const todos = leerTodosPedidosActivos()
    const primero = todos[0] ?? null
    setPedido(primero)
    setCantidadExtra(Math.max(0, todos.length - 1))
    if (primero && !cerrado) setVisible(true)
    else setVisible(false)
  }

  // Verifica el estado real de cada pedido contra la API y limpia los terminados
  const enCurso=useRef(false)
  const verificarContraAPI = async () => {
    const todos = leerTodosPedidosActivos()
    if (!todos.length || enCurso.current || document.hidden || !navigator.onLine) return
    enCurso.current=true
    await Promise.all(
      todos.map(async (p) => {
        try {
          const clave='chefsy:estado:'+p.id
          try { if(Date.now()-Number(localStorage.getItem(clave))<55_000)return } catch {}
          const res=await fetch('/api/public/rastreo?vista=estado&id='+encodeURIComponent(p.id),{signal:AbortSignal.timeout(12000)})
          if (!res.ok) {
            if(res.status===404) limpiarPedidoActivo(p.id)
            return
          }
          const data = await res.json()
          if (!leerTodosPedidosActivos().some(actual=>actual.id===p.id)) return
          try {localStorage.setItem(clave,String(Date.now()))} catch {}
          if (data.estado === 'entregado' || data.estado === 'cancelado') {
            limpiarPedidoActivo(p.id)
          } else {
            // Actualizar el estado local
            guardarPedidoActivo({ id: p.id, clienteNombre: p.clienteNombre, tipoEntrega: p.tipoEntrega, estado: data.estado })
          }
        } catch {
          // Error de red — no limpiar, puede ser temporal
        }
      })
    )
    enCurso.current=false
    sincronizar()
  }

  useEffect(() => {
    sincronizar()

    const revisar=()=>{
      if(document.hidden||!leerTodosPedidosActivos().length)return
      if(navigator.locks) void navigator.locks.request('chefsy:estado-activos',verificarContraAPI).catch(()=>verificarContraAPI())
      else void verificarContraAPI()
    }
    revisar()
    const intervalo = setInterval(revisar, 60_000)
    document.addEventListener('visibilitychange',revisar)

    window.addEventListener('pedidoActivo:cambio', sincronizar)
    window.addEventListener('storage', sincronizar)
    return () => {
      clearInterval(intervalo)
      document.removeEventListener('visibilitychange',revisar)
      window.removeEventListener('pedidoActivo:cambio', sincronizar)
      window.removeEventListener('storage', sincronizar)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cerrado])

  if (!visible || !pedido) return null

  return (
    <div
      className="fixed bottom-28 right-4 z-[999] flex items-center gap-2 animate-in slide-in-from-right-4 duration-300"
      style={{ filter: 'drop-shadow(0 4px 24px rgba(16,185,129,0.4))' }}
    >
      {/* Botón principal */}
      <button
        onClick={() => router.push(`/cadete-en-vivo/${generarIdentificadorPedido(pedido)}`)}
        className="group relative flex items-center gap-2.5 bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white font-black text-xs px-4 py-3 rounded-2xl shadow-2xl transition-all duration-200 active:scale-95 border border-emerald-400/40"
      >
        {/* Pulso animado */}
        <span className="absolute -top-1 -right-1 w-3 h-3">
          <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
          <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-300" />
        </span>

        <MapPin size={16} className="shrink-0" />
        <span className="tracking-wide">SEGUIR MI PEDIDO</span>
        {/* Badge de pedidos extra */}
        {cantidadExtra > 0 && (
          <span className="ml-0.5 bg-white/25 text-white text-[10px] font-black rounded-full w-4 h-4 flex items-center justify-center shrink-0">
            +{cantidadExtra}
          </span>
        )}
      </button>

      {/* Botón cerrar */}
      <button
        onClick={(e) => {
          e.stopPropagation()
          setCerrado(true)
          setVisible(false)
        }}
        className="w-7 h-7 rounded-full bg-[#252525] border border-[#3d3d3d] flex items-center justify-center text-slate-400 hover:text-white hover:bg-[#333] transition-colors shadow-lg"
        aria-label="Cerrar"
      >
        <X size={13} />
      </button>
    </div>
  )
}
