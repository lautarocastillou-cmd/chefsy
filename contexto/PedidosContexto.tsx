'use client'
import { confirmarReparto } from '@/lib/confirmar-reparto'
// ─────────────────────────────────────────────────────
// contexto/PedidosContexto.tsx
// Orquestador principal del dominio de pedidos.
//
// Responsabilidades que quedan acá (solo CRUD y wiring):
//   • Reducer de pedidos (puro, sin side-effects)
//   • Operaciones CRUD: agregar, editar, cambiarEstado,
//     revertirEstado, marcarPago, asignarCadete,
//     cambiarMetodoPago, eliminar, finalizarTurno,
//     obtenerPedidosPorFecha
//   • Configuración operativa
//   • Notificaciones reactivas al cambio de pedidos
//   • Delegación a hooks especializados:
//       usePedidosRealtime, useSincronizacionOffline,
//       useAlertasInactividad, useTurno, useCadetes
//
// La API pública (usarPedidos) es idéntica a la versión
// anterior — ningún componente consumidor necesita cambios.
// ─────────────────────────────────────────────────────

import React, {
  createContext,
  useContext,
  useReducer,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
  ReactNode,
} from 'react'
import { Pedido, EstadoPedido, TipoTurno, EstadoTurno } from '@/tipos'
import { Cadete } from '@/lib/entrega'
import { CategoriaCatalogo, ProductoCatalogo, ModificadorCatalogo } from '@/tipos/catalogo'
import { obtenerPedidosHistoricos } from '@/servicios/supabase/pedidos'
import { usarAuth } from '@/contexto/AuthContexto'
import {
  usarTemaNotificacion,
  ProveedorTemaNotificacion,
  reproducirSonidoNotificacion,
  reproducirSonidoCampanaCocina,
  reproducirSonidoEntregaExitosa,
} from './TemaNotificacionContexto'
import { usarCatalogo, ProveedorCatalogo } from './CatalogoContexto'
import { desglosarPagoPedido } from '@/lib/pagos-desglose'
import { detectarAltasPanel, sonarCampanaPedido } from '@/lib/campana-pedidos'
import configuracionOperativaInicial from '../config/operacion.json'
import { actualizarConfiguracionLocal } from '../lib/problemas'
import { detectarTipoTurnoActual, parsearFechaHora, obtenerFechaNegocio } from '@/lib/tiempo'
import { usePathname } from 'next/navigation'
import useSWR, { mutate as mutateGlobal } from 'swr'

// Hooks especializados
import { usePedidosRealtime, type RegistroCambioLocal } from '@/hooks/usePedidosRealtime'
import { useSincronizacionOffline } from '@/hooks/useSincronizacionOffline'
import { useAlertasInactividad } from '@/hooks/useAlertasInactividad'
import { useTurno } from '@/hooks/useTurno'
import { useCadetes } from '@/hooks/useCadetes'
import {
  encolarAccionOffline,
  EVENTO_OFFLINE_QUEUE_ACTUALIZADA,
  type ResultadoAccionPedido,
} from '@/lib/pedidos-reconciliacion'

// Re-exportar interfaz de Notificación para mantener compatibilidad
export type { Notificacion } from './TemaNotificacionContexto'

// ── Acciones del reducer ──────────────────────────────

type AccionPedidos =
  | { tipo: 'CARGAR_PEDIDOS'; pedidos: Pedido[] }
  | { tipo: 'AGREGAR_PEDIDO'; pedido: Pedido }
  | { tipo: 'EDITAR_PEDIDO'; pedido: Pedido }
  | {
      tipo: 'CAMBIAR_ESTADO'
      previo?: EstadoPedido
      id: string
      estado: EstadoPedido
      cocina_at: string | null
      listo_at: string | null
      en_camino_at: string | null
      entregado_at: string | null
    }
  | { tipo: 'ELIMINAR_PEDIDO'; id: string }
  | { tipo: 'UPSERT_PEDIDO'; pedido: Pedido }

interface EstadoGlobal {
  pedidos: Pedido[]
}

const estadoInicial: EstadoGlobal = {
  pedidos: [],
}

// Filas JSON del servidor, incluidos productos y montos mixtos.
function mismosDatos(a:unknown,b:unknown):boolean {
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
  const claves=Object.keys(a)
  return claves.length===Object.keys(b).length && claves.every(k=>
    Object.prototype.hasOwnProperty.call(b,k) && mismosDatos(a[k as keyof typeof a],b[k as keyof typeof b]))
}

function reducerPedidos(estado: EstadoGlobal, accion: AccionPedidos): EstadoGlobal {
  switch (accion.tipo) {
    case 'CARGAR_PEDIDOS': {
      // La respuesta de red trae objetos nuevos incluso para las tarjetas intactas.
      const anteriores=new Map(estado.pedidos.map(p=>[p.id,p]))
      const pedidos=accion.pedidos.map(p=>{
        const previo=anteriores.get(p.id)
        return previo && (previo===p || mismosDatos(previo,p)) ? previo : p
      })
      return pedidos.length===estado.pedidos.length && pedidos.every((p,i)=>estado.pedidos[i]===p)
        ? estado : {pedidos}
    }

    case 'AGREGAR_PEDIDO':
      if (estado.pedidos.some((p) => p.id === accion.pedido.id)) return estado
      return {
        pedidos: [accion.pedido, ...estado.pedidos],
      }

    case 'UPSERT_PEDIDO': {
      const existe = estado.pedidos.some((p) => p.id === accion.pedido.id)
      if (existe) {
        return {
          pedidos: estado.pedidos.map((p) => (p.id === accion.pedido.id ? accion.pedido : p)),
        }
      }
      return {
        pedidos: [accion.pedido, ...estado.pedidos].sort(
          (a, b) =>
            new Date(b.created_at || b.fecha).getTime() -
            new Date(a.created_at || a.fecha).getTime()
        ),
      }
    }

    case 'EDITAR_PEDIDO':
      return {
        pedidos: estado.pedidos.map((p) => (p.id === accion.pedido.id ? accion.pedido : p)),
      }

    case 'CAMBIAR_ESTADO':
      return {
        pedidos: estado.pedidos.map((p) =>
          p.id === accion.id && (!accion.previo || p.estado === accion.previo)
            ? {
                ...p,
                estado: accion.estado,
                ...(accion.cocina_at !== undefined && { cocina_at: accion.cocina_at }),
                ...(accion.listo_at !== undefined && { listo_at: accion.listo_at }),
                ...(accion.en_camino_at !== undefined && { en_camino_at: accion.en_camino_at }),
                ...(accion.entregado_at !== undefined && { entregado_at: accion.entregado_at }),
              }
            : p
        ),
      }

    case 'ELIMINAR_PEDIDO':
      return {
        pedidos: estado.pedidos.filter((p) => p.id !== accion.id),
      }

    default:
      return estado
  }
}

// ── Tipos exportados ──────────────────────────────────
// EstadoTurno vive en @/tipos para evitar el ciclo circular
// PedidosContexto → useTurno → PedidosContexto.
// Lo re-exportamos para compatibilidad.
export type { EstadoTurno } from '@/tipos'

