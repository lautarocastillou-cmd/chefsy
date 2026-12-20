'use client'

import { useEffect, useState } from 'react'
import { ExternalLink, RefreshCw } from 'lucide-react'
import type { resumenConsumo, resumenRealtime } from '@/lib/monitor-consumo'

type Datos = ReturnType<typeof resumenConsumo> & { realtime: ReturnType<typeof resumenRealtime> }
const hora = (t: number) => new Date(t).toLocaleTimeString('es-AR')
const numero = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 2 })

export default function ConsumoSupabase() {
  const [datos, mostrar] = useState<Datos | null>(null)
  const [revision, revisar] = useState(0)
  const [error, fallar] = useState(false)
  const [cargando, cargar] = useState(true)
  const [usado, cambiarUso] = useState('')
  const [limite, cambiarLimite] = useState('5')
  const [dias, cambiarDias] = useState('')
  const restante = Number(limite) - Number(usado)
  const valido = usado !== '' && Number(usado) >= 0 && Number(limite) > 0 && Number(dias) >= 1
  useEffect(() => {
    const ac = new AbortController()
    const reloj = setTimeout(() => ac.abort(), 10000)
    let activo = true
    fetch('/api/admin/consumo-supabase', { signal: ac.signal, cache: 'no-store' })
      .then(r => {
        if (!r.ok) throw Error()
        return r.json()
      })
      .then(d => { if (activo) mostrar(d) })
      .catch(() => { if (activo) fallar(true) })
      .finally(() => { clearTimeout(reloj); if (activo) cargar(false) })
    return () => { activo = false; clearTimeout(reloj); ac.abort() }
  }, [revision])
  const filas = datos?.filas ?? []
  const tarjeta = 'rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900'
  return <div className="space-y-4">
    <section className={tarjeta}>
      <h2 className="text-lg font-bold">Margen de transferencia</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Copiá los datos de una cuota por vez. Egress y Cached Egress tienen límites separados.
      </p>
      <a href="https://supabase.com/dashboard/organizations" target="_blank" rel="noopener noreferrer"
        className="mt-3 inline-flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-400">
        Abrir Supabase y elegir Usage <ExternalLink size={15} />
      </a>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {([
          ['Usado (GB)', usado, cambiarUso],
          ['Límite (GB)', limite, cambiarLimite],
          ['Días hasta el cierre', dias, cambiarDias],
        ] as const).map(([texto, valor, cambiar]) => <label key={texto} className="text-sm font-semibold">
          {texto}
          <input type="number" min="0" step="any" value={valor} onChange={e => cambiar(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-600" />
        </label>)}
      </div>
      {valido && <p role="status" className="mt-4 rounded-xl bg-slate-100 p-3 text-sm font-semibold dark:bg-slate-800">
        {restante <= 0 ? 'Cuota agotada. Revisá el uso en Supabase.' :
          'Quedan ' + numero(restante * 1000) + ' MB. Para reservar el 20 % de ese saldo, apuntá a un máximo de ' +
          numero(restante * 800 / Number(dias)) + ' MB por día.'}
      </p>}
    </section>
    <section className={tarjeta}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">Actividad de esta instancia</h2>
        <button type="button" disabled={cargando} onClick={() => { cargar(true); fallar(false); revisar(n => n + 1) }}
          className="inline-flex items-center gap-2 rounded-xl bg-chefsy px-4 py-2 text-sm font-bold text-white disabled:opacity-60">
          <RefreshCw size={15} /> {cargando ? 'Consultando…' : 'Actualizar'}
        </button>
      </div>
      <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
        Últimos 15 minutos como máximo. Solo incluye llamadas del cliente administrativo y descargas de láminas desde el origen.
        Vercel puede repartirlas entre instancias o reiniciarlas. Consultá Usage para ver el total de la cuenta.
      </p>
      {error && <p role="alert" className="mt-3 text-sm text-red-600">No se pudo actualizar la muestra.</p>}
      {datos && <>
        <p className="my-4 text-sm font-semibold">{hora(datos.desde)} a {hora(datos.hasta)} · {numero(filas.reduce((s, f) => s + f.solicitudes, 0))} solicitudes</p>
        {filas.length ? <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
            <thead><tr className="text-slate-500"><th className="py-2 text-left">Recurso</th><th className="px-3">Llamadas</th><th>Errores</th><th className="pl-3">KB informados</th></tr></thead>
            <tbody>{filas.map(f => <tr key={f.grupo} className="border-t border-slate-200 dark:border-slate-700">
              <td className="py-2 text-left">{f.grupo}</td><td className="px-3">{numero(f.solicitudes)}</td>
              <td>{f.errores}</td><td className="pl-3">{numero(f.bytes / 1000)}</td>
            </tr>)}</tbody>
          </table>
          <p className="mt-3 text-xs text-slate-500">{numero(filas.reduce((s, f) => s + f.sinTamano, 0))} respuestas sin tamaño informado. Sus bytes quedan fuera de la suma.</p>
        </div> : <p className="text-sm">Todavía no hay llamadas registradas en esta instancia.</p>}
      </>}
    </section>
    {datos && <section className={tarjeta} aria-labelledby="consumo-realtime">
      <h2 id="consumo-realtime" className="text-lg font-bold">Avisos en vivo (Realtime)</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Cada posición de un cadete en viaje publica un aviso por cada pedido abierto y uno por la flota.
        Supabase cobra un mensaje por el envío y uno por cada pantalla que lo reciba. Al llegar al 70 % de la cuota
        mensual se dejan de publicar y los mapas vuelven al refresco por reloj.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {([
          ['Avisos de esta instancia', numero(datos.realtime.avisos)],
          ['Mensajes estimados (30 días)', numero(datos.realtime.mensajesEstimados)],
          ['Cuota mensual del plan', numero(datos.realtime.cuotaMensual)],
        ] as const).map(([texto, valor]) => <div key={texto} className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{texto}</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{valor}</p>
        </div>)}
      </div>
      <p role="status" className="mt-3 text-sm font-semibold">
        {datos.realtime.avisos >= datos.realtime.umbralAvisos
          ? 'Se llegó al tope de esta instancia: los mapas siguen por el reloj de respaldo.'
          : 'Publicando en vivo. Restan ' + numero(datos.realtime.umbralAvisos - datos.realtime.avisos) + ' avisos antes del tope de esta instancia.'}
      </p>
    </section>}
  </div>
}
