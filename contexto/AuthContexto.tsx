'use client'

// ─────────────────────────────────────────────────────
// contexto/AuthContexto.tsx
// Contexto global de autenticación. Ahora utiliza
// la API del servidor (/api/auth/login y /api/auth/logout)
// para gestionar sesiones seguras con cookies HttpOnly.
// La interfaz pública (usarAuth, ProveedorAuth) es idéntica
// a la versión anterior para mantener compatibilidad total.
// ─────────────────────────────────────────────────────

import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, ReactNode } from 'react'
import { setCache, getCache, removeCache } from '@/lib/localCache'
import { Usuario } from '@/tipos'

// TTL de la sesión del admin: 8 horas (un turno de trabajo).
// Si la cookie del servidor expira, el caché local tampoco sobrevive.
const TTL_ADMIN_HS = 8

// Usuario vive en @/tipos para evitar que hooks deban importar de contextos React.
// Re-exportamos para compatibilidad con todos los consumers existentes.
export type { Usuario } from '@/tipos'

interface ValorContextoAuth {
  usuarioActivo:  Usuario | null
  estaListoAuth:  boolean
  iniciarSesion:  (usuario: string, clave: string) => Promise<string | null>
  cerrarSesion:   () => Promise<void>
}

const ContextoAuth = createContext<ValorContextoAuth | undefined>(undefined)

export function ProveedorAuth({ children }: { children: ReactNode }) {
  // Inicializar en null garantiza compatibilidad estricta con SSR (evita error #418)
  const [usuarioActivo, setUsuarioActivo] = useState<Usuario | null>(null)
  const [estaListoAuth, setEstaListoAuth] = useState(false)

  // Al montar: recuperar la sesión activa
  useEffect(() => {
    // 1. Cargar sesión de caché local en cliente tras montaje
    try {
      const cacheAdmin = getCache<Usuario>('chefsy_admin_sesion_cache', TTL_ADMIN_HS)
      if (cacheAdmin && cacheAdmin.rol !== 'cadete' && location.pathname !== '/repartos') setUsuarioActivo(cacheAdmin)
    } catch {}

    let cancelado = false
    let limite: ReturnType<typeof setTimeout> | undefined
    async function restaurarSesion() {
      try {
        const res = await fetch('/api/auth/sesion', { cache: 'no-store', credentials: 'same-origin' })
        if (res.ok) {
          const data = await res.json()
          if (cancelado) return
          clearTimeout(limite)
          if (data.usuario) {
            if (data.rol === 'cadete' && typeof data.venceEnMs === 'number' && data.venceEnMs < 2147483647) {
              limite = setTimeout(() => {
                setUsuarioActivo(actual => actual?.rol === 'cadete' && actual.usuario === data.usuario ? null : actual)
                void restaurarSesion()
              }, data.venceEnMs + 500)
            }
            const sesionData = {
              usuario: data.usuario,
              nombre:  data.nombre,
              rol:     data.rol,
            }
            setUsuarioActivo(sesionData)
            try { setCache('chefsy_admin_sesion_cache', sesionData) } catch {}
          } else {
            // El servidor confirma que no hay sesión activa -> limpiar caché
            setUsuarioActivo(null)
            try { removeCache('chefsy_admin_sesion_cache') } catch {}
          }
        }
      } catch {
        // Sin conectividad o timeout — mantener la sesión que se haya cargado de caché offline
      } finally {
        if (!cancelado) setEstaListoAuth(true)
      }
    }
    void restaurarSesion()
    const volver = (evento: PageTransitionEvent) => {
      if (evento.persisted && location.pathname === '/repartos') void restaurarSesion()
    }
    window.addEventListener('pageshow', volver)
    return () => {
      cancelado = true
      clearTimeout(limite)
      window.removeEventListener('pageshow', volver)
    }
  }, [])

  /**
   * Inicia sesión llamando al endpoint del servidor.
   * Retorna true si las credenciales son válidas, false en caso contrario.
   */
  const iniciarSesion = useCallback(async (usuario: string, clave: string): Promise<string | null> => {
    try {
      const res = await fetch('/api/auth/login', {
        method:      'POST',
        headers:     { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body:        JSON.stringify({ usuario, clave }),
      })

      if (!res.ok) return null

      const data = await res.json()
      if (data.ok && data.usuario) {
        const sesionData = {
          usuario: data.usuario,
          nombre:  data.nombre,
          rol:     data.rol,
        }
        setUsuarioActivo(sesionData)
        try { setCache('chefsy_admin_sesion_cache', sesionData) } catch {}
        return data.rol
      }

      return null
    } catch {
      return null
    }
  }, [])

  /**
   * Cierra la sesión del usuario llamando al endpoint del servidor,
   * que invalida la cookie HttpOnly.
   */
  const cerrarSesion = useCallback(async (): Promise<void> => {
    try {
      await fetch('/api/auth/logout', {
        method:      'POST',
        credentials: 'same-origin',
      })
    } catch {
      // Continuar aunque falle la llamada
    } finally {
      setUsuarioActivo(null)
      try { removeCache('chefsy_admin_sesion_cache') } catch {}
    }
  }, [])

  // Memorizado: sin esto el objeto de valor es nuevo en cada render y React
  // redibuja a todos los consumidores aunque el estado no haya cambiado.
  // Las dos funciones van en useCallback porque si fueran nuevas cada vez,
  // este useMemo no serviría de nada.
  const valor = useMemo(
    () => ({ usuarioActivo, estaListoAuth, iniciarSesion, cerrarSesion }),
    [usuarioActivo, estaListoAuth, iniciarSesion, cerrarSesion]
  )

  return (
    <ContextoAuth.Provider value={valor}>
      {children}
    </ContextoAuth.Provider>
  )
}

export function usarAuth(): ValorContextoAuth {
  const contexto = useContext(ContextoAuth)
  if (!contexto) {
    throw new Error('usarAuth debe usarse dentro de un ProveedorAuth')
  }
  return contexto
}