interface ValorContextoPedidosInterno {
  pedidos: Pedido[]
  cadetes: Cadete[]
  estaListo: boolean
  agregarPedido: (pedido: Pedido) => Promise<ResultadoAccionPedido>
  editarPedido: (pedido: Pedido) => Promise<ResultadoAccionPedido>
  cambiarEstado: (id: string, estado: EstadoPedido, mostrarDeshacer?: boolean) => void
  revertirEstado: (id: string) => void
  marcarPagoConfirmado: (id: string, confirmado: boolean) => void
  asignarCadete: (id: string, cadete_id: string | null, cadete_nombre: string | null) => void
  cambiarMetodoPago: (id: string, metodoPago: string, montos?: { montoEfectivo?: number; montoTransferencia?: number; montoTarjeta?: number }) => void
  eliminarPedido: (id: string) => void
  dbEstado: 'conectado' | 'desconectado' | 'cargando'
  finalizarTurno: () => Promise<void>
  obtenerPedidosPorFecha: (fecha: string, signal?: AbortSignal) => Promise<Pedido[]>
  configuracionOperativa: typeof configuracionOperativaInicial
  guardarConfiguracionOperativa: (nuevaConfig: typeof configuracionOperativaInicial, mensajeExito?: string) => Promise<boolean>
  refrescarPedidos: () => void
  refrescarCadetes: () => Promise<void>
  estadoTurno: EstadoTurno
  iniciarTurno: (cajaInicial: number, tipoTurno?: TipoTurno) => Promise<boolean>
  asignarOrdenEntrega: (id: string, orden: number | null) => Promise<void>
  reordenarPedidosCadete: (cadeteId: string, nuevosPedidosOrdenados: { id: string; orden_entrega: number }[]) => Promise<void>
  modalNuevoPedidoAbierto: boolean
  abrirModalNuevoPedido: () => void
  cerrarModalNuevoPedido: () => void
}

type AccionesTarjeta=Pick<ValorContextoPedidosInterno,
  'cambiarEstado'|'editarPedido'|'eliminarPedido'|'marcarPagoConfirmado'|'asignarCadete'|'cambiarMetodoPago'|'revertirEstado'|'agregarPedido'|'reordenarPedidosCadete'|'refrescarPedidos'>
type PanelPedido=Pick<ValorContextoPedidosInterno,
  'modalNuevoPedidoAbierto'|'abrirModalNuevoPedido'|'cerrarModalNuevoPedido'|'estadoTurno'>
type ListaPedidos=Pick<ValorContextoPedidosInterno,'pedidos'|'obtenerPedidosPorFecha'|'estaListo'|'configuracionOperativa'>
const ContextoCadetesAsignables = createContext<Cadete[]>([])
export function usarCadetesAsignables() {
  return useContext(ContextoCadetesAsignables)
}
const ContextoLista=createContext<ListaPedidos|null>(null)
export function usarListaPedidos(){
  const lista=useContext(ContextoLista)
  if(!lista)throw Error('Falta el proveedor de pedidos')
  return lista
}
const ContextoTarjetas=createContext<AccionesTarjeta|null>(null)
const ContextoPanel=createContext<PanelPedido|null>(null)
export function usarAccionesTarjeta(){
  const acciones=useContext(ContextoTarjetas)
  if(!acciones)throw Error('Falta el proveedor de pedidos')
  return acciones
}
export function usarPanelPedido(){
  const panel=useContext(ContextoPanel)
  if(!panel)throw Error('Falta el proveedor de pedidos')
  return panel
}

const ContextoPedidosInterno = createContext<ValorContextoPedidosInterno | undefined>(undefined)

// ── Helper de campos de tiempo (exportado para uso externo) ──

export function obtenerCamposDeTiempoParaEstado(
  nuevoEstado: EstadoPedido,
  pedidoActual: Pedido
): {
  estado: EstadoPedido
  cocina_at: string | null
  listo_at: string | null
  en_camino_at: string | null
  entregado_at: string | null
} {
  const ahora = new Date().toISOString()

  let cocina_at = pedidoActual.cocina_at || null
  let listo_at = pedidoActual.listo_at || null
  let en_camino_at = pedidoActual.en_camino_at || null
  let entregado_at = pedidoActual.entregado_at || null

  if (nuevoEstado === 'nuevo') {
    cocina_at = null
    listo_at = null
    en_camino_at = null
    entregado_at = null
  } else if (nuevoEstado === 'en_cocina') {
    if (!cocina_at) cocina_at = ahora
    listo_at = null
    en_camino_at = null
    entregado_at = null
  } else if (nuevoEstado === 'listo') {
    // Si venía de "nuevo", el tiempo acumulado es el de espera (N).
    // Congelarlo con cocina_at = ahora evita que el timer N vuelva a 00:00.
    if (!cocina_at) cocina_at = pedidoActual.estado === 'nuevo' ? ahora : (pedidoActual.created_at || ahora)
    if (!listo_at) listo_at = ahora
    en_camino_at = null
    entregado_at = null
  } else if (nuevoEstado === 'en_camino') {
    if (!cocina_at) cocina_at = pedidoActual.estado === 'nuevo' ? ahora : (pedidoActual.created_at || ahora)
    // No usar cocina_at como listo_at: eso dejaba el timer C en 00:00
    // cuando se copiaba el link de seguimiento desde "Nuevo" o "En Cocina".
    if (!listo_at) listo_at = ahora
    if (!en_camino_at) en_camino_at = ahora
    entregado_at = null
  } else if (nuevoEstado === 'entregado' || nuevoEstado === 'cancelado') {
    if (!cocina_at) cocina_at = pedidoActual.estado === 'nuevo' ? ahora : (pedidoActual.created_at || ahora)
    if (!listo_at) listo_at = ahora
    // El viaje empieza ahora, no en listo_at: así el timer L conserva
    // el tiempo que el pedido estuvo realmente en "Listo".
    if (pedidoActual.tipoEntrega === 'delivery' && !en_camino_at) en_camino_at = ahora
    if (!entregado_at) entregado_at = ahora
  }

  return { estado: nuevoEstado, cocina_at, listo_at, en_camino_at, entregado_at }
}

// ── Proveedor Interno ─────────────────────────────────

