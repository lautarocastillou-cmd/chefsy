'use client'

import { conceptoClub } from '@/lib/club-chefsitos'

import { useMemo, useState } from 'react'
import { organizarPremios } from '@/lib/premios-chefsitos'
import { detallePremio, metales, objetivoVisible, type PerfilClub } from '@/lib/club-chefsitos'
import { TarjetaClub, VidaClub } from './TarjetaClub'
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
  club: PerfilClub | null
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
  onObjetivo: (premio:string|null) => Promise<void>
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
 * alcanzar, y los premios se muestran como tarjetas con la foto real del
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
  onObjetivo,
}: Props) {
  const club = cuenta.club
  const [filtro, filtrar] = useState('Todos')
  const [guardando, guardar] = useState(false)
  const [mensaje, avisar] = useState('')
  const catalogo = premios.map(p => {
    const regla = detallePremio(club,p.id)
    return {...p,...regla,disponible:p.disponible && !regla.bloqueado}
  }).filter(p=>!p.vencido && !(club?.reglasPremios && club.premios[p.id]?.agotado))
  const activo = premiosActivos && !cargandoPremios
  const { ordenados, proximo: sugerencia, progreso: avance, listos } = organizarPremios(catalogo, cuenta.saldo, activo)
  if(club?.reglasPremios) ordenados.sort((a,b)=>(club.premios[a.id]?.orden||10000)-(club.premios[b.id]?.orden||10000))
  const objetivo = objetivoVisible(club,catalogo,cuenta.saldo,activo)
  const proximo = objetivo?.premio ?? sugerencia
  const progreso = objetivo?.porcentaje ?? avance
  const grupos = [
    {titulo:'Todos', items:ordenados},
    {titulo:'Ya son tuyos',items:ordenados.filter(p=>p.disponible && p.precioPuntos<=cuenta.saldo)},
    {titulo:'Muy cerca',items:ordenados.filter(p=>p.disponible && p.precioPuntos>cuenta.saldo && cuenta.saldo>=p.precioPuntos*.75)},
    {titulo:'Exclusivos',items:ordenados.filter(p=>p.minimo>0)},
    {titulo:'Edición limitada',items:ordenados.filter(p=>p.hasta)},
  ].filter(g=>g.items.length)
  const grupo = club?.opciones.secciones ? grupos.find(g=>g.titulo===filtro) ?? grupos[0] : grupos[0]
  async function elegir(id:string|null) {
    guardar(true)
    avisar('')
    try {
      await onObjetivo(id)
      avisar(id ? 'Objetivo guardado' : 'Objetivo quitado')
    } catch { avisar('No pudimos guardar el objetivo. Intentá otra vez.') }
    finally { guardar(false) }
  }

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
      {club?.opciones.tarjeta ? <>
        <h1 id="chefsitos-titulo" className="sr-only">Tus Chefsitos</h1>
        <TarjetaClub perfil={club} nombre={cuenta.nombre || 'Socio'} saldo={cuenta.saldo}/>
      </> : <section className="cf-pase cf-socio" aria-label="Saldo disponible">
        <h1 id="chefsitos-titulo" className="cf-kicker">Tus Chefsitos</h1>
        <p className="cf-display cf-saldo" style={{ fontSize: Math.min(17, 117 / formatearChefsitos(cuenta.saldo).length) + 'cqi' }} key={cuenta.saldo}>
          {formatearChefsitos(cuenta.saldo)}
        </p>
        <Image src="/burger-loca.webp" alt="" width={200} height={200} />
        <div className="cf-pie">
          <span className="truncate">{cuenta.nombre || 'Chefsy Club'}</span>
          <span className="shrink-0">{listos ? (listos === 1 ? '1 premio listo' : listos + ' premios listos') : 'Tarjeta de socio'}</span>
        </div>
      </section>}
      {club && <VidaClub perfil={club}/>}

      {/* Progreso hacia el próximo premio */}
      {proximo && (
        <section
          className="cf-tarjeta p-4 sm:p-5"
          aria-label="Progreso hacia el próximo premio"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="cf-etiqueta-seccion">{objetivo ? 'Mi objetivo' : progreso >= 80 ? '¡Ya casi es tuyo!' : 'Tu próximo premio'}</p>
              <p className="cf-titulo mt-2 break-words text-lg text-white">
                {proximo.nombre}
              </p>
              <p className="cf-cuerpo mt-1 text-xs text-[var(--cf-texto-2)]">
                {objetivo?.faltan === 0 ? '¡Ya podés canjearlo!' : <>Te faltan{' '}
                <span className="font-bold text-[var(--cf-cheddar)]">
                  {formatearChefsitos(proximo.precioPuntos - cuenta.saldo)}
                </span>{' '}
                Chefsitos</>}
              </p>
            </div>
            {proximo.imagen ? (
              <Image src={proximo.imagen} alt="" width={88} height={88} className="h-20 w-20 shrink-0 rounded-2xl object-cover" />
            ) : <span className="cf-chip cf-chip-cheddar shrink-0">
              {formatearChefsitos(proximo.precioPuntos)} pts
            </span>}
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
            {objetivo && objetivo.pesos>0 && ' · Aproximadamente $'+objetivo.pesos.toLocaleString('es-AR')+' en compras sin contar bonos'}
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
                ? 'Ya podés usarlo para canjear premios.'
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
        <div className="cf-titulo mb-3 text-2xl">
          {listos > 0
            ? 'Tus premios'
            : 'Premios para canjear'}
        </div>

        {club?.opciones.secciones && grupos.length>1 && <div className="mb-4 flex flex-wrap gap-2">
          {grupos.map(g=><button key={g.titulo} type="button" aria-pressed={grupo===g}
            className={'cf-boton px-3 py-2 text-xs '+(grupo===g ? 'cf-boton-cheddar' : 'cf-boton-fantasma')}
            onClick={()=>filtrar(g.titulo)}>{g.titulo} · {g.items.length}</button>)}
        </div>}
        {mensaje && <p role="status" className="mb-3 text-sm">{mensaje}</p>}
        {club?.opciones.objetivos && club.objetivo && !objetivo && activo &&
          <button type="button" className="cf-boton cf-boton-fantasma mb-3 w-full text-xs" disabled={guardando} onClick={()=>elegir(null)}>Quitar objetivo no disponible</button>}
        {cargandoPremios ? (
          <div className="cf-cuerpo flex items-center gap-2 py-6 text-xs font-semibold text-[var(--cf-texto-3)]">
            <Loader2 size={14} className="animate-spin" /> Cargando premios...
          </div>
        ) : !premiosActivos ? (
          <p className="cf-tarjeta px-4 py-5 text-center text-xs text-[var(--cf-texto-2)]">
            Los Chefsitos están en pausa por ahora. Tu saldo queda guardado.
          </p>
        ) : catalogo.length === 0 ? (
          <p className="cf-tarjeta px-4 py-5 text-center text-xs text-[var(--cf-texto-2)]">
            Todavía no hay premios publicados.
          </p>
        ) : (
          <ul className="grid grid-cols-2 gap-3">
            {grupo?.items.map((premio, indice) => {
              const faltan = premio.precioPuntos - cuenta.saldo
              const puede = premio.disponible && faltan <= 0
              return (
                <li
                  key={premio.id}
                  className={
                    'cf-premio cf-entra-lista ' +
                    (!premio.disponible && !premio.bloqueado ? 'cf-premio-sin-stock' : '')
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
                          {premio.bloqueado ? metales[premio.minimo] : 'Sin stock'}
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
                      {club?.reglasPremios && club.premios[premio.id]?.etiqueta && <span className="block text-amber-300">{club.premios[premio.id].etiqueta}</span>}
                      {premio.nombre}
                    </p>

                    {club?.reglasPremios && <small>{club.premios[premio.id]?.descripcion}</small>}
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
                        (puede ? 'cf-boton-cheddar' : 'cf-boton-fantasma')
                      }
                    >
                      {premio.bloqueado ? 'Desde '+metales[premio.minimo] : !premio.disponible ? 'Sin stock' : puede ? 'Quiero mi premio' : 'Faltan ' + formatearChefsitos(faltan)}
                    </button>
                    {premio.hasta && <p className="mt-2 text-xs text-amber-200">Hasta {premio.hasta.split('-').reverse().join('/')}</p>}
                    {club?.opciones.objetivos && premio.disponible && (!puede || club.objetivo===premio.id) &&
                      <button className="cf-boton mt-1 w-full text-xs text-amber-300" type="button" disabled={guardando}
                        onClick={()=>elegir(club.objetivo===premio.id ? null : premio.id)}>
                        {club.objetivo===premio.id ? 'Quitar objetivo' : 'Elegir objetivo'}
                      </button>}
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
          <div className="cf-etiqueta-seccion mb-3">Tu actividad</div>
          <ul className="cf-tarjeta divide-y divide-[var(--cf-borde)] overflow-hidden">
            {cuenta.movimientos.slice(0, 5).map((mov, indice) => (
              <li
                key={(mov.fecha ?? '') + '-' + indice}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="cf-cuerpo truncate text-[13px] font-semibold text-white">
                    {ETIQUETAS_MOVIMIENTO[mov.concepto] ?? conceptoClub(mov.concepto)}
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
              Ver actividad reciente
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
