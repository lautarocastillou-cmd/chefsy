'use client'

import { useMemo } from 'react'
import Image from 'next/image'
import { Check, Gift, Loader2, Lock } from 'lucide-react'

interface Premio {
  id: string
  productoId: string
  nombre: string
  precioPuntos: number
  imagen: string | null
  disponible: boolean
}

interface Movimiento {
  tipo: string
  concepto: string
  puntos: number
  fecha: string | null
}

interface SolicitudPin {
  codigo: string
  estado: 'pendiente' | 'aprobada' | 'rechazada'
  creadaEn: string
  activadaEn: string | null
}

interface Cuenta {
  saldo: number
  tienePin: boolean
  nombre: string | null
  movimientos: Movimiento[]
  solicitud: SolicitudPin | null
}

const ETIQUETAS_MOVIMIENTO: Record<string, string> = {
  pedido: 'Pedido',
  cancelacion: 'Pedido cancelado',
  canje: 'Canje de premio',
  canje_revertido: 'Canje devuelto',
  ajuste: 'Ajuste',
  ajuste_admin: 'Ajuste de Chefsitos',
}

const numero = new Intl.NumberFormat('es-AR')

function formatearChefsitos(valor: number): string {
  return numero.format(Math.round(Number(valor) || 0))
}

function formatearFecha(valor: string | null): string {
  if (!valor) return ''
  const fecha = new Date(valor)
  if (Number.isNaN(fecha.getTime())) return ''
  return fecha.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit' })
}

interface Props {
  cuenta: Cuenta
  premios: Premio[]
  cargandoPremios: boolean
  premiosActivos: boolean
  onElegirPremio: (premio: Premio) => void
  onGestionarPin: () => void
  onConsultarOtro: () => void
  onVerMovimientos: () => void
}

/**
 * Pantalla de cuenta: el corazón de la tienda de Chefsitos.
 *
 * El saldo manda: es lo único que el cliente viene a ver. Debajo, una barra
 * muestra cuánto falta para el premio más barato que todavía puede
 * الوصول, y los premios se muestran como tarjetas con la foto real del
 * producto del catálogo.
 */