function ProveedorPedidosInterno({ children }: { children: ReactNode }) {
  const [estado, despachar] = useReducer(reducerPedidos, estadoInicial)
  const pathname = usePathname()

  const prevPedidosRef = useRef<Pedido[]>([])
  const baseAnteriorRef = useRef<string | null>(null)
  const cambiosLocalesRef = useRef<Record<string, RegistroCambioLocal>>({})
  const eliminadosLocalesRef = useRef<Record<string, number>>({})

  const { usuarioActivo } = usarAuth()
  const { agregarNotificacion } = usarTemaNotificacion()
  const rolActual = usuarioActivo?.rol as string | undefined
  const isAdmin = rolActual === 'admin'
  const esOperador = isAdmin || rolActual === 'cajero'
  const esStaff = esOperador || rolActual === 'cadete'

  // ── Hooks especializados ──────────────────────────────

  const { estaListo, dbEstado, setDbEstado, mutate: mutateSWR, basePanel } = usePedidosRealtime({
    despachar,
    prevPedidosRef,
    cambiosLocalesRef,
    eliminadosLocalesRef,
    habilitado: esStaff,
    ambito:rolActual+'-'+usuarioActivo?.usuario,
  })

  const refrescarDesdeOffline = useCallback(() => {
    void mutateSWR()
  }, [mutateSWR])

  useSincronizacionOffline({
    setDbEstado,
    agregarNotificacion,
    isAdmin: esOperador,
    onSincronizado: refrescarDesdeOffline,
  })

  const { cadetes, refrescarCadetes } = useCadetes({ isAdmin: esOperador })

  const { estadoTurno, setEstadoTurno, iniciarTurno } = useTurno({
    agregarNotificacion,
    isAdmin: esOperador,
  })

  useAlertasInactividad({
    pedidos: estado.pedidos,
    usuarioActivo,
    agregarNotificacion,
  })

  // ── Modal Global Flotante de Nuevo Pedido ─────────────
  const [modalNuevoPedidoAbierto, setModalNuevoPedidoAbierto] = useState(false)

  const abrirModalNuevoPedido = useCallback(() => {
    if (!estadoTurno.activo) {
      agregarNotificacion('Debés iniciar el turno desde "Cierre de Caja" para cargar pedidos.', 'warning')
      return
    }
    setModalNuevoPedidoAbierto(true)
  }, [estadoTurno.activo, agregarNotificacion])

  const cerrarModalNuevoPedido = useCallback(() => {
    setModalNuevoPedidoAbierto(false)
  }, [])

  // ── Configuración operativa (con caché y deduplicación SWR) ───────────────────────────
  const [configuracionOperativa, setConfiguracionOperativa] = React.useState<
    typeof configuracionOperativaInicial
  >(configuracionOperativaInicial)

  const { data: configSWR } = useSWR(
    usuarioActivo ? '/api/admin/configuracion' : null,
    async (url: string) => {
      const res = await fetch(url)
      if (!res.ok) throw new Error('Error al cargar configuración operativa')
      return res.json()
    },
    {
      dedupingInterval: 4000,
      revalidateOnFocus: false,
    }
  )

  useEffect(() => {
    if (configSWR) {
      setConfiguracionOperativa(configSWR)
      actualizarConfiguracionLocal(configSWR)
    }
  }, [configSWR])

  const guardarConfiguracionOperativa = async (
    nuevaConfig: typeof configuracionOperativaInicial,
    mensajeExito?: string
  ): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/configuracion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nuevaConfig),
      })
      if (res.ok) {
        setConfiguracionOperativa(nuevaConfig)
        actualizarConfiguracionLocal(nuevaConfig)
        mutateGlobal('/api/admin/configuracion', nuevaConfig, false)
        agregarNotificacion(mensajeExito || 'Configuración guardada exitosamente.', 'success')
        return true
      } else {
        const errorData = await res.json().catch(() => ({}))
        agregarNotificacion(
          `Error al guardar la configuración: ${errorData.error || res.statusText}`,
          'warning'
        )
        return false
      }
    } catch (err) {
      console.error('Error guardando configuración operativa:', err)
      agregarNotificacion('Error de red al guardar la configuración.', 'warning')
      return false
    }
  }

  // ── Notificaciones reactivas al cambio de pedidos ─────

  useEffect(() => {
    if (!estaListo) return

    const anterior = baseAnteriorRef.current === basePanel && basePanel ? prevPedidosRef.current : null
    baseAnteriorRef.current = basePanel
    if (anterior !== null) {
      // BAJO NINGÚN CONTEXTO mostrar notificaciones internas del sistema de pedidos al cliente en la tienda.
      // Solo notificar si hay un empleado/admin logueado y está en páginas internas de gestión.
      const esPaginaGestion = pathname && (
        pathname.startsWith('/dashboard') ||
        pathname.startsWith('/pedidos') ||
        pathname.startsWith('/cadeteria') ||
        pathname === '/repartos' ||
        pathname.startsWith('/caja') ||
        pathname.startsWith('/historial') ||
        pathname.startsWith('/stock') ||
        pathname.startsWith('/configuracion') ||
        pathname.startsWith('/imprimir') ||
        pathname.startsWith('/dev-tools')
      )

      if (!usuarioActivo || !esPaginaGestion) {
        prevPedidosRef.current = estado.pedidos
        return
      }

      const esCadete = usuarioActivo?.rol === 'cadete'
      const esVistaCadeteria = pathname?.includes('/cadeteria')

      const anteriores = new Map(prevPedidosRef.current.map(p => [p.id, p]))
      // Notificar NUEVOS pedidos creados
      const nuevosPedidos = detectarAltasPanel(anterior, estado.pedidos)
      nuevosPedidos.forEach((nuevo) => {
        if (!esCadete && !esVistaCadeteria) {
          void sonarCampanaPedido(nuevo.id, reproducirSonidoCampanaCocina)
          const regNuevo = cambiosLocalesRef.current[nuevo.id]
          const ultCambio = typeof regNuevo === 'number' ? regNuevo : regNuevo?.timestamp || 0
          const esCambioReciente = Date.now() - ultCambio < 10000
          if (!esCambioReciente) {
            agregarNotificacion(`¡Nuevo pedido de ${nuevo.cliente}!`, 'info')
          }
        }
      })

      // Notificar cambios de estado y asignación
      estado.pedidos.forEach((nuevo) => {
        const anterior = anteriores.get(nuevo.id)
        if (!anterior || anterior === nuevo) return

        // A) Alerta para cuando se le asigna un pedido al cadete logueado
        const seLeAsignoAlCadete =
          esCadete &&
          nuevo.cadete_id === usuarioActivo?.usuario &&
          anterior.cadete_id !== nuevo.cadete_id

        const regNuevo = cambiosLocalesRef.current[nuevo.id]
        const ultCambio = typeof regNuevo === 'number' ? regNuevo : regNuevo?.timestamp || 0
        const esCambioReciente = Date.now() - ultCambio < 10000

        if (seLeAsignoAlCadete && !esCambioReciente) {
          agregarNotificacion(`¡Tenés un nuevo pedido! para ${nuevo.cliente}`, 'info')
          reproducirSonidoNotificacion()
        }

        // B) Cambios de estado en general
        if (anterior.estado !== nuevo.estado) {
          const nombresEstados: Record<EstadoPedido, string> = {
            nuevo: 'Nuevo',
            en_cocina: 'En Cocina',
            listo: 'Listo',
            en_camino: 'En Camino',
            entregado: 'Entregado',
            cancelado: 'Cancelado',
          }

          const esPedidoPropioDelCadete = esCadete && nuevo.cadete_id === usuarioActivo?.usuario

          if (esPedidoPropioDelCadete && !esCambioReciente) {
            const estadosPermitidosParaCadete = ['en_cocina', 'listo', 'entregado', 'cancelado']
            if (estadosPermitidosParaCadete.includes(nuevo.estado)) {
              let mensaje = `El pedido de ${nuevo.cliente} cambió a "${nombresEstados[nuevo.estado]}".`
              if (nuevo.estado === 'listo') {
                mensaje = `¡El pedido de ${nuevo.cliente} está listo para llevar!`
              } else if (nuevo.estado === 'entregado') {
                mensaje = `¡Entrega completada! Pedido de ${nuevo.cliente} entregado.`
              }
              agregarNotificacion(mensaje, nuevo.estado === 'entregado' ? 'success' : 'info')
              if (nuevo.estado === 'entregado') {
                reproducirSonidoEntregaExitosa()
              } else {
                reproducirSonidoNotificacion()
              }
            }
          }

          if (!esCadete && !esVistaCadeteria) {
            if (nuevo.estado === 'entregado') {
              const cadeteTexto = nuevo.cadete_nombre ? ` (Cadete: ${nuevo.cadete_nombre})` : ''
              agregarNotificacion(
                `¡Pedido entregado! ${nuevo.cliente} recibió su pedido${cadeteTexto}.`,
                'success'
              )
              reproducirSonidoEntregaExitosa()
            } else {
              agregarNotificacion(
                `Pedido de ${nuevo.cliente} cambió a "${nombresEstados[nuevo.estado]}".`,
                'info'
              )
              reproducirSonidoNotificacion()
            }
          }
        }
      })
    }

    prevPedidosRef.current = estado.pedidos
  }, [estado.pedidos, estaListo, usuarioActivo, basePanel, pathname])

  // ── Función auxiliar: enviar acciones al servidor (con reintento automático) ─────

  const enviarAccionPedido = async (payload: any): Promise<{ offline: boolean; idempotente?: boolean }> => {
    const MAX_INTENTOS = 2
    const TIMEOUT_MS = 12_000
    let ultimoError: any = null

    for (let intento = 0; intento < MAX_INTENTOS; intento++) {
      const controller = new AbortController()
      const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS)
      try {
        const respuesta = await fetch('/api/admin/pedidos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        })
        window.clearTimeout(timer)

        if (respuesta.ok) {
          if (payload.accion === 'finalizar_turno' && (await respuesta.json().catch(() => null))?.ok !== true) {
            throw new Error('El servidor no confirmó el cierre. Revisá el turno.')
          }
          if (payload.accion === 'crear') {
            const alta = await respuesta.json().catch(() => null)
            if (alta?.ok !== true) throw new Error('No pudimos verificar el alta. Reintentá sin cambiar el pedido.')
            return { offline: false, idempotente: alta.idempotente === true }
          }
          return { offline: false }
        }

        const errorData = await respuesta.json().catch(() => ({}))
        const mensaje = errorData.error || `Error del servidor: ${respuesta.status}`
        const err: any = new Error(mensaje)
        err.status = respuesta.status
        ultimoError = err

        // Reintentar solo fallos transitorios del servidor/edge (5xx, 408, 429)
        const esTransitorio =
          respuesta.status >= 500 || respuesta.status === 408 || respuesta.status === 429
        if (payload.accion !== 'finalizar_turno' && esTransitorio && intento + 1 < MAX_INTENTOS) {
          await new Promise((resolve) => setTimeout(resolve, 500 * (intento + 1)))
          continue
        }

        throw err
      } catch (e: any) {
        window.clearTimeout(timer)
        ultimoError = e
        // Un cierre diferido podría desactivar el turno siguiente.
        if (payload.accion === 'finalizar_turno') throw e

        const esErrorDeRed =
          !navigator.onLine ||
          e?.name === 'AbortError' ||
          e?.name === 'TypeError' ||
          (typeof e?.message === 'string' &&
            (e.message.includes('Failed to fetch') ||
              e.message.includes('NetworkError') ||
              e.message.includes('Load failed')))

        if (esErrorDeRed) {
          if (intento + 1 < MAX_INTENTOS && navigator.onLine) {
            await new Promise((resolve) => setTimeout(resolve, 500 * (intento + 1)))
            continue
          }

          console.warn('[Offline] Petición encolada para sincronizar luego:', payload)
          encolarAccionOffline(window.localStorage, payload)
          window.dispatchEvent(new CustomEvent(EVENTO_OFFLINE_QUEUE_ACTUALIZADA))
          agregarNotificacion(
            'Sin conexión. El pedido quedó guardado localmente y se sincronizará automáticamente al recuperar señal.',
            'warning'
          )
          return { offline: true }
        }

        throw e
      }
    }

    throw ultimoError || new Error('No se pudo completar la operación en el servidor.')
  }

  // ── Operaciones CRUD ──────────────────────────────────

  const agregarPedido = async (pedido: Pedido): Promise<ResultadoAccionPedido> => {
    const esModoPrueba = estadoTurno?.tipoTurno === 'prueba'
    const pedidoConTurno: Pedido = {
      ...pedido,
      turno_tipo: esModoPrueba ? 'prueba' : (pedido.turno_tipo || estadoTurno?.tipoTurno || 'noche'),
      es_prueba: esModoPrueba || Boolean(pedido.es_prueba),
    }

    cambiosLocalesRef.current[pedidoConTurno.id] = {
      timestamp: Date.now(),
      cambios: { ...pedidoConTurno },
      pedidoCompleto: pedidoConTurno,
      enVuelo: true,
    }

    try {
      const resultadoEnvio = await enviarAccionPedido({ accion: 'crear', pedido: pedidoConTurno })
      if (resultadoEnvio.idempotente) {
        // La comanda ya pudo avanzar. No reponer el estado inicial ni sonar otra vez.
        delete cambiosLocalesRef.current[pedidoConTurno.id]
        void mutateSWR().catch(() => { /* el respaldo de SWR vuelve a sincronizar */ })
        return { ok: true, offline: false }
      }

      // Confirmado en servidor o resguardado en la cola offline: recién ahora
      // lo publicamos en el estado local para no mostrar ni imprimir comandas fantasma.
      cambiosLocalesRef.current[pedidoConTurno.id] = {
        timestamp: Date.now(),
        cambios: { ...pedidoConTurno },
        pedidoCompleto: pedidoConTurno,
        enVuelo: false,
      }
      despachar({ tipo: 'AGREGAR_PEDIDO', pedido: pedidoConTurno })
      mutateSWR((current) => {
        const arr = current || []
        const existe = arr.some((p) => p.id === pedidoConTurno.id)
        return existe
          ? arr.map((p) => (p.id === pedidoConTurno.id ? pedidoConTurno : p))
          : [pedidoConTurno, ...arr]
      }, false)
      void sonarCampanaPedido(pedidoConTurno.id, reproducirSonidoCampanaCocina)

      return { ok: true, offline: resultadoEnvio.offline }
    } catch (e: any) {
      delete cambiosLocalesRef.current[pedidoConTurno.id]
      const mensaje = e?.message || 'Error interno al guardar el pedido.'
      console.error('[Servidor/Supabase] Error al crear pedido:', e)
      agregarNotificacion(`No se pudo guardar el pedido: ${mensaje}`, 'warning')
      return { ok: false, error: mensaje, status: e?.status }
    }
  }

  const editarPedido = async (pedido: Pedido): Promise<ResultadoAccionPedido> => {
    const pedidoAnterior = estado.pedidos.find((p) => p.id === pedido.id)
    cambiosLocalesRef.current[pedido.id] = {
      timestamp: Date.now(),
      cambios: { ...pedido },
      enVuelo: true,
    }
    despachar({ tipo: 'EDITAR_PEDIDO', pedido })
    mutateSWR((current) => {
      if (!current) return [pedido]
      return current.map((p) => (p.id === pedido.id ? pedido : p))
    }, false)
    try {
      const resultadoEnvio = await enviarAccionPedido({ accion: 'editar', id: pedido.id, pedido })
      cambiosLocalesRef.current[pedido.id] = {
        timestamp: Date.now(),
        cambios: { ...pedido },
        enVuelo: false,
      }
      return { ok: true, offline: resultadoEnvio.offline }
    } catch (e: any) {
      const mensaje = e?.message || 'Error al actualizar el pedido en el servidor.'
      console.error('[Servidor/Supabase] Error al actualizar pedido:', e)
      delete cambiosLocalesRef.current[pedido.id]
      if (pedidoAnterior) {
        despachar({ tipo: 'EDITAR_PEDIDO', pedido: pedidoAnterior })
        mutateSWR((current) => {
          if (!current) return [pedidoAnterior]
          return current.map((p) => (p.id === pedido.id ? pedidoAnterior : p))
        }, false)
      }
      agregarNotificacion(`No se pudo actualizar el pedido: ${mensaje}`, 'warning')
      return { ok: false, error: mensaje, status: e?.status }
    }
  }

  const cambiarEstado = async (
    id: string,
    nuevoEstado: EstadoPedido,
    _mostrarDeshacer: boolean = true
  ) => {
    const pedido = estado.pedidos.find((p) => p.id === id)
    if (rolActual === 'cadete' && !pedido) throw new Error('Pedido no disponible.')
    if (pedido && pedido.estado !== nuevoEstado) {
      const updates = obtenerCamposDeTiempoParaEstado(nuevoEstado, pedido)

      // El repartidor debe ver la tarjeta hasta que el servidor confirme el cambio.
      if (rolActual === 'cadete') {
        try {
          await confirmarReparto(pedido, updates)
        } catch (error) {
          void mutateSWR()
          agregarNotificacion('No se pudo confirmar el cambio. Revisá el estado del pedido.', 'warning')
          throw error
        }
        despachar({ tipo: 'CAMBIAR_ESTADO', id, previo: pedido.estado, ...updates })
        void mutateSWR(current => current?.map(p => p.id === id && p.estado === pedido.estado ? { ...p, ...updates } : p), false)
        return
      }

      cambiosLocalesRef.current[id] = {
        timestamp: Date.now(),
        cambios: { ...updates },
      }

      despachar({ tipo: 'CAMBIAR_ESTADO', id, ...updates })
      mutateSWR((current) => {
        if (!current) return current
        return current.map((p) => (p.id === id ? { ...p, ...updates } : p))
      }, false)

      try {
        await enviarAccionPedido({ accion: 'actualizar_estado', id, ...updates, previo:pedido.estado, asignado:pedido.cadete_id??null })
      } catch (e: any) {
        delete cambiosLocalesRef.current[id]
        despachar({tipo:'EDITAR_PEDIDO',pedido})
        void mutateSWR()
        console.error('[Servidor/Supabase] Error al cambiar estado:', e)
        agregarNotificacion(`Error del servidor: ${e.message}`, 'warning')
      }
    }
  }

  const revertirEstado = async (id: string) => {
    const pedido = estado.pedidos.find((p) => p.id === id)
    if (!pedido) return

    let estadoAnterior: EstadoPedido = 'nuevo'
    const updates: any = {}

    switch (pedido.estado) {
      case 'en_cocina':
        estadoAnterior = 'nuevo'
        updates.cocina_at = null
        break
      case 'listo':
        estadoAnterior = 'en_cocina'
        updates.listo_at = null
        break
      case 'en_camino':
        estadoAnterior = 'listo'
        updates.en_camino_at = null
        break
      case 'entregado':
        estadoAnterior = pedido.tipoEntrega === 'delivery' ? 'en_camino' : 'listo'
        updates.entregado_at = null
        break
      default:
        return
    }

    updates.estado = estadoAnterior
    cambiosLocalesRef.current[id] = {
      timestamp: Date.now(),
      cambios: { ...updates },
    }
    despachar({ tipo: 'CAMBIAR_ESTADO', id, ...updates })
    mutateSWR((current) => {
      if (!current) return current
      return current.map((p) => (p.id === id ? { ...p, ...updates } : p))
    }, false)

    try {
      await enviarAccionPedido({ accion: 'actualizar_estado', id, ...updates })
    } catch (e: any) {
      console.error('Error al revertir estado:', e)
      agregarNotificacion(`Error al revertir: ${e.message}`, 'warning')
    }
  }

  const marcarPagoConfirmado = async (id: string, confirmado: boolean) => {
    cambiosLocalesRef.current[id] = {
      timestamp: Date.now(),
      cambios: { pago_confirmado: confirmado },
    }
    const pedido = estado.pedidos.find((p) => p.id === id)
    if (pedido) {
      const pedidoAnterior = { ...pedido }
      const pedidoActualizado = { ...pedido, pago_confirmado: confirmado }
      despachar({ tipo: 'EDITAR_PEDIDO', pedido: pedidoActualizado })
      mutateSWR((current) => {
        if (!current) return [pedidoActualizado]
        return current.map((p) => (p.id === id ? pedidoActualizado : p))
      }, false)
      try {
        await enviarAccionPedido({ accion: 'confirmar_pago', id, pago_confirmado: confirmado })
      } catch (e) {
        console.error('[Servidor/Supabase] Error al marcar pago confirmado', e)
        delete cambiosLocalesRef.current[id]
        despachar({ tipo: 'EDITAR_PEDIDO', pedido: pedidoAnterior })
        mutateSWR((current) => {
          if (!current) return [pedidoAnterior]
          return current.map((p) => (p.id === id ? pedidoAnterior : p))
        }, false)
        agregarNotificacion('Error al registrar el pago en el servidor.', 'warning')
      }
    }
  }

  const eliminarPedido = async (id: string) => {
    delete cambiosLocalesRef.current[id]
    eliminadosLocalesRef.current[id] = Date.now()
    prevPedidosRef.current = prevPedidosRef.current.filter((p) => p.id !== id)
    despachar({ tipo: 'ELIMINAR_PEDIDO', id })
    mutateSWR((current) => {
      if (!current) return []
      return current.filter((p) => p.id !== id)
    }, false)
    try {
      await enviarAccionPedido({ accion: 'eliminar', id })
    } catch (e) {
      console.error('[Servidor/Supabase] Error al eliminar', e)
      agregarNotificacion('Error al eliminar el pedido en el servidor.', 'warning')
    }
  }

  const asignarCadete = async (
    id: string,
    cadete_id: string | null,
    cadete_nombre: string | null
  ) => {
    cambiosLocalesRef.current[id] = {
      timestamp: Date.now(),
      cambios: { cadete_id, cadete_nombre },
    }
    const pedido = estado.pedidos.find((p) => p.id === id)
    if (pedido) {
      const pedidoAnterior = { ...pedido }
      const pedidoActualizado = { ...pedido, cadete_id, cadete_nombre }
      despachar({ tipo: 'EDITAR_PEDIDO', pedido: pedidoActualizado })
      mutateSWR((current) => {
        if (!current) return [pedidoActualizado]
        return current.map((p) => (p.id === id ? pedidoActualizado : p))
      }, false)
      try {
        await enviarAccionPedido({ accion: 'asignar_cadete', id, cadete_id, cadete_nombre, anterior:pedido.cadete_id??null })
      } catch (e: any) {
        console.error('[Servidor/Supabase] Error al asignar cadete', e)
        delete cambiosLocalesRef.current[id]
        despachar({ tipo: 'EDITAR_PEDIDO', pedido: pedidoAnterior })
        mutateSWR((current) => {
          if (!current) return [pedidoAnterior]
          return current.map((p) => (p.id === id ? pedidoAnterior : p))
        }, false)
        agregarNotificacion(e.message || 'Error al asignar el cadete en el servidor.', 'warning')
      }
    }
  }

  const cambiarMetodoPago = async (
    id: string, 
    metodoPago: string, 
    montos?: { montoEfectivo?: number; montoTransferencia?: number; montoTarjeta?: number }
  ) => {
    const cambiosPago: Partial<Pedido> = {
      metodoPago: metodoPago as any,
      montoEfectivo: metodoPago === 'mixto' ? montos?.montoEfectivo ?? 0 : undefined,
      montoTransferencia: metodoPago === 'mixto' ? montos?.montoTransferencia ?? 0 : undefined,
      montoTarjeta: metodoPago === 'mixto' ? montos?.montoTarjeta ?? 0 : undefined,
    }
    cambiosLocalesRef.current[id] = {
      timestamp: Date.now(),
      cambios: cambiosPago,
    }
    const pedido = estado.pedidos.find((p) => p.id === id)
    if (pedido) {
      const pedidoAnterior = { ...pedido }
      const pedidoActualizado = { 
        ...pedido, 
        ...cambiosPago,
      }
      despachar({
        tipo: 'EDITAR_PEDIDO',
        pedido: pedidoActualizado,
      })
      mutateSWR((current) => {
        if (!current) return [pedidoActualizado]
        return current.map((p) => (p.id === id ? pedidoActualizado : p))
      }, false)
      try {
        await enviarAccionPedido({ 
          accion: 'cambiar_metodo_pago', 
          id, 
          metodoPago,
          ...(montos || {})
        })
      } catch (e: any) {
        console.error('[Servidor/Supabase] Error al cambiar método de pago', e)
        delete cambiosLocalesRef.current[id]
        despachar({ tipo: 'EDITAR_PEDIDO', pedido: pedidoAnterior })
        mutateSWR((current) => {
          if (!current) return [pedidoAnterior]
          return current.map((p) => (p.id === id ? pedidoAnterior : p))
        }, false)
        agregarNotificacion('Error al actualizar el método de pago en el servidor.', 'warning')
      }
    }
  }

  // ── Asignar Orden de Entrega de Cadete ───────────────

  const asignarOrdenEntrega = async (id: string, orden: number | null) => {
    cambiosLocalesRef.current[id] = {
      timestamp: Date.now(),
      cambios: { orden_entrega: orden },
    }
    const pedido = estado.pedidos.find((p) => p.id === id)
    if (!pedido) return

    const pedidoActualizado = { ...pedido, orden_entrega: orden }
    despachar({
      tipo: 'EDITAR_PEDIDO',
      pedido: pedidoActualizado,
    })
    mutateSWR((current) => {
      if (!current) return [pedidoActualizado]
      return current.map((p) => (p.id === id ? pedidoActualizado : p))
    }, false)

    try {
      await enviarAccionPedido({ accion: 'actualizar_orden_entrega', id, orden_entrega: orden })
    } catch (e) {
      console.error('[Servidor/Supabase] Error al actualizar orden de entrega', e)
      agregarNotificacion('Error al actualizar orden de entrega en el servidor.', 'warning')
    }
  }

  const reordenarPedidosCadete = async (cadeteId: string, nuevosPedidosOrdenados: { id: string; orden_entrega: number }[]) => {
    const mapaOrden = new Map<string, number>()
    nuevosPedidosOrdenados.forEach((it) => mapaOrden.set(it.id, it.orden_entrega))

    nuevosPedidosOrdenados.forEach((it) => {
      const p = estado.pedidos.find((x) => x.id === it.id)
      if (p) {
        despachar({
          tipo: 'EDITAR_PEDIDO',
          pedido: { ...p, orden_entrega: it.orden_entrega },
        })
      }
    })

    mutateSWR((current) => {
      if (!current) return current
      return current.map((p) => {
        if (mapaOrden.has(p.id)) {
          return { ...p, orden_entrega: mapaOrden.get(p.id)! }
        }
        return p
      })
    }, false)

    try {
      await enviarAccionPedido({
        accion: 'actualizar_ordenes_cadete',
        pedidosOrdenados: nuevosPedidosOrdenados,
      })
      agregarNotificacion('Orden de entrega actualizado.', 'success')
    } catch (e) {
      console.error('[Servidor/Supabase] Error al reordenar pedidos del cadete', e)
      agregarNotificacion('Error al guardar el nuevo orden de entrega.', 'warning')
    }
  }

  // ── Finalizar turno ───────────────────────────────────

  const finalizarTurno = async () => {
    try {
      const todosPedidosActivos = estado.pedidos
      const tipoTurnoActual: TipoTurno = (estadoTurno?.tipoTurno as TipoTurno) || 'noche'

      // Al cerrar turno, todos los pedidos activos del panel corresponden al turno actual
      const pedidosDelTurnoActual = todosPedidosActivos
      const idsDelTurno = pedidosDelTurnoActual.map((p) => p.id)
      const turnoCerrado = { activo: false, cajaInicial: 0, fechaInicio: null, tipoTurno: 'noche' as TipoTurno }

      if (idsDelTurno.length > 0) {
        const validos = pedidosDelTurnoActual.filter((p) => p.estado !== 'cancelado')
        const facturacion_neta = validos.reduce((acc, p) => acc + (p.total - (p.costoEnvio || 0)), 0)

        const efectivo_ventas = validos.reduce((acc, p) => acc + desglosarPagoPedido(p).efectivo, 0)
        const tarjeta_total = validos.reduce((acc, p) => acc + desglosarPagoPedido(p).tarjeta, 0)
        const transferencia_total = validos.reduce((acc, p) => acc + desglosarPagoPedido(p).transferencia, 0)

        const caja_inicial = estadoTurno?.cajaInicial || 0
        const efectivo_rendir = caja_inicial + efectivo_ventas
        const total_pedidos = validos.length
        const ticket_promedio = total_pedidos > 0 ? facturacion_neta / total_pedidos : 0

        const total_envios_delivery = validos.filter((p) => p.tipoEntrega === 'delivery').length
        const costo_envios_cadetes = validos
          .filter((p) => p.tipoEntrega === 'delivery')
          .reduce((acc, p) => acc + (p.costoEnvio || 0), 0)
        const total_retiros = validos.filter((p) => p.tipoEntrega === 'retiro').length
        const total_consumo_local = validos.filter((p) => p.tipoEntrega === 'consumo_local').length

        const cancelados = pedidosDelTurnoActual.filter((p) => p.estado === 'cancelado')
        const pedidos_cancelados = cancelados.length
        const monto_cancelados = cancelados.reduce((acc, p) => acc + p.total, 0)

        await enviarAccionPedido({
          accion: 'finalizar_turno',
          ids: idsDelTurno,
          snapshot: {
            fecha: obtenerFechaNegocio(),
            inicioTurno: estadoTurno?.fechaInicio,
            turno_tipo: tipoTurnoActual,
            facturacion_neta,
            efectivo_ventas,
            caja_inicial,
            efectivo_rendir,
            tarjeta_total,
            transferencia_total,
            total_pedidos,
            total_envios_delivery,
            costo_envios_cadetes,
            total_retiros,
            total_consumo_local,
            ticket_promedio,
            pedidos_cancelados,
            monto_cancelados,
          },
        })
      } else {
        const res = await fetch('/api/admin/turno', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(turnoCerrado),
        })
        if (!res.ok || (await res.json().catch(() => null))?.ok !== true) {
          throw new Error('El servidor no confirmó el cierre del turno vacío.')
        }
      }

      // Solo eliminar del contexto los pedidos del turno que se cerró
      // Los pedidos del otro turno (si los hubiera) permanecen activos
      const pedidosRestantes = todosPedidosActivos.filter((p) => !idsDelTurno.includes(p.id))
      despachar({ tipo: 'CARGAR_PEDIDOS', pedidos: pedidosRestantes })
      prevPedidosRef.current = pedidosRestantes
      void mutateSWR(pedidosRestantes, false)
      setEstadoTurno(turnoCerrado)

      if (tipoTurnoActual === 'prueba') {
        agregarNotificacion('Turno de prueba finalizado. El panel se limpió sin afectar las estadísticas reales.', 'success')
      } else {
        agregarNotificacion('Turno Noche finalizado. Panel limpio para el próximo turno.', 'success')
      }
    } catch (err) {
      console.error('[Servidor/Supabase] Error al finalizar turno:', err)
      agregarNotificacion('Error al finalizar el turno en la nube. Intente nuevamente.', 'warning')
      throw err
    }
  }

  // ── Pedidos históricos ────────────────────────────────

  const obtenerPedidosPorFecha = useCallback(async (fecha: string, signal?: AbortSignal): Promise<Pedido[]> => {
    try {
      return await obtenerPedidosHistoricos(fecha, signal)
    } catch (err) {
      if (signal?.aborted) return []
      console.error('[Supabase] Error al cargar pedidos históricos:', err)
      const cache = localStorage.getItem('chefsy-pedidos-cache-v1')
      if (cache) {
        try {
          const pedidosCache = JSON.parse(cache) as Pedido[]
          return pedidosCache.filter((p) => p.fecha === fecha)
        } catch {}
      }
      return []
    }
  },[])

  // ── Render ────────────────────────────────────────────

  // Memorizado: sin esto el objeto de valor es nuevo en cada render y React
  // le avisa a TODOS los consumidores del contexto que algo cambió, aunque
  // nada haya cambiado. Este contexto cuelga de app/layout.tsx, o sea del
  // layout raíz, así que el efecto se multiplicaba por cada página.
  //
  // Este es el contexto más grande de la app (28 campos), por eso era el que
  // más pinchaba: cualquier estado que cambiara arriba obligaba a redibujar
  // el kanban, la torre de control, la cadetería y el cierre.
  const valor = useMemo(
    () => ({
      pedidos: estado.pedidos,
      cadetes,
      estaListo,
      agregarPedido,
      editarPedido,
      cambiarEstado,
      revertirEstado,
      marcarPagoConfirmado,
      asignarCadete,
      cambiarMetodoPago,
      eliminarPedido,
      dbEstado,
      finalizarTurno,
      obtenerPedidosPorFecha,
      configuracionOperativa,
      guardarConfiguracionOperativa,
      refrescarPedidos: refrescarDesdeOffline,
      refrescarCadetes,
      estadoTurno,
      iniciarTurno,
      asignarOrdenEntrega,
      reordenarPedidosCadete,
      modalNuevoPedidoAbierto,
      abrirModalNuevoPedido,
      cerrarModalNuevoPedido,
    }),
    [
      estado.pedidos,
      cadetes,
      estaListo,
      agregarPedido,
      editarPedido,
      cambiarEstado,
      revertirEstado,
      marcarPagoConfirmado,
      asignarCadete,
      cambiarMetodoPago,
      eliminarPedido,
      dbEstado,
      finalizarTurno,
      obtenerPedidosPorFecha,
      configuracionOperativa,
      guardarConfiguracionOperativa,
      refrescarCadetes,
      estadoTurno,
      iniciarTurno,
      asignarOrdenEntrega,
      reordenarPedidosCadete,
      modalNuevoPedidoAbierto,
      abrirModalNuevoPedido,
      cerrarModalNuevoPedido,
    ]
  )

  // Las acciones conservan identidad pero leen la última versión confirmada.
  const vigente=useRef(valor)
  useLayoutEffect(()=>{vigente.current=valor},[valor])
  const acciones=useMemo<AccionesTarjeta>(()=>({
    refrescarPedidos:()=>vigente.current.refrescarPedidos(),
    agregarPedido:(...args)=>vigente.current.agregarPedido(...args),
    reordenarPedidosCadete:(...args)=>vigente.current.reordenarPedidosCadete(...args),
    cambiarEstado:(...args)=>vigente.current.cambiarEstado(...args),
    editarPedido:(...args)=>vigente.current.editarPedido(...args),
    eliminarPedido:(...args)=>vigente.current.eliminarPedido(...args),
    marcarPagoConfirmado:(...args)=>vigente.current.marcarPagoConfirmado(...args),
    asignarCadete:(...args)=>vigente.current.asignarCadete(...args),
    cambiarMetodoPago:(...args)=>vigente.current.cambiarMetodoPago(...args),
    revertirEstado:(...args)=>vigente.current.revertirEstado(...args),
  }),[])
  const lista=useMemo(()=>({pedidos:estado.pedidos,obtenerPedidosPorFecha,estaListo,configuracionOperativa}),
    [estado.pedidos,obtenerPedidosPorFecha,estaListo,configuracionOperativa])
  const panel=useMemo(()=>({estadoTurno,modalNuevoPedidoAbierto,abrirModalNuevoPedido,cerrarModalNuevoPedido}),
    [estadoTurno,modalNuevoPedidoAbierto,abrirModalNuevoPedido,cerrarModalNuevoPedido])
  return (
    <ContextoPedidosInterno.Provider value={valor}>
      <ContextoPanel.Provider value={panel}>
        <ContextoLista.Provider value={lista}>
          <ContextoTarjetas.Provider value={acciones}>
            <ContextoCadetesAsignables.Provider value={cadetes}>{children}</ContextoCadetesAsignables.Provider>
          </ContextoTarjetas.Provider>
        </ContextoLista.Provider>
      </ContextoPanel.Provider>
    </ContextoPedidosInterno.Provider>
  )
}

