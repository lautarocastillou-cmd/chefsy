'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  AlertTriangle, CalendarDays, Check, Crown, EyeOff, GitMerge,
  Loader2, MapPin, Phone, RotateCcw, ShoppingBag, Users, X,
} from 'lucide-react'
import { GrupoDuplicado, problemaNombre, problemaTelefono, formatearTelefonoArgentino } from '@/lib/motor-clientes'
import { formatearPrecio } from '@/lib/utils'
import { notificarError, notificarExito } from '@/lib/notificaciones'
import css from './ModalFusionClientes.module.css'

interface Props {
  isOpen: boolean
  onClose: () => void
  grupos: GrupoDuplicado[]
  onFusionCompletada: () => void
  onOmitir?: (grupo: GrupoDuplicado) => void
  totalOmitidos?: number
  onRestablecerOmitidos?: () => void
}

function principalInicial(grupo: GrupoDuplicado) {
  return grupo.clientes.reduce((mejor, cliente, indice, clientes) =>
    cliente.totalPedidos > clientes[mejor].totalPedidos ? indice : mejor, 0)
}

function fechaCorta(valor: string) {
  if (!valor) return 'Sin pedidos registrados'
  const fecha = new Date(valor.length === 10 ? valor + 'T12:00:00' : valor)
  return Number.isNaN(fecha.valueOf()) ? valor : fecha.toLocaleDateString('es-AR', { dateStyle: 'medium' })
}

