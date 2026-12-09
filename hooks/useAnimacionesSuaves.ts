'use client'

import { useEffect, useState } from 'react'

interface NavigatorModesto extends Navigator {
  deviceMemory?: number
  connection?: { saveData?: boolean }
}

/**
 * Dispositivo modesto: movimiento reducido del sistema, ahorro de datos
 * del navegador, pocos núcleos o poca RAM reportada. En esos casos las
 * animaciones decorativas de toasts se deshabilitan por completo.
 */
export function detectarDispositivoModesto(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true
    const nav = window.navigator as NavigatorModesto
    if (nav.connection?.saveData) return true
    const nucleos = nav.hardwareConcurrency ?? 0
    if (nucleos > 0 && nucleos <= 4) return true
    if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2) return true
  } catch {
    return false
  }
  return false
}

/** true solo si el dispositivo puede lucir animaciones decorativas. */
export function useAnimacionesSuaves(): boolean {
  const [suaves, setSuaves] = useState(false)

  useEffect(() => {
    setSuaves(!detectarDispositivoModesto())
  }, [])

  return suaves
}
