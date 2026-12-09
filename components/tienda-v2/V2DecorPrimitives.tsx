'use client'

import React from 'react'
import Image from 'next/image'

interface WavyDividerProps {
  fill: string
  position?: 'top' | 'bottom'
  className?: string
}

/**
 * Transición orgánica ondulada entre secciones de color sólido,
 * manteniendo continuidad visual sin cortes rectos.
 */
export function WavyDivider({
  fill,
  position = 'top',
  className = '',
}: WavyDividerProps) {
  const isTop = position === 'top'
  const pathData = isTop
    ? 'M1536,0 H-1 V143.809028 S184.32,56.190972 460.8,163.809028 S860.16,104.677971 1121.28,137.370333 S1413.12,105 1536,105 V0'
    : 'M1536,300 H-1 V143.809028 S184.32,73.809028 460.8,150.595486 S860.16,105.322029 1121.28,137.370333 S1413.12,105 1536,105 V300'

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none w-full overflow-hidden leading-none select-none ${
        isTop ? '-mt-px' : '-mb-px'
      } ${className}`}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 1536 300"
        preserveAspectRatio="none"
        className="block w-full h-[56px] sm:h-[96px] md:h-[132px]"
      >
        <path d={pathData} fill={fill} />
      </svg>
    </div>
  )
}

interface RollTextProps {
  text: string
  className?: string
}

/**
 * Texto con efecto de roll vertical al hover/focus.
 * El duplicado lleva aria-hidden para no repetirse en lectores de pantalla.
 */
export function RollText({ text, className = '' }: RollTextProps) {
  return (
    <span className={`v2-roll-label h-[1.15em] leading-[1.15em] ${className}`}>
      <span className="v2-roll-track">
        <span>{text}</span>
        <span aria-hidden="true">{text}</span>
      </span>
    </span>
  )
}

interface BlobButtonProps {
  children: React.ReactNode
  href?: string
  onClick?: () => void
  variant?: 'forest' | 'cheddar'
  className?: string
  ariaLabel?: string
  type?: 'button' | 'submit'
}

/**
 * Botón orgánico con silueta blob y contorno sticker blanco.
 */
export function BlobButton({
  children,
  href,
  onClick,
  variant = 'forest',
  className = '',
  ariaLabel,
  type = 'button',
}: BlobButtonProps) {
  const fill = variant === 'forest' ? '#0F513B' : '#FFB81C'
  const hoverFill = variant === 'forest' ? 'group-hover:fill-[#146C4B]' : 'group-hover:fill-[#E58E00]'
  const textColor = variant === 'forest' ? 'text-[#F3ECE0]' : 'text-[#131B17]'

  const inner = (
    <>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="-10 -10 602 475"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute inset-0 w-full h-full z-0 pointer-events-none drop-shadow-[0_10px_18px_rgba(19,27,23,0.18)]"
      >
        <path
          stroke="#FFFFFF"
          strokeWidth="12"
          fill={fill}
          className={`transition-colors duration-200 ${hoverFill}`}
          d="M310.777 0.20434C424.154 2.91791 540.733 50.9739 574.176 159.34C606.479 264.014 533.962 365.999 442.064 425.623C364.995 475.626 270.863 455.893 193.524 406.309C93.8313 342.395 -27.3608 259.503 5.48889 145.729C40.0621 25.9857 186.179 -2.77783 310.777 0.20434Z"
        />
      </svg>
      <span
        className={`relative z-10 v2-font-memoirs tracking-wider uppercase text-2xl sm:text-3xl inline-flex items-center justify-center px-10 py-4 sm:px-12 sm:py-5 ${textColor}`}
      >
        {children}
      </span>
    </>
  )

  const sharedClasses = `group relative inline-flex items-center justify-center min-h-[54px] cursor-pointer select-none transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0 ${className}`

  if (href) {
    return (
      <a href={href} aria-label={ariaLabel} className={sharedClasses}>
        {inner}
      </a>
    )
  }

  return (
    <button type={type} onClick={onClick} aria-label={ariaLabel} className={sharedClasses}>
      {inner}
    </button>
  )
}

interface PeelStickerProps {
  src: string
  alt: string
  width: number
  height: number
  rotateClass?: string
  className?: string
  caption?: string
}

/**
 * Sticker die-cut con efecto táctil de despegue (peel-back) al hover.
 */
export function PeelSticker({
  src,
  alt,
  width,
  height,
  rotateClass = '-rotate-6',
  className = '',
  caption,
}: PeelStickerProps) {
  return (
    <div className={`v2-peel-wrapper ${rotateClass} ${className}`}>
      <div className="v2-peel-main rounded-3xl bg-white p-2 border-4 border-white">
        <Image
          src={src}
          alt={alt}
          width={width}
          height={height}
          className="w-full h-auto rounded-2xl object-contain block"
        />
        {caption && (
          <span className="mt-1.5 block text-center v2-font-modak text-sm sm:text-base tracking-wide text-[#0F513B]">
            {caption}
          </span>
        )}
      </div>
      <div aria-hidden="true" className="v2-peel-flap rounded-3xl bg-white p-2 border-4 border-white">
        <Image
          src={src}
          alt=""
          width={width}
          height={height}
          className="w-full h-auto rounded-2xl object-contain block"
        />
      </div>
    </div>
  )
}

/**
 * Sticker ilustrado de papas fritas estilo cartoon vintage en paleta Chefsy.
 */
export function CartoonStickerFries({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 180 200"
      aria-hidden="true"
      className={className}
    >
      <g transform="rotate(-8 90 100)">
        <rect
          x="32"
          y="42"
          width="116"
          height="136"
          rx="26"
          fill="#FFFFFF"
          stroke="#FFFFFF"
          strokeWidth="12"
        />
        {/* Papas */}
        <rect x="48" y="24" width="16" height="58" rx="6" fill="#FFB81C" stroke="#0F513B" strokeWidth="4" />
        <rect x="70" y="14" width="17" height="66" rx="6" fill="#FFB81C" stroke="#0F513B" strokeWidth="4" />
        <rect x="92" y="18" width="17" height="64" rx="6" fill="#FFB81C" stroke="#0F513B" strokeWidth="4" />
        <rect x="114" y="28" width="16" height="54" rx="6" fill="#FFB81C" stroke="#0F513B" strokeWidth="4" />
        {/* Cajita */}
        <path
          d="M42 74 L138 74 L126 164 Q124 172 114 172 L66 172 Q56 172 54 164 Z"
          fill="#F3ECE0"
          stroke="#0F513B"
          strokeWidth="5"
          strokeLinejoin="round"
        />
        {/* Franja verde */}
        <path d="M46 95 L134 95 L131 114 L49 114 Z" fill="#0F513B" />
        {/* Ojos y sonrisa cartoon */}
        <ellipse cx="76" cy="134" rx="7" ry="10" fill="#0F513B" />
        <ellipse cx="104" cy="134" rx="7" ry="10" fill="#0F513B" />
        <circle cx="78" cy="130" r="2.2" fill="#FFFFFF" />
        <circle cx="106" cy="130" r="2.2" fill="#FFFFFF" />
        <path
          d="M77 150 Q90 162 103 150"
          fill="none"
          stroke="#0F513B"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
      </g>
    </svg>
  )
}

/**
 * Sticker ilustrado de burger feliz estilo cartoon vintage en paleta Chefsy.
 */
export function CartoonStickerBurger({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 190 190" aria-hidden="true" className={className}>
      <g transform="rotate(9 95 95)">
        <circle cx="95" cy="95" r="76" fill="#FFFFFF" />
        {/* Pan superior */}
        <path
          d="M35 88 C35 44, 155 44, 155 88 Z"
          fill="#FFB81C"
          stroke="#0F513B"
          strokeWidth="5"
          strokeLinejoin="round"
        />
        {/* Semillas */}
        <ellipse cx="70" cy="64" rx="4" ry="2.2" fill="#F3ECE0" />
        <ellipse cx="98" cy="56" rx="4" ry="2.2" fill="#F3ECE0" />
        <ellipse cx="122" cy="66" rx="4" ry="2.2" fill="#F3ECE0" />
        {/* Ojos cartoon */}
        <ellipse cx="82" cy="76" rx="6" ry="8.5" fill="#FFFFFF" stroke="#0F513B" strokeWidth="3.5" />
        <ellipse cx="108" cy="76" rx="6" ry="8.5" fill="#FFFFFF" stroke="#0F513B" strokeWidth="3.5" />
        <circle cx="83" cy="77" r="2.8" fill="#0F513B" />
        <circle cx="109" cy="77" r="2.8" fill="#0F513B" />
        {/* Lechuga & Cheddar & Medallón */}
        <path
          d="M32 95 Q48 86 64 95 T96 95 T128 95 T158 95"
          fill="none"
          stroke="#146C4B"
          strokeWidth="9"
          strokeLinecap="round"
        />
        <rect
          x="33"
          y="102"
          width="124"
          height="20"
          rx="10"
          fill="#0F513B"
          stroke="#0F513B"
          strokeWidth="4"
        />
        <path
          d="M44 102 L68 102 L60 116 L52 102 M110 102 L140 102 L126 119 Z"
          fill="#FFB81C"
        />
        {/* Pan inferior */}
        <path
          d="M38 124 L152 124 Q152 146 130 146 L60 146 Q38 146 38 124 Z"
          fill="#FFB81C"
          stroke="#0F513B"
          strokeWidth="5"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  )
}

/**
 * Manos cartoon con guante blanco estilo rubber-hose para sostener la burger central.
 */
export function CartoonHands({
  side,
  className = '',
}: {
  side: 'left' | 'right'
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 180 180"
      aria-hidden="true"
      className={`${side === 'right' ? '-scale-x-100' : ''} ${className}`}
    >
      <path
        d="M24 98 C10 72, 24 44, 58 46 L112 52 C136 54, 146 72, 126 84 L96 90 L132 100 C150 105, 148 126, 124 128 L94 126 L122 138 C138 145, 130 164, 106 160 L54 146 C36 140, 30 120, 24 98 Z"
        fill="#FFFFFF"
        stroke="#093526"
        strokeWidth="8"
        strokeLinejoin="round"
      />
      <path
        d="M66 78 C78 79, 88 80, 96 81 M64 106 C78 108, 88 110, 96 112 M62 129 C74 132, 84 134, 92 136"
        fill="none"
        stroke="#093526"
        strokeWidth="6"
        strokeLinecap="round"
      />
    </svg>
  )
}
