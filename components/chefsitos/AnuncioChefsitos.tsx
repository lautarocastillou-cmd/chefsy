'use client'

import Image from 'next/image'
import Link from 'next/link'
import { ArrowRight, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import css from './AnuncioChefsitos.module.css'

const CLAVE = 'chefsy:anuncio-chefsitos:visto'
let vistoEnMemoria = false

function yaVisto() {
  if (vistoEnMemoria) return true
  try {
    return localStorage.getItem(CLAVE) === '1'
  } catch {
    return false
  }
}

export default function AnuncioChefsitos() {
  const [texto, mostrar] = useState('')

  useEffect(() => {
    if (yaVisto()) return
    const control = new AbortController()
    const consultar = async () => {
      try {
        const res = await fetch('/api/puntos/anuncio', { cache: 'no-store', signal: control.signal })
        if (!res.ok) return
        const anuncio = await res.json()
        if (control.signal.aborted || !anuncio.texto || yaVisto()) return
        mostrar(anuncio.texto)
      } catch {
        // Una falla de red no debe interrumpir la carta ni marcar el anuncio como visto.
      }
    }
    void consultar()
    return () => control.abort()
  }, [])

  return texto ? <CartelChefsitos texto={texto} cerrar={() => mostrar('')} /> : null
}

export function CartelChefsitos({ texto, cerrar, previa = false }: {
  texto: string
  cerrar: () => void
  previa?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialogo = ref.current
    if (!dialogo) return
    dialogo.showModal()
    if (!previa) {
      vistoEnMemoria = true
      try {
        localStorage.setItem(CLAVE, '1')
      } catch {
        // Si el navegador bloquea el almacenamiento, recordar durante la navegación.
      }
    }
    return () => dialogo.close()
  }, [previa])

  return (
    <dialog
      ref={ref}
      className={css.cartel}
      aria-labelledby="anuncio-chefsitos-titulo"
      aria-describedby="anuncio-chefsitos-regla"
      onCancel={cerrar}
      onClick={e => { if (e.target === e.currentTarget) cerrar() }}
    >
      <div className={css.contenido}>
        <button type="button" className={css.cerrar} onClick={cerrar} aria-label="Cerrar anuncio">
          <X size={21} />
        </button>
        <h2 id="anuncio-chefsitos-titulo" className={css.portada}>
          <Image unoptimized loading="eager" src="/chefsitos-portada.webp" alt="Llegaron los Chefsitos" width={810} height={1020} />
        </h2>
        <div className={css.detalle} id="anuncio-chefsitos-regla">
          <strong>{texto}</strong>
          <p>Los recibís cuando te entregamos el pedido. Canjealos por hamburguesas, promos de lomos, zappings y más.</p>
          {previa ? (
            <button className={css.accion} type="button" onClick={cerrar}>Cerrar vista previa</button>
          ) : (
            <Link href="/chefsitos" prefetch={false} className={css.accion} onClick={cerrar}>
              Ir a Chefsitos <ArrowRight size={19} />
            </Link>
          )}
          <button type="button" className={css.seguir} onClick={cerrar}>Seguir viendo la carta</button>
        </div>
      </div>
    </dialog>
  )
}
