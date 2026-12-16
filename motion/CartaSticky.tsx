import React from 'react'
import {
  AbsoluteFill,
  Easing,
  Img,
  cancelRender,
  continueRender,
  delayRender,
  interpolate,
  staticFile,
  useCurrentFrame,
} from 'remotion'

/* ─────────────────────────────────────────────────────────────────────────
   CartaSticky · pieza vertical 1080×1920 sobre la carta digital de Chefsy.
   La tarjeta de la app queda fija (sticky) y adentro se mueve la carta,
   mientras los pasos se relevan arriba. Colores, tipografías y nombres de
   platos salen del sitio real (/carta, catálogo y manual de marca).
   ───────────────────────────────────────────────────────────────────────── */

// Fuentes de marca: Anton (títulos) y Plus Jakarta Sans (texto).
if (typeof document !== 'undefined') {
  const fuentes: Array<[string, string]> = [
    ['anton', '400'],
    ['jakarta', '200 800'],
  ]
  for (const [nombre, peso] of fuentes) {
    const espera = delayRender('Fuente ' + nombre)
    const fuente = new FontFace(nombre, 'url(' + staticFile(nombre + '.woff2') + ')', { weight: peso })
    fuente
      .load()
      .then((cargada) => {
        document.fonts.add(cargada)
        continueRender(espera)
      })
      .catch(cancelRender)
  }
}

const VERDE = '#2A6348'
const VERDE_HONDO = '#1D4A36'
const CREMA = '#FFF6E5'
const TINTA = '#1F2421'
const GRIS = '#6E746F'
const GRIS_CLARO = '#9AA09B'
const LINEA = '#E7E3D8'
const CHEDDAR = '#FFB81C'
const FONDO = '#F4F1E9'
const SUP = '#F7F4EC'

const ANCHO = 1080
const ALTO = 1920
const DURACION = 900

// Tarjeta de la app: medida fija para que el scroll sea predecible.
const TARJETA = { x: 168, y: 560, w: 744, h: 1320, r: 40 }
const CABECERA = 248
const VISTA_H = 952
const BARRA_Y = 1196
const BARRA_H = 96

const EASE_SALIDA = Easing.bezier(0.16, 1, 0.3, 1)
const EASE_MOV = Easing.bezier(0.4, 0, 0.2, 1)

const e = (f: number, desde: number, hasta: number, ease = EASE_SALIDA) =>
  interpolate(f, [desde, hasta], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: ease,
  })

const precio = (valor: number) =>
  '$ ' + String(Math.round(valor)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')

type Plato = { nombre: string; desc: string; precio: number; img: string }

const PLATOS: Record<string, Plato> = {
  'burger-chefsy': {
    nombre: 'Burger Chefsy',
    desc: 'Medallón 120g, cheddar, panceta y mayo de la casa',
    precio: 9500,
    img: 'burger.webp',
  },
  'burger-american': {
    nombre: 'Burger American',
    desc: 'Cheddar, panceta crocante y salsa ahumada',
    precio: 9000,
    img: 'burger.webp',
  },
  'burger-4q': {
    nombre: 'Burger 4 Quesos',
    desc: 'Tybo, muzzarella, roquefort y parmesano',
    precio: 8500,
    img: 'burger.webp',
  },
  'lomo-chefsy': {
    nombre: 'Lomo Chefsy',
    desc: 'Lomo, lechuga, tomate, huevo, jamón y queso',
    precio: 14500,
    img: 'lomo.webp',
  },
  'lomo-4q': {
    nombre: 'Lomo 4 Quesos',
    desc: 'Lomo, tybo, muzzarella, roquefort y parmesano',
    precio: 13000,
    img: 'lomo.webp',
  },
}

const SECCIONES: Array<{ titulo: string; ids: string[] }> = [
  { titulo: 'HAMBURGUESAS', ids: ['burger-chefsy', 'burger-american', 'burger-4q'] },
  { titulo: 'LOMOS', ids: ['lomo-chefsy', 'lomo-4q'] },
]

const HERO_H = 300
const CAB_SECCION = 84
const ALTO_FILA = 172

const Y_FILA: Record<string, number> = {}
{
  let y = HERO_H
  for (const seccion of SECCIONES) {
    y += CAB_SECCION
    for (const id of seccion.ids) {
      Y_FILA[id] = y
      y += ALTO_FILA
    }
  }
}

const TAPS = [
  { id: 'burger-chefsy', f: 274 },
  { id: 'burger-american', f: 314 },
  { id: 'lomo-chefsy', f: 354 },
]

const scrollEn = (f: number) =>
  interpolate(f, [96, 230, 264, 374, 518, 662], [0, 20, 300, 340, 380, 420], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_MOV,
  })

