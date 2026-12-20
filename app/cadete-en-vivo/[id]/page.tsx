'use client'

import { memo, use, useEffect, useState, useRef } from 'react'
import dynamic from 'next/dynamic'
import { Pedido } from '@/tipos'
import { detectarMovimiento, esperaRastreo, esperaSeguimiento, intervaloEsperadoGps, umbralesSaludGps } from '@/lib/consumo'
import { canalRastreo, crearClienteEscucha } from '@/lib/pedidos-broadcast'
import { leerCanalesEnVivo, leerPuntoEnVivo, sincronizarCanales, type PuntoEnVivo } from '@/lib/rastreo-en-vivo'
import { debeMostrarDestinoDirecto } from '@/lib/rastreo-estado'
import { formatearPrecio, extraerIdPedido } from '@/lib/utils'
import { buscarDireccionPorCoordenadas, esEnlaceOCoordenadas } from '@/lib/ubicacion'
import { limpiarPedidoActivo, guardarPedidoActivo, leerTodosPedidosActivos } from '@/components/tienda/BotonPedidoFlotante'
import { 
  Flame, 
  UtensilsCrossed, 
  Bike, 
  CheckCircle2, 
  ShoppingBag, 
  WifiOff, 
  AlertCircle, 
  ArrowLeft,
  Package,
  MessageCircle,
  ChevronUp,
  ChevronDown,
  MapPin,
  CreditCard,
  FileText,
  DollarSign,
} from 'lucide-react'

const MapaSeguimiento = dynamic(
  () => import('@/components/ubicacion/MapaSeguimiento'),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center bg-slate-950 animate-pulse">
        <div className="flex flex-col items-center gap-2.5">
          <div className="w-9 h-9 border-3 border-emerald-500/30 border-t-emerald-400 rounded-full animate-spin" />
          <span className="text-xs text-emerald-400/90 font-semibold tracking-wide">Iniciando vista satelital en vivo...</span>
        </div>
      </div>
    )
  }
)

const WHATSAPP_NUMERO = '5493834225445'

