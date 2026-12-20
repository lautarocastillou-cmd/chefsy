'use client'

import { usarPedidos } from '@/contexto/PedidosContexto'
import operacionDefault from '@/config/operacion.json'
import { useCallback, useState, useEffect } from 'react'
import { Save, RefreshCw, Clock, ChefHat, Bike, AlertTriangle, Users, UserPlus, Trash2, Palette, Bell, Volume2, BellOff, Settings, Sliders, Printer, CheckCircle2, Zap, Play, Loader2, Wrench, ShieldAlert, ShieldCheck, FileText, Flame, Gift, ArrowRight } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Activity } from 'lucide-react'
import dynamic from 'next/dynamic'
const ConsumoSupabase = dynamic(() => import('./ConsumoSupabase'))
import Link from 'next/link'
import { notificarError, notificarAviso } from '@/lib/notificaciones'
import { obtenerConfiguracionTienda, actualizarConfiguracionTienda } from '@/servicios/supabase/configuracion'
import ModalConfiguracionImpresora from '@/components/impresion/ModalConfiguracionImpresora'
import ConfiguracionTipografia from '@/components/impresion/ConfiguracionTipografia'
import SolucionadorImpresion from '@/components/impresion/SolucionadorImpresion'
import ActualizadorAgente from '@/components/impresion/ActualizadorAgente'
import GestorCartaDigital from '@/components/carta/GestorCartaDigital'
import GestorPromoFlash from '@/components/configuracion/GestorPromoFlash'
import PanelChefsitosConfig from '@/components/configuracion/PanelChefsitosConfig'
import PanelPremios from '@/components/chefsitos/PanelPremios'
import {
  gestorImpresora,
  ConfiguracionImpresora,
  EVENTO_CONFIG_IMPRESORA,
} from '@/lib/impresion/impresoraTermica'
import { solicitarPermisoRedLocal, detectarNavegador } from '@/lib/impresion/permisoRedLocal'