const PASOS = [
  {
    desde: 96,
    hasta: 230,
    numero: '01',
    titulo: 'Abrí la carta',
    texto: 'Entrá a chefsy.xyz/carta desde el celular.',
  },
  {
    desde: 230,
    hasta: 374,
    numero: '02',
    titulo: 'Tocá los platos',
    texto: 'Cada uno se suma a tu pedido.',
  },
  {
    desde: 374,
    hasta: 518,
    numero: '03',
    titulo: 'Elegí la entrega',
    texto: 'Retiro en el local o envío a domicilio.',
  },
  {
    desde: 518,
    hasta: 674,
    numero: '04',
    titulo: 'Pedí por WhatsApp',
    texto: 'Revisás el total y lo mandás en un toque.',
  },
]

/* ── Íconos ───────────────────────────────────────────────────────────── */

const IcoBuscar = ({ tam = 22 }: { tam?: number }) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.6-3.6" />
  </svg>
)

const IcoBolsa = ({ tam = 28 }: { tam?: number }) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round">
    <path d="M5.5 8h13l-1 12h-11z" />
    <path d="M9 8V6.2a3 3 0 0 1 6 0V8" />
  </svg>
)

const IcoMas = ({ tam = 26 }: { tam?: number }) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round">
    <path d="M12 5v14M5 12h14" />
  </svg>
)

const IcoMenos = ({ tam = 16 }: { tam?: number }) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round">
    <path d="M5 12h14" />
  </svg>
)

const IcoCheck = ({ tam = 26, grosor = 2.6 }: { tam?: number; grosor?: number }) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={grosor} strokeLinecap="round" strokeLinejoin="round">
    <path d="m4 12.5 5.2 5.2L20 6.5" />
  </svg>
)

const IcoCerrar = ({ tam = 18 }: { tam?: number }) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
)

const IcoTienda = ({ tam = 24 }: { tam?: number }) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 9.5V20h16V9.5" />
    <path d="M3 9.5 5 4h14l2 5.5z" />
    <path d="M9.5 20v-5.5h5V20" />
  </svg>
)

const IcoCamion = ({ tam = 24 }: { tam?: number }) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M2.5 6.5h11v9h-11z" />
    <path d="M13.5 9.5h3.6L21 13v2.5h-7.5" />
    <circle cx="7" cy="17.8" r="1.8" />
    <circle cx="17" cy="17.8" r="1.8" />
  </svg>
)

const IcoWhatsApp = ({ tam = 34 }: { tam?: number }) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="currentColor">
    <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.08-.3-.15-1.26-.47-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.61-.91-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.87 1.22 3.07c.15.2 2.1 3.2 5.08 4.49.7.3 1.26.49 1.69.62.71.23 1.36.2 1.87.12.57-.08 1.76-.72 2-1.41.25-.7.25-1.29.18-1.42-.08-.12-.28-.2-.57-.35m-5.42 7.4h-.01a9.87 9.87 0 0 1-5.03-1.37l-.36-.22-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.89-9.88 2.64 0 5.12 1.03 6.99 2.9a9.82 9.82 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.88 9.88m8.41-18.3A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.88 11.88 0 0 0 5.69 1.45c6.55 0 11.89-5.34 11.89-11.9 0-3.18-1.24-6.17-3.48-8.41" />
  </svg>
)

const IcoInstagram = ({ tam = 30 }: { tam?: number }) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="5.2" />
    <circle cx="12" cy="12" r="4" />
    <path d="M17.4 6.6h.01" />
  </svg>
)

const IcoTikTok = ({ tam = 30 }: { tam?: number }) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="currentColor">
    <path d="M12.53.02C13.84 0 15.14.01 16.44 0c.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
  </svg>
)

const IcoTelefono = ({ tam = 28 }: { tam?: number }) => (
  <svg width={tam} height={tam} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M6.5 3.5h3l1.5 4-2 1.5a12 12 0 0 0 6 6l1.5-2 4 1.5v3c0 1.1-.9 2-2 2A16.5 16.5 0 0 1 4.5 5.5c0-1.1.9-2 2-2" />
  </svg>
)

/* ── Barra de progreso ────────────────────────────────────────────────── */

const Progreso = () => {
  const f = useCurrentFrame()
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: ANCHO, height: 3, backgroundColor: 'rgba(42,99,72,0.12)', zIndex: 20 }}>
      <div
        style={{
          width: interpolate(f, [0, DURACION - 1], [0, ANCHO], { extrapolateRight: 'clamp' }),
          height: 3,
          backgroundColor: CHEDDAR,
        }}
      />
    </div>
  )
}

/* ── Intro ────────────────────────────────────────────────────────────── */

