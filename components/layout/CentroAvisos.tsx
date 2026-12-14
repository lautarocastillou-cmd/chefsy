'use client'
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  type ReactNode,
} from 'react'
import {
  Bell,
  CheckCheck,
  ChevronRight,
  Package,
  RefreshCw,
  ArrowLeftRight,
  UserRoundPlus,
  X,
  Search,
  VolumeX,
  Check,
  BellRing,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import type { Aviso } from '@/lib/avisos'
import css from './CentroAvisos.module.css'

const Contexto = createContext<{
  abrir: () => void
  total: number
  error: boolean
} | null>(null)
export function Campana({ compacta = false }: { compacta?: boolean }) {
  const ctx = useContext(Contexto)
  if (!ctx) return null
  return (
    <button
      type="button"
      onClick={ctx.abrir}
      aria-haspopup="dialog"
      aria-label={
        'Notificaciones, ' +
        ctx.total +
        ' sin leer' +
        (ctx.error ? ', sin conexión' : '')
      }
      title="Notificaciones"
      className={css.boton + ' ' + (compacta ? css.compacta : '')}
    >
      <Bell size={19} />
      {!compacta && 'Notificaciones'}
      {(ctx.total > 0 || ctx.error) && (
        <b>{ctx.error ? '!' : ctx.total > 99 ? '99+' : ctx.total}</b>
      )}
    </button>
  )
}
type Datos = { avisos: Aviso[]; ahora: number }
const filtros = [
  'Todas',
  'Importantes',
  'Sin leer',
  'Altas',
  'Movimientos',
  'Stock',
]
const iconos = {
  Altas: UserRoundPlus,
  Movimientos: ArrowLeftRight,
  Stock: Package,
}
const fecha = new Intl.DateTimeFormat('es-AR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Argentina/Buenos_Aires',
})
function leer(clave: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(clave) || '[]')
    return Array.isArray(ids) ? ids : []
  } catch {
    return []
  }
}
function guardar(clave: string, ids: string[]) {
  try {
    localStorage.setItem(clave, JSON.stringify(ids))
  } catch {}
}
export default function CentroAvisos({
  usuario,
  children,
}: {
  usuario: string
  children: ReactNode
}) {
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const [abierto, cambiar] = useState(false)
  const clave = 'chefsy:avisos:' + usuario
  const [leidos, setLeidos] = useState<string[]>([])
  const [silencio, silenciar] = useState(false)
  const [filtro, filtrar] = useState('Todas')
  const [texto, buscar] = useState('')
  const [banner, mostrar] = useState('')
  const anteriores = useRef<Set<string> | null>(null)
  const { data, error, isValidating, mutate } = useSWR<Datos>(
    ['avisos', usuario],
    async () => {
      const r = await fetch('/api/admin/avisos', {
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
      })
      if (!r.ok) throw Error('Sin conexión')
      return r.json()
    },
    {
      refreshInterval: 60000,
      dedupingInterval: 12000,
      errorRetryCount: 2,
      refreshWhenHidden: false,
      refreshWhenOffline: false,
    },
  )
  useEffect(() => {
    const sincronizar = () => {
      setLeidos(leer(clave))
      silenciar(leer(clave + ':silencio').length > 0)
    }
    sincronizar()
    const recargar = () => void mutate()
    window.addEventListener('storage', sincronizar)
    window.addEventListener('chefsy:solicitudes', recargar)
    return () => {
      window.removeEventListener('storage', sincronizar)
      window.removeEventListener('chefsy:solicitudes', recargar)
    }
  }, [clave, mutate])
  useEffect(() => {
    if (!data) return
    const vistos = anteriores.current
    anteriores.current = new Set(data.avisos.map((a) => a.id))
    if (!vistos || silencio || dialog.current?.open) return
    const nuevos = data.avisos.filter(
      (a) => a.importante && !vistos.has(a.id) && !leidos.includes(a.id),
    )
    if (nuevos.length)
      mostrar(
        nuevos.length === 1
          ? nuevos[0].titulo
          : nuevos.length + ' avisos importantes',
      )
  }, [data, silencio, leidos])
  useEffect(() => {
    if (banner) {
      const t = setTimeout(() => mostrar(''), 6500)
      return () => clearTimeout(t)
    }
  }, [banner])
  const lista = data?.avisos ?? []
  const vistos = new Set(leidos)
  const sinLeer = lista.filter((a) => !vistos.has(a.id))
  const visibles = !abierto
    ? []
    : lista.filter(
        (a) =>
          (filtro === 'Todas' ||
            filtro === a.grupo ||
            (filtro === 'Importantes' && a.importante) ||
            (filtro === 'Sin leer' && !vistos.has(a.id))) &&
          (a.titulo + ' ' + a.detalle)
            .toLowerCase()
            .includes(texto.trim().toLowerCase()),
      )
  function marcar(ids: string[], quitar = false) {
    const set = new Set([...leer(clave), ...leidos])
    for (const id of ids)
      if (quitar) set.delete(id)
      else set.add(id)
    const nuevos = [...set].slice(-1000)
    setLeidos(nuevos)
    guardar(clave, nuevos)
  }
  function abrir() {
    cambiar(true)
    mostrar('')
    buscar('')
    filtrar('Todas')
    dialog.current?.showModal()
    if (!data || Date.now() - data.ahora > 15000) void mutate()
  }
  return (
    <Contexto.Provider value={{ abrir, total: sinLeer.length, error: !!error }}>
      {children}
      {banner && (
        <div role="status" className={css.banner}>
          <button onClick={abrir}>
            <BellRing size={18} />
            {banner}
          </button>
          <button aria-label="Descartar" onClick={() => mostrar('')}>
            <X size={17} />
          </button>
        </div>
      )}
      <dialog
        ref={dialog}
        onClose={() => cambiar(false)}
        aria-labelledby="titulo-avisos"
        className={css.panel}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close()
        }}
      >
        <div className={css.interior}>
          <header>
            <div className={css.fila}>
              <small>CHEFSITOS · ACTIVIDAD</small>
              <span className="flex-1" />
              <button
                aria-label="Actualizar"
                disabled={isValidating}
                onClick={() => void mutate()}
              >
                <RefreshCw size={17} />
              </button>
              <button
                title={
                  silencio
                    ? 'Activar avisos emergentes'
                    : 'Silenciar avisos emergentes'
                }
                aria-label="Silenciar avisos emergentes"
                aria-pressed={silencio}
                onClick={() => {
                  guardar(clave + ':silencio', silencio ? [] : ['1'])
                  silenciar(!silencio)
                }}
              >
                {silencio ? <VolumeX size={18} /> : <BellRing size={18} />}
              </button>
              <button
                aria-label="Cerrar notificaciones"
                onClick={() => dialog.current?.close()}
              >
                <X size={20} />
              </button>
            </div>
            <h2 id="titulo-avisos">Notificaciones</h2>
            <div className={css.fila}>
              <span>{sinLeer.length} sin leer</span>
              <button
                className={css.todo}
                disabled={!sinLeer.length}
                onClick={() => marcar(lista.map((a) => a.id))}
              >
                <CheckCheck size={16} />
                Marcar todas como leídas
              </button>
            </div>
            <label>
              <Search size={17} />
              <input
                aria-label="Buscar avisos"
                placeholder="Buscar socio, premio o movimiento"
                value={texto}
                onChange={(e) => buscar(e.target.value)}
              />
            </label>
            <div className={css.tabs}>
              {filtros.map((f) => (
                <button
                  key={f}
                  aria-pressed={filtro === f}
                  onClick={() => filtrar(f)}
                >
                  {f}
                </button>
              ))}
            </div>
          </header>
          {error && (
            <button
              role="alert"
              className={css.error}
              onClick={() => void mutate()}
            >
              No se pudo actualizar. Reintentar
            </button>
          )}
          <section key={filtro} aria-label="Actividad reciente">
            {abierto &&
              visibles.map((a) => {
                const Icon = iconos[a.grupo],
                  nuevo = !vistos.has(a.id)
                return (
                  <article
                    key={a.id}
                    data-nuevo={nuevo}
                    data-alerta={a.importante}
                  >
                    <button
                      className={css.item}
                      onClick={() => {
                        marcar([a.id])
                        dialog.current?.close()
                        router.push(
                          '/chefsitos-admin?seccion=' +
                            a.destino +
                            '&aviso=' +
                            Date.now(),
                        )
                      }}
                    >
                      <i>
                        <Icon size={19} />
                      </i>
                      <span>
                        <small>
                          {a.fecha
                            ? fecha.format(new Date(a.fecha))
                            : 'Stock actual'}
                          {a.importante ? ' · Importante' : ''}
                        </small>
                        <strong>{a.titulo}</strong>
                        <span>{a.detalle}</span>
                        {a.puntos != null && (
                          <b
                            className={
                              a.puntos > 0 ? css.positivo : css.negativo
                            }
                          >
                            {a.puntos > 0 ? '+' : ''}
                            {a.puntos.toLocaleString('es-AR')} pts
                          </b>
                        )}
                        <em>
                          Ver {a.destino.toLowerCase()}{' '}
                          <ChevronRight size={13} />
                        </em>
                      </span>
                    </button>
                    <button
                      className={css.leer}
                      title={
                        nuevo ? 'Marcar como leída' : 'Marcar como no leída'
                      }
                      aria-label={
                        (nuevo
                          ? 'Marcar como leída: '
                          : 'Marcar como no leída: ') + a.titulo
                      }
                      onClick={() => marcar([a.id], !nuevo)}
                    >
                      {nuevo ? <span /> : <Check size={15} />}
                    </button>
                  </article>
                )
              })}
            {!visibles.length && (
              <div className={css.vacio}>
                <Bell size={26} />
                {!data
                  ? error
                    ? 'Actividad no disponible'
                    : 'Consultando actividad…'
                  : texto
                    ? 'Sin coincidencias'
                    : filtro === 'Sin leer'
                      ? 'Estás al día'
                      : 'No hay avisos en esta sección'}
              </div>
            )}
          </section>
          <footer>
            Últimos 7 días ·{' '}
            {isValidating
              ? 'Actualizando…'
              : data
                ? 'Actualizado ' + fecha.format(new Date(data.ahora))
                : 'Sin actualizar'}
            {silencio ? ' · En silencio' : ''}
          </footer>
        </div>
      </dialog>
    </Contexto.Provider>
  )
}
