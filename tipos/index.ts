// ─────────────────────────────────────────────────────
// tipos/index.ts
// Todos los tipos del sistema Chefsy
// ─────────────────────────────────────────────────────

/** Estados posibles de un pedido, en orden de flujo */
export type EstadoPedido =
  | 'nuevo'
  | 'en_cocina'
  | 'listo'
  | 'en_camino'
  | 'entregado'
  | 'cancelado'

/** Métodos de pago aceptados */
export type MetodoPago = 'efectivo' | 'tarjeta' | 'transferencia' | 'mixto' | 'sin_especificar' | 'puntos'

/** Forma en que el cliente recibe el pedido */
export type TipoEntrega = 'delivery' | 'retiro' | 'consumo_local'

/** Tipo de turno operativo: mediodía vs noche vs prueba */
export type TipoTurno = 'mediodia' | 'noche' | 'prueba'

/** Coordenadas geográficas de entrega */
export interface Coordenadas {
  latitud: number
  longitud: number
}

/** Un producto dentro de un pedido */
export interface ProductoPedido {
  id: string
  nombre: string
  cantidad: number
  precio: number
  idCatalogo?: string
  categoriaId?: string
  coccion?: 'fritas' | 'al_horno' | string
}

export interface PuntoRutaBreadcrumb {
  lat: number
  lng: number
  t: string // ISO timestamp
  speed?: number | null
}

/** Estructura completa de un pedido */
export interface Pedido {
  id: string
  cliente: string
  telefono: string
  tipoEntrega: TipoEntrega
  direccion: string
  coordenadas?: Coordenadas
  productos: ProductoPedido[]
  total: number
  costoEnvio?: number
  distanciaKm?: number
  envioManual?: boolean
  estado: EstadoPedido
  metodoPago: MetodoPago
  observaciones?: string
  hora: string
  fecha: string
  created_at?: string
  cocina_at?: string | null
  listo_at?: string | null
  en_camino_at?: string | null
  entregado_at?: string | null
  cadete_coordenadas?: Coordenadas | null
  cadete_volviendo_al_local?: boolean
  pago_confirmado?: boolean
  cadete_id?: string | null
  cadete_nombre?: string | null
  notificacion_manual?: string | null
  /** Montos parciales para pagos mixtos (divididos) */
  montoEfectivo?: number
  montoTransferencia?: number
  montoTarjeta?: number
  push_subscription?: any | null
  turno_tipo?: TipoTurno
  archivado?: boolean
  ruta_historial?: PuntoRutaBreadcrumb[] | null
  orden_entrega?: number | null
  paradas_previas?: number
  total_paradas?: number
  parada_actual?: number
  es_proxima_entrega?: boolean
  total_previos?: number
  previos_entregados?: number
  itinerario_paradas?: any[]
  cadete_gps_activo?: boolean
  cadete_ocupado_en_otro_viaje?: boolean
  /** Del último punto recibido en vivo. Rumbo en grados y velocidad en m/s, null si el GPS no los informó. */
  gps_rumbo?: number | null
  gps_velocidad?: number | null
  gps_precision?: number | null
  gps_intervalo?: number | null
  es_prueba?: boolean
  puntos_ganados?: number | null
  puntos_gastados?: number | null
}

export interface CadetePagoExtra {
  id: string
  cadete_id: string
  cadete_nombre: string
  monto: number
  motivo: string
  fecha: string
  turno_tipo?: TipoTurno | string
  creado_por?: string
  created_at?: string
}

export type { CategoriaCatalogo, ProductoCatalogo, FilaProductoPedido } from './catalogo'

/** Usuario autenticado (admin, cadete, cajero o jefe) */
export type RolUsuario = 'admin' | 'cadete' | 'cajero' | 'jefe'

export interface Usuario {
  usuario: string
  nombre:  string
  rol:     RolUsuario
}

/** Estado del turno operativo activo */
export interface EstadoTurno {
  activo: boolean
  cajaInicial: number
  fechaInicio: string | null
  tipoTurno?: TipoTurno
}

/** Pedido activo almacenado en localStorage para el botón flotante de la tienda */
export interface PedidoActivo {
  id: string
  clienteNombre: string
  tipoEntrega: 'delivery' | 'retiro'
  timestamp: number
  estado?: string
}