const Intro = () => {
  const f = useCurrentFrame()
  const entrada = e(f, 0, 16)
  const salida = e(f, 50, 74)
  const titulo = e(f, 4, 24)
  return (
    <AbsoluteFill style={{ opacity: 1 - salida, translate: '0 ' + -44 * salida + 'px' }}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 470,
          width: ANCHO,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        <Img
          src={staticFile('logo.png')}
          style={{ width: 262, opacity: entrada, translate: '0 ' + (1 - entrada) * 16 + 'px' }}
        />
        <div
          style={{
            marginTop: 88,
            fontFamily: 'jakarta',
            fontSize: 25,
            fontWeight: 800,
            letterSpacing: 7,
            color: VERDE,
            opacity: entrada,
          }}
        >
          CARTA DIGITAL
        </div>
        <div
          style={{
            marginTop: 34,
            fontFamily: 'anton',
            fontSize: 168,
            lineHeight: 1,
            letterSpacing: -2,
            color: TINTA,
            opacity: titulo,
            translate: '0 ' + (1 - titulo) * 24 + 'px',
          }}
        >
          ASÍ SE PIDE
        </div>
        <div
          style={{
            marginTop: 42,
            fontFamily: 'jakarta',
            fontSize: 42,
            fontWeight: 500,
            color: GRIS,
            opacity: e(f, 12, 32),
          }}
        >
          Cuatro pasos y listo.
        </div>
        <div
          style={{
            marginTop: 34,
            fontFamily: 'jakarta',
            fontSize: 26,
            fontWeight: 700,
            letterSpacing: 4,
            color: VERDE,
            opacity: e(f, 18, 38),
          }}
        >
          chefsy.xyz/carta
        </div>
      </div>
    </AbsoluteFill>
  )
}

/* ── Pasos (texto fijo arriba mientras la tarjeta se queda) ───────────── */

const Paso = ({ paso }: { paso: (typeof PASOS)[number] }) => {
  const f = useCurrentFrame()
  const entra = e(f, paso.desde + 2, paso.desde + 22)
  const sale = paso.numero === '04' ? 0 : e(f, paso.hasta - 14, paso.hasta - 2)
  const visible = f >= paso.desde && f <= paso.hasta
  if (!visible) return null
  return (
    <div
      style={{
        position: 'absolute',
        left: 96,
        top: 0,
        width: 900,
        opacity: entra * (1 - sale),
        translate: '0 ' + ((1 - entra) * 26 - sale * 20) + 'px',
      }}
    >
      <div style={{ position: 'absolute', top: 216, left: 0, width: 44, height: 4, backgroundColor: CHEDDAR }} />
      <div
        style={{
          position: 'absolute',
          top: 238,
          left: 0,
          fontFamily: 'jakarta',
          fontSize: 25,
          fontWeight: 800,
          letterSpacing: 6,
          color: VERDE,
        }}
      >
        PASO {paso.numero}
      </div>
      <div
        style={{
          position: 'absolute',
          top: 288,
          left: 0,
          width: 880,
          fontFamily: 'jakarta',
          fontSize: 84,
          fontWeight: 800,
          lineHeight: 1.05,
          letterSpacing: -2,
          color: TINTA,
        }}
      >
        {paso.titulo}
      </div>
      <div
        style={{
          position: 'absolute',
          top: 404,
          left: 0,
          width: 860,
          fontFamily: 'jakarta',
          fontSize: 38,
          fontWeight: 500,
          lineHeight: 1.35,
          color: GRIS,
        }}
      >
        {paso.texto}
      </div>
    </div>
  )
}

const Pasos = () => {
  const f = useCurrentFrame()
  return (
    <>
      {PASOS.map((paso) => (
        <Paso key={paso.numero} paso={paso} />
      ))}
      <Img
        src={staticFile('logo.png')}
        style={{
          position: 'absolute',
          top: 100,
          left: 872,
          width: 104,
          opacity: 0.9 * e(f, 88, 110),
        }}
      />
    </>
  )
}

/* ── Tarjeta sticky con la carta ──────────────────────────────────────── */

const CabeceraApp = () => {
  const f = useCurrentFrame()
  const scrolled = scrollEn(f) > 8
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: TARJETA.w,
        height: CABECERA,
        backgroundColor: '#FFFFFF',
        borderBottom: '1px solid ' + LINEA,
        boxShadow: scrolled ? '0 10px 22px rgba(20,52,37,0.07)' : 'none',
        zIndex: 6,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 92, padding: '0 24px' }}>
        <Img src={staticFile('logo.png')} style={{ width: 116 }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, fontFamily: 'jakarta', fontSize: 19, fontWeight: 700, color: VERDE }}>
          <span style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: VERDE }} />
          Abierto
        </div>
      </div>
      <div
        style={{
          margin: '0 24px',
          height: 58,
          borderRadius: 29,
          backgroundColor: SUP,
          border: '1px solid ' + LINEA,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '0 18px',
          color: GRIS_CLARO,
          fontFamily: 'jakarta',
          fontSize: 20,
          fontWeight: 600,
        }}
      >
        <IcoBuscar />
        Buscar un plato
      </div>
      <div style={{ position: 'relative', height: 58 }}>
        <div style={{ display: 'flex', gap: 8, padding: '12px 24px 0', overflow: 'hidden', height: 58 }}>
          {['Todo', 'Burgers', 'Lomos', 'Milas', 'Zapping', 'Pizzas', 'Papas'].map((chip, i) => (
            <div
              key={chip}
              style={{
                flexShrink: 0,
                height: 44,
                borderRadius: 22,
                padding: '0 20px',
                display: 'flex',
                alignItems: 'center',
                fontFamily: 'jakarta',
                fontSize: 19,
                fontWeight: 700,
                backgroundColor: i === 0 ? VERDE : '#F1EEE6',
                color: i === 0 ? CREMA : GRIS,
              }}
            >
              {chip}
            </div>
          ))}
        </div>
        <div
          style={{
            position: 'absolute',
            right: 0,
            top: 0,
            width: 64,
            height: 58,
            background: 'linear-gradient(to right, rgba(255,255,255,0), #FFFFFF 78%)',
          }}
        />
      </div>
    </div>
  )
}

