'use client'

import React from 'react'
import Image from 'next/image'
import { WavyDivider } from './V2DecorPrimitives'

const PARADAS = [
  {
    zona: 'RIVADAVIA 195',
    nota: 'Retiro en local sin espera y cocina a la vista.',
    img: '/ubicacion-chefsy.png',
    desktopPos: 'lg:ml-auto lg:mr-[8%]',
    rotacion: 'lg:-rotate-2',
  },
  {
    zona: 'CENTRO SFVC',
    nota: 'Llega humeante en minutos hasta tu puerta.',
    img: '/historias/historia-1.jpg',
    desktopPos: 'lg:ml-[18%] lg:mr-auto',
    rotacion: 'lg:rotate-2',
  },
  {
    zona: 'VILLA CUBAS',
    nota: 'Cheddar recién salido de la plancha bien caliente.',
    img: '/historias/historia-2.jpg',
    desktopPos: 'lg:ml-auto lg:mr-[16%]',
    rotacion: 'lg:-rotate-2',
  },
  {
    zona: 'LA CHACARITA',
    nota: 'Seguís al cadete en tiempo real desde tu celular.',
    img: '/historias/historia-3.jpg',
    desktopPos: 'lg:ml-[12%] lg:mr-auto',
    rotacion: 'lg:rotate-2',
  },
  {
    zona: 'VALLE VIEJO',
    nota: 'Cubrimos todo Catamarca con envío calculado exacto.',
    img: '/historias/historia-4.jpg',
    desktopPos: 'lg:ml-auto lg:mr-[12%]',
    rotacion: 'lg:-rotate-1',
  },
]

export default function V2DeliveryMapSection() {
  return (
    <section
      id="delivery"
      aria-labelledby="v2-delivery-heading"
      className="scroll-mt-20 relative w-full bg-[#FFB81C] text-[#131B17] overflow-hidden"
    >
      <WavyDivider fill="#F3ECE0" position="top" />

      <div className="relative max-w-[1360px] mx-auto px-4 sm:px-8 pt-6 pb-20 sm:pb-28">
        <div className="max-w-4xl space-y-3">
          <span className="inline-block -rotate-2 px-4 py-1.5 rounded-xl bg-[#0F513B] text-[#F3ECE0] border-2 border-white shadow-sm v2-font-modak text-lg sm:text-xl tracking-wide">
            DELIVERY PROPIO
          </span>

          <h2
            id="v2-delivery-heading"
            className="v2-font-memoirs uppercase text-white v2-stroke-green-sm text-6xl sm:text-8xl lg:text-[7.5rem] leading-[0.86]"
          >
            CALIENTITO HASTA TU PUERTA
          </h2>

          <p className="text-base sm:text-lg font-semibold text-[#131B17] max-w-[46ch] leading-snug pt-2">
            Empaquetamos al toque de salir de la plancha. Marcás tu ubicación en el mapa al confirmar y seguís al cadete en vivo por todo Catamarca.
          </p>
        </div>

        {/* Desktop: Ruta punteada serpenteante + cadete perro + paradas tipo polaroid */}
        <div className="hidden lg:block relative mt-12 py-6">
          {/* Ruta SVG punteada detrás */}
          <svg
            viewBox="0 0 1200 1280"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            <path
              d="M 920 60 C 520 120, 260 220, 320 340 C 390 480, 960 500, 900 660 C 840 820, 220 820, 280 990 C 330 1130, 820 1160, 920 1220"
              fill="none"
              stroke="#B86B00"
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray="22 22"
            />
          </svg>

          {/* Badge flotante de cadete */}
          <div className="relative z-20 flex justify-center mb-8">
            <div className="inline-flex items-center gap-3 px-5 py-2.5 rounded-full bg-[#FFFDF8] border-2 border-[#0F513B] shadow-lg">
              <Image
                src="/cadete-perro.png"
                alt=""
                width={52}
                height={52}
                className="w-12 h-12 rounded-full object-cover border border-[#0F513B]/20"
              />
              <span className="v2-font-memoirs text-2xl text-[#0F513B] tracking-wide">
                SEGUIMIENTO EN VIVO DESDE RIVADAVIA 195
              </span>
            </div>
          </div>

          <div className="relative z-10 space-y-12">
            {PARADAS.map((parada) => (
              <div
                key={parada.zona}
                className={`w-[300px] ${parada.desktopPos} ${parada.rotacion} transition-transform duration-300 hover:rotate-0`}
              >
                <span className="inline-block mb-2 px-3 py-1 rounded-lg bg-[#0F513B] text-[#F3ECE0] border-2 border-white shadow-sm v2-font-modak text-lg tracking-wide">
                  {parada.zona}
                </span>
                <div className="rounded-[22px] bg-white p-2.5 border-4 border-white shadow-[0_16px_32px_rgba(19,27,23,0.2)]">
                  <Image
                    src={parada.img}
                    alt={`${parada.zona} — ${parada.nota}`}
                    width={320}
                    height={220}
                    className="w-full h-44 object-cover rounded-[16px]"
                  />
                  <p className="text-xs font-semibold text-[#131B17]/85 px-1 pt-2.5 pb-1 leading-snug">
                    {parada.nota}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Mobile / Tablet: Lista vertical limpia */}
        <div className="lg:hidden mt-10 relative pl-6 border-l-4 border-dashed border-[#B86B00] space-y-6">
          {PARADAS.map((parada) => (
            <div key={parada.zona} className="relative">
              <span
                aria-hidden="true"
                className="w-4 h-4 rounded-full bg-[#0F513B] border-2 border-white absolute -left-[34px] top-3"
              />
              <div className="rounded-[22px] bg-white p-3.5 border-2 border-[#0F513B]/15 shadow-md flex items-center gap-3.5">
                <Image
                  src={parada.img}
                  alt={parada.zona}
                  width={96}
                  height={96}
                  className="w-20 h-20 rounded-2xl object-cover shrink-0"
                />
                <div className="min-w-0">
                  <h3 className="v2-font-memoirs text-2xl text-[#0F513B] leading-none">
                    {parada.zona}
                  </h3>
                  <p className="text-xs sm:text-sm font-medium text-[#131B17]/85 mt-1 leading-snug">
                    {parada.nota}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
