import React from 'react'
import {
  AbsoluteFill as Fill,
  Audio,
  Composition,
  Img,
  OffthreadVideo,
  Sequence,
  registerRoot,
  staticFile,
  useCurrentFrame,
  continueRender,
  delayRender,
  cancelRender,
} from 'remotion'
import { CartaSticky } from './CartaSticky'

const ink = '#00463b',
  gold = '#ffbc1c',
  paper = '#fff4d9',
  red = '#e44423'
const src = staticFile
if (typeof document !== 'undefined') {
  for (const name of ['anton', 'marker', 'jakarta']) {
    const wait = delayRender('Fuente ' + name)
    const face = new FontFace(
      name,
      'url(' + src(name + '.woff2') + ')',
      name === 'jakarta' ? { weight: '200 800' } : {},
    )
    face
      .load()
      .then((font) => {
        document.fonts.add(font)
        continueRender(wait)
      })
      .catch(cancelRender)
  }
}
const clamp = (t: number) => Math.min(1, Math.max(0, t))
const out = (t: number) => 1 - (1 - clamp(t)) ** 4
const pop = (t: number) => 1 + 2.5 * (clamp(t) - 1) ** 3 + 1.5 * (clamp(t) - 1) ** 2
const wave = (f: number) => Math.sin((f * Math.PI) / 60)
const center = (y: number, transform = ''): React.CSSProperties => ({
  position: 'absolute',
  left: '50%',
  top: y,
  transform: 'translate(-50%,-50%) ' + transform,
})
const logo = (w: number, y: number, light = true) => (
  <Img
    src={src('logo.png')}
    style={{ ...center(y), width: w, filter: light ? 'brightness(0) invert(95%) sepia(20%)' : 'none' }}
  />
)
function Type({
  t,
  y,
  size,
  value,
  color = paper,
  angle = -5,
  hand = false,
  stretch = 1,
}: {
  t: number
  y: number
  size: number
  value: string
  color?: string
  angle?: number
  hand?: boolean
  stretch?: number
}) {
  return (
    <div
      style={{
        ...center(y, 'rotate(' + angle + 'deg) scaleX(' + stretch + ')'),
        fontFamily: hand ? 'marker' : 'anton',
        fontSize: size,
        color,
        lineHeight: 1.22,
        whiteSpace: 'pre',
        letterSpacing: hand ? -2 : -size * 0.02,
      }}
    >
      {Array.from(value).map((c, i) => {
        const p = pop((t - i * 1.35) / 18)
        return (
          <span
            key={i}
            style={{
              display: 'inline-block',
              transformOrigin: '50% 88%',
              transform:
                'translateY(' +
                (1 - p) * size * 0.55 +
                'px) rotate(' +
                (1 - p) * 16 +
                'deg) scaleY(' +
                p +
                ')',
              opacity: clamp(p * 4),
            }}
          >
            {c}
          </span>
        )
      })}
    </div>
  )
}
function Swipe({
  t,
  y,
  w,
  color = gold,
  angle = -5,
}: {
  t: number
  y: number
  w: number
  color?: string
  angle?: number
}) {
  return (
    <svg viewBox="0 0 800 90" width={w} style={center(y, 'rotate(' + angle + 'deg)')}>
      <path
        d="M16 60 Q285 6 784 36 Q413 32 129 76"
        stroke={color}
        strokeWidth="19"
        fill="none"
        strokeLinecap="round"
        pathLength="1"
        strokeDasharray="1"
        strokeDashoffset={1 - out(t / 26)}
      />
    </svg>
  )
}
function Rays({ f, color, y }: { f: number; color: string; y: number }) {
  return (
    <div
      style={{
        ...center(y, 'rotate(' + f * 0.14 + 'deg)'),
        width: 2800,
        height: 2800,
        background: 'repeating-conic-gradient(' + color + ' 0deg 8deg,transparent 8deg 20deg)',
        opacity: 0.11,
      }}
    />
  )
}
function Checks({ f, y, color, angle = 0 }: { f: number; y: number; color: string; angle?: number }) {
  return (
    <div
      style={{
        ...center(y, 'rotate(' + angle + 'deg) translateX(' + ((f * 2) % 116) + 'px)'),
        width: 1750,
        height: 116,
        background: 'repeating-conic-gradient(' + color + ' 0% 25%, transparent 0% 50%) 0 0/116px 116px',
      }}
    />
  )
}
function Mascot({ f, y, width }: { f: number; y: number; width: number }) {
  const b = pop(f / 26),
    blink = clamp(Math.abs(f - 65) / 5)
  return (
    <div
      style={{
        ...center(
          y + 720 * (1 - b) + 20 * wave(f),
          'rotate(' + (-9 + 6 * wave(f - 30)) + 'deg) scale(' + b + ')',
        ),
        width,
        height: (width * 1337) / 1200,
      }}
    >
      <Img src={src('burger-loca.webp')} style={{ width: '100%' }} />
      <svg viewBox="0 0 420 468" style={{ position: 'absolute', inset: 0, width: '100%' }}>
        {[182, 233].map((x) => (
          <g key={x}>
            <ellipse cx={x} cy={146} rx={26} ry={31} fill="#da9249" />
            <g transform={'translate(' + x + ' 146) scale(1 ' + Math.max(0.025, blink) + ')'}>
              <ellipse rx={25} ry={30} stroke="black" strokeWidth={2} fill="#fff" />
              <ellipse
                cx={12 * Math.tanh((f - 30) / 4) - 13 * out((f - 72) / 10)}
                cy={-1 - 7 * out((f - 73) / 10)}
                rx={11}
                ry={16}
              />
            </g>
            {blink < 0.2 && (
              <path d={'M' + (x - 23) + ' 146q23 5 46 0'} stroke="black" strokeWidth="4" fill="none" />
            )}
          </g>
        ))}
      </svg>
    </div>
  )
}
function Hook() {
  const f = useCurrentFrame()
  return (
    <Fill style={{ background: ink }}>
      {[7, 8, 9].map((n, i) => (
        <Sequence key={n} from={[0, 60, 150][i]} durationInFrames={[60, 90, 30][i]}>
          <OffthreadVideo
            muted
            src={src(n + '.mp4')}
            trimBefore={i === 1 ? 105 : 0}
            playbackRate={i === 1 ? 1.9 : 1}
            style={{
              width: 1080,
              height: 1920,
              transform: 'translateY(95px) scale(' + (1.13 + 0.001 * f + 0.25 * (1 - out(f / 21))) + ')',
              filter: i === 1 ? 'brightness(1.18)' : 'none',
            }}
          />
        </Sequence>
      ))}
      <Fill
        style={{
          background:
            'linear-gradient(#041310ec,#04131096 28%,transparent 46%,transparent 63%,#041310d9 87%)',
        }}
      />
      <Type t={f + 19} y={320} value="¿UNA BURGER" size={155} />
      <Type t={f - 10} y={575} value="GRATIS?" size={240} color={gold} />
      <Swipe t={f - 36} y={724} w={780} />
      {logo(243, 1490)}
    </Fill>
  )
}
function Reveal() {
  const f = useCurrentFrame()
  return (
    <Fill style={{ background: ink }}>
      <Rays f={f} y={1100} color="#4cc79d" />
      <Checks y={1700} f={f} color={gold} angle={-6} />
      <Type t={f} y={326} size={82} value="Llegaron los" hand />
      <Type t={f - 9} y={548} size={209} value="CHEFSITOS" color={gold} />
      <Mascot f={f - 17} width={815} y={1090} />
    </Fill>
  )
}
function Points() {
  const f = useCurrentFrame(),
    p = pop(f / 29)
  const count = Math.round(240 + 240 * out((f - 39) / 95))
  return (
    <Fill style={{ background: paper }}>
      <Checks f={-f} y={80} color={ink} angle={4} />
      <Type t={f} y={390} size={100} value="Con cada pedido" color={ink} hand />
      <Type t={f - 13} y={588} size={154} value="SUMÁS PUNTOS" color={ink} />
      <Swipe t={f - 35} y={718} w={833} color={red} />
      <div
        style={{
          ...center(
            1130 + (1 - p) * 970,
            'perspective(1600px) rotateZ(' +
              (5 - 3 * wave(f)) +
              'deg) rotateY(' +
              (-74 * (1 - p) + 11 * wave(f - 34)) +
              'deg)',
          ),
          width: 900,
          height: 565,
          borderRadius: 55,
          overflow: 'hidden',
          background: 'linear-gradient(115deg,#ffe991,#ffb618 56%,#ffe691)',
          boxShadow: '0 12px 0 #a45400,0 42px 60px #43200038',
          color: '#301a00',
          fontFamily: 'jakarta',
          fontWeight: 800,
        }}
      >
        <div style={{ position: 'absolute', left: 54, top: 34, fontSize: 48 }}>Chefsy Club</div>
        <div style={{ position: 'absolute', right: 54, top: 44, fontSize: 32, letterSpacing: 5 }}>SOCIO</div>
        <Img
          src={src('burger-loca.webp')}
          style={{ width: 420, position: 'absolute', top: 105, right: -28, transform: 'rotate(12deg)' }}
        />
        <div style={{ position: 'absolute', left: 54, top: 153, fontSize: 42 }}>Tus Chefsitos</div>
        <div
          style={{
            position: 'absolute',
            left: 44,
            top: 169,
            fontSize: 194,
            letterSpacing: -10,
            transform: 'scale(' + (1 + 0.08 * Math.sin(Math.PI * clamp((f - 38) / 55))) + ')',
          }}
        >
          {count}
        </div>
        <div
          style={{
            position: 'absolute',
            left: 56,
            bottom: 46,
            fontFamily: 'monospace',
            letterSpacing: 5,
            fontSize: 34,
          }}
        >
          0001 0042 0126
        </div>
        <Fill
          style={{
            background: 'linear-gradient(106deg,transparent 23%,#fff6 45%,transparent 60%)',
            transform: 'translateX(' + (-120 + 250 * clamp((f - 30) / 95)) + '%)',
          }}
        />
      </div>
    </Fill>
  )
}
function Prize({ index: i }: { index: number }) {
  const f = useCurrentFrame(),
    p = pop((f - 2) / 24),
    end = i === 0 ? 150 : 120
  const bg = [gold, ink, paper][i],
    color = [ink, paper, ink][i],
    accent = [red, gold, red][i]
  const w = [895, 1160, 1120][i]
  const shift = (1 - p) * 1360 * (i === 1 ? -1 : 1)
  return (
    <Fill style={{ background: bg }}>
      <div
        style={{
          ...center(1110, 'scale(' + (0.15 + 0.85 * out(f / 21)) + ')'),
          width: 1000,
          height: 1000,
          borderRadius: '50%',
          background: accent,
        }}
      />
      <div
        style={{
          ...center(1110, 'rotate(' + f * 0.25 + 'deg)'),
          width: 937,
          height: 937,
          borderRadius: '50%',
          border: '7px dashed ' + bg,
          opacity: 0.8,
        }}
      />
      <Type
        t={f + 6}
        y={i === 0 ? 310 : 278}
        size={[84, 96, 88][i]}
        hand
        value={['Canjealos por', 'Promos de', 'Y también'][i]}
        color={color}
      />
      <Type
        t={f - 2}
        y={i === 0 ? 520 : 488}
        value={['HAMBURGUESAS', 'LOMOS', 'ZAPPINGS'][i]}
        size={[151, 231, 216][i]}
        color={color}
      />
      {i > 0 && f < 20 && (
        <Img
          src={src(i === 1 ? 'burger.webp' : 'lomo.webp')}
          style={{
            ...center(
              1150,
              'translateX(' +
                (i === 1 ? 1 : -1) * 1470 * clamp(f / 18) ** 1.6 +
                'px) rotate(' +
                (-5 + f * 1.8) +
                'deg)',
            ),
            width: i === 1 ? 995 : 1240,
          }}
        />
      )}
      <Img
        src={src(['burger', 'lomo', 'zapping'][i] + '.webp')}
        style={{
          ...center(
            (i === 0 ? 1125 : 1175) + 18 * wave(f),
            'translateX(' +
              shift +
              'px) rotate(' +
              ((1 - p) * 35 + [-7, 3, 6][i] + 4 * wave(f - 25)) +
              'deg) scale(' +
              (1 + (0.07 * f) / end + (i === 2 ? 0.35 : 0.048) * clamp((f - end + 13) / 13) ** 3) +
              ')',
          ),
          width: w,
          filter: 'drop-shadow(0 23px 0 #08211655)',
        }}
      />
      <Checks f={i === 1 ? -f : f} y={1770} color={color} angle={-4} />
    </Fill>
  )
}
function Extras() {
  const f = useCurrentFrame()
  return (
    <Fill style={{ background: gold }}>
      <Rays color={paper} f={-f} y={970} />
      <Type t={f + 5} y={433} value="EXTRAS GRATIS" size={151} color={ink} />
      <Img
        src={src('papas-icon.png')}
        style={{
          ...center(980, 'rotate(' + (-11 + wave(f) * 7) + 'deg) scale(' + pop(f / 25) + ')'),
          width: 780,
        }}
      />
      <Type t={f - 16} y={1450} value="Papas o un pote de mayo" size={66} color={ink} hand />
      <Swipe t={f - 40} y={1531} w={562} color={red} />
    </Fill>
  )
}
function Close() {
  const f = useCurrentFrame()
  return (
    <Fill style={{ background: ink }}>
      <Rays f={f} color="#47c49a" y={810} />
      <div style={{ transform: 'scale(' + pop((f + 4) / 22) + ')', height: 820 }}>{logo(443, 406)}</div>
      <Mascot f={f - 3} y={861} width={583} />
      <Type t={f - 13} y={1240} value="CREÁ TU CUENTA" size={132} angle={-3} />
      <div
        style={{
          ...center(1440, 'rotate(-3deg) scale(' + pop((f - 29) / 22) + ')'),
          background: gold,
          color: ink,
          fontFamily: 'jakarta',
          fontWeight: 800,
          fontSize: 67,
          padding: '10px 38px 22px',
          letterSpacing: -2,
        }}
      >
        chefsy.xyz/chefsitos
      </div>
      <Checks f={f} y={1735} color={gold} angle={-3} />
    </Fill>
  )
}
const cuts = [0, 180, 330, 510, 660, 780, 900, 1020, 1200]
function Reel() {
  const f = useCurrentFrame()
  return (
    <Fill style={{ background: ink }}>
      <Audio src={src('club.wav')} />
      {[
        <Hook key="hook" />,
        <Reveal key="club" />,
        <Points key="card" />,
        ...[0, 1, 2].map((i) => <Prize key={i} index={i} />),
        <Extras key="fries" />,
        <Close key="cta" />,
      ].map((node, i) => (
        <Sequence key={i} from={cuts[i]} durationInFrames={cuts[i + 1] - cuts[i]}>
          {node}
        </Sequence>
      ))}
      {cuts.slice(1, -1).map((cut, i) => {
        const t = f - cut
        if (Math.abs(t) > 11 || i === 3 || i === 4) return null
        return (
          <div
            key={cut}
            style={{
              ...center(960 + (2070 * t) / 11, 'rotate(-11deg)'),
              background: i % 2 ? ink : gold,
              height: 2450,
              width: 2000,
            }}
          >
            <Checks f={t} y={100} color={i % 2 ? gold : ink} />
            <Checks f={t} y={2350} color={i % 2 ? gold : ink} />
          </div>
        )
      })}
      <Img
        src={src('paper.jpg')}
        style={{ position: 'absolute', width: 1080, height: 1920, opacity: 0.066, pointerEvents: 'none' }}
      />
    </Fill>
  )
}
const Root = () => (
  <>
    <Composition id="Chefsitos" component={Reel} durationInFrames={1200} width={1080} height={1920} fps={60} />
    <Composition id="CartaSticky" component={CartaSticky} durationInFrames={900} width={1080} height={1920} fps={30} />
  </>
)
registerRoot(Root)