export default function PantallaCuentaChefsitos({
  cuenta,
  premios,
  cargandoPremios,
  premiosActivos,
  onElegirPremio,
  onGestionarPin,
  onConsultarOtro,
  onVerMovimientos,
}: Props) {
  // El premio más barato que todavía NO puede canjear: es el que marca la
  // barra de progreso. Si ya puede todos, se muestra el más caro.
  const alcanzables = premios.filter((p) => p.disponible && p.precioPuntos <= cuenta.saldo)
  const pendientes = premios
    .filter((p) => p.disponible && p.precioPuntos > cuenta.saldo)
    .sort((a, b) => a.precioPuntos - b.precioPuntos)
  const proximo = pendientes[0] ?? null
  const progreso = proximo
    ? Math.min(100, Math.round((cuenta.saldo / proximo.precioPuntos) * 100))
    : 100

  // Estado de la solicitud de PIN, para que el cliente sepa si el local ya
  // la activo sin tener que pedirle que le avise.
  const estadoSolicitud = useMemo(() => {
    const solicitud = cuenta.solicitud
    if (!solicitud) return null
    if (solicitud.estado === 'aprobada') {
      return { texto: 'PIN activado', tone: 'aprobada' as const }
    }
    if (solicitud.estado === 'rechazada') {
      return { texto: 'Solicitud rechazada', tone: 'rechazada' as const }
    }
    return { texto: `Código ${solicitud.codigo} pendiente`, tone: 'pendiente' as const }
  }, [cuenta.solicitud])

  return (
    <div className="cf-entra space-y-6">
      {/* Saldo: la protagonista */}
      <section
        className="cf-tarjeta-brillante relative overflow-hidden p-5 sm:p-6"
        aria-label="Saldo disponible"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-10 -top-14 h-44 w-44 rounded-full bg-[var(--cf-verde)] opacity-[0.13] blur-2xl"
        />
        <div className="relative">
          <p className="cf-etiqueta-seccion">Saldo disponible</p>
          <p className="cf-display mt-2 text-6xl leading-none text-white tabular-nums sm:text-7xl">
            {formatearChefsitos(cuenta.saldo)}
          </p>
          <p className="cf-cuerpo mt-1 text-sm font-bold uppercase tracking-[0.18em] text-[var(--cf-verde)]">
            Chefsitos
          </p>

          {cuenta.nombre && (
            <p className="cf-cuerpo mt-3 text-sm text-[var(--cf-texto-2)]">
              Hola, <span className="font-bold text-white">{cuenta.nombre}</span>
            </p>
          )}
        </div>
      </section>

      {/* Progreso hacia el próximo premio */}
      {proximo && (
        <section
          className="cf-tarjeta p-4 sm:p-5"
          aria-label="Progreso hacia el próximo premio"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="cf-etiqueta-seccion">Tu próximo premio</p>
              <p className="cf-titulo mt-2 truncate text-lg text-white">
                {proximo.nombre}
              </p>
              <p className="cf-cuerpo mt-1 text-xs text-[var(--cf-texto-2)]">
                Te faltan{' '}
                <span className="font-bold text-[var(--cf-cheddar)]">
                  {formatearChefsitos(proximo.precioPuntos - cuenta.saldo)}
                </span>{' '}
                Chefsitos
              </p>
            </div>
            <span className="cf-chip cf-chip-cheddar shrink-0">
              {formatearChefsitos(proximo.precioPuntos)} pts
            </span>
          </div>

          <div
            className="cf-progreso mt-4"
            role="progressbar"
            aria-valuenow={progreso}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={'Progreso para ' + proximo.nombre}
          >
            <div className="cf-progreso-relleno" style={{ width: progreso + '%' }} />
          </div>
          <p className="cf-cuerpo mt-2 text-[11px] text-[var(--cf-texto-3)]">
            {progreso}% del camino
          </p>
        </section>
      )}

      {/* PIN */}
      <section className="cf-tarjeta flex items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <span
            className={
              'grid h-9 w-9 shrink-0 place-items-center rounded-xl ' +
              (cuenta.tienePin
                ? 'bg-[var(--cf-verde-tenue)] text-[var(--cf-verde)]'
                : 'bg-[var(--cf-cheddar-tenue)] text-[var(--cf-cheddar)]')
            }
          >
            <Lock size={16} />
          </span>
          <div className="min-w-0">
            <p className="cf-cuerpo text-sm font-bold text-white">
              {cuenta.tienePin ? 'PIN activo' : 'Todavía no tenés PIN'}
            </p>
            <p className="cf-cuerpo text-[11px] text-[var(--cf-texto-3)]">
              {cuenta.tienePin
                ? 'Pedilo para canjear tus Chefsitos.'
                : 'Elegí tu PIN y mandá el código al local por WhatsApp para poder canjear.'}
            </p>
            {estadoSolicitud && (
              <p
                className={
                  'cf-cuerpo mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ' +
                  (estadoSolicitud.tone === 'pendiente'
                    ? 'bg-[var(--cf-cheddar-tenue)] text-[var(--cf-cheddar)]'
                    : estadoSolicitud.tone === 'aprobada'
                      ? 'bg-[var(--cf-verde-tenue)] text-[var(--cf-verde)]'
                      : 'bg-red-500/15 text-red-300')
                }
              >
                {estadoSolicitud.texto}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onGestionarPin}
          className="cf-boton cf-boton-fantasma shrink-0 px-3 py-2 text-xs"
        >
          {cuenta.tienePin ? 'Cambiar' : 'Elegir mi PIN'}
        </button>
      </section>

      {/* Premios */}
      <section aria-label="Premios para canjear">
        <div className="cf-etiqueta-seccion mb-3">
          {alcanzables.length > 0
            ? 'Podés canjear ahora'
            : 'Premios para canjear'}
        </div>

        {cargandoPremios ? (
          <div className="cf-cuerpo flex items-center gap-2 py-6 text-xs font-semibold text-[var(--cf-texto-3)]">
            <Loader2 size={14} className="animate-spin" /> Cargando premios...
          </div>
        ) : !premiosActivos ? (
          <p className="cf-tarjeta px-4 py-5 text-center text-xs text-[var(--cf-texto-2)]">
            Los Chefsitos están en pausa por ahora. Tu saldo queda guardado.
          </p>
        ) : premios.length === 0 ? (
          <p className="cf-tarjeta px-4 py-5 text-center text-xs text-[var(--cf-texto-2)]">
            Todavía no hay premios publicados.
          </p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {premios.map((premio, indice) => {
              const faltan = premio.precioPuntos - cuenta.saldo
              const puede = premio.disponible && faltan <= 0
              return (
                <li
                  key={premio.id}
                  className={
                    'cf-premio cf-entra-lista ' +
                    (!premio.disponible ? 'cf-premio-sin-stock' : '')
                  }
                  style={{ animationDelay: Math.min(indice, 8) * 45 + 'ms' }}
                >
                  <div className="cf-premio-brillo" aria-hidden="true" />

                  {/* Foto del producto del catálogo */}
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--cf-panel-2)]">
                    {premio.imagen ? (
                      <Image
                        src={premio.imagen}
                        alt={premio.nombre}
                        fill
                        sizes="(max-width: 640px) 45vw, 240px"
                        className="object-cover"
                      />
                    ) : (
                      <span className="grid h-full w-full place-items-center">
                        <Gift size={26} className="text-[var(--cf-verde)] opacity-40" />
                      </span>
                    )}

                    {!premio.disponible && (
                      <span className="absolute inset-0 grid place-items-center bg-black/60">
                        <span className="cf-chip bg-black/50 text-white">
                          Sin stock
                        </span>
                      </span>
                    )}

                    {puede && (
                      <span className="cf-tache">
                        <Check size={14} strokeWidth={3} />
                      </span>
                    )}
                  </div>

                  <div className="p-3">
                    <p className="cf-cuerpo line-clamp-2 min-h-[2.25rem] text-[13px] font-bold leading-tight text-white">
                      {premio.nombre}
                    </p>

                    <p className="cf-display mt-1.5 text-2xl leading-none text-[var(--cf-cheddar)] tabular-nums">
                      {formatearChefsitos(premio.precioPuntos)}
                      <span className="ml-1 text-xs text-[var(--cf-texto-3)]">PTS</span>
                    </p>

                    <button
                      type="button"
                      disabled={!puede}
                      onClick={() => onElegirPremio(premio)}
                      className={
                        'cf-boton mt-3 w-full px-2 py-2 text-xs ' +
                        (puede ? 'cf-boton-verde' : 'cf-boton-fantasma')
                      }
                    >
                      {puede ? 'Canjear' : 'Faltan ' + formatearChefsitos(faltan)}
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* Movimientos */}
      {cuenta.movimientos.length > 0 && (
        <section aria-label="Últimos movimientos">
          <div className="cf-etiqueta-seccion mb-3">Últimos movimientos</div>
          <ul className="cf-tarjeta divide-y divide-[var(--cf-borde)] overflow-hidden">
            {cuenta.movimientos.slice(0, 5).map((mov, indice) => (
              <li
                key={(mov.fecha ?? '') + '-' + indice}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="cf-cuerpo truncate text-[13px] font-semibold text-white">
                    {ETIQUETAS_MOVIMIENTO[mov.concepto] ?? mov.concepto}
                  </p>
                  <p className="cf-cuerpo text-[11px] text-[var(--cf-texto-3)]">
                    {formatearFecha(mov.fecha)}
                  </p>
                </div>
                <span
                  className={
                    'cf-display shrink-0 text-lg leading-none tabular-nums ' +
                    (mov.puntos >= 0 ? 'text-[var(--cf-verde)]' : 'text-[var(--cf-texto-3)]')
                  }
                >
                  {mov.puntos >= 0 ? '+' : '−'}
                  {formatearChefsitos(Math.abs(mov.puntos))}
                </span>
              </li>
            ))}
          </ul>

          {cuenta.movimientos.length > 5 && (
            <button
              type="button"
              onClick={onVerMovimientos}
              className="cf-boton cf-boton-fantasma mt-3 w-full px-3 py-2 text-xs"
            >
              Ver todos los movimientos
            </button>
          )}
        </section>
      )}

      <button
        type="button"
        onClick={onConsultarOtro}
        className="cf-boton cf-boton-fantasma w-full px-3 py-2.5 text-xs"
      >
        Consultar otro teléfono
      </button>
    </div>
  )
}
