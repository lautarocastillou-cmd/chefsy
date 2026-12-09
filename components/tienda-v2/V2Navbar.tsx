'use client'

import React, { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Menu, X, MapPin, MessageCircle } from 'lucide-react'
import { RollText } from './V2DecorPrimitives'

interface V2NavbarProps {
  turnoActivo: boolean | null
  esDomingoCerrado: boolean
  totalProductosCarrito: number
  onAbrirCarrito: () => void
}

const WHATSAPP_URL = 'https://wa.me/5493834225445'

const NAV_LINKS = [
  { label: 'INICIO', href: '#inicio', external: false },
  { label: 'LA CARTA', href: '#carta', external: false },
  { label: 'BLEND PROPIO', href: '#blend', external: false },
  { label: 'DELIVERY', href: '#delivery', external: false },
  { label: 'TIENDA CLÁSICA', href: '/', external: false, isRoute: true },
]

export default function V2Navbar({
  turnoActivo,
  esDomingoCerrado,
  totalProductosCarrito,
  onAbrirCarrito,
}: V2NavbarProps) {
  const [menuAbierto, setMenuAbierto] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const primerLinkRef = useRef<HTMLAnchorElement>(null)
  const estabaAbiertoRef = useRef(false)

  useEffect(() => {
    if (menuAbierto) {
      estabaAbiertoRef.current = true
      const id = window.setTimeout(() => {
        primerLinkRef.current?.focus()
      }, 40)
      return () => window.clearTimeout(id)
    }
    if (estabaAbiertoRef.current) {
      estabaAbiertoRef.current = false
      triggerRef.current?.focus()
    }
  }, [menuAbierto])

  useEffect(() => {
    if (!menuAbierto) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuAbierto(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [menuAbierto])

  const estaCerrado = turnoActivo === false || esDomingoCerrado

  return (
    <>
      {menuAbierto && (
        <div
          aria-hidden="true"
          onClick={() => setMenuAbierto(false)}
          className="fixed inset-0 z-40 bg-[#0F513B]/45 transition-opacity duration-200"
        />
      )}

      <header className="fixed top-0 left-0 right-0 z-50 pointer-events-none px-4 sm:px-8 py-3 sm:py-4">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-2">
          {/* Brand Wordmark */}
          <a
            href="#inicio"
            className="pointer-events-auto v2-font-modak text-3xl sm:text-4xl leading-none text-[#0F513B] v2-stroke-sm tracking-wide hover:scale-105 transition-transform"
          >
            CHEFSY
          </a>

          {/* Controls */}
          <nav
            aria-label="Navegación principal"
            className="pointer-events-auto flex items-center gap-2 sm:gap-3 relative"
          >
            {/* Estado del local */}
            <div
              className={`hidden md:inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-bold tracking-wide border-2 ${
                estaCerrado
                  ? 'bg-[#FFFDF8] text-[#131B17] border-[#FFB81C]'
                  : 'bg-[#FFFDF8] text-[#0F513B] border-[#0F513B]/20'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full ${
                  estaCerrado ? 'bg-[#E58E00]' : 'bg-[#146C4B]'
                }`}
              />
              <span>{estaCerrado ? 'Cerrado · Abre 20:30' : 'Abierto · Catamarca'}</span>
            </div>

            {/* Botón La Carta */}
            <a
              href="#carta"
              className="v2-roll-trigger inline-flex items-center justify-center min-h-[44px] px-4 sm:px-5 py-2 rounded-full bg-[#0F513B] hover:bg-[#146C4B] text-[#F3ECE0] v2-font-memoirs text-lg sm:text-xl tracking-wider uppercase border-2 border-white shadow-sm transition-colors"
            >
              <RollText text="LA CARTA" />
            </a>

            {/* Botón rápido carrito en mobile header cuando hay ítems */}
            {totalProductosCarrito > 0 && (
              <button
                type="button"
                onClick={onAbrirCarrito}
                aria-label={`Abrir carrito (${totalProductosCarrito} productos)`}
                className="sm:hidden inline-flex items-center justify-center min-h-[44px] px-3.5 py-2 rounded-full bg-[#FFB81C] text-[#131B17] v2-font-memoirs text-lg tracking-wide border-2 border-white shadow-sm cursor-pointer"
              >
                PEDIDO ({totalProductosCarrito})
              </button>
            )}

            {/* Botón Menú Popover */}
            <button
              ref={triggerRef}
              type="button"
              onClick={() => setMenuAbierto((prev) => !prev)}
              aria-expanded={menuAbierto}
              aria-controls="v2-nav-popover"
              aria-label={menuAbierto ? 'Cerrar menú de navegación' : 'Abrir menú de navegación'}
              className={`v2-roll-trigger inline-flex items-center gap-2 min-h-[44px] px-4 sm:px-5 py-2 rounded-full v2-font-memoirs text-lg sm:text-xl tracking-wider uppercase border-2 transition-colors cursor-pointer ${
                menuAbierto
                  ? 'bg-[#0F513B] text-[#F3ECE0] border-white'
                  : 'bg-[#FFFDF8] text-[#131B17] border-[#131B17]/20 hover:border-[#0F513B]'
              }`}
            >
              <RollText text={menuAbierto ? 'CERRAR' : 'MENÚ'} />
              {menuAbierto ? (
                <X className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <Menu className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
            </button>

            {/* Popover Flotante Verde Botella (estilo CRAV) */}
            {menuAbierto && (
              <div
                id="v2-nav-popover"
                role="dialog"
                aria-modal="true"
                aria-label="Menú de secciones Chefsy"
                data-v2-surface="dark"
                className="absolute right-0 top-[calc(100%+10px)] w-[min(90vw,310px)] rounded-[24px] bg-[#0F513B] text-[#F3ECE0] p-6 border-2 border-white shadow-[0_20px_50px_rgba(9,53,38,0.45)] z-50"
              >
                <ul className="space-y-1.5">
                  {NAV_LINKS.map((item, idx) => (
                    <li key={item.label}>
                      {item.isRoute ? (
                        <Link
                          href={item.href}
                          onClick={() => setMenuAbierto(false)}
                          className="block py-1.5 v2-font-modak text-2xl sm:text-[26px] leading-tight text-[#F3ECE0] hover:text-[#FFB81C] transition-colors"
                        >
                          {item.label}
                        </Link>
                      ) : (
                        <a
                          ref={idx === 0 ? primerLinkRef : undefined}
                          href={item.href}
                          onClick={() => setMenuAbierto(false)}
                          className="block py-1.5 v2-font-modak text-2xl sm:text-[26px] leading-tight text-[#F3ECE0] hover:text-[#FFB81C] transition-colors"
                        >
                          {item.label}
                        </a>
                      )}
                    </li>
                  ))}
                  <li>
                    <a
                      href={WHATSAPP_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setMenuAbierto(false)}
                      className="inline-flex items-center gap-2 py-1.5 v2-font-modak text-2xl sm:text-[26px] leading-tight text-[#FFB81C] hover:text-white transition-colors"
                    >
                      <span>WHATSAPP</span>
                      <MessageCircle className="w-5 h-5" aria-hidden="true" />
                    </a>
                  </li>
                </ul>

                <div className="mt-4 pt-4 border-t border-white/20 text-xs text-[#F3ECE0]/90 space-y-1">
                  <p className="inline-flex items-center gap-1.5 font-semibold tracking-wide uppercase">
                    <MapPin className="w-3.5 h-3.5 text-[#FFB81C] shrink-0" aria-hidden="true" />
                    <span>Rivadavia 195 — Catamarca</span>
                  </p>
                  <p className="text-[#F3ECE0]/75">Lun a Sáb · 20:30 a 01:00 hs</p>
                </div>
              </div>
            )}
          </nav>
        </div>
      </header>
    </>
  )
}