// ── Badge de estado ─────────────────────────────────────────────────────────
function EtiquetaEstado({ estado }: { estado: string }) {
  const cfg: Record<string, { label: string; cls: string }> = {
    nuevo:     { label: 'Recibido',     cls: 'bg-blue-950/80 text-blue-300 border border-blue-500/40 shadow-[0_0_10px_rgba(59,130,246,0.25)]' },
    en_cocina: { label: 'En cocina',    cls: 'bg-amber-950/80 text-amber-300 border border-amber-500/40 shadow-[0_0_10px_rgba(245,158,11,0.25)]' },
    listo:     { label: 'Listo',        cls: 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 shadow-[0_0_10px_rgba(16,185,129,0.25)]' },
    en_camino: { label: 'En camino',    cls: 'bg-green-950/80 text-green-300 border border-green-500/40 shadow-[0_0_10px_rgba(34,197,94,0.25)]' },
    entregado: { label: 'Entregado ✓',  cls: 'bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 shadow-[0_0_10px_rgba(16,185,129,0.25)]' },
    cancelado: { label: 'Cancelado',    cls: 'bg-rose-950/80 text-rose-300 border border-rose-500/40' },
  }
  const c = cfg[estado] ?? { label: estado, cls: 'bg-slate-800 text-slate-300 border border-slate-600' }
  return (
    <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${c.cls}`}>
      {c.label}
    </span>
  )
}

// ── Lista de productos ──────────────────────────────────────────────────────
const ResumenProductos = memo(function ResumenProductos({ productos }: { productos: any[] }) {
  if (!productos || productos.length === 0) return null
  return (
    <div className="mt-3 pt-3 border-t border-white/10 space-y-1.5">
      {productos.map((p: any, i: number) => (
        <div key={i} className="flex items-start justify-between gap-2 text-xs">
          <div className="flex items-start gap-2 min-w-0">
            <span className="font-black shrink-0 mt-0.5 text-emerald-400">{p.cantidad}×</span>
            <span className="text-slate-200 leading-snug truncate">{p.nombre}</span>
          </div>
          {p.precio ? (
            <span className="text-emerald-400 font-mono text-[11px] shrink-0 font-bold">
              {formatearPrecio(p.precio * p.cantidad)}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  )
})

// ── Tarjeta apilada de pedido adicional ─────────────────────────────────────
interface PedidoExtra { id: string; estado: string; productos: any[] }

function TarjetaApilada({ data, index }: { data: PedidoExtra; index: number }) {
  const translateY = (index + 1) * 8
  const scale      = 1 - (index + 1) * 0.04
  const opacity    = 1 - (index + 1) * 0.25

  return (
    <div
      className="absolute inset-x-0 top-0 bg-slate-900 rounded-2xl border border-white/10 p-3 pointer-events-none shadow-2xl text-white"
      style={{
        transform: `translateY(${translateY}px) scale(${scale})`,
        transformOrigin: 'top center',
        opacity,
        zIndex: 10 - (index + 1),
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Package size={14} className="text-emerald-400 shrink-0" />
          <span className="text-xs font-bold text-slate-300">Pedido adicional</span>
        </div>
        <EtiquetaEstado estado={data.estado} />
      </div>
      <ResumenProductos productos={data.productos} />
    </div>
  )
}

export default function CadeteEnVivoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: rawParamId } = use(params)
  const pedidoId = extraerIdPedido(rawParamId)

  const [pedido, setPedido]           = useState<(Pedido & { gps_t?: number }) | null>(null)
  const [productos, setProductos]     = useState<any[]>([])
  const [pedidosExtra, setPedidosExtra] = useState<PedidoExtra[]>([])
  const [cargando, setCargando]       = useState(true)
  const [error, setError]             = useState<string | null>(null)
  const [reconectando, setReconectando] = useState(false)
  const [cadeteOcupadoEnOtroViaje, setCadeteOcupadoEnOtroViaje] = useState(false)
  const [paradasPrevias, setParadasPrevias] = useState(0)
  const [totalParadas, setTotalParadas]     = useState(1)
  const [paradaActual, setParadaActual]     = useState(1)
  const [totalPrevios, setTotalPrevios]     = useState(0)
  const [previosEntregados, setPreviosEntregados] = useState(0)
  const [esProximaEntrega, setEsProximaEntrega] = useState(true)
  const [bottomSheetAbierto, setBottomSheetAbierto] = useState(false)
  const [isDragging, setIsDragging]                 = useState(false)
  const [avanceGesto, setAvanceGesto] = useState(0)
  const cuadroGesto = useRef<number | null>(null)
  const giroRef = useRef<HTMLDivElement>(null)
  const [contentHeight, setContentHeight]           = useState(380)

  const contentRef         = useRef<HTMLDivElement>(null)
  const sheetContainerRef  = useRef<HTMLDivElement>(null)
  const isDraggingRef      = useRef(false)
  const startYRef          = useRef(0)
  const startTimeRef       = useRef(0)
  const startStateRef      = useRef(false)
  const hasMovedRef        = useRef(false)

  useEffect(() => () => {
    if (cuadroGesto.current !== null) cancelAnimationFrame(cuadroGesto.current)
  }, [])

  const [calle, setCalle] = useState<{ clave: string; texto: string } | null>(null)
  const latitud = pedido?.coordenadas?.latitud
  const longitud = pedido?.coordenadas?.longitud
  const faltaCalle = pedido?.tipoEntrega === 'delivery' && (!pedido.direccion || esEnlaceOCoordenadas(pedido.direccion))
  const claveCalle = faltaCalle && latitud != null && longitud != null ? `${latitud},${longitud}` : ''
  const direccionLegible = faltaCalle
    ? (calle?.clave === claveCalle ? calle.texto : 'Ubicación seleccionada en el mapa')
    : pedido?.direccion

  useEffect(() => {
    if (!claveCalle || latitud == null || longitud == null) return
    const controller = new AbortController()
    buscarDireccionPorCoordenadas({ latitud, longitud }, controller.signal).then(texto => {
      if (!controller.signal.aborted && texto) setCalle({ clave: claveCalle, texto })
    })
    return () => controller.abort()
  }, [claveCalle, latitud, longitud])

  // ── Medir dinámicamente la altura del contenido para arrastre 1:1 estilo iOS ──
  useEffect(() => {
    if (!contentRef.current) return
    const updateHeight = () => {
      if (contentRef.current) {
        const h = contentRef.current.offsetHeight || contentRef.current.scrollHeight
        if (h > 50) setContentHeight(h)
      }
    }
    updateHeight()
    const ro = new ResizeObserver(updateHeight)
    ro.observe(contentRef.current)
    return () => ro.disconnect()
  }, [pedido?.id, cargando, error])

  // ── Fetch del pedido principal ──────────────────────────────────────────────
  useEffect(() => {
    if (!pedidoId) return


    // Salud del seguimiento, separada por responsabilidad: el canal de cambios
    // del pedido no dice nada del canal de posiciones GPS, y la cadencia
    // esperada manda en los umbrales de atraso (ver lib/consumo.ts).
    let activo=true, ocupado=false, pendiente=false
    let canalPedidoConectado=false
    let canalGpsConectado:boolean|null=null
    let estado='', proxima=false, fallos=0, ultimo=0
    let ultimoPunto=0
    let ultimoPuntoGpsValido=0
    let intervaloEsperadoGpsMs=5000
    let diferenciasGps:number[]=[]
    let cadeteEnMovimiento:boolean|null=null
    let ultimoPuntoCrudo:{latitud:number;longitud:number;velocidad:number|null}|null=null
    // Cada reanudación (volver a la pantalla, recuperar red) invalida las
    // respuestas en vuelo de la sesión anterior: nada viejo se dibuja encima.
    let generacionSeguimiento=0
    let respaldoConsultadoPara=-1
    const inicioSesion=Date.now()
    let reloj:ReturnType<typeof setTimeout>|undefined
    let relojVigilancia:ReturnType<typeof setTimeout>|undefined
    let controladorConsulta:AbortController|undefined
    let ultimoAvisoEscucha=0
    let etag: string | null = null
    let cadeteAsignado:string|null=null
    // El punto en vivo entra por el canal y se dibuja sin volver a pedir el
    // pedido: armar todo el pedido de nuevo por cada lectura re-renderizaba la
    // pantalla entera y hacía perder puntos.
    // Registra una muestra GPS nueva (en vivo o por el respaldo) y realimenta
    // la salud: cadencia esperada, movimiento/detención y el reloj de vigilancia.
    function registrarMuestraValida(
      tServidor:number,
      muestra:{latitud:number;longitud:number;velocidad?:number|null}|null,
      intervaloDeclarado:number|null|undefined,
      base:number,
    ){
      if(ultimoPunto>0 && tServidor>ultimoPunto){
        const diferencia=tServidor-ultimoPunto
        if(diferencia<=120000) diferenciasGps=[...diferenciasGps.slice(-4),diferencia]
      }
      ultimoPunto=Math.max(ultimoPunto,tServidor)
      ultimoPuntoGpsValido=base
      respaldoConsultadoPara=-1
      intervaloEsperadoGpsMs=intervaloEsperadoGps(intervaloDeclarado,diferenciasGps)
      if(muestra){
        cadeteEnMovimiento=detectarMovimiento(ultimoPuntoCrudo,muestra)
        ultimoPuntoCrudo={latitud:muestra.latitud,longitud:muestra.longitud,velocidad:muestra.velocidad??null}
      }
    }
    // Vigía local: si el GPS deja de llegar justo después de programar el poll
    // económico de 30/45 s, esto consulta apenas vence el umbral de respaldo en
    // vez de esperar el poll. No genera consultas mientras las posiciones
    // llegan: cada muestra lo rearma. Una sola consulta por episodio (misma
    // base sin muestra nueva no vuelve a disparar; sigue el poll de 10 s).
    function programarVigilancia(){
      clearTimeout(relojVigilancia)
      if(!activo || document.hidden || estado!=='en_camino') return
      const base=ultimoPuntoGpsValido || inicioSesion
      if(respaldoConsultadoPara===base) return
      const {respaldoMs}=umbralesSaludGps(intervaloEsperadoGpsMs,cadeteEnMovimiento===false)
      relojVigilancia=setTimeout(dispararVigilancia,Math.max(0,respaldoMs-(Date.now()-base)))
    }
    function dispararVigilancia(){
      if(!activo || document.hidden || estado!=='en_camino' || ocupado) return
      const base=ultimoPuntoGpsValido || inicioSesion
      if(respaldoConsultadoPara===base) return
      respaldoConsultadoPara=base
      clearTimeout(reloj)
      void consultar()
    }
    function dibujarPunto(punto:PuntoEnVivo){
      if(!activo || document.hidden || estado!=='en_camino' || !cadeteAsignado || punto.cadete_id!==cadeteAsignado ||
        punto.t<=ultimoPunto) return
      registrarMuestraValida(punto.t,punto,punto.intervalo,Date.now())
      const coords={latitud:punto.latitud,longitud:punto.longitud}
      setPedido(prev=>prev && prev.estado==='en_camino' && prev.cadete_id===punto.cadete_id
        ? {...prev,gps_t:punto.t,cadete_gps_activo:true,cadete_coordenadas:coords,
           gps_rumbo:punto.rumbo,gps_velocidad:punto.velocidad}
        : prev)
      programarVigilancia()
    }
    const cliente=crearClienteEscucha()
    let canal:ReturnType<NonNullable<typeof cliente>['channel']>|undefined
    // Un canal aparte por cada nombre vigente del canal en vivo. Se crea al
    // recibir el nombre, se retira cuando vence (rotación de medianoche) y el
    // estado de suscripción se lleva aparte del canal de cambios del pedido.
    const vivos=new Map<string,ReturnType<NonNullable<typeof cliente>['channel']>>()
    const estadosGps=new Map<string,boolean>()
    const recalcularCanalGps=()=>{
      canalGpsConectado=[...vivos.keys()].some(n=>estadosGps.get(n)===true)
        ? true
        : ([...vivos.keys()].some(n=>estadosGps.get(n)===false) ? false : null)
    }
    const cerrarVivos=()=>{
      for(const c of vivos.values()) void cliente?.removeChannel(c)
      vivos.clear()
      estadosGps.clear()
      canalGpsConectado=null
    }
    // Avisa al servidor que esta pantalla sigue escuchando. Sin el aviso, el
    // servidor deja de publicar para no gastar mensajes sin nadie que los vea.
    const avisarEscucha=()=>{
      if(document.hidden || estado!=='en_camino') return
      if(Date.now()-ultimoAvisoEscucha<55000) return
      ultimoAvisoEscucha=Date.now()
      void fetch('/api/public/rastreo',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({id:pedidoId}),cache:'no-store',keepalive:true}).catch(()=>{})
    }
    let relojEscucha:ReturnType<typeof setInterval>|undefined
    const sincronizarCanalesGps=(nombres:string[])=>{
      if(!cliente) return
      if(!relojEscucha && nombres.length) relojEscucha=setInterval(avisarEscucha,60_000)
      avisarEscucha()
      const {agregar,quitar}=sincronizarCanales([...vivos.keys()],nombres)
      for(const nombre of quitar){
        const canalVivo=vivos.get(nombre)
        if(canalVivo){ vivos.delete(nombre); void cliente.removeChannel(canalVivo) }
        estadosGps.delete(nombre)
      }
      if(quitar.length) recalcularCanalGps()
      for(const nombre of agregar){
        const canalVivo=cliente.channel(nombre)
        vivos.set(nombre,canalVivo)
        canalVivo.on('broadcast',{event:'posicion'},({payload})=>{
          if(vivos.get(nombre)!==canalVivo) return
          const punto=leerPuntoEnVivo(payload)
          if(punto) dibujarPunto(punto)
        })
          .on('broadcast',{event:'cambio'},()=>{
            if(!activo || vivos.get(nombre)!==canalVivo) return
            pendiente=true
            if(!ocupado) programar(Math.max(150,3200-(Date.now()-ultimo)))
          }).subscribe(evento=>{
            if(vivos.get(nombre)!==canalVivo) return
            if(evento==='SUBSCRIBED') estadosGps.set(nombre,true)
            else if(evento==='CHANNEL_ERROR' || evento==='TIMED_OUT' || evento==='CLOSED') estadosGps.set(nombre,false)
            else return
            recalcularCanalGps()
            if(canalGpsConectado===false && !ocupado) programar(esperaRastreo(estado,proxima,canalPedidoConectado,fallos))
            programarVigilancia()
          })
      }
    }
    const detener=()=>{
      clearTimeout(reloj)
      clearTimeout(relojVigilancia)
      if(relojEscucha) clearInterval(relojEscucha)
      relojEscucha=undefined
      if(canal) void cliente?.removeChannel(canal)
      canal=undefined
      canalPedidoConectado=false
    }
    const programar=(ms:number)=>{
      clearTimeout(reloj)
      if(activo && !document.hidden && ms>0) reloj=setTimeout(consultar,ms)
    }
    // Invalida la sesión en vuelo: aborta la consulta pendiente y sus
    // respuestas ya no se aplican ni programan nada.
    function nuevaSesion(){
      generacionSeguimiento++
      controladorConsulta?.abort()
      controladorConsulta=undefined
      ocupado=false
      clearTimeout(reloj)
      clearTimeout(relojVigilancia)
    }
    async function consultar(){
      if(!activo || document.hidden || ocupado || !esperaRastreo(estado,proxima,canalPedidoConectado)) return
      const generacion=generacionSeguimiento
      const ctrl=new AbortController()
      controladorConsulta=ctrl
      const corte=setTimeout(()=>ctrl.abort(),15000)
      pendiente=false
      ocupado=true
      ultimo=Date.now()
      try {
        const res = await fetch('/api/public/rastreo?id='+encodeURIComponent(pedidoId)+'&vista=seguimiento', {
          cache: 'no-store',
          signal: ctrl.signal,
          headers: etag ? { 'If-None-Match': etag } : undefined,
        })
        if (!activo || generacion!==generacionSeguimiento) return
        sincronizarCanalesGps(leerCanalesEnVivo(res.headers.get('X-Canal-Vivo')))
        if (res.status === 304 && etag) {
          setReconectando(false)
          fallos = 0
          setError(null)
          return
        }
        const data=await res.json()
        if(!activo || generacion!==generacionSeguimiento) return
        if (!res.ok) {
          if ([401, 403, 404, 410].includes(res.status)) {
            setPedido(null)
            etag = null
            estado = ''
          }
          throw new Error(data.error||'Error al obtener el pedido')
        }
        setReconectando(false)
        etag = res.headers.get('ETag')
        estado=data.estado
        const cadeteNuevo:string|null=data.cadete_id ?? null
        const conservarPunto=estado==='en_camino' && data.cadete_gps_activo && cadeteAsignado===cadeteNuevo && ultimoPunto>data.gps_t
        if(cadeteAsignado && cadeteAsignado!==cadeteNuevo){
          // Cambió la moto: la salud, la cadencia y el movimiento eran de la
          // anterior y no se heredan.
          ultimoPunto=0
          ultimoPuntoGpsValido=0
          diferenciasGps=[]
          ultimoPuntoCrudo=null
          cadeteEnMovimiento=null
          intervaloEsperadoGpsMs=5000
          respaldoConsultadoPara=-1
        }
        cadeteAsignado=cadeteNuevo
        if(Number.isFinite(data.gps_t) && data.gps_t>ultimoPunto){
          const coords=data.cadete_coordenadas
            && Number.isFinite(Number(data.cadete_coordenadas.latitud))
            && Number.isFinite(Number(data.cadete_coordenadas.longitud))
            ? {latitud:Number(data.cadete_coordenadas.latitud),longitud:Number(data.cadete_coordenadas.longitud)}
            : null
          registrarMuestraValida(data.gps_t,coords,null,data.gps_t)
        }
        proxima=!!data.es_proxima_entrega
        fallos=0
        setError(null)
        const marcaGps = ultimoPunto
        setPedido(prev=>({
          gps_t: marcaGps,
          cadete_gps_activo:data.cadete_gps_activo,
          id: data.id,
          cliente: data.cliente,
          telefono: data.telefono ?? '',
          estado: data.estado,
          cadete_id: data.cadete_id ?? null,
          cadete_nombre: data.cadete_nombre ?? null,
          cadete_coordenadas: conservarPunto && prev ? prev.cadete_coordenadas : (data.estado === 'entregado' || data.estado === 'cancelado')
            ? null
            : (data.cadete_coordenadas && Number.isFinite(Number(data.cadete_coordenadas.latitud)) && Number.isFinite(Number(data.cadete_coordenadas.longitud))
                ? { latitud: Number(data.cadete_coordenadas.latitud), longitud: Number(data.cadete_coordenadas.longitud) }
                : null),
          cadete_volviendo_al_local: false,
          coordenadas: data.destino_coordenadas ?? null,
          local_coordenadas: data.local_coordenadas ?? null,
          tipoEntrega: data.tipoEntrega ?? 'delivery',
          productos: data.productos || [],
          total: data.total ?? 0,
          metodoPago: data.metodoPago ?? 'efectivo',
          direccion: data.direccion ?? '',
          observaciones: data.observaciones ?? '',
          costoEnvio: data.costoEnvio ?? 0,
          hora: data.hora ?? '',
          paradas_previas: (data.estado === 'entregado' || data.estado === 'cancelado') ? 0 : (data.paradas_previas ?? 0),
          total_paradas: (data.estado === 'entregado' || data.estado === 'cancelado') ? 1 : (data.total_paradas ?? 1),
          parada_actual: data.parada_actual ?? 1,
          total_previos: (data.estado === 'entregado' || data.estado === 'cancelado') ? 0 : (data.total_previos ?? 0),
          previos_entregados: (data.estado === 'entregado' || data.estado === 'cancelado') ? 0 : (data.previos_entregados ?? 0),
          es_proxima_entrega: (data.estado === 'entregado' || data.estado === 'cancelado') ? true : (data.es_proxima_entrega ?? true),
          itinerario_paradas: (data.estado === 'entregado' || data.estado === 'cancelado') ? [] : (data.itinerario_paradas ?? []),
        } as unknown as Pedido))
        setProductos(data.productos || [])
        setCadeteOcupadoEnOtroViaje(Boolean(data.cadete_ocupado_en_otro_viaje))
        setParadasPrevias(Number(data.paradas_previas ?? 0))
        setTotalParadas(Number(data.total_paradas ?? 1))
        setParadaActual(Number(data.parada_actual ?? 1))
        setTotalPrevios(Number(data.total_previos ?? 0))
        setPreviosEntregados(Number(data.previos_entregados ?? 0))
        setEsProximaEntrega(Boolean(data.es_proxima_entrega ?? true))

        // Sincronizar localStorage y suspender polling si el pedido finalizó
        if (data.estado === 'entregado' || data.estado === 'cancelado') {
          limpiarPedidoActivo(pedidoId)
          cerrarVivos()
          detener()
        } else {
          guardarPedidoActivo({id:data.id,clienteNombre:data.cliente,tipoEntrega:data.tipoEntrega??'delivery',estado:data.estado})
        }
      } catch(err){
        if(generacion!==generacionSeguimiento || !activo) return
        fallos++
        if (estado === 'en_camino') setReconectando(true)
        else setError(err instanceof Error?err.message:'No se pudo actualizar el seguimiento.')
      } finally {
        clearTimeout(corte)
        if(controladorConsulta===ctrl) controladorConsulta=undefined
        // Una respuesta de la sesión anterior no toca el estado de la nueva.
        if(generacion===generacionSeguimiento && activo){
          ocupado=false
          setCargando(false)
          // Con el canal GPS sano el reloj es sólo un respaldo: recupera
          // señales perdidas y cambios de paradas, ya no el movimiento. Con el
          // canal GPS caído (aunque el de cambios siga vivo) o atrasado, la
          // salud lo baja a 10 s; el vigía consulta antes si vence el respaldo.
          const espera=esperaSeguimiento(estado,proxima,canalPedidoConectado,fallos,ultimoPuntoGpsValido,Date.now(),{
            intervaloEsperadoMs:intervaloEsperadoGpsMs,
            canalGpsConectado,
            detenido:cadeteEnMovimiento===false,
          })
          programar(pendiente && espera?Math.max(200,3200-(Date.now()-ultimo)):espera)
          programarVigilancia()
        }
      }
    }
    function reanudar(){
      if(document.hidden){nuevaSesion();detener();cerrarVivos();return}
      if(!esperaRastreo(estado,proxima,canalPedidoConectado)) return
      nuevaSesion()
      if(!canal && cliente){
        const nuevo=cliente.channel(canalRastreo(pedidoId))
        canal=nuevo
        nuevo.on('broadcast',{event:'cambio'},()=>{
          if(canal!==nuevo) return
          pendiente=true
          if(!ocupado) programar(Math.max(150,3200-(Date.now()-ultimo)))
        }).subscribe(evento=>{
          if(canal!==nuevo) return
          canalPedidoConectado=evento==='SUBSCRIBED'
          if(!canalPedidoConectado && !ocupado) programar(esperaRastreo(estado,proxima,false,fallos))
        })
      }
      if(!ocupado) void consultar()
    }
    reanudar()
    window.addEventListener('online',reanudar)
    document.addEventListener('visibilitychange',reanudar)
    return ()=>{
      activo=false
      generacionSeguimiento++
      controladorConsulta?.abort()
      controladorConsulta=undefined
      detener()
      cerrarVivos()
      window.removeEventListener('online',reanudar)
      document.removeEventListener('visibilitychange',reanudar)
    }
  },[pedidoId])

  useEffect(() => {
    let ocupado=false, activo=true
    const cargarExtras = async () => {
      if(!activo||document.hidden||ocupado)return
      const todos = leerTodosPedidosActivos()
      const otros = todos.filter(p => p.id !== pedidoId)
      if (otros.length === 0) { setPedidosExtra(prev => prev.length ? [] : prev); return }

      ocupado=true
      const resultados = await Promise.all(
        otros.map(async (p) => {
          try {
            const res  = await fetch(`/api/public/rastreo?id=${encodeURIComponent(p.id)}&vista=resumen`,{signal:AbortSignal.timeout(15000)})
            if (!res.ok) return null
            const data = await res.json()
            if (data.estado === 'entregado' || data.estado === 'cancelado') {
              limpiarPedidoActivo(p.id)
              return null
            }
            return { id: data.id, estado: data.estado, productos: data.productos || [] }
          } catch { return null }
        })
      )
      ocupado=false
      if(!activo) return
      setPedidosExtra(resultados.filter(Boolean) as PedidoExtra[])
    }

    cargarExtras()
    const t = setInterval(cargarExtras, 60000)
    document.addEventListener('visibilitychange',cargarExtras)
    return () => {activo=false;clearInterval(t);document.removeEventListener('visibilitychange',cargarExtras)}
  }, [pedidoId])

  // ── Loading / Error ─────────────────────────────────────────────────────────
  if (cargando) return (
    <div className="fixed inset-0 w-full h-full flex flex-col items-center justify-center gap-3 bg-slate-950 text-white z-50">
      <div className="w-12 h-12 rounded-full border-4 border-emerald-500/30 border-t-emerald-500 animate-spin" />
      <p className="text-white/70 text-sm font-medium animate-pulse">Buscando tu pedido...</p>
    </div>
  )

  if (error || !pedido) return (
    <div className="fixed inset-0 w-full h-full flex flex-col items-center justify-center p-6 bg-slate-950 text-white z-50">
      <div className="bg-slate-900 border border-white/10 rounded-2xl shadow-2xl p-8 text-center max-w-xs w-full flex flex-col items-center gap-3">
        <AlertCircle size={44} className="text-amber-500" />
        <h1 className="text-lg font-bold text-white">Ups...</h1>
        <p className="text-slate-400 text-sm">{error || 'No se encontró el pedido.'}</p>
        <a href="https://chefsy.xyz/" className="mt-2 inline-flex items-center gap-2 text-xs font-bold text-emerald-400 hover:text-emerald-300">
          <ArrowLeft size={14} /><span>Volver a la tienda</span>
        </a>
      </div>
    </div>
  )

  const isTerminado     = pedido.estado === 'entregado' || pedido.estado === 'cancelado'
  const isEnPreparacion = ['nuevo', 'en_cocina', 'listo'].includes(pedido.estado)
  const isEnCamino      = pedido.estado === 'en_camino'
  const gpsApagado      = (pedido as any).cadete_gps_activo === false && isEnCamino
  const cadeteNombre    = pedido.cadete_nombre || 'El cadete'

  const idCorto = pedidoId ? pedidoId.slice(0, 5).toUpperCase() : ''
  const whatsappUrl = `https://wa.me/${WHATSAPP_NUMERO}?text=${encodeURIComponent(`Hola! Tengo una consulta sobre mi pedido #${idCorto}`)}`

  // ── Mapa interactivo + Overlays contextuales en tiempo real ─────────────────
  const bloqueContenido = (
    <div className="absolute inset-0 w-full h-full overflow-hidden">
      {/* El mapa siempre está presente y activo ocupando el 100% */}
      <MapaSeguimiento key={pedido.id} pedido={pedido} />
      {reconectando && !gpsApagado && (
        <div role="status" className="absolute inset-x-3 top-24 z-[350] mx-auto w-fit rounded-xl bg-slate-950/90 px-4 py-2 text-sm text-white">
          Reconectando… Mostramos la última ubicación recibida.
        </div>
      )}

      {/* Overlay: Señal GPS pausada */}
      {gpsApagado && (
        <div className="absolute inset-x-3 top-24 sm:top-28 z-[350] max-w-md mx-auto bg-slate-900 rounded-2xl p-3 shadow-2xl border border-red-500/30 flex items-center gap-2.5 animate-in slide-in-from-top-4">
          <WifiOff size={18} className="text-red-400 shrink-0" />
          <span className="text-xs font-bold text-slate-200">
            {cadeteNombre} está en camino (señal GPS momentáneamente pausada).
          </span>
        </div>
      )}
    </div>
  )

  // ── Header del pedido principal ─────────────────────────────────────────────
  const headerPrincipal = (
    <>
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-emerald-500/20 border border-emerald-500/30">
          {isTerminado     ? <CheckCircle2 size={22} className="text-emerald-400" />
           : isEnPreparacion ? <UtensilsCrossed size={22} className="text-amber-400" />
           : <Bike size={22} className="text-emerald-400" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="font-bold text-white text-sm sm:text-base leading-tight">
              {isTerminado
                ? '¡Pedido entregado con éxito!'
                : isEnCamino
                ? (paradasPrevias > 0
                    ? (previosEntregados > 0
                        ? `¡Pedido ${previosEntregados} de ${totalPrevios} entregado!`
                        : `¡${cadeteNombre} en viaje con paradas!`)
                    : `¡${cadeteNombre} en camino!`)
                : cadeteOcupadoEnOtroViaje
                ? `¡${cadeteNombre} en otra entrega!`
                : isEnPreparacion
                ? 'Preparando pedido'
                : 'Procesando pedido'}
            </h1>
            <EtiquetaEstado estado={pedido.estado} />
          </div>
          <p className="text-xs font-semibold truncate text-emerald-400">
            Para {pedido.cliente.split(' ')[0]}
          </p>
        </div>

        {/* Acciones directas en la barra superior: WhatsApp y Tienda */}
        <div className="shrink-0 flex items-center gap-1.5">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-bold border border-emerald-400/30 transition-all shadow-sm cursor-pointer"
            title="Escribir por WhatsApp"
          >
            <MessageCircle size={14} className="text-white shrink-0" />
            <span className="hidden sm:inline">WhatsApp</span>
          </a>

          <a
            href="https://chefsy.xyz/"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 active:scale-95 text-white text-xs font-bold border border-white/15 transition-all shadow-sm cursor-pointer"
            title="Ir a la tienda"
          >
            <ArrowLeft size={13} className="text-emerald-400 shrink-0" />
            <span>Tienda</span>
          </a>
        </div>
      </div>

      {/* Cadete asignado */}
      {pedido.cadete_nombre && !isTerminado && (
        <div className="mt-2.5 pt-2.5 border-t border-white/10 flex items-center justify-between gap-2 flex-wrap text-xs">
          <span className="font-medium text-slate-400">Cadete asignado:</span>
          <span className="font-bold text-emerald-300 bg-emerald-950/60 border border-emerald-500/30 px-2.5 py-0.5 rounded-lg flex items-center gap-1.5 shadow-xs">
            <Bike className="w-3.5 h-3.5" />
            <span>{pedido.cadete_nombre}</span>
          </span>
        </div>
      )}

      {/* Indicador de Parada / Entrega Conjunta */}
      {totalParadas > 1 && !isTerminado && (
        <div className="mt-2 pt-2 border-t border-white/5 flex items-center justify-between gap-2 flex-wrap text-xs">
          <span className="font-medium text-slate-400">Recorrido:</span>
          <span className={`font-bold px-2 py-0.5 rounded-lg flex items-center gap-1.5 shadow-xs border text-[11px] ${
            esProximaEntrega
              ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40'
              : 'bg-amber-950/60 text-amber-300 border-amber-500/40'
          }`}>
            <MapPin className="w-3.5 h-3.5" />
            <span>
              {esProximaEntrega
                ? (totalPrevios > 0
                    ? `Pedido ${totalPrevios} de ${totalPrevios} entregado • ¡Sos el próximo destino!`
                    : 'Próxima parada (destino actual)')
                : (previosEntregados > 0
                    ? `Pedido ${previosEntregados} de ${totalPrevios} entregado • Falta ${paradasPrevias} antes`
                    : `Parada ${paradaActual} de ${totalParadas} (${paradasPrevias} antes)`)}
            </span>
          </span>
        </div>
      )}
    </>
  )

  // ── Stack de tarjetas (principal + adicionales) ─────────────────────────────
  const stackMarginBottom = pedidosExtra.length * 10

  const headerConStack = (
    <div className="relative" style={{ marginBottom: stackMarginBottom }}>
      {/* Tarjetas de fondo */}
      {[...pedidosExtra].reverse().map((extra, i) => (
        <TarjetaApilada
          key={extra.id}
          data={extra}
          index={pedidosExtra.length - 1 - i}
        />
      ))}
      {/* Tarjeta principal cápsula glassmorphism */}
      <div className="relative bg-slate-950 rounded-2xl shadow-2xl border border-white/10 p-3.5 sm:p-4 text-white" style={{ zIndex: 20 }}>
        {headerPrincipal}
      </div>
    </div>
  )

  // ── Gestos táctiles estilo iOS para el Bottom Sheet ─────────────────────────
  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {}
    isDraggingRef.current = true
    setIsDragging(true)
    startYRef.current = e.clientY
    startTimeRef.current = Date.now()
    startStateRef.current = bottomSheetAbierto
    setAvanceGesto(bottomSheetAbierto ? 1 : 0)
    hasMovedRef.current = false
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return
    const delta = e.clientY - startYRef.current
    if (Math.abs(delta) > 4) {
      hasMovedRef.current = true
    }

    const y = startStateRef.current
      ? Math.max(0, Math.min(contentHeight, delta))
      : Math.max(0, contentHeight + (delta > 0 ? delta * 0.15 : delta))
    const progreso = Math.max(0, Math.min(1, 1 - y / contentHeight))
    if (cuadroGesto.current !== null) cancelAnimationFrame(cuadroGesto.current)
    cuadroGesto.current = requestAnimationFrame(() => {
      cuadroGesto.current = null
      const hoja = sheetContainerRef.current
      if (!hoja || !isDraggingRef.current) return
      hoja.style.setProperty('--desplazamiento', y + 'px')
      giroRef.current?.style.setProperty('--giro', progreso * 180 + 'deg')
      // Sólo cruzar un umbral de texto o visibilidad requiere un render.
      setAvanceGesto(progreso > 0.5 ? 1 : progreso > 0.15 ? 0.3 : 0)
    })
  }

  const terminarGesto = () => {
    if (cuadroGesto.current !== null) cancelAnimationFrame(cuadroGesto.current)
    cuadroGesto.current = null
    sheetContainerRef.current?.style.removeProperty('--desplazamiento')
    giroRef.current?.style.removeProperty('--giro')
    isDraggingRef.current = false
    setIsDragging(false)
  }

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {}

    terminarGesto()

    const elapsed = Math.max(Date.now() - startTimeRef.current, 1)
    const delta = e.clientY - startYRef.current
    const velocity = delta / elapsed // px/ms

    // Si casi no hubo movimiento, es un tap/click
    if (!hasMovedRef.current || (Math.abs(delta) < 8 && elapsed < 350)) {
      setBottomSheetAbierto((prev) => !prev)
      return
    }

    if (!startStateRef.current) {
      // Estaba CERRADO: abrir si se arrastró > 40px hacia arriba o swipe rápido hacia arriba
      if (delta < -40 || velocity < -0.3) {
        setBottomSheetAbierto(true)
      } else {
        setBottomSheetAbierto(false)
      }
    } else {
      // Estaba ABIERTO: cerrar si se arrastró > 40px hacia abajo o swipe rápido hacia abajo
      if (delta > 40 || velocity > 0.3) {
        setBottomSheetAbierto(false)
      } else {
        setBottomSheetAbierto(true)
      }
    }

  }

  const handlePointerCancel = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {}
    terminarGesto()
  }

  const currentTranslateY = bottomSheetAbierto ? 0 : contentHeight
  const progress = isDragging ? avanceGesto : (bottomSheetAbierto ? 1 : 0)

  // ── Cartel Informativo Flotante (Va directo a tu casa / Entregas previas / Cocina) ───
  const cartelEstado = (
    <div
      className={`fixed bottom-[74px] sm:bottom-[82px] inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[480px] z-25 pointer-events-none transition-all duration-300 ${
        (progress > 0.15 || bottomSheetAbierto)
          ? 'opacity-0 translate-y-3 pointer-events-none'
          : 'opacity-100 translate-y-0 pointer-events-auto'
      }`}
    >
      {paradasPrevias > 0 && !isTerminado ? (
        <div className="bg-slate-900 rounded-2xl p-3.5 shadow-2xl border border-amber-500/30 flex items-center gap-3 animate-in slide-in-from-bottom-4 duration-300">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
            <Bike size={22} className="animate-bounce" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-black text-amber-100">
              {paradasPrevias===1?'Queda una entrega antes de la tuya':'Quedan '+paradasPrevias+' entregas antes de la tuya'}
            </h3>
            <p className="mt-1 text-xs text-slate-200">
              Cuando sea tu turno, vas a ver la ruta hasta tu casa.
            </p>
            <div className="mt-2 flex gap-1 items-center" aria-hidden="true">
              {Array.from({length:Math.min(6,paradasPrevias)},(_,i)=><span key={i} className="h-2 w-2 rounded-full bg-amber-300"/>)}
              <span className="h-px w-6 bg-white/40"/><span className="text-xs font-bold text-white">Tu casa</span>
            </div>
          </div>
        </div>
      ) : debeMostrarDestinoDirecto({
        estado: pedido.estado,
        esProximaEntrega,
        gpsActivo: !gpsApagado,
        tieneCoordenadasCadete: Boolean(pedido.cadete_coordenadas),
      }) ? (
        <div className="bg-emerald-950 text-white rounded-2xl p-3.5 shadow-2xl border border-emerald-500/30 flex items-center gap-3 animate-in slide-in-from-bottom-4 duration-300">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30">
            <Bike size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-black text-emerald-300">
              ¡{cadeteNombre} va directo a tu domicilio!
            </h3>
            <p className="text-[11px] text-emerald-200/90">Tu domicilio es el próximo destino en su recorrido.</p>
          </div>
        </div>
      ) : cadeteOcupadoEnOtroViaje && !isEnCamino && !isTerminado ? (
        <div className="bg-slate-900 rounded-2xl p-3.5 shadow-2xl border border-amber-500/30 flex items-center gap-3 animate-in slide-in-from-bottom-4 duration-300">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
            <Bike size={22} className="animate-bounce" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-black text-amber-200">
              ¡{cadeteNombre} está completando una entrega cercana!
            </h3>
            <p className="text-[11px] text-amber-300/80">
              Tu pedido ya está listo. Apenas termine ese reparto, sale directo hacia tu casa.
            </p>
          </div>
        </div>
      ) : isEnPreparacion && !cadeteOcupadoEnOtroViaje && paradasPrevias === 0 ? (
        <div className="bg-slate-900 rounded-2xl p-3.5 shadow-2xl border border-white/10 flex items-center gap-3 animate-in slide-in-from-bottom-4 duration-300">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
            <Flame size={22} className="animate-pulse" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-black text-white">
              {pedido.estado === 'listo' ? '¡Tu pedido ya está listo!' : 'Preparando tu pedido en cocina'}
            </h3>
            <p className="text-[11px] text-slate-300">
              {pedido.estado === 'listo' 
                ? (pedido.cadete_nombre ? `${pedido.cadete_nombre} lo retirará en breve para el reparto.` : 'Esperando asignación de cadete para el despacho.')
                : 'Te avisaremos en vivo cuando el repartidor salga hacia tu domicilio.'}
            </p>
          </div>
        </div>
      ) : isTerminado ? (
        <div className="bg-emerald-950 text-white rounded-2xl p-3.5 shadow-2xl border border-emerald-500/30 flex items-center gap-3 animate-in slide-in-from-bottom-4">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30">
            <CheckCircle2 size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-xs font-black text-emerald-300">¡Pedido entregado con éxito!</h3>
            <p className="text-[11px] text-emerald-200/90">¡Muchas gracias por elegir Chefsy! Que lo disfrutes.</p>
          </div>
        </div>
      ) : null}
    </div>
  )

  // ── BottomSheet Desplegable de Detalles estilo iOS ──────────────────────────
  const bottomSheet = (
    <div
      ref={sheetContainerRef}
      className="w-full bg-slate-950 rounded-t-3xl sm:rounded-2xl shadow-2xl border border-white/10 overflow-hidden text-white will-change-transform"
      style={{
        transform: `translate3d(0, var(--desplazamiento, ${currentTranslateY}px), 0)`,
        transition: isDragging ? 'none' : 'transform 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* 1. Barra de arrastre táctil estilo iOS */}
      <div
        className="w-full pt-3 pb-1 flex flex-col items-center justify-center cursor-grab active:cursor-grabbing touch-none select-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        <div
          className={`h-1.5 rounded-full transition-all duration-200 ${
            isDragging
              ? 'w-14 bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.5)]'
              : 'w-12 bg-white/30 hover:bg-white/50'
          }`}
        />
      </div>

      {/* 2. Barra superior de resumen / Toque y Arrastre */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        className="w-full px-4 py-2 sm:py-2.5 hover:bg-white/5 flex items-center justify-between gap-3 border-b border-white/10 cursor-grab active:cursor-grabbing select-none touch-none transition-colors"
      >
        <div className="flex items-center gap-2.5 pointer-events-none">
          <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold border border-emerald-500/30">
            <ShoppingBag size={16} />
          </div>
          <div className="text-left">
            <span className="text-xs font-bold text-white block">
              {progress > 0.5 ? 'Ocultar detalle' : 'Ver detalle del pedido'}
            </span>
            <span className="text-[11px] font-bold text-emerald-400">
              {productos.length} {productos.length === 1 ? 'producto' : 'productos'} • {formatearPrecio(pedido.total || 0)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 pointer-events-none">
          <span className="text-[11px] font-bold text-slate-400 hidden sm:inline">
            {progress > 0.5 ? 'Cerrar' : 'Desplegar'}
          </span>
          <div
            className="w-7 h-7 rounded-full bg-white/10 border border-white/10 flex items-center justify-center text-slate-300 shadow-xs transition-transform duration-200"
            ref={giroRef}
            style={{ transform: `rotate(var(--giro, ${progress * 180}deg))` }}
          >
            <ChevronUp size={16} />
          </div>
        </div>
      </div>

      {/* 3. Contenido expandible con scroll interno */}
      <div
        ref={contentRef}
        className="p-4 space-y-3.5 max-h-[60vh] sm:max-h-[50vh] overflow-y-auto overscroll-contain"
      >
        {/* Dirección y Pago */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          {direccionLegible && (
            <div className="flex items-start gap-2 bg-white/5 p-2.5 rounded-xl border border-white/10">
              <MapPin size={15} className="text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Entrega en</span>
                <span className="font-semibold text-slate-200 leading-tight block truncate" title={direccionLegible}>
                  {direccionLegible}
                </span>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 bg-white/5 p-2.5 rounded-xl border border-white/10">
            <CreditCard size={15} className="text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Método de pago</span>
              <span className="font-semibold text-slate-200 capitalize block">{pedido.metodoPago || 'Efectivo'}</span>
            </div>
          </div>
        </div>

        {/* Observaciones / Aclaraciones de cocina */}
        {pedido.observaciones && (
          <div className="bg-amber-500/10 border border-amber-500/30 p-2.5 rounded-xl text-xs flex items-start gap-2">
            <FileText size={15} className="text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wider block">Aclaración</span>
              <span className="text-amber-200/90 font-medium leading-tight">{pedido.observaciones}</span>
            </div>
          </div>
        )}

        {/* Lista de Productos detallada */}
        <div>
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">Artículos</span>
          <ResumenProductos productos={productos} />
        </div>

        {/* Desglose de totales */}
        <div className="pt-2 border-t border-white/10 flex items-center justify-between text-xs font-bold">
          <span className="text-slate-400">Total a pagar:</span>
          <span className="text-base font-black font-mono text-emerald-400">{formatearPrecio(pedido.total || 0)}</span>
        </div>

        {/* Acciones: WhatsApp y Volver */}
        <div className="flex flex-col gap-2 pt-1">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black shadow-md flex items-center justify-center gap-2 transition-all active:scale-98"
          >
            <MessageCircle size={16} />
            <span>¿Dudas con tu pedido? Escribinos por WhatsApp</span>
          </a>

          <div className="flex items-center justify-between pt-1">
            <a
              href="https://chefsy.xyz/"
              className="inline-flex items-center gap-1.5 text-slate-400 hover:text-white text-xs font-medium transition-colors"
            >
              <ArrowLeft size={13} /><span>Volver a la tienda</span>
            </a>
            <span className="text-slate-500 text-[10px]">Powered by Chefsy</span>
          </div>
        </div>
      </div>
    </div>
  )

  return (
    <div className="fixed inset-0 w-full h-full overflow-hidden bg-slate-950 select-none">
      {/* 1. Capa 0: Mapa interactivo Fullscreen 100% de la pantalla */}
      <div className="absolute inset-0 w-full h-full z-0">
        {bloqueContenido}
      </div>

      {/* 2. Capa Superior: Cápsula flotante del Header / Estado */}
      <div className="fixed top-3 sm:top-4 inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[480px] z-30 pointer-events-auto">
        {headerConStack}
      </div>

      {/* 3. Cartel Informativo Flotante (Va directo a tu casa / Entregas previas / Cocina) */}
      {cartelEstado}

      {/* 5. Capa Inferior: BottomSheet Desplegable estilo iOS */}
      <div className="fixed bottom-0 inset-x-0 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[480px] z-30 pointer-events-auto">
        {bottomSheet}
      </div>
    </div>
  )
}