const HeroCarta = () => (
  <div style={{ position: 'relative', width: TARJETA.w, height: HERO_H, backgroundColor: VERDE, overflow: 'hidden' }}>
    <div style={{ position: 'absolute', left: 32, top: 54, width: 400 }}>
      <div style={{ fontFamily: 'jakarta', fontSize: 18, fontWeight: 800, letterSpacing: 4, color: '#A9C7B8' }}>
        CARTA DIGITAL
      </div>
      <div style={{ fontFamily: 'anton', fontSize: 88, lineHeight: 1, color: CREMA, marginTop: 12 }}>LA CARTA</div>
      <div style={{ fontFamily: 'jakarta', fontSize: 20, lineHeight: 1.35, color: '#D6E4DC', marginTop: 14, width: 350 }}>
        Tocá un plato y se suma a tu pedido.
      </div>
    </div>
    <div
      style={{
        position: 'absolute',
        right: 26,
        top: 36,
        width: 232,
        height: 232,
        borderRadius: 116,
        backgroundColor: CREMA,
      }}
    />
    <Img
      src={staticFile('burger.webp')}
      style={{ position: 'absolute', right: 18, top: 46, width: 248 }}
    />
  </div>
)

const Fila = ({ id }: { id: string }) => {
  const f = useCurrentFrame()
  const plato = PLATOS[id]
  const tap = TAPS.find((t) => t.id === id)
  const agregado = tap ? f >= tap.f : false
  const prensa = tap
    ? interpolate(f, [tap.f - 2, tap.f + 3, tap.f + 11], [1, 0.9, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      })
    : 1
  const onda = tap ? e(f, tap.f, tap.f + 20) : 1
  const ondaVisible = tap ? f >= tap.f && f <= tap.f + 20 : false

  return (
    <div
      style={{
        position: 'relative',
        height: ALTO_FILA,
        padding: '0 24px',
        display: 'flex',
        alignItems: 'center',
        gap: 20,
        borderBottom: '1px solid ' + LINEA,
      }}
    >
      <div
        style={{
          width: 120,
          height: 120,
          borderRadius: 22,
          backgroundColor: SUP,
          border: '1px solid ' + LINEA,
          flexShrink: 0,
          overflow: 'hidden',
        }}
      >
        <Img src={staticFile(plato.img)} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontFamily: 'jakarta', fontSize: 25, fontWeight: 700, color: TINTA }}>{plato.nombre}</div>
        <div
          style={{
            fontFamily: 'jakarta',
            fontSize: 19,
            fontWeight: 500,
            color: GRIS,
            marginTop: 5,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {plato.desc}
        </div>
        <div style={{ fontFamily: 'jakarta', fontSize: 23, fontWeight: 800, color: VERDE, marginTop: 10 }}>
          {precio(plato.precio)}
        </div>
      </div>
      <div
        style={{
          position: 'relative',
          width: 56,
          height: 56,
          borderRadius: 28,
          flexShrink: 0,
          backgroundColor: agregado ? '#E9F0EA' : VERDE,
          color: agregado ? VERDE : CREMA,
          display: 'grid',
          placeItems: 'center',
          scale: prensa,
        }}
      >
        {agregado ? <IcoCheck /> : <IcoMas />}
        {ondaVisible && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: 56,
              height: 56,
              borderRadius: 28,
              border: '2px solid ' + VERDE,
              opacity: (1 - onda) * 0.55,
              scale: 1 + onda * 1.2,
            }}
          />
        )}
      </div>
    </div>
  )
}

const Seccion = ({ titulo, ids }: { titulo: string; ids: string[] }) => (
  <div>
    <div
      style={{
        height: CAB_SECCION,
        padding: '0 24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderBottom: '1px solid ' + LINEA,
      }}
    >
      <span style={{ fontFamily: 'anton', fontSize: 38, letterSpacing: 0.6, color: TINTA }}>{titulo}</span>
      <span style={{ fontFamily: 'jakarta', fontSize: 19, fontWeight: 600, color: GRIS_CLARO }}>
        {ids.length} platos
      </span>
    </div>
    {ids.map((id) => (
      <Fila key={id} id={id} />
    ))}
  </div>
)

