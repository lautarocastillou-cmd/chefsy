import React, { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Coordenadas, MetodoPago, Pedido, TipoEntrega } from '@/tipos'
import { FilaProductoPedido } from '@/tipos/catalogo'
import { crearFilaProductoVacia } from '@/lib/utils'
import { usarListaPedidos, usarAccionesTarjeta } from '@/contexto/PedidosContexto'
import { usarCatalogo } from '@/contexto/CatalogoContexto'
import { calcularTotalFilas, filasAProductosPedido } from '@/lib/catalogo'
import { requiereDireccion } from '@/lib/entrega'
import { UBICACION_LOCAL, obtenerDistanciaConduccion, calcularCostoEnvio } from '@/lib/ubicacion'
import { generarId, generarIdProducto } from '@/lib/utils'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import { limpiarBorradorTrasCrearPedido } from '@/lib/borrador-pedido'
import useSWR from 'swr'
import {
  SugerenciaCliente,
  ResultadoSugerenciaCRM,
  FiltrosBusquedaCliente,
  normalizarTelefonoArgentino,
  obtenerClaveCliente,
  obtenerNivelCoincidencia,
  prepararSugerenciasCRMDetallado,
} from '@/lib/motor-clientes'

export const STORAGE_KEY_BORRADOR_PEDIDO = 'chefsy_borrador_nuevo_pedido'

const limpiarTelefonoParaFormulario = (telefono: string | null | undefined): string => {
  return telefono === 'Sin especificar' ? '' : telefono || ''
}

export interface BorradorPedido {
  cliente: string
  telefono: string
  tipoEntrega: TipoEntrega
  direccion: string
  coordenadas: Coordenadas | null
  metodoPago: MetodoPago
  observaciones: string
  montoEfectivo: string
  montoTransferencia: string
  montoTarjeta: string
  filasProductos: FilaProductoPedido[]
  costoEnvio: number
  distanciaKm: number
  envioManual: boolean
  costoEnvioManualInput: string
  guardadoEn: number
}

interface PropsUseFormularioPedido {
  pedidoInicial?: Pedido
  onClose?: () => void
}

