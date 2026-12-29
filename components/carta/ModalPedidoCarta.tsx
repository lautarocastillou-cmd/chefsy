'use client'

import RespaldoWhatsApp from '@/components/tienda/RespaldoWhatsApp'
import { esRespuestaRecotizacion, idPedidoCarta, validarComprobantePedido, type RecotizacionPrecioCliente } from '@/lib/confirmacion-compra'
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

import React, { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Check,
  Loader2,
  MapPin,
  Minus,
  Plus,
  Store,
  Trash2,
  Truck,
  X,
} from 'lucide-react'
import { getCache, setCache } from '@/lib/localCache'
import { useClubCompra } from '@/hooks/useClubCompra'
import { telefonoSocio } from '@/lib/puntos-pin'
import { borradorCarta, elegirEnCarta, estimarCompra, extrasParaPedido, type SeleccionExtra } from '@/lib/club-carta'
import { tienePromociones, totalBaseChefsitos } from '@/lib/puntos-combos'
import ClubEnPedido from './ClubEnPedido'
import {
  construirEnlaceWhatsAppPedido,
  construirMensajePedidoWhatsApp,
} from '@/lib/whatsapp-pedido'
import { obtenerFechaNegocio } from '@/lib/tiempo'
import dynamic from 'next/dynamic'

const SelectorUbicacionCarta = dynamic(
  () => import('@/components/carta/SelectorUbicacionCarta'),
  { ssr: false }
)
import {
  UBICACION_LOCAL,
  buscarDireccionPorCoordenadas,
  calcularCostoEnvio,
  calcularDistanciaKm,
  crearEnlaceGoogleMaps,
  obtenerUbicacionActual,
  type Coordenadas,
} from '@/lib/ubicacion'

export interface ItemBandejaCartaPublica {
  clave: string
  hojaId: string
  zonaId: string
  nombreZona: string
  variante?: string
  productoId?: string
  nombre: string
  cantidad: number
  precio?: number
  imagenUrl?: string
  descripcion?: string
  recargoPrecio?: number
  esCombo?: boolean
}

interface Props {
  abierto: boolean
  onCerrar: () => void
  bandeja: ItemBandejaCartaPublica[]
  notaPedido: string
  onCambiarNota: (nota: string) => void
  onActualizarCantidad: (clave: string, delta: number) => void
  onVaciar: () => void
  whatsappTelefono: string
  whatsappMensajeBase: string
  localAbierto: boolean
  onRegistrarEventoEnvio: (items: ItemBandejaCartaPublica[]) => void
}

function formatearPrecio(valor: number): string {
  return '$' + Math.round(valor).toLocaleString('es-AR')
}

// Encabezado del resumen según lo que hay en la bandeja: nombra los platos
// elegidos y varía la etiqueta según la cantidad, en vez de un texto fijo.
function encabezadoBandejaCarta(
  bandeja: ItemBandejaCartaPublica[],
  totalItems: number
): { etiqueta: string; titulo: string } {
  if (totalItems === 0 || bandeja.length === 0) {
    return { etiqueta: 'Tu bandeja', titulo: 'Todavía no elegiste nada' }
  }
  const nombres = bandeja.map((item) => item.nombre.trim()).filter(Boolean)
  const distintos = nombres.length
  const primero = nombres[0] || 'Tu plato'
  let titulo: string
  if (distintos === 1) {
    titulo = totalItems === 1 ? primero : `${totalItems} × ${primero}`
  } else if (distintos === 2) {
    titulo = `${nombres[0]} + ${nombres[1]}`
  } else {
    titulo = `${nombres[0]}, ${nombres[1]} y ${distintos - 2} más`
  }
  let etiqueta: string
  if (totalItems === 1) etiqueta = 'Ya tenés tu plato'
  else if (totalItems === 2) etiqueta = distintos === 1 ? 'Sale de nuevo' : 'Para compartir'
  else if (totalItems <= 4) etiqueta = 'Va tomando forma'
  else if (totalItems <= 7) etiqueta = 'Pedido para varios'
  else etiqueta = 'Banquete en camino'
  return { etiqueta, titulo }
}

