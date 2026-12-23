'use client'

// ─────────────────────────────────────────────────────
// app/(principal)/layout.tsx
// Layout compartido por dashboard, pedidos y nuevo-pedido.
// Incluye Sidebar + Header responsivo + área de contenido.
// ─────────────────────────────────────────────────────

import RendimientoPanel from '@/components/layout/RendimientoPanel'
import { Suspense, useState } from 'react'
import dynamic from 'next/dynamic'
import Sidebar from '@/components/layout/Sidebar'
import CentroAvisos, { Campana } from '@/components/layout/CentroAvisos'
import BottomNavMobile from '@/components/layout/BottomNavMobile'
import { Menu, X, FlaskConical, ShieldCheck, LogOut } from 'lucide-react'
import { usarAuth } from '@/contexto/AuthContexto'
import VerificadorLogin from '@/components/auth/VerificadorLogin'
import LoginPage from '@/components/auth/LoginPage'
import NotificadorAccesos from '@/components/auth/NotificadorAccesos'
import AccesoRestringido from '@/components/auth/AccesoRestringido'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { usarPanelPedido } from '@/contexto/PedidosContexto'
import AlertaPedidosDemoradosFlotante from '@/components/pedidos/AlertaPedidosDemoradosFlotante'
import AutoImpresionPedidos from '@/components/pedidos/AutoImpresionPedidos'
import { useAtajoNuevoPedido } from '@/hooks/useAtajoNuevoPedido'
import { ProveedorConsumosPersonal } from '@/contexto/ConsumosPersonalContexto'

const FormularioPedido = dynamic(() => import('@/components/pedidos/FormularioPedido'), {
  loading: () => <div className="p-8 text-center text-slate-400">Cargando formulario...</div>,
  ssr: false,
})
const NotitaFlotante = dynamic(() => import('@/components/herramientas/NotitaFlotante'), { ssr: false })
const CalculadoraFlotante = dynamic(() => import('@/components/herramientas/CalculadoraFlotante'), { ssr: false })
const ConsumoPersonalFlotante = dynamic(() => import('@/components/herramientas/ConsumoPersonalFlotante'), { ssr: false })
const ModalHerramientasTesteo = dynamic(() => import('@/components/dev/ModalHerramientasTesteo'), { ssr: false })