const BarraPedido = () => {
  const f = useCurrentFrame()
  const activos = TAPS.filter((t) => f >= t.f)
  const total = activos.reduce((acc, t) => acc + PLATOS[t.id].precio, 0)
  const aparece = e(f, TAPS[0].f + 4, TAPS[0].f + 22)
  const prensa = interpolate(f, [366, 372, 380], [1, 0.97, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })
  if (activos.length === 0) return null
  return (
    <div
      style={{
        position: 'absolute',
        left: 24,
        top: BARRA_Y,
        width: 696,
        height: BARRA_H,
        borderRadius: 48,
        backgroundColor: VERDE,
        display: 'flex',
        alignItems: 'center',
        padding: '0 14px 0 28px',
        boxShadow: '0 14px 30px rgba(20,52,37,0.26)',
        opacity: aparece,
        translate: '0 ' + (1 - aparece) * 22 + 'px',
        scale: prensa,
        zIndex: 8,
      }}
    >
      <span style={{ color: CREMA, display: 'flex' }}>
        <IcoBolsa tam={30} />
      </span>
      <span style={{ fontFamily: 'jakarta', fontSize: 26, fontWeight: 800, color: CREMA, marginLeft: 14 }}>
        Ver pedido · {precio(total)}
      </span>
      <span
        style={{
          marginLeft: 'auto',
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: CREMA,
          color: VERDE,
          fontFamily: 'jakarta',
          fontSize: 23,
          fontWeight: 800,
          display: 'grid',
          placeItems: 'center',
        }}
      >
        {activos.length}
      </span>
    </div>
  )
}

const Vuelos = () => {
  const f = useCurrentFrame()
  const scroll = scrollEn(f)
  return (
    <>
      {TAPS.map((tap) => {
        const avance = interpolate(f, [tap.f + 2, tap.f + 24], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: EASE_MOV,
        })
        if (avance <= 0 || avance >= 1) return null
        const desdeY = CABECERA + Y_FILA[tap.id] - scroll + ALTO_FILA / 2
        const x = interpolate(avance, [0, 1], [688, 636])
        const y = interpolate(avance, [0, 1], [desdeY, 1244]) - Math.sin(Math.PI * avance) * 90
        return (
          <div
            key={tap.id}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: 88,
              height: 88,
              borderRadius: 20,
              backgroundColor: '#FFFFFF',
              border: '1px solid ' + LINEA,
              boxShadow: '0 12px 24px rgba(20,52,37,0.16)',
              translate: x - 44 + 'px ' + (y - 44) + 'px',
              scale: interpolate(avance, [0, 1], [1, 0.55]),
              opacity: interpolate(avance, [0, 0.7, 1], [1, 1, 0]),
              zIndex: 9,
            }}
          >
            <Img
              src={staticFile(PLATOS[tap.id].img)}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </div>
        )
      })}
    </>
  )
}

