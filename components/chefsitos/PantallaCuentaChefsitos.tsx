'use client'

import { conceptoClub } from '@/lib/club-chefsitos'

import { useState, type FormEvent, type ReactNode } from 'react'
import { organizarPremios } from '@/lib/premios-chefsitos'
import { detallePremio, metales, objetivoVisible, type PerfilClub } from '@/lib/club-chefsitos'
import { TarjetaClub, VidaClub } from './TarjetaClub'
import Image from 'next/image'
import { Check, Gift, History, Loader2, LogOut, RefreshCw, RotateCcw, UserRound } from 'lucide-react'

import { CampoPin, type Regla } from './AccesoClub'

export interface Premio {
  id: string
  compatibles?: string[]
  productoId: string
  nombre: string
  precioPuntos: number
  imagen: string | null
  disponible: boolean
}

function FotoPremio({ imagen, visible }: { imagen: string | null; visible: boolean }) {
  const [cargada, mostrar] = useState(false)
  return <>
    <div className="cf-foto-base">
      <Gift size={44} strokeWidth={1.6}/>
    </div>
    {imagen && <Image src={imagen} alt="" fill
      loading={visible ? 'eager' : 'lazy'} onLoad={()=>mostrar(true)} onError={()=>mostrar(false)}
      style={{opacity: cargada ? 1 : 0}}
      sizes="(max-width: 640px) 45vw, 280px" className="object-cover bg-[var(--cf-panel-2)]"/>}
  </>
}

interface Movimiento {
  concepto: string
  puntos: number
  fecha: string | null
}

export interface Cuenta {
  club: PerfilClub | null
  saldo: number
  telefono: string
  nombre: string | null
  desde: string
  movimientos: Movimiento[]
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
  return fecha.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' })
}

interface Props {
  cuenta: Cuenta
  regla: Regla
  premios: Premio[]
  cargandoPremios: boolean
  errorCatalogo: boolean
  abierto: boolean
  ocupado: boolean
  aviso: ReactNode
  limpiar: () => void
  gestionar: (datos: Record<string,unknown>) => Promise<void>
  onElegirPremio: (premio: Premio) => void
  onReproducirBienvenida?: () => void
}

const secciones = [
  { nombre: 'Premios', icono: Gift },
  { nombre: 'Actividad', icono: History },
  { nombre: 'Perfil', icono: UserRound },
] as const