// --- COMPONENTE DE USUARIOS ---
function PestanaUsuarios() {
  const { refrescarCadetes } = usarPedidos()
  const [usuarios, setUsuarios] = useState<any[]>([])
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState('')
  const [exito, setExito] = useState('')

  // Formulario nuevo usuario
  const [nuevoUsuario, setNuevoUsuario] = useState({ usuario: '', clave: '', nombre: '', rol: 'cadete' })
  const [creando, setCreando] = useState(false)

  const cargarUsuarios = async () => {
    setCargando(true)
    try {
      const res = await fetch('/api/admin/usuarios')
      if (res.ok) {
        const data = await res.json()
        setUsuarios(data)
      } else {
        setError('Error al cargar usuarios')
      }
    } catch (e) {
      setError('Error de conexión')
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    cargarUsuarios()
  }, [])

  const manejarCrear = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setExito('')
    setCreando(true)
    
    try {
      const res = await fetch('/api/admin/usuarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nuevoUsuario)
      })

      if (res.ok) {
        setExito('Usuario creado exitosamente')
        setNuevoUsuario({ usuario: '', clave: '', nombre: '', rol: 'cadete' })
        cargarUsuarios()
        // Refrescar la lista de cadetes en todo el panel
        refrescarCadetes()
      } else {
        const data = await res.json()
        setError(data.error || 'Error al crear usuario')
      }
    } catch (e) {
      setError('Error de conexión al guardar')
    } finally {
      setCreando(false)
    }
  }

  const manejarEliminar = async (usuario: string) => {
    if (!window.confirm(`¿Estás seguro que deseas eliminar el usuario "${usuario}"?`)) return
    
    try {
      const res = await fetch(`/api/admin/usuarios?usuario=${usuario}`, {
        method: 'DELETE'
      })

      if (res.ok) {
        cargarUsuarios()
        // Refrescar la lista de cadetes en todo el panel
        refrescarCadetes()
      } else {
        const data = await res.json()
        notificarError(data.error || 'Error al eliminar')
      }
    } catch (e) {
      notificarError('Error de conexión al eliminar')
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Listado de Usuarios */}
      <div className="lg:col-span-2 space-y-4">
        <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-300 flex items-center gap-2 border-b border-slate-100 dark:border-slate-800/60 pb-3">
          <Users size={16} /> Usuarios del Sistema
        </h3>

        {cargando ? (
          <p className="text-sm text-slate-500">Cargando...</p>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/50 text-xs uppercase text-slate-500 font-bold">
                <tr>
                  <th className="px-4 py-3">Login</th>
                  <th className="px-4 py-3">Nombre Real</th>
                  <th className="px-4 py-3">Rol</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50">
                {usuarios.map(u => (
                  <tr key={u.usuario} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/20">
                    <td className="px-4 py-3 font-semibold">{u.usuario}</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{u.nombre}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                        u.rol === 'admin' 
                          ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400' 
                          : u.rol === 'jefe'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                      }`}>
                        {u.rol === 'jefe' ? 'Jefe · Solo lectura' : u.rol === 'admin' ? 'Admin' : 'Cadete'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button 
                        onClick={() => manejarEliminar(u.usuario)}
                        className="text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 p-1.5 rounded-lg transition-colors"
                        title="Eliminar usuario"
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))}
                {usuarios.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                      No hay usuarios registrados
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Formulario Crear Usuario */}
      <div className="bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm h-fit">
        <h3 className="text-sm font-extrabold uppercase tracking-wider text-chefsy-600 dark:text-chefsy-400 flex items-center gap-2 border-b border-slate-200 dark:border-slate-700 pb-3 mb-4">
          <UserPlus size={16} /> Nuevo Empleado
        </h3>
        
        {error && <div className="mb-4 text-xs bg-red-100 text-red-700 p-2 rounded">{error}</div>}
        {exito && <div className="mb-4 text-xs bg-emerald-100 text-emerald-700 p-2 rounded">{exito}</div>}

        <form onSubmit={manejarCrear} className="space-y-4">
          <div>
            <label htmlFor="nuevo-empleado-usuario" className="block text-xs font-bold mb-1">Usuario (Login)</label>
            <input
              id="nuevo-empleado-usuario"
              name="username"
              type="text"
              value={nuevoUsuario.usuario}
              onChange={(e) => setNuevoUsuario({ ...nuevoUsuario, usuario: e.target.value.toLowerCase().replace(/\s+/g, '') })}
              placeholder="ej: mario"
              autoComplete="username"
              spellCheck={false}
              className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 px-3 py-2 rounded-xl text-sm outline-none focus:ring-2 focus:ring-chefsy/50 lowercase"
              required
            />
          </div>
          <div>
            <label htmlFor="nuevo-empleado-nombre" className="block text-xs font-bold mb-1">Nombre Real</label>
            <input
              id="nuevo-empleado-nombre"
              name="name"
              type="text"
              value={nuevoUsuario.nombre}
              onChange={(e) => setNuevoUsuario({ ...nuevoUsuario, nombre: e.target.value })}
              placeholder="Ej: Mario Gómez"
              autoComplete="name"
              className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 px-3 py-2 rounded-xl text-sm outline-none focus:ring-2 focus:ring-chefsy/50"
              required
            />
          </div>
          <div>
            <label htmlFor="nuevo-empleado-clave" className="block text-xs font-bold mb-1">Contraseña</label>
            <input
              id="nuevo-empleado-clave"
              name="new-password"
              type="password"
              value={nuevoUsuario.clave}
              onChange={(e) => setNuevoUsuario({ ...nuevoUsuario, clave: e.target.value })}
              className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 px-3 py-2 rounded-xl text-sm outline-none focus:ring-2 focus:ring-chefsy/50"
              autoComplete="new-password"
              required
              minLength={4}
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Rol en el sistema</label>
            <select
              value={nuevoUsuario.rol}
              onChange={(e) => setNuevoUsuario({ ...nuevoUsuario, rol: e.target.value })}
              className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 px-3 py-2 rounded-xl text-sm outline-none focus:ring-2 focus:ring-chefsy/50"
            >
              <option value="cadete">Cadete / Empleado</option>
              <option value="jefe">Jefe (Solo ver Control de la Noche)</option>
              <option value="admin">Administrador</option>
            </select>
            {nuevoUsuario.rol === 'jefe' && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1.5 leading-snug">
                Solo puede consultar el Control de la Noche y dejar notas. No puede crear ni modificar pedidos.
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={creando}
            className="w-full mt-2 inline-flex justify-center items-center gap-1.5 bg-chefsy hover:bg-chefsy-700 text-white text-xs font-extrabold py-3 px-5 rounded-xl shadow-md transition-all active:scale-95 disabled:opacity-50"
          >
            {creando ? 'Creando...' : 'Crear Usuario'}
          </button>
        </form>
      </div>
    </div>
  )
}


// --- COMPONENTE DE IMPRESIÓN ---
function PestanaImpresion() {
  const [config, setConfig] = useState<ConfiguracionImpresora>(() =>
    gestorImpresora.obtenerConfiguracion()
  )
  const [info, setInfo] = useState(() => gestorImpresora.obtenerInfo())
  const [modalAbierto, setModalAbierto] = useState(false)
  const [urlAgente, setUrlAgente] = useState(config.agenteImpresionUrl)
  const [tokenAgente, setTokenAgente] = useState(config.agenteImpresionToken)
  const [probandoAgente, setProbandoAgente] = useState(false)
  const [resultadoAgente, setResultadoAgente] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null)
  const [bloqueoRedLocal, setBloqueoRedLocal] = useState(false)
  const [pestanaNavegador, setPestanaNavegador] = useState<'brave' | 'edge_chrome'>('brave')
  const [solucionadorAbierto, setSolucionadorAbierto] = useState(false)

  useEffect(() => {
    void detectarNavegador().then((nav) => {
      if (nav === 'brave') {
        setPestanaNavegador('brave')
      } else {
        setPestanaNavegador('edge_chrome')
      }
    })
  }, [])

  const actualizar = useCallback(() => {
    const nuevaConfig = gestorImpresora.obtenerConfiguracion()
    setConfig(nuevaConfig)
    setUrlAgente(nuevaConfig.agenteImpresionUrl)
    setTokenAgente(nuevaConfig.agenteImpresionToken)
    setInfo(gestorImpresora.obtenerInfo())
  }, [])

  useEffect(() => {
    const actualizarConfiguracion = () => actualizar()
    window.addEventListener(EVENTO_CONFIG_IMPRESORA, actualizarConfiguracion)
    return () => {
      window.removeEventListener(EVENTO_CONFIG_IMPRESORA, actualizarConfiguracion)
    }
  }, [actualizar])

  const autoImprimir = config.autoImprimirPedidosNuevos
  const modoImpresion = gestorImpresora.obtenerModoImpresion()
  const agenteConfigurado = gestorImpresora.tieneAgenteConfigurado()
  const salidaLista = modoImpresion === 'directa' || (modoImpresion === 'agente' && agenteConfigurado)

  const guardarAgente = (cambios: Partial<ConfiguracionImpresora>) => {
    gestorImpresora.guardarConfiguracion(cambios)
    actualizar()
    setResultadoAgente(null)
  }

  const cambiarAgente = (valor: boolean) => {
    const url = urlAgente.trim() || 'http://127.0.0.1:9187'
    const token = tokenAgente.trim()
    setUrlAgente(url)
    setTokenAgente(token)
    guardarAgente({
      usarAgenteImpresion: valor,
      agenteImpresionUrl: url,
      agenteImpresionToken: token,
    })

    if (!valor) {
      notificarAviso('Agente local desactivado. Sin impresora directa se usará el diálogo del navegador.')
      return
    }

    notificarAviso(
      token
        ? 'Agente local activado. Las comandas se imprimirán sin diálogo.'
        : 'Agente local activado. Completá el token para que funcione.'
    )
  }

  const guardarUrlAgente = () => {
    const url = urlAgente.trim() || 'http://127.0.0.1:9187'
    setUrlAgente(url)
    guardarAgente({ agenteImpresionUrl: url })
  }

  const guardarTokenAgente = () => {
    const token = tokenAgente.trim()
    setTokenAgente(token)
    guardarAgente({ agenteImpresionToken: token })
  }

  const probarAgente = async () => {
    const url = urlAgente.trim() || 'http://127.0.0.1:9187'
    const token = tokenAgente.trim()
    setUrlAgente(url)
    setTokenAgente(token)
    guardarAgente({ agenteImpresionUrl: url, agenteImpresionToken: token })
    setProbandoAgente(true)
    setResultadoAgente(null)

    try {
      const resultado = await gestorImpresora.probarAgente()
      setResultadoAgente({
        tipo: resultado.ok ? 'ok' : 'error',
        texto: resultado.ok
          ? `Conectado. Impresora: ${resultado.printer || 'predeterminada de Windows'}.`
          : resultado.error || 'No se pudo conectar con el agente local.',
      })
      setBloqueoRedLocal(Boolean(resultado.bloqueadoPorRedLocal))
    } catch (error) {
      console.error('Error probando el agente local:', error)
      setResultadoAgente({ tipo: 'error', texto: 'No se pudo probar el agente local.' })
      setBloqueoRedLocal(false)
    } finally {
      setProbandoAgente(false)
    }
  }

  const cambiarAutoImprimir = (valor: boolean) => {
    gestorImpresora.guardarConfiguracion({ autoImprimirPedidosNuevos: valor })
    actualizar()

    if (valor) {
      notificarAviso(
        modoImpresion === 'directa'
          ? `Auto-impresión activada en ${info?.nombre || 'esta impresora'}.`
          : modoImpresion === 'agente' && agenteConfigurado
            ? 'Auto-impresión activada con agente local. No se abrirá el diálogo.'
            : modoImpresion === 'agente'
              ? 'Auto-impresión activada. El agente local está incompleto: completá URL y token.'
              : 'Auto-impresión activada. Sin impresora directa se abrirá el diálogo del navegador/Windows.'
      )
    } else {
      notificarAviso('Auto-impresión de comandas desactivada en este dispositivo.')
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
        <div className="flex items-start gap-3 border-b border-slate-100 dark:border-slate-800/60 pb-4">
          <span className="p-2 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl shrink-0">
            <Printer size={18} />
          </span>
          <div>
            <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-200">
              Impresión de Comandas
            </h2>
            <p className="text-[11px] text-slate-400 leading-relaxed mt-0.5">
              Configurá la comandera de esta PC y elegí si los pedidos nuevos se imprimen solos.
            </p>
          </div>
        </div>

        <div className="grid gap-4 pt-4 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Comandera de esta PC
              </span>
              <span className={`inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase px-2 py-1 rounded-full border ${
                salidaLista
                  ? 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-400 dark:border-emerald-800/40'
                  : 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-400 dark:border-amber-800/40'
              }`}>
                {modoImpresion === 'directa' ? (
                  <><CheckCircle2 size={11} /> Conectada</>
                ) : modoImpresion === 'agente' && agenteConfigurado ? (
                  <><Zap size={11} /> Agente local</>
                ) : modoImpresion === 'agente' ? (
                  <><AlertTriangle size={11} /> Agente incompleto</>
                ) : (
                  <><AlertTriangle size={11} /> Modo navegador</>
                )}
              </span>
            </div>

            <div>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                {modoImpresion === 'directa'
                  ? info.nombre
                  : modoImpresion === 'agente'
                    ? agenteConfigurado
                      ? 'Agente local en esta PC'
                      : 'Agente local sin configurar'
                    : 'Sin salida silenciosa'}
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed mt-1">
                {modoImpresion === 'directa'
                  ? 'La impresora está vinculada por USB, Serial, HID o Bluetooth.'
                  : modoImpresion === 'agente'
                    ? agenteConfigurado
                      ? 'Las comandas se envían al agente local sin abrir el diálogo de impresión.'
                      : 'Activaste el agente local, pero falta la URL o el token. Completalos abajo.'
                    : 'Se usará el controlador de Windows o el diálogo de impresión del navegador.'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setModalAbierto(true)}
              className="inline-flex items-center justify-center gap-1.5 w-full bg-slate-800 hover:bg-slate-700 text-white text-xs font-extrabold py-2.5 px-4 rounded-xl transition-colors cursor-pointer"
            >
              <Sliders size={14} />
              Configurar impresora
            </button>
          </div>

          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                  Imprimir comandas automáticamente
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed mt-1">
                  Cuando entra un pedido nuevo o lo creás desde el panel, se envía la comanda de cocina a esta comandera.
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-0.5">
                <input
                  type="checkbox"
                  checked={autoImprimir}
                  onChange={(e) => cambiarAutoImprimir(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500 peer-disabled:opacity-50"></div>
              </label>
            </div>

            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed border-t border-emerald-200/60 dark:border-emerald-900/40 pt-2.5">
              Se guarda solo en este navegador. Si abrís el panel en otra PC, activalo ahí si esa PC tiene la comandera.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-sky-200/80 dark:border-sky-900/50 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800/60 pb-4">
          <div className="flex items-start gap-3">
            <span className="p-2 bg-sky-500/10 text-sky-600 dark:text-sky-400 rounded-xl shrink-0">
              <Zap size={18} />
            </span>
            <div>
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Agente local de impresión
              </h2>
              <p className="text-[11px] text-slate-400 leading-relaxed mt-0.5">
                Imprime sin diálogo usando un proceso chico en esta PC. Ideal si la comandera ya está instalada en Windows.
              </p>
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-0.5">
            <input
              type="checkbox"
              checked={config.usarAgenteImpresion}
              onChange={(e) => cambiarAgente(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-sky-500"></div>
          </label>
        </div>

        {config.usarAgenteImpresion ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  URL del agente
                </span>
                <input
                  type="url"
                  value={urlAgente}
                  onChange={(e) => {
                    setUrlAgente(e.target.value)
                    setResultadoAgente(null)
                  }}
                  onBlur={guardarUrlAgente}
                  placeholder="http://127.0.0.1:9187"
                  spellCheck={false}
                  autoComplete="off"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 px-3 py-2.5 rounded-xl text-xs font-mono outline-none focus:ring-2 focus:ring-sky-500/50 text-slate-800 dark:text-slate-100"
                />
              </label>
              <label className="block">
                <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Token
                </span>
                <input
                  type="text"
                  value={tokenAgente}
                  onChange={(e) => {
                    setTokenAgente(e.target.value)
                    setResultadoAgente(null)
                  }}
                  onBlur={guardarTokenAgente}
                  placeholder="Token que muestra el instalador"
                  spellCheck={false}
                  autoComplete="off"
                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 px-3 py-2.5 rounded-xl text-xs font-mono outline-none focus:ring-2 focus:ring-sky-500/50 text-slate-800 dark:text-slate-100"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={probarAgente}
                disabled={probandoAgente}
                className="inline-flex items-center justify-center gap-1.5 bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold py-2.5 px-4 rounded-xl transition-colors active:scale-95 disabled:opacity-50 cursor-pointer"
              >
                {probandoAgente ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                {probandoAgente ? 'Probando...' : 'Probar agente'}
              </button>
              {resultadoAgente && (
                <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold break-words ${
                  resultadoAgente.tipo === 'ok'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}>
                  {resultadoAgente.tipo === 'ok' ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                  {resultadoAgente.texto}
                </span>
              )}
              <button
                type="button"
                onClick={() => setSolucionadorAbierto(true)}
                className="inline-flex items-center justify-center gap-1.5 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-extrabold py-2.5 px-4 rounded-xl transition-colors hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 cursor-pointer"
              >
                <Wrench size={14} />
                Solucionar problemas
              </button>
            </div>

            {bloqueoRedLocal && (
              <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3 animate-in fade-in duration-200">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="text-amber-400 shrink-0 mt-0.5" size={18} />
                    <div className="space-y-0.5">
                      <p className="text-xs font-black text-amber-200">
                        {pestanaNavegador === 'brave'
                          ? 'Brave bloqueó la conexión local (Brave Shields activo)'
                          : 'Permiso de red local requerido en Edge / Chrome'}
                      </p>
                      <p className="text-[11px] text-amber-100/90 leading-relaxed">
                        {pestanaNavegador === 'brave'
                          ? 'Brave bloquea por defecto las llamadas a 127.0.0.1 desde sitios web para evitar rastreo. Desactivá Shields para chefsy.xyz.'
                          : 'El navegador bloqueó la conexión a 127.0.0.1 porque la directiva de seguridad de red local está en espera o bloqueada.'}
                      </p>
                    </div>
                  </div>

                  {/* Selector de Navegador */}
                  <div className="flex items-center gap-1 p-0.5 bg-black/50 border border-slate-700/60 rounded-xl shrink-0">
                    <button
                      type="button"
                      onClick={() => setPestanaNavegador('brave')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                        pestanaNavegador === 'brave'
                          ? 'bg-amber-500 text-black shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      🦁 Brave
                    </button>
                    <button
                      type="button"
                      onClick={() => setPestanaNavegador('edge_chrome')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                        pestanaNavegador === 'edge_chrome'
                          ? 'bg-amber-500 text-black shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      🌐 Edge / Chrome
                    </button>
                  </div>
                </div>

                {pestanaNavegador === 'brave' ? (
                  <div className="bg-black/45 rounded-xl p-3.5 border border-amber-500/20 text-[11px] text-slate-200 space-y-2">
                    <p className="font-bold text-amber-300">
                      Cómo habilitar la impresora en Brave en 5 segundos:
                    </p>
                    <ol className="list-decimal list-inside space-y-1.5 text-slate-300 leading-relaxed">
                      <li>
                        Hacé clic en el ícono del <strong>León de Brave (Shields)</strong> a la <strong>derecha</strong> de la barra de direcciones (al lado de la URL).
                      </li>
                      <li>
                        Desactivá el interruptor principal (cambiar de <strong>&quot;Shields UP&quot;</strong> a <strong>&quot;Shields DOWN&quot;</strong> para chefsy.xyz).
                      </li>
                      <li>
                        Brave recargará automáticamente la página y la conexión con el agente local funcionará de inmediato.
                      </li>
                    </ol>
                    <p className="text-[10px] text-slate-400 pt-1 border-t border-slate-800">
                      💡 <em>Alternativa sin apagar Shields:</em> abrí <code className="font-mono text-amber-300">brave://flags/#local-network-access-check</code> en una pestaña nueva, configuralo en <strong>Disabled</strong> y reiniciá Brave.
                    </p>
                  </div>
                ) : (
                  <div className="bg-black/45 rounded-xl p-3.5 border border-amber-500/20 text-[11px] text-slate-200 space-y-2">
                    <p className="font-bold text-amber-300">Pasos para habilitarlo en Edge o Chrome:</p>
                    <ol className="list-decimal list-inside space-y-1.5 text-slate-300 leading-relaxed">
                      <li>
                        Hacé clic en el ícono del <strong>candado o controles de sitio</strong> a la <strong>izquierda</strong> de chefsy.xyz en la barra de direcciones.
                      </li>
                      <li>
                        Buscá <strong>Acceso a la red local</strong> (o <strong>Apps en este dispositivo</strong>).
                      </li>
                      <li>
                        Cambiá la opción a <strong>Permitir</strong>.
                      </li>
                      <li>
                        Pulsá <strong>Probar agente</strong> abajo.
                      </li>
                    </ol>
                    <p className="text-[10px] text-slate-400 pt-1 border-t border-slate-800">
                      💡 <em>Alternativa flags:</em> abrí <code className="font-mono text-amber-300">edge://flags/#local-network-access-check</code> o <code className="font-mono text-amber-300">chrome://flags/#local-network-access-check</code>, elegí <strong>Disabled</strong> y reiniciá el navegador.
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await solicitarPermisoRedLocal(urlAgente)
                      if (res.ok) {
                        setBloqueoRedLocal(false)
                      }
                      void probarAgente()
                    }}
                    className="inline-flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-black text-xs font-black px-3.5 py-2 rounded-xl transition-transform active:scale-95 cursor-pointer"
                  >
                    <ShieldCheck size={14} />
                    Reintentar conexión
                  </button>
                  <button
                    type="button"
                    onClick={() => setSolucionadorAbierto(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300 hover:text-white px-3 py-2 rounded-xl transition-colors cursor-pointer"
                  >
                    Abrir solucionador
                  </button>
                </div>
              </div>
            )}

            <ActualizadorAgente />

            {(!urlAgente.trim() || !tokenAgente.trim()) && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400 leading-relaxed">
                Completá la URL y el token que muestra el instalador para que el agente funcione.
              </p>
            )}

            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
              El agente escucha solo en <code className="font-mono">127.0.0.1</code> y exige token. Si Chrome o Edge pide permiso para acceder a la red local, elegí <strong>Permitir</strong>. Si el agente falla, Chefsy no abre el diálogo: muestra un aviso.
            </p>
          </div>
        ) : (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Activalo si querés imprimir sin el diálogo del navegador. Requiere instalar el agente una vez en esta PC.
          </p>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-3">
          <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Instalador en <code className="font-mono text-slate-700 dark:text-slate-300 break-all">agente-impresion/Instalar-AgenteImpresion.ps1</code>. Al ejecutarlo te muestra el token para pegar acá.
          </p>
        </div>
      </div>

      <ConfiguracionTipografia onAbrirSolucionador={() => setSolucionadorAbierto(true)} />

      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-2">
          <AlertTriangle size={15} className="text-amber-500" />
          Cómo funciona
        </h3>
        <ul className="space-y-2 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          <li className="flex gap-2">
            <span className="text-emerald-500 font-black">•</span>
            <span>Se imprime una comanda de cocina, sin precios, con productos, cantidades y notas.</span>
          </li>
          <li className="flex gap-2">
            <span className="text-emerald-500 font-black">•</span>
            <span>Si el pedido estaba en “Nuevo”, al mandar la comanda pasa a “En cocina”, igual que con la impresión manual.</span>
          </li>
          <li className="flex gap-2">
            <span className="text-emerald-500 font-black">•</span>
            <span>La opción se aplica solo en esta PC y mientras el panel de administración esté abierto.</span>
          </li>
          <li className="flex gap-2">
            <span className="text-emerald-500 font-black">•</span>
            <span>La impresora directa por USB/Serial/Bluetooth o el agente local evitan el diálogo. Si no hay ninguno, el navegador puede abrir el diálogo de impresión.</span>
          </li>
          <li className="flex gap-2">
            <span className="text-emerald-500 font-black">•</span>
            <span>El agente local se instala una vez en esta PC y usa el driver de Windows para imprimir sin diálogo.</span>
          </li>
        </ul>
      </div>

      {autoImprimir && modoImpresion === 'navegador' && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-4">
          <AlertTriangle size={18} className="text-amber-500 shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-extrabold text-amber-800 dark:text-amber-300">
              No hay salida silenciosa configurada
            </p>
            <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80 leading-relaxed mt-1">
              La auto-impresión está activada, pero no hay impresora directa ni agente local. Se usará el diálogo de impresión del navegador/Windows. Conectá la comandera desde “Configurar impresora” o activá el agente local.
            </p>
          </div>
        </div>
      )}

      {autoImprimir && modoImpresion === 'agente' && !agenteConfigurado && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-4">
          <AlertTriangle size={18} className="text-amber-500 shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-extrabold text-amber-800 dark:text-amber-300">
              El agente local está incompleto
            </p>
            <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80 leading-relaxed mt-1">
              La auto-impresión está activada y no se abrirá el diálogo, pero el agente no tiene URL o token. Completá los datos de arriba y tocá “Probar agente” para que las comandas salgan.
            </p>
          </div>
        </div>
      )}

      <ModalConfiguracionImpresora
        abierto={modalAbierto}
        onCerrar={() => {
          setModalAbierto(false)
          actualizar()
        }}
      />

      <SolucionadorImpresion
        abierto={solucionadorAbierto}
        onCerrar={() => setSolucionadorAbierto(false)}
      />
    </div>
  )
}


// --- COMPONENTE DE PARAMETROS OPERATIVOS ---
function PestanaParametros({
  inicialOperativa = null,
  promoInicial = null,
}: {
  inicialOperativa?: any
  promoInicial?: boolean | null
}) {
  const { configuracionOperativa, guardarConfiguracionOperativa } = usarPedidos()
  const alertaIni = inicialOperativa?.alertaCriticaFlotante || inicialOperativa?.prioridades?.alertaCriticaFlotante

  // Estados locales para los límites de tiempo
  const [pedidoAtrasadoMinutos, setPedidoAtrasadoMinutos] = useState(inicialOperativa?.limites?.pedidoAtrasadoMinutos ?? 30)
  const [listoDemoradoMinutos, setListoDemoradoMinutos] = useState(inicialOperativa?.limites?.listoDemoradoMinutos ?? 10)
  const [cocinaDemoradoMinutos, setCocinaDemoradoMinutos] = useState(inicialOperativa?.limites?.cocinaDemoradoMinutos ?? 20)
  const [pedidoOlvidadoMinutos, setPedidoOlvidadoMinutos] = useState(inicialOperativa?.limites?.pedidoOlvidadoMinutos ?? 45)

  // Estados locales para los umbrales de prioridad alta
  const [pedidoAtrasadoAltaMinutos, setPedidoAtrasadoAltaMinutos] = useState(inicialOperativa?.prioridades?.pedidoAtrasadoAltaMinutos ?? 45)
  const [listoDemoradoAltaMinutos, setListoDemoradoAltaMinutos] = useState(inicialOperativa?.prioridades?.listoDemoradoAltaMinutos ?? 15)
  const [sinCadeteAltaMinutos, setSinCadeteAltaMinutos] = useState(inicialOperativa?.prioridades?.sinCadeteAltaMinutos ?? 15)
  const [cocinaDemoradoAltaMinutos, setCocinaDemoradoAltaMinutos] = useState(inicialOperativa?.prioridades?.cocinaDemoradoAltaMinutos ?? 30)

  // Estado local para el pago base a cadetes
  const [montoBaseCadete, setMontoBaseCadete] = useState(inicialOperativa?.montoBaseCadete ?? 4000)

  // Estado local para habilitar/deshabilitar el portal web de cadetería
  const [portalCadeteriaHabilitado, setPortalCadeteriaHabilitado] = useState(inicialOperativa?.portalCadeteriaHabilitado ?? true)

  // Estado local para habilitar/deshabilitar el autocompletado de clientes en "+ Crear Pedido"
  const [autocompletadoClientesHabilitado, setAutocompletadoClientesHabilitado] = useState(inicialOperativa?.autocompletadoClientesHabilitado ?? true)

  // Estados locales para el cartel de alerta flotante de pedidos demorados (estilo alarma)
  const [alertaHabilitada, setAlertaHabilitada] = useState(alertaIni?.habilitada !== undefined ? Boolean(alertaIni.habilitada) : true)
  const [alertaCocinaMinutos, setAlertaCocinaMinutos] = useState(Number(alertaIni?.tiempoCocinaMinutos ?? 25))
  const [alertaListoMinutos, setAlertaListoMinutos] = useState(Number(alertaIni?.tiempoListoMinutos ?? 12))
  const [alertaTotalMinutos, setAlertaTotalMinutos] = useState(Number(alertaIni?.tiempoTotalMinutos ?? 40))
  const [alertaAplazoMinutos, setAlertaAplazoMinutos] = useState(Number(alertaIni?.tiempoAplazoMinutos ?? 5))
  const [alertaSonidoHabilitado, setAlertaSonidoHabilitado] = useState(alertaIni?.sonidoHabilitado !== undefined ? Boolean(alertaIni.sonidoHabilitado) : true)

  // Promo del Día en Tienda Online
  const [promoTiendaHabilitada, setPromoTiendaHabilitada] = useState(promoInicial ?? true)
  const [guardandoPromo, setGuardandoPromo] = useState(false)

  const [guardando, setGuardando] = useState(false)

  // Cargar estado inicial de la promo de hoy desde la tienda
  // (si vino del servidor, ya es el dato real: no hace falta re-consultar)
  useEffect(() => {
    if (promoInicial != null) return
    obtenerConfiguracionTienda()
      .then((cfg) => {
        if (cfg && cfg.promo_popup) {
          setPromoTiendaHabilitada(cfg.promo_popup.activo !== false)
        }
      })
      .catch((err) => console.error('Error al cargar config promo tienda:', err))
  }, [promoInicial])

  // Cargar valores iniciales desde la configuración centralizada
  useEffect(() => {
    // El contexto arranca con el JSON estatico de defaults: si ya tenemos el
    // valor real del servidor, no pisarlo hasta que llegue el SWR con la DB.
    if (inicialOperativa && JSON.stringify(configuracionOperativa) === JSON.stringify(operacionDefault)) return
    if (configuracionOperativa) {
      setPedidoAtrasadoMinutos(configuracionOperativa.limites.pedidoAtrasadoMinutos)
      setListoDemoradoMinutos(configuracionOperativa.limites.listoDemoradoMinutos)
      setCocinaDemoradoMinutos(configuracionOperativa.limites.cocinaDemoradoMinutos)
      setPedidoOlvidadoMinutos(configuracionOperativa.limites.pedidoOlvidadoMinutos)

      setPedidoAtrasadoAltaMinutos(configuracionOperativa.prioridades.pedidoAtrasadoAltaMinutos)
      setListoDemoradoAltaMinutos(configuracionOperativa.prioridades.listoDemoradoAltaMinutos)
      setSinCadeteAltaMinutos(configuracionOperativa.prioridades.sinCadeteAltaMinutos)
      setCocinaDemoradoAltaMinutos(configuracionOperativa.prioridades.cocinaDemoradoAltaMinutos)

      setMontoBaseCadete((configuracionOperativa as any).montoBaseCadete ?? 4000)
      setPortalCadeteriaHabilitado((configuracionOperativa as any).portalCadeteriaHabilitado ?? true)
      setAutocompletadoClientesHabilitado((configuracionOperativa as any).autocompletadoClientesHabilitado ?? true)

      const confAlerta = (configuracionOperativa as any)?.alertaCriticaFlotante || (configuracionOperativa as any)?.prioridades?.alertaCriticaFlotante
      if (confAlerta) {
        setAlertaHabilitada(confAlerta.habilitada !== undefined ? Boolean(confAlerta.habilitada) : true)
        setAlertaCocinaMinutos(Number(confAlerta.tiempoCocinaMinutos ?? 25))
        setAlertaListoMinutos(Number(confAlerta.tiempoListoMinutos ?? 12))
        setAlertaTotalMinutos(Number(confAlerta.tiempoTotalMinutos ?? 40))
        setAlertaAplazoMinutos(Number(confAlerta.tiempoAplazoMinutos ?? 5))
        setAlertaSonidoHabilitado(confAlerta.sonidoHabilitado !== undefined ? Boolean(confAlerta.sonidoHabilitado) : true)
      }
    }
  }, [configuracionOperativa])

  // Guardar inmediatamente al cambiar el switch de Cadetería
  const manejarCambioSwitchCadeteria = async (nuevoValor: boolean) => {
    setPortalCadeteriaHabilitado(nuevoValor)
    
    const nuevaConfig = {
      limites: {
        pedidoAtrasadoMinutos: Number(pedidoAtrasadoMinutos),
        listoDemoradoMinutos: Number(listoDemoradoMinutos),
        cocinaDemoradoMinutos: Number(cocinaDemoradoMinutos),
        pedidoOlvidadoMinutos: Number(pedidoOlvidadoMinutos),
      },
      prioridades: {
        pedidoAtrasadoAltaMinutos: Number(pedidoAtrasadoAltaMinutos),
        listoDemoradoAltaMinutos: Number(listoDemoradoAltaMinutos),
        sinCadeteAltaMinutos: Number(sinCadeteAltaMinutos),
        cocinaDemoradoAltaMinutos: Number(cocinaDemoradoAltaMinutos),
      },
      montoBaseCadete: Number(montoBaseCadete),
      portalCadeteriaHabilitado: nuevoValor,
      autocompletadoClientesHabilitado: Boolean(autocompletadoClientesHabilitado),
      alertaCriticaFlotante: {
        habilitada: Boolean(alertaHabilitada),
        tiempoCocinaMinutos: Number(alertaCocinaMinutos),
        tiempoListoMinutos: Number(alertaListoMinutos),
        tiempoTotalMinutos: Number(alertaTotalMinutos),
        tiempoAplazoMinutos: Number(alertaAplazoMinutos),
        sonidoHabilitado: Boolean(alertaSonidoHabilitado),
      },
    }

    await guardarConfiguracionOperativa(
      nuevaConfig as any,
      nuevoValor ? 'Acceso web a cadetería habilitado.' : 'Acceso web a cadetería bloqueado (obligando App móvil).'
    )
  }

  // Guardar inmediatamente al cambiar el switch de Autocompletado de Clientes
  const manejarCambioSwitchAutocompletado = async (nuevoValor: boolean) => {
    setAutocompletadoClientesHabilitado(nuevoValor)
    
    const nuevaConfig = {
      limites: {
        pedidoAtrasadoMinutos: Number(pedidoAtrasadoMinutos),
        listoDemoradoMinutos: Number(listoDemoradoMinutos),
        cocinaDemoradoMinutos: Number(cocinaDemoradoMinutos),
        pedidoOlvidadoMinutos: Number(pedidoOlvidadoMinutos),
      },
      prioridades: {
        pedidoAtrasadoAltaMinutos: Number(pedidoAtrasadoAltaMinutos),
        listoDemoradoAltaMinutos: Number(listoDemoradoAltaMinutos),
        sinCadeteAltaMinutos: Number(sinCadeteAltaMinutos),
        cocinaDemoradoAltaMinutos: Number(cocinaDemoradoAltaMinutos),
      },
      montoBaseCadete: Number(montoBaseCadete),
      portalCadeteriaHabilitado: Boolean(portalCadeteriaHabilitado),
      autocompletadoClientesHabilitado: nuevoValor,
      alertaCriticaFlotante: {
        habilitada: Boolean(alertaHabilitada),
        tiempoCocinaMinutos: Number(alertaCocinaMinutos),
        tiempoListoMinutos: Number(alertaListoMinutos),
        tiempoTotalMinutos: Number(alertaTotalMinutos),
        tiempoAplazoMinutos: Number(alertaAplazoMinutos),
        sonidoHabilitado: Boolean(alertaSonidoHabilitado),
      },
    }

    await guardarConfiguracionOperativa(
      nuevaConfig as any,
      nuevoValor
        ? 'Autocompletado de clientes en "+ Crear Pedido" activado.'
        : 'Autocompletado de clientes en "+ Crear Pedido" desactivado.'
    )
  }

  // Guardar inmediatamente al cambiar el switch del Cartel de Alerta Flotante
  const manejarCambioSwitchAlerta = async (nuevoValor: boolean) => {
    setAlertaHabilitada(nuevoValor)

    const nuevaConfig = {
      limites: {
        pedidoAtrasadoMinutos: Number(pedidoAtrasadoMinutos),
        listoDemoradoMinutos: Number(listoDemoradoMinutos),
        cocinaDemoradoMinutos: Number(cocinaDemoradoMinutos),
        pedidoOlvidadoMinutos: Number(pedidoOlvidadoMinutos),
      },
      prioridades: {
        pedidoAtrasadoAltaMinutos: Number(pedidoAtrasadoAltaMinutos),
        listoDemoradoAltaMinutos: Number(listoDemoradoAltaMinutos),
        sinCadeteAltaMinutos: Number(sinCadeteAltaMinutos),
        cocinaDemoradoAltaMinutos: Number(cocinaDemoradoAltaMinutos),
      },
      montoBaseCadete: Number(montoBaseCadete),
      portalCadeteriaHabilitado: Boolean(portalCadeteriaHabilitado),
      autocompletadoClientesHabilitado: Boolean(autocompletadoClientesHabilitado),
      alertaCriticaFlotante: {
        habilitada: nuevoValor,
        tiempoCocinaMinutos: Number(alertaCocinaMinutos),
        tiempoListoMinutos: Number(alertaListoMinutos),
        tiempoTotalMinutos: Number(alertaTotalMinutos),
        tiempoAplazoMinutos: Number(alertaAplazoMinutos),
        sonidoHabilitado: Boolean(alertaSonidoHabilitado),
      },
    }

    await guardarConfiguracionOperativa(
      nuevaConfig as any,
      nuevoValor
        ? 'Cartel flotante de pedidos demorados activado.'
        : 'Cartel flotante de pedidos demorados desactivado.'
    )
  }

  // Guardar inmediatamente al cambiar el switch de Sonido del Cartel
  const manejarCambioSwitchSonidoAlerta = async (nuevoValor: boolean) => {
    setAlertaSonidoHabilitado(nuevoValor)

    const nuevaConfig = {
      limites: {
        pedidoAtrasadoMinutos: Number(pedidoAtrasadoMinutos),
        listoDemoradoMinutos: Number(listoDemoradoMinutos),
        cocinaDemoradoMinutos: Number(cocinaDemoradoMinutos),
        pedidoOlvidadoMinutos: Number(pedidoOlvidadoMinutos),
      },
      prioridades: {
        pedidoAtrasadoAltaMinutos: Number(pedidoAtrasadoAltaMinutos),
        listoDemoradoAltaMinutos: Number(listoDemoradoAltaMinutos),
        sinCadeteAltaMinutos: Number(sinCadeteAltaMinutos),
        cocinaDemoradoAltaMinutos: Number(cocinaDemoradoAltaMinutos),
      },
      montoBaseCadete: Number(montoBaseCadete),
      portalCadeteriaHabilitado: Boolean(portalCadeteriaHabilitado),
      autocompletadoClientesHabilitado: Boolean(autocompletadoClientesHabilitado),
      alertaCriticaFlotante: {
        habilitada: Boolean(alertaHabilitada),
        tiempoCocinaMinutos: Number(alertaCocinaMinutos),
        tiempoListoMinutos: Number(alertaListoMinutos),
        tiempoTotalMinutos: Number(alertaTotalMinutos),
        tiempoAplazoMinutos: Number(alertaAplazoMinutos),
        sonidoHabilitado: nuevoValor,
      },
    }

    await guardarConfiguracionOperativa(
      nuevaConfig as any,
      nuevoValor
        ? 'Sonido de alarma para pedidos demorados activado.'
        : 'Sonido de alarma para pedidos demorados silenciado.'
    )
  }

  // Guardar inmediatamente al cambiar el switch de la Promo del Día en Tienda Online
  const manejarCambioSwitchPromo = async (nuevoValor: boolean) => {
    setPromoTiendaHabilitada(nuevoValor)
    setGuardandoPromo(true)
    try {
      const cfgActual = await obtenerConfiguracionTienda()
      const nuevoPromoPopup = {
        ...(cfgActual?.promo_popup || {}),
        activo: nuevoValor,
      }
      const ok = await actualizarConfiguracionTienda({ promo_popup: nuevoPromoPopup })
      if (ok) {
        if (nuevoValor) {
          notificarAviso('Promo del Día activada en la tienda online.')
        } else {
          notificarAviso('Promo del Día desactivada. Cartel y bebidas de regalo ocultos.')
        }
      } else {
        notificarError('No se pudo guardar el cambio de la promoción.')
        setPromoTiendaHabilitada(!nuevoValor)
      }
    } catch {
      notificarError('Error de conexión al actualizar la promo.')
      setPromoTiendaHabilitada(!nuevoValor)
    } finally {
      setGuardandoPromo(false)
    }
  }

  // Guardar configuración modificada en el archivo del servidor
  const manejarGuardar = async (e: React.FormEvent) => {
    e.preventDefault()
    setGuardando(true)

    const nuevaConfig = {
      limites: {
        pedidoAtrasadoMinutos: Number(pedidoAtrasadoMinutos),
        listoDemoradoMinutos: Number(listoDemoradoMinutos),
        cocinaDemoradoMinutos: Number(cocinaDemoradoMinutos),
        pedidoOlvidadoMinutos: Number(pedidoOlvidadoMinutos),
      },
      prioridades: {
        pedidoAtrasadoAltaMinutos: Number(pedidoAtrasadoAltaMinutos),
        listoDemoradoAltaMinutos: Number(listoDemoradoAltaMinutos),
        sinCadeteAltaMinutos: Number(sinCadeteAltaMinutos),
        cocinaDemoradoAltaMinutos: Number(cocinaDemoradoAltaMinutos),
      },
      montoBaseCadete: Number(montoBaseCadete),
      portalCadeteriaHabilitado: Boolean(portalCadeteriaHabilitado),
      autocompletadoClientesHabilitado: Boolean(autocompletadoClientesHabilitado),
      alertaCriticaFlotante: {
        habilitada: Boolean(alertaHabilitada),
        tiempoCocinaMinutos: Number(alertaCocinaMinutos),
        tiempoListoMinutos: Number(alertaListoMinutos),
        tiempoTotalMinutos: Number(alertaTotalMinutos),
        tiempoAplazoMinutos: Number(alertaAplazoMinutos),
        sonidoHabilitado: Boolean(alertaSonidoHabilitado),
      },
    }

    await guardarConfiguracionOperativa(nuevaConfig as any, 'Configuración operativa guardada exitosamente.')
    setGuardando(false)
  }

  // Restaurar los límites predeterminados recomendados
  const restaurarPredeterminados = () => {
    if (window.confirm('¿Deseas restablecer todos los límites de alerta a los valores recomendados de fábrica?')) {
      setPedidoAtrasadoMinutos(30)
      setListoDemoradoMinutos(10)
      setCocinaDemoradoMinutos(20)
      setPedidoOlvidadoMinutos(45)

      setPedidoAtrasadoAltaMinutos(45)
      setListoDemoradoAltaMinutos(15)
      setSinCadeteAltaMinutos(15)
      setCocinaDemoradoAltaMinutos(30)
      setMontoBaseCadete(4000)
      setPortalCadeteriaHabilitado(true)
      setAutocompletadoClientesHabilitado(true)

      setAlertaHabilitada(true)
      setAlertaCocinaMinutos(25)
      setAlertaListoMinutos(12)
      setAlertaTotalMinutos(40)
      setAlertaAplazoMinutos(5)
      setAlertaSonidoHabilitado(true)
    }
  }

  return (
    <form onSubmit={manejarGuardar} className="space-y-6">
      {/* ── SECCIÓN DE MÓDULOS Y FUNCIONES DEL SISTEMA (HABILITAR / DESHABILITAR) ── */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="border-b border-slate-100 dark:border-slate-800/60 pb-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="p-2 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-xl">
              <Sliders size={18} />
            </span>
            <div>
              <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                Funciones y Módulos del Sistema
              </h3>
              <p className="text-[11px] text-slate-400">
                Activá o desactivá comportamientos automáticos y accesos según el flujo de trabajo de tu local.
              </p>
            </div>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/60 space-y-3 pt-1">
          {/* Función 1: Autocompletado de Clientes en + Crear Pedido */}
          <div className="flex items-center justify-between pt-2">
            <div className="space-y-0.5 pr-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Autocompletado de Clientes en &quot;+ Crear Pedido&quot;
                </span>
                <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                  autocompletadoClientesHabilitado
                    ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/40'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}>
                  {autocompletadoClientesHabilitado ? 'Activado' : 'Desactivado'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Muestra la lista desplegable de clientes anteriores y completa automáticamente el celular y dirección al tipear el nombre.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={autocompletadoClientesHabilitado}
                onChange={(e) => manejarCambioSwitchAutocompletado(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
            </label>
          </div>

          {/* Función 2: Acceso a la página web de cadetería */}
          <div className="flex items-center justify-between pt-3">
            <div className="space-y-0.5 pr-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Acceso Web al Portal de Cadetería
                </span>
                <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                  portalCadeteriaHabilitado
                    ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/40'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}>
                  {portalCadeteriaHabilitado ? 'Habilitado' : 'Bloqueado'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Permite a los repartidores usar la versión de navegador web. Si se desactiva, los obliga a usar exclusivamente la App móvil (.APK).
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={portalCadeteriaHabilitado}
                onChange={(e) => manejarCambioSwitchCadeteria(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
            </label>
          </div>

          {/* Función 3: Cartel Flotante de Pedidos Demorados (Estilo Alarma) */}
          <div className="flex items-center justify-between pt-3">
            <div className="space-y-0.5 pr-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Cartel Flotante de Pedidos Demorados (Estilo Alarma)
                </span>
                <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                  alertaHabilitada
                    ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/40'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}>
                  {alertaHabilitada ? 'Activado' : 'Desactivado'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Muestra un aviso persistente flotante en pantalla con sonido cuando un pedido supera los límites tolerables de tiempo.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={alertaHabilitada}
                onChange={(e) => manejarCambioSwitchAlerta(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
            </label>
          </div>

          {/* Función 4: Promo del Día en la Tienda Online (Cartel y Bebida de Regalo) */}
          <div className="flex items-center justify-between pt-3">
            <div className="space-y-0.5 pr-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Promo del Día en Tienda Online (Cartel y Bebida de Regalo)
                </span>
                <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                  promoTiendaHabilitada
                    ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/40'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}>
                  {promoTiendaHabilitada ? 'Activada' : 'Desactivada'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Muestra el cartel de la promo del día al entrar a la tienda y permite elegir Fanta 375cc o Sprite 375cc gratis con cualquier burger, lomo o mila individual en sándwich (no incluye combos ni milanesas al plato). Si se desactiva, el cartel y la promo no se mostrarán en la tienda.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={promoTiendaHabilitada}
                disabled={guardandoPromo}
                onChange={(e) => manejarCambioSwitchPromo(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
            </label>
          </div>
        </div>
      </div>

      {/* Tarjeta de Pago Base a Cadetes */}
      <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/50 rounded-2xl p-5 shadow-sm space-y-4">
        <h3 className="text-sm font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-2 border-b border-emerald-100 dark:border-emerald-900/30 pb-3">
          <Bike size={16} /> Dinero Base Fijo por Cadete ($)
        </h3>
        <div className="max-w-md">
          <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">
            Monto Base pagado a cada Cadete por turno ($)
          </label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">$</span>
            <input
              type="number"
              min="0"
              step="100"
              value={montoBaseCadete}
              onChange={(e) => setMontoBaseCadete(Math.max(0, Number(e.target.value)))}
              className="w-full pl-7 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-extrabold outline-none focus:ring-2 focus:ring-emerald-500/50 text-slate-800 dark:text-slate-100"
              required
            />
          </div>
          <span className="text-[10px] text-gray-500 dark:text-slate-400 mt-1.5 block">
            Este dinero base se sumará automáticamente a lo recaudado por viajes para cada cadete en Cadetería y en Cierre de Caja (Ej: $4.000, $6.000).
          </span>
        </div>
      </div>

      {/* Tarjeta: Cartel Flotante de Alerta de Demora (Estilo Alarma) */}
      <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/50 rounded-2xl p-5 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-100 dark:border-amber-900/30 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="p-2 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-xl">
              <Bell size={18} />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  Cartel Flotante de Pedidos Demorados (Estilo Alarma)
                </h3>
                <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                  alertaHabilitada
                    ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/40'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}>
                  {alertaHabilitada ? 'Activado' : 'Desactivado'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Aviso persistente en pantalla que no se cierra solo hasta avanzar el pedido o tocar &quot;Aplazar&quot;.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {/* Switch Sonido */}
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <Volume2 size={15} className={alertaSonidoHabilitado ? 'text-amber-500' : 'text-slate-400'} />
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Sonido</span>
              <input
                type="checkbox"
                checked={alertaSonidoHabilitado}
                onChange={(e) => manejarCambioSwitchSonidoAlerta(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-8 h-4 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-amber-500"></div>
            </label>

            {/* Switch Activar Cartel */}
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={alertaHabilitada}
                onChange={(e) => manejarCambioSwitchAlerta(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-10 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-500"></div>
            </label>
          </div>
        </div>

        {alertaHabilitada ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-1">
            <div>
              <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">
                Demora en Cocina
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="1"
                  value={alertaCocinaMinutos}
                  onChange={(e) => setAlertaCocinaMinutos(Math.max(1, Number(e.target.value)))}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-amber-500/50"
                  required
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">min</span>
              </div>
              <span className="text-[10px] text-gray-400 dark:text-slate-500 mt-1 block">
                Dispara si supera este tiempo preparándose (Por defecto: 25)
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">
                Demora en Listo / Salida
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="1"
                  value={alertaListoMinutos}
                  onChange={(e) => setAlertaListoMinutos(Math.max(1, Number(e.target.value)))}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-amber-500/50"
                  required
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">min</span>
              </div>
              <span className="text-[10px] text-gray-400 dark:text-slate-500 mt-1 block">
                Dispara si queda esperando cadete o entrega (Por defecto: 12)
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1 text-slate-700 dark:text-slate-200">
                Demora Total del Pedido
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="1"
                  value={alertaTotalMinutos}
                  onChange={(e) => setAlertaTotalMinutos(Math.max(1, Number(e.target.value)))}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-amber-500/50"
                  required
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">min</span>
              </div>
              <span className="text-[10px] text-gray-400 dark:text-slate-500 mt-1 block">
                Dispara por tiempo total acumulado (Por defecto: 40)
              </span>
            </div>

            <div className="bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-900/40 rounded-xl p-3">
              <label className="block text-xs font-bold mb-1 text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <BellOff size={13} /> Tiempo de Aplazo (Snooze)
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="1"
                  max="60"
                  value={alertaAplazoMinutos}
                  onChange={(e) => setAlertaAplazoMinutos(Math.max(1, Number(e.target.value)))}
                  className="w-full bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 px-3 py-2 rounded-xl text-sm font-black outline-none focus:ring-2 focus:ring-amber-500/50 text-slate-800 dark:text-white"
                  required
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">min</span>
              </div>
              <span className="text-[10px] text-amber-700/80 dark:text-amber-400/80 mt-1 block font-medium">
                Al tocar &quot;Aplazar&quot;, el cartel se silencia por esta cantidad de minutos antes de insistir.
              </span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-400 italic">
            El cartel flotante persistente de demora está actualmente desactivado.
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        
        {/* Tarjeta 1: Límites para Detección */}
        <div className="bg-white dark:bg-slate-900 border border-slate-150 dark:border-slate-800/80 rounded-2xl p-5 shadow-sm space-y-4">
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-chefsy-800 dark:text-chefsy-300 flex items-center gap-2 border-b border-slate-100 dark:border-slate-800/60 pb-3">
            <Clock size={16} /> Tiempos de Alerta (Minutos)
          </h3>
          
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold mb-1">Pedidos Atrasados</label>
              <input
                type="number"
                min="1"
                value={pedidoAtrasadoMinutos}
                onChange={(e) => setPedidoAtrasadoMinutos(Math.max(1, Number(e.target.value)))}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-chefsy/50"
                required
              />
              <span className="text-[10px] text-gray-400 dark:text-slate-500 mt-1 block">
                Minutos activo antes de considerarse atrasado (Por defecto: 30)
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">Pedidos Listos Demorados</label>
              <input
                type="number"
                min="1"
                value={listoDemoradoMinutos}
                onChange={(e) => setListoDemoradoMinutos(Math.max(1, Number(e.target.value)))}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-chefsy/50"
                required
              />
              <span className="text-[10px] text-gray-400 dark:text-slate-500 mt-1 block">
                Minutos en estado &quot;Listo&quot; esperando entrega o cadete (Por defecto: 10)
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">Pedidos Demorados en Cocina</label>
              <input
                type="number"
                min="1"
                value={cocinaDemoradoMinutos}
                onChange={(e) => setCocinaDemoradoMinutos(Math.max(1, Number(e.target.value)))}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-chefsy/50"
                required
              />
              <span className="text-[10px] text-gray-400 dark:text-slate-500 mt-1 block">
                Minutos tolerables de preparación en la cocina (Por defecto: 20)
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">Pedidos Olvidados</label>
              <input
                type="number"
                min="1"
                value={pedidoOlvidadoMinutos}
                onChange={(e) => setPedidoOlvidadoMinutos(Math.max(1, Number(e.target.value)))}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-chefsy/50"
                required
              />
              <span className="text-[10px] text-gray-400 dark:text-slate-500 mt-1 block">
                Minutos sin cambios de estado ni actividad para considerarse olvidado (Por defecto: 45)
              </span>
            </div>
          </div>
        </div>

        {/* Tarjeta 2: Escalamiento de Prioridad */}
        <div className="bg-white dark:bg-slate-900 border border-slate-150 dark:border-slate-800/80 rounded-2xl p-5 shadow-sm space-y-4">
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-red-650 dark:text-red-400 flex items-center gap-2 border-b border-slate-100 dark:border-slate-800/60 pb-3">
            <AlertTriangle size={16} /> Escalamiento a Prioridad Alta (Minutos)
          </h3>
          
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold mb-1">Atrasados a Alta Prioridad</label>
              <input
                type="number"
                min="1"
                value={pedidoAtrasadoAltaMinutos}
                onChange={(e) => setPedidoAtrasadoAltaMinutos(Math.max(1, Number(e.target.value)))}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200/50 dark:border-slate-700 px-3 py-2 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-red-500/30"
                required
              />
              <span className="text-[10px] text-gray-400 dark:text-slate-500 mt-1 block">
                Minutos activos totales antes de pasar a rojo crítico (Por defecto: 45)
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">Listo Demorado a Alta Prioridad</label>
              <input
                type="number"
                min="1"
                value={listoDemoradoAltaMinutos}
                onChange={(e) => setListoDemoradoAltaMinutos(Math.max(1, Number(e.target.value)))}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200/50 dark:border-slate-700 px-3 py-2 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-red-500/30"
                required
              />
              <span className="text-[10px] text-gray-400 dark:text-slate-500 mt-1 block">
                Minutos en &quot;Listo&quot; antes de alertar con color rojo (Por defecto: 15)
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">Sin Cadete a Alta Prioridad</label>
              <input
                type="number"
                min="1"
                value={sinCadeteAltaMinutos}
                onChange={(e) => setSinCadeteAltaMinutos(Math.max(1, Number(e.target.value)))}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200/50 dark:border-slate-700 px-3 py-2 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-red-500/30"
                required
              />
              <span className="text-[10px] text-gray-400 dark:text-slate-500 mt-1 block">
                Minutos sin repartidor asignado antes de catalogarlo como crítico (Por defecto: 15)
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">Cocina Demorada a Alta Prioridad</label>
              <input
                type="number"
                min="1"
                value={cocinaDemoradoAltaMinutos}
                onChange={(e) => setCocinaDemoradoAltaMinutos(Math.max(1, Number(e.target.value)))}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200/50 dark:border-slate-700 px-3 py-2 rounded-xl text-sm font-semibold outline-none focus:ring-2 focus:ring-red-500/30"
                required
              />
              <span className="text-[10px] text-gray-400 dark:text-slate-500 mt-1 block">
                Minutos cocinando antes de marcar en alerta máxima (Por defecto: 30)
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Acciones del Formulario */}
      <div className="flex items-center gap-3 justify-end pt-3">
        <button
          type="button"
          onClick={restaurarPredeterminados}
          className="inline-flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-850 dark:hover:bg-slate-800 text-slate-700 dark:text-[#e6e6e6] text-xs font-bold py-2.5 px-4 rounded-xl shadow-xs transition-all active:scale-95 cursor-pointer"
        >
          <RefreshCw size={14} /> Restablecer Predeterminados
        </button>
        
        <button
          type="submit"
          disabled={guardando}
          className="inline-flex items-center gap-1.5 bg-chefsy hover:bg-chefsy-700 text-white text-xs font-extrabold py-2.5 px-5 rounded-xl shadow-md transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
        >
          <Save size={14} /> {guardando ? 'Guardando...' : 'Guardar Configuración'}
        </button>
      </div>
    </form>
  )
}

// --- SECCIÓN CHEFSITOS ---
type SeccionChefsitos = 'regla' | 'premios'

const SUBCECCIONES_CHEFSITOS: { id: SeccionChefsitos; etiqueta: string }[] = [
  { id: 'regla', etiqueta: 'Regla y ajustes' },
  { id: 'premios', etiqueta: 'Premios' },
]

function SeccionChefsitos() {
  const [subseccion, setSubseccion] = useState<SeccionChefsitos>('regla')

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-black text-slate-900 dark:text-slate-100">
            <Gift size={19} className="text-chefsy dark:text-chefsy-400" />
            Chefsitos
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Regla de puntos, premios y ajustes manuales en un solo lugar.
          </p>
        </div>
        <Link
          href="/chefsitos-admin"
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-chefsy px-3.5 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-chefsy-700 active:scale-95"
        >
          Administrar club <ArrowRight size={14} />
        </Link>
      </div>

      <div
        role="tablist"
        aria-label="Secciones de Chefsitos"
        className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800/60"
      >
        {SUBCECCIONES_CHEFSITOS.map((sub) => {
          const activa = subseccion === sub.id
          return (
            <button
              key={sub.id}
              type="button"
              role="tab"
              id={'tab-chefsitos-' + sub.id}
              aria-selected={activa}
              aria-controls={'panel-chefsitos-' + sub.id}
              tabIndex={activa ? 0 : -1}
              onClick={() => setSubseccion(sub.id)}
              className={
                'rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ' +
                (activa
                  ? 'bg-white text-chefsy shadow-sm dark:bg-slate-900 dark:text-chefsy-400'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200')
              }
            >
              {sub.etiqueta}
            </button>
          )
        })}
      </div>

      <div
        role="tabpanel"
        id={'panel-chefsitos-' + subseccion}
        aria-labelledby={'tab-chefsitos-' + subseccion}
      >
        {subseccion === 'regla' ? <PanelChefsitosConfig /> : <PanelPremios />}
      </div>
    </div>
  )
}

// --- CONTENEDOR PRINCIPAL ---
type PestanaConfiguracion = 'parametros' | 'chefsitos' | 'promos' | 'carta' | 'impresion' | 'usuarios' | 'consumo'

const SECCIONES_CONFIG: { id: PestanaConfiguracion; etiqueta: string; descripcion: string; icono: LucideIcon }[] = [
  { id: 'parametros', etiqueta: 'Operación', descripcion: 'Tiempos, alertas y reglas del local', icono: Sliders },
  { id: 'chefsitos', etiqueta: 'Chefsitos', descripcion: 'Puntos, premios y ajustes', icono: Gift },
  { id: 'promos', etiqueta: 'Promo Flash', descripcion: 'Ofertas por tiempo limitado', icono: Flame },
  { id: 'carta', etiqueta: 'Carta PDF', descripcion: 'Diseño y contenido de la carta', icono: FileText },
  { id: 'impresion', etiqueta: 'Impresión', descripcion: 'Comandas e impresoras', icono: Printer },
  { id: 'usuarios', etiqueta: 'Usuarios', descripcion: 'Empleados y accesos', icono: Users },
  { id: 'consumo', etiqueta: 'Consumo', descripcion: 'Supabase y tráfico del servidor', icono: Activity },
]

export default function PaginaConfiguracion({
  configuracionOperativaInicial = null,
  promoTiendaHabilitadaInicial = null,
}: {
  configuracionOperativaInicial?: any
  promoTiendaHabilitadaInicial?: boolean | null
}) {
  const [pestanaActiva, setPestanaActiva] = useState<PestanaConfiguracion>('parametros')

  useEffect(() => {
    if (typeof window === 'undefined') return
    const tab = new URLSearchParams(window.location.search).get('tab')
    const encontrada = SECCIONES_CONFIG.find((seccion) => seccion.id === tab)
    if (encontrada) setPestanaActiva(encontrada.id)
  }, [])

  const cambiarPestana = (id: PestanaConfiguracion) => {
    setPestanaActiva(id)
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    url.searchParams.set('tab', id)
    window.history.replaceState({}, '', url)
  }

  return (
    <div className="space-y-6 max-w-6xl pb-12 text-slate-800 dark:text-[#e6e6e6]">
      {/* Explicación / Cabecera */}
      <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Settings size={20} />
            Configuración del Sistema
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Operación, Chefsitos, carta, impresión y usuarios.
          </p>
        </div>
        <Link
          href="/configuracion/editor"
          className="inline-flex items-center justify-center gap-2 bg-chefsy hover:bg-chefsy-700 text-white text-sm font-bold py-2.5 px-4 rounded-xl shadow-sm transition-colors active:scale-95"
        >
          <Palette size={17} />
          <span>Editor de Diseño Visual</span>
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start">
        {/* Navegación de secciones */}
        <nav
          aria-label="Secciones de configuración"
          className="flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200/80 bg-white p-2 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-4 lg:flex-col lg:overflow-visible"
        >
          {SECCIONES_CONFIG.map((seccion) => {
            const Icono = seccion.icono
            const activa = pestanaActiva === seccion.id
            return (
              <button
                key={seccion.id}
                type="button"
                onClick={() => cambiarPestana(seccion.id)}
                aria-current={activa ? 'page' : undefined}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors lg:w-full ${
                  activa
                    ? 'bg-chefsy text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Icono size={17} className="shrink-0" />
                <span className="min-w-0">
                  <span className="block whitespace-nowrap text-sm font-bold">{seccion.etiqueta}</span>
                  <span className={`hidden text-[11px] leading-tight lg:block ${activa ? 'text-white/80' : 'text-slate-400'}`}>
                    {seccion.descripcion}
                  </span>
                </span>
              </button>
            )
          })}
        </nav>

        {/* Contenido de la sección activa */}
        <div className="min-w-0 animate-[fadeIn_0.2s_ease-out]">
          {pestanaActiva === 'parametros' && (
            <PestanaParametros
              inicialOperativa={configuracionOperativaInicial}
              promoInicial={promoTiendaHabilitadaInicial}
            />
          )}
          {pestanaActiva === 'chefsitos' && <SeccionChefsitos />}
          {pestanaActiva === 'promos' && <GestorPromoFlash />}
          {pestanaActiva === 'carta' && <GestorCartaDigital />}
          {pestanaActiva === 'impresion' && <PestanaImpresion />}
          {pestanaActiva === 'usuarios' && <PestanaUsuarios />}
          {pestanaActiva === 'consumo' && <ConsumoSupabase />}
        </div>
      </div>
    </div>
  )
}