const PanelResumen = () => {
  const f = useCurrentFrame()
  const total = TAPS.reduce((acc, t) => acc + PLATOS[t.id].precio, 0)
  const envio = f >= 462
  const mover = interpolate(f, [462, 480], [0, 342], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: EASE_MOV,
  })
  const prensa = interpolate(f, [494, 498, 506], [1, 0.97, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })
  const direccion = e(f, 468, 486)

  return (
    <div
      style={{
        width: TARJETA.w,
        height: '100%',
        padding: '0 32px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div style={{ position: 'relative', paddingTop: 54 }}>
        <div style={{ fontFamily: 'jakarta', fontSize: 19, fontWeight: 800, letterSpacing: 3, color: VERDE }}>
          TU PEDIDO
        </div>
        <div style={{ fontFamily: 'jakarta', fontSize: 36, fontWeight: 800, color: TINTA, marginTop: 8 }}>
          3 platos
        </div>
        <div
          style={{
            position: 'absolute',
            right: 0,
            top: 50,
            width: 46,
            height: 46,
            borderRadius: 23,
            backgroundColor: '#F2EFE7',
            color: GRIS,
            display: 'grid',
            placeItems: 'center',
          }}
        >
          <IcoCerrar />
        </div>
      </div>

      <div style={{ marginTop: 24 }}>
        {TAPS.map((tap) => {
          const plato = PLATOS[tap.id]
          return (
            <div
              key={tap.id}
              style={{
                height: 92,
                display: 'flex',
                alignItems: 'center',
                borderBottom: '1px solid ' + LINEA,
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontFamily: 'jakarta', fontSize: 24, fontWeight: 700, color: TINTA }}>{plato.nombre}</div>
                <div style={{ fontFamily: 'jakarta', fontSize: 21, fontWeight: 700, color: VERDE, marginTop: 5 }}>
                  {precio(plato.precio)}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    border: '1px solid ' + LINEA,
                    color: GRIS,
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <IcoMenos />
                </div>
                <span style={{ fontFamily: 'jakarta', fontSize: 22, fontWeight: 800, color: TINTA, width: 16, textAlign: 'center' }}>
                  1
                </span>
                <div
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    backgroundColor: VERDE,
                    color: CREMA,
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <IcoMas tam={16} />
                </div>
              </div>
            </div>
          )
        })}
      </div>

      <div
        style={{
          marginTop: 20,
          height: 82,
          borderRadius: 20,
          backgroundColor: '#F2F6F3',
          border: '1px solid rgba(42,99,72,0.14)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 22px',
        }}
      >
        <span style={{ fontFamily: 'jakarta', fontSize: 22, fontWeight: 700, color: TINTA }}>Subtotal</span>
        <span style={{ fontFamily: 'jakarta', fontSize: 29, fontWeight: 800, color: VERDE }}>{precio(total)}</span>
      </div>

      <div style={{ fontFamily: 'jakarta', fontSize: 20, fontWeight: 700, color: GRIS, marginTop: 26 }}>
        ¿Cómo lo recibís?
      </div>

      <div
        style={{
          position: 'relative',
          marginTop: 12,
          height: 96,
          borderRadius: 24,
          backgroundColor: '#F2EFE7',
          padding: 6,
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 6,
            top: 6,
            width: 342,
            height: 84,
            borderRadius: 19,
            backgroundColor: VERDE,
            translate: mover + 'px 0',
          }}
        />
        <div style={{ display: 'flex', height: 84, position: 'relative' }}>
          <div
            style={{
              width: 342,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              fontFamily: 'jakarta',
              fontSize: 22,
              fontWeight: 800,
              color: envio ? GRIS : CREMA,
            }}
          >
            <IcoTienda />
            Retiro
          </div>
          <div
            style={{
              width: 342,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              fontFamily: 'jakarta',
              fontSize: 22,
              fontWeight: 800,
              color: envio ? CREMA : GRIS,
            }}
          >
            <IcoCamion />
            Envío
          </div>
        </div>
      </div>

      <div
        style={{
          marginTop: 16,
          height: 40,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          fontFamily: 'jakarta',
          fontSize: 19,
          fontWeight: 600,
          color: GRIS,
          opacity: direccion,
        }}
      >
        <span style={{ color: VERDE, display: 'flex' }}>
          <IcoCamion tam={20} />
        </span>
        Zona Centro · 30 a 40 min
      </div>

      <div
        style={{
          marginTop: 'auto',
          marginBottom: 38,
          height: 92,
          borderRadius: 24,
          backgroundColor: VERDE,
          color: CREMA,
          display: 'grid',
          placeItems: 'center',
          fontFamily: 'jakarta',
          fontSize: 27,
          fontWeight: 800,
          scale: prensa,
        }}
      >
        Continuar
      </div>
    </div>
  )
}

const PanelDatos = () => {
  const f = useCurrentFrame()
  const total = TAPS.reduce((acc, t) => acc + PLATOS[t.id].precio, 0)
  const prensa = interpolate(f, [582, 588, 596], [1, 0.97, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })
  const campo = (etiqueta: string, valor: string, top: number) => (
    <div style={{ marginTop: top }}>
      <div style={{ fontFamily: 'jakarta', fontSize: 19, fontWeight: 700, color: GRIS, marginBottom: 8 }}>{etiqueta}</div>
      <div
        style={{
          height: 78,
          borderRadius: 18,
          backgroundColor: SUP,
          border: '1px solid ' + LINEA,
          display: 'flex',
          alignItems: 'center',
          padding: '0 22px',
          fontFamily: 'jakarta',
          fontSize: 25,
          fontWeight: 700,
          color: TINTA,
        }}
      >
        {valor}
      </div>
    </div>
  )
  return (
    <div
      style={{
        width: TARJETA.w,
        height: '100%',
        padding: '0 32px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div style={{ paddingTop: 54 }}>
        <div style={{ fontFamily: 'jakarta', fontSize: 19, fontWeight: 800, letterSpacing: 3, color: VERDE }}>
          TUS DATOS
        </div>
        <div style={{ fontFamily: 'jakarta', fontSize: 34, fontWeight: 800, color: TINTA, marginTop: 8 }}>
          Confirmá tu pedido
        </div>
      </div>

      {campo('Tu nombre', 'Sofía', 28)}
      {campo('Tu WhatsApp', '383 512 3456', 20)}

      <div
        style={{
          marginTop: 22,
          borderRadius: 20,
          border: '1px solid ' + LINEA,
          backgroundColor: '#FBF9F4',
          padding: '18px 22px',
          display: 'flex',
          alignItems: 'center',
          gap: 16,
        }}
      >
        <span style={{ color: VERDE, display: 'flex' }}>
          <IcoCamion tam={26} />
        </span>
        <div>
          <div style={{ fontFamily: 'jakarta', fontSize: 22, fontWeight: 700, color: TINTA }}>Envío a domicilio</div>
          <div style={{ fontFamily: 'jakarta', fontSize: 19, fontWeight: 500, color: GRIS, marginTop: 4 }}>
            Zona Centro · 30 a 40 min
          </div>
        </div>
      </div>

      <div style={{ marginTop: 18 }}>
        <div style={{ fontFamily: 'jakarta', fontSize: 19, fontWeight: 700, color: GRIS, marginBottom: 8 }}>
          Aclaración (opcional)
        </div>
        <div
          style={{
            height: 68,
            borderRadius: 18,
            backgroundColor: SUP,
            border: '1px solid ' + LINEA,
            display: 'flex',
            alignItems: 'center',
            padding: '0 22px',
            fontFamily: 'jakarta',
            fontSize: 21,
            fontWeight: 600,
            color: GRIS_CLARO,
          }}
        >
          Ej: sin aceitunas, bien cocida
        </div>
      </div>

      <div
        style={{
          marginTop: 'auto',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 20,
        }}
      >
        <span style={{ fontFamily: 'jakarta', fontSize: 24, fontWeight: 700, color: TINTA }}>Total</span>
        <span style={{ fontFamily: 'jakarta', fontSize: 32, fontWeight: 800, color: VERDE }}>{precio(total)}</span>
      </div>

      <div
        style={{
          height: 104,
          borderRadius: 24,
          backgroundColor: VERDE,
          color: CREMA,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 14,
          fontFamily: 'jakarta',
          fontSize: 28,
          fontWeight: 800,
          scale: prensa,
        }}
      >
        <IcoWhatsApp tam={34} />
        Pedir por WhatsApp
      </div>

      <div
        style={{
          textAlign: 'center',
          fontFamily: 'jakarta',
          fontSize: 19,
          fontWeight: 500,
          color: GRIS_CLARO,
          marginTop: 16,
          marginBottom: 30,
        }}
      >
        Te confirmamos el pedido por WhatsApp.
      </div>
    </div>
  )
}

const Enviado = () => {
  const f = useCurrentFrame()
  const aparece = e(f, 588, 608)
  if (f < 586) return null
  const total = TAPS.reduce((acc, t) => acc + PLATOS[t.id].precio, 0)
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        backgroundColor: '#FFFFFF',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        paddingBottom: 96,
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          opacity: aparece,
          translate: '0 ' + (1 - aparece) * 16 + 'px',
        }}
      >
        <div
          style={{
            width: 132,
            height: 132,
            borderRadius: 66,
            backgroundColor: VERDE,
            color: CREMA,
            display: 'grid',
            placeItems: 'center',
            scale: interpolate(aparece, [0, 1], [0.88, 1]),
          }}
        >
          <IcoCheck tam={64} grosor={2.4} />
        </div>
        <div style={{ fontFamily: 'jakarta', fontSize: 42, fontWeight: 800, color: TINTA, marginTop: 30 }}>
          Pedido enviado
        </div>
        <div
          style={{
            fontFamily: 'jakarta',
            fontSize: 23,
            fontWeight: 500,
            color: GRIS,
            marginTop: 12,
            width: 500,
            textAlign: 'center',
            lineHeight: 1.4,
          }}
        >
          Te escribimos por WhatsApp para confirmar la entrega.
        </div>
        <div style={{ fontFamily: 'jakarta', fontSize: 22, fontWeight: 800, color: VERDE, marginTop: 26 }}>
          Total {precio(total)}
        </div>
      </div>
    </div>
  )
}

