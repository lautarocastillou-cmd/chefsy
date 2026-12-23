'use client'

import { useEffect, useMemo, useRef } from 'react'
import { Bike, LocateFixed, LogOut, RefreshCw } from 'lucide-react'
import { usarAuth } from '@/contexto/AuthContexto'
import { usarPedidos } from '@/contexto/PedidosContexto'
import { esPedidoDelivery } from '@/lib/entrega'
import { ordenarPedidosPorCercaniaOManual } from '@/components/cadeteria/ModalOrganizarRecorridoCadete'
import TarjetaPedidoCadete from '@/components/cadeteria/TarjetaPedidoCadete'
import { useGpsReparto } from '@/hooks/useGpsReparto'
import { reproducirSonidoNotificacion } from '@/contexto/TemaNotificacionContexto'

const titulos = {
  apagado: 'GPS apagado', buscando: 'Buscando señal GPS', enviando: 'Conectando con Chefsy',
  activo: 'Disponible para pedidos', esperando: 'Ubicación sin confirmar', error: 'GPS detenido',
}

export default function RepartosPage() {
  const { usuarioActivo } = usarAuth()
  if (usuarioActivo?.rol !== 'cadete') return null
  return <Turno key={usuarioActivo.usuario} usuario={usuarioActivo.usuario} nombre={usuarioActivo.nombre} />
}

function Turno({ usuario, nombre }: { usuario: string; nombre: string }) {
  const { cerrarSesion } = usarAuth()
  const { pedidos, cambiarEstado, dbEstado, refrescarPedidos } = usarPedidos()
  const ruta = useMemo(() => ordenarPedidosPorCercaniaOManual(pedidos.filter(p =>
    p.cadete_id?.toLowerCase() === usuario.toLowerCase() && esPedidoDelivery(p) &&
    !p.archivado && ['listo', 'en_camino', 'en_cocina'].includes(p.estado)
  )), [pedidos, usuario])
  const gps = useGpsReparto(usuario, ruta.some(p => p.estado === 'en_camino'))
  const confirmado = gps.estado === 'activo'
  const anteriores = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (dbEstado !== 'conectado') return
    if (anteriores.current && ruta.some(p => !anteriores.current!.has(p.id))) reproducirSonidoNotificacion()
    anteriores.current = new Set(ruta.map(p => p.id))
  }, [ruta, dbEstado])

  async function salir() {
    if (!confirm('¿Cerrar sesión y dejar de compartir tu ubicación? Para volver necesitás el enlace del local.')) return
    if (gps.encendido) await gps.apagar()
    await cerrarSesion()
  }

  return <main className="h-dvh overflow-y-auto bg-zinc-100 text-zinc-950 dark:bg-zinc-950 dark:text-white">
    <div className="mx-auto max-w-xl space-y-5 px-4 pt-[max(16px,env(safe-area-inset-top))] pb-[max(32px,env(safe-area-inset-bottom))]">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-zinc-500 dark:text-zinc-400">{nombre}</p>
          <h1 className="text-3xl uppercase" style={{ fontFamily: 'var(--font-anton)' }}>Mis repartos</h1>
        </div>
        <button disabled={gps.cerrando} onClick={salir} className="flex items-center gap-2 py-3 text-sm font-bold"><LogOut size={17}/> Salir</button>
      </header>

      <section className="rounded-3xl bg-zinc-900 text-white p-5 space-y-3 dark:border dark:border-zinc-800">
        <div role="status" className="space-y-2">
          <div className="flex items-center gap-2">
            <LocateFixed size={21} className={confirmado ? 'text-emerald-400' : 'text-amber-400'}/>
            <h2 className="text-lg font-extrabold">{gps.cerrando ? 'Deteniendo GPS' : titulos[gps.estado]}</h2>
          </div>
          <p className="text-sm text-zinc-300 leading-relaxed">
            {gps.aviso || (confirmado ? 'Chefsy recibió tu ubicación. Precisión de ' + gps.precision + ' m.' :
              gps.encendido ? 'Permití la ubicación precisa y esperá la confirmación del local.' :
              'Activá el GPS para que el local pueda asignarte pedidos.')}
          </p>
        </div>
        <button disabled={gps.cerrando} onClick={() => gps.encendido ? void gps.apagar() : gps.activar()}
          className={'w-full rounded-xl min-h-12 font-bold disabled:opacity-50 ' +
            (gps.encendido ? 'bg-zinc-800 border border-zinc-600 text-white' : 'bg-amber-400 text-zinc-950')}>
          {gps.encendido ? 'Detener GPS' : 'Activar GPS'}
        </button>
        <p className="text-xs text-zinc-300 leading-relaxed">
          {gps.pantalla ? 'Pantalla activa. ' : 'Evitá bloquear el teléfono. '}
          Mantené Safari visible. Al volver de Mapas o WhatsApp, el GPS busca una posición nueva.
        </p>
      </section>

      <div className="flex items-center justify-between">
        <h2 className="text-xl font-extrabold">Recorrido ({ruta.length})</h2>
        <button onClick={refrescarPedidos} className="flex items-center gap-2 py-3 text-sm font-bold"><RefreshCw size={16}/> Actualizar</button>
      </div>
      {dbEstado === 'desconectado' && <p role="alert" className="rounded-xl bg-amber-100 text-amber-950 p-4">Sin conexión con pedidos. Los datos pueden estar desactualizados.</p>}
      {!ruta.length && <div className="rounded-2xl bg-white dark:bg-zinc-900 p-6 text-center">
        <Bike size={32} className="mx-auto mb-3 text-zinc-500"/>
        <p className="font-bold">{dbEstado !== 'conectado' ? 'Esperando conexión' : 'Sin pedidos pendientes'}</p>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Tus próximas entregas van a aparecer acá.</p>
      </div>}
      {ruta.map((p, i) => <TarjetaPedidoCadete key={p.id} pedido={p} cambiarEstado={cambiarEstado}
        posicionParada={i + 1} totalParadas={ruta.length}/>)}
    </div>
  </main>
}
