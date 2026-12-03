'use client'

import { useState } from 'react'
import { usarAuth } from '@/contexto/AuthContexto'
import { KeyRound, User, Lock, AlertTriangle, ShieldCheck, Bike, Store } from 'lucide-react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

export default function LoginPage() {
  const { iniciarSesion } = usarAuth()
  const router = useRouter()
  const [usuario, setUsuario] = useState('')
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)

  const manejarEnvio = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    const uLimpio = usuario.trim()
    const cLimpia = clave.trim()

    if (!uLimpio || !cLimpia) {
      setError('Por favor, completa todos los campos.')
      return
    }

    setCargando(true)
    try {
      const rol = await iniciarSesion(uLimpio, cLimpia)
      if (rol) {
        if (rol === 'cadete') {
          router.push('/cadeteria')
        } else if (rol === 'jefe') {
          router.push('/auditoria')
        } else {
          router.push('/dashboard')
        }
      } else {
        setError('Usuario o contraseña incorrectos.')
      }
    } finally {
      setCargando(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-chefsy-900 via-slate-900 to-chefsy-800 p-4 relative overflow-hidden font-sans">
      {/* Tarjeta Principal de Login */}
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-white/20 dark:border-slate-800 shadow-2xl p-6 md:p-8 space-y-6 z-10 transition-all">
        {/* Logo y Encabezado */}
        <div className="text-center space-y-3">
          <div className="inline-block relative">
            <img
              src="/logo.jpg"
              alt="Chefsy Logo"
              className="w-20 h-20 mx-auto object-contain rounded-2xl bg-white border border-slate-100 p-1 shadow-md"
            />
          </div>
          <div>
            <h1 className="text-2xl font-black text-slate-800 dark:text-slate-100 tracking-tight">
              Ingreso a Chefsy
            </h1>
            <p className="text-xs text-slate-400 dark:text-slate-400">
              Sistema Interno de Gestión de Pedidos
            </p>
          </div>
        </div>

        {/* Alerta de Error */}
        {error && (
          <div className="bg-red-50 dark:bg-red-950/30 border border-red-150 dark:border-red-900/50 rounded-2xl p-3 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300 font-semibold animate-in fade-in zoom-in-95 duration-200">
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Formulario */}
        <form onSubmit={manejarEnvio} className="space-y-4">
          {/* Campo Usuario */}
          <div className="space-y-1">
            <label htmlFor="login-usuario" className="text-xs font-bold text-slate-450 dark:text-slate-350 uppercase tracking-wider block">
              Usuario
            </label>
            <div className="relative flex items-center">
              <User size={16} className="absolute left-3.5 text-slate-400 dark:text-slate-500" />
              <input
                id="login-usuario"
                name="username"
                type="text"
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                placeholder="Ingresá tu usuario"
                disabled={cargando}
                autoComplete="username"
                spellCheck={false}
                className="w-full border border-slate-200 dark:border-slate-700 rounded-xl pl-10 pr-4 py-2.5 text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-chefsy focus:border-transparent bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-500 disabled:opacity-50 transition-all"
              />
            </div>
          </div>

          {/* Campo Contraseña */}
          <div className="space-y-1">
            <label htmlFor="login-clave" className="text-xs font-bold text-slate-450 dark:text-slate-350 uppercase tracking-wider block">
              Contraseña
            </label>
            <div className="relative flex items-center">
              <Lock size={16} className="absolute left-3.5 text-slate-400 dark:text-slate-500" />
              <input
                id="login-clave"
                name="password"
                type="password"
                value={clave}
                onChange={(e) => setClave(e.target.value)}
                placeholder="••••••••"
                disabled={cargando}
                autoComplete="current-password"
                className="w-full border border-slate-200 dark:border-slate-700 rounded-xl pl-10 pr-4 py-2.5 text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-chefsy focus:border-transparent bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-500 disabled:opacity-50 transition-all"
              />
            </div>
          </div>

          {/* Botón de Submit */}
          <button
            type="submit"
            disabled={cargando}
            className="w-full bg-chefsy hover:bg-chefsy-700 text-white font-bold py-3 px-4 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-98 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {cargando ? (
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <>
                <KeyRound size={14} />
                Ingresar al Sistema
              </>
            )}
          </button>
        </form>


        {/* Enlace público a la tienda */}
        <div className="pt-3 text-center border-t border-slate-200/50 dark:border-slate-850/60 flex flex-col items-center gap-1.5">
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-sm transition-all active:scale-98"
          >
            <Store size={14} />
            <span>Ir a la Tienda</span>
          </Link>
        </div>
      </div>
    </div>
  )
}
