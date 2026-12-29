'use client'

import { usarPedidos } from '@/contexto/PedidosContexto'
import { formatearPrecio, cn } from '@/lib/utils'
import { obtenerFechaNegocio, detectarTipoTurnoActual, obtenerEtiquetaTurno, parsearFechaHora } from '@/lib/tiempo'
import { useState, useMemo, useEffect, useCallback } from 'react'
import Link from 'next/link'
import {
  Calendar,
  DollarSign,
  Send,
  TrendingUp,
  CreditCard,
  Landmark,
  Bike,
  Store,
  UtensilsCrossed,
  AlertTriangle,
  RotateCcw,
  Copy,
  Check,
  CheckCheck,
  Play,
  X,
  BarChart3,
  Wallet,
  Moon,
  Clock,
  Zap,
  Plus,
  Coffee,
  FlaskConical,
  ShieldCheck,
  ArrowDownCircle,
  ArrowUpCircle,
  Trash2,
} from 'lucide-react'
import { Pedido, TipoTurno, CadetePagoExtra } from '@/tipos'
import {
  etiquetaTipoMovimiento,
  type OrigenFondos,
  type MovimientoCajaAuditoria,
  type TipoMovimientoCaja,
} from '@/lib/auditoria-noche'
import { usarConsumosPersonal } from '@/contexto/ConsumosPersonalContexto'
import dynamic from 'next/dynamic'
const MetricasHistoricas=dynamic(()=>import('@/components/cierre/MetricasHistoricas'),{ssr:false,loading:()=> <div className="py-6 text-sm text-slate-500">Cargando gráficos…</div>})
import ModalPagoExtraCadete from '@/components/cadeteria/ModalPagoExtraCadete'
import ModalVerificacionCierre from '@/components/cierre/ModalVerificacionCierre'
import ErrorBoundary from '@/components/ui/ErrorBoundary'

