'use client'

import { useState, useEffect, Suspense, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import LoginPage from './LoginPage'

interface ContextoAcceso {
  navegador: string
  sistema: string
  dispositivo: 'móvil' | 'tablet' | 'escritorio'
  idioma: string
  zonaHoraria: string
  pantalla: string
  ventana: string
  touch: boolean
  conexion?: string
  origen?: string
  ip?: string
}

function obtenerContextoAcceso(): ContextoAcceso {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return {
      navegador: 'Desconocido',
      sistema: 'Desconocido',
      dispositivo: 'escritorio',
      idioma: 'Desconocido',
      zonaHoraria: 'Desconocida',
      pantalla: 'Desconocida',
      ventana: 'Desconocida',
      touch: false,
    }
  }

  const ua = navigator.userAgent
  const plataforma = String((navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || '')
  const fuenteSistema = `${ua} ${plataforma}`.toLowerCase()
  const esMovil = /android|iphone|ipod|mobile/i.test(fuenteSistema)
  const esTablet = /ipad|tablet/i.test(fuenteSistema) || (esMovil && Math.min(window.screen.width, window.screen.height) >= 600)

  let navegador = 'Navegador desconocido'
  if (/edg\//i.test(ua)) navegador = 'Microsoft Edge'
  else if (/opr\//i.test(ua)) navegador = 'Opera'
  else if (/firefox\//i.test(ua)) navegador = 'Firefox'
  else if (/crios\//i.test(ua)) navegador = 'Chrome iOS'
  else if (/chrome\//i.test(ua)) navegador = 'Google Chrome'
  else if (/safari\//i.test(ua) && !/chrome|crios/i.test(ua)) navegador = 'Safari'

  let sistema = 'Sistema desconocido'
  if (/windows/i.test(fuenteSistema)) sistema = 'Windows'
  else if (/android/i.test(fuenteSistema)) sistema = 'Android'
  else if (/iphone|ipad|ipod/i.test(fuenteSistema)) sistema = 'iOS / iPadOS'
  else if (/mac os|macintosh/i.test(fuenteSistema)) sistema = 'macOS'
  else if (/linux/i.test(fuenteSistema)) sistema = 'Linux'

  const conexion = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType

  return {
    navegador,
    sistema,
    dispositivo: esTablet ? 'tablet' : esMovil ? 'móvil' : 'escritorio',
    idioma: navigator.language || 'Desconocido',
    zonaHoraria: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Desconocida',
    pantalla: `${window.screen.width}×${window.screen.height}`,
    ventana: `${window.innerWidth}×${window.innerHeight}`,
    touch: navigator.maxTouchPoints > 0,
    ...(conexion ? { conexion } : {}),
    origen: (() => {
      if (!document.referrer) return undefined
      try { return new URL(document.referrer).hostname } catch { return undefined }
    })(),
  }
}

function VerificadorLoginContenido() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [estado, setEstado] = useState<'esperando' | 'aprobado' | 'rechazado'>('esperando')
  const [clientId] = useState(() => Math.random().toString(36).substring(2, 15) + Date.now().toString(36))
  const [contextoAcceso, setContextoAcceso] = useState<ContextoAcceso>(() => obtenerContextoAcceso())
  const contextoAccesoRef = useRef(contextoAcceso)
  const canalRef = useRef<any>(null)
  
  const accesoSecreto = searchParams.get('acceso')

  useEffect(() => {
    // Si usó el link secreto o ya está aprobado o rechazado, no hacer nada
    if (accesoSecreto === 'coquisan' || estado === 'aprobado' || estado === 'rechazado') return

    const cargarIpObservada = async () => {
      try {
        const respuesta = await fetch('/api/auth/contexto', { cache: 'no-store' })
        if (!respuesta.ok) return
        const datos = await respuesta.json() as { ip?: string }
        if (datos.ip) {
          const actualizado = { ...contextoAccesoRef.current, ip: datos.ip }
          contextoAccesoRef.current = actualizado
          setContextoAcceso(actualizado)
        }
      } catch {
        // La identificación del dispositivo sigue funcionando aunque falle esta consulta.
      }
    }

    void cargarIpObservada()

    const channel = supabase.channel('canal_autorizaciones')
    canalRef.current = channel
    let interval: NodeJS.Timeout
    const enviarPeticion = () => {
      void channel.send({
        type: 'broadcast',
        event: 'peticion_acceso',
        payload: { clientId, timestamp: Date.now(), contexto: contextoAccesoRef.current },
      })
    }

    channel
      .on('broadcast', { event: `respuesta_${clientId}` }, (payload) => {
        if (payload.payload.estado === 'aprobado') {
          setEstado('aprobado')
        } else {
          setEstado('rechazado')
          window.location.href = 'https://chefsy.xyz'
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          enviarPeticion()
          interval = setInterval(enviarPeticion, 3000)
        }
      })

    return () => {
      if (interval) clearInterval(interval)
      if (canalRef.current === channel) canalRef.current = null
      supabase.removeChannel(channel)
    }
  }, [clientId, accesoSecreto, estado, router])

  // Si tiene el acceso secreto o el admin lo aprobó
  if (accesoSecreto === 'coquisan' || estado === 'aprobado') {
    return <LoginPage />
  }

  // Falso 404
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#0d0d0d] text-white p-4 font-sans">
      <h1 className="text-[10rem] font-bebas leading-none tracking-wider text-slate-800 select-none">404</h1>
      <p className="text-xl text-slate-500 font-medium mb-8 text-center uppercase tracking-widest select-none">
        Not Found
      </p>
      <button 
        onClick={() => window.location.href = 'https://chefsy.xyz'}
        className="px-6 py-3 border border-white/10 text-slate-400 hover:text-white hover:bg-white/5 rounded-2xl transition-all font-semibold tracking-wide text-sm"
      >
        VOLVER A LA TIENDA
      </button>
    </div>
  )
}

export default function VerificadorLogin() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-[#0d0d0d] text-white">
        <div className="w-8 h-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
      </div>
    }>
      <VerificadorLoginContenido />
    </Suspense>
  )
}
