'use client'

import React from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { MapPin, MessageCircle, Instagram } from 'lucide-react'
import { WavyDivider, BlobButton, PeelSticker, RollText } from './V2DecorPrimitives'

interface V2CtaAndFooterProps {
  totalProductosCarrito: number
  onAbrirCarrito: () => void
}

const MAPS_URL = 'https://maps.app.goo.gl/TRGjNnbVmeAABR3t8'
const WHATSAPP_URL = 'https://wa.me/5493834225445'
const INSTAGRAM_URL = 'https://instagram.com/chefsy_fastfood_'

export default function V2CtaAndFooter({
  totalProductosCarrito,
  onAbrirCarrito,
}: V2CtaAndFooterProps) {
  return (
    <>
      {/* Split CTA Section */}
      <section
        id="pedir"
        aria-labelledby="v2-cta-heading"
        className="scroll-mt-20 relative w-full bg-[#F3ECE0] overflow-x-clip"
      >
        <WavyDivider fill="#FFB81C" position="top" />

        <div className="max-w-[1360px] mx-auto px-4 sm:px-8 pt-10 pb-16 sm:pb-24 relative">
          <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-8 lg:gap-10">
            {/* Texto + Blob CTA */}
            <div className="lg:col-span-6 space-y-5 text-center lg:text-left">
              <span className="inline-block -rotate-2 px-4 py-1 rounded-xl bg-[#FFB81C] text-[#131B17] border-2 border-white shadow-sm v2-font-modak text-lg sm:text-xl tracking-wide">
                HOY SE COME
              </span>

              <h2
                id="v2-cta-heading"
                className="v2-font-memoirs uppercase text-[#0F513B] v2-stroke-display text-6xl sm:text-8xl lg:text-[6.8rem] leading-[0.86]"
              >
                PEDÍ HOY EN CHEFSY
              </h2>

              <p className="text-base sm:text-lg font-medium text-[#131B17]/90 max-w-[42ch] mx-auto lg:mx-0 leading-relaxed">
                Hechas en el momento con nuestro blend propio, cheddar fundido y papas crujientes. Retirá por Rivadavia 195 o recibí con envío rápido.
              </p>

              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-4 pt-2">
                {totalProductosCarrito > 0 ? (
                  <BlobButton onClick={onAbrirCarrito} variant="forest">
                    CONFIRMAR PEDIDO
                  </BlobButton>
                ) : (
                  <BlobButton href="#carta" variant="forest">
                    ARMAR MI PEDIDO
                  </BlobButton>
                )}

                <a
                  href={WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 min-h-[48px] px-5 py-3 rounded-full bg-white hover:bg-[#0F513B] text-[#0F513B] hover:text-[#F3ECE0] border-2 border-[#0F513B]/25 font-bold text-sm transition-colors"
                >
                  <MessageCircle className="w-4 h-4" aria-hidden="true" />
                  <span>Escribir por WhatsApp</span>
                </a>
              </div>
            </div>

            {/* Tarjeta de Ubicación Real + Sticker superpuesto */}
            <div className="lg:col-span-6 relative">
              <div className="hidden sm:block absolute -left-10 -top-10 z-20 w-36 lg:w-40">
                <PeelSticker
                  src="/burger-loca.webp"
                  alt="Sticker smash burger de Chefsy"
                  width={220}
                  height={220}
                  rotateClass="-rotate-12"
                />
              </div>

              <a
                href={MAPS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="group block rounded-[28px] overflow-hidden bg-white border-4 border-white shadow-[0_20px_44px_rgba(19,27,23,0.16)]"
              >
                <div className="relative overflow-hidden">
                  <Image
                    src="/ubicacion-chefsy.png"
                    alt="Mapa de ubicación de Chefsy en Rivadavia 195, San Fernando del Valle de Catamarca"
                    width={720}
                    height={520}
                    className="w-full h-64 sm:h-80 object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="p-4 sm:p-5 flex items-center justify-between gap-3 bg-white">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MapPin className="w-5 h-5 text-[#0F513B] shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="v2-font-memoirs text-2xl text-[#0F513B] leading-none truncate">
                        RIVADAVIA 195 (ANTES DE ALMAGRO)
                      </p>
                      <p className="text-xs font-medium text-[#131B17]/75 mt-0.5">
                        San Fernando del Valle de Catamarca · Abrir en Google Maps
                      </p>
                    </div>
                  </div>
                </div>
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Monumental Footer */}
      <footer className="relative w-full bg-[#F3ECE0] pt-8 pb-6 px-4 sm:px-8 overflow-hidden border-t-2 border-[#0F513B]/15">
        <div className="max-w-[1400px] mx-auto">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5">
            <nav aria-label="Enlaces del pie de página" className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <a
                href="#inicio"
                className="v2-roll-trigger v2-font-memoirs text-xl text-[#131B17] hover:text-[#0F513B]"
              >
                <RollText text="INICIO" />
              </a>
              <a
                href="#carta"
                className="v2-roll-trigger v2-font-memoirs text-xl text-[#131B17] hover:text-[#0F513B]"
              >
                <RollText text="LA CARTA" />
              </a>
              <a
                href="#blend"
                className="v2-roll-trigger v2-font-memoirs text-xl text-[#131B17] hover:text-[#0F513B]"
              >
                <RollText text="BLEND PROPIO" />
              </a>
              <a
                href="#delivery"
                className="v2-roll-trigger v2-font-memoirs text-xl text-[#131B17] hover:text-[#0F513B]"
              >
                <RollText text="DELIVERY" />
              </a>
              <Link
                href="/"
                className="v2-roll-trigger v2-font-memoirs text-xl text-[#131B17] hover:text-[#0F513B]"
              >
                <RollText text="TIENDA CLÁSICA" />
              </Link>
              <Link
                href="/privacidad"
                className="v2-roll-trigger v2-font-memoirs text-xl text-[#131B17]/80 hover:text-[#0F513B]"
              >
                <RollText text="PRIVACIDAD" />
              </Link>
              <Link
                href="/terminos"
                className="v2-roll-trigger v2-font-memoirs text-xl text-[#131B17]/80 hover:text-[#0F513B]"
              >
                <RollText text="TÉRMINOS" />
              </Link>
            </nav>

            <p className="v2-font-memoirs text-lg text-[#131B17]/80 uppercase">
              © 2026 CHEFSY CATAMARCA — TODOS LOS DERECHOS RESERVADOS
            </p>
          </div>

          <div className="border-t border-[#131B17]/15 pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm font-semibold text-[#131B17]/75">
            <p className="uppercase tracking-wide">
              SMASH BURGERS · LOMOS GIGANTES · PIZZAS · LUN A SÁB 20:30 A 01:00 HS
            </p>
            <div className="flex items-center gap-4">
              <a
                href={INSTAGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[#0F513B] hover:underline"
              >
                <Instagram className="w-4 h-4" aria-hidden="true" />
                <span>@chefsy_fastfood_</span>
              </a>
              <a
                href={WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-[#0F513B] hover:underline"
              >
                <MessageCircle className="w-4 h-4" aria-hidden="true" />
                <span>WhatsApp</span>
              </a>
            </div>
          </div>

          {/* Wordmark Colosal estilo CRAV */}
          <div className="relative mt-8 sm:mt-12 select-none" aria-hidden="true">
            <p className="v2-font-modak uppercase text-center text-[#0F513B] v2-stroke-hero text-[22vw] leading-[0.76] tracking-tight">
              CHEFSY
            </p>
          </div>
        </div>
      </footer>
    </>
  )
}