export default function PaginaCierreCaja() {
  const {
    pedidos,
    obtenerPedidosPorFecha,
    finalizarTurno,
    estadoTurno,
    iniciarTurno,
    configuracionOperativa,
    cadetes,
    cambiarMetodoPago,
    marcarPagoConfirmado,
  } = usarPedidos()
  
  const { consumos, refrescarConsumos } = usarConsumosPersonal()
  
  const [fechaSeleccionada, setFechaSeleccionada] = useState(() => obtenerFechaNegocio())
  const [modoOrigen, setModoOrigen] = useState<'en_vivo' | 'fecha'>('en_vivo')
  const [pedidosDelDia, setPedidosDelDia] = useState<Pedido[]>([])
  const [pagosExtras, setPagosExtras] = useState<CadetePagoExtra[]>([])
  const [modalPagoExtraAbierto, setModalPagoExtraAbierto] = useState(false)
  const [cadeteParaPagoExtra, setCadeteParaPagoExtra] = useState<string | null>(null)
  const [modalVerificacionAbierto, setModalVerificacionAbierto] = useState(false)
  const [cargando, setCargando] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const [copiadoConsumos, setCopiadoConsumos] = useState(false)
  const [tabActual, setTabActual] = useState<'calculadora' | 'metricas'>('calculadora')
  const [filtroTurno, setFiltroTurno] = useState<'todos' | 'noche'>('noche')
  // cajaInicial del snapshot histórico (cuando se ve "Por Fecha" de un turno ya cerrado)
  const [cajaInicialHistorica, setCajaInicialHistorica] = useState<number | null>(null)

  // Auditoría: gastos/retiros/ingresos de caja, origen de pago a cadetes y arqueo guardado
  const [movimientosCaja, setMovimientosCaja] = useState<MovimientoCajaAuditoria[]>([])
  const [pagosCadetesOrigen, setPagosCadetesOrigen] = useState<Record<string, OrigenFondos>>({})
  const [arqueoGuardado, setArqueoGuardado] = useState<{
    efectivo_contado: number | null
    fondo_para_manana?: number | null
    sobre_dueno?: number | null
    detalle_billetes?: Record<string, number> | null
    notas_cajero?: string | null
  } | null>(null)
  const [ultimoFondoAnterior, setUltimoFondoAnterior] = useState<{
    fecha: string
    fondo_para_manana: number
  } | null>(null)
  const [migracionAuditoriaPendiente, setMigracionAuditoriaPendiente] = useState(false)
  const [nuevoMovTipo, setNuevoMovTipo] = useState<TipoMovimientoCaja>('egreso')
  const [nuevoMovCategoria, setNuevoMovCategoria] = useState('Insumos / Compras')
  const [nuevoMovConcepto, setNuevoMovConcepto] = useState('')
  const [nuevoMovMonto, setNuevoMovMonto] = useState('')
  const [nuevoMovOrigen, setNuevoMovOrigen] = useState<OrigenFondos>('caja_efectivo')
  const [guardandoMov, setGuardandoMov] = useState(false)

  const fechaEfectiva = modoOrigen === 'en_vivo' ? obtenerFechaNegocio() : fechaSeleccionada

  const montoBaseCadete = (configuracionOperativa as any)?.montoBaseCadete ?? 4000

  // Estado para el modal de Iniciar Turno
  const [modalInicioAbierto, setModalInicioAbierto] = useState(false)
  const [cajaInicialInput, setCajaInicialInput] = useState('')
  const [tipoTurnoInput, setTipoTurnoInput] = useState<TipoTurno>('noche')
  const [guardandoTurno, setGuardandoTurno] = useState(false)

  const abrirModalIniciarTurno = () => {
    setTipoTurnoInput('noche')
    setModalInicioAbierto(true)
  }

  const abrirModalIniciarTurnoPrueba = () => {
    setTipoTurnoInput('prueba')
    setCajaInicialInput('0')
    setModalInicioAbierto(true)
  }

  // Sincronizar filtroTurno con el turno activo cuando el modo es En Vivo
  useEffect(() => {
    if (modoOrigen === 'en_vivo') {
      setFiltroTurno('noche')
    }
  }, [modoOrigen])

  // Detectar si hay pedidos activos de una fecha anterior sin finalizar
  const infoTurnoPendiente = useMemo(() => {
    const activosNoArchivados = pedidos.filter(p => !p.archivado)
    if (activosNoArchivados.length === 0) return null

    const distintos = activosNoArchivados.filter(p => p.fecha && p.fecha !== fechaSeleccionada)
    if (distintos.length === 0) return null
    const fechaPendiente = distintos[0].fecha
    return {
      fechaPendiente,
      cantidad: distintos.length,
      totalMonto: distintos.reduce((acc, p) => acc + (p.estado !== 'cancelado' ? p.total : 0), 0),
    }
  }, [pedidos, fechaSeleccionada])

  // Cargar pagos extras de cadetes correspondientes a la fecha y turno
  useEffect(() => {
    let activo = true
    async function cargarExtras() {
      try {
        const fechaQ = modoOrigen === 'en_vivo' ? obtenerFechaNegocio() : fechaSeleccionada
        const res = await fetch(`/api/admin/cadetes/pagos-extras?fecha=${fechaQ}&turno_tipo=${filtroTurno}`)
        if (res.ok && activo) {
          const data = await res.json()
          setPagosExtras(Array.isArray(data) ? data : [])
        }
      } catch (e) {
        console.error('Error cargando pagos extras:', e)
      }
    }
    cargarExtras()
    return () => {
      activo = false
    }
  }, [modoOrigen, fechaSeleccionada, filtroTurno])

  const cargarDatosAuditoriaCaja = useCallback(async () => {
    try {
      const [resMovs, resAud] = await Promise.all([
        fetch(`/api/admin/caja-movimientos?fecha=${fechaEfectiva}&turno_tipo=noche`),
        fetch(`/api/admin/cierres-auditoria?fecha=${fechaEfectiva}&turno_tipo=noche&incluir_fondo_anterior=1`),
      ])
      if (resMovs.ok) {
        const dMovs = await resMovs.json()
        setMovimientosCaja(Array.isArray(dMovs.movimientos) ? dMovs.movimientos : [])
        if (dMovs.migracionPendiente) setMigracionAuditoriaPendiente(true)
      }
      if (resAud.ok) {
        const dAud = await resAud.json()
        if (dAud.migracionPendiente) setMigracionAuditoriaPendiente(true)
        setUltimoFondoAnterior(dAud.ultimoFondoAnterior || null)
        if (dAud.registro) {
          setPagosCadetesOrigen((dAud.registro.pagos_cadetes_origen as Record<string, OrigenFondos>) || {})
          setArqueoGuardado({
            efectivo_contado: dAud.registro.efectivo_contado ?? null,
            fondo_para_manana: dAud.registro.fondo_para_manana ?? null,
            sobre_dueno: dAud.registro.sobre_dueno ?? null,
            detalle_billetes: dAud.registro.detalle_billetes || {},
            notas_cajero: dAud.registro.notas_cajero || '',
          })
        } else {
          setPagosCadetesOrigen({})
          setArqueoGuardado(null)
        }
      }
    } catch (e) {
      console.error('Error cargando datos de auditoría de caja:', e)
    }
  }, [fechaEfectiva])

  useEffect(() => {
    cargarDatosAuditoriaCaja()
  }, [cargarDatosAuditoriaCaja])

  const handleCambiarOrigenCadete = async (cadeteId: string, origen: OrigenFondos) => {
    const actualizado = { ...pagosCadetesOrigen, [cadeteId]: origen }
    setPagosCadetesOrigen(actualizado)
    try {
      await fetch('/api/admin/cierres-auditoria', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fecha: fechaEfectiva,
          turno_tipo: 'noche',
          pagos_cadetes_origen: actualizado,
        }),
      })
    } catch (e) {
      console.error('Error guardando origen de pago cadete:', e)
    }
  }

  const handleAgregarMovimientoCaja = async (e: React.FormEvent) => {
    e.preventDefault()
    if (guardandoMov) return
    const montoNum = Number(nuevoMovMonto)
    if (!nuevoMovConcepto.trim() || !Number.isFinite(montoNum) || montoNum <= 0) return
    setGuardandoMov(true)
    try {
      const res = await fetch('/api/admin/caja-movimientos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fecha: fechaEfectiva,
          turno_tipo: 'noche',
          tipo: nuevoMovTipo,
          categoria: nuevoMovCategoria,
          concepto: nuevoMovConcepto.trim(),
          monto: montoNum,
          origen_fondos: nuevoMovOrigen,
        }),
      })
      if (res.ok) {
        const data = await res.json()
        if (data.movimiento) {
          setMovimientosCaja((prev) => [data.movimiento, ...prev])
        }
        setNuevoMovConcepto('')
        setNuevoMovMonto('')
      }
    } catch (err) {
      console.error('Error agregando movimiento de caja:', err)
    } finally {
      setGuardandoMov(false)
    }
  }

  const handleEliminarMovimientoCaja = async (id: string) => {
    if (!window.confirm('¿Seguro que querés eliminar este movimiento?')) return
    try {
      const res = await fetch(`/api/admin/caja-movimientos?id=${id}`, { method: 'DELETE' })
      if (res.ok) {
        setMovimientosCaja((prev) => prev.filter((m) => m.id !== id))
      }
    } catch (err) {
      console.error('Error eliminando movimiento de caja:', err)
    }
  }

  const handleEliminarPagoExtra = async (id: string) => {
    const confirmar = window.confirm('¿Seguro que querés eliminar este pago extra?')
    if (!confirmar) return
    try {
      const res = await fetch(`/api/admin/cadetes/pagos-extras?id=${id}`, { method: 'DELETE' })
      if (res.ok) {
        setPagosExtras(prev => prev.filter(p => p.id !== id))
      }
    } catch (e) {
      console.error('Error eliminando pago extra:', e)
    }
  }

  // Cargar pedidos según el modo de origen seleccionado (En vivo vs Por fecha)
  useEffect(() => {
    let activo = true

    refrescarConsumos()

    if (modoOrigen === 'en_vivo') {
      // Usar los pedidos activos en vivo en pantalla sin archivar
      setPedidosDelDia(pedidos.filter(p => !p.archivado))
      setCajaInicialHistorica(null) // En vivo siempre usa estadoTurno.cajaInicial
      setCargando(false)
      return
    }

    async function cargar() {
      setCargando(true)
      setCajaInicialHistorica(null)
      const [data, cierresRes] = await Promise.all([
        obtenerPedidosPorFecha(fechaSeleccionada),
        fetch('/api/admin/cierres').then((r) => (r.ok ? r.json() : [])).catch(() => []),
      ])
      if (activo) {
        setPedidosDelDia(data)
        if (Array.isArray(cierresRes)) {
          const cierreMatch = cierresRes.find(
            (c: any) => c.fecha === fechaSeleccionada && (c.turno_tipo || 'noche') === 'noche'
          ) || cierresRes.find((c: any) => c.fecha === fechaSeleccionada)
          setCajaInicialHistorica(cierreMatch ? Number(cierreMatch.caja_inicial) || 0 : 0)
        } else {
          setCajaInicialHistorica(0)
        }
        setCargando(false)
      }
    }
    cargar()
    return () => {
      activo = false
    }
  }, [modoOrigen, fechaSeleccionada, obtenerPedidosPorFecha, pedidos, refrescarConsumos])

  // Filtrar pedidos por tipo de turno seleccionado con aislamiento de modo prueba
  const pedidosFiltradosPorTurno = useMemo(() => {
    if (modoOrigen === 'en_vivo') {
      if (estadoTurno.activo && estadoTurno.tipoTurno === 'prueba') {
        return pedidosDelDia.filter((p) => p.es_prueba || p.turno_tipo === 'prueba')
      }
      return pedidosDelDia.filter((p) => !p.es_prueba && p.turno_tipo !== 'prueba')
    }
    if (filtroTurno === 'todos') {
      return pedidosDelDia.filter((p) => !p.es_prueba && p.turno_tipo !== 'prueba')
    }
    return pedidosDelDia.filter((p) => {
      if (p.es_prueba || p.turno_tipo === 'prueba') return false
      if (p.turno_tipo) return p.turno_tipo === 'noche'
      return true
    })
  }, [pedidosDelDia, filtroTurno, modoOrigen, estadoTurno])


  // Pedidos válidos (no cancelados) para estadísticas de caja
  const pedidosValidos = useMemo(() => {
    return pedidosFiltradosPorTurno.filter((p) => p.estado !== 'cancelado')
  }, [pedidosFiltradosPorTurno])

  // ── Consumos del Personal en el Turno ─────────────────
  const consumosDelTurno = useMemo(() => {
    const fechaTarget = modoOrigen === 'en_vivo' ? obtenerFechaNegocio() : fechaSeleccionada
    return consumos.filter((c) => {
      return obtenerFechaNegocio(new Date(c.fecha)) === fechaTarget
    })
  }, [consumos, modoOrigen, fechaSeleccionada])

  const consumosPagadosActo = useMemo(() => {
    return consumosDelTurno.filter((c) => c.tipo_pago === 'pagado')
  }, [consumosDelTurno])

  const totalConsumosPagadosActo = useMemo(() => {
    return consumosPagadosActo.reduce((acc, c) => acc + (c.total || c.precio * c.cantidad || 0), 0)
  }, [consumosPagadosActo])

  const consumosAnotadosSueldo = useMemo(() => {
    return consumosDelTurno.filter((c) => c.tipo_pago === 'anotado')
  }, [consumosDelTurno])

  const totalConsumosAnotadosSueldo = useMemo(() => {
    return consumosAnotadosSueldo.reduce((acc, c) => acc + (c.total || c.precio * c.cantidad || 0), 0)
  }, [consumosAnotadosSueldo])

  // ── Desglose y Liquidación por Cadete (con Viajes y Pagos Extras) ───────────────
  const resumenCadetes = useMemo(() => {
    const deliveryOrders = pedidosValidos.filter((p) => p.tipoEntrega === 'delivery')
    const grupos: Record<string, {
      id: string
      nombre: string
      cantidadViajes: number
      recaudadoViajes: number
      base: number
      extras: CadetePagoExtra[]
      totalExtras: number
      total: number
    }> = {}

    deliveryOrders.forEach((p) => {
      const key = p.cadete_id || p.cadete_nombre || 'sin_asignar'
      const nombre = p.cadete_nombre || (p.cadete_id ? p.cadete_id : 'Sin Cadete')
      
      if (!grupos[key]) {
        grupos[key] = {
          id: key,
          nombre,
          cantidadViajes: 0,
          recaudadoViajes: 0,
          base: key === 'sin_asignar' ? 0 : montoBaseCadete,
          extras: [],
          totalExtras: 0,
          total: 0
        }
      }
      grupos[key].cantidadViajes += 1
      grupos[key].recaudadoViajes += (p.costoEnvio || 0)
    })

    // Sumar pagos extras a los cadetes (incluso si no tuvieron pedidos normales en este turno)
    pagosExtras.forEach((pago) => {
      const key = pago.cadete_id
      const nombre = pago.cadete_nombre || pago.cadete_id

      if (!grupos[key]) {
        grupos[key] = {
          id: key,
          nombre,
          cantidadViajes: 0,
          recaudadoViajes: 0,
          base: key === 'sin_asignar' ? 0 : montoBaseCadete,
          extras: [],
          totalExtras: 0,
          total: 0
        }
      }
      grupos[key].extras.push(pago)
      grupos[key].totalExtras += Number(pago.monto)
    })

    Object.values(grupos).forEach((g) => {
      g.total = g.recaudadoViajes + g.base + g.totalExtras
    })

    return Object.values(grupos)
  }, [pedidosValidos, montoBaseCadete, pagosExtras])

  const totalPagoCadetesTotal = useMemo(() => {
    return resumenCadetes.reduce((acc, c) => acc + c.total, 0)
  }, [resumenCadetes])

  // ── Cálculos de Facturación ──────────────────────────

  // Total bruto (lo que se cobró sumando todo)
  const facturacionBruta = useMemo(() => {
    return pedidosValidos.reduce((acc, p) => acc + p.total, 0)
  }, [pedidosValidos])

  // Total de costos de envío (= recaudado con envíos)
  const totalCostosEnvio = useMemo(() => {
    return pedidosValidos.reduce((acc, p) => acc + (p.costoEnvio || 0), 0)
  }, [pedidosValidos])

  // Facturación neta de pedidos de comida (sin costos de envío de cadetería)
  const facturacionNetaPedidos = facturacionBruta - totalCostosEnvio

  // Total Generado en la Noche (Ventas Cocina + Consumos de Personal Pagados en el Acto)
  const totalGeneradoNoche = facturacionNetaPedidos + totalConsumosPagadosActo

  // Facturación neta general del local
  const facturacionNeta = totalGeneradoNoche

  const totalPedidos = pedidosValidos.length
  const ticketPromedio = totalPedidos > 0 ? facturacionNetaPedidos / totalPedidos : 0

  // ── Desglose por Método de Pago (con soporte mixto) ──

  // Helper: obtener cuánto de un pedido corresponde a cada método
  const obtenerMontosPorMetodo = (p: Pedido) => {
    if (p.metodoPago === 'mixto') {
      return {
        efectivo: p.montoEfectivo || 0,
        transferencia: p.montoTransferencia || 0,
        tarjeta: p.montoTarjeta || 0,
      }
    }
    return {
      efectivo: p.metodoPago === 'efectivo' ? p.total : 0,
      transferencia: p.metodoPago === 'transferencia' ? p.total : 0,
      tarjeta: p.metodoPago === 'tarjeta' ? p.total : 0,
    }
  }

  const efectivoTotal = useMemo(() => {
    return pedidosValidos.reduce((acc, p) => acc + obtenerMontosPorMetodo(p).efectivo, 0)
  }, [pedidosValidos])
  const efectivoCount = pedidosValidos.filter((p) => p.metodoPago === 'efectivo' || (p.metodoPago === 'mixto' && (p.montoEfectivo || 0) > 0)).length

  const tarjetaTotal = useMemo(() => {
    return pedidosValidos.reduce((acc, p) => acc + obtenerMontosPorMetodo(p).tarjeta, 0)
  }, [pedidosValidos])
  const tarjetaCount = pedidosValidos.filter((p) => p.metodoPago === 'tarjeta' || (p.metodoPago === 'mixto' && (p.montoTarjeta || 0) > 0)).length

  const transferenciaTotal = useMemo(() => {
    return pedidosValidos.reduce((acc, p) => acc + obtenerMontosPorMetodo(p).transferencia, 0)
  }, [pedidosValidos])
  const transferenciaCount = pedidosValidos.filter((p) => p.metodoPago === 'transferencia' || (p.metodoPago === 'mixto' && (p.montoTransferencia || 0) > 0)).length

  // ── Modalidades de entrega ───────────────────────────

  const deliveryTotal = useMemo(() => {
    return pedidosValidos.filter((p) => p.tipoEntrega === 'delivery').reduce((acc, p) => acc + p.total, 0)
  }, [pedidosValidos])
  const deliveryCount = pedidosValidos.filter((p) => p.tipoEntrega === 'delivery').length

  const retiroTotal = useMemo(() => {
    return pedidosValidos.filter((p) => p.tipoEntrega === 'retiro').reduce((acc, p) => acc + p.total, 0)
  }, [pedidosValidos])
  const retiroCount = pedidosValidos.filter((p) => p.tipoEntrega === 'retiro').length

  const localTotal = useMemo(() => {
    return pedidosValidos.filter((p) => p.tipoEntrega === 'consumo_local').reduce((acc, p) => acc + p.total, 0)
  }, [pedidosValidos])
  const localCount = pedidosValidos.filter((p) => p.tipoEntrega === 'consumo_local').length

  // Pedidos cancelados
  const canceladosCount = pedidosDelDia.filter((p) => p.estado === 'cancelado').length
  const canceladosMonto = pedidosDelDia.filter((p) => p.estado === 'cancelado').reduce((acc, p) => acc + p.total, 0)

  // Cantidad de envíos delivery (para la sección cadetes)
  const enviosDelivery = pedidosValidos.filter((p) => p.tipoEntrega === 'delivery' && (p.costoEnvio || 0) > 0)

  const ingresosCajaEfectivo = useMemo(() => {
    return movimientosCaja
      .filter((m) => m.tipo === 'ingreso' && m.origen_fondos === 'caja_efectivo')
      .reduce((acc, m) => acc + (Number(m.monto) || 0), 0)
  }, [movimientosCaja])

  const egresosCajaEfectivo = useMemo(() => {
    return movimientosCaja
      .filter((m) => m.tipo !== 'ingreso' && m.origen_fondos === 'caja_efectivo')
      .reduce((acc, m) => acc + (Number(m.monto) || 0), 0)
  }, [movimientosCaja])

  const pagosCadetesCajaEfectivo = useMemo(() => {
    return resumenCadetes.reduce((acc, c) => {
      const origenDefault: OrigenFondos = c.id === 'sin_asignar' ? 'aparte' : 'caja_efectivo'
      const origen = pagosCadetesOrigen[c.id] || origenDefault
      return origen === 'caja_efectivo' ? acc + c.total : acc
    }, 0)
  }, [resumenCadetes, pagosCadetesOrigen])

  // Efectivo a rendir: usa la caja inicial histórica del snapshot si se ve un turno pasado,
  // o la caja inicial del turno activo actual si se está en modo En Vivo.
  const cajaInicialEfectiva = cajaInicialHistorica !== null ? cajaInicialHistorica : (estadoTurno?.cajaInicial || 0)
  const efectivoARendir =
    cajaInicialEfectiva +
    efectivoTotal +
    totalConsumosPagadosActo +
    ingresosCajaEfectivo -
    pagosCadetesCajaEfectivo -
    egresosCajaEfectivo

  // Copiar reporte al portapapeles
  const copiarReporteAlPortapapeles = () => {
    const formattedDate = new Date(fechaSeleccionada + 'T00:00:00').toLocaleDateString('es-AR', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    })

    const desgloseCadetesTexto = resumenCadetes.length > 0
      ? resumenCadetes.map(c => {
          let str = `- ${c.nombre}: ${c.cantidadViajes} viajes (${formatearPrecio(c.recaudadoViajes)})`
          if (c.base > 0) str += ` + ${formatearPrecio(c.base)} base`
          if (c.extras && c.extras.length > 0) {
            c.extras.forEach(ext => {
              str += ` + ${formatearPrecio(ext.monto)} (${ext.motivo})`
            })
          }
          str += ` = *${formatearPrecio(c.total)}*`
          return str
        }).join('\n')
      : '- Sin entregas registradas'

    const desgloseConsumosPagadosTexto = consumosPagadosActo.length > 0
      ? consumosPagadosActo.map(c => {
          const cant = c.cantidad > 1 ? `${c.cantidad}x ` : ''
          const subtotal = c.total || (c.precio * c.cantidad)
          return `- ${c.persona_nombre}: ${cant}${c.producto_nombre} (${formatearPrecio(subtotal)})`
        }).join('\n')
      : '- Sin consumos pagados en el acto'

    const desgloseConsumosAnotadosTexto = consumosAnotadosSueldo.length > 0
      ? consumosAnotadosSueldo.map(c => {
          const cant = c.cantidad > 1 ? `${c.cantidad}x ` : ''
          const subtotal = c.total || (c.precio * c.cantidad)
          return `- ${c.persona_nombre}: ${cant}${c.producto_nombre} (${formatearPrecio(subtotal)})`
        }).join('\n')
      : null

    const mensaje = `*CIERRE DE CAJA - CHEFSY*
*Fecha:* ${formattedDate}
----------------------------------------
*Total Generado en la Noche:* ${formatearPrecio(totalGeneradoNoche)}${totalConsumosPagadosActo > 0 ? `\n  • Ventas Cocina: ${formatearPrecio(facturacionNetaPedidos)}\n  • Consumos Personal (en el acto): +${formatearPrecio(totalConsumosPagadosActo)}` : ''}
*Pedidos:* ${totalPedidos}
*Ticket Promedio:* ${formatearPrecio(ticketPromedio)}

*Estado de la Caja:*
- Cambio inicial: ${formatearPrecio(cajaInicialEfectiva)}
- Ventas en efectivo: ${formatearPrecio(efectivoTotal)}${totalConsumosPagadosActo > 0 ? `\n- Consumos pagados en el momento: +${formatearPrecio(totalConsumosPagadosActo)}` : ''}${ingresosCajaEfectivo > 0 ? `\n- Ingresos a caja: +${formatearPrecio(ingresosCajaEfectivo)}` : ''}${pagosCadetesCajaEfectivo > 0 ? `\n- Pagos a cadetes (de caja): -${formatearPrecio(pagosCadetesCajaEfectivo)}` : ''}${egresosCajaEfectivo > 0 ? `\n- Gastos y retiros (de caja): -${formatearPrecio(egresosCajaEfectivo)}` : ''}
- *Efectivo a rendir:* ${formatearPrecio(efectivoARendir)}

*Por Método de Pago:*
- Efectivo: ${formatearPrecio(efectivoTotal)} (${efectivoCount} ped.)
- Tarjeta: ${formatearPrecio(tarjetaTotal)} (${tarjetaCount} ped.)
- Transferencia: ${formatearPrecio(transferenciaTotal)} (${transferenciaCount} ped.)

*Por Modalidad:*
- Delivery: ${formatearPrecio(deliveryTotal)} (${deliveryCount} ped.)
- Retiro: ${formatearPrecio(retiroTotal)} (${retiroCount} ped.)
- Consumo Local: ${formatearPrecio(localTotal)} (${localCount} ped.)

*Pago y Liquidación a Cadetes (Total: ${formatearPrecio(totalPagoCadetesTotal)}):*
${desgloseCadetesTexto}

*Consumos del Personal Pagados en el Acto (Total: ${formatearPrecio(totalConsumosPagadosActo)}):*
${desgloseConsumosPagadosTexto}
${desgloseConsumosAnotadosTexto ? `
*Consumos Personal a Cuenta de Sueldo (Total: ${formatearPrecio(totalConsumosAnotadosSueldo)}):*
${desgloseConsumosAnotadosTexto}
` : ''}----------------------------------------
*Pedidos Cancelados:* ${canceladosCount} (${formatearPrecio(canceladosMonto)})
----------------------------------------
_Generado automáticamente desde Chefsy_`.trim()

    navigator.clipboard.writeText(mensaje)
      .then(() => {
        setCopiado(true)
        setTimeout(() => setCopiado(false), 2000)
      })
      .catch((err) => {
        console.error('Error al copiar al portapapeles:', err)
      })
  }

  // Copiar detalle completo de consumos del personal para WhatsApp/reporte
  const copiarConsumosAlPortapapeles = () => {
    if (consumosDelTurno.length === 0) return

    const formatearOperacion = (c: any) => {
      const d = new Date(c.fecha)
      const dias = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
      const diaSemana = !isNaN(d.getTime()) ? dias[d.getDay()] : 'Día'
      const diaNum = !isNaN(d.getTime()) ? String(d.getDate()).padStart(2, '0') : ''
      const mesNum = !isNaN(d.getTime()) ? String(d.getMonth() + 1).padStart(2, '0') : ''
      const hora = !isNaN(d.getTime()) ? String(d.getHours()).padStart(2, '0') : ''
      const min = !isNaN(d.getTime()) ? String(d.getMinutes()).padStart(2, '0') : ''
      const fechaTexto = !isNaN(d.getTime()) ? `${diaSemana} ${diaNum}/${mesNum} ${hora}:${min} hs` : c.fecha

      const cant = c.cantidad > 1 ? `${c.cantidad}x ` : ''
      const subtotal = c.total || (c.precio * c.cantidad)
      return `• ${c.persona_nombre} | ${cant}${c.producto_nombre} (${formatearPrecio(subtotal)}) | ${fechaTexto}`
    }

    const anotadosTexto = consumosAnotadosSueldo.length > 0
      ? consumosAnotadosSueldo.map(formatearOperacion).join('\n')
      : '• Sin consumos anotados a cuenta de sueldo'

    const pagadosTexto = consumosPagadosActo.length > 0
      ? consumosPagadosActo.map(formatearOperacion).join('\n')
      : '• Sin consumos abonados en el acto'

    const totalGeneralConsumos = totalConsumosAnotadosSueldo + totalConsumosPagadosActo

    const formattedDate = new Date(fechaSeleccionada + 'T00:00:00').toLocaleDateString('es-AR', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    })

    const mensaje = `*📋 DETALLE DE CONSUMOS DEL PERSONAL - CHEFSY*
*Fecha de Turno:* ${formattedDate}
----------------------------------------
*📌 ANOTADOS (A CUENTA DE SUELDO / PENDIENTES):*
${anotadosTexto}
*Subtotal a descontar de sueldos:* ${formatearPrecio(totalConsumosAnotadosSueldo)}

----------------------------------------
*💵 ABONADOS EN EL ACTO:*
${pagadosTexto}
*Subtotal abonado en el momento:* ${formatearPrecio(totalConsumosPagadosActo)}

----------------------------------------
*TOTAL GENERAL CONSUMOS:* ${formatearPrecio(totalGeneralConsumos)}
----------------------------------------
_Generado automáticamente desde Chefsy_`.trim()

    navigator.clipboard.writeText(mensaje)
      .then(() => {
        setCopiadoConsumos(true)
        setTimeout(() => setCopiadoConsumos(false), 2000)
      })
      .catch((err) => {
        console.error('Error al copiar consumos:', err)
      })
  }

  // Finalizar el turno (Archivar pedidos con asistente de verificación)
  const manejarFinalizarTurno = async () => {
    if (pedidosFiltradosPorTurno.length === 0) {
      const confirmacion = window.confirm(
        '¿Estás seguro de que deseas FINALIZAR EL TURNO?\n\n' +
        'Esto archivará todos los pedidos que estén actualmente visibles en la pantalla (dashboard, pedidos y cadetería) ' +
        'para dejar el panel limpio para el próximo turno.\n\n' +
        'Los pedidos no se borrarán de la base de datos; podrás consultarlos en cualquier momento seleccionando esta fecha en esta misma pantalla.'
      )
      if (confirmacion) {
        await finalizarTurno().catch(() => { /* El contexto muestra el aviso de cierre fallido. */ })
      }
      return
    }
    setModalVerificacionAbierto(true)
  }

  const manejarIniciarTurno = async (e: React.FormEvent) => {
    e.preventDefault()
    if (guardandoTurno) return
    const monto = Number(cajaInicialInput)
    if (isNaN(monto) || monto < 0) return
    setGuardandoTurno(true)
    try {
      const exito = await iniciarTurno(monto, tipoTurnoInput)
      if (exito) {
        setModalInicioAbierto(false)
        setCajaInicialInput('')
      }
    } finally {
      setGuardandoTurno(false)
    }
  }

  // Porcentajes para barras visuales
  const totalMetodos = efectivoTotal + tarjetaTotal + transferenciaTotal
  const pctEfectivo = totalMetodos > 0 ? (efectivoTotal / totalMetodos) * 100 : 0
  const pctTarjeta = totalMetodos > 0 ? (tarjetaTotal / totalMetodos) * 100 : 0
  const pctTransf = totalMetodos > 0 ? (transferenciaTotal / totalMetodos) * 100 : 0

  return (
    <div className="space-y-6 w-full pb-10">
      
      {/* Selector de fecha, cabecera y botón de finalizar turno */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#252525] p-5 rounded-2xl border border-slate-100 dark:border-[#3d3d3d] shadow-sm">
        <div className="flex items-center gap-3.5">
          <div className="p-2.5 bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 rounded-2xl shrink-0">
            <Wallet size={22} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-800 dark:text-[#e6e6e6] leading-tight">Cierre de Caja</h1>
            <p className="text-xs text-gray-400 dark:text-[#686868]">Resumen y métricas de facturación diaria</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* Selector Modo Origen de Datos */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#2f2f2f] p-1 rounded-xl border border-slate-200 dark:border-[#4d4d4d] text-xs">
            <button
              onClick={() => setModoOrigen('en_vivo')}
              className={cn(
                "px-2.5 py-1 rounded-lg font-bold transition-all flex items-center gap-1.5",
                modoOrigen === 'en_vivo'
                  ? "bg-emerald-500 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-800"
              )}
            >
              <Zap size={14} />
              <span>En Vivo ({pedidos.filter(p => !p.archivado).length})</span>
            </button>
            <button
              onClick={() => setModoOrigen('fecha')}
              className={cn(
                "px-2.5 py-1 rounded-lg font-bold transition-all flex items-center gap-1.5",
                modoOrigen === 'fecha'
                  ? "bg-emerald-500 text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-800"
              )}
            >
              <Calendar size={14} />
              <span>Por Fecha</span>
            </button>
          </div>

          {modoOrigen === 'fecha' && (
            <div className="flex items-center gap-2 border border-slate-200 dark:border-[#4d4d4d] rounded-lg px-3 py-1.5 bg-slate-50 dark:bg-[#2f2f2f]">
              <Calendar size={16} className="text-slate-400 dark:text-[#686868]" />
              <input
                type="date"
                value={fechaSeleccionada}
                onChange={(e) => setFechaSeleccionada(e.target.value)}
                className="bg-transparent border-none text-sm outline-none text-slate-700 dark:text-[#e6e6e6] font-semibold cursor-pointer"
              />
            </div>
          )}

          <button
            onClick={abrirModalIniciarTurno}
            disabled={estadoTurno.activo}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer",
              estadoTurno.activo
                ? "bg-slate-100 text-slate-500 dark:bg-[#333] dark:text-[#888] cursor-not-allowed border border-slate-200 dark:border-slate-800"
                : "bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/50 active:scale-95"
            )}
          >
            <Play size={16} />
            {estadoTurno.activo ? (estadoTurno.tipoTurno === 'prueba' ? 'Turno Prueba activo' : 'Turno Noche activo') : 'Iniciar Turno'}
          </button>
          <button
            onClick={abrirModalIniciarTurnoPrueba}
            disabled={estadoTurno.activo}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer",
              estadoTurno.activo
                ? "bg-slate-100 text-slate-500 dark:bg-[#333] dark:text-[#888] cursor-not-allowed border border-slate-200 dark:border-slate-800"
                : "bg-purple-50 dark:bg-purple-950/30 hover:bg-purple-100 dark:hover:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 active:scale-95"
            )}
            title="Iniciar turno de prueba aislado para testing de errores sin afectar estadísticas ni la tienda online"
          >
            <FlaskConical size={16} />
            Iniciar Turno de Prueba
          </button>
          <Link
            href="/auditoria"
            className="bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 px-3.5 py-2 rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95 flex items-center gap-1.5"
            title="Abrir el resumen completo de la noche (vista del jefe)"
          >
            <ShieldCheck size={16} />
            Control de la Noche
          </Link>
          <button
            onClick={() => setModalVerificacionAbierto(true)}
            disabled={pedidosFiltradosPorTurno.length === 0}
            className="bg-slate-100 dark:bg-[#333] hover:bg-slate-200 dark:hover:bg-[#404040] disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#444] px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95 flex items-center gap-1.5 cursor-pointer"
            title="Revisar transferencias, contar la plata de la caja y corregir métodos de pago"
          >
            <CheckCheck size={16} />
            Verificar Caja
          </button>
          <button
            onClick={manejarFinalizarTurno}
            disabled={!estadoTurno.activo && pedidos.filter((p) => !p.archivado).length === 0}
            className="bg-red-50 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/50 disabled:opacity-50 disabled:cursor-not-allowed text-red-700 dark:text-red-400 border border-red-200 dark:border-red-900/50 px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95 flex items-center gap-1.5 cursor-pointer"
            title="Archiva todos los pedidos del panel activo para arrancar un nuevo turno limpio"
          >
            Finalizar Turno
          </button>
        </div>
      </div>

      {/* Alerta Destacada: Turno de Prueba Activo */}
      {estadoTurno.activo && estadoTurno.tipoTurno === 'prueba' && (
        <div className="bg-purple-900 border border-purple-700 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-white shadow-lg animate-in fade-in slide-in-from-top-2">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-purple-700 text-purple-200 rounded-xl shrink-0 mt-0.5 sm:mt-0 shadow-sm">
              <FlaskConical size={22} />
            </div>
            <div>
              <h4 className="text-sm font-extrabold uppercase tracking-wider text-purple-200 flex items-center gap-2">
                Modo Turno de Prueba Activo
                <span className="text-[10px] bg-purple-800 px-2 py-0.5 rounded-full border border-purple-600 font-bold">
                  SANDBOX AISLADO
                </span>
              </h4>
              <p className="text-xs text-purple-200/90 mt-1 font-medium leading-relaxed">
                Estás en un turno de prueba para verificar errores. Los pedidos y acciones creados aquí <strong>no afectarán</strong> las estadísticas mensuales, el historial de cierres diarios ni las métricas de productos. La <strong>tienda online pública está cerrada</strong> para clientes reales.
              </p>
            </div>
          </div>
          <button
            onClick={manejarFinalizarTurno}
            className="px-4 py-2.5 bg-purple-600 hover:bg-purple-500 active:scale-95 text-white text-xs font-black rounded-xl transition-all shadow-sm shrink-0 cursor-pointer"
          >
            Finalizar Turno de Prueba
          </button>
        </div>
      )}

      {/* Alerta de Turno Pendiente de Fecha Anterior */}
      {infoTurnoPendiente && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-amber-500 text-white rounded-xl shrink-0 mt-0.5 sm:mt-0 shadow-sm">
              <AlertTriangle size={20} />
            </div>
            <div>
              <h4 className="text-sm font-bold text-amber-900 dark:text-amber-300">
                Turno anterior sin finalizar ({infoTurnoPendiente.fechaPendiente})
              </h4>
              <p className="text-xs text-amber-800/90 dark:text-amber-400/90 mt-0.5 font-medium">
                Tenés <strong className="text-amber-950 dark:text-amber-200">{infoTurnoPendiente.cantidad} pedidos en vivo</strong> sin archivar por <strong className="text-amber-950 dark:text-amber-200">{formatearPrecio(infoTurnoPendiente.totalMonto)}</strong> pertenecientes a una fecha previa.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
            <button
              onClick={() => {
                if (infoTurnoPendiente.fechaPendiente) setFechaSeleccionada(infoTurnoPendiente.fechaPendiente)
                setModoOrigen('fecha')
              }}
              className="px-3 py-2 text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white rounded-xl shadow-sm transition-all flex items-center gap-1.5"
            >
              <Calendar size={14} />
              Ver Cierre de esa Fecha {infoTurnoPendiente.fechaPendiente ? `(${infoTurnoPendiente.fechaPendiente})` : ''}
            </button>
            <button
              onClick={manejarFinalizarTurno}
              className="px-3 py-2 text-xs font-bold bg-red-600 hover:bg-red-700 text-white rounded-xl shadow-sm transition-all flex items-center gap-1.5"
            >
              Finalizar Turno Anterior
            </button>
          </div>
        </div>
      )}

      {/* Selector de Tabs y Filtro de Turno */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-[#3d3d3d] pb-1">
        <div className="flex">
          <button
            onClick={() => setTabActual('calculadora')}
            className={cn(
              "px-4 py-3 text-sm font-bold transition-all border-b-2",
              tabActual === 'calculadora' 
                ? "border-emerald-500 text-emerald-600 dark:text-emerald-400" 
                : "border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300"
            )}
          >
            Calculadora en Vivo
          </button>
          <button
            onClick={() => setTabActual('metricas')}
            className={cn(
              "px-4 py-3 text-sm font-bold transition-all border-b-2 flex items-center gap-2",
              tabActual === 'metricas' 
                ? "border-emerald-500 text-emerald-600 dark:text-emerald-400" 
                : "border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300"
            )}
          >
            <BarChart3 size={16} />
            Métricas Históricas
          </button>
        </div>

        {/* Filtro por Turno (solo visible en Calculadora en modo histórico por fecha) */}
        {tabActual === 'calculadora' && modoOrigen === 'fecha' && (
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#282828] p-1 rounded-xl border border-slate-200 dark:border-[#3d3d3d] text-xs self-start sm:self-auto mb-2 sm:mb-0">
            <button
              onClick={() => setFiltroTurno('todos')}
              className={cn(
                "px-2.5 py-1 rounded-lg font-bold transition-all",
                filtroTurno === 'todos'
                  ? "bg-white dark:bg-[#383838] text-slate-800 dark:text-slate-100 shadow-sm"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              )}
            >
              Todos los Pedidos
            </button>
            <button
              onClick={() => setFiltroTurno('noche')}
              className={cn(
                "px-2.5 py-1 rounded-lg font-bold transition-all flex items-center gap-1",
                filtroTurno === 'noche'
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              )}
            >
              <Moon size={13} />
              Turno Noche
            </button>
          </div>
        )}
      </div>

      {tabActual === 'metricas' ? (
        <ErrorBoundary contexto="Cierre Caja - Métricas Históricas">
          <MetricasHistoricas />
        </ErrorBoundary>
      ) : (
        <div className={`space-y-6 transition-all duration-300 ${cargando ? 'opacity-40 pointer-events-none' : ''}`}>

        {/* Tarjeta Principal de Facturación NETA */}
        <div className="bg-gradient-to-br from-chefsy-800 to-chefsy-600 rounded-3xl p-6 text-white shadow-md relative overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="absolute top-0 right-0 opacity-10 pointer-events-none transform translate-x-1/6 -translate-y-1/6">
            <DollarSign size={200} />
          </div>
          <div className="relative z-10 space-y-1">
            <span className="text-xs text-chefsy-100 uppercase tracking-widest font-bold">Total Generado en la Noche</span>
            <p className="text-4xl font-black">{formatearPrecio(totalGeneradoNoche)}</p>
            <p className="text-xs text-chefsy-100 font-medium">
              {formatearPrecio(facturacionNetaPedidos)} ventas local
              {totalConsumosPagadosActo > 0 && ` + ${formatearPrecio(totalConsumosPagadosActo)} consumos personal en el acto`}
              {' '}({formatearPrecio(facturacionBruta)} bruto − {formatearPrecio(totalCostosEnvio)} envíos)
            </p>
          </div>
          <div className="relative z-10 flex flex-wrap items-center gap-2.5">
            <button
              onClick={copiarReporteAlPortapapeles}
              disabled={totalPedidos === 0 && canceladosCount === 0 && consumosDelTurno.length === 0}
              className={`px-4 py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                copiado
                  ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                  : 'bg-white hover:bg-chefsy-50 text-chefsy-800'
              }`}
            >
              {copiado ? (
                <>
                  <Check size={14} /> ¡Reporte Copiado!
                </>
              ) : (
                <>
                  <Copy size={14} /> Copiar Reporte de Caja
                </>
              )}
            </button>

            <button
              onClick={copiarConsumosAlPortapapeles}
              disabled={consumosDelTurno.length === 0}
              className={`px-4 py-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-sm active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                copiadoConsumos
                  ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                  : 'bg-chefsy-700/90 hover:bg-chefsy-700 text-white border border-white/20'
              }`}
              title="Copiar mensaje detallando lo que deben los empleados (anotados) y lo que abonaron en el acto"
            >
              {copiadoConsumos ? (
                <>
                  <Check size={14} /> ¡Consumos Copiados!
                </>
              ) : (
                <>
                  <Coffee size={14} /> Copiar Consumos Personal
                </>
              )}
            </button>
          </div>
        </div>

        {/* Tarjeta Extra: Efectivo que debería haber en caja */}
        <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-emerald-800 dark:text-emerald-500 uppercase tracking-wider mb-1">Efectivo que debería haber en caja</p>
            <p className="text-2xl font-black text-emerald-900 dark:text-emerald-400">{formatearPrecio(efectivoARendir)}</p>
          </div>
          <div className="sm:text-right text-xs text-emerald-700 dark:text-emerald-400 font-medium space-y-0.5">
            <p>Cambio inicial: {formatearPrecio(cajaInicialEfectiva)}</p>
            <p>Ventas en efectivo: +{formatearPrecio(efectivoTotal)}</p>
            {totalConsumosPagadosActo > 0 && (
              <p className="font-bold text-emerald-800 dark:text-emerald-300">
                Consumos pagados en el momento: +{formatearPrecio(totalConsumosPagadosActo)}
              </p>
            )}
            {ingresosCajaEfectivo > 0 && (
              <p className="font-bold text-emerald-800 dark:text-emerald-300">
                Ingresos a caja: +{formatearPrecio(ingresosCajaEfectivo)}
              </p>
            )}
            {pagosCadetesCajaEfectivo > 0 && (
              <p className="font-bold text-rose-700 dark:text-rose-400">
                Pagos a cadetes (de caja): -{formatearPrecio(pagosCadetesCajaEfectivo)}
              </p>
            )}
            {egresosCajaEfectivo > 0 && (
              <p className="font-bold text-rose-700 dark:text-rose-400">
                Gastos y retiros (de caja): -{formatearPrecio(egresosCajaEfectivo)}
              </p>
            )}
          </div>
        </div>

        {/* Métricas secundarias */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-[#252525] border border-slate-100 dark:border-[#3d3d3d] shadow-sm rounded-2xl p-4 flex items-center gap-4">
            <div className="bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 p-3 rounded-xl">
              <Calendar size={24} />
            </div>
            <div>
              <p className="text-xs text-gray-400 dark:text-[#686868] font-medium">Pedidos Realizados</p>
              <p className="text-xl font-bold text-gray-800 dark:text-[#e6e6e6]">{totalPedidos} pedidos</p>
            </div>
          </div>
          <div className="bg-white dark:bg-[#252525] border border-slate-100 dark:border-[#3d3d3d] shadow-sm rounded-2xl p-4 flex items-center gap-4">
            <div className="bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 p-3 rounded-xl">
              <TrendingUp size={24} />
            </div>
            <div>
              <p className="text-xs text-gray-400 dark:text-[#686868] font-medium">Ticket Promedio</p>
              <p className="text-xl font-bold text-gray-800 dark:text-[#e6e6e6]">{formatearPrecio(ticketPromedio)}</p>
            </div>
          </div>
          {/* Pago a Cadetes */}
          <div className="bg-white dark:bg-[#252525] border border-slate-100 dark:border-[#3d3d3d] shadow-sm rounded-2xl p-4 flex items-center gap-4">
            <div className="bg-orange-50 dark:bg-orange-950/30 text-orange-600 dark:text-orange-400 p-3 rounded-xl">
              <Bike size={24} />
            </div>
            <div>
              <p className="text-xs text-gray-400 dark:text-[#686868] font-medium">Pago a Cadetes (Viajes + Base)</p>
              <p className="text-xl font-bold text-orange-600 dark:text-orange-400">{formatearPrecio(totalPagoCadetesTotal)}</p>
              <p className="text-[10px] text-gray-400 dark:text-[#686868]">
                {deliveryCount} envíos • Base: {formatearPrecio(montoBaseCadete)}
              </p>
            </div>
          </div>
        </div>

        {/* Desglose por Método de Pago */}
        <section className="bg-white dark:bg-[#252525] border border-slate-100 dark:border-[#3d3d3d] shadow-sm rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-gray-800 dark:text-[#e6e6e6] border-b border-slate-100 dark:border-[#3d3d3d] pb-2 flex items-center gap-2">
            <CreditCard size={16} className="text-chefsy dark:text-chefsy-400" />
            <span>Facturación por Método de Pago</span>
          </h2>
          
          {totalPedidos === 0 ? (
            <p className="text-xs text-gray-400 dark:text-[#686868] text-center py-6">
              {cargando ? 'Cargando registros...' : 'No hay registros de facturación para la fecha seleccionada.'}
            </p>
          ) : (
            <div className="space-y-4">
              {/* Efectivo */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="flex items-center gap-1.5 text-gray-600 dark:text-[#a8a8a8]">
                    <DollarSign size={14} className="text-emerald-500" /> Efectivo ({efectivoCount} ped.)
                  </span>
                  <span className="text-gray-900 dark:text-[#e6e6e6]">{formatearPrecio(efectivoTotal)}</span>
                </div>
                <div className="h-2 bg-slate-100 dark:bg-[#3a3a3a] rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full transition-all duration-500" style={{ width: `${pctEfectivo}%` }} />
                </div>
              </div>

              {/* Tarjeta */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="flex items-center gap-1.5 text-gray-600 dark:text-[#a8a8a8]">
                    <CreditCard size={14} className="text-blue-500" /> Tarjeta / Débito ({tarjetaCount} ped.)
                  </span>
                  <span className="text-gray-900 dark:text-[#e6e6e6]">{formatearPrecio(tarjetaTotal)}</span>
                </div>
                <div className="h-2 bg-slate-100 dark:bg-[#3a3a3a] rounded-full overflow-hidden">
                  <div className="h-full bg-blue-500 rounded-full transition-all duration-500" style={{ width: `${pctTarjeta}%` }} />
                </div>
              </div>

              {/* Transferencia */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="flex items-center gap-1.5 text-gray-600 dark:text-[#a8a8a8]">
                    <Landmark size={14} className="text-indigo-500" /> Transferencia ({transferenciaCount} ped.)
                  </span>
                  <span className="text-gray-900 dark:text-[#e6e6e6]">{formatearPrecio(transferenciaTotal)}</span>
                </div>
                <div className="h-2 bg-slate-100 dark:bg-[#3a3a3a] rounded-full overflow-hidden">
                  <div className="h-full bg-indigo-500 rounded-full transition-all duration-500" style={{ width: `${pctTransf}%` }} />
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Desglose por Modalidad de Entrega */}
        <section className="bg-white dark:bg-[#252525] border border-slate-100 dark:border-[#3d3d3d] shadow-sm rounded-2xl p-5 space-y-4">
          <h2 className="text-sm font-bold text-gray-800 dark:text-[#e6e6e6] border-b border-slate-100 dark:border-[#3d3d3d] pb-2">Facturación por Modalidad</h2>
          
          {totalPedidos === 0 ? (
            <p className="text-xs text-gray-400 dark:text-[#686868] text-center py-6">
              {cargando ? 'Cargando registros...' : 'No hay registros de facturación para la fecha seleccionada.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* Delivery */}
              <div className="bg-slate-50/50 dark:bg-[#2f2f2f] p-4 rounded-xl border border-slate-100 dark:border-[#3d3d3d] text-center space-y-1">
                <Bike size={20} className="text-blue-600 dark:text-blue-400 mx-auto" />
                <p className="text-[10px] text-gray-400 dark:text-[#686868] font-bold uppercase tracking-wider">Delivery</p>
                <p className="text-lg font-bold text-slate-800 dark:text-[#e6e6e6]">{formatearPrecio(deliveryTotal)}</p>
                <p className="text-[10px] text-gray-400 dark:text-[#686868]">{deliveryCount} envíos</p>
              </div>

              {/* Retiro */}
              <div className="bg-slate-50/50 dark:bg-[#2f2f2f] p-4 rounded-xl border border-slate-100 dark:border-[#3d3d3d] text-center space-y-1">
                <Store size={20} className="text-amber-600 dark:text-amber-400 mx-auto" />
                <p className="text-[10px] text-gray-400 dark:text-[#686868] font-bold uppercase tracking-wider">Retiro Local</p>
                <p className="text-lg font-bold text-slate-800 dark:text-[#e6e6e6]">{formatearPrecio(retiroTotal)}</p>
                <p className="text-[10px] text-gray-400 dark:text-[#686868]">{retiroCount} retiros</p>
              </div>

              {/* Local */}
              <div className="bg-slate-50/50 dark:bg-[#2f2f2f] p-4 rounded-xl border border-slate-100 dark:border-[#3d3d3d] text-center space-y-1">
                <UtensilsCrossed size={20} className="text-purple-600 dark:text-purple-400 mx-auto" />
                <p className="text-[10px] text-gray-400 dark:text-[#686868] font-bold uppercase tracking-wider">Consumo Local</p>
                <p className="text-lg font-bold text-slate-800 dark:text-[#e6e6e6]">{formatearPrecio(localTotal)}</p>
                <p className="text-[10px] text-gray-400 dark:text-[#686868]">{localCount} servidos</p>
              </div>
            </div>
          )}
        </section>

        {/* Liquidación Individual por Cadete */}
        <section className="bg-white dark:bg-[#252525] border border-slate-100 dark:border-[#3d3d3d] shadow-sm rounded-2xl p-5 space-y-4">
          <div className="border-b border-slate-100 dark:border-[#3d3d3d] pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Bike size={18} className="text-orange-500" />
              <div>
                <h2 className="text-sm font-bold text-gray-800 dark:text-[#e6e6e6]">
                  Liquidación a Cadetes (Viajes + Base + Extras)
                </h2>
                <p className="text-[11px] text-slate-400">
                  Elegí cómo se paga cada cadete. Solo los pagos «De caja» se descuentan del efectivo a rendir.
                </p>
              </div>
            </div>
            
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setCadeteParaPagoExtra(null)
                  setModalPagoExtraAbierto(true)
                }}
                className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold px-3 py-1.5 rounded-xl transition-all shadow-sm active:scale-95 cursor-pointer"
              >
                <Plus size={14} />
                <span>+ Sumar Dinero / Viaje Extra</span>
              </button>

              <span className="text-xs font-extrabold text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/40 px-2.5 py-1 rounded-lg border border-orange-200 dark:border-orange-900/30">
                Total: {formatearPrecio(totalPagoCadetesTotal)}
              </span>
            </div>
          </div>
          
          {resumenCadetes.length === 0 ? (
            <p className="text-xs text-gray-400 dark:text-[#686868] text-center py-4">
              {cargando ? 'Cargando...' : 'No hay envíos ni pagos extras registrados a cadetes en la fecha seleccionada.'}
            </p>
          ) : (
            <div className="space-y-3">
              {resumenCadetes.map((c) => (
                <div key={c.id} className="bg-slate-50 dark:bg-[#2f2f2f] p-3.5 rounded-xl border border-slate-100 dark:border-[#3d3d3d] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-extrabold text-slate-800 dark:text-[#e6e6e6]">
                        {c.nombre}
                      </p>
                      <span className="text-[10px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded-md">
                        {c.cantidadViajes} {c.cantidadViajes === 1 ? 'viaje' : 'viajes'}
                      </span>
                      {c.id !== 'sin_asignar' && (
                        <button
                          type="button"
                          onClick={() => {
                            setCadeteParaPagoExtra(c.id)
                            setModalPagoExtraAbierto(true)
                          }}
                          className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-0.5"
                        >
                          <Plus size={11} /> Extra
                        </button>
                      )}
                    </div>

                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Recaudado por viajes: <span className="font-semibold text-slate-700 dark:text-slate-300">{formatearPrecio(c.recaudadoViajes)}</span>
                      {c.base > 0 && <> • Base fija: <span className="font-semibold text-amber-600 dark:text-amber-400">+{formatearPrecio(c.base)}</span></>}
                    </p>

                    {/* Desglose de Pagos Extras (Carnicería, Insumos, etc.) */}
                    {c.extras && c.extras.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {c.extras.map(ext => (
                          <div
                            key={ext.id}
                            className="inline-flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 px-2 py-0.5 rounded-lg text-[11px] font-semibold"
                          >
                            <span>+{formatearPrecio(ext.monto)} <span className="font-normal opacity-90">({ext.motivo})</span></span>
                            <button
                              type="button"
                              onClick={() => handleEliminarPagoExtra(ext.id)}
                              title="Eliminar este pago extra"
                              className="text-emerald-500 hover:text-rose-500 transition-colors cursor-pointer ml-0.5"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="sm:text-right border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-200 dark:border-slate-700 shrink-0 flex flex-col sm:items-end gap-1.5">
                    <div>
                      <span className="text-[9px] uppercase font-bold text-slate-400 tracking-wider block">Total a Pagar</span>
                      <span className="text-base font-black text-emerald-600 dark:text-emerald-400">{formatearPrecio(c.total)}</span>
                    </div>
                    {c.id !== 'sin_asignar' && (
                      <div className="flex flex-col sm:items-end gap-1">
                        <span className="text-[10px] text-slate-400 font-semibold">¿De dónde sale el pago?</span>
                        <div className="inline-flex items-center gap-1 bg-white dark:bg-[#232323] p-0.5 rounded-lg border border-slate-200 dark:border-[#444]">
                          {([
                            {
                              key: 'caja_efectivo',
                              label: 'De caja ($)',
                              title: 'Sale del efectivo de la caja (se descuenta de la plata a rendir)',
                            },
                            {
                              key: 'transferencia',
                              label: 'Transferencia',
                              title: 'Se paga por transferencia o Mercado Pago (no sale del efectivo de caja)',
                            },
                            {
                              key: 'aparte',
                              label: 'Plata aparte',
                              title: 'Se paga con plata aparte o fuera de la caja del turno (no descuenta efectivo)',
                            },
                          ] as const).map((opt) => {
                            const actual = pagosCadetesOrigen[c.id] || 'caja_efectivo'
                            const activo = actual === opt.key
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                title={opt.title}
                                onClick={() => handleCambiarOrigenCadete(c.id, opt.key)}
                                className={cn(
                                  'px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer',
                                  activo
                                    ? opt.key === 'caja_efectivo'
                                      ? 'bg-emerald-600 text-white shadow-xs'
                                      : opt.key === 'transferencia'
                                      ? 'bg-indigo-600 text-white shadow-xs'
                                      : 'bg-slate-600 text-white shadow-xs'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                                )}
                              >
                                {opt.label}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Gastos, Retiros e Ingresos de Caja */}
        <section className="bg-white dark:bg-[#252525] border border-slate-100 dark:border-[#3d3d3d] shadow-sm rounded-2xl p-5 space-y-4">
          <div className="border-b border-slate-100 dark:border-[#3d3d3d] pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ArrowDownCircle size={18} className="text-rose-500" />
              <div>
                <h2 className="text-sm font-bold text-gray-800 dark:text-[#e6e6e6]">
                  Gastos, Retiros e Ingresos de Caja
                </h2>
                <p className="text-[11px] text-gray-400 dark:text-[#777]">
                  Anotá compras de la noche, retiros de Fran o plata de cambio que entra para que la caja cierre justo.
                </p>
              </div>
            </div>
            {migracionAuditoriaPendiente && (
              <span
                className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50"
                title="Falta aplicar la migración 008_auditoria_nocturna.sql en Supabase"
              >
                Gastos y retiros aún no habilitados en este local
              </span>
            )}
          </div>

          <form onSubmit={handleAgregarMovimientoCaja} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 bg-slate-50 dark:bg-[#2f2f2f] p-3.5 rounded-xl border border-slate-100 dark:border-[#3d3d3d]">
            <select
              value={nuevoMovTipo}
              onChange={(e) => setNuevoMovTipo(e.target.value as TipoMovimientoCaja)}
              className="sm:col-span-2 bg-white dark:bg-[#222] border border-slate-200 dark:border-[#444] rounded-lg px-2.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="egreso">Gasto del día</option>
              <option value="proveedor">Pago a proveedor</option>
              <option value="adelanto_sueldo">Adelanto a empleado</option>
              <option value="retiro_dueno">Retiro de Fran</option>
              <option value="ingreso">Entrada a caja / Cambio</option>
            </select>

            <input
              type="text"
              value={nuevoMovCategoria}
              onChange={(e) => setNuevoMovCategoria(e.target.value)}
              placeholder="Rubro (ej: Hielo, Insumos)"
              className="sm:col-span-2 bg-white dark:bg-[#222] border border-slate-200 dark:border-[#444] rounded-lg px-2.5 py-2 text-xs text-slate-700 dark:text-slate-200 outline-none"
            />

            <input
              type="text"
              required
              value={nuevoMovConcepto}
              onChange={(e) => setNuevoMovConcepto(e.target.value)}
              placeholder="Detalle (ej: 3 bolsas de hielo)"
              className="sm:col-span-3 bg-white dark:bg-[#222] border border-slate-200 dark:border-[#444] rounded-lg px-2.5 py-2 text-xs text-slate-700 dark:text-slate-200 outline-none"
            />

            <input
              type="number"
              required
              min="1"
              step="1"
              value={nuevoMovMonto}
              onChange={(e) => setNuevoMovMonto(e.target.value)}
              placeholder="Monto ($)"
              className="sm:col-span-2 bg-white dark:bg-[#222] border border-slate-200 dark:border-[#444] rounded-lg px-2.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none"
            />

            <select
              value={nuevoMovOrigen}
              onChange={(e) => setNuevoMovOrigen(e.target.value as OrigenFondos)}
              className="sm:col-span-2 bg-white dark:bg-[#222] border border-slate-200 dark:border-[#444] rounded-lg px-2.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="caja_efectivo">
                {nuevoMovTipo === 'ingreso' ? 'Entra a caja (efectivo)' : 'Sale de caja (efectivo)'}
              </option>
              <option value="transferencia">Transferencia (no toca caja)</option>
              <option value="aparte">Plata aparte (no toca caja)</option>
            </select>

            <button
              type="submit"
              disabled={guardandoMov || migracionAuditoriaPendiente}
              className="sm:col-span-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg px-3 py-2 text-xs font-black flex items-center justify-center gap-1 cursor-pointer transition-colors"
              title="Registrar movimiento"
            >
              <Plus size={14} />
              <span className="sm:hidden">Agregar</span>
            </button>
          </form>

          {movimientosCaja.length === 0 ? (
            <p className="text-xs text-gray-400 dark:text-[#686868] text-center py-3">
              No hay gastos, retiros ni ingresos anotados en esta fecha.
            </p>
          ) : (
            <div className="space-y-2">
              {movimientosCaja.map((m) => {
                const esIngreso = m.tipo === 'ingreso'
                return (
                  <div
                    key={m.id}
                    className="bg-slate-50 dark:bg-[#2f2f2f] p-3 rounded-xl border border-slate-100 dark:border-[#3d3d3d] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={cn(
                          'p-2 rounded-lg shrink-0',
                          esIngreso
                            ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
                            : 'bg-rose-100 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400'
                        )}
                      >
                        {esIngreso ? <ArrowUpCircle size={16} /> : <ArrowDownCircle size={16} />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-bold text-slate-800 dark:text-[#e6e6e6] truncate">
                            {m.concepto}
                          </p>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-200 dark:bg-[#404040] text-slate-600 dark:text-slate-300">
                            {m.categoria}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300">
                            {m.origen_fondos === 'caja_efectivo'
                              ? 'Efectivo de caja'
                              : m.origen_fondos === 'transferencia'
                              ? 'Transferencia'
                              : 'Plata aparte'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {etiquetaTipoMovimiento(m.tipo)}
                          {m.creado_por ? ` • Por ${m.creado_por}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={cn(
                          'text-sm font-black',
                          esIngreso ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        )}
                      >
                        {esIngreso ? '+' : '-'}
                        {formatearPrecio(m.monto)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleEliminarMovimientoCaja(m.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                        title="Eliminar movimiento"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* Consumos del Personal en el Turno */}
        <section className="bg-white dark:bg-[#252525] border border-slate-100 dark:border-[#3d3d3d] shadow-sm rounded-2xl p-5 space-y-4">
          <div className="border-b border-slate-100 dark:border-[#3d3d3d] pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Coffee size={18} className="text-amber-500" />
              <div>
                <h2 className="text-sm font-bold text-gray-800 dark:text-[#e6e6e6]">
                  Consumos del Personal en el Turno
                </h2>
                <p className="text-[11px] text-gray-400 dark:text-[#777]">
                  Pedidos del equipo pagados en el acto o anotados para descuento de sueldo
                </p>
              </div>
            </div>
            
            <div className="flex items-center gap-2 flex-wrap">
              {totalConsumosPagadosActo > 0 && (
                <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-900/30">
                  Pagado en Caja: +{formatearPrecio(totalConsumosPagadosActo)}
                </span>
              )}
              {totalConsumosAnotadosSueldo > 0 && (
                <span className="text-xs font-extrabold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-lg border border-amber-200 dark:border-amber-900/30">
                  A Sueldo: {formatearPrecio(totalConsumosAnotadosSueldo)}
                </span>
              )}
            </div>
          </div>

          {consumosDelTurno.length === 0 ? (
            <p className="text-xs text-gray-400 dark:text-[#686868] text-center py-4">
              No hay consumos de personal registrados en este turno.
            </p>
          ) : (
            <div className="space-y-2.5">
              {consumosDelTurno.map((c) => {
                const esPagado = c.tipo_pago === 'pagado'
                const totalConsumo = c.total || (c.precio * c.cantidad)
                return (
                  <div
                    key={c.id}
                    className="bg-slate-50 dark:bg-[#2f2f2f] p-3 rounded-xl border border-slate-100 dark:border-[#3d3d3d] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={cn(
                          "p-2 rounded-lg shrink-0",
                          esPagado
                            ? "bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400"
                            : "bg-amber-100 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400"
                        )}
                      >
                        <Coffee size={16} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-800 dark:text-[#e6e6e6] truncate">
                          {c.persona_nombre}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {c.cantidad > 1 ? `${c.cantidad}x ` : ''}{c.producto_nombre}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={cn(
                          "text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md inline-block mb-0.5",
                          esPagado
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300"
                            : "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300"
                        )}
                      >
                        {esPagado ? 'Pagado en el acto' : 'Anotado sueldo'}
                      </span>
                      <p className="text-sm font-black text-slate-800 dark:text-[#e6e6e6]">
                        {formatearPrecio(totalConsumo)}
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* Pedidos Cancelados */}
        {canceladosCount > 0 && (
          <div className="bg-red-50 border border-red-150 rounded-2xl p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <AlertTriangle size={20} className="text-red-500" />
              <div>
                <p className="text-xs font-bold text-red-800 uppercase tracking-wider">Pedidos Cancelados</p>
                <p className="text-sm text-red-700">Se cancelaron {canceladosCount} pedidos en esta fecha.</p>
              </div>
            </div>
            <p className="text-base font-bold text-red-800">-{formatearPrecio(canceladosMonto)}</p>
          </div>
        )}

      </div>
      )}

      {/* Modal Iniciar Turno */}
      {modalInicioAbierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 transition-opacity duration-200 will-change-opacity animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800 rounded-3xl shadow-2xl max-w-sm w-full animate-in zoom-in-95 duration-200 overflow-hidden will-change-transform">
            <div className="flex items-center justify-between border-b border-gray-150 dark:border-slate-800 p-5">
              <h2 className="text-lg font-bold text-gray-800 dark:text-slate-100 flex items-center gap-2">
                {tipoTurnoInput === 'prueba' ? (
                  <>
                    <FlaskConical size={18} className="text-purple-500" />
                    Iniciar Turno de Prueba
                  </>
                ) : (
                  <>
                    <Play size={18} className="text-emerald-500 fill-emerald-500" />
                    Iniciar Turno Noche
                  </>
                )}
              </h2>
              <button
                onClick={() => setModalInicioAbierto(false)}
                className="text-slate-450 hover:text-slate-600 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <X size={20} />
              </button>
            </div>

            {/* Selector de Tipo de Turno */}
            <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-1.5 gap-1.5">
              <button
                type="button"
                onClick={() => setTipoTurnoInput('noche')}
                className={cn(
                  "flex-1 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                  tipoTurnoInput === 'noche'
                    ? "bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shadow-xs"
                    : "text-slate-500 hover:text-slate-700 dark:text-slate-400"
                )}
              >
                <Moon size={14} />
                <span>Turno Noche</span>
              </button>
              <button
                type="button"
                onClick={() => setTipoTurnoInput('prueba')}
                className={cn(
                  "flex-1 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                  tipoTurnoInput === 'prueba'
                    ? "bg-purple-600 text-white shadow-xs"
                    : "text-slate-500 hover:text-slate-700 dark:text-slate-400"
                )}
              >
                <FlaskConical size={14} />
                <span>Turno de Prueba</span>
              </button>
            </div>
            
            <form onSubmit={manejarIniciarTurno} className="p-5 space-y-4">
              {tipoTurnoInput === 'prueba' ? (
                <div className="bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/60 rounded-2xl p-3.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="p-2 bg-purple-500/20 text-purple-600 dark:text-purple-400 rounded-xl">
                        <FlaskConical size={18} />
                      </div>
                      <p className="text-sm font-bold text-purple-900 dark:text-purple-200">Sandbox Aislado</p>
                    </div>
                    <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/30">
                      Pruebas
                    </span>
                  </div>
                  <p className="text-[11px] text-purple-800/90 dark:text-purple-300/90 leading-snug pt-1">
                    No afecta estadísticas, cierres ni reportes mensuales. La tienda online pública permanecerá cerrada para clientes reales.
                  </p>
                </div>
              ) : (
                <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 rounded-2xl p-3.5 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 rounded-xl">
                      <Moon size={20} />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-slate-800 dark:text-slate-100">Turno Noche Habitual</p>
                      <p className="text-xs text-slate-400">Horario habitual: 20:30 a 01:00 hs</p>
                    </div>
                  </div>
                  <span className="text-[10px] font-extrabold uppercase px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                    Normal
                  </span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-2 uppercase tracking-wide">
                  Plata en caja (Cambio Inicial)
                </label>

                {tipoTurnoInput === 'noche' && ultimoFondoAnterior && (
                  <div className="mb-2.5 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 rounded-xl p-2.5 flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-emerald-800 dark:text-emerald-200">
                      En el cierre anterior dejaron{' '}
                      <strong>{formatearPrecio(ultimoFondoAnterior.fondo_para_manana)}</strong> para arrancar hoy
                    </span>
                    <button
                      type="button"
                      onClick={() => setCajaInicialInput(String(ultimoFondoAnterior.fondo_para_manana))}
                      className="shrink-0 min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Usar {formatearPrecio(ultimoFondoAnterior.fondo_para_manana)}
                    </button>
                  </div>
                )}

                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">$</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={cajaInicialInput}
                    onChange={(e) => setCajaInicialInput(e.target.value)}
                    placeholder="Ej: 5000"
                    className={cn(
                      "w-full pl-7 pr-4 py-3 bg-slate-50 dark:bg-slate-800 border rounded-xl outline-none text-slate-800 dark:text-slate-100 font-bold transition-all",
                      tipoTurnoInput === 'prueba'
                        ? "border-purple-300 dark:border-purple-700 focus:ring-2 focus:ring-purple-500/50"
                        : "border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-emerald-500/50"
                    )}
                  />
                </div>

                {tipoTurnoInput === 'noche' &&
                  ultimoFondoAnterior &&
                  cajaInicialInput.trim() !== '' &&
                  Number.isFinite(Number(cajaInicialInput)) &&
                  Math.abs(Number(cajaInicialInput) - ultimoFondoAnterior.fondo_para_manana) >= 1 && (() => {
                    const montoNum = Number(cajaInicialInput)
                    const diff = montoNum - ultimoFondoAnterior.fondo_para_manana
                    return (
                      <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-xl px-2.5 py-2 mt-2">
                        Ojo: difiere en {diff < 0 ? '-' : '+'}
                        {formatearPrecio(Math.abs(diff))} de lo que dejaron en el cierre anterior. Si realmente hay{' '}
                        {formatearPrecio(montoNum)}, podés iniciar igual y queda registrado en Control de la Noche.
                      </p>
                    )
                  })()}

                <p className="text-[10px] text-slate-500 mt-2">
                  {tipoTurnoInput === 'prueba'
                    ? 'Podés dejar en $0 para tus pruebas.'
                    : 'Esta plata se sumará al efectivo de las ventas al final del día para el conteo de la caja.'}
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalInicioAbierto(false)}
                  disabled={guardandoTurno}
                  className="px-4 py-2 text-sm font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoTurno}
                  className={cn(
                    "px-4 py-2 text-sm font-bold text-white rounded-xl transition-colors shadow-sm disabled:opacity-50 flex items-center gap-2",
                    tipoTurnoInput === 'prueba'
                      ? "bg-purple-600 hover:bg-purple-700 shadow-purple-600/20"
                      : "bg-emerald-500 hover:bg-emerald-600 shadow-emerald-500/20"
                  )}
                >
                  {guardandoTurno
                    ? 'Iniciando...'
                    : tipoTurnoInput === 'prueba'
                    ? 'Iniciar Turno de Prueba'
                    : 'Confirmar e Iniciar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Sumar Dinero / Viaje Extra al Cadete */}
      <ModalPagoExtraCadete
        abierto={modalPagoExtraAbierto}
        onCerrar={() => {
          setModalPagoExtraAbierto(false)
          setCadeteParaPagoExtra(null)
        }}
        cadetesDisponibles={
          cadetes && cadetes.length > 0
            ? cadetes.map(c => ({ id: c.id, nombre: c.nombre }))
            : resumenCadetes.filter(c => c.id !== 'sin_asignar').map(c => ({ id: c.id, nombre: c.nombre }))
        }
        cadetePreseleccionadoId={cadeteParaPagoExtra}
        fecha={modoOrigen === 'en_vivo' ? obtenerFechaNegocio() : fechaSeleccionada}
        turno_tipo="noche"
        onGuardado={(nuevo) => {
          setPagosExtras(prev => [nuevo, ...prev])
        }}
      />

      {/* Asistente y Modal de Verificación de Cierre de Caja */}
      <ModalVerificacionCierre
        abierto={modalVerificacionAbierto}
        onCerrar={() => setModalVerificacionAbierto(false)}
        pedidos={pedidosFiltradosPorTurno}
        cajaInicial={cajaInicialEfectiva}
        consumosPagadosMomento={totalConsumosPagadosActo}
        fechaTurno={fechaEfectiva}
        egresosCajaEfectivo={egresosCajaEfectivo}
        ingresosCajaEfectivo={ingresosCajaEfectivo}
        pagosCadetesCajaEfectivo={pagosCadetesCajaEfectivo}
        arqueoInicial={arqueoGuardado}
        onArqueoGuardado={cargarDatosAuditoriaCaja}
        onFinalizarTurno={finalizarTurno}
        cambiarMetodoPago={cambiarMetodoPago}
        marcarPagoConfirmado={marcarPagoConfirmado}
      />
    </div>
  )
}