export default function PantallaCuentaChefsitos({
  cuenta, regla, premios, cargandoPremios, errorCatalogo, abierto, gestionar, ocupado, aviso, limpiar, onElegirPremio, onReproducirBienvenida,
}: Props) {
  const [vista, mostrar] = useState<string>('Premios')
  const [filtro, filtrar] = useState('Todos')
  const club = cuenta.club
  const premiosActivos = regla.activo
  const recargar = () => gestionar({ accion: 'consultar' })
  const elegir = (premio: string | null) => gestionar({ accion: 'objetivo', premio })
  function enviar(e: FormEvent<HTMLFormElement>, accion: string) {
    e.preventDefault()
    void gestionar({ accion, ...Object.fromEntries(new FormData(e.currentTarget)) })
  }
  const catalogo = premios.filter(p=>!p.id.startsWith('extra:') || (p.compatibles?.length && Array.isArray(club?.pedidos))).map(p => {
    const regla = detallePremio(club,p.id)
    return {...p,...regla,disponible:p.disponible && !regla.bloqueado}
  }).filter(p=>!p.vencido && !(club?.reglasPremios && club.premios[p.id]?.agotado))
  const activo = premiosActivos && !cargandoPremios && !errorCatalogo
  const { ordenados, proximo: sugerencia, progreso: avance, listos } = organizarPremios(catalogo, cuenta.saldo, activo)
  if(club?.reglasPremios) ordenados.sort((a,b)=>(club.premios[a.id]?.orden||10000)-(club.premios[b.id]?.orden||10000))
  const objetivo = objetivoVisible(club,catalogo,cuenta.saldo,activo)
  const proximo = objetivo?.premio ?? sugerencia
  const progreso = objetivo?.porcentaje ?? avance
  const grupos = [
    {titulo:'Todos', items:ordenados},
    {titulo:'Para canjear',items:ordenados.filter(p=>p.disponible && p.precioPuntos<=cuenta.saldo)},
    {titulo:'Extras',items:ordenados.filter(p=>p.id.startsWith('extra:'))},
    {titulo:'Muy cerca',items:ordenados.filter(p=>p.disponible && p.precioPuntos>cuenta.saldo && cuenta.saldo>=p.precioPuntos*.75)},
    {titulo:'Exclusivos',items:ordenados.filter(p=>p.minimo>0)},
    {titulo:'Edición limitada',items:ordenados.filter(p=>p.hasta)},
  ].filter((g,i)=>g.items.length && (i < 3 || club?.opciones.secciones))
  const grupo = grupos.find(g=>g.titulo===filtro) ?? grupos[0]

  const progresoPremio = proximo && <section className="cf-tarjeta p-4" aria-label="Progreso al premio">
    <div className="flex items-center justify-between gap-2">
      <span className="cf-kicker text-amber-300">{objetivo ? 'Mi objetivo' : 'Próximo premio'}</span>
      <strong className="text-xs">{progreso}%</strong>
    </div>
    <h2 className="cf-titulo my-2 break-words text-xl">{proximo.nombre}</h2>
    <div className="cf-progreso" role="progressbar" aria-label={proximo.nombre} aria-valuenow={progreso} aria-valuemin={0} aria-valuemax={100}>
      <div className="cf-progreso-relleno" style={{width: progreso+'%'}}/>
    </div>
    <p className="cf-ayuda mt-2">{objetivo?.faltan === 0 ? 'Ya podés canjearlo.' :
      'Te faltan '+numero.format(proximo.precioPuntos-cuenta.saldo)+' Chefsitos.'}
      {objetivo && objetivo.pesos>0 && ' Unos $'+numero.format(objetivo.pesos)+' en compras sin bonos.'}</p>
  </section>

  return <div className="cf-cuenta cf-entra">
    <aside className="min-w-0 space-y-4">
      {club?.opciones.tarjeta ? <>
        <h1 id="chefsitos-titulo" className="sr-only">Tus Chefsitos</h1>
        <TarjetaClub perfil={club} nombre={cuenta.nombre || 'Socio'} saldo={cuenta.saldo}/>
      </> : <section data-pase-club className="cf-pase cf-socio" aria-label="Saldo disponible">
        <h1 id="chefsitos-titulo" className="cf-kicker">Tus Chefsitos</h1>
        <p className="cf-display cf-saldo" style={{ fontSize: Math.min(17, 117 / formatearChefsitos(cuenta.saldo).length) + 'cqi' }} key={cuenta.saldo}>
          {formatearChefsitos(cuenta.saldo)}
        </p>
        <Image src="/burger-loca.webp" alt="" width={200} height={200} loading="eager" />
        <div className="cf-pie">
          <span className="truncate">{cuenta.nombre || 'Chefsy Club'}</span>
          <span className="shrink-0">{listos ? (listos === 1 ? '1 premio listo' : listos + ' premios listos') : 'Tarjeta de socio'}</span>
        </div>
      </section>}

      {onReproducirBienvenida && <button type="button" onClick={onReproducirBienvenida} disabled={ocupado}
        className="inline-flex items-center gap-1.5 px-1 text-xs font-bold text-[var(--cf-cheddar)] disabled:opacity-50">
        <RotateCcw size={14}/> Reproducir bienvenida
      </button>}
      <div className="flex items-center justify-between gap-3 px-1">
        <p className="cf-ayuda">{regla.activo ? '1 Chefsito cada $' + numero.format(regla.cadaPesos) + ' en pedidos entregados' : 'Acumulación y canjes en pausa'}</p>
        <button onClick={recargar} disabled={ocupado} className="cf-refrescar" aria-label="Actualizar saldo y premios"><RefreshCw size={16} className={ocupado ? 'animate-spin' : ''}/></button>
      </div>
      {vista === 'Premios' && <div className="hidden lg:block">{progresoPremio}</div>}
    </aside>
    <div className="min-w-0 space-y-5">
      <nav className="cf-tabs" aria-label="Mi cuenta">
        {secciones.map(({ nombre, icono: Icono })=><button key={nombre} aria-pressed={vista===nombre}
          disabled={ocupado} onClick={()=>{ limpiar(); mostrar(nombre) }}><Icono size={16}/>{nombre}</button>)}
      </nav>
      {aviso}
      {vista === 'Premios' && <>
        <div className="lg:hidden">{progresoPremio}</div>
        <section aria-label="Tienda de premios">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="cf-titulo text-3xl">Tienda de premios</h2>
            {listos>0 && <span className="text-xs font-bold text-emerald-300">{listos===1?'1 disponible':listos+' disponibles'}</span>}
          </div>
        {!abierto && premiosActivos && !cargandoPremios && <p className="cf-ayuda mb-3">El local está cerrado. Podés mirar los premios y canjear cuando abra.</p>}
        {grupos.length>1 && <div className="cf-filtros">
          {grupos.map(g=><button key={g.titulo} type="button" aria-pressed={grupo===g}
            className={'cf-boton px-3 py-2 text-xs '+(grupo===g ? 'cf-boton-cheddar' : 'cf-boton-fantasma')}
            onClick={()=>filtrar(g.titulo)}>{g.titulo} · {g.items.length}</button>)}
        </div>}

        {club?.opciones.objetivos && club.objetivo && !objetivo && activo &&
          <button type="button" className="cf-boton cf-boton-fantasma mb-3 w-full text-xs" disabled={ocupado} onClick={()=>elegir(null)}>Quitar objetivo no disponible</button>}
        {errorCatalogo ? <div className="cf-tarjeta p-5 text-center">
          <p className="cf-ayuda">No pudimos cargar la tienda.</p>
          <button className="cf-link" disabled={ocupado} onClick={recargar}>Reintentar</button></div> : cargandoPremios ? (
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
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
            {grupo?.items.map((premio, indice) => {
              const faltan = premio.precioPuntos - cuenta.saldo
              const puede = premio.disponible && faltan <= 0
              return (
                <li
                  key={premio.id}
                  className={
                    'cf-premio cf-entra-lista flex flex-col ' +
                    (!premio.disponible && !premio.bloqueado ? 'cf-premio-sin-stock' : '')
                  }
                  style={{ animationDelay: Math.min(indice, 8) * 45 + 'ms' }}
                >
                  <div className="cf-premio-brillo" aria-hidden="true" />

                  {/* Foto del producto del catálogo */}
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--cf-panel-2)]">
                    <FotoPremio key={premio.imagen} imagen={premio.imagen} visible={indice < 6}/>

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

                  <div className="flex flex-1 flex-col p-3 sm:p-4">
                    <p className="cf-cuerpo line-clamp-2 min-h-[2.25rem] text-[13px] font-bold leading-tight text-white">
                      {club?.reglasPremios && club.premios[premio.id]?.etiqueta && <span className="block text-amber-300">{club.premios[premio.id].etiqueta}</span>}
                      {premio.nombre}
                    </p>

                    {premio.id.startsWith('extra:') && <small className="text-amber-200">Extra para un plato de la carta</small>}
                    {club?.reglasPremios && <small>{club.premios[premio.id]?.descripcion}</small>}
                    <p className="cf-display mt-auto pt-3 text-2xl leading-none text-[var(--cf-cheddar)] tabular-nums">
                      {formatearChefsitos(premio.precioPuntos)}
                      <span className="ml-1 text-xs text-[var(--cf-texto-3)]">Chefsitos</span>
                    </p>

                    <button
                      type="button"
                      disabled={!puede || ocupado || !abierto}
                      onClick={() => onElegirPremio(premio)}
                      className={
                        'cf-boton mt-3 w-full px-2 py-2 text-xs ' +
                        (puede ? 'cf-boton-cheddar' : 'cf-boton-fantasma')
                      }
                    >
                      {premio.bloqueado ? 'Desde '+metales[premio.minimo] : !premio.disponible ? 'Sin stock' : puede ? (abierto ? (premio.id.startsWith('extra:') ? 'Elegir en la carta' : 'Canjear') : 'Local cerrado') : 'Faltan ' + formatearChefsitos(faltan)}
                    </button>
                    {premio.hasta && <p className="mt-2 text-xs text-amber-200">Hasta {premio.hasta.split('-').reverse().join('/')}</p>}
                    {club?.opciones.objetivos && premio.disponible && (!puede || club.objetivo===premio.id) &&
                      <button className="cf-boton mt-1 w-full text-xs text-amber-300" type="button" disabled={ocupado}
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


      </>}
      {vista === 'Actividad' && <section>
        <h2 className="cf-titulo mb-2 text-3xl">Tu actividad</h2>
        <p className="cf-ayuda mb-4">Los últimos 20 movimientos. Tus compras suman cuando se entregan.</p>
        {cuenta.movimientos.length === 0 ? <div className="cf-tarjeta p-5">
          <p>Todavía no tenés movimientos.</p>
          <p className="cf-ayuda mt-2">Pedí con el número {cuenta.telefono} para sumar tus primeros Chefsitos.</p>
        </div> : <ul className="cf-tarjeta divide-y divide-white/10">
          {cuenta.movimientos.map((m,i)=><li key={i} className="flex items-center justify-between gap-4 p-4">
            <div><p className="text-sm font-bold">{ETIQUETAS_MOVIMIENTO[m.concepto] ?? conceptoClub(m.concepto)}</p>
              <p className="cf-ayuda">{formatearFecha(m.fecha)}</p></div>
            <strong className={m.puntos>=0 ? 'text-emerald-300' : 'text-stone-300'}>{m.puntos>0?'+':''}{numero.format(m.puntos)}</strong>
          </li>)}
        </ul>}
      </section>}
      {vista === 'Perfil' && <>
        <section className="cf-tarjeta space-y-4 p-5">
          <h2 className="cf-titulo text-3xl">Mi perfil</h2>
          <p className="cf-ayuda">En el club desde el {formatearFecha(cuenta.desde)}</p>
          <div><b>{cuenta.telefono}</b><p className="cf-ayuda">Usá este WhatsApp en todos tus pedidos.</p></div>
          <form onSubmit={e=>enviar(e,'perfil')} className="space-y-3">
            <label className="block"><span className="cf-label">Nombre en mi tarjeta</span>
              <input className="cf-input" name="nombre" autoComplete="name" required minLength={2} maxLength={60} defaultValue={cuenta.nombre ?? ''}/></label>
            <button disabled={ocupado} className="cf-boton cf-boton-cheddar cf-accion">Guardar nombre</button>
          </form>
        </section>
        {club && <VidaClub perfil={club}/>}
        <details className="cf-tarjeta p-5">
          <summary className="cursor-pointer font-bold">Cambiar PIN</summary>
          <form onSubmit={e=>enviar(e,'pin')} className="mt-4 space-y-4">
            <CampoPin nombre="pinActual" etiqueta="PIN actual"/>
            <CampoPin nombre="pin" etiqueta="Nuevo PIN" nuevo/>
            <CampoPin nombre="repetir" etiqueta="Repetí el PIN" nuevo/>
            <p className="cf-ayuda">Al cambiarlo vas a tener que volver a ingresar en todos tus dispositivos.</p>
            <button disabled={ocupado} className="cf-boton cf-boton-cheddar cf-accion">Actualizar PIN</button>
          </form>
        </details>
        <button className="cf-boton cf-boton-fantasma cf-accion" disabled={ocupado} onClick={()=>gestionar({accion:'salir'})}><LogOut size={17}/> Cerrar sesión</button>
      </>}
    </div>
  </div>
}