// ── Proveedor Unificado (Orquestador de Contextos) ─────

export function ProveedorPedidos({ children }: { children: ReactNode }) {
  return (
    <ProveedorTemaNotificacion>
      <ProveedorCatalogo>
        <ProveedorPedidosInterno>{children}</ProveedorPedidosInterno>
      </ProveedorCatalogo>
    </ProveedorTemaNotificacion>
  )
}

// ── Hook de Acceso Global (Fachada / Facade) ───────────

interface ValorContextoPedidos {
  pedidos: Pedido[]
  cadetes: Cadete[]
  categorias: CategoriaCatalogo[]
  productos: ProductoCatalogo[]
  modificadores: ModificadorCatalogo[]
  estaListo: boolean
  agregarPedido: (pedido: Pedido) => Promise<ResultadoAccionPedido>
  editarPedido: (pedido: Pedido) => Promise<ResultadoAccionPedido>
  cambiarEstado: (id: string, estado: EstadoPedido, mostrarDeshacer?: boolean) => void
  revertirEstado: (id: string) => void
  marcarPagoConfirmado: (id: string, confirmado: boolean) => void
  asignarCadete: (id: string, cadete_id: string | null, cadete_nombre: string | null) => void
  cambiarMetodoPago: (id: string, metodoPago: string, montos?: { montoEfectivo?: number; montoTransferencia?: number; montoTarjeta?: number }) => void
  eliminarPedido: (id: string) => void
  dbEstado: 'conectado' | 'desconectado' | 'cargando'
  finalizarTurno: () => Promise<void>
  obtenerPedidosPorFecha: (fecha: string, signal?: AbortSignal) => Promise<Pedido[]>
  configuracionOperativa: typeof configuracionOperativaInicial
  guardarConfiguracionOperativa: (nuevaConfig: typeof configuracionOperativaInicial, mensajeExito?: string) => Promise<boolean>
  refrescarPedidos: () => void
  refrescarCadetes: () => Promise<void>
  estadoTurno: EstadoTurno
  iniciarTurno: (cajaInicial: number, tipoTurno?: TipoTurno) => Promise<boolean>
  asignarOrdenEntrega: (id: string, orden: number | null) => Promise<void>
  reordenarPedidosCadete: (cadeteId: string, nuevosPedidosOrdenados: { id: string; orden_entrega: number }[]) => Promise<void>
  actualizarCategorias: (categorias: CategoriaCatalogo[]) => void
  actualizarProductos: (productos: ProductoCatalogo[]) => void
  actualizarModificadores: (modificadores: ModificadorCatalogo[]) => void
  descontarStockProducto: (productoId: string, cantidad: number) => void
  modalNuevoPedidoAbierto: boolean
  abrirModalNuevoPedido: () => void
  cerrarModalNuevoPedido: () => void
  notificaciones: import('./TemaNotificacionContexto').Notificacion[]
  eliminarNotificacion: (id: string) => void
  modoOscuro: boolean
  alternarModoOscuro: () => void
}

