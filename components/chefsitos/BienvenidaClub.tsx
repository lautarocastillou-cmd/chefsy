import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import css from './BienvenidaClub.module.css'

export default function BienvenidaClub({ nombre, terminar }: { nombre: string | null; terminar: () => void }) {
  const modal = useRef<HTMLDialogElement>(null)
  const tarjeta = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const dialogo = modal.current!
    const marco = tarjeta.current!
    dialogo.showModal()
    const mover = window.matchMedia('(prefers-reduced-motion: no-preference)').matches
    const revelar = window.setTimeout(() => {
      marco.innerHTML = '<img src="/rafa-hola.gif" alt="" width="200" height="150" />'
      if (!mover) return
      navigator.vibrate?.(18)
      marco.animate([
        { opacity: 0, transform: 'translate(-50%, 20%) scale(.6) rotate(-9deg)' },
        { opacity: 1, transform: 'translateX(-50%)' },
      ], { duration: 500, easing: 'cubic-bezier(.18,.85,.25,1.08)' })
    }, mover ? 1750 : 0)
    const fin = window.setTimeout(() => dialogo.close(), mover ? 3800 : 2300)
    return () => {
      clearTimeout(revelar)
      clearTimeout(fin)
      dialogo.close()
    }
  }, [])

  const primero = nombre?.trim().split(/\s+/)[0]
  return <dialog ref={modal} className={css.escena} aria-labelledby="saludo-club"
    onClose={e => { if (!e.currentTarget.open) terminar() }}>
    <div className={css.fondo}/>
    <div className={css.saludo}>
      <div className={css.gorro} aria-hidden="true">
        {Array.from({ length: 26 }, (_, i) => <i key={i} style={{
          '--angulo': (i * 137.5) + 'deg', '--radio': (75 + i % 6 * 22) + 'px',
          background: ['#ffbb28','#fff1c7','#35d78c','#ff7046'][i % 4],
          animationDelay: (930 + i % 4 * 46) + 'ms',
        } as CSSProperties}/>)}
        <svg viewBox="0 0 140 125" fill="none">
          <defs>
            <radialGradient id="masa" cx=".35" cy=".2" r=".85">
              <stop stopColor="white"/><stop offset=".62" stopColor="#fff4df"/><stop offset="1" stopColor="#dba66a"/>
            </radialGradient>
            <linearGradient id="banda">
              <stop stopColor="#dc7914"/><stop offset=".32" stopColor="#ffdc68"/><stop offset="1" stopColor="#f3940d"/>
            </linearGradient>
          </defs>
          <path fill="url(#masa)" d="M30 78C-8 67 6 18 41 28C51 -3 93 -2 102 28C137 20 146 69 110 78L106 104H34Z"/>
          <path d="M43 35Q50 16 69 17" stroke="white" strokeWidth="7" strokeLinecap="round"/>
          <path d="M48 58Q61 68 60 94H52ZM92 58Q79 68 80 94H88Z" fill="#ac6538" opacity=".24"/>
          <path fill="url(#banda)" d="M30 89Q70 81 110 89V107Q70 121 30 107Z"/>
          <path d="M36 92Q70 86 104 92" stroke="#fff1ac" strokeWidth="3" strokeLinecap="round"/>
        </svg>
      </div>
      <h1 id="saludo-club" className="cf-titulo">¡Bienvenido{primero && <>, <b>{primero}</b></>}!</h1>
      <p>Ya sos parte de Chefsitos.</p>
      <span>Cada pedido te acerca a tu próxima recompensa.</span>
    </div>
    <div ref={tarjeta} aria-hidden="true" className={css.pase}/>
    <button type="button" onClick={() => modal.current?.close()}>Continuar</button>
  </dialog>
}
