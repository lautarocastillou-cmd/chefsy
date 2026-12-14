'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Clock, Loader2, ShieldCheck, X } from 'lucide-react'

interface Solicitud {
  id: string
  telefono: string
  nombre: string | null
  recuperacion: boolean
  codigo: string
  estado: string
  creadoEn: string
  pedidoId: string | null
  pedido: {
    cliente: string | null
    total: number | null
    estado: string | null
    fecha: string | null
    hora: string | null
  } | null
}

const numero = new Intl.NumberFormat('es-AR')

function formatearPrecio(valor: number | null | undefined): string {
  if (valor === null || valor === undefined) return '--'
  return numero.format(Math.round(Number(valor) || 0))
}

function formatearFecha(valor: string | null): string {
  if (!valor) return '--'
  const fecha = new Date(valor)
  if (Number.isNaN(fecha.getTime())) return '--'
  return fecha.toLocaleString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Panel de solicitudes de PIN pendientes.
 *
 * El cliente propone su PIN y manda el codigo por WhatsApp. Acui el local
 * lo activa desde aca, mirando el pedido que tiene en pantalla: el nombre,
 * el total y la fecha le dicen si el PIN es de esa persona.
 *
 * Sin esta pantalla, el local tendria que escribir el PIN a mano y
 * comunicarselo de otra forma.
 */
export default function PanelSolicitudesPin() {
  const [solicitudes, setSolicitudes] = useState<Solicitud[]>([])
  const [verificar, setVerificar] = useState('')
  const [codigoChat, setCodigoChat] = useState('')
  const [cargando, setCargando] = useState(true)
  const [procesando, setProcesando] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')

  const cargar = useCallback(async () => {
    setError('')
    setCargando(true)
    try {
      const res = await fetch('/api/admin/puntos/solicitud', { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos cargar las solicitudes.')
      setSolicitudes(Array.isArray(data?.solicitudes) ? data.solicitudes : [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos cargar las solicitudes.')
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    const inicio = setTimeout(() => void cargar(), 0)
    return () => clearTimeout(inicio)
  }, [cargar])

  const resolver = async (codigo: string, accion: 'activar' | 'rechazar') => {
    setError('')
    setAviso('')
    setProcesando(codigo)

    try {
      const res = await fetch('/api/admin/puntos/solicitud', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codigo, accion }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error || 'No pudimos procesar la solicitud.')

      window.dispatchEvent(new Event('chefsy:solicitudes'))
      setVerificar('')
      setCodigoChat('')
      setAviso(
        accion === 'activar'
          ? 'PIN activado. El cliente ya puede iniciar sesión.'
          : 'Solicitud rechazada. El cliente puede proponer un PIN nuevo.'
      )
      await cargar()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos procesar la solicitud.')
    } finally {
      setProcesando(null)
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="rounded-lg bg-chefsy/10 p-1.5 text-chefsy dark:text-chefsy-400">
            <ShieldCheck size={16} />
          </span>
          <div>
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
              Solicitudes de PIN
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Activá solo si el número del remitente de WhatsApp coincide con el de la solicitud. Nunca pidas el PIN.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void cargar()}
          disabled={cargando || !!procesando}
          className="shrink-0 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-500 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {cargando ? <Loader2 size={12} className="animate-spin" /> : 'Actualizar'}
        </button>
      </div>

      {error && (
        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}
      {aviso && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
          <Check size={14} /> {aviso}
        </div>
      )}

      {cargando ? (
        <div className="flex items-center gap-2 py-6 text-xs font-semibold text-slate-400">
          <Loader2 size={14} className="animate-spin" /> Cargando solicitudes...
        </div>
      ) : solicitudes.length === 0 ? (
        <p className="mt-3 rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-400 dark:bg-slate-800/60">
          No hay solicitudes pendientes. Cuando un cliente elija su PIN, aparece acá.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {solicitudes.map((s) => {
            const procesandoEsta = procesando === s.codigo
            return (
              <li
                key={s.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-800/40"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      {s.recuperacion ? 'Recuperación de PIN' : s.nombre || s.pedido?.cliente || 'Alta de cuenta'}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {s.telefono}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-400">
                      <Clock size={9} /> {formatearFecha(s.creadoEn)}
                    </p>
                  </div>

                  <span className="rounded-full bg-slate-200 px-2 py-1 text-xs font-bold text-slate-700">
                    {s.recuperacion ? 'Restablecer PIN' : 'Nueva cuenta'}
                  </span>
                </div>

                {s.pedido ? (
                  <div className="mt-2 rounded-lg bg-white px-2.5 py-2 dark:bg-slate-900">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Último pedido
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      Total {formatearPrecio(s.pedido.total)} · {s.pedido.fecha ?? '--'}{' '}
                      {s.pedido.hora ?? ''}
                    </p>
                  </div>
                ) : (
                  <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] text-amber-700 dark:bg-amber-950/30 dark:text-amber-400">
                    Sin pedido asociado. Confirmá el número de WhatsApp del titular.
                  </p>
                )}

                {verificar === s.id && <label className="mt-3 block text-xs font-bold">
                  Confirmá que el mensaje vino del {s.telefono} e ingresá el código del chat.
                  {s.recuperacion && ' Esto reemplaza el PIN y cierra todas las sesiones.'}
                  <input className="mt-2 block w-full rounded-lg border bg-white p-2 text-slate-900" value={codigoChat}
                    autoComplete="off" maxLength={7} placeholder="ABCD-23"
                    onChange={e=>setCodigoChat(e.target.value.toUpperCase().trim())}/>
                  {codigoChat.replace('-','').length >= 6 && codigoChat.replace('-','') !== s.codigo.replace('-','') && <span role="alert" className="mt-1 block text-red-500">El código no coincide. Revisá el chat y la solicitud.</span>}
                </label>}
                <div className="mt-2.5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (verificar !== s.id) { setVerificar(s.id); setCodigoChat(''); return }
                      void resolver(s.codigo, 'activar')
                    }}
                    disabled={!!procesando || (verificar === s.id && codigoChat.replace('-', '') !== s.codigo.replace('-', ''))}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-chefsy px-3 py-2 text-[11px] font-bold text-white transition-colors hover:bg-chefsy-700 disabled:opacity-60"
                  >
                    {procesandoEsta ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Check size={12} />
                    )}
                    {verificar === s.id ? 'Confirmar activación' : 'Verificar WhatsApp'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void resolver(s.codigo, 'rechazar')}
                    disabled={!!procesando}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-500 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <X size={12} /> Rechazar
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
