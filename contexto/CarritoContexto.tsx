'use client'
import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode, useMemo, useRef } from 'react'
import { useClubCompra } from '@/hooks/useClubCompra'
import { ProveedorClienteAuth, usarClienteAuth } from '@/contexto/ClienteAuthContexto'
import { setCache, getCache, removeCache } from '@/lib/localCache'
import { ItemCarrito } from '@/tipos/tienda'
import { Coordenadas, Pedido } from '@/tipos'
import { ProductoCatalogo, ModificadorCatalogo } from '@/tipos/catalogo'
import { esProductoPromo, MOD_PROMO_FANTA, MOD_PROMO_SPRITE } from '@/tipos/promo'
import { usarConfiguracionTienda } from '@/contexto/ConfiguracionTiendaContexto'
import { UBICACION_LOCAL, obtenerDistanciaConduccion, calcularCostoEnvio, buscarCoordenadasPorDireccion, resolverDireccionHumana } from '@/lib/ubicacion'
import { generarId, generarSlug } from '@/lib/utils'
import { ContextoCatalogo } from '@/contexto/CatalogoContexto'
import { insertarPedidoLocal } from '@/servicios/supabase/pedidos'
import { construirPedidoConfirmado, type RecotizacionPrecioCliente } from '@/lib/confirmacion-compra'
import {
  almacenamientoSesionSeguro,
  guardarIntentoPersistido,
  huellaIntentoPedido,
  leerIntentoPersistido,
  prepararIntentoCompra,
  type AceptacionIntentoPersistida,
  limpiarIntentoPersistido,
  redondearPesos,
  subtotalLineaPedido,
  totalPedido,
} from '@/lib/pedido-compra'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import { supabase } from '@/lib/supabase'
import { guardarPedidoActivo } from '@/lib/pedidoActivo'
import { mostrarCartel, notificarAviso } from '@/lib/notificaciones'

// TTL para los datos del checkout: 30 días.
// Permite pre-rellenar el formulario en visitas posteriores pero evita mostrar
// datos muy viejos si el cliente cambió de teléfono/dirección.
const TTL_CHECKOUT_DIAS = 30 * 24  // en horas


interface ValorContextoCarrito {
  carrito: ItemCarrito[]
  cartAbierto: boolean
  setCartAbierto: (v: boolean) => void

  productoAPersonalizar: ProductoCatalogo | null
  modsSeleccionados: ModificadorCatalogo[]
  cantidadModal: number
  notaPersonalizacion: string
  setProductoAPersonalizar: (p: ProductoCatalogo | null) => void
  setModsSeleccionados: React.Dispatch<React.SetStateAction<ModificadorCatalogo[]>>
  setCantidadModal: (c: number) => void
  setNotaPersonalizacion: (n: string) => void
  abrirModalPersonalizacion: (prod: ProductoCatalogo, permitirCerrado?: boolean) => void
  alternarModificador: (mod: ModificadorCatalogo) => void
  calcularPrecioUnitarioModal: () => number
  agregarAlCarritoDesdeModal: () => void
  agregarProductoDirecto: (prod: ProductoCatalogo, cantidad?: number, maxCantidadTotal?: number) => boolean

  actualizarCantidadCarrito: (idCart: string, delta: number) => void
  eliminarDelCarrito: (idCart: string) => void

  mostrarCheckout: boolean
  setMostrarCheckout: (v: boolean) => void
  tipoEntrega: 'delivery' | 'retiro'
  setTipoEntrega: (v: 'delivery' | 'retiro') => void
  nombreCliente: string
  setNombreCliente: (v: string) => void
  telefonoCliente: string
  setTelefonoCliente: (v: string) => void
  direccionCliente: string
  setDireccionCliente: (v: string) => void
  coordenadasCliente: Coordenadas | null
  setCoordenadasCliente: (v: Coordenadas | null) => void
  metodoPago: 'efectivo' | 'tarjeta' | 'transferencia' | 'sin_especificar'
  setMetodoPago: (v: 'efectivo' | 'tarjeta' | 'transferencia' | 'sin_especificar') => void
  observaciones: string
  setObservaciones: (v: string) => void

  distanciaClienteKm: number | undefined
  costoEnvio: number

  totalProductosCarrito: number
  subtotalCarrito: number
  totalCarrito: number

  pedidoCompletado: Pedido | null
  setPedidoCompletado: (p: Pedido | null) => void
  recotizacion: RecotizacionPrecioCliente | null
  procesarCompra: (onError?: (msg: string) => void, aceptacion?: RecotizacionPrecioCliente) => Promise<void>
  cancelarRecotizacion: () => void
  turnoActivo: boolean | null
  esDomingoCerrado: boolean
  mensajeCierre: string
  procesandoCompra: boolean
}

