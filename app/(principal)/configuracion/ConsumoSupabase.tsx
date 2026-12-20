'use client'

import { useEffect, useState } from 'react'
import { ExternalLink, RefreshCw } from 'lucide-react'
import type { resumenConsumo, resumenRealtime } from '@/lib/monitor-consumo'

type Datos = ReturnType<typeof resumenConsumo> & { realtime: ReturnType<typeof resumenRealtime> & { modoGlobal?: string } }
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
  const etiquetaModo: Record<string, string> = {
    normal: 'Normal',
    preventivo: 'Preventivo',
    ahorro: 'Ahorro',
    emergencia: 'Emergencia',
    limite: 'Límite alcanzado',
    desconocido: 'Sin conexión de reserva',
  }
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
        Presupuesto global por bloques, separado por categoría: GPS, operaciones de pedidos/caja y otros.
        Supabase cobra un mensaje por el envío y uno por cada pantalla que lo reciba (acá se estiman 3 por tema).
        Al agotarse el presupuesto GPS, los mapas vuelven al refresco por reloj sin tocar las operaciones.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {([
          ['Modo GPS actual', etiquetaModo[datos.realtime.modoGlobal ?? datos.realtime.modo]],
          ['Reservado GPS', numero(datos.realtime.categorias.gps.reservadoGlobal ?? datos.realtime.categorias.gps.reservado) + ' / ' + numero(datos.realtime.categorias.gps.presupuesto)],
          ['Reservado operaciones', numero(datos.realtime.categorias.operaciones.reservadoGlobal ?? datos.realtime.categorias.operaciones.reservado) + ' / ' + numero(datos.realtime.categorias.operaciones.presupuesto)],
          ['Reservado otros', numero(datos.realtime.categorias.otros.reservadoGlobal ?? datos.realtime.categorias.otros.reservado) + ' / ' + numero(datos.realtime.categorias.otros.presupuesto)],
          ['Publicaciones exitosas', numero(datos.realtime.publicacionesExitosas)],
          ['Evitadas por presupuesto', numero(datos.realtime.publicacionesEvitadas)],
        ] as const).map(([texto, valor]) => <div key={texto} className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{texto}</p>
          <p className="mt-1 text-xl font-bold tabular-nums">{valor}</p>
        </div>)}
      </div>
      <p role="status" className="mt-3 text-sm font-semibold">
        {datos.realtime.respaldoLocal
          ? 'La reserva global no responde para alguna categoría: el GPS sigue sólo con saldo ya reservado y operaciones tiene contingencia acotada.'
          : (datos.realtime.modoGlobal ?? datos.realtime.modo) === 'limite'
            ? 'Presupuesto GPS agotado: el seguimiento muestra la última posición guardada y sigue por el reloj de respaldo.'
            : 'Quedan ' + numero(datos.realtime.categorias.gps.restanteGlobal ?? datos.realtime.categorias.gps.restante) + ' mensajes estimados de GPS por reservar en este ciclo.'}
      </p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Salud de la reserva global: {datos.realtime.respaldoLocal ? 'sin conexión (respaldo local acotado en operaciones)' : 'saludable'}. Publicaciones fallidas de red en esta instancia: {numero(datos.realtime.publicacionesFallidas)}. El consumo local es por instancia hasta contrastarlo con Usage de Supabase.
      </p>
    </section>}
  </div>
}
