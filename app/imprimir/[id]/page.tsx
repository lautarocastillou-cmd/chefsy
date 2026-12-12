'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { ProveedorPedidos, usarPedidos } from '@/contexto/PedidosContexto'
import { Pedido } from '@/tipos'
import { formatearMontoTicket, formatearHoraTicket } from '@/lib/impresion/formato-ticket'

function TicketContenido() {
  const { id } = useParams()
  const { pedidos, estaListo } = usarPedidos()
  const [pedido, setPedido] = useState<Pedido | null>(null)
  const [conDatosPago, setConDatosPago] = useState(false)
  const [preguntaResuelta, setPreguntaResuelta] = useState(false)
  const [preguntando, setPreguntando] = useState(false)

  useEffect(() => {
    if (!estaListo || !id || preguntaResuelta) return
    const p = pedidos.find(p => p.id === id) || null
    setPedido(p)
    if (p) setPreguntando(true)
  }, [estaListo, id, pedidos, preguntaResuelta])

  const responderDatosPago = (quiereDatos: boolean) => {
    if (preguntaResuelta) return
    setConDatosPago(quiereDatos)
    setPreguntaResuelta(true)
    setPreguntando(false)
    window.setTimeout(() => {
      window.print()
    }, 250)
  }

  useEffect(() => {
    if (!preguntando) return
    const alTeclear = (e: KeyboardEvent) => {
      const tecla = e.key.toLowerCase()
      if (tecla === 's') responderDatosPago(true)
      else if (tecla === 'n' || tecla === 'enter' || tecla === 'escape') responderDatosPago(false)
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preguntando, preguntaResuelta])

  if (!estaListo) return null
  if (!pedido) return <div className="p-4 text-center">Pedido no encontrado</div>

  const metodoPago = {
    efectivo: 'Efectivo',
    tarjeta: 'Tarjeta',
    transferencia: 'Transferencia',
    mixto: 'Mixto',
    puntos: 'Chefsitos',
    sin_especificar: 'Sin especificar'
  }[pedido.metodoPago || 'sin_especificar'] || 'Desconocido'

  return (
    <div className="w-full max-w-[300px] mx-auto text-black font-mono text-sm p-2 print:p-0 print:m-0 print:max-w-none">
      <style dangerouslySetInnerHTML={{__html: `
        @page { margin: 0 !important; size: auto; }
        @media print {
          html, body { margin: 0 !important; padding: 0 2px !important; width: 80mm; }
          nav, header, footer { display: none !important; }
        }
      `}} />
      
      {/* Pregunta propia S/N (sin diálogo nativo ni Enter): tecla o botón confirman al toque */}
      {preguntando && !preguntaResuelta && (
        <div className="print:hidden fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl">
            <p className="text-sm font-bold text-stone-900">¿Imprimir con datos de pago (alias)?</p>
            <p className="mt-1 text-[11px] font-semibold text-stone-500">Tocá S o N, o presioná la tecla</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => responderDatosPago(true)}
                className="rounded-xl bg-[#2A6348] py-3 text-base font-black text-white hover:bg-[#22503a] cursor-pointer"
              >
                S — Sí
              </button>
              <button
                type="button"
                onClick={() => responderDatosPago(false)}
                className="rounded-xl bg-stone-100 py-3 text-base font-black text-stone-800 hover:bg-stone-200 cursor-pointer"
              >
                N — No
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Encabezado */}
      <div className="text-center border-b border-black border-dashed pb-2 mb-2 pt-0">
        <h1 className="text-xl font-bold uppercase tracking-wider mb-0.5 mt-0 pt-0">CHEFSY</h1>
        <p className="text-xs">Ticket de Pedido</p>
        <p className="text-xs">{pedido.fecha} {formatearHoraTicket(pedido.hora)}</p>
        <p className="text-sm font-bold mt-1">Pedido #{pedido.id.slice(0,5)}</p>
      </div>

      {/* Info Cliente */}
      <div className="border-b border-black border-dashed pb-3 mb-3 text-xs space-y-1">
        <p><span className="font-bold">Cliente:</span> {pedido.cliente}</p>
        <p><span className="font-bold">Tel:</span> {pedido.telefono}</p>
        <p><span className="font-bold">Entrega:</span> {pedido.tipoEntrega.toUpperCase()}</p>
        {pedido.direccion && (
          <p><span className="font-bold">Dir:</span> {pedido.direccion}</p>
        )}
      </div>

      {/* Detalle Productos */}
      <div className="border-b border-black border-dashed pb-3 mb-3 text-xs">
        <table className="w-full">
          <thead>
            <tr className="border-b border-black text-left">
              <th className="pb-1">Cant</th>
              <th className="pb-1">Detalle</th>
              <th className="pb-1 text-right">Monto</th>
            </tr>
          </thead>
          <tbody>
            {pedido.productos.map((prod) => (
              <tr key={prod.id}>
                <td className="py-1 align-top font-bold">{prod.cantidad}</td>
                <td className="py-1 align-top">
                  <div>{prod.nombre}</div>
                  {prod.coccion && (
                    <div className="text-[11px] uppercase tracking-wider mt-0.5" style={{ color: '#000000', fontWeight: 900 }}>
                      ↳ [{prod.coccion === 'fritas' ? 'FRITAS' : 'AL HORNO'}]
                    </div>
                  )}
                </td>
                <td className="py-1 align-top text-right tabular-nums">{formatearMontoTicket(prod.precio * prod.cantidad)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Totales */}
      <div className="border-b border-black border-dashed pb-3 mb-3 space-y-1 text-xs">
        {pedido.costoEnvio !== undefined && (
          <>
            <div className="flex justify-between">
              <span>Subtotal:</span>
              <span className="tabular-nums">{formatearMontoTicket(pedido.total - pedido.costoEnvio)}</span>
            </div>
            <div className="flex justify-between">
              <span>Envío {pedido.distanciaKm ? `(${pedido.distanciaKm} km)` : ''}:</span>
              <span className="tabular-nums">{formatearMontoTicket(pedido.costoEnvio)}</span>
            </div>
          </>
        )}
        <div className="flex justify-between font-bold text-sm">
          <span>TOTAL</span>
          <span className="tabular-nums">{formatearMontoTicket(pedido.total)}</span>
        </div>
        <div className="flex justify-between">
          <span>Pago:</span>
          <span>{metodoPago}</span>
        </div>
      </div>

      {/* Observaciones */}
      {pedido.observaciones && (
        <div className="border-b border-black border-dashed pb-3 mb-3 text-xs">
          <span className="font-bold">NOTAS:</span>
          <p className="mt-1 uppercase">{pedido.observaciones}</p>
        </div>
      )}

      {/* Datos de pago al pie (solo si se respondió S a la pregunta) */}
      {conDatosPago && (
        <div className="border-t border-black border-dashed mt-3 pt-2 text-xs space-y-0.5">
          <p className="font-bold">Datos de pago</p>
          <p>Alias: chefsy</p>
          <p>Titular: Hector Alejandro Obregón</p>
          <p>Banco: Mercado Pago</p>
        </div>
      )}

      {/* Footer */}
      <div className="text-center text-xs space-y-2 mt-4">
        <p className="font-bold">¡Gracias por su compra!</p>
        <p className="text-[10px]">Sistema Chefsy</p>
      </div>
    </div>
  )
}

export default function TicketImpresion() {
  return (
    <ProveedorPedidos>
      <TicketContenido />
    </ProveedorPedidos>
  )
}