function ContenidoPrincipal({ children }: { children: React.ReactNode }) {
  const [menuAbierto, setMenuAbierto] = useState(false)
  const { usuarioActivo, cerrarSesion } = usarAuth()
  const { modalNuevoPedidoAbierto, abrirModalNuevoPedido, cerrarModalNuevoPedido, estadoTurno } = usarPanelPedido()
  const pathname = usePathname()
  const router = useRouter()

  useAtajoNuevoPedido({
    modalAbierto: modalNuevoPedidoAbierto,
    onAbrirModal: abrirModalNuevoPedido,
  })

  // Si el usuario es cadete, no tiene permiso de ver las páginas de administración (que están en este layout)
  const esCadete = usuarioActivo?.rol === 'cadete'
  const esJefe = usuarioActivo?.rol === 'jefe'
  const esAdmin = usuarioActivo?.rol === 'admin'

  // Si es jefe y está fuera de /auditoria, bloquear acceso
  if (esJefe && !pathname.startsWith('/auditoria')) {
    return <AccesoRestringido />
  }

  // Si es jefe y está en /auditoria, renderizar shell ejecutiva limpia (solo lectura, sin sidebar operativa ni botones de pedidos)
  if (esJefe && pathname.startsWith('/auditoria')) {
    return (
      <div className="min-h-screen bg-chefsy-50 dark:bg-zinc-950 transition-colors flex flex-col">
        <header className="sticky top-0 z-40 bg-white/90 dark:bg-zinc-900/90 backdrop-blur border-b border-slate-200/80 dark:border-zinc-800 px-4 md:px-6 py-3 flex items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/logo.jpg"
              alt="Chefsy Logo"
              className="w-9 h-9 rounded-xl bg-white p-0.5 object-contain border border-slate-200 dark:border-zinc-700 shadow-xs shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-black text-sm md:text-base text-slate-900 dark:text-slate-100 truncate">
                  Chefsy · Control de la Noche
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50">
                  <ShieldCheck size={11} /> Solo lectura
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Hola, {usuarioActivo?.nombre || usuarioActivo?.usuario} · Solo consulta
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle className="h-9 w-9 rounded-xl" />
            <button
              type="button"
              onClick={() => cerrarSesion()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-red-50 text-slate-700 hover:text-red-600 dark:bg-zinc-800 dark:hover:bg-red-950/40 dark:text-slate-200 dark:hover:text-red-400 border border-slate-200 dark:border-zinc-700 transition-colors cursor-pointer"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Cerrar sesión</span>
            </button>
          </div>
        </header>

        <main className="chefsy-panel flex-1 p-3 md:p-6 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    )
  }

  // Si es cadete y está en cadetería, renderizamos su vista directamente sin la barra lateral
  if (esCadete && pathname === '/repartos') {
    return <>{children}</>
  }

  // Si es el editor visual de la tienda, renderizamos a pantalla completa para evitar colisiones móviles y navegación superpuesta
  if (pathname === '/configuracion/editor') {
    return <>{children}</>
  }

  // La vista de mapa necesita todo el espacio y usa overlays propios.
  // Conserva la sidebar (en modo Dock) pero elimina chrome/padding global.
  if (pathname === '/cadeteria') {
    return (
      <div className="relative h-dvh w-screen overflow-hidden bg-slate-100 dark:bg-slate-950">
        <div className="pointer-events-none absolute inset-y-0 left-0 z-40 hidden md:flex items-stretch">
          <Sidebar className="pointer-events-auto" />
        </div>
        <main className="absolute inset-0 md:left-20 min-w-0 min-h-0 overflow-hidden">
          {children}
        </main>
      </div>
    )
  }

  const tienePermiso = !esCadete || pathname === '/repartos'

  return (
    <div className="flex h-screen overflow-hidden bg-chefsy-50 dark:bg-zinc-950 transition-colors">
      {/* Sidebar Desktop (flotante tipo isla/dock) */}
      <div className="hidden md:flex shrink-0 items-stretch h-full z-40">
        <Sidebar />
      </div>

      {/* Sidebar Móvil (Drawer overlay) */}
      {menuAbierto && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          {/* Backdrop/Overlay */}
          <div
            className="fixed inset-0 bg-slate-950/80 transition-opacity will-change-opacity"
            onClick={() => setMenuAbierto(false)}
          />
          {/* Drawer Content */}
          <div className="relative w-64 max-w-xs bg-chefsy flex flex-col h-full shadow-2xl animate-in slide-in-from-left duration-200">
            {/* Botón de Cierre dentro del Drawer */}
            <div className="absolute top-4 right-4 z-10">
              <button
                type="button"
                onClick={() => setMenuAbierto(false)}
                aria-label="Cerrar menú"
                className="p-1.5 rounded-lg text-chefsy-200 hover:text-white hover:bg-chefsy-700/60 transition-colors focus:outline-none"
              >
                <X size={20} />
              </button>
            </div>
            {/* Sidebar real para mobile */}
            <Sidebar onCloseMobile={() => setMenuAbierto(false)} className="border-r-0 h-full w-full" />
          </div>
        </div>
      )}

      {/* Área principal */}
      <div className="flex flex-col flex-1 min-w-0 min-h-0 h-full overflow-y-auto" data-lenis-prevent="true">
        {/* Cabecera Móvil (Barra superior) */}
        <header className="md:hidden sticky top-0 bg-chefsy text-white px-4 py-3 flex items-center justify-between shadow-md shrink-0 z-40">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMenuAbierto(true)}
              aria-label="Abrir menú"
              className="p-1 rounded-lg hover:bg-chefsy-700/60 transition-colors focus:outline-none"
              title="Abrir menú"
            >
              <Menu size={24} />
            </button>
            <span className="chefsy-titulo text-xl">Chefsy</span>
          </div>
          <div className="flex items-center gap-3">
          <Campana compacta />
          <img
            src="/logo.jpg"
            alt="Chefsy Logo"
            className="w-8 h-8 rounded-lg bg-white p-0.5 object-contain"
          />
          </div>
        </header>

        {/* Banner Global de Turno de Prueba */}
        {estadoTurno?.activo && estadoTurno.tipoTurno === 'prueba' && (
          <div className="bg-purple-900 border-b border-purple-700 text-purple-100 px-4 py-2.5 flex items-center justify-between gap-3 text-xs shrink-0 z-30 shadow-md">
            <div className="flex items-center gap-2 font-medium">
              <span className="p-1 bg-purple-800 text-purple-200 rounded-md shrink-0 border border-purple-600">
                <FlaskConical size={14} />
              </span>
              <span>
                <strong className="font-extrabold uppercase tracking-wide text-purple-200">Modo Turno de Prueba Activo:</strong> Los pedidos y operaciones están aislados. No afectan estadísticas, cierres ni la tienda online.
              </span>
            </div>
            {pathname !== '/cierre' && (
              <Link
                href="/cierre"
                className="shrink-0 px-3 py-1 bg-purple-700 hover:bg-purple-600 text-white font-bold rounded-lg transition-colors border border-purple-500/50 shadow-xs"
              >
                Ir a Cierre / Finalizar
              </Link>
            )}
          </div>
        )}

        {/* Contenedor de Contenido Principal con padding inferior para BottomNav */}
        <main className="chefsy-panel flex-1 p-3 md:p-6 pb-28 md:pb-6">
          {tienePermiso ? children : <AccesoRestringido />}
        </main>
      </div>

      {/* Barra de Navegación Inferior Fija para Móviles */}
      {tienePermiso && (
        <BottomNavMobile
          onAbrirNuevoPedido={abrirModalNuevoPedido}
        />
      )}

      {/* Herramientas flotantes (solo admin, persisten entre páginas) */}
      {esAdmin && pathname !== '/cadeteria' && (
        <div className="hidden md:block">
          <NotificadorAccesos />
          <NotitaFlotante />
          <CalculadoraFlotante />
          <ConsumoPersonalFlotante />
          <ModalHerramientasTesteo />
        </div>
      )}

      {/* Alerta flotante persistente de pedidos demorados (Estilo Alarma con aplazo) */}
      <AlertaPedidosDemoradosFlotante />

      {/* ── Modal Flotante Universal de Nuevo Pedido ── */}
      {modalNuevoPedidoAbierto && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-0 md:p-4 lg:p-6 bg-slate-950/85 transition-opacity duration-200 will-change-opacity animate-in fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              cerrarModalNuevoPedido()
            }
          }}
        >
          <div 
            className="w-full max-w-[1380px] h-full md:h-auto md:max-h-[92vh] flex items-stretch justify-center pointer-events-none relative"
            data-lenis-prevent="true"
            onWheel={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
          >
            <FormularioPedido 
              conHeaderModal={true}
              onClose={cerrarModalNuevoPedido} 
            />
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Excepción temporal para probar el renderer experimental de MapLibre.
 *
 * El verificador de acceso muestra un 404 falso y espera aprobación del
 * administrador, lo que impide abrir el login en esta única dirección. Con el
 * parámetro `mapa=maplibre` en Cadetería se muestra el login real para
 * poder iniciar sesión con una cuenta de administrador.
 *
 * Retirar esta excepción cuando MapLibre deje de ser experimental.
 */
function AccesoSinSesionExperimental() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  if (pathname === '/repartos') return (
    <main className="min-h-dvh bg-zinc-950 text-white grid place-items-center p-6">
      <div className="max-w-sm space-y-3">
        <h1 className="text-3xl font-bold">Mis repartos</h1>
        <p>Para entrar, abrí tu enlace personal en Safari o escaneá el QR del local.</p>
        <p className="text-zinc-300">Si el enlace venció, pedile al encargado uno nuevo. Si te quedaste sin señal, reconectate y volvé a cargar.</p>
        <button className="bg-white rounded-xl text-black px-5 py-3 font-bold" onClick={() => location.reload()}>Volver a intentar</button>
      </div>
    </main>
  )
  const esPruebaMapLibre =
    pathname === '/cadeteria' && searchParams.get('mapa') === 'maplibre'

  const esOperativo = esPruebaMapLibre
  const esLoginDirectoAuditoria = pathname === '/auditoria'

  return esOperativo || esLoginDirectoAuditoria ? <LoginPage /> : <VerificadorLogin />
}