const Hoja = () => {
  const f = useCurrentFrame()
  const abre = e(f, 378, 404)
  const panel = -TARJETA.w * e(f, 506, 526, EASE_MOV)
  if (f < 378) return null
  return (
    <>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundColor: 'rgba(20,32,26,0.38)',
          opacity: abre,
          zIndex: 10,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 400,
          width: TARJETA.w,
          height: 920,
          borderRadius: '32px 32px 0 0',
          backgroundColor: '#FFFFFF',
          boxShadow: '0 -22px 60px rgba(20,52,37,0.2)',
          overflow: 'hidden',
          translate: '0 ' + (1 - abre) * 920 + 'px',
          zIndex: 11,
        }}
      >
        <div style={{ position: 'absolute', left: (TARJETA.w - 64) / 2, top: 14, width: 64, height: 6, borderRadius: 3, backgroundColor: '#E2DED2' }} />
        <div
          style={{
            display: 'flex',
            width: TARJETA.w * 2,
            height: '100%',
            translate: panel + 'px 0',
          }}
        >
          <PanelResumen />
          <PanelDatos />
        </div>
        <Enviado />
      </div>
    </>
  )
}

const Tarjeta = () => {
  const f = useCurrentFrame()
  const subida = e(f, 34, 100)
  const scroll = scrollEn(f)
  return (
    <div
      style={{
        position: 'absolute',
        left: TARJETA.x,
        top: TARJETA.y,
        width: TARJETA.w,
        height: TARJETA.h,
        borderRadius: TARJETA.r,
        backgroundColor: '#FFFFFF',
        border: '1px solid #E3DFD3',
        boxShadow: '0 44px 90px rgba(20,52,37,0.16)',
        overflow: 'hidden',
        translate: '0 ' + (1 - subida) * 1400 + 'px',
      }}
    >
      <div style={{ position: 'absolute', left: 0, top: CABECERA, width: TARJETA.w, height: VISTA_H, overflow: 'hidden' }}>
        <div style={{ translate: '0 ' + -scroll + 'px' }}>
          <HeroCarta />
          {SECCIONES.map((seccion) => (
            <Seccion key={seccion.titulo} titulo={seccion.titulo} ids={seccion.ids} />
          ))}
          <div style={{ height: 80 }} />
        </div>
      </div>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 1040,
          width: TARJETA.w,
          height: 280,
          background: 'linear-gradient(to bottom, rgba(255,255,255,0), #FFFFFF 58%)',
        }}
      />
      <CabeceraApp />
      <BarraPedido />
      <Vuelos />
      <Hoja />
    </div>
  )
}