export function useFormularioPedido({ pedidoInicial, onClose }: PropsUseFormularioPedido = {}) {
  const { agregarPedido, editarPedido } = usarAccionesTarjeta()
  const { pedidos, configuracionOperativa } = usarListaPedidos()
  const { productos, categorias } = usarCatalogo()
  const router = useRouter()

  const autocompletadoHabilitado = (configuracionOperativa as any)?.autocompletadoClientesHabilitado !== false

  const [clienteSeleccionadoCRM, setClienteSeleccionadoCRM] = useState<SugerenciaCliente | null>(null)
  const [guardandoNotaCRM, setGuardandoNotaCRM] = useState(false)
  const [mostrarDropdownSugerencias, setMostrarDropdownSugerencias] = useState(true)
  const [clienteConfirmado, confirmarCliente] = useState(false)
  const [modoClienteNuevo, setModoClienteNuevo] = useState(false)

  // Cargar lista de sugerencias del servidor (cacheada)
  const { data: sugerenciasDb, mutate: mutarSugerenciasDb } = useSWR<SugerenciaCliente[]>(
    !pedidoInicial && autocompletadoHabilitado ? '/api/admin/clientes-sugerencias' : null,
    async (url: string) => {
      const res = await fetch(url)
      if (!res.ok) return []
      return res.json()
    },
    { dedupingInterval: 60000, revalidateOnFocus: false }
  )

  const [tipoEntrega, setTipoEntrega] = useState<TipoEntrega>('delivery')
  const [cliente, setCliente] = useState('')
  const [telefono, setTelefono] = useState('')
  const [direccion, setDireccion] = useState('')
  const [coordenadas, setCoordenadas] = useState<Coordenadas | null>(null)
  const [metodoPago, setMetodoPago] = useState<MetodoPago>('sin_especificar')
  const [observaciones, setObservaciones] = useState('')
  const [montoEfectivo, setMontoEfectivo] = useState('')
  const [montoTransferencia, setMontoTransferencia] = useState('')
  const [montoTarjeta, setMontoTarjeta] = useState('')
  const [filasProductos, setFilasProductos] = useState<FilaProductoPedido[]>(() => [crearFilaProductoVacia()])
  const [error, setRawError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const enviandoRef = useRef(false)
  const altaPendiente = useRef<{ firma: string; id: string } | null>(null)
  const errorTimeoutRef = React.useRef<NodeJS.Timeout | null>(null)
  useEffect(() => () => {
    if (errorTimeoutRef.current) clearTimeout(errorTimeoutRef.current)
  }, [])

  // ── Gestión de borrador temporal (Lectura directa para 0 lag al abrir modal) ──
  const [borradorGuardado, setBorradorGuardado] = useState<BorradorPedido | null>(() => {
    if (pedidoInicial || typeof window === 'undefined') return null
    try {
      const raw = localStorage.getItem(STORAGE_KEY_BORRADOR_PEDIDO)
      if (raw) {
        const parsed = JSON.parse(raw) as BorradorPedido
        if (parsed && typeof parsed === 'object') return parsed
      }
    } catch {}
    return null
  })
  const [borradorActivoCargado, setBorradorActivoCargado] = useState(false)

  const setError = (msg: string, duracionMs: number = 3500) => {
    setRawError(msg)
    if (errorTimeoutRef.current) clearTimeout(errorTimeoutRef.current)
    if (msg) {
      errorTimeoutRef.current = setTimeout(() => setRawError(''), duracionMs)
    }
  }

  const determinarEnvioManual = (p?: Pedido): boolean => {
    if (!p || p.tipoEntrega !== 'delivery' || p.costoEnvio === undefined) return false
    if (p.envioManual !== undefined) return p.envioManual
    if (!p.distanciaKm || p.distanciaKm === 0) {
      return p.costoEnvio !== 1500 && p.costoEnvio > 0
    }
    return p.costoEnvio !== calcularCostoEnvio(p.distanciaKm)
  }

  const [costoEnvio, setCostoEnvio] = useState(() => {
    if (pedidoInicial?.tipoEntrega === 'delivery' && pedidoInicial?.costoEnvio !== undefined) {
      return pedidoInicial.costoEnvio
    }
    return pedidoInicial?.tipoEntrega === 'delivery' || !pedidoInicial ? 1500 : 0
  })
  const [distanciaKm, setDistanciaKm] = useState(pedidoInicial?.distanciaKm || 0)
  const [cargandoEnvio, setCargandoEnvio] = useState(false)
  const [envioManual, setEnvioManualState] = useState(() => determinarEnvioManual(pedidoInicial))
  const [costoEnvioManualInput, setCostoEnvioManualInput] = useState(() => {
    const isManual = determinarEnvioManual(pedidoInicial)
    return isManual && pedidoInicial?.costoEnvio !== undefined ? pedidoInicial.costoEnvio.toString() : ''
  })

  const manejarSetEnvioManual = (manual: boolean) => {
    setEnvioManualState(manual)
    if (manual && (!costoEnvioManualInput || Number(costoEnvioManualInput) === 0)) {
      const val = costoEnvio > 0 ? costoEnvio : (costoEnvioFinal > 0 ? costoEnvioFinal : 1500)
      setCostoEnvioManualInput(val.toString())
    }
  }

  // 1. Inicialización si hay un pedido
  useEffect(() => {
    if (pedidoInicial) {
      setCliente(pedidoInicial.cliente)
      setTelefono(limpiarTelefonoParaFormulario(pedidoInicial.telefono))
      setTipoEntrega(pedidoInicial.tipoEntrega)
      if (pedidoInicial.direccion) setDireccion(pedidoInicial.direccion)
      if (pedidoInicial.coordenadas) setCoordenadas(pedidoInicial.coordenadas)
      setMetodoPago(pedidoInicial.metodoPago)
      if (pedidoInicial.observaciones) setObservaciones(pedidoInicial.observaciones)
      if (pedidoInicial.montoEfectivo) setMontoEfectivo(String(pedidoInicial.montoEfectivo))
      if (pedidoInicial.montoTransferencia) setMontoTransferencia(String(pedidoInicial.montoTransferencia))
      if (pedidoInicial.montoTarjeta) setMontoTarjeta(String(pedidoInicial.montoTarjeta))
      
      // Sincronizar estados de envío manual y costos
      const isManual = determinarEnvioManual(pedidoInicial)
      setEnvioManualState(isManual)
      setCostoEnvioManualInput(isManual && pedidoInicial.costoEnvio !== undefined ? pedidoInicial.costoEnvio.toString() : '')
      setDistanciaKm(pedidoInicial.distanciaKm || 0)
      if (pedidoInicial.tipoEntrega === 'delivery') {
        setCostoEnvio(pedidoInicial.costoEnvio !== undefined ? pedidoInicial.costoEnvio : 1500)
      } else {
        setCostoEnvio(0)
      }

      const filas: FilaProductoPedido[] = pedidoInicial.productos.map(p => {
        const prodCatalogo = productos.find(pr => pr.id === p.idCatalogo)
        const catId = p.categoriaId || prodCatalogo?.categoriaId || ''
        const catCatalogo = categorias.find(c => c.id === catId)

        let nombreLimpio = prodCatalogo?.nombre
        if (!nombreLimpio && p.nombre) {
          const partes = p.nombre.split(' - ')
          nombreLimpio = partes.length > 1 ? partes.slice(1).join(' - ') : p.nombre
          nombreLimpio = nombreLimpio.replace(/\s*\(\+.*?\)$/, '').trim()
        }

        return {
          id: p.id,
          idCategoria: catId,
          nombreCategoria: catCatalogo?.nombre,
          idProductoCatalogo: p.idCatalogo || '',
          nombreProducto: nombreLimpio || p.nombre,
          cantidad: p.cantidad,
          precio: p.precio,
          modificadoresSeleccionadosIds: [],
          coccion: (p.coccion === 'fritas' || p.coccion === 'al_horno') ? p.coccion : undefined,
        }
      })
      setFilasProductos(filas.length > 0 ? filas : [crearFilaProductoVacia()])
    }
  }, [pedidoInicial, productos, categorias])


  // 3. Cálculos Derivados con Blindaje de Envío
  const subtotal = React.useMemo(() => calcularTotalFilas(filasProductos), [filasProductos])
  const pideDireccion = requiereDireccion(tipoEntrega)
  const costoEnvioFinal = pideDireccion
    ? (envioManual ? (costoEnvioManualInput === '' ? 0 : Number(costoEnvioManualInput) || 0) : (costoEnvio > 0 ? costoEnvio : 1500))
    : 0
  const total = subtotal + costoEnvioFinal

  const distanciaPendiente = useRef<Promise<number> | null>(null)
  const teniaDestino = useRef(false)

  const latitud = coordenadas?.latitud
  const longitud = coordenadas?.longitud
  useEffect(() => {
    const habiaDestino = teniaDestino.current
    teniaDestino.current = latitud != null && longitud != null
    if (!pideDireccion || envioManual || latitud == null || longitud == null) {
      setCargandoEnvio(false)
      if (!pideDireccion) {
        setDistanciaKm(0)
        setCostoEnvio(0)
      } else if (!envioManual) {
        // Al quitar el pin, no cobrar el recorrido del domicilio anterior.
        if (habiaDestino) setDistanciaKm(0)
        setCostoEnvio(prev => habiaDestino || !prev ? 1500 : prev)
      }
      return
    }

    const controller = new AbortController()
    setCargandoEnvio(true)
    const pendiente = obtenerDistanciaConduccion(UBICACION_LOCAL, { latitud, longitud }, controller.signal)
    distanciaPendiente.current = pendiente
    pendiente.then(dist => {
      if (controller.signal.aborted) return
      setDistanciaKm(dist)
      setCostoEnvio(calcularCostoEnvio(dist))
      setCargandoEnvio(false)
    }).catch(() => {
      if (controller.signal.aborted) return
      setCargandoEnvio(false)
      setCostoEnvio(prev => prev || 1500)
    })

    return () => {
      distanciaPendiente.current = null
      controller.abort()
    }
  }, [latitud, longitud, pideDireccion, envioManual])

  // Índice único provisto por la API: cuentas formales + historial completo.
  // Los pedidos locales se incorporan solo como fallback mientras carga la API.
  const indiceClientes = React.useMemo<SugerenciaCliente[]>(() => {
    if (pedidoInicial || !autocompletadoHabilitado) return []
    if (Array.isArray(sugerenciasDb) && sugerenciasDb.length > 0) {
      return sugerenciasDb
    }

    return pedidos
      .filter(p => Boolean(p.cliente && p.cliente.trim().length >= 2))
      .map(p => ({
        nombre: p.cliente.trim(),
        telefono: p.telefono || '',
        telefonoNormalizado: normalizarTelefonoArgentino(p.telefono),
        direccion: p.direccion || '',
        coordenadas: p.coordenadas || null,
        metodoPago: p.metodoPago || 'efectivo',
        tipoEntrega: p.tipoEntrega || 'delivery',
      }))
  }, [sugerenciasDb, pedidos, pedidoInicial, autocompletadoHabilitado])

  const queryNomActual = cliente.trim()
  const queryTelActual = normalizarTelefonoArgentino(telefono) || telefono.replace(/\D/g, '')
  // El resultado y la opción de Enter corresponden siempre al texto del mismo render.
  const sugerenciasDetalladas = React.useMemo<ResultadoSugerenciaCRM[]>(() => {
    if (clienteConfirmado || modoClienteNuevo || !indiceClientes.length ||
        (queryNomActual.length < 3 && queryTelActual.length < 4)) return []
    const filtros: FiltrosBusquedaCliente = {
      nombre: queryNomActual,
      telefono: queryTelActual.length >= 4 ? queryTelActual : '',
      direccion,
    }
    return prepararSugerenciasCRMDetallado(indiceClientes, filtros)
  }, [queryNomActual, queryTelActual, direccion, indiceClientes, clienteConfirmado, modoClienteNuevo])

  const sugerenciasActivas = React.useMemo(
    () => sugerenciasDetalladas.map(r => r.cliente),
    [sugerenciasDetalladas]
  )
  const mejor = sugerenciasActivas[0]
  const clienteEncontrado = React.useMemo<Pedido | null>(() => {
    if (!mejor || obtenerNivelCoincidencia(mejor, { nombre: queryNomActual, telefono: queryTelActual }) !== 'exacta') return null
    return {
      id: mejor.id || 'crm-match',
      cliente: mejor.nombre,
      telefono: mejor.telefono,
      direccion: mejor.direccion || '',
      coordenadas: mejor.coordenadas || undefined,
      tipoEntrega: (mejor.tipoEntrega as TipoEntrega) || 'delivery',
      metodoPago: (mejor.metodoPago as MetodoPago) || 'efectivo',
      productos: [], total: 0, estado: 'en_cocina', hora: '', fecha: '',
    }
  }, [mejor, queryNomActual, queryTelActual])

  const pareceClienteNuevo = Boolean(
    !pedidoInicial &&
    autocompletadoHabilitado &&
    !clienteSeleccionadoCRM &&
    !clienteEncontrado &&
    sugerenciasDetalladas.length === 0 &&
    (queryNomActual.length >= 4 || queryTelActual.length >= 7)
  )

  // 5. Acciones
  const cambiarClienteManual = (valor: string) => {
    confirmarCliente(false)
    setMostrarDropdownSugerencias(true)
    setCliente(valor)
    if (!valor.trim()) {
      setClienteSeleccionadoCRM(null)
      if (!telefono.trim()) {
        setModoClienteNuevo(false)
      }
    }
  }

  const cambiarTelefonoManual = (valor: string) => {
    confirmarCliente(false)
    setMostrarDropdownSugerencias(true)
    setTelefono(valor)
    if (!valor.trim() && !cliente.trim()) {
      setModoClienteNuevo(false)
    }
  }

  const cambiarDireccionManual = React.useCallback((valor: string) => {
    confirmarCliente(false)
    setMostrarDropdownSugerencias(true)
    setDireccion(valor)
  }, [])

  const seleccionarSugerenciaCliente = (sug: SugerenciaCliente) => {
    confirmarCliente(true)
    setModoClienteNuevo(false)
    setClienteSeleccionadoCRM(sug)

    setCliente(sug.nombre)
    setTelefono(limpiarTelefonoParaFormulario(sug.telefono))
    if (sug.tipoEntrega && ['delivery', 'retiro', 'consumo_local'].includes(sug.tipoEntrega)) {
      manejarTipoEntrega(sug.tipoEntrega as TipoEntrega)
    }
    if (sug.direccion) {
      setDireccion(sug.direccion)
      setCoordenadas(sug.coordenadas ?? null)
    }
    if (sug.metodoPago && ['efectivo', 'tarjeta', 'transferencia', 'mixto', 'sin_especificar'].includes(sug.metodoPago)) {
      setMetodoPago(sug.metodoPago as MetodoPago)
    }
  }

  const activarModoClienteNuevo = () => {
    setModoClienteNuevo(true)
    setClienteSeleccionadoCRM(null)
  }

  const desactivarModoClienteNuevo = () => {
    confirmarCliente(false)
    setModoClienteNuevo(false)
  }

  const aplicarDatosCRM = () => {
    if (clienteEncontrado) {
      const claveMatch = obtenerClaveCliente({
        id: clienteEncontrado.id === 'crm-match' ? undefined : clienteEncontrado.id,
        nombre: clienteEncontrado.cliente,
        telefono: clienteEncontrado.telefono,
        telefonoNormalizado: normalizarTelefonoArgentino(clienteEncontrado.telefono),
      })
      confirmarCliente(true)

      const perfilEnIndice = indiceClientes.find(
        (c) => obtenerClaveCliente(c) === claveMatch || c.claveCliente === claveMatch
      )
      setClienteSeleccionadoCRM(
        perfilEnIndice || {
          claveCliente: claveMatch,
          nombre: clienteEncontrado.cliente,
          telefono: clienteEncontrado.telefono || '',
          telefonoNormalizado: normalizarTelefonoArgentino(clienteEncontrado.telefono),
          direccion: clienteEncontrado.direccion,
          coordenadas: clienteEncontrado.coordenadas || null,
          metodoPago: clienteEncontrado.metodoPago,
          tipoEntrega: clienteEncontrado.tipoEntrega,
        }
      )

      setModoClienteNuevo(false)
      setCliente(clienteEncontrado.cliente)
      setTelefono(limpiarTelefonoParaFormulario(clienteEncontrado.telefono))
      manejarTipoEntrega(clienteEncontrado.tipoEntrega)
      if (clienteEncontrado.tipoEntrega === 'delivery') {
        if (clienteEncontrado.direccion) setDireccion(clienteEncontrado.direccion)
        if (clienteEncontrado.direccion || clienteEncontrado.coordenadas) {
          setCoordenadas(clienteEncontrado.coordenadas ?? null)
        }
      }
      setMetodoPago(clienteEncontrado.metodoPago)
    }
  }

  const limpiarClienteSeleccionadoCRM = () => {
    setClienteSeleccionadoCRM(null)
  }

  const aplicarObservacionSugerida = (texto: string) => {
    const limpio = texto.trim()
    if (!limpio) return
    setObservaciones((prev) => {
      const actual = prev.trim()
      if (!actual) return limpio
      if (actual.toLowerCase().includes(limpio.toLowerCase())) return actual
      return `${actual} · ${limpio}`
    })
  }

  const guardarNotasCRM = async (
    claveCliente: string,
    notaFija: string,
    etiquetas: string[],
    referencia?: { nombre?: string; telefono?: string }
  ): Promise<boolean> => {
    if (!claveCliente) return false
    setGuardandoNotaCRM(true)
    try {
      const res = await fetch('/api/admin/clientes-crm-notas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          claveCliente,
          notaFija,
          etiquetas,
          nombreReferencia: referencia?.nombre,
          telefonoReferencia: referencia?.telefono,
        }),
      })

      if (!res.ok) return false
      const data = await res.json()
      const notaFinal = data?.registro?.notaFija ?? notaFija.trim()
      const etiquetasFinales = Array.isArray(data?.registro?.etiquetas) ? data.registro.etiquetas : etiquetas

      // Actualizar estado local del mini-perfil inmediatamente
      setClienteSeleccionadoCRM((prev) => {
        if (!prev) return prev
        const clavePrev = prev.claveCliente || obtenerClaveCliente(prev)
        if (clavePrev !== claveCliente) return prev
        return { ...prev, notaFija: notaFinal, etiquetas: etiquetasFinales }
      })

      // Actualizar caché SWR para que toda la lista refleje las notas/etiquetas al instante
      mutarSugerenciasDb(
        (prev) => {
          if (!Array.isArray(prev)) return prev
          return prev.map((c) => {
            const claveC = c.claveCliente || obtenerClaveCliente(c)
            if (claveC !== claveCliente) return c
            return { ...c, notaFija: notaFinal, etiquetas: etiquetasFinales }
          })
        },
        { revalidate: false }
      )

      return true
    } catch (err) {
      console.error('[useFormularioPedido] Error guardando notas CRM:', err)
      return false
    } finally {
      setGuardandoNotaCRM(false)
    }
  }

  const manejarTipoEntrega = (nuevoTipo: TipoEntrega) => {
    const eraDelivery = requiereDireccion(tipoEntrega)
    const seraDelivery = requiereDireccion(nuevoTipo)

    setTipoEntrega(nuevoTipo)

    if (!seraDelivery) {
      setDireccion('')
      setCoordenadas(null)
      setCostoEnvio(0)
      setDistanciaKm(0)
      setEnvioManualState(false)
      setCostoEnvioManualInput('')
    } else {
      if (!eraDelivery) {
        // Al pasar de retiro/consumo a delivery, la casilla de envío manual jamás debe marcarse sola
        setEnvioManualState(false)
        setCostoEnvioManualInput('')
        if (costoEnvio === 0) setCostoEnvio(1500)
      } else if (costoEnvio === 0) {
        setCostoEnvio(1500)
      }
    }
  }

  // 4b. Atajo de teclado: Ctrl + Flecha Derecha para rotar Tipo de Entrega (delivery -> retiro -> consumo_local -> delivery)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'ArrowRight' || e.code === 'ArrowRight')) {
        e.preventDefault()
        setTipoEntrega((prev) => {
          let siguiente: TipoEntrega = 'delivery'
          if (prev === 'delivery') siguiente = 'retiro'
          else if (prev === 'retiro') siguiente = 'consumo_local'
          else if (prev === 'consumo_local') siguiente = 'delivery'

          const eraDelivery = requiereDireccion(prev)
          const seraDelivery = requiereDireccion(siguiente)

          if (!seraDelivery) {
            setDireccion('')
            setCoordenadas(null)
            setCostoEnvio(0)
            setDistanciaKm(0)
            setEnvioManualState(false)
            setCostoEnvioManualInput('')
          } else {
            if (!eraDelivery) {
              setEnvioManualState(false)
              setCostoEnvioManualInput('')
              setCostoEnvio(1500)
            } else if (costoEnvio === 0) {
              setCostoEnvio(1500)
            }
          }
          return siguiente
        })
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [costoEnvio])

  const cargarEjemplo = () => {
    const ejemplos = [
      {
        cliente: 'Lautaro (Delivery Grande)',
        tel: '3815559876',
        tipo: 'delivery' as TipoEntrega,
        dir: 'Av. Belgrano 1234, Centro',
        coords: { latitud: -28.468200, longitud: -65.782100 },
        pago: 'efectivo' as MetodoPago,
        obs: 'Traer cambio de 50.000, tocar timbre fuerte.',
        filas: [{ cant: 3, cat: 'promos', prod: 'promos-promo-2-lomos' }, { cant: 2, cat: 'bebidas', prod: 'bebidas-coca-cola-15l' }]
      },
      {
        cliente: 'Martina (Retiro Rápido)',
        tel: '3834112233',
        tipo: 'retiro' as TipoEntrega,
        dir: '',
        coords: null,
        pago: 'transferencia' as MetodoPago,
        obs: 'Pasa a buscar en 15 min.',
        filas: [{ cant: 1, cat: 'hamburguesas', prod: 'hamburguesas-chefsy-burger' }]
      },
      {
        cliente: 'Mesa 4',
        tel: 'Sin especificar',
        tipo: 'consumo_local' as TipoEntrega,
        dir: '',
        coords: null,
        pago: 'efectivo' as MetodoPago,
        obs: 'Sin aderezos en una de las papas.',
        filas: [{ cant: 4, cat: 'papas', prod: 'papas-fritas-cheddar' }, { cant: 4, cat: 'bebidas', prod: 'bebidas-pinta-artesanal' }]
      }
    ]

    const random = ejemplos[Math.floor(Math.random() * ejemplos.length)]

    setCliente(random.cliente)
    setTelefono(random.tel)
    setTipoEntrega(random.tipo)
    setDireccion(random.dir)
    setCoordenadas(random.coords)
    setMetodoPago(random.pago)
    setObservaciones(random.obs)

    if (productos && productos.length > 0) {
      // Intentamos matchear los productos del ejemplo con el catálogo real
      const nuevasFilas = random.filas.map(f => {
        const pReal = productos.find(p => p.id === f.prod)
        return {
          id: generarIdProducto(),
          idCategoria: f.cat,
          idProductoCatalogo: pReal ? pReal.id : (productos[0]?.id || ''),
          cantidad: f.cant,
          precio: pReal ? pReal.precio : (productos[0]?.precio || 0),
          modificadoresSeleccionadosIds: [],
        }
      })
      setFilasProductos(nuevasFilas)
    }
  }

  const cancelar = () => {
    altaPendiente.current = null
    if (onClose) {
      onClose()
    } else {
      router.push('/pedidos')
    }
  }

  const manejarEnvio = async () => {
    if (enviandoRef.current) return
    setError('')

    if (!cliente.trim()) return setError('El nombre del cliente es obligatorio.')
    if (pideDireccion && !direccion.trim()) {
      return setError('La dirección es obligatoria para delivery.')
    }

    const productosParseados = filasAProductosPedido(
      filasProductos, 
      generarIdProducto, 
      productos, 
      categorias
    )

    if (productosParseados.length === 0) {
      return setError('Agregá al menos un producto del catálogo.')
    }

    enviandoRef.current = true
    setEnviando(true)

    try {
      // ── Respaldo Infalible de Costo de Envío en Guardado Rápido ──
      let costoEnvioRespaldo = costoEnvioFinal
      let distRespaldo = distanciaKm

      if (pideDireccion && !envioManual) {
        if (cargandoEnvio && coordenadas) {
          const pendiente = distanciaPendiente.current
          try {
            const dist = await (pendiente ?? obtenerDistanciaConduccion(UBICACION_LOCAL, coordenadas))
            distRespaldo = dist
            costoEnvioRespaldo = calcularCostoEnvio(dist)
          } catch {
            costoEnvioRespaldo = costoEnvio > 0 ? costoEnvio : 1500
          }
          if (pendiente !== distanciaPendiente.current) {
            setError('Cambió la ubicación o el envío. Revisá el total antes de guardar.')
            return
          }
        } else if (costoEnvioRespaldo === 0) {
          // Si no hay coordenadas o la API no respondió aún, aplicar costo base de $1500
          costoEnvioRespaldo = 1500
        }
      }

      const totalCalculado = subtotal + (pideDireccion ? costoEnvioRespaldo : 0)

      if (metodoPago === 'mixto') {
        const sumaMixto = (Number(montoEfectivo) || 0) + (Number(montoTransferencia) || 0) + (Number(montoTarjeta) || 0)
        if (sumaMixto !== totalCalculado) {
          setError(`El pago mixto ($${sumaMixto}) no coincide con el total ($${totalCalculado}).`)
          return
        }
      }

      const ahora = new Date()

      const nuevoPedido: Pedido = {
        ...(pedidoInicial || {}),
        id: pedidoInicial?.id || '',
        cliente: cliente.trim(),
        telefono: telefono.trim() || 'Sin especificar',
        tipoEntrega,
        direccion: pideDireccion ? direccion.trim() : '',
        coordenadas: pideDireccion ? coordenadas ?? undefined : undefined,
        productos: productosParseados,
        total: totalCalculado,
        costoEnvio: pideDireccion ? (costoEnvioRespaldo > 0 ? costoEnvioRespaldo : undefined) : undefined,
        distanciaKm: distRespaldo > 0 ? Number(distRespaldo.toFixed(2)) : undefined,
        envioManual: envioManual,
        estado: pedidoInicial ? pedidoInicial.estado : 'en_cocina',
        metodoPago,
        observaciones: observaciones.trim() || undefined,
        hora: pedidoInicial?.hora || ahora.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
        fecha: pedidoInicial?.fecha || obtenerFechaNegocio(ahora),
        created_at: pedidoInicial?.created_at || ahora.toISOString(),
        cocina_at: pedidoInicial ? pedidoInicial.cocina_at : ahora.toISOString(),
        pago_confirmado: pedidoInicial?.pago_confirmado,
        montoEfectivo: metodoPago === 'mixto' && Number(montoEfectivo) > 0 ? Math.round(Number(montoEfectivo)) : undefined,
        montoTransferencia: metodoPago === 'mixto' && Number(montoTransferencia) > 0 ? Math.round(Number(montoTransferencia)) : undefined,
        montoTarjeta: metodoPago === 'mixto' && Number(montoTarjeta) > 0 ? Math.round(Number(montoTarjeta)) : undefined,
      }

      if (pedidoInicial) {
        const resultado = await editarPedido(nuevoPedido)
        if (!resultado.ok) {
          setError(
            resultado.error || 'No se pudo actualizar el pedido en el servidor. Intentá nuevamente.',
            8000
          )
          return
        }
      } else {
        // Los IDs de línea y los relojes se regeneran al pulsar Guardar.
        // Conservar el ID del alta si el operador reintenta tras un corte.
        const firma = JSON.stringify([
          nuevoPedido.cliente, nuevoPedido.telefono, tipoEntrega, nuevoPedido.direccion,
          nuevoPedido.coordenadas, nuevoPedido.observaciones, metodoPago, totalCalculado,
          nuevoPedido.costoEnvio, nuevoPedido.montoEfectivo, nuevoPedido.montoTransferencia,
          nuevoPedido.montoTarjeta, productosParseados.map(p => [p.idCatalogo, p.nombre, p.cantidad, p.precio]),
        ])
        if (altaPendiente.current?.firma !== firma) altaPendiente.current = { firma, id: generarId() }
        nuevoPedido.id = altaPendiente.current.id
        const resultado = await agregarPedido(nuevoPedido)
        if (!resultado.ok) {
          setError(
            resultado.error || 'No se pudo guardar el pedido en el servidor. Revisá los datos e intentá nuevamente.',
            8000
          )
          return
        }
        // Solo si se guardó con éxito y provenía del borrador restaurado, limpiamos el borrador
        if (limpiarBorradorTrasCrearPedido(localStorage, STORAGE_KEY_BORRADOR_PEDIDO, borradorActivoCargado)) {
          setBorradorGuardado(null)
          setBorradorActivoCargado(false)
        }
      }

      cancelar()
    } finally {
      enviandoRef.current = false
      setEnviando(false)
    }
  }

  // ── Acciones de Borrador Temporal ──────────────────────────────────────────
  const guardarBorrador = () => {
    if (pedidoInicial) return

    const tieneAlgo = 
      cliente.trim() !== '' || 
      telefono.trim() !== '' || 
      direccion.trim() !== '' || 
      observaciones.trim() !== '' || 
      filasProductos.some(f => Boolean(f.idProductoCatalogo))

    if (!tieneAlgo) {
      setError('No hay datos cargados para guardar temporalmente.')
      return
    }

    const borrador: BorradorPedido = {
      cliente: cliente.trim(),
      telefono: telefono.trim(),
      tipoEntrega,
      direccion: direccion.trim(),
      coordenadas,
      metodoPago,
      observaciones: observaciones.trim(),
      montoEfectivo,
      montoTransferencia,
      montoTarjeta,
      filasProductos,
      costoEnvio,
      distanciaKm,
      envioManual,
      costoEnvioManualInput,
      guardadoEn: Date.now()
    }

    try {
      localStorage.setItem(STORAGE_KEY_BORRADOR_PEDIDO, JSON.stringify(borrador))
      setBorradorGuardado(borrador)
    } catch (e) {
      console.error('Error al guardar borrador en localStorage', e)
    }

    // Si está en modal, cerrar para permitir atender al otro cliente de inmediato
    if (onClose) {
      onClose()
    } else {
      // En la página /nuevo-pedido, limpiar el formulario para comenzar otro pedido
      setCliente('')
      setTelefono('')
      setDireccion('')
      setCoordenadas(null)
      setObservaciones('')
      setMetodoPago('sin_especificar')
      setMontoEfectivo('')
      setMontoTransferencia('')
      setMontoTarjeta('')
      setFilasProductos([crearFilaProductoVacia()])
      setEnvioManualState(false)
      setCostoEnvioManualInput('')
      setBorradorActivoCargado(false)
      setModoClienteNuevo(false)
      setClienteSeleccionadoCRM(null)
    }
  }

  const restaurarBorrador = () => {
    if (!borradorGuardado) return

    setCliente(borradorGuardado.cliente || '')
    setTelefono(limpiarTelefonoParaFormulario(borradorGuardado.telefono))
    setTipoEntrega(borradorGuardado.tipoEntrega || 'delivery')
    setDireccion(borradorGuardado.direccion || '')
    setCoordenadas(borradorGuardado.coordenadas || null)
    setMetodoPago(borradorGuardado.metodoPago || 'sin_especificar')
    setObservaciones(borradorGuardado.observaciones || '')
    setMontoEfectivo(borradorGuardado.montoEfectivo || '')
    setMontoTransferencia(borradorGuardado.montoTransferencia || '')
    setMontoTarjeta(borradorGuardado.montoTarjeta || '')
    
    if (borradorGuardado.filasProductos && borradorGuardado.filasProductos.length > 0) {
      setFilasProductos(borradorGuardado.filasProductos)
    }

    if (borradorGuardado.envioManual !== undefined) {
      setEnvioManualState(borradorGuardado.envioManual)
      setCostoEnvioManualInput(borradorGuardado.costoEnvioManualInput || '')
    }
    if (borradorGuardado.costoEnvio !== undefined) {
      setCostoEnvio(borradorGuardado.costoEnvio)
    }
    if (borradorGuardado.distanciaKm !== undefined) {
      setDistanciaKm(borradorGuardado.distanciaKm)
    }

    setBorradorActivoCargado(true)
  }

  const descartarBorrador = () => {
    try {
      localStorage.removeItem(STORAGE_KEY_BORRADOR_PEDIDO)
    } catch {}
    setBorradorGuardado(null)
    setBorradorActivoCargado(false)
  }

  return {
    estado: {
      clienteEncontrado, clienteSeleccionadoCRM, guardandoNotaCRM,
      tipoEntrega, cliente, telefono, direccion, coordenadas,
      metodoPago, observaciones, filasProductos, error, enviando, costoEnvio, distanciaKm,
      cargandoEnvio, envioManual, costoEnvioManualInput,
      montoEfectivo, montoTransferencia, montoTarjeta,
      borradorGuardado, borradorActivoCargado,
      sugerenciasActivas, sugerenciasDetalladas, mostrarDropdownSugerencias,
      autocompletadoHabilitado, modoClienteNuevo, pareceClienteNuevo
    },
    setters: {
      setCliente, setTelefono, setDireccion, setCoordenadas, setMetodoPago,
      setObservaciones, setFilasProductos, setEnvioManual: manejarSetEnvioManual, setCostoEnvioManualInput,
      setMontoEfectivo, setMontoTransferencia, setMontoTarjeta,
      setMostrarDropdownSugerencias, cambiarClienteManual, cambiarTelefonoManual, cambiarDireccionManual
    },
    derivados: {
      subtotal, pideDireccion, costoEnvioFinal, total, indiceClientes
    },
    acciones: {
      aplicarDatosCRM, activarModoClienteNuevo, desactivarModoClienteNuevo, seleccionarSugerenciaCliente, manejarTipoEntrega, cargarEjemplo, manejarEnvio, cancelar,
      guardarBorrador, restaurarBorrador, descartarBorrador,
      limpiarClienteSeleccionadoCRM, aplicarObservacionSugerida, guardarNotasCRM
    }
  }
}
