'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { Gift } from 'lucide-react'
import estilos from './BotonChefsitos.module.css'

export default function BotonChefsitos() {
  const enlace = useRef<HTMLAnchorElement>(null)

  useEffect(() => {
    const boton = enlace.current
    const cabecera = boton?.closest('header')
    if (!boton || !cabecera) return

    const reducir = window.matchMedia('(prefers-reduced-motion: reduce)')
    let cuadro = 0
    let x = 0
    let y = 0

    const volver = () => {
      cancelAnimationFrame(cuadro)
      cuadro = 0
      boton.removeAttribute('data-cerca')
    }

    // Se mide el enlace fijo y se mueve sólo la cápsula interior.
    const mover = () => {
      cuadro = 0
      const r = boton.getBoundingClientRect()
      const dx = x - r.left - r.width / 2
      const dy = y - r.top - r.height / 2
      const distancia = Math.hypot(
        Math.max(0, Math.abs(dx) - r.width / 2),
        Math.max(0, Math.abs(dy) - r.height / 2)
      )
      if (distancia >= 48) return volver()
      const fuerza = 1 - distancia / 48
      const horizontal = Math.max(-1, Math.min(1, dx / (r.width / 2))) * fuerza
      const vertical = Math.max(-1, Math.min(1, dy / (r.height / 2))) * fuerza
      boton.style.setProperty('--x', String(horizontal))
      boton.style.setProperty('--y', String(vertical))
      boton.style.setProperty('--luz', (50 + horizontal * 48) + '%')
      boton.dataset.cerca = ''
    }

    const seguir = (evento: PointerEvent) => {
      if (!evento.isPrimary || reducir.matches) return
      x = evento.clientX
      y = evento.clientY
      if (!cuadro) cuadro = requestAnimationFrame(mover)
    }
    const soltar = (evento: PointerEvent) => {
      if (evento.pointerType !== 'mouse') volver()
    }

    cabecera.addEventListener('pointermove', seguir, { passive: true })
    cabecera.addEventListener('pointerdown', seguir, { passive: true })
    cabecera.addEventListener('pointerup', soltar)
    cabecera.addEventListener('pointerleave', volver)
    cabecera.addEventListener('pointercancel', volver)
    window.addEventListener('blur', volver)
    reducir.addEventListener('change', volver)
    return () => {
      volver()
      cabecera.removeEventListener('pointermove', seguir)
      cabecera.removeEventListener('pointerdown', seguir)
      cabecera.removeEventListener('pointerup', soltar)
      cabecera.removeEventListener('pointerleave', volver)
      cabecera.removeEventListener('pointercancel', volver)
      window.removeEventListener('blur', volver)
      reducir.removeEventListener('change', volver)
    }
  }, [])

  return (
    <Link href="/chefsitos" ref={enlace} className={estilos.enlace}>
      <span className={estilos.oro}>
        <Gift size={15} strokeWidth={2.4} aria-hidden="true" />
        Chefsitos
      </span>
    </Link>
  )
}
