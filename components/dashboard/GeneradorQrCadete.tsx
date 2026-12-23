'use client'

import React, { useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { QrCode, X, Copy, Check, Smartphone, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { usarPedidos } from '@/contexto/PedidosContexto'
import toast from 'react-hot-toast'

export default function GeneradorQrCadete() {
  const { cadetes } = usarPedidos()
  const [modalAbierto, setModalAbierto] = useState(false)
  const [cadeteSeleccionado, setCadeteSeleccionado] = useState('')
  const [qrUrl, setQrUrl] = useState('')
  const [cargando, setCargando] = useState(false)
  const [soloHoy, setSoloHoy] = useState(true)
  const [copiado, setCopiado] = useState(false)

  const handleGenerarQR = async () => {
    if (!cadeteSeleccionado) return

    const cadete = cadetes.find(c => c.id === cadeteSeleccionado)
    if (!cadete) return

    setCargando(true)
    try {
      const res = await fetch('/api/admin/generar-qr-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario: cadete.id, nombre: cadete.nombre, soloHoy })
      })
      const data = await res.json()

      if (soloHoy && data.soloHoy !== true) {
        toast.error(data.error || 'No se pudo confirmar el vencimiento del enlace.')
        return
      }
      if (data.token) {
        setCopiado(false)
        const urlOrigen = typeof window !== 'undefined' ? window.location.origin : ''
        const url = `${urlOrigen}/api/auth/qr?token=${data.token}`
        setQrUrl(url)
        setModalAbierto(true)
      } else {
        toast.error(data.error || 'No se pudo generar el token de acceso.')
      }
    } catch (err) {
      console.error(err)
      toast.error('Error de conexión al generar QR.')
    } finally {
      setCargando(false)
    }
  }

  const copiarEnlace = async () => {
    try {
      await navigator.clipboard.writeText(qrUrl)
    } catch {
      toast.error('No se pudo copiar. Usá la cámara del iPhone para escanear el QR.')
      return
    }
    setCopiado(true)
    toast.success('Enlace copiado al portapapeles')
    setTimeout(() => setCopiado(false), 2000)
  }

  return (
    <>
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4 hover:border-slate-300 dark:hover:border-slate-700 transition-all duration-300">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-emerald-500/10 dark:bg-emerald-500/15 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-2xl">
            <QrCode size={20} />
          </div>
          <div>
            <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm">Acceso Rápido Cadetes</h3>
            <p className="text-[11px] text-slate-400 font-medium">Pedidos por web o app</p>
          </div>
        </div>
        
        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
          {soloHoy ? 'Acceso web hasta las 00:00 de Argentina. En iPhone, abrir en Safari y mantener la pantalla activa.' : 'El QR habitual dura 72 horas y abre una sesión de 30 días.'}
        </p>

        <div className="space-y-2.5">
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={soloHoy} disabled={cargando} onChange={e => setSoloHoy(e.target.checked)} />
            Solo por hoy (web)
          </label>
          <select
            disabled={cargando}
            value={cadeteSeleccionado}
            onChange={(e) => setCadeteSeleccionado(e.target.value)}
            className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500/30 transition-all cursor-pointer"
          >
            <option value="">Seleccionar cadete...</option>
            {cadetes.map(c => (
              <option key={c.id} value={c.id}>{c.nombre}</option>
            ))}
          </select>
          
          <Button
            onClick={handleGenerarQR}
            disabled={!cadeteSeleccionado || cargando}
            className="w-full h-auto bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 px-4 rounded-2xl text-xs shadow-sm shadow-emerald-600/20 gap-2 active:scale-[0.95]"
          >
            {cargando ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                Generando...
              </>
            ) : (
              <>
                <QrCode size={14} />
                {soloHoy ? 'Generar enlace web y QR' : 'Generar QR habitual'}
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Modal del QR */}
      {modalAbierto && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 transition-opacity duration-150 animate-in fade-in"
          onClick={() => { setModalAbierto(false); setQrUrl('') }}
        >
          <div 
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl p-6 max-w-sm w-full text-center relative animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <Button
              variant="ghost"
              size="icon"
              onClick={() => { setModalAbierto(false); setQrUrl('') }}
              className="absolute top-4 right-4 h-8 w-8 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X size={20} />
            </Button>
            
            <div className="mb-5 mt-1">
              <div className="inline-flex p-3 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 mb-3">
                <Smartphone size={24} />
              </div>
              <h2 className="text-lg font-black text-slate-900 dark:text-slate-100">{cadetes.find(c => c.id === cadeteSeleccionado)?.nombre}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {soloHoy ? 'Compartilo solo con este cadete. El enlace y la sesión vencen a medianoche (Argentina).' : 'QR por 72 horas. Sesión de 30 días.'}
              </p>
            </div>

            <div className="bg-white p-4 rounded-2xl border-2 border-slate-100 dark:border-slate-800 shadow-inner inline-block mb-5">
              <QRCodeSVG value={qrUrl} size={200} />
            </div>

            <div className="flex gap-2">
              <Button
                variant="secondary"
                onClick={copiarEnlace}
                className="w-full h-auto bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold py-2.5 px-4 rounded-2xl text-xs shadow-sm gap-2"
              >
                {copiado ? (
                  <>
                    <Check size={15} className="text-emerald-600 dark:text-emerald-400" />
                    ¡Enlace Copiado!
                  </>
                ) : (
                  <>
                    <Copy size={15} />
                    Copiar Enlace Directo
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