function ModalCaso({
  grupo, cantidadCasos, indiceCaso, cambiarCaso, onClose, onOmitir, onFusionCompletada,
}: {
  grupo: GrupoDuplicado
  cantidadCasos: number
  indiceCaso: number
  cambiarCaso: (indice: number) => void
  onClose: () => void
  onOmitir: () => void
  onFusionCompletada: () => void
}) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const [principal, setPrincipal] = useState(() => principalInicial(grupo))
  const [fusionar, setFusionar] = useState<Set<number>>(() =>
    new Set(grupo.clientes.map((_, indice) => indice).filter(indice => indice !== principalInicial(grupo))),
  )
  const [nombre, setNombre] = useState(grupo.clientes[principalInicial(grupo)]?.nombre ?? '')
  const [telefono, setTelefono] = useState(() => {
    const recomendado = grupo.clientes[principalInicial(grupo)]
    return recomendado?.telefono && recomendado.telefono !== 'Sin especificar'
      ? recomendado.telefono
      : grupo.clientes.find(cliente => cliente.telefono && cliente.telefono !== 'Sin especificar')?.telefono ?? ''
  })
  const [procesando, setProcesando] = useState(false)
  useEffect(() => {
    const elemento = dialogo.current
    if (!elemento) return
    elemento.showModal()
    return () => { if (elemento.open) elemento.close() }
  }, [])
  const secundarios = Array.from(fusionar).filter(indice => indice !== principal)
  const cantidadClientes = grupo.clientes.length

  function elegirPrincipal(indice: number) {
    const anterior = principal
    setPrincipal(indice)
    setFusionar(actual => new Set([...actual, anterior].filter(item => item !== indice)))
    setNombre(grupo.clientes[indice]?.nombre ?? '')
    const nuevoTelefono = grupo.clientes[indice]?.telefono
    if (nuevoTelefono && nuevoTelefono !== 'Sin especificar') setTelefono(nuevoTelefono)
  }

  function alternarFusion(indice: number) {
    if (indice === principal) return
    setFusionar(actual => {
      const siguiente = new Set(actual)
      if (siguiente.has(indice)) siguiente.delete(indice)
      else siguiente.add(indice)
      return siguiente
    })
  }

  const pedidoIds = [principal, ...secundarios].flatMap(i => grupo.clientes[i].pedidoIds)
  const problema = problemaNombre(nombre) || problemaTelefono(telefono)
  async function ejecutarFusion() {
    if (!nombre.trim() || secundarios.length === 0) return
    if (problema || !window.confirm('¿Unificar ' + pedidoIds.length + ' pedidos en la agenda de ' + nombre + '?')) return
    setProcesando(true)
    try {
      const respuesta = await fetch('/api/admin/clientes-fusion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombrePrincipal: nombre.trim(),
          telefonoPrincipal: telefono.trim(),
          pedidoIds,
        }),
      })
      const datos = await respuesta.json()
      if (!respuesta.ok) throw new Error(datos.error || 'No se pudo completar la fusión.')
      notificarExito(datos.mensaje || 'Clientes unificados.')
      onFusionCompletada()
      dialogo.current?.close()
    } catch (error) {
      notificarError(error instanceof Error ? error.message : 'No se pudo completar la fusión.')
    } finally {
      setProcesando(false)
    }
  }

  return <dialog ref={dialogo} onClose={e=>{if (!e.currentTarget.open) onClose()}} aria-labelledby="comparador-clientes-titulo"
      className={css.comparador + ' m-auto flex max-h-[94dvh] w-[calc(100%-1rem)] max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-left shadow-2xl backdrop:bg-slate-950/75 dark:border-slate-700 dark:bg-slate-900 sm:w-[calc(100%-2.5rem)]'}>
      <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-4 py-4 dark:border-slate-800 sm:px-6">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"><GitMerge size={19}/></span>
          <div className="min-w-0">
            <h2 id="comparador-clientes-titulo" className="text-base font-bold text-slate-900 dark:text-white sm:text-lg">Comparar fichas</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Elegí la ficha principal.</p>
          </div>
        </div>
        <button type="button" onClick={()=>dialogo.current?.close()} aria-label="Cerrar comparador" className="grid size-10 shrink-0 place-items-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={19}/></button>
      </header>

      {cantidadCasos > 1 && <nav aria-label="Casos para revisar" className="flex gap-2 overflow-x-auto border-b border-slate-200 px-4 py-3 dark:border-slate-800 sm:px-6">
        <button type="button" className="rounded-lg bg-chefsy-50 px-3 py-2 text-sm text-chefsy-800 disabled:opacity-40" disabled={!indiceCaso || procesando} onClick={()=>cambiarCaso(indiceCaso-1)}>Anterior</button>
        <span className="my-auto flex-1 text-center text-sm dark:text-white">Caso {indiceCaso+1} de {cantidadCasos}</span>
        <button type="button" className="rounded-lg bg-chefsy-50 px-3 py-2 text-sm text-chefsy-800 disabled:opacity-40" disabled={indiceCaso+1 === cantidadCasos || procesando} onClick={()=>cambiarCaso(indiceCaso+1)}>Siguiente</button>
      </nav>}

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
        <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900/60 dark:bg-amber-950/30 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2 text-amber-950 dark:text-amber-100">
            <AlertTriangle size={17} className="mt-0.5 shrink-0"/>
            <p>{grupo.evidencia}</p>
          </div>
          <div className="flex items-center justify-between gap-3 sm:justify-end">
            <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-700 dark:bg-slate-900 dark:text-slate-200">{grupo.confianza >= 80 ? 'Coincidencia fuerte' : 'Verificar identidad'}</span>
          </div>
        </div>

        <div>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Datos para comparar</h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">Principal {principal + 1} de {cantidadClientes}</span>
          </div>
          <div className="overflow-x-auto pb-2" role="region" aria-label="Comparación de fichas de clientes" tabIndex={0}>
            <div className="grid min-w-max gap-3" style={{ gridTemplateColumns: `repeat(${cantidadClientes}, minmax(230px, 1fr))` } as CSSProperties}>
              {grupo.clientes.map((cliente, indice) => {
                const esPrincipal = indice === principal
                const seFusiona = fusionar.has(indice) && !esPrincipal
                return <article key={indice} className={'w-[min(76vw,290px)] rounded-xl border p-4 ' + (esPrincipal ? 'border-amber-400 bg-amber-50/60 ring-1 ring-amber-300 dark:border-amber-700 dark:bg-amber-950/20' : seFusiona ? 'border-blue-300 bg-blue-50/50 dark:border-blue-800 dark:bg-blue-950/20' : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900')}>
                  <div className="mb-4 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Ficha {indice + 1}</span>
                      <h4 className="mt-1 break-words text-base font-bold text-slate-900 dark:text-white">{cliente.nombre || 'Sin nombre'}</h4>
                    </div>
                    <span className={'grid size-8 shrink-0 place-items-center rounded-lg ' + (esPrincipal ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-500 dark:bg-slate-800')}>
                      {esPrincipal ? <Crown size={16}/> : <Users size={16}/>}
                    </span>
                  </div>
                  <dl className="space-y-3 text-sm">
                    <div><dt className="text-[11px] font-medium text-slate-500">Teléfono</dt><dd className="mt-0.5 flex items-start gap-2 break-all font-medium text-slate-800 dark:text-slate-200"><Phone size={14} className="mt-0.5 shrink-0 text-slate-400"/>{cliente.telefono && cliente.telefono !== 'Sin especificar' ? formatearTelefonoArgentino(cliente.telefono) : 'Sin teléfono'}</dd></div>
                    <div><dt className="text-[11px] font-medium text-slate-500">Dirección</dt><dd className="mt-0.5 flex items-start gap-2 break-words text-slate-800 dark:text-slate-200"><MapPin size={14} className="mt-0.5 shrink-0 text-slate-400"/>{cliente.direccion && cliente.direccion !== 'Retiro / Consumo Local' ? cliente.direccion : 'Sin dirección guardada'}</dd></div>
                    <div className="grid grid-cols-2 gap-2 border-y border-slate-200 py-3 dark:border-slate-700">
                      <div><dt className="text-[11px] font-medium text-slate-500">Pedidos</dt><dd className="mt-1 flex items-center gap-1.5 font-bold text-slate-900 dark:text-white"><ShoppingBag size={14} className="text-slate-400"/>{cliente.totalPedidos}</dd></div>
                      <div><dt className="text-[11px] font-medium text-slate-500">Consumo</dt><dd className="mt-1 font-bold text-slate-900 dark:text-white">{formatearPrecio(cliente.totalGastado)}</dd></div>
                    </div>
                    <div><dt className="text-[11px] font-medium text-slate-500">Último pedido</dt><dd className="mt-0.5 flex items-center gap-2 text-slate-700 dark:text-slate-300"><CalendarDays size={14} className="shrink-0 text-slate-400"/>{fechaCorta(cliente.ultimoPedidoFecha)}</dd></div>
                  </dl>
                  <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-700">
                    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                      <input type="radio" name={'principal-' + grupo.idGrupo} checked={esPrincipal} onChange={() => elegirPrincipal(indice)} className="size-4 accent-amber-500"/>
                      Conservar como principal
                    </label>
                    <label className={'flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium ' + (esPrincipal ? 'text-slate-400' : 'text-slate-700 dark:text-slate-300')}>
                      <input type="checkbox" checked={seFusiona} disabled={esPrincipal} onChange={() => alternarFusion(indice)} className="size-4 accent-blue-600"/>
                      Fusionar esta ficha
                    </label>
                  </div>
                </article>
              })}
            </div>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Deslizá horizontalmente para comparar más fichas. La ficha principal queda como referencia.</p>
        </div>

        <section aria-labelledby="datos-finales-titulo" className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
          <div className="mb-3">
            <h3 id="datos-finales-titulo" className="text-sm font-bold text-slate-900 dark:text-white">Datos que quedarán en la ficha final</h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Solo se actualiza la agenda. Se conservan pedidos originales, direcciones, puntos y cuentas.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Nombre
              <input value={nombre} onChange={evento => setNombre(evento.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-chefsy-500 dark:border-slate-600 dark:bg-slate-900 dark:text-white"/>
            </label>
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Teléfono
              <input value={telefono} onChange={evento => setTelefono(evento.target.value)} inputMode="tel" className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-chefsy-500 dark:border-slate-600 dark:bg-slate-900 dark:text-white"/>
            </label>

          </div>
          <p className="mt-3 text-xs text-slate-600 dark:text-slate-300">{problema || ('Se mostrarán ' + pedidoIds.length + ' pedidos bajo esta ficha.')}</p>
        </section>
      </div>

      <footer className="flex flex-col gap-3 border-t border-slate-200 bg-white px-4 py-4 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <button type="button" onClick={onOmitir} disabled={procesando} className="inline-flex min-h-10 items-center justify-center gap-2 self-center rounded-lg px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"><EyeOff size={15}/> Mantener separadas</button>
        <div className="flex justify-between gap-2">
          <button type="button" onClick={()=>dialogo.current?.close()} disabled={procesando} className="min-h-11 rounded-lg px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">Cancelar</button>
          <button type="button" onClick={()=>void ejecutarFusion()} disabled={procesando || !!problema || secundarios.length === 0}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-chefsy-600 px-4 text-sm font-bold text-white hover:bg-chefsy-700 disabled:cursor-not-allowed disabled:opacity-50">
            {procesando ? <><Loader2 size={16} className="animate-spin"/> Unificando…</> : <><Check size={16}/> Unificar {1 + secundarios.length} fichas</>}
          </button>
        </div>
      </footer>
  </dialog>
}

export default function ModalFusionClientes(props: Props) {
  const { isOpen, onClose, grupos, onOmitir, onFusionCompletada, totalOmitidos = 0, onRestablecerOmitidos } = props
  const [indiceCaso, setIndiceCaso] = useState(0)
  if (!isOpen) return null

  const indiceSeguro = Math.min(indiceCaso, Math.max(0, grupos.length - 1))
  const grupo = grupos[indiceSeguro]
  function omitirCaso() {
    if (!grupo) return
    onOmitir?.(grupo)
    notificarExito('Caso omitido. Las fichas se mantendrán separadas.')
    setIndiceCaso(actual => Math.max(0, Math.min(actual, grupos.length - 2)))
  }

  if (!grupo) return <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/75 p-4">
    <section role="dialog" aria-modal="true" aria-labelledby="comparador-vacio-titulo" className="w-full max-w-lg rounded-2xl bg-white p-6 text-center shadow-2xl dark:bg-slate-900">
      <div className="mx-auto grid size-12 place-items-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"><Check size={22}/></div>
      <h2 id="comparador-vacio-titulo" className="mt-3 text-lg font-bold text-slate-900 dark:text-white">No hay casos para revisar</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">No encontramos posibles duplicados pendientes.</p>
      {totalOmitidos > 0 && onRestablecerOmitidos && <button type="button" onClick={()=>{onRestablecerOmitidos();notificarExito('Casos omitidos disponibles para revisar de nuevo.')}} className="mx-auto mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"><RotateCcw size={15}/> Revisar {totalOmitidos} omitidos</button>}
      <button type="button" onClick={onClose} className="mt-5 block min-h-11 w-full rounded-lg bg-slate-900 px-4 text-sm font-bold text-white dark:bg-white dark:text-slate-900">Cerrar</button>
    </section>
  </div>

  return <ModalCaso key={grupo.idGrupo} grupo={grupo} cantidadCasos={grupos.length} indiceCaso={indiceSeguro}
    cambiarCaso={setIndiceCaso} onClose={onClose} onOmitir={omitirCaso} onFusionCompletada={onFusionCompletada}/>
}
