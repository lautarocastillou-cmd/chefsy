'use client'

import React from 'react'
import Image from 'next/image'

const CAPAS = [
  {
    titulo: 'PAN DE PAPA',
    detalle: 'Tostado en manteca para sostener cada gota',
    img: '/historias/historia-1.jpg',
    rotacion: '-rotate-3',
    isPhoto: true,
    imgBg: 'bg-white',
  },
  {
    titulo: 'BLEND SMASH',
    detalle: 'Tapa de asado y roast beef con borde crocante',
    img: '/burger-hero.png',
    rotacion: 'rotate-2',
    isPhoto: true,
    imgBg: 'bg-white p-1',
  },
  {
    titulo: 'DOBLE CHEDDAR',
    detalle: 'Fundido directo en la plancha bien caliente',
    img: '/burger-loca.webp',
    rotacion: '-rotate-2',
    isPhoto: false,
    imgBg: 'bg-[#F3ECE0] p-2',
  },
  {
    titulo: 'PAPAS & SALSAS',
    detalle: 'Crujientes, doradas y aderezo especial de la casa',
    img: '/papas-icon.png',
    rotacion: 'rotate-3',
    isPhoto: false,
    imgBg: 'bg-[#F3ECE0] p-2',
  },
]

export default function V2LayersSection() {
  return (
    <section
      id="capas"
      aria-labelledby="v2-layers-heading"
      className="scroll-mt-20 relative w-full py-16 sm:py-24 px-4 sm:px-8 bg-[#F3ECE0] overflow-x-clip"
    >
      <div className="max-w-[1360px] mx-auto text-center">
        <span className="inline-block -rotate-3 px-4 py-1 rounded-xl bg-[#0F513B] text-[#F3ECE0] border-2 border-white shadow-sm v2-font-modak text-lg sm:text-2xl tracking-wide mb-3">
          PURO SABOR
        </span>

        <h2
          id="v2-layers-heading"
          className="v2-font-memoirs uppercase text-[#0F513B] v2-stroke-display text-6xl sm:text-8xl lg:text-[7.8rem] leading-[0.86] max-w-4xl mx-auto"
        >
          CADA CAPA HECHA EN EL MOMENTO
        </h2>

        <div className="mt-10 sm:mt-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6">
          {CAPAS.map((capa) => (
            <div
              key={capa.titulo}
              className={`rounded-[26px] bg-white border-2 border-[#0F513B]/15 p-5 shadow-[0_12px_28px_rgba(19,27,23,0.08)] flex flex-col items-center text-center transition-transform duration-300 hover:rotate-0 hover:-translate-y-1 ${capa.rotacion}`}
            >
              <div
                className={`w-28 h-28 rounded-2xl border-2 border-[#0F513B]/10 flex items-center justify-center overflow-hidden mb-4 ${capa.imgBg}`}
              >
                <Image
                  src={capa.img}
                  alt={capa.titulo}
                  width={120}
                  height={120}
                  className={`w-full h-full ${
                    capa.isPhoto && capa.titulo === 'PAN DE PAPA'
                      ? 'object-cover'
                      : 'object-contain'
                  }`}
                />
              </div>
              <h3 className="v2-font-memoirs text-3xl text-[#0F513B] leading-none">
                {capa.titulo}
              </h3>
              <p className="text-sm text-[#131B17]/80 mt-2 leading-snug">
                {capa.detalle}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
