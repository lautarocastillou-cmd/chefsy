'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Loader2, MapPin, X } from 'lucide-react'
import {
  type CambioAgenda, type GrupoDuplicado, formatearTelefonoArgentino,
  principalRecomendada, problemaNombre, problemaTelefono,
} from '@/lib/motor-clientes'
import { formatearPrecio } from '@/lib/utils'
import css from './ModalFusionClientes.module.css'

interface Props {
  isOpen: boolean
  onClose: () => void
  grupos: GrupoDuplicado[]
  onFusionCompletada: (cambio: CambioAgenda) => void
  onOmitir: (grupo: GrupoDuplicado) => void
  totalOmitidos: number
  onRestablecerOmitidos: () => void
}

function Direccion({ valor }: { valor: string }) {
  if (!valor || valor === 'Retiro / Consumo Local') return <>Sin dirección</>
  if (!/^https?:\/\//i.test(valor)) return <>{valor}</>
  let texto = 'Abrir ubicación'
  try {
    const url = new URL(valor)
    const ruta = url.pathname.match(/\/maps\/(?:search|place)\/([^/]+)/)
    texto = url.searchParams.get('query') || url.searchParams.get('q') ||
      (ruta ? decodeURIComponent(ruta[1].replace(/\+/g, ' ')) : texto)
  } catch { return <>Enlace inválido</> }
  return <a className="underline underline-offset-2" href={valor} target="_blank" rel="noopener noreferrer">{texto}</a>
}

function fechaCorta(valor: string) {
  const fecha = new Date(valor.length === 10 ? valor + 'T12:00:00' : valor)
  return Number.isNaN(fecha.valueOf()) ? 'Sin fecha' : fecha.toLocaleDateString('es-AR', { dateStyle: 'medium' })
}

function Caso({ grupo, guardar, omitir, ocupado }: {
  grupo: GrupoDuplicado
  guardar: (cambio: CambioAgenda) => Promise<void>
  omitir: () => void
  ocupado: boolean
}) {
  const fichas = grupo.clientes
  const [principal, setPrincipal] = useState(() => principalRecomendada(grupo))
  const telefonoPara = (i: number) => {
    const tel = fichas[i].telefono
    if (!problemaTelefono(tel)) return tel
    return fichas.find(c => !problemaTelefono(c.telefono))?.telefono ?? ''
  }
  const [nombre, setNombre] = useState(fichas[principal].nombre)
  const [telefono, setTelefono] = useState(() => telefonoPara(principal))
  const [error, setError] = useState('')
  const problema = problemaNombre(nombre) || problemaTelefono(telefono)
  const pedidoIds = fichas.flatMap(c => c.pedidoIds)
  const entrada = 'mt-1 block min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium dark:border-slate-600 dark:bg-slate-900'

  function elegir(i: number) {
    if (i === principal || ocupado) return
    setPrincipal(i)
    setNombre(fichas[i].nombre)
    setTelefono(telefonoPara(i))
    setError('')
  }

  async function unificar() {
    if (problema || ocupado) return
    setError('')
    try {
      await guardar({ nombrePrincipal: nombre.trim(), telefonoPrincipal: telefono.trim(), pedidoIds })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar. Volvé a intentar.')
    }
  }

  return <>
    <div className="min-h-0 overflow-y-auto px-3 py-3 sm:px-5">
      <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950 dark:bg-amber-950/50 dark:text-amber-100">
        {grupo.evidencia}
      </p>
      <div className="grid grid-cols-2 gap-2 sm:gap-3" role="group" aria-label="Elegí la ficha principal">
        {fichas.map((c, i) => {
          const activa = principal === i
          return <article key={i} className={'min-w-0 rounded-xl border-2 p-2 [overflow-wrap:anywhere] sm:p-3 ' +
            (activa ? 'border-chefsy-500 bg-chefsy-50 dark:border-chefsy-200 dark:bg-chefsy-900' : 'border-slate-200 dark:border-slate-700')}>
            <button type="button" aria-pressed={activa} disabled={ocupado} onClick={() => elegir(i)} className="block w-full text-left">
              <span className={'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-bold ' +
                (activa ? 'bg-chefsy-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-chefsy-100')}>
                {activa && <Check size={13}/>}{activa ? 'Principal' : 'Elegir principal'}
              </span>
              <strong className="mt-2 block text-sm sm:text-base">{c.nombre || 'Sin nombre'}</strong>
              <span className="block text-xs tabular-nums sm:text-sm">{formatearTelefonoArgentino(c.telefono)}</span>
            </button>
            <p className="my-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <MapPin size={13} className="mr-1 inline"/><Direccion valor={c.direccion}/>
            </p>
            <div className="flex flex-wrap justify-between gap-1 border-t border-slate-300/60 pt-2 text-xs">
              <b>{c.totalPedidos} {c.totalPedidos === 1 ? 'pedido' : 'pedidos'} · {formatearPrecio(c.totalGastado)}</b>
              <span>{fechaCorta(c.ultimoPedidoFecha)}</span>
            </div>
          </article>
        })}
      </div>
      <fieldset disabled={ocupado} className="mt-3 grid min-w-0 grid-cols-1 gap-2 text-xs font-bold sm:grid-cols-2">
        <label className="min-w-0">Nombre final
          <input className={entrada} maxLength={120} value={nombre} onChange={e => setNombre(e.target.value)}/>
        </label>
        <label className="min-w-0">Teléfono final
          <input className={entrada} maxLength={40} type="tel" value={telefono} onChange={e => setTelefono(e.target.value)}/>
        </label>
      </fieldset>
      <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{pedidoIds.length} pedidos en la agenda. Se conservan los originales, las cuentas y los puntos.</p>
    </div>
    <footer className="border-t border-slate-200 p-3 dark:border-slate-700 sm:px-5">
      {(error || problema) && <p role="alert" className="mb-2 text-sm font-bold text-red-700 dark:text-red-300">{error || problema}</p>}
      <div className="flex items-center justify-between gap-2 text-sm font-bold">
        <button type="button" onClick={omitir} disabled={ocupado} className="min-h-11 rounded-xl px-2 hover:bg-slate-100 dark:hover:bg-slate-800">Son distintos</button>
        <button type="button" onClick={unificar} disabled={ocupado || !!problema}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-chefsy-600 px-3 text-white hover:bg-chefsy-700 disabled:opacity-50 sm:px-5">
          {ocupado ? <><Loader2 className="animate-spin" size={16}/> Guardando…</> : 'Unificar y seguir'}
        </button>
      </div>
    </footer>
  </>
}

export default function ModalFusionClientes(props: Props) {
  return props.isOpen ? <Comparador {...props}/> : null
}

function Comparador({ grupos, onClose, onFusionCompletada, onOmitir, totalOmitidos, onRestablecerOmitidos }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const [objetivo, setObjetivo] = useState({ id: '', posicion: 0 })
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')
  const guardando = useRef(false)
  const encontrado = grupos.findIndex(g => g.idGrupo === objetivo.id)
  const indice = encontrado >= 0 ? encontrado : Math.max(0, Math.min(objetivo.posicion, grupos.length - 1))
  const grupo = grupos[indice]

  useEffect(() => {
    const nodo = dialogo.current!
    nodo.showModal()
    return () => nodo.close()
  }, [])

  function ir(posicion: number) {
    if (guardando.current || !grupos[posicion]) return
    setObjetivo({ id: grupos[posicion].idGrupo, posicion })
    setAviso('')
  }

  function avanzar(mensaje: string) {
    // La agrupación puede cambiar el orden o resolver varios pares a la vez.
    setObjetivo({ id: grupos[indice + 1]?.idGrupo ?? '', posicion: indice })
    setAviso(mensaje)
    dialogo.current?.focus({ preventScroll: true })
  }

  async function guardar(cambio: CambioAgenda) {
    if (guardando.current) return
    guardando.current = true
    setOcupado(true)
    setAviso('')
    try {
      const res = await fetch('/api/admin/clientes-fusion', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cambio),
      })
      const datos = await res.json()
      if (!res.ok || !datos.ok) throw new Error(datos.error || 'No se pudo unificar. Volvé a intentar.')
      onFusionCompletada(cambio)
      avanzar('Guardado · ' + cambio.nombrePrincipal)
    } finally {
      guardando.current = false
      setOcupado(false)
    }
  }

  return <dialog ref={dialogo} aria-labelledby="titulo-comparador"
    onCancel={e => { e.preventDefault(); if (!guardando.current) onClose() }}
    onKeyDown={e => {
      if (e.target instanceof HTMLInputElement || e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key === 'ArrowLeft') ir(indice - 1)
      if (e.key === 'ArrowRight') ir(indice + 1)
    }}
    className={css.comparador + ' m-auto flex max-h-[95dvh] w-[calc(100%-1rem)] max-w-3xl flex-col overflow-hidden rounded-2xl bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/70 dark:bg-slate-900 dark:text-white'}>
    <header className="flex items-center gap-2 border-b border-slate-200 p-3 dark:border-slate-700 sm:px-5">
      <div className="min-w-0 flex-1">
        <h2 id="titulo-comparador" className="text-sm font-extrabold sm:text-lg">Comparar fichas</h2>
        <p role="status" className="truncate text-xs text-chefsy-600 dark:text-chefsy-200">{aviso || 'Elegí la principal'}</p>
      </div>
      {grupo && <nav aria-label="Casos" className="flex items-center gap-1 text-xs font-semibold">
        <button aria-label="Anterior" disabled={ocupado || !indice} onClick={()=>ir(indice-1)} className="rounded-lg p-2 hover:bg-chefsy-100 disabled:opacity-30"><ChevronLeft size={18}/></button>
        <span aria-live="polite">{indice+1} de {grupos.length}</span>
        <button aria-label="Siguiente" disabled={ocupado || indice+1 >= grupos.length} onClick={()=>ir(indice+1)} className="rounded-lg p-2 hover:bg-chefsy-100 disabled:opacity-30"><ChevronRight size={18}/></button>
      </nav>}
      <button aria-label="Cerrar comparador" onClick={onClose} disabled={ocupado} className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={19}/></button>
    </header>
    {grupo ? <Caso key={grupo.idGrupo} grupo={grupo} ocupado={ocupado} guardar={guardar}
      omitir={()=>{onOmitir(grupo); avanzar('Fichas separadas')}}/> :
      <section className="space-y-4 p-6 text-center">
        <p className="font-bold">No quedan casos para revisar</p>
        {totalOmitidos > 0 && <button className="block w-full text-sm underline" onClick={()=>{
          setObjetivo({id:'',posicion:0}); setAviso(''); onRestablecerOmitidos()
        }}>Volver a revisar los omitidos ({totalOmitidos})</button>}
        <button onClick={onClose} className="rounded-xl bg-chefsy-600 px-5 py-3 font-bold text-white">Terminar</button>
      </section>}
  </dialog>
}