export default function LayoutPrincipal({ children }: { children: React.ReactNode }) {
  const { usuarioActivo, estaListoAuth } = usarAuth()

  if (!estaListoAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-chefsy-50 dark:bg-zinc-950">
        <div className="w-10 h-10 border-4 border-chefsy border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!usuarioActivo) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center bg-chefsy-50 dark:bg-zinc-950">
            <div className="w-10 h-10 border-4 border-chefsy border-t-transparent rounded-full animate-spin" />
          </div>
        }
      >
        <AccesoSinSesionExperimental />
      </Suspense>
    )
  }

  const esOperativoImpresion = usuarioActivo.rol !== 'jefe' && usuarioActivo.rol !== 'cadete'

  return (
    <>
      {esOperativoImpresion && <AutoImpresionPedidos />}
      <RendimientoPanel admin={usuarioActivo.rol==='admin'}>
      <ProveedorConsumosPersonal>
        {usuarioActivo.rol === 'admin' ? (
          <CentroAvisos key={usuarioActivo.usuario} usuario={usuarioActivo.usuario}>
            <ContenidoPrincipal>{children}</ContenidoPrincipal>
          </CentroAvisos>
        ) : <ContenidoPrincipal>{children}</ContenidoPrincipal>}
      </ProveedorConsumosPersonal>
      </RendimientoPanel>
    </>
  )
}
