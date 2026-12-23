'use client'

import { useEffect, useRef, useState } from 'react'

type Estado = 'apagado' | 'buscando' | 'enviando' | 'activo' | 'esperando' | 'error'
type Muestra = { lat: number; lng: number; speed: number | null; heading: number | null; accuracy: number }
const api = '/api/admin/cadetes'

async function transmitir(usuario: string, punto?: Muestra, iniciar = false) {
  const abortar = new AbortController()
  const plazo = setTimeout(() => abortar.abort(), 12000)
  try {
    const res = await fetch(api, {
      method: 'POST', redirect: 'error', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario, gps_activo: !!punto, iniciar, ...punto }),
      signal: abortar.signal, keepalive: !punto,
    })
    if (res.status === 401 || res.status === 403) return 'sesion'
    if (res.status === 409) return 'apagado'
    if (!res.ok) throw Error()
    const datos = await res.json()
    if (datos.ok !== true) throw Error()
    return Math.min(45000, Math.max(2000, Number(datos.intervaloMs) || 5000))
  } finally {
    clearTimeout(plazo)
  }
}

export function useGpsReparto(usuario: string, enCamino: boolean) {
  const [estado, cambiar] = useState<Estado>('apagado')
  const [aviso, informar] = useState('')
  const [precision, medir] = useState(0)
  const [pantalla, mantener] = useState(false)
  const [cerrando, cerrar] = useState(false)
  const iniciar = useRef<() => void>(() => {})
  const detener = useRef<() => Promise<boolean>>(async () => true)
  const viaje = useRef(enCamino)
  const actualizar = useRef<() => void>(() => {})
  useEffect(() => {
    viaje.current = enCamino
    actualizar.current()
  }, [enCamino])

  useEffect(() => {
    const clave = 'chefsy:gps:web:' + usuario
    let vivo = true
    let encendido = false
    let manual = false
    let watcher: number | undefined
    let bloqueo: WakeLockSentinel | undefined
    let solicitando = false
    let ultimoIntentoPantalla = 0
    let pendiente: Promise<void> | undefined
    let ultimo = 0
    let marcaConfirmada = -Infinity
    let intervalo = 5000
    let fallos = 0
    let reintento = 0
    let lectura = 0
    let generacion = 0
    let reloj: ReturnType<typeof setInterval> | undefined
    let posicion: GeolocationPosition | undefined
    let leyendo = false

    function recordar(guardar: boolean) {
      try {
        if (guardar) sessionStorage.setItem(clave, String(Date.now()))
        else sessionStorage.removeItem(clave)
      } catch {}
    }

    async function despertar() {
      if (!encendido || document.hidden || bloqueo || solicitando || !navigator.wakeLock) return
      ultimoIntentoPantalla = Date.now()
      solicitando = true
      try {
        const lock = await navigator.wakeLock.request('screen')
        if (!encendido || document.hidden) { await lock.release(); return }
        bloqueo = lock
        mantener(true)
        lock.addEventListener('release', () => {
          if (bloqueo === lock) { bloqueo = undefined; mantener(false) }
        }, { once: true })
      } catch { /* Safari puede rechazarlo en modo de bajo consumo. */ }
      finally { solicitando = false }
    }

    function pausar() {
      generacion++
      if (watcher !== undefined) navigator.geolocation.clearWatch(watcher)
      watcher = undefined
      clearInterval(reloj)
      posicion = undefined
      leyendo = false
      void bloqueo?.release().catch(() => {})
      bloqueo = undefined
      if (vivo) mantener(false)
    }

    function finalizar(mensaje: string) {
      encendido = false
      pausar()
      recordar(false)
      if (vivo) {
        cambiar(mensaje ? 'error' : 'apagado')
        informar(mensaje)
      }
    }

    async function apagar() {
      finalizar('')
      cerrar(true)
      await pendiente
      try {
        const resultado = await transmitir(usuario)
        if (resultado === 'sesion') { location.reload(); return false }
        return true
      } catch {
        if (vivo) finalizar('El GPS local está apagado. Sin confirmación de Chefsy, podés figurar disponible hasta 30 minutos. Avisale al local.')
        return false
      } finally {
        if (vivo) cerrar(false)
      }
    }
    detener.current = apagar

    function enviar() {
      if (!encendido || navigator.onLine === false || document.hidden || pendiente || !posicion || Date.now() < reintento) return
      const ahora = Date.now()
      const marca = posicion.timestamp
      if (marca <= marcaConfirmada || ahora - marca > 15000 || ahora - ultimo < intervalo) return
      const { latitude: lat, longitude: lng, accuracy, speed, heading } = posicion.coords
      if (!ultimo) cambiar('enviando')
      const version = generacion
      pendiente = transmitir(usuario, { lat, lng, accuracy, speed, heading }, manual)
        .then(resultado => {
          if (!encendido) return
          if (resultado === 'sesion') { finalizar('Sesión vencida.'); location.reload(); return }
          if (resultado === 'apagado') { finalizar('El turno se cerró en Chefsy. Activá el GPS para volver a empezar.'); return }
          manual = false
          recordar(true)
          fallos = reintento = 0
          if (version !== generacion) return
          intervalo = viaje.current && resultado === 45000 ? 5000 : resultado
          ultimo = ahora
          marcaConfirmada = marca
          medir(Math.round(accuracy))
          informar('')
          cambiar('activo')
        })
        .catch(() => {
          if (!encendido || version !== generacion) return
          reintento = Date.now() + Math.min(30000, 3000 * 2 ** fallos++)
          cambiar('esperando')
          informar('Chefsy no confirmó la ubicación. Reintentando automáticamente.')
        })
        .finally(() => { pendiente = undefined })
    }

    function observar() {
      pausar()
      if (!encendido || document.hidden) return
      const version = generacion
      ultimo = reintento = lectura = 0
      marcaConfirmada = -Infinity
      cambiar('buscando')
      informar('')
      void despertar()
      const opciones = { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 }
      function recibir(p: GeolocationPosition) {
        if (version !== generacion || (posicion && p.timestamp < posicion.timestamp)) return
        posicion = p
        enviar()
      }
      function error(e: GeolocationPositionError) {
        if (version !== generacion) return
        if (e.code === 1) {
          finalizar('Permití la ubicación precisa para este sitio en Safari y volvé a activar el GPS.')
        } else if (!posicion || Date.now() - posicion.timestamp > 15000) {
          cambiar('esperando')
          informar('Sin señal GPS reciente. Acercate al exterior. Seguimos buscando.')
        }
      }
      watcher = navigator.geolocation.watchPosition(recibir, error, opciones)
      lectura = Date.now()
      reloj = setInterval(() => {
        if (document.hidden) return
        const ahora = Date.now()
        if (!bloqueo && ahora - ultimoIntentoPantalla >= 60000) void despertar()
        if (ahora - ultimo < intervalo || ahora < reintento) return
        if (posicion && posicion.timestamp > marcaConfirmada && ahora - posicion.timestamp <= 15000) { enviar(); return }
        // Sin movimiento Safari puede dejar de notificar al observador.
        if (leyendo || ahora - lectura < 12000) return
        lectura = ahora
        leyendo = true
        cambiar('buscando')
        navigator.geolocation.getCurrentPosition(
          p => { if (version === generacion) leyendo = false; recibir(p) },
          e => { if (version === generacion) leyendo = false; error(e) }, opciones)
      }, 1000)
    }

    function comenzar(explicito: boolean) {
      if (!vivo || encendido) return
      if (!window.isSecureContext || !navigator.geolocation) {
        finalizar('Abrí el enlace HTTPS en Safari para usar la ubicación.')
        return
      }
      encendido = true
      manual = explicito
      if (navigator.onLine === false) sinRed()
      else observar()
    }
    iniciar.current = () => comenzar(true)
    actualizar.current = () => {
      if (encendido && viaje.current) { ultimo = 0; enviar() }
    }
    function sinRed() {
      if (!encendido) return
      pausar()
      cambiar('esperando')
      informar('Sin internet. Al recuperar la conexi\u00f3n vamos a enviar una ubicaci\u00f3n nueva.')
    }
    const volver = () => { if (encendido && !document.hidden) observar() }
    const visibilidad = () => document.hidden ? pausar() : volver()
    const restaurar = (e: PageTransitionEvent) => { if (e.persisted) volver() }
    document.addEventListener('visibilitychange', visibilidad)
    window.addEventListener('pageshow', restaurar)
    window.addEventListener('online', volver)
    window.addEventListener('offline', sinRed)
    try {
      if (Date.now() - Number(sessionStorage.getItem(clave)) < 30 * 60000) comenzar(false)
    } catch {}
    return () => {
      vivo = encendido = false
      pausar()
      document.removeEventListener('visibilitychange', visibilidad)
      window.removeEventListener('pageshow', restaurar)
      window.removeEventListener('online', volver)
      window.removeEventListener('offline', sinRed)
    }
  }, [usuario])

  return { estado, aviso, precision, pantalla, cerrando,
    encendido: estado !== 'apagado' && estado !== 'error',
    activar: () => iniciar.current(), apagar: () => detener.current() }
}