/* ── Cierre / contacto ────────────────────────────────────────────────── */

const Contacto = ({
  icono,
  etiqueta,
  valor,
  top,
  desde,
}: {
  icono: React.ReactNode
  etiqueta: string
  valor: string
  top: number
  desde: number
}) => {
  const f = useCurrentFrame()
  const entra = e(f, desde, desde + 22)
  return (
    <div
      style={{
        position: 'absolute',
        left: 120,
        top,
        width: 840,
        display: 'flex',
        alignItems: 'center',
        gap: 26,
        opacity: entra,
        translate: '0 ' + (1 - entra) * 22 + 'px',
      }}
    >
      <div style={{ width: 58, color: CREMA, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{icono}</div>
      <div style={{ borderLeft: '1px solid rgba(255,246,229,0.22)', paddingLeft: 26 }}>
        <div style={{ fontFamily: 'jakarta', fontSize: 22, fontWeight: 700, letterSpacing: 2.4, color: 'rgba(255,246,229,0.6)' }}>
          {etiqueta}
        </div>
        <div style={{ fontFamily: 'jakarta', fontSize: 46, fontWeight: 800, color: CREMA, marginTop: 6 }}>
          {valor}
        </div>
      </div>
    </div>
  )
}

const Outro = () => {
  const f = useCurrentFrame()
  const barrido = e(f, 654, 690, EASE_MOV)
  if (f < 654) return null
  const logo = e(f, 692, 714)
  const url = e(f, 702, 728)
  const regla = e(f, 722, 748)
  return (
    <AbsoluteFill style={{ backgroundColor: VERDE, translate: '0 ' + (1 - barrido) * ALTO + 'px' }}>
      <div
        style={{
          position: 'absolute',
          top: 316,
          left: (ANCHO - 268) / 2,
          width: 268,
          height: 139,
          backgroundColor: CREMA,
          WebkitMaskImage: 'url(' + staticFile('logo.png') + ')',
          WebkitMaskSize: 'contain',
          WebkitMaskRepeat: 'no-repeat',
          WebkitMaskPosition: 'center',
          maskImage: 'url(' + staticFile('logo.png') + ')',
          maskSize: 'contain',
          maskRepeat: 'no-repeat',
          maskPosition: 'center',
          opacity: logo,
          translate: '0 ' + (1 - logo) * 20 + 'px',
        }}
      />
      <div
        style={{
          position: 'absolute',
          top: 528,
          width: '100%',
          textAlign: 'center',
          fontFamily: 'jakarta',
          fontSize: 24,
          fontWeight: 800,
          letterSpacing: 7,
          color: 'rgba(255,246,229,0.62)',
          opacity: e(f, 698, 720),
        }}
      >
        PEDÍ ONLINE
      </div>
      <div
        style={{
          position: 'absolute',
          top: 568,
          width: '100%',
          textAlign: 'center',
          fontFamily: 'anton',
          fontSize: 148,
          lineHeight: 1,
          letterSpacing: -1,
          color: '#FFF6E5',
          opacity: url,
          translate: '0 ' + (1 - url) * 24 + 'px',
        }}
      >
        CHEFSY.XYZ
      </div>
      <div
        style={{
          position: 'absolute',
          top: 742,
          width: '100%',
          textAlign: 'center',
          fontFamily: 'jakarta',
          fontSize: 46,
          fontWeight: 800,
          color: CHEDDAR,
          opacity: e(f, 712, 734),
        }}
      >
        /carta
      </div>
      <div
        style={{
          position: 'absolute',
          left: 120,
          top: 838,
          width: 840,
          height: 1,
          backgroundColor: 'rgba(255,246,229,0.22)',
          scale: regla + ' 1',
          transformOrigin: 'left center',
        }}
      />
      <Contacto icono={<IcoWhatsApp tam={44} />} etiqueta="WHATSAPP" valor="383 422 5445" top={906} desde={716} />
      <Contacto icono={<IcoInstagram tam={40} />} etiqueta="INSTAGRAM" valor="@chefsy_fastfood_" top={1078} desde={728} />
      <Contacto icono={<IcoTikTok tam={40} />} etiqueta="TIKTOK" valor="@chefsy.cta" top={1250} desde={740} />
      <div
        style={{
          position: 'absolute',
          top: 1650,
          width: '100%',
          textAlign: 'center',
          fontFamily: 'jakarta',
          fontSize: 26,
          fontWeight: 600,
          color: 'rgba(255,246,229,0.52)',
          opacity: e(f, 758, 784),
        }}
      >
        Catamarca · Delivery y retiro en local
      </div>
    </AbsoluteFill>
  )
}

/* ── Composición ──────────────────────────────────────────────────────── */

export const CartaSticky: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: FONDO }}>
      <Intro />
      <Tarjeta />
      <Pasos />
      <Outro />
      <Progreso />
    </AbsoluteFill>
  )
}