const ContextoCarrito = createContext<ValorContextoCarrito | undefined>(undefined)

// La sesión del cliente solo se consulta en la tienda (donde existe el
// carrito). En el resto del sitio (/carta, seguimiento de pedido) no hace
// falta y evitaba una llamada a la API en cada visita.
export function ProveedorCarrito({ children }: { children: ReactNode }) {
  return (
    <ProveedorClienteAuth>
      <ProveedorCarritoInterno>{children}</ProveedorCarritoInterno>
    </ProveedorClienteAuth>
  )
}

function ProveedorCarritoInterno({ children }: { children: ReactNode }) {
  const { configuracion } = usarConfiguracionTienda()
  const promoActiva = configuracion != null && configuracion.promo_popup?.activo !== false

  const [turnoActivo, setTurnoActivo] = useState<boolean | null>(null)
  const [esDomingoCerrado, setEsDomingoCerrado] = useState(false)
  const [mensajeCierre, setMensajeCierre] = useState(
    'El local se encuentra cerrado en este momento. Horarios: Lunes a Sábados de 20:30 a 01:00 hs. Domingos cerrado.'
  )
  const [procesandoCompra, setProcesandoCompra] = useState(false)
  const [recotizacion, setRecotizacion] = useState<RecotizacionPrecioCliente | null>(null)
  const intentoCompra = useRef<{firma: string; id: string} | null>(null)
  const aceptacionPendiente = useRef<{firma: string; aceptacion: AceptacionIntentoPersistida} | null>(null)
  const compraEnCurso = useRef(false)
  const CLAVE_INTENTO_TIENDA = 'chefsy-intento-tienda'
  const persistirIntentoSinAceptacion = () => {
    const actual = intentoCompra.current
    if (!actual) return
    guardarIntentoPersistido(almacenamientoSesionSeguro(), CLAVE_INTENTO_TIENDA, {
      id: actual.id,
      huella: huellaIntentoPedido(actual.firma),
    })
  }

  useEffect(() => {
    let consultando = false
    const verificarTurno = async () => {
      if (document.hidden || !navigator.onLine || consultando) return
      consultando = true
      try {
        const res = await fetch('/api/tienda/turno', { cache: 'no-store', signal: AbortSignal.timeout(12000) })
        if (res.ok) {
          const data = await res.json()
          setTurnoActivo(data.activo)
          setEsDomingoCerrado(Boolean(data.esDomingo && !data.activo))
          if (data.mensaje) setMensajeCierre(data.mensaje)
        }
      } catch (err) {
        console.error('Error verificando turno de tienda:', err)
      } finally {
        consultando = false
      }
    }
    verificarTurno()
    const intv = setInterval(verificarTurno, 20000)

    const handleVisibility = () => {
      if (!document.hidden) verificarTurno()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('online', handleVisibility)

    return () => {
      clearInterval(intv)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('online', handleVisibility)
    }
  }, [])

  const { usuario, estaListo: authListo } = usarClienteAuth()
  const [carrito, setCarrito] = useState<ItemCarrito[]>([])
  const [cartAbierto, setCartAbierto] = useState(false)
  const carritoInicialCargadoRef = useRef<string | null>(null)

  // Cargar carrito de caché (TTL 7 días) cuando se monta o cambia el usuario
  useEffect(() => {
    if (!authListo) return
    const userId = usuario?.id || 'guest'

    if (carritoInicialCargadoRef.current !== userId) {
      carritoInicialCargadoRef.current = userId
      try {
        // getCache devuelve null si el carrito tiene más de 7 días
        const items = getCache<ItemCarrito[]>(`chefsy_carrito_${userId}`, 7 * 24)
        if (Array.isArray(items) && items.length > 0) {
          setCarrito(prev => prev.length === 0 ? items : prev)
        }
      } catch (e) {
        console.error('Error cargando carrito guardado:', e)
      }
    }
  }, [authListo, usuario?.id])

  // Guardar carrito en caché (TTL 7 días) en cada cambio
  useEffect(() => {
    if (!authListo) return
    const userId = usuario?.id || 'guest'
    if (carritoInicialCargadoRef.current === userId) {
      try {
        if (carrito.length > 0) {
          setCache(`chefsy_carrito_${userId}`, carrito)
        } else {
          removeCache(`chefsy_carrito_${userId}`)
        }
      } catch (e) {
        console.error('Error guardando carrito:', e)
      }
    }
  }, [carrito, authListo, usuario?.id])

  // Promo de bebida desactivada: sacar los regalos del carrito guardado/selección
  // (los modificadores promo tienen precioExtra 0, el precio unitario no cambia).
  useEffect(() => {
    if (!configuracion || promoActiva) return
    setModsSeleccionados((prev) =>
      prev.some((m) => m.id.startsWith('promo-regalo-'))
        ? prev.filter((m) => !m.id.startsWith('promo-regalo-'))
        : prev
    )
    setCarrito((prev) => {
      if (!prev.some((item) => item.modificadoresSeleccionados.some((m) => m.id.startsWith('promo-regalo-')))) {
        return prev
      }
      return prev.map((item) => {
        const mods = item.modificadoresSeleccionados.filter((m) => !m.id.startsWith('promo-regalo-'))
        const modsIdsStr = mods.map((m) => m.id).sort().join('-')
        return {
          ...item,
          modificadoresSeleccionados: mods,
          idCart: modsIdsStr
            ? `${item.producto.id}-${modsIdsStr}`
            : `${item.producto.id}`,
        }
      })
    })
  }, [configuracion, promoActiva])

  const [productoAPersonalizar, setProductoAPersonalizar] = useState<ProductoCatalogo | null>(null)
  const [modsSeleccionados, setModsSeleccionados] = useState<ModificadorCatalogo[]>([])
  const [cantidadModal, setCantidadModal] = useState(1)
  const [notaPersonalizacion, setNotaPersonalizacion] = useState('')

  const [mostrarCheckout, setMostrarCheckout] = useState(false)
  const [tipoEntrega, setTipoEntrega] = useState<'delivery' | 'retiro'>('retiro')
  const [nombreEscrito, setNombreCliente] = useState<string | null>(null)
  const [telefonoEscrito, setTelefonoCliente] = useState<string | null>(null)
  const [datosPrevios, cargarPrevios] = useState({nombre:'',telefono:''})
  const [direccionCliente, setDireccionCliente] = useState('')
  const [coordenadasCliente, setCoordenadasCliente] = useState<Coordenadas | null>(null)
  const [distanciaClienteKm, setDistanciaClienteKm] = useState<number | undefined>(undefined)
  const [costoEnvio, setCostoEnvio] = useState(1500)
  const [metodoPago, setMetodoPago] = useState<'efectivo' | 'tarjeta' | 'transferencia' | 'sin_especificar'>('sin_especificar')
  const [observaciones, setObservaciones] = useState('')
  
  const catalogo = useContext(ContextoCatalogo)
  const productos = catalogo?.productos || []
  const estaListoCatalogo = catalogo?.estaListoCatalogo || false
  const productoUrlProcesadoRef = useRef<string | null>(null)

  const [pedidoCompletado, setPedidoCompletado] = useState<Pedido | null>(null)

  const abrirModalPersonalizacion = useCallback((prod: ProductoCatalogo, permitirCerrado: boolean = false) => {
    if ((turnoActivo === false || esDomingoCerrado) && !permitirCerrado) {
      mostrarCartel({
        tipo: 'cerrado',
        titulo: esDomingoCerrado ? 'Domingos Cerrado' : 'Local Cerrado',
        mensaje: mensajeCierre || 'El local se encuentra cerrado en este momento. Horarios: Lunes a Sábados de 20:30 a 01:00 hs. Domingos cerrado.',
        botonTexto: 'Entendido',
      })
      return
    }
    setProductoAPersonalizar(prod)
    if (esProductoPromo(prod.id, prod.nombre, promoActiva, prod.esCombo, prod.categoriaId)) {
      setModsSeleccionados([MOD_PROMO_FANTA])
    } else {
      setModsSeleccionados([])
    }
    setCantidadModal(1)
    setNotaPersonalizacion('')
  }, [turnoActivo, esDomingoCerrado, mensajeCierre, promoActiva])

  // Detección automática de enlaces profundos (?p=... o ?producto=...)
  useEffect(() => {
    if (typeof window === 'undefined' || !estaListoCatalogo || productos.length === 0) return

    const params = new URLSearchParams(window.location.search)
    const idProdUrl = params.get('p') || params.get('producto')
    if (!idProdUrl || idProdUrl.toLowerCase().trim() === 'promo') return

    const buscado = decodeURIComponent(idProdUrl).trim().toLowerCase()
    if (!buscado || buscado.length < 2 || productoUrlProcesadoRef.current === buscado) return

    const encontrado =
      productos.find(p => p.id.toLowerCase() === buscado) ||
      productos.find(p => generarSlug(p.nombre) === buscado) ||
      productos.find(p => p.nombre.toLowerCase() === buscado) ||
      productos.find(p => p.nombre.toLowerCase().includes(buscado))

    if (encontrado) {
      productoUrlProcesadoRef.current = buscado
      // Abre el modal con el precio y datos oficiales de la base de datos
      abrirModalPersonalizacion(encontrado, true)

      // Auto-scroll hacia la tarjeta del producto si está presente en el DOM
      setTimeout(() => {
        const elemento = document.getElementById(`producto-${encontrado.id}`)
        if (elemento) {
          elemento.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
      }, 350)
    }
  }, [estaListoCatalogo, productos, abrirModalPersonalizacion])

  const alternarModificador = useCallback((mod: ModificadorCatalogo) => {
    setModsSeleccionados(prev => {
      // Si es un modificador de promo de regalo (Coca o Sprite gratis), es mutuamente excluyente
      if (mod.id.startsWith('promo-regalo-')) {
        const sinPromo = prev.filter(m => !m.id.startsWith('promo-regalo-'))
        return [...sinPromo, mod]
      }
      return prev.some(m => m.id === mod.id)
        ? prev.filter(m => m.id !== mod.id)
        : [...prev, mod]
    })
  }, [])

  const calcularPrecioUnitarioModal = useCallback((): number => {
    if (!productoAPersonalizar) return 0
    const extra = modsSeleccionados.reduce((acc, curr) => acc + curr.precioExtra, 0)
    return productoAPersonalizar.precio + extra
  }, [productoAPersonalizar, modsSeleccionados])

  const agregarAlCarritoDesdeModal = useCallback(() => {
    if (!productoAPersonalizar) return
    const aplicaPromoBebida = esProductoPromo(productoAPersonalizar.id, productoAPersonalizar.nombre, promoActiva, productoAPersonalizar.esCombo, productoAPersonalizar.categoriaId)
    let modsFinales = aplicaPromoBebida
      ? [...modsSeleccionados]
      : modsSeleccionados.filter(m => !m.id.startsWith('promo-regalo-'))
    if (aplicaPromoBebida) {
      const tienePromoBebida = modsFinales.some(m => m.id.startsWith('promo-regalo-'))
      if (!tienePromoBebida) {
        modsFinales = [MOD_PROMO_FANTA, ...modsFinales]
      }
    }
    const extra = modsFinales.reduce((acc, curr) => acc + curr.precioExtra, 0)
    const precioUnitario = productoAPersonalizar.precio + extra
    const modsIdsStr = modsFinales.map(m => m.id).sort().join('-')
    const idCart = modsIdsStr ? `${productoAPersonalizar.id}-${modsIdsStr}` : `${productoAPersonalizar.id}`

    setCarrito(prev => {
      const indexExistente = prev.findIndex(item => item.idCart === idCart)
      if (indexExistente > -1) {
        const nuevoCarrito = [...prev]
        nuevoCarrito[indexExistente].cantidad += cantidadModal
        return nuevoCarrito
      } else {
        return [...prev, {
          idCart,
          producto: productoAPersonalizar,
          cantidad: cantidadModal,
          modificadoresSeleccionados: modsFinales,
          precioUnitario,
          notaPersonalizacion: notaPersonalizacion.trim() || undefined,
        }]
      }
    })
    setProductoAPersonalizar(null)
  }, [productoAPersonalizar, cantidadModal, modsSeleccionados, notaPersonalizacion, calcularPrecioUnitarioModal, promoActiva])

  const agregarProductoDirecto = useCallback((
    prod: ProductoCatalogo,
    cantidad: number = 1,
    maxCantidadTotal?: number
  ): boolean => {
    if (turnoActivo === false || esDomingoCerrado) {
      mostrarCartel({
        tipo: 'cerrado',
        titulo: esDomingoCerrado ? 'Domingos Cerrado' : 'Local Cerrado',
        mensaje: mensajeCierre || 'El local se encuentra cerrado en este momento. Horarios: Lunes a Sábados de 20:30 a 01:00 hs. Domingos cerrado.',
        botonTexto: 'Entendido',
      })
      return false
    }

    const cantSegura = Math.max(1, Math.floor(cantidad))
    const existente = carrito.find((item) => item.idCart === prod.id)
    const cantidadActual = existente?.cantidad || 0

    if (typeof maxCantidadTotal === 'number' && cantidadActual + cantSegura > maxCantidadTotal) {
      notificarAviso(
        cantidadActual >= maxCantidadTotal
          ? `Ya tenés el máximo permitido (${maxCantidadTotal}) de esta promo en tu carrito.`
          : `Solo podés sumar ${maxCantidadTotal - cantidadActual} más de esta promo en este pedido.`
      )
      return false
    }

    setCarrito((prev) => {
      const idx = prev.findIndex((item) => item.idCart === prod.id)
      if (idx > -1) {
        const copia = [...prev]
        copia[idx] = { ...copia[idx], cantidad: copia[idx].cantidad + cantSegura }
        return copia
      }
      return [
        ...prev,
        {
          idCart: prod.id,
          producto: prod,
          cantidad: cantSegura,
          modificadoresSeleccionados: [],
          precioUnitario: prod.precio,
        },
      ]
    })

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('chefsy:cart-pop'))
    }
    return true
  }, [carrito, turnoActivo, esDomingoCerrado, mensajeCierre])

  const actualizarCantidadCarrito = useCallback((idCart: string, delta: number) => {
    setCarrito(prev => 
      prev.map(item => {
        if (item.idCart === idCart) {
          const nuevaCantidad = item.cantidad + delta
          return nuevaCantidad > 0 ? { ...item, cantidad: nuevaCantidad } : item
        }
        return item
      }).filter(item => item.cantidad > 0)
    )
  }, [])

  const eliminarDelCarrito = useCallback((idCart: string) => {
    setCarrito(prev => prev.filter(item => item.idCart !== idCart))
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    if (tipoEntrega === 'delivery' && coordenadasCliente) {
      obtenerDistanciaConduccion(UBICACION_LOCAL, coordenadasCliente, controller.signal).then(dist => {
        setDistanciaClienteKm(Number(dist.toFixed(2)))
        setCostoEnvio(calcularCostoEnvio(dist))
      }).catch(err => {
        if (err.name !== 'AbortError') console.error(err)
      })
    } else if (tipoEntrega === 'delivery') {
      setDistanciaClienteKm(undefined)
      setCostoEnvio(1500) // Tarifa base mínima de seguridad contra envíos a $0
    } else {
      setDistanciaClienteKm(undefined)
      setCostoEnvio(0)
    }
    return () => controller.abort()
  }, [coordenadasCliente, tipoEntrega])

  const totalProductosCarrito = carrito.reduce((acc, curr) => acc + curr.cantidad, 0)
  const subtotalCarrito = redondearPesos(carrito.reduce((acc, curr) => acc + subtotalLineaPedido(curr.precioUnitario, curr.cantidad), 0))
  const totalCarrito = totalPedido(subtotalCarrito, tipoEntrega === 'delivery' ? costoEnvio : 0)

  useEffect(() => {
    // getCache devuelve null si la clave no existe o superó los 30 días
    const n = getCache<string>('chefsy_nombre', TTL_CHECKOUT_DIAS)
    const t = getCache<string>('chefsy_telefono', TTL_CHECKOUT_DIAS)
    const d = getCache<string>('chefsy_direccion', TTL_CHECKOUT_DIAS)
    cargarPrevios({nombre:n||'', telefono:t||''})
    if (d) setDireccionCliente(d)
  }, [])

  const { resumen: resumenClub } = useClubCompra(cartAbierto || mostrarCheckout)
  const socio = resumenClub?.cuenta
  const nombreCliente = nombreEscrito ?? socio?.nombre ?? datosPrevios.nombre
  const telefonoCliente = telefonoEscrito ?? socio?.telefono ?? datosPrevios.telefono

  useEffect(() => {
    setRecotizacion(null)
    aceptacionPendiente.current = null
    if (carrito.length === 0 && intentoCompra.current && !compraEnCurso.current) {
      intentoCompra.current = null
      limpiarIntentoPersistido(almacenamientoSesionSeguro(), CLAVE_INTENTO_TIENDA)
    }
  }, [carrito, tipoEntrega, nombreCliente, telefonoCliente, direccionCliente, metodoPago, observaciones, costoEnvio])

  const cancelarRecotizacion = useCallback(() => {
    setRecotizacion(null)
    aceptacionPendiente.current = null
    persistirIntentoSinAceptacion()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const procesarCompra = useCallback(async (onError?: (msg: string) => void, aceptacionSolicitada?: RecotizacionPrecioCliente) => {
    if (procesandoCompra || compraEnCurso.current) return
    if (carrito.length === 0) {
      if (onError) onError('Tu carrito está vacío.')
      else notificarAviso('Tu carrito está vacío.')
      return
    }
    if (!nombreCliente.trim()) {
      if (onError) onError('¡Por favor ingresá tu nombre!')
      else notificarAviso('Por favor ingresá tu nombre.')
      return
    }
    if (telefonoCliente.replace(/\D/g, '').length < 8) {
      if (onError) onError('¡Ingresá un número de teléfono válido!')
      else notificarAviso('Por favor ingresá un número de teléfono válido (al menos 8 dígitos).')
      return
    }
    if (tipoEntrega === 'delivery' && !direccionCliente.trim()) {
      if (onError) onError('¡Ingresá tu dirección para la entrega!')
      else notificarAviso('Por favor ingresá la dirección para la entrega del delivery.')
      return
    }
    if (metodoPago === 'sin_especificar') {
      if (onError) onError('¡Elegí un método de pago!')
      else notificarAviso('Por favor seleccioná un método de pago antes de confirmar el pedido.')
      return
    }

    compraEnCurso.current = true
    setProcesandoCompra(true)
    try {
      let coordsFinal = coordenadasCliente
      let distFinal = distanciaClienteKm
      let costoFinal = costoEnvio

      // Capa 2: Geocodificación silenciosa de respaldo si aún no hay coordenadas
      if (tipoEntrega === 'delivery' && !coordsFinal && direccionCliente.trim()) {
        try {
          const resCoords = await buscarCoordenadasPorDireccion(direccionCliente)
          if (resCoords) {
            coordsFinal = resCoords
            setCoordenadasCliente(resCoords)
            const dist = await obtenerDistanciaConduccion(UBICACION_LOCAL, resCoords)
            distFinal = Number(dist.toFixed(2))
            costoFinal = calcularCostoEnvio(dist)
            setDistanciaClienteKm(distFinal)
            setCostoEnvio(costoFinal)
          }
        } catch (e) {
          console.error('Fallback geocoding procesarCompra:', e)
        }
      }

      // Modo Estricto: Si tras el fallback aún no hay coordenadas en delivery, bloquear la compra
      if (tipoEntrega === 'delivery' && !coordsFinal) {
        setProcesandoCompra(false)
        if (onError) onError('Es obligatorio confirmar la ubicación en el mapa para calcular el costo de envío exacto.')
        else notificarAviso('Por favor confirmá tu ubicación en el mapa para calcular el envío exacto.')
        return
      }

    // Obtener sesión actual (cliente logueado) con timeout de 5s
    // La cuenta propia (cookie HttpOnly) ya está resuelta en el contexto; la
    // de Google trae access token de Supabase. El servidor valida cualquiera
    // de las dos y nunca confía en un id mandado desde el navegador.
    let clienteId: string | undefined = usuario?.id
    let accessToken: string | undefined
    try {
      const sessionResult = await Promise.race([
        supabase.auth.getSession(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000))
      ])
      const sesionSupabase = sessionResult.data?.session
      if (sesionSupabase?.user?.id) {
        clienteId = sesionSupabase.user.id
        accessToken = sesionSupabase.access_token
      }
    } catch {
      // Sin sesión o timeout — continuar como invitado
      clienteId = undefined
      accessToken = undefined
    }

    const costoEnvioGarantizado = tipoEntrega === 'delivery' ? Math.max(redondearPesos(costoFinal || 1500), 1500) : 0

    let direccionFinal = tipoEntrega === 'delivery' ? direccionCliente.trim() : 'Retiro por el local'
    if (tipoEntrega === 'delivery') {
      try {
        direccionFinal = await resolverDireccionHumana(direccionFinal, coordsFinal)
      } catch (_) {}
    }

    // Conservar la clave ante un corte después de guardar. Excluir tokens y horas de cada intento.
    const firma = JSON.stringify([carrito, nombreCliente.trim(), telefonoCliente.trim(), tipoEntrega,
      direccionCliente.trim(), coordsFinal, metodoPago, observaciones.trim(), subtotalCarrito, costoEnvioGarantizado])
    if (aceptacionSolicitada && intentoCompra.current?.firma !== firma) {
      cancelarRecotizacion()
      const aviso = 'Cambió el pedido. Revisá el resumen y volvé a confirmar.'
      if (onError) onError(aviso)
      else notificarAviso(aviso)
      return
    }
    const almacenamientoIntento = almacenamientoSesionSeguro()
    const intentoPersistido = leerIntentoPersistido(almacenamientoIntento, CLAVE_INTENTO_TIENDA)
    const pendiente = prepararIntentoCompra(
      intentoPersistido, firma, generarId, intentoCompra.current,
      aceptacionSolicitada ?? (aceptacionPendiente.current?.firma === firma ? aceptacionPendiente.current.aceptacion : null)
    )
    intentoCompra.current = { firma, id: pendiente.id }
    guardarIntentoPersistido(almacenamientoIntento, CLAVE_INTENTO_TIENDA, pendiente)
    const aceptacion = pendiente.aceptacion
    aceptacionPendiente.current = aceptacion ? { firma, aceptacion } : null
    // La geocodificación puede haber cambiado el envío después del clic.
    // Comparar la tarifa del servidor con lo que mostraba el botón al confirmar.
    const envioEnviado = aceptacion?.costoEnvio ?? (tipoEntrega === 'delivery' ? redondearPesos(costoEnvio) : 0)
    const totalEnviado = aceptacion?.total ?? totalCarrito
    const nuevoPedido: Pedido & { cliente_id?: string; access_token?: string; puntos_gastados?: number; puntos_ganados?: number } = {
      id: intentoCompra.current.id,
      cliente: nombreCliente.trim(),
      telefono: telefonoCliente.trim(),
      tipoEntrega,
      direccion: direccionFinal,
      productos: carrito.map(item => {
        let nombreFormateado = item.producto.nombre
        const anexos = []
        const modsCompra = promoActiva
          ? item.modificadoresSeleccionados
          : item.modificadoresSeleccionados.filter(m => !m.id.startsWith('promo-regalo-'))
        if (modsCompra.length > 0) {
          anexos.push(modsCompra.map(m => m.nombre).join(', '))
        }
        if (item.notaPersonalizacion) {
          anexos.push(`"${item.notaPersonalizacion}"`)
        }
        if (anexos.length > 0) {
          nombreFormateado += ` (+ ${anexos.join(' | ')})`
        }
        return {
          id: `${item.producto.id}-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
          nombre: nombreFormateado,
          cantidad: item.cantidad,
          precio: item.precioUnitario,
          idCatalogo: item.producto.id,
          categoriaId: item.producto.categoriaId,
          modificadoresSeleccionadosIds: modsCompra.map(m => m.id),
        }
      }),
      total: totalEnviado,
      costoEnvio: envioEnviado,
      distanciaKm: distFinal,
      coordenadas: coordsFinal || undefined,
      estado: 'nuevo',
      metodoPago,
      observaciones: observaciones.trim() || undefined,
      hora: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
      fecha: obtenerFechaNegocio(new Date()),
      created_at: new Date().toISOString(),
      cliente_id: clienteId, // Se asigna si el cliente está logueado
      access_token: accessToken, // El servidor valida el saldo con este token
      puntos_ganados: 0
    }

    try {
      const resTurno = await fetch('/api/tienda/turno', { cache: 'no-store' })
      if (resTurno.ok) {
        const dataTurno = await resTurno.json()
        if (!dataTurno.activo) {
          setTurnoActivo(false)
          mostrarCartel({
            tipo: 'cerrado',
            titulo: dataTurno.esDomingo ? 'Domingos Cerrado' : 'Local Cerrado',
            mensaje: dataTurno.mensaje || mensajeCierre || 'El local se encuentra cerrado en este momento. Horarios: Lunes a Sábados de 20:30 a 01:00 hs. Domingos cerrado.',
            botonTexto: 'Entendido',
          })
          return
        }
      }
    } catch (e) {
      console.warn('Advertencia verificando turno en compra (se delega validación definitiva al backend):', e)
      // No abortamos la orden: la API /api/tienda/pedido valida el turno en tiempo real contra la base de datos
    }

    try {
      const comprobante = await insertarPedidoLocal({
        ...nuevoPedido,
        archivado: false,
        ...(aceptacion ? { aceptacionPrecio: { token: aceptacion.token, total: aceptacion.total } } : {}),
      })
      intentoCompra.current = null
      aceptacionPendiente.current = null
      limpiarIntentoPersistido(almacenamientoSesionSeguro(), CLAVE_INTENTO_TIENDA)
      setRecotizacion(null)
      const pedidoFinal = construirPedidoConfirmado(nuevoPedido, comprobante)
      if (!socio) {
        setCache('chefsy_nombre', nombreCliente.trim())
        setCache('chefsy_telefono', telefonoCliente.trim())
      }
      if (tipoEntrega === 'delivery') {
        setCache('chefsy_direccion', direccionCliente.trim())
      }
      // TTL 24h: solo necesario para mostrar el botón de rastreo inmediatamente post-compra
      setCache('chefsy_ultimo_pedido_id', pedidoFinal.id)
      // Guardar pedido activo completo para el botón flotante
      guardarPedidoActivo({
        id: pedidoFinal.id,
        clienteNombre: pedidoFinal.cliente,
        tipoEntrega,
        estado: 'nuevo',
      })

      setPedidoCompletado(pedidoFinal)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('chefsy:promo-flash-actualizada'))
      }
      setCarrito([])
      setMostrarCheckout(false)
      setCartAbierto(false)
      setTipoEntrega('retiro')
    } catch (err: any) {
      if (err?.codigo === 'RECOTIZACION' && err.recotizacion) {
        aceptacionPendiente.current = null
        guardarIntentoPersistido(almacenamientoSesionSeguro(), CLAVE_INTENTO_TIENDA, {
          id: intentoCompra.current?.id ?? '',
          huella: pendiente.huella,
        })
        setRecotizacion(err.recotizacion as RecotizacionPrecioCliente)
        return
      }
      console.error('Error enviando pedido', err)
      const mensajeError = err?.message || 'Hubo un error al procesar tu pedido. Por favor intentá de nuevo o contactanos por WhatsApp.'
      if (typeof window !== 'undefined' && mensajeError.toLowerCase().includes('burger cheese')) {
        window.dispatchEvent(new CustomEvent('chefsy:promo-flash-actualizada'))
      }
      const esCerrado = mensajeError.toLowerCase().includes('cerrado') || mensajeError.toLowerCase().includes('domingo')
      mostrarCartel({
        tipo: esCerrado ? 'cerrado' : 'error',
        titulo: esCerrado ? 'Local Cerrado' : 'No pudimos procesar tu pedido',
        mensaje: mensajeError,
        botonTexto: 'Entendido',
      })
      return
    }
    } finally {
      compraEnCurso.current = false
      setProcesandoCompra(false)
    }
  }, [cancelarRecotizacion, socio, procesandoCompra, nombreCliente, telefonoCliente, tipoEntrega, direccionCliente, carrito, subtotalCarrito, totalCarrito, costoEnvio, metodoPago, observaciones, distanciaClienteKm, coordenadasCliente])

  // Memorizado: sin esto el objeto de valor se crea en cada render y React
  // redibuja a todos los consumidores del carrito aunque no haya cambiado
  // nada. Todas las piezas del objeto son estables (useState, setters
  // identicos, y useCallback) así que el objeto solo se rehace cuando algo
  // real cambia: abrir el carrito, cambiar cantidades, etc.
  const valor = useMemo(
    () => ({
      carrito, cartAbierto, setCartAbierto,
      productoAPersonalizar, modsSeleccionados, cantidadModal, notaPersonalizacion,
      setProductoAPersonalizar, setModsSeleccionados, setCantidadModal, setNotaPersonalizacion,
      abrirModalPersonalizacion, alternarModificador, calcularPrecioUnitarioModal, agregarAlCarritoDesdeModal,
      agregarProductoDirecto,
      actualizarCantidadCarrito, eliminarDelCarrito,
      mostrarCheckout, setMostrarCheckout,
      tipoEntrega, setTipoEntrega,
      nombreCliente, setNombreCliente,
      telefonoCliente, setTelefonoCliente,
      direccionCliente, setDireccionCliente,
      coordenadasCliente, setCoordenadasCliente,
      metodoPago, setMetodoPago,
      observaciones, setObservaciones,
      distanciaClienteKm, costoEnvio,
      totalProductosCarrito, subtotalCarrito, totalCarrito,
      pedidoCompletado, setPedidoCompletado,
      recotizacion,
      procesarCompra, cancelarRecotizacion, turnoActivo, esDomingoCerrado, mensajeCierre, procesandoCompra
    }),
    [
      carrito, cartAbierto,
      productoAPersonalizar, modsSeleccionados, cantidadModal, notaPersonalizacion,
      abrirModalPersonalizacion, alternarModificador, calcularPrecioUnitarioModal, agregarAlCarritoDesdeModal,
      agregarProductoDirecto,
      actualizarCantidadCarrito, eliminarDelCarrito,
      mostrarCheckout,
      tipoEntrega,
      nombreCliente,
      telefonoCliente,
      direccionCliente,
      coordenadasCliente,
      metodoPago,
      observaciones,
      distanciaClienteKm, costoEnvio,
      totalProductosCarrito, subtotalCarrito, totalCarrito,
      pedidoCompletado,
      recotizacion,
      procesarCompra, cancelarRecotizacion, turnoActivo, esDomingoCerrado, mensajeCierre, procesandoCompra
    ]
  )

  return (
    <ContextoCarrito.Provider value={valor}>
      {children}
    </ContextoCarrito.Provider>
  )
}

export function usarCarrito() {
  const context = useContext(ContextoCarrito)
  if (!context) throw new Error('usarCarrito debe usarse dentro de un ProveedorCarrito')
  return context
}
