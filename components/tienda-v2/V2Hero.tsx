'use client'

import React from 'react'
import Image from 'next/image'
import { ShoppingBag, Clock } from 'lucide-react'
import { BlobButton } from './V2DecorPrimitives'

interface V2HeroProps {
  turnoActivo: boolean | null
  esDomingoCerrado: boolean
  totalProductosCarrito: number
  onAbrirCarrito: () => void
}

export default function V2Hero({
  turnoActivo,
  esDomingoCerrado,
  totalProductosCarrito,
  onAbrirCarrito,
}: V2HeroProps) {
  const estaCerrado = turnoActivo === false || esDomingoCerrado

  return (
    <section
      id="inicio"
      aria-labelledby="v2-hero-heading"
      className="relative w-full min-h-[100svh] lg:h-[100svh] lg:min-h-[740px] lg:max-h-[900px] flex flex-col justify-between items-center pt-16 sm:pt-20 pb-24 md:pb-6 px-4 sm:px-8 overflow-x-clip bg-[#F3ECE0]"
    >
      {/* Monumental Display Headline + Cutout Burger + CHEFSY Wordmark */}
      <div className="relative w-full max-w-[1400px] mx-auto flex-1 flex flex-col items-center justify-center">
        <div className="relative w-full flex flex-col items-center">
          {/* Única etiqueta H1 visible de la página */}
          <h1
            id="v2-hero-heading"
            className="v2-font-memoirs uppercase text-center text-[#0F513B] v2-stroke-hero text-[24vw] sm:text-[22vw] lg:text-[21vw] leading-[0.8] tracking-tight select-none z-10"
          >
            LA SMASH
          </h1>

          {/* Sticker inclinado superior izquierdo */}
          <div
            aria-hidden="true"
            className="hidden sm:inline-flex items-center px-3.5 py-1.5 rounded-xl bg-[#FFB81C] text-[#131B17] border-[3px] border-white shadow-[0_6px_16px_rgba(19,27,23,0.18)] -rotate-6 absolute left-[5%] lg:left-[12%] top-[5%] z-30"
          >
            <span className="v2-font-modak text-lg md:text-2xl tracking-wide leading-none">
              BLEND PROPIO
            </span>
          </div>

          {/* Sticker inclinado derecho */}
          <div
            aria-hidden="true"
            className="hidden sm:inline-flex items-center px-3.5 py-1.5 rounded-xl bg-[#FFB81C] text-[#131B17] border-[3px] border-white shadow-[0_6px_16px_rgba(19,27,23,0.18)] rotate-6 absolute right-[4%] lg:right-[11%] top-[54%] z-30"
          >
            <span className="v2-font-modak text-lg md:text-2xl tracking-wide leading-none">
              MUCHO CHEDDAR
            </span>
          </div>

          {/* Burger protagonista superpuesta */}
          <div className="relative z-20 -mt-[12vw] lg:-mt-[11.5vw] w-[62vw] max-w-[290px] sm:w-[38vw] sm:max-w-[370px] lg:w-[27vw] lg:max-w-[390px]">
            <div className="v2-hero-burger-float">
              <Image
                src="/burger-loca.webp"
                alt="Smash burger artesanal de Chefsy con doble cheddar fundido"
                width={640}
                height={640}
                preload
                className="w-full h-auto object-contain drop-shadow-[0_24px_32px_rgba(19,27,23,0.28)] select-none"
              />
            </div>

            {/* Wordmark CHEFSY superpuesto abajo de la burger */}
            <p
              aria-hidden="true"
              className="v2-font-modak uppercase text-center text-[#E58E00] v2-stroke-wordmark text-[14vw] sm:text-[9.5vw] lg:text-[7vw] leading-[0.82] -mt-[16%] relative z-30 select-none"
            >
              CHEFSY
            </p>
          </div>
        </div>
      </div>

      {/* Pie del Hero: Copy izquierdo, CTA Orgánico central, Copy derecho */}
      <div className="relative z-30 w-full max-w-[1400px] mx-auto mt-2 sm:mt-4 grid grid-cols-1 md:grid-cols-3 items-end gap-4 sm:gap-6">
        <p className="text-sm sm:text-base font-semibold text-[#131B17] leading-snug max-w-[34ch] mx-auto md:mx-0 text-center md:text-left">
          Plancha bien caliente, blend propio de tapa de asado y roast beef, y doble cheddar fundido en pan de papa.
        </p>

        <div className="flex flex-col items-center gap-2.5">
          <BlobButton
            href="#carta"
            variant="forest"
            className="[&>span]:px-8 [&>span]:py-3.5 sm:[&>span]:px-10 sm:[&>span]:py-4"
          >
            VER LA CARTA
          </BlobButton>

          {totalProductosCarrito > 0 && (
            <button
              type="button"
              onClick={onAbrirCarrito}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-full bg-[#FFB81C] hover:bg-[#E58E00] text-[#131B17] font-bold text-sm border-2 border-white shadow-sm transition-colors cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" aria-hidden="true" />
              <span>Ver mi pedido ({totalProductosCarrito})</span>
            </button>
          )}

          {estaCerrado && (
            <p className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#FFFDF8] border-2 border-[#FFB81C] text-xs font-bold text-[#131B17]">
              <Clock className="w-3.5 h-3.5 text-[#E58E00]" aria-hidden="true" />
              <span>Local cerrado ahora · Podés mirar toda la carta</span>
            </p>
          )}
        </div>

        <p className="text-sm sm:text-base font-semibold text-[#131B17] leading-snug max-w-[34ch] mx-auto md:ml-auto md:mr-0 md:pr-20 text-center md:text-right">
          Rivadavia 195, Catamarca. Pedí con delivery rápido o retiro en local de lunes a sábado, de 20:30 a 01:00.
        </p>
      </div>
    </section>
  )
}
