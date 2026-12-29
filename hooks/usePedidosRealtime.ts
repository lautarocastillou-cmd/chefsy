// Responsabilidad única: carga de pedidos con SWR y reacción a los cambios
// en vivo. Aísla la sincronización de datos de la lógica de negocio.

'use client'

import { useState, useEffect, useRef, MutableRefObject } from 'react'
import { compartirSenal } from '@/lib/senal-compartida'
import useSWR from 'swr'
import { Pedido } from '@/tipos'
import { suscribirAPedidos } from '@/servicios/supabase/pedidos'
import {
  leerColaOffline,
  reconciliarPedidosConEstadoLocal,
  type RegistroCambioLocal,
} from '@/lib/pedidos-reconciliacion'

export type { RegistroCambioLocal }

export type AccionDespachar =
  | { tipo: 'CARGAR_PEDIDOS'; pedidos: Pedido[] }
  | { tipo: 'ELIMINAR_PEDIDO'; id: string }
  | { tipo: 'UPSERT_PEDIDO'; pedido: Pedido }

interface UsePedidosRealtimeProps {
  despachar: (accion: AccionDespachar) => void
  prevPedidosRef?: MutableRefObject<Pedido[]>
  cambiosLocalesRef?: MutableRefObject<Record<string, RegistroCambioLocal>>
  eliminadosLocalesRef?: MutableRefObject<Record<string, number>>
  habilitado?: boolean
  ambito?: string
}

// Referencia estable para recuperar también la cola offline antes de la primera respuesta.
const sinPedidos: Pedido[] = []
const cacheActivos=new Map<string,{etag:string;pedidos:Pedido[]}>()
const fetcher = async ([,ambito]:string[]) => {
  const previa=cacheActivos.get(ambito)
  const etagPedidosActivos=previa?.etag
  const headers: HeadersInit = etagPedidosActivos ? { 'If-None-Match': etagPedidosActivos } : {}
  const res = await fetch('/api/admin/pedidos?activos=1&limite=100', {
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
  })
  if (res.status === 304&&previa) return previa.pedidos
  if (!res.ok) throw new Error('Error HTTP ' + res.status)
  const etag = res.headers.get('etag')

  const data = await res.json()
  if (!Array.isArray(data?.pedidos)) throw new Error('Respuesta de pedidos incompleta')
  const pedidosActivosCache = data.pedidos as Pedido[]
  if(etag){cacheActivos.clear();cacheActivos.set(ambito,{etag,pedidos:pedidosActivosCache})}
  return pedidosActivosCache
}

export function usePedidosRealtime({
  despachar,
  prevPedidosRef,
  cambiosLocalesRef,
  eliminadosLocalesRef,
  habilitado = true,
  ambito='general',
}: UsePedidosRealtimeProps) {
  const [estaListo, setEstaListo] = useState(!habilitado)
  const [ambitoCargado, setAmbitoCargado] = useState<string | null>(null)
  const [dbEstado, setDbEstado] = useState<'conectado' | 'desconectado' | 'cargando'>(
    habilitado ? 'cargando' : 'conectado'
  )

  // Ref interna para comparar si la data de SWR cambió, SIN mutar prevPedidosRef del contexto
  const swrPrevRef = useRef<Pedido[]>([])

  // 1) Carga inicial y caché con SWR (solo se ejecuta si es staff)
  const { data: pedidosSWR = sinPedidos, error, mutate } = useSWR(
    habilitado ? ['pedidosActivos',ambito] : null,
    fetcher,
    {
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      // SWR retoma el reloj al volver al primer plano.
      refreshWhenHidden:false,
      refreshWhenOffline:false,
      refreshInterval: (datos) => datos?.length ? 45_000 : 90_000,
      dedupingInterval: 2000,

    }
  )

  useEffect(() => {
    if (!habilitado) {
      setAmbitoCargado(null)
      setEstaListo(true)
      setDbEstado('conectado')
      return
    }

    if (error) {
      setDbEstado('desconectado')
      console.error('[SWR] Error cargando pedidos:', error)
    }

    if (pedidosSWR && !error) {
      const ahora = Date.now()
      const colaOffline =
        typeof window !== 'undefined' ? leerColaOffline(window.localStorage, ahora).items : []

      const pedidosSWRFiltrados = reconciliarPedidosConEstadoLocal({
        pedidosServidor: pedidosSWR,
        pedidosLocalesPrevios: prevPedidosRef?.current || swrPrevRef.current,
        cambiosMap: cambiosLocalesRef?.current || {},
        eliminadosMap: eliminadosLocalesRef?.current || {},
        colaOffline,
        ahora,
      })

      // El reducer ya compara todos los campos y conserva referencias.
      // Un filtro parcial aquí descartaba cambios de GPS y productos del mismo largo.
      swrPrevRef.current = pedidosSWRFiltrados
      despachar({ tipo: 'CARGAR_PEDIDOS', pedidos: pedidosSWRFiltrados })
      // Una respuesta real [] ya establece la base para el primer pedido.
      if (pedidosSWR !== sinPedidos) setAmbitoCargado(ambito)
      setDbEstado('conectado')
      setEstaListo(true)
    }
  }, [pedidosSWR, error, despachar, eliminadosLocalesRef, prevPedidosRef, cambiosLocalesRef, habilitado, ambito])

  // 2) Señal de cambio en vivo (canal broadcast) + poll de SWR como respaldo
  //
  // El canal ya NO entrega el pedido: solo avisa que algo cambió, sin datos.
  // Por eso la reacción correcta es `mutate()` (refetch por el route handler
  // autenticado) y no aplicar el payload. Así no hay forma de que alguien
  // inyecte un pedido falso por el canal, ni de que la PII viaje por Realtime.
  useEffect(() => {
    if (!estaListo || !habilitado) return

    let timer: ReturnType<typeof setTimeout>|undefined
    const cerrar=compartirSenal('chefsy:pedidos:aviso',avisar=>{
      const channel=suscribirAPedidos(avisar)
      return ()=>{void channel?.unsubscribe()}
    },() => {
      // Agrupar cambios simultáneos de caja sin demorar avisos indefinidamente.
      if(timer) return
      timer=setTimeout(()=>{timer=undefined;void mutate()},250)
    })

    return () => {
      clearTimeout(timer)
      cerrar()
    }
   
  }, [estaListo, habilitado, mutate])

  // Difundir estado de conexión para herramientas de diagnóstico
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('chefsy:realtime-estado', { detail: dbEstado }))
    }
  }, [dbEstado])

  // Escuchar evento de reconexión forzada desde DevTools
  useEffect(() => {
    const handleReconectar = () => {
      setDbEstado('cargando')
      mutate().then(() => {
        setDbEstado('conectado')
      })
    }
    window.addEventListener('chefsy:forzar-reconexion-realtime', handleReconectar)
    return () => window.removeEventListener('chefsy:forzar-reconexion-realtime', handleReconectar)
  }, [mutate])

  return { estaListo, dbEstado, setDbEstado, mutate, basePanel: habilitado && ambitoCargado === ambito ? ambito : null }
}