export default function ModalPedidoCarta({
  abierto,
  onCerrar,
  bandeja,
  notaPedido,
  onCambiarNota,
  onActualizarCantidad,
  onVaciar,
  whatsappTelefono,
  whatsappMensajeBase,
  localAbierto,
  onRegistrarEventoEnvio,
}: Props) {
  const [paso, setPaso] = useState<'resumen' | 'datos' | 'listo'>('resumen')
  const [turnoAbiertoVivo, setTurnoAbiertoVivo] = useState<boolean>(localAbierto)
  const [cartaHabilitadaViva, setCartaHabilitadaViva] = useState<boolean>(true)
  const [mensajeTurnoCerrado, setMensajeTurnoCerrado] = useState<string>(
    'El local se encuentra cerrado en este momento. Horarios: Lunes a Sábados de 20:30 a 01:00 hs.'
  )
  const [nombre, setNombre] = useState('')
  const [telefono, setTelefono] = useState('')
  const [tipoEntrega, setTipoEntrega] = useState<'retiro' | 'delivery'>('retiro')
  const [selectorUbicacionAbierto, setSelectorUbicacionAbierto] = useState(false)
  const [metodoPago, setMetodoPago] = useState<'efectivo' | 'tarjeta' | 'transferencia'>('efectivo')
  const [coordenadas, setCoordenadas] = useState<Coordenadas | null>(null)
  const [distanciaKm, setDistanciaKm] = useState<number>(0)
  const [direccionDetectada, setDireccionDetectada] = useState('')
  const [direccionManual, setDireccionManual] = useState('')
  const [referenciaEntrega, setReferenciaEntrega] = useState('')
  const [detectandoUbicacion, setDetectandoUbicacion] = useState(false)
  const [errorUbicacion, setErrorUbicacion] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null)
  const [recotizacion, setRecotizacion] = useState<RecotizacionPrecioCliente | null>(null)
  const [pinClub, setPinClub] = useState('')
  const [alta, cambiarAlta] = useState(false)
  const [seleccion, elegir] = useState<SeleccionExtra | null>(null)
  const [sugerido, sugerir] = useState('')
  const [editoNombre, editarNombre] = useState(false)
  const CLAVE_INTENTO_CARTA = 'chefsy-intento-carta'
  const intento = React.useRef<{id:string; firma:string} | null>(null)
  const aceptacionPendiente = React.useRef<{firma:string; aceptacion: AceptacionIntentoPersistida} | null>(null)
  const [hayIntento, setHayIntento] = useState(false)
  useEffect(() => {
    if (abierto) setHayIntento(Boolean(intento.current || leerIntentoPersistido(almacenamientoSesionSeguro(), CLAVE_INTENTO_CARTA)))
  }, [abierto])
  const envioEnCurso = React.useRef(false)
  const persistirIntentoCartaSinAceptacion = () => {
    const actual = intento.current
    if (!actual) return
    guardarIntentoPersistido(almacenamientoSesionSeguro(), CLAVE_INTENTO_CARTA, {
      id: actual.id,
      huella: huellaIntentoPedido(actual.firma),
    })
  }
  const { resumen:club, error:errorClub, recargar } = useClubCompra(abierto && paso!=='listo',true)
  const socio = club?.cuenta ?? null
  const registro = alta && !socio
  const nombreVisible = !editoNombre && socio?.nombre ? socio.nombre : nombre
  const telefonoVisible = socio ? socio.telefono : telefono
  const [resultadoFinal, setResultadoFinal] = useState<{
    pedidoId: string | null
    registradoEnPanel: boolean
    aviso?: string
    registro?:boolean
    sinEnlace?:boolean
    whatsappUrl: string
  } | null>(null)

  // Verificar estado del turno en tiempo real cada vez que se abre el modal
  useEffect(() => {
    if (!abierto) return
    let cancelado = false
    setTurnoAbiertoVivo(localAbierto)
    void fetch('/api/tienda/turno', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelado || !data) return
        setCartaHabilitadaViva(data.cartaHabilitada !== false)
        setTurnoAbiertoVivo(Boolean(data.activo) && data.cartaHabilitada !== false)
        if (typeof data.mensaje === 'string' && data.mensaje.trim()) {
          setMensajeTurnoCerrado(data.mensaje.trim())
        }
      })
      .catch(() => undefined)
    return () => {
      cancelado = true
    }
  }, [abierto, localAbierto])

  // Precargar datos guardados de compras anteriores (mismo caché que /tienda)
  useEffect(() => {
    if (!abierto) return
    const pagoGuardado = getCache<string>('chefsy_metodopago')
    if (pagoGuardado === 'tarjeta' || pagoGuardado === 'transferencia' || pagoGuardado === 'efectivo') {
      setMetodoPago(pagoGuardado)
    }
    const nombreGuardado = getCache<string>('chefsy_nombre')
    const telGuardado = getCache<string>('chefsy_telefono')
    const dirGuardada = getCache<string>('chefsy_direccion')
    if (nombreGuardado) setNombre(prev=>prev || nombreGuardado)
    if (telGuardado) setTelefono(prev=>prev || telGuardado)
    if (dirGuardada) setDireccionManual(prev=>prev || dirGuardada)
  }, [abierto])

  // Si se cierra el modal, volver al paso resumen para la próxima apertura
  useEffect(() => {
    if (!abierto) {
      setPaso('resumen')
      setErrorEnvio(null)
      setErrorUbicacion(null)
      setResultadoFinal(null)
      setRecotizacion(null)
      aceptacionPendiente.current = null
    }
  }, [abierto])

  const totalItems = useMemo(
    () => bandeja.reduce((acc, item) => acc + item.cantidad, 0),
    [bandeja]
  )

  const resumenPrecios = useMemo(() => {
    let subtotal = 0
    let sinPrecio = 0
    for (const item of bandeja) {
      if (typeof item.precio === 'number' && item.precio > 0) {
        subtotal += subtotalLineaPedido(item.precio, item.cantidad)
      } else {
        sinPrecio += item.cantidad
      }
    }
    return { subtotal: redondearPesos(subtotal), sinPrecio }
  }, [bandeja])

  const encabezadoBandeja = useMemo(
    () => encabezadoBandejaCarta(bandeja, totalItems),
    [bandeja, totalItems]
  )

  const costoEnvio = useMemo(() => {
    if (tipoEntrega !== 'delivery' || !coordenadas || distanciaKm <= 0) return 0
    return Math.max(redondearPesos(calcularCostoEnvio(distanciaKm)), 1500)
  }, [tipoEntrega, coordenadas, distanciaKm])

  const totalActual = totalPedido(resumenPrecios.subtotal, costoEnvio)
  // Los combos/promos se cobran, pero no suman Chefsitos.
  const totalChefsitos = totalBaseChefsitos(bandeja, costoEnvio)
  const hayPromociones = tienePromociones(bandeja)
  const opciones = useMemo(()=>extrasParaPedido(socio,club?.premios ?? [],bandeja,totalActual),[socio,club,bandeja,totalActual])
  const extra = opciones.find(p=>p.habilitado && p.id===seleccion?.id && seleccion.telefono===socio?.telefono &&
    seleccion.puntos===p.precioPuntos && p.platos.some(i=>i.clave===seleccion.clave))
  const quitar = () => {
    elegir(null); sugerir(''); cambiarAlta(false); intento.current=null
    setRecotizacion(null); setPinClub(''); aceptacionPendiente.current=null
    setHayIntento(false)
    limpiarIntentoPersistido(almacenamientoSesionSeguro(), CLAVE_INTENTO_CARTA)
    try { sessionStorage.removeItem(elegirEnCarta); sessionStorage.removeItem(borradorCarta) } catch { /* sin almacenamiento */ }
    onVaciar()
  }
  useEffect(()=>{
    if (!abierto || !socio || !club?.premios.length) return
    try {
      const guardado = JSON.parse(sessionStorage.getItem(elegirEnCarta) || 'null')
      if (!guardado || guardado.telefono!==socio.telefono || guardado.vence<=Date.now()) return
      const inicio = setTimeout(()=>{
        sugerir(guardado.id)
        const p = opciones.find(o=>o.id===guardado.id && o.habilitado)
        if (p) {
          elegir({id:p.id,clave:p.platos[0].clave,puntos:p.precioPuntos,telefono:socio.telefono})
          try { sessionStorage.removeItem(elegirEnCarta) } catch { /* sin almacenamiento */ }
        }
      },0)
      return ()=>clearTimeout(inicio)
    } catch { /* el extra también puede elegirse acá */ }
  },[abierto,socio,club,opciones])
  const detectarMiUbicacion = async () => {
    setDetectandoUbicacion(true)
    setErrorUbicacion(null)
    try {
      const coords = await obtenerUbicacionActual()
      const dist = Math.round(calcularDistanciaKm(UBICACION_LOCAL, coords) * 1.25 * 100) / 100
      setCoordenadas(coords)
      setDistanciaKm(dist)
      const dirHumana = await buscarDireccionPorCoordenadas(coords).catch(() => '')
      setDireccionDetectada(dirHumana || `${coords.latitud.toFixed(5)}, ${coords.longitud.toFixed(5)}`)
    } catch (err: any) {
      setErrorUbicacion(
        err?.message || 'No pudimos obtener tu GPS. Podés escribir tu dirección abajo.'
      )
    } finally {
      setDetectandoUbicacion(false)
    }
  }

  const construirYEnviar = async (aceptacionSolicitada: RecotizacionPrecioCliente | null) => {
    if (enviando || envioEnCurso.current || bandeja.length === 0 || (!club && !errorClub)) return

    const nombreLimpio = nombreVisible.trim()
    const telefonoLimpio = telefonoVisible.trim()
    const numero = telefonoSocio(telefonoLimpio)
    if ((registro || socio) && !numero) {
      setErrorEnvio('Para sumar Chefsitos usá tu WhatsApp con código de área, sin 0 ni 15.')
      return
    }
    if (socio && numero!==socio.telefono) {
      setErrorEnvio('Usá el WhatsApp de tu cuenta para sumar y canjear Chefsitos.')
      return
    }
    if (seleccion && !extra) {
      setErrorEnvio('Volvé al resumen para revisar el extra antes de confirmar.')
      return
    }
    const pin = pinClub.trim()
    if (extra && !/^[0-9]{4}$/.test(pin)) {
      setErrorEnvio('Ingresá tu PIN de 4 dígitos para confirmar el extra.')
      return
    }
    if (!turnoAbiertoVivo && !hayIntento) {
      setErrorEnvio(
        !cartaHabilitadaViva
          ? 'Los pedidos desde la carta están pausados en este momento. Pedilos por WhatsApp o en el local.'
          : mensajeTurnoCerrado
      )
      return
    }
    if (nombreLimpio.length < 2) {
      setErrorEnvio('Ingresá tu nombre.')
      return
    }
    if (telefonoLimpio.replace(/\D/g, '').length < 6) {
      setErrorEnvio('Ingresá un número de WhatsApp válido.')
      return
    }

    if (tipoEntrega === 'delivery' && !coordenadas) {
      setErrorEnvio(
        'Para envíos a domicilio tocá "Detectar mi ubicación" para calcular el envío y registrar tu pedido.'
      )
      return
    }

    const direccionBase = coordenadas
      ? direccionDetectada.trim()
      : direccionManual.trim()
    const refLimpia = referenciaEntrega.trim()
    const direccionCompleta =
      tipoEntrega === 'delivery'
        ? [direccionBase, refLimpia].filter(Boolean).join(' · ')
        : 'Retiro por el local'

    setErrorEnvio(null)

    // Recordar datos para el próximo pedido
    if (!socio) {
      setCache('chefsy_nombre', nombreLimpio)
      setCache('chefsy_telefono', telefonoLimpio)
    }
    setCache('chefsy_metodopago', metodoPago)
    if (tipoEntrega === 'delivery' && direccionBase) {
      setCache('chefsy_direccion', direccionBase)
    }

    const itemsSnapshot = [...bandeja]
    const subtotalSnapshot = resumenPrecios.subtotal
    const envioSnapshot = costoEnvio

    const firma = JSON.stringify([itemsSnapshot,nombreLimpio,telefonoLimpio,tipoEntrega,direccionCompleta,coordenadas,metodoPago,notaPedido,envioSnapshot,seleccion,registro])
    const almacenamientoIntento = almacenamientoSesionSeguro()
    const intentoPersistido = leerIntentoPersistido(almacenamientoIntento, CLAVE_INTENTO_CARTA)
    const mismoIntento = intento.current?.firma === firma || intentoPersistido?.huella === huellaIntentoPedido(firma)
    if ((aceptacionSolicitada || !turnoAbiertoVivo) && !mismoIntento) {
      setRecotizacion(null)
      aceptacionPendiente.current = null
      setErrorEnvio(turnoAbiertoVivo ? "Cambió el pedido. Revisá el resumen y volvé a confirmar." : "Para recuperar el pedido usá los mismos datos del envío anterior.")
      return
    }
    const generarIdCarta = () => {
      try { return idPedidoCarta() } catch { return "" }
    }
    const pendiente = prepararIntentoCompra(
      intentoPersistido, firma, generarIdCarta, intento.current,
      aceptacionSolicitada ?? (aceptacionPendiente.current?.firma === firma ? aceptacionPendiente.current.aceptacion : null)
    )
    if (!pendiente.id) {
      setErrorEnvio("Este navegador no permite preparar el pedido. Abrí la carta en Safari o Chrome.")
      return
    }
    intento.current = { firma, id: pendiente.id }
    guardarIntentoPersistido(almacenamientoIntento, CLAVE_INTENTO_CARTA, pendiente)
    const aceptacion = pendiente.aceptacion
    aceptacionPendiente.current = aceptacion ? { firma, aceptacion } : null
    const envioEnviado = aceptacion ? aceptacion.costoEnvio : envioSnapshot
    const totalEnviado = aceptacion ? aceptacion.total : totalPedido(subtotalSnapshot, envioEnviado)
    const nuevoId = intento.current.id
    const observaciones = notaPedido.trim()

    const payloadPedido = {
      id: nuevoId,
      cliente: nombreLimpio,
      telefono: telefonoLimpio,
      tipoEntrega,
      direccion: direccionCompleta,
      coordenadas: tipoEntrega === 'delivery' && coordenadas ? coordenadas : undefined,
      distanciaKm: tipoEntrega === 'delivery' && distanciaKm > 0 ? distanciaKm : undefined,
      costoEnvio: envioEnviado,
      productos: itemsSnapshot.map((item, idx) => ({
        id: `${item.productoId || item.zonaId}-${Date.now()}-${idx}`,
        nombre: item.nombre,
        claveCarta: item.clave,
        cantidad: item.cantidad,
        precio: typeof item.precio === 'number' && item.precio > 0 ? item.precio : 0,
        ...(item.productoId ? { idCatalogo: item.productoId } : {}),
        ...(item.recargoPrecio ? { recargoPrecio: item.recargoPrecio } : {}),
      })),
      total: totalEnviado,
      ...(aceptacion ? { aceptacionPrecio: { token: aceptacion.token, total: aceptacion.total } } : {}),
      origen: 'carta',
      ...(!turnoAbiertoVivo ? { soloRecuperar: true } : {}),
      altaClub: registro,
      extraClub: extra && seleccion ? {id:extra.id,puntos:extra.precioPuntos,pin,
        indice:itemsSnapshot.findIndex(item=>item.clave===seleccion.clave)} : undefined,
      estado: 'nuevo',
      metodoPago,
      observaciones,
      hora: new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
      fecha: obtenerFechaNegocio(new Date()),
      created_at: new Date().toISOString(),
      archivado: false,
    }

    setHayIntento(true)
    envioEnCurso.current = true
    setEnviando(true)
    try {
      const res = await fetch(extra ? '/api/puntos/pedido' : '/api/tienda/pedido', {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadPedido),
      })
      let data: any = null
      try { data = await res.json() } catch { data = null }

      if (!res.ok) {
        if (res.status === 409 && esRespuestaRecotizacion(data)) {
          setRecotizacion(data.recotizacion)
          setErrorEnvio(null)
          aceptacionPendiente.current = null
          persistirIntentoCartaSinAceptacion()
          envioEnCurso.current = false
          setEnviando(false)
          return
        }
        const msg =
          typeof data?.error === 'string' && data.error.trim()
            ? data.error.trim()
            : 'No pudimos registrar el pedido. Revisá tus datos e intentá de nuevo.'
        if (msg.toLowerCase().includes('cerrado') || msg.toLowerCase().includes('domingo')) {
          setTurnoAbiertoVivo(false)
          setMensajeTurnoCerrado(msg)
        }
        setErrorEnvio(msg)
        if (extra && (res.status===409 || res.status===403)) recargar()
        envioEnCurso.current = false
        setEnviando(false)
        return
      }

      if (!validarComprobantePedido(data, {
        id: nuevoId,
        total: totalEnviado,
        costoEnvio: envioEnviado,
        productos: payloadPedido.productos,
      })) {
        setErrorEnvio('No pudimos verificar el registro. Revisá tu conexión y reintentá sin cambiar el pedido.')
        envioEnCurso.current = false
        setEnviando(false)
        return
      }

      const pedidoIdRegistrado = String(data.id)
      const itemsMensaje = data.productos.map((item: any) => ({
        nombre: item.nombre,
        cantidad: item.cantidad,
        precio: item.precio,
      }))

      const whatsappUrl = construirEnlaceWhatsAppPedido(
        whatsappTelefono,
        construirMensajePedidoWhatsApp({
          recompensa: data.recompensa,
          mensajeBase: whatsappMensajeBase.trim() || undefined,
          cliente: nombreLimpio,
          telefono: telefonoLimpio,
          tipoEntrega,
          direccion: direccionCompleta,
          metodoPago,
          observaciones: observaciones || undefined,
          items: itemsMensaje,
          costoEnvio: data.costoEnvio,
          total: data.total,
          ubicacionUrl:
            tipoEntrega === 'delivery' && coordenadas ? crearEnlaceGoogleMaps(coordenadas) : undefined,
        })
      )

      envioEnCurso.current = false
      setEnviando(false)
      setRecotizacion(null)
      aceptacionPendiente.current = null
      setResultadoFinal({
        pedidoId: pedidoIdRegistrado,
        registradoEnPanel: true,
        registro: !!data.referencia, sinEnlace:registro && !data.referencia,
        whatsappUrl,
      })
      setPaso('listo')
      quitar()
      try { onRegistrarEventoEnvio(itemsSnapshot) } catch { /* Analítica opcional */ }
      if (extra) {
        try {
          const canal = new BroadcastChannel('chefsitos')
          try { canal.postMessage('saldo') } finally { canal.close() }
        } catch { /* La compra ya está registrada aunque el navegador bloquee el canal. */ }
      }
    } catch {
      envioEnCurso.current = false
      setEnviando(false)
      setErrorEnvio('No pudimos verificar el registro. Revisá tu conexión y reintentá sin cambiar el pedido.')
    }
  }

  const confirmarYEnviar = (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault()
    if (recotizacion) return
    void construirYEnviar(null)
  }

  const aceptarNuevoPrecio = () => {
    if (!recotizacion || enviando) return
    void construirYEnviar(recotizacion)
  }

  if (!abierto) return null

  return (
    <div
      id="bandeja-pedido-carta"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bandeja-pedido-titulo"
      onClick={enviando ? undefined : onCerrar}
    >
      <div
        className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-5 shadow-2xl max-h-[90dvh] overflow-y-auto"
        onClick={(evento) => evento.stopPropagation()}
      >
        {/* ── PASO 1: RESUMEN DE PLATOS ── */}
        {paso === 'resumen' && (
          <>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-[#2A6348]">
                  {encabezadoBandeja.etiqueta}
                </p>
                <h2
                  id="bandeja-pedido-titulo"
                  title={encabezadoBandeja.titulo}
                  className="mt-0.5 text-lg font-black leading-tight text-stone-900 line-clamp-2"
                >
                  {encabezadoBandeja.titulo}
                </h2>
              </div>
              <button
                type="button"
                onClick={onCerrar}
                aria-label="Cerrar pedido"
                className="rounded-full p-2 text-stone-400 hover:bg-stone-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {bandeja.length === 0 ? (
              <p className="mt-4 text-sm text-stone-500">
                Tocá cualquier plato de la carta y lo sumás acá al instante.
              </p>
            ) : (
              <>
                <ul className="mt-4 max-h-60 space-y-2 overflow-y-auto pr-1">
                  {bandeja.map((item) => (
                    <li
                      key={item.clave}
                      className="flex items-center justify-between gap-2.5 rounded-2xl bg-stone-50 px-3 py-2.5 border border-stone-200/70"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-stone-800 truncate">
                          {item.nombre}
                        </p>
                        {typeof item.precio === 'number' && item.precio > 0 && (
                          <p className="mt-0.5 text-[11px] font-semibold tabular-nums text-[#2A6348]">
                            {formatearPrecio(item.precio * item.cantidad)}
                            {item.cantidad > 1 && (
                              <span className="ml-1 font-normal text-stone-400">
                                ({formatearPrecio(item.precio)} c/u)
                              </span>
                            )}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onActualizarCantidad(item.clave, -1)}
                          aria-label={`Quitar uno de ${item.nombre}`}
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-white border border-stone-200 text-stone-600 hover:bg-stone-100 cursor-pointer"
                        >
                          <Minus size={13} />
                        </button>
                        <span className="w-6 text-center text-xs font-black tabular-nums text-stone-900">
                          {item.cantidad}
                        </span>
                        <button
                          type="button"
                          onClick={() => onActualizarCantidad(item.clave, 1)}
                          aria-label={`Sumar uno de ${item.nombre}`}
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-[#2A6348] text-white hover:bg-[#22503a] cursor-pointer"
                        >
                          <Plus size={13} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                {resumenPrecios.subtotal > 0 && (
                  <div className="mt-3 flex items-center justify-between rounded-2xl bg-[#2A6348]/[0.07] px-3.5 py-2.5 border border-[#2A6348]/15">
                    <div>
                      <p className="text-xs font-bold text-stone-700">
                        {resumenPrecios.sinPrecio > 0 ? 'Subtotal parcial' : 'Subtotal estimado'}
                      </p>
                      {resumenPrecios.sinPrecio > 0 && (
                        <p className="text-[10px] text-stone-500">
                          El total de algunos platos lo confirmamos al tomar tu pedido
                        </p>
                      )}
                    </div>
                    <span className="text-base font-black tabular-nums text-[#2A6348]">
                      {formatearPrecio(resumenPrecios.subtotal)}
                    </span>
                  </div>
                )}

                <ClubEnPedido total={totalChefsitos} parcial={resumenPrecios.sinPrecio>0} regla={club?.regla} socio={socio}
                  opciones={opciones} extra={extra} seleccion={seleccion} elegir={opcion=>{elegir(opcion);sugerir('')}} sugerido={sugerido}
                  alta={registro} cambiarAlta={cambiarAlta} hayPromociones={hayPromociones} error={errorClub} recargar={recargar}/>
                <div className="mt-3">
                  <input
                    type="text"
                    value={notaPedido}
                    onChange={(e) => onCambiarNota(e.target.value)}
                    maxLength={140}
                    placeholder="Aclaración opcional (ej: sin aceitunas, bien cocida)"
                    className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-xs font-medium text-stone-800 placeholder:text-stone-400 outline-none focus:border-[#2A6348] focus:bg-white"
                  />
                </div>

                {!turnoAbiertoVivo && (
                  <div className="mt-3 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
                    <p className="font-extrabold">
                      {!cartaHabilitadaViva ? 'Pedidos desde la carta pausados' : 'Local cerrado en este momento'}
                    </p>
                    <p className="mt-0.5 leading-relaxed text-amber-800">
                      {!cartaHabilitadaViva
                        ? 'Los pedidos desde la carta están pausados en este momento. Pedilos por WhatsApp o en el local.'
                        : mensajeTurnoCerrado}
                    </p>
                  </div>
                )}

                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      quitar()
                      onCerrar()
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-stone-100 px-3.5 py-3 text-xs font-bold text-stone-600 hover:bg-stone-200 cursor-pointer"
                    aria-label="Vaciar pedido"
                  >
                    <Trash2 size={14} />
                    <span>Vaciar</span>
                  </button>
                  <button
                    type="button"
                    disabled={(!turnoAbiertoVivo && !hayIntento) || (!club && !errorClub) || (!!seleccion && !extra)}
                    onClick={() => setPaso('datos')}
                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#2A6348] px-4 py-3 text-sm font-bold text-white hover:bg-[#22503a] shadow-sm cursor-pointer disabled:bg-stone-300 disabled:text-stone-500 disabled:cursor-not-allowed"
                  >
                    <span>{turnoAbiertoVivo ? 'Continuar' : hayIntento ? 'Revisar intento anterior' : 'Local cerrado'}</span>
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {/* ── PASO 2: DATOS SIMPLES (NOMBRE, TELÉFONO, RETIRO / ENVÍO) ── */}
        {paso === 'datos' && (
          <form onSubmit={(e) => void confirmarYEnviar(e)} aria-busy={enviando}>
            <fieldset disabled={enviando} className="min-w-0 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setErrorEnvio(null)
                  setPaso('resumen')
                }}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold text-stone-500 hover:bg-stone-100 hover:text-stone-800 cursor-pointer"
              >
                <ArrowLeft size={14} />
                <span>Volver</span>
              </button>
              <h2 id="bandeja-pedido-titulo" className="text-base font-black text-stone-900">
                Tus datos
              </h2>
              <button
                type="button"
                onClick={onCerrar}
                aria-label="Cerrar"
                className="rounded-full p-2 text-stone-400 hover:bg-stone-100 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <label htmlFor="carta-cliente-nombre" className="block text-[11px] font-bold text-stone-600 mb-1">
                  Tu nombre
                </label>
                <input
                  id="carta-cliente-nombre"
                  type="text"
                  required
                  autoComplete="name"
                  maxLength={80}
                  value={nombreVisible}
                  onChange={(e) => {editarNombre(true);setNombre(e.target.value)}}
                  placeholder="Ej: Lautaro"
                  className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm font-semibold text-stone-900 outline-none focus:border-[#2A6348] focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor="carta-cliente-tel" className="block text-[11px] font-bold text-stone-600 mb-1">
                  Tu WhatsApp
                </label>
                <input
                  id="carta-cliente-tel"
                  type="tel"
                  required
                  autoComplete="tel"
                  inputMode="tel"
                  maxLength={30}
                  value={telefonoVisible}
                  readOnly={!!socio}
                  aria-describedby={socio ? 'whatsapp-socio' : undefined}
                  onChange={(e) => setTelefono(e.target.value)}
                  placeholder="Ej: 3834 123456"
                  className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm font-semibold text-stone-900 outline-none focus:border-[#2A6348] focus:bg-white"
                />
                {socio && <p id="whatsapp-socio" className="mt-1 text-xs text-stone-600">Usamos el WhatsApp de tu cuenta de Chefsitos.</p>}
              </div>
            </div>

            {/* Selector Retiro / Envío */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setTipoEntrega('retiro')
                  setErrorEnvio(null)
                }}
                className={`flex items-center justify-center gap-2 rounded-2xl border px-3 py-3 text-xs font-extrabold transition-colors cursor-pointer ${
                  tipoEntrega === 'retiro'
                    ? 'border-[#2A6348] bg-[#2A6348] text-white shadow-sm'
                    : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                }`}
              >
                <Store size={15} />
                <span>Retiro en local</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTipoEntrega('delivery')
                  setErrorEnvio(null)
                }}
                className={`flex items-center justify-center gap-2 rounded-2xl border px-3 py-3 text-xs font-extrabold transition-colors cursor-pointer ${
                  tipoEntrega === 'delivery'
                    ? 'border-[#2A6348] bg-[#2A6348] text-white shadow-sm'
                    : 'border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100'
                }`}
              >
                <Truck size={15} />
                <span>Envío a domicilio</span>
              </button>
            </div>

            {/* Paso extra solo para Envío: detectar ubicación simple */}
            {tipoEntrega === 'delivery' && (
              <div className="space-y-2.5 rounded-2xl border border-stone-200 bg-stone-50/80 p-3.5">
                {coordenadas ? (
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[#2A6348]">
                          <Check size={13} />
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-stone-900 leading-snug">
                            {direccionDetectada}
                          </p>
                          <p className="text-[11px] font-semibold text-[#2A6348] mt-0.5">
                            Envío: {formatearPrecio(costoEnvio)}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <button
                          type="button"
                          onClick={() => setSelectorUbicacionAbierto(true)}
                          className="text-[11px] font-extrabold text-[#2A6348] hover:text-[#22503a] cursor-pointer"
                        >
                          Corregir ubicación
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCoordenadas(null)
                            setDistanciaKm(0)
                            setDireccionDetectada('')
                          }}
                          className="text-[11px] font-bold text-stone-500 hover:text-stone-800 cursor-pointer"
                        >
                          Cambiar
                        </button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={referenciaEntrega}
                      onChange={(e) => setReferenciaEntrega(e.target.value)}
                      maxLength={100}
                      placeholder="Casa, piso o referencia (opcional)"
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-800 placeholder:text-stone-400 outline-none focus:border-[#2A6348]"
                    />
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => void detectarMiUbicacion()}
                      disabled={detectandoUbicacion}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-stone-900 hover:bg-stone-800 px-3.5 py-2.5 text-xs font-extrabold text-white transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {detectandoUbicacion ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <MapPin size={14} />
                      )}
                      <span>
                        {detectandoUbicacion ? 'Detectando ubicación...' : 'Detectar mi ubicación'}
                      </span>
                    </button>

                    {errorUbicacion && (
                      <p className="text-[11px] font-semibold text-amber-700 leading-snug">
                        {errorUbicacion}
                      </p>
                    )}

                    <input
                      type="text"
                      value={direccionManual}
                      onChange={(e) => setDireccionManual(e.target.value)}
                      maxLength={160}
                      placeholder="O escribí tu calle y número"
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-stone-800 placeholder:text-stone-400 outline-none focus:border-[#2A6348]"
                    />
                    <button
                      type="button"
                      onClick={() => setSelectorUbicacionAbierto(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#2A6348] hover:text-[#22503a] cursor-pointer"
                    >
                      <MapPin size={12} />
                      Elegir en el mapa
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Método de pago (mismo criterio que en la tienda) */}
            <div>
              <label htmlFor="carta-metodo-pago" className="block text-[11px] font-bold text-stone-600 mb-1">
                Método de pago
              </label>
              <select
                id="carta-metodo-pago"
                value={metodoPago}
                onChange={(e) => {
                  const valor = e.target.value
                  if (valor === 'efectivo' || valor === 'tarjeta' || valor === 'transferencia') {
                    setMetodoPago(valor)
                    setErrorEnvio(null)
                  }
                }}
                className="w-full rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm font-semibold text-stone-900 outline-none focus:border-[#2A6348] focus:bg-white cursor-pointer"
              >
                <option value="efectivo">Efectivo al recibir</option>
                <option value="tarjeta">Tarjeta (Débito/Crédito)</option>
                <option value="transferencia">Transferencia Bancaria</option>
              </select>
            </div>

            {/* Total final si hay precios */}
            {(resumenPrecios.subtotal > 0 || costoEnvio > 0) && (
              <div className="flex items-center justify-between rounded-2xl bg-[#2A6348]/[0.07] px-3.5 py-2.5 border border-[#2A6348]/15 text-xs">
                <span className="font-bold text-stone-700">
                  {costoEnvio > 0 ? 'Total con envío' : 'Subtotal'}
                </span>
                <span className="text-base font-black tabular-nums text-[#2A6348]">
                  {formatearPrecio(totalActual)}
                </span>
              </div>
            )}

            {club?.regla.activo && <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs leading-relaxed text-amber-950">
              <b>+{estimarCompra(totalChefsitos,club.regla,socio?.club).toLocaleString('es-AR')} Chefsitos estimados al entregar</b>
              {hayPromociones && <p className="mt-1 font-bold text-red-700">Las promociones no suman Chefsitos.</p>}
              {registro && <p>El bot te enviará el enlace de registro por WhatsApp.</p>}
              {extra && <label className="mt-2 block border-t border-amber-200 pt-2">
                <b>{extra.nombre} · −{extra.precioPuntos} pts</b>
                <span className="block">Para {extra.platos.find(i=>i.clave===seleccion?.clave)?.nombre}</span>
                <span className="mt-2 block font-bold">Confirmá el extra con tu PIN</span>
                <input required name="pinClub" inputMode="numeric" type="password" pattern="[0-9]{4}" maxLength={4} autoComplete="off"
                  value={pinClub}
                  onChange={(e) => setPinClub(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="4 dígitos" className="mt-1 w-full rounded-xl border border-amber-300 bg-white p-3 text-base text-stone-900"/>
              </label>}
            </div>}

            {seleccion && !extra && (club || errorClub) && (
              <button type="button" onClick={()=>setPaso('resumen')} className="w-full rounded-xl border border-amber-300 bg-amber-50 p-3 text-left text-xs font-bold text-amber-950">
                Cambió la disponibilidad de tu extra. Volvé al carrito para revisarlo.
              </button>
            )}
            {seleccion && !extra && (club || errorClub) && (
              <button type="button" onClick={() => {
                elegir(null)
                sugerir('')
                setErrorEnvio(null)
                try { sessionStorage.removeItem(elegirEnCarta) } catch { /* Sin almacenamiento */ }
              }} className="w-full p-2 text-sm font-bold text-stone-800 underline">
                Quitar el extra y continuar sin canjear
              </button>
            )}
            {errorEnvio && (
              <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                {errorEnvio}
              </p>
            )}

            {recotizacion && (
              <div
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="carta-recorte-titulo"
                className="rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2.5"
              >
                <div>
                  <p id="carta-recorte-titulo" className="font-extrabold">
                    El importe del pedido cambió
                  </p>
                  <p className="mt-0.5 leading-relaxed text-amber-800">
                    Tu pedido, dirección y notas se conservan y todavía no fue registrado.
                  </p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-white/70 px-3 py-2 space-y-1">
                  <div className="flex items-center justify-between text-amber-800">
                    <span>Total anterior</span>
                    <span className="line-through">{formatearPrecio(recotizacion.totalAnterior)}</span>
                  </div>
                  <div className="flex items-center justify-between font-black text-stone-900">
                    <span>Total actualizado</span>
                    <span>{formatearPrecio(recotizacion.total)}</span>
                  </div>
                  <div className="flex items-center justify-between text-amber-800">
                    <span>Envío</span>
                    <span>{formatearPrecio(recotizacion.costoEnvio)}</span>
                  </div>
                  {recotizacion.cambios.length > 0 && (
                    <ul className="mt-1 space-y-0.5 border-t border-amber-200 pt-1">
                      {recotizacion.cambios.map((cambio, i) => (
                        <li key={i} className="flex items-start justify-between gap-2">
                          <span className="min-w-0 truncate">{cambio.nombre}</span>
                          <span className="shrink-0 tabular-nums">
                            {formatearPrecio(cambio.precioAnterior)} → {formatearPrecio(cambio.precioNuevo)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <button
                  type="button"
                  disabled={enviando}
                  onClick={aceptarNuevoPrecio}
                  className="w-full rounded-xl bg-[#2A6348] hover:bg-[#22503a] px-3.5 py-2.5 text-xs font-extrabold text-white disabled:opacity-50 cursor-pointer"
                >
                  {enviando
                    ? 'Revalidando precio...'
                    : `Aceptar nuevo total (${formatearPrecio(recotizacion.total)})`}
                </button>
                <button
                  type="button"
                  disabled={enviando}
                  onClick={() => {
                    setRecotizacion(null)
                    setErrorEnvio(null)
                    aceptacionPendiente.current = null
                    persistirIntentoCartaSinAceptacion()
                  }}
                  className="w-full rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-xs font-bold text-amber-950 disabled:opacity-50 cursor-pointer"
                >
                  No aceptar y revisar el pedido
                </button>
              </div>
            )}

            {!turnoAbiertoVivo && (
              <div className="rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
                <p className="font-extrabold">
                  {!cartaHabilitadaViva ? 'Pedidos desde la carta pausados' : 'Local cerrado en este momento'}
                </p>
                <p className="mt-0.5 leading-relaxed text-amber-800">
                  {!cartaHabilitadaViva
                    ? 'Los pedidos desde la carta están pausados en este momento. Pedilos por WhatsApp o en el local.'
                    : mensajeTurnoCerrado}
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={enviando || !!recotizacion || (!turnoAbiertoVivo && !hayIntento) || (!club && !errorClub) || (!!seleccion && !extra)}
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#2A6348] hover:bg-[#22503a] px-4 py-3.5 text-sm font-extrabold text-white shadow-sm transition-colors cursor-pointer disabled:bg-stone-300 disabled:text-stone-500 disabled:cursor-not-allowed"
            >
              {enviando ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <img src="/whatsapp-oficial.svg" alt="" aria-hidden="true" className="h-5 w-5 shrink-0" />
              )}
              <span>
                {!turnoAbiertoVivo
                  ? (hayIntento ? 'Recuperar comprobante' : 'Local cerrado')
                  : recotizacion
                    ? 'Confirmá el total actualizado'
                    : enviando
                      ? 'Registrando pedido...'
                      : 'Registrar pedido y continuar'}
              </span>
            </button>
            </fieldset>
          </form>
        )}

        {/* Confirmación y acceso manual a WhatsApp */}
        {paso === 'listo' && resultadoFinal && (
          <div className="space-y-4 text-center py-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-[#2A6348]">
              <Check size={24} strokeWidth={2.6} />
            </div>

            <div className="space-y-1">
              <h2 id="bandeja-pedido-titulo" className="text-lg font-black text-stone-900">
                {resultadoFinal.registradoEnPanel && resultadoFinal.pedidoId
                  ? 'Pedido registrado'
                  : 'Listo para enviar por WhatsApp'}
              </h2>
              <p className="text-xs leading-relaxed text-stone-500">
                {resultadoFinal.registradoEnPanel
                  ? 'Enviá el mensaje por WhatsApp para confirmar con el local. Si no abre, no vuelvas a cargar el pedido.'
                  : resultadoFinal.aviso || 'Tocá abajo para mandar el mensaje por WhatsApp.'}
              </p>
            </div>

            {resultadoFinal.registro && <p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-950">El bot te enviará un enlace por WhatsApp para completar tu cuenta.</p>}
            {resultadoFinal.sinEnlace && <p className="text-xs text-stone-600">Tu compra ya está registrada. <a className="underline" href="/chefsitos">Completá el alta desde Chefsitos</a>.</p>}
            <div className="space-y-2 pt-1">
              <a
                href={resultadoFinal.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#2A6348] hover:bg-[#22503a] px-4 py-3.5 text-sm font-extrabold text-white shadow-sm"
              >
                <img src="/whatsapp-oficial.svg" alt="" aria-hidden="true" className="h-5 w-5 shrink-0" />
                <span>Abrir WhatsApp</span>
              </a>
              <div className="text-stone-800">
                <RespaldoWhatsApp enlace={resultadoFinal.whatsappUrl} />
              </div>
              <button
                type="button"
                onClick={onCerrar}
                className="w-full rounded-2xl bg-stone-100 hover:bg-stone-200 px-4 py-2.5 text-xs font-bold text-stone-600 cursor-pointer"
              >
                Volver a la carta
              </button>
            </div>
          </div>
        )}
      </div>
      {selectorUbicacionAbierto && (
        <SelectorUbicacionCarta
          coordenadasIniciales={coordenadas || UBICACION_LOCAL}
          onCerrar={() => setSelectorUbicacionAbierto(false)}
          onConfirmar={(coords, direccionTexto, distancia) => {
            setCoordenadas(coords)
            setDireccionDetectada(direccionTexto)
            setDistanciaKm(distancia)
            setErrorUbicacion(null)
            setErrorEnvio(null)
          }}
        />
      )}
    </div>
  )
}