export function usarPedidos(): ValorContextoPedidos {
  const contextoPedidos = useContext(ContextoPedidosInterno)
  const contextoCatalogo = usarCatalogo()
  const contextoUI = usarTemaNotificacion()

  if (!contextoPedidos) {
    throw new Error('usarPedidos debe usarse dentro de un ProveedorPedidos')
  }

  return {
    // Pedidos & Operación
    pedidos: contextoPedidos.pedidos,
    cadetes: contextoPedidos.cadetes,
    estaListo: contextoPedidos.estaListo && contextoCatalogo.estaListoCatalogo,
    agregarPedido: contextoPedidos.agregarPedido,
    editarPedido: contextoPedidos.editarPedido,
    cambiarEstado: contextoPedidos.cambiarEstado,
    revertirEstado: contextoPedidos.revertirEstado,
    marcarPagoConfirmado: contextoPedidos.marcarPagoConfirmado,
    asignarCadete: contextoPedidos.asignarCadete,
    cambiarMetodoPago: contextoPedidos.cambiarMetodoPago,
    eliminarPedido: contextoPedidos.eliminarPedido,
    dbEstado: contextoPedidos.dbEstado,
    finalizarTurno: contextoPedidos.finalizarTurno,
    obtenerPedidosPorFecha: contextoPedidos.obtenerPedidosPorFecha,
    configuracionOperativa: contextoPedidos.configuracionOperativa,
    guardarConfiguracionOperativa: contextoPedidos.guardarConfiguracionOperativa,
    refrescarPedidos: contextoPedidos.refrescarPedidos,
    refrescarCadetes: contextoPedidos.refrescarCadetes,
    estadoTurno: contextoPedidos.estadoTurno,
    iniciarTurno: contextoPedidos.iniciarTurno,
    asignarOrdenEntrega: contextoPedidos.asignarOrdenEntrega,
    reordenarPedidosCadete: contextoPedidos.reordenarPedidosCadete,
    modalNuevoPedidoAbierto: contextoPedidos.modalNuevoPedidoAbierto,
    abrirModalNuevoPedido: contextoPedidos.abrirModalNuevoPedido,
    cerrarModalNuevoPedido: contextoPedidos.cerrarModalNuevoPedido,

    // Catálogo
    categorias: contextoCatalogo.categorias,
    productos: contextoCatalogo.productos,
    modificadores: contextoCatalogo.modificadores,
    actualizarCategorias: contextoCatalogo.actualizarCategorias,
    actualizarProductos: contextoCatalogo.actualizarProductos,
    actualizarModificadores: contextoCatalogo.actualizarModificadores,
    descontarStockProducto: contextoCatalogo.descontarStockProducto,

    // UI & Tema
    notificaciones: contextoUI.notificaciones,
    eliminarNotificacion: contextoUI.eliminarNotificacion,
    modoOscuro: contextoUI.modoOscuro,
    alternarModoOscuro: contextoUI.alternarModoOscuro,
  }
}
