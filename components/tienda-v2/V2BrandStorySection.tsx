'use client'

import React from 'react'
import Image from 'next/image'
import { BlobButton, PeelSticker } from './V2DecorPrimitives'

export default function V2BrandStorySection() {
  return (
    <section
      id="nosotros"
      aria-labelledby="v2-story-heading"
      className="scroll-mt-20 relative w-full py-14 sm:py-20 px-4 sm:px-8 bg-[#F3ECE0] overflow-x-clip"
    >
      <div className="max-w-[1360px] mx-auto text-center space-y-6 sm:space-y-8">
        <div className="space-y-3">
          <p className="inline-block -rotate-3 px-4 py-1 rounded-xl bg-[#0F513B] text-[#F3ECE0] border-2 border-white shadow-sm v2-font-modak text-lg sm:text-2xl tracking-wide">
            CLÁSICO DE CATAMARCA
          </p>

          <h2
            id="v2-story-heading"
            className="v2-font-memoirs uppercase text-[#0F513B] v2-stroke-display text-6xl sm:text-8xl lg:text-[7.5rem] leading-[0.84] max-w-5xl mx-auto"
          >
            JUGOSAS, CON MUCHO CHEDDAR
          </h2>

          <p className="text-base sm:text-lg font-medium text-[#131B17]/90 leading-relaxed max-w-[54ch] mx-auto pt-2">
            En Chefsy cada medallón se aplasta al momento sobre la plancha bien caliente. Blend propio de tapa de asado y roast beef, cheddar fundido, lomos gigantes y pizzas caseras directo desde Rivadavia 195.
          </p>
        </div>

        <div className="pt-2">
          <BlobButton href="#carta" variant="forest">
            PEDIR AHORA
          </BlobButton>
        </div>

        {/* Sticker peel-back a la izquierda + abanico de 3 fotos reales */}
        <div className="relative pt-8 sm:pt-12 pb-6">
          <div className="hidden lg:block absolute left-2 xl:left-8 -top-6 z-30 w-48">
            <PeelSticker
              src="/cadete-perro.png"
              alt="Cadete espacial de Chefsy repartiendo pedidos"
              width={240}
              height={240}
              rotateClass="-rotate-6"
              caption="DELIVERY EN VIVO"
            />
          </div>

          <div className="grid grid-cols-3 gap-3 sm:gap-5 max-w-4xl mx-auto items-end">
            <div className="-rotate-3 translate-y-2 rounded-[20px] sm:rounded-[28px] overflow-hidden border-4 border-white shadow-[0_14px_30px_rgba(19,27,23,0.18)] bg-white">
              <Image
                src="/historias/historia-1.jpg"
                alt="Doble smash burger Chefsy con cheddar y salsa especial"
                width={420}
                height={500}
                className="w-full aspect-[4/5] object-cover block"
              />
            </div>

            <div className="z-10 -translate-y-2 rounded-[20px] sm:rounded-[28px] overflow-hidden border-4 border-white shadow-[0_18px_36px_rgba(19,27,23,0.22)] bg-white">
              <Image
                src="/historias/historia-2.jpg"
                alt="Burger artesanal con panceta crocante y cheddar fundido"
                width={420}
                height={520}
                className="w-full aspect-[4/5] object-cover block"
              />
            </div>

            <div className="rotate-3 translate-y-2 rounded-[20px] sm:rounded-[28px] overflow-hidden border-4 border-white shadow-[0_14px_30px_rgba(19,27,23,0.18)] bg-white">
              <Image
                src="/historias/historia-4.jpg"
                alt="Pizza casera recién salida del horno en Chefsy"
                width={420}
                height={500}
                className="w-full aspect-[4/5] object-cover block"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
