'use client'

import React, { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { Pause, Play } from 'lucide-react'
import { useReducedMotion } from 'framer-motion'
import {
  WavyDivider,
  CartoonStickerFries,
  CartoonStickerBurger,
  CartoonHands,
} from './V2DecorPrimitives'

export default function V2ShowcaseAndVideo() {
  const shouldReduceMotion = useReducedMotion()
  const videoRef = useRef<HTMLVideoElement>(null)
  const [pausado, setPausado] = useState(Boolean(shouldReduceMotion))

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    if (shouldReduceMotion) {
      video.pause()
      return
    }
    if (!pausado) {
      video.play().catch(() => {
        // Autoplay bloqueado por política del navegador
      })
    } else {
      video.pause()
    }
  }, [shouldReduceMotion, pausado])

  const toggleVideo = () => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      video.play().catch(() => {})
      setPausado(false)
    } else {
      video.pause()
      setPausado(true)
    }
  }

  return (
    <>
      {/* Bloque Verde Botella Monumental */}
      <section
        id="blend"
        aria-labelledby="v2-showcase-heading"
        data-v2-surface="dark"
        className="scroll-mt-20 relative w-full bg-[#0F513B] text-[#F3ECE0] overflow-hidden"
      >
        <WavyDivider fill="#F3ECE0" position="top" />

        <div className="relative max-w-[1400px] mx-auto px-4 sm:px-8 pt-6 sm:pt-10 pb-24 sm:pb-32 flex flex-col items-center">
          {/* Stickers laterales estilo cartoon */}
          <CartoonStickerFries className="hidden md:block absolute left-6 lg:left-14 top-14 w-36 lg:w-44 drop-shadow-xl" />
          <CartoonStickerBurger className="hidden md:block absolute right-6 lg:right-14 top-32 w-40 lg:w-48 drop-shadow-xl" />

          {/* Stamp superior */}
          <span className="inline-block -rotate-2 px-4 py-1.5 rounded-xl bg-[#FFB81C] text-[#131B17] border-2 border-white shadow-md v2-font-modak text-lg sm:text-xl tracking-wide mb-3">
            EXPERIENCIA CHEFSY
          </span>

          <h2
            id="v2-showcase-heading"
            className="v2-font-memoirs uppercase text-center text-[#F3ECE0] text-6xl sm:text-8xl lg:text-[7.5rem] leading-[0.86] max-w-4xl"
          >
            COMIDA QUE SE SIENTE REAL
          </h2>

          {/* Composición central: Burger + Manos cartoon + specs reales */}
          <div className="relative w-full mt-10 sm:mt-14 grid grid-cols-1 lg:grid-cols-[1fr_minmax(300px,540px)_1fr] items-end gap-8">
            {/* Spec izquierda */}
            <div className="order-2 lg:order-1 text-center lg:text-left space-y-1.5 pb-4">
              <p className="v2-font-memoirs text-3xl sm:text-4xl text-[#FFB81C] leading-none">
                TAPA DE ASADO
              </p>
              <p className="v2-font-memoirs text-3xl sm:text-4xl text-[#F3ECE0] leading-none">
                + ROAST BEEF
              </p>
              <p className="v2-font-memoirs text-3xl sm:text-4xl text-[#F3ECE0] leading-none">
                SMASH AL MOMENTO
              </p>
            </div>

            {/* Burger central sostenida por manos cartoon */}
            <div className="order-1 lg:order-2 relative mx-auto w-[280px] sm:w-[400px] lg:w-[460px] flex items-center justify-center">
              <CartoonHands
                side="left"
                className="w-24 sm:w-32 lg:w-36 absolute -left-8 sm:-left-12 top-1/2 -translate-y-1/2 z-20 pointer-events-none"
              />

              <div className="relative z-10 w-64 h-64 sm:w-80 sm:h-80 lg:w-96 lg:h-96 rounded-full bg-white p-3 border-[6px] border-[#FFB81C] shadow-[0_24px_50px_rgba(9,53,38,0.6)] flex items-center justify-center overflow-hidden">
                <Image
                  src="/burger-hero.png"
                  alt="Doble smash burger con cheddar fundido de Chefsy"
                  width={520}
                  height={520}
                  className="w-full h-full object-contain"
                />
              </div>

              <CartoonHands
                side="right"
                className="w-24 sm:w-32 lg:w-36 absolute -right-8 sm:-right-12 top-1/2 -translate-y-1/2 z-20 pointer-events-none"
              />

              <span
                aria-hidden="true"
                className="absolute -bottom-3 right-4 sm:right-8 z-30 rotate-6 px-4 py-1.5 rounded-xl bg-[#FFB81C] text-[#131B17] border-2 border-white shadow-lg v2-font-modak text-lg sm:text-xl"
              >
                MUCHO CHEDDAR
              </span>
            </div>

            {/* Spec derecha */}
            <div className="order-3 text-center lg:text-right lg:pr-14 space-y-1.5 pb-4">
              <p className="v2-font-memoirs text-3xl sm:text-4xl text-[#FFB81C] leading-none">
                PAN DE PAPA
              </p>
              <p className="v2-font-memoirs text-3xl sm:text-4xl text-[#F3ECE0] leading-none">
                CHEDDAR FUNDIDO
              </p>
              <p className="v2-font-memoirs text-3xl sm:text-4xl text-[#F3ECE0] leading-none">
                4.9★ EN GOOGLE
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Interludio Full-Bleed de Video Real en Plancha */}
      <section
        aria-label="Video de la cocina Chefsy en vivo"
        data-v2-surface="dark"
        className="relative w-full h-[54vh] sm:h-[74vh] lg:h-[85vh] bg-[#093526] overflow-hidden"
      >
        <div className="absolute top-0 left-0 right-0 z-20 pointer-events-none">
          <WavyDivider fill="#0F513B" position="top" />
        </div>

        <video
          ref={videoRef}
          src="/videos/video_chefsy_cheddar_plancha.mp4"
          poster="/historias/historia-1.jpg"
          muted
          loop
          playsInline
          autoPlay={!shouldReduceMotion}
          preload="metadata"
          className="w-full h-full object-cover"
        />

        {/* Scrim sutil para que el botón de control siempre sea legible */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#093526]/45 via-transparent to-[#093526]/20 pointer-events-none"
        />

        <button
          type="button"
          onClick={toggleVideo}
          aria-label={pausado ? 'Reproducir video de plancha' : 'Pausar video de plancha'}
          className="absolute right-4 sm:right-8 bottom-16 sm:bottom-24 z-30 inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-full bg-[#0F513B] hover:bg-[#146C4B] text-[#F3ECE0] border-2 border-white shadow-lg text-xs sm:text-sm font-bold cursor-pointer"
        >
          {pausado ? (
            <>
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              <span>Reproducir</span>
            </>
          ) : (
            <>
              <Pause className="w-4 h-4" aria-hidden="true" />
              <span>Pausar video</span>
            </>
          )}
        </button>

        <div className="absolute bottom-0 left-0 right-0 z-20 pointer-events-none">
          <WavyDivider fill="#F3ECE0" position="bottom" />
        </div>
      </section>
    </>
  )
}
