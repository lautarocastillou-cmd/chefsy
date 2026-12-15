'use client'

import { memo, useEffect, useRef, useState, type ReactNode } from 'react'

// Un solo observador para toda la página. El navegador también recorta la
// ventana al contenedor con scroll que corresponda (panel o pantalla).
const cambios = new Map<Element,(visible:boolean)=>void>()
let observador: IntersectionObserver | undefined

function observar(nodo:HTMLElement, cambio:(visible:boolean)=>void){
  if(typeof IntersectionObserver==='undefined'){
    cambio(true)
    return
  }
  if(!observador){
    observador=new IntersectionObserver(entradas=>{
      for(const entrada of entradas)cambios.get(entrada.target)?.(entrada.isIntersecting)
    },{rootMargin:'900px 0px',scrollMargin:'900px 0px'} as IntersectionObserverInit)
  }
  cambios.set(nodo,cambio)
  observador.observe(nodo)
  return ()=>{
    observador?.unobserve(nodo)
    cambios.delete(nodo)
    if(!cambios.size){observador?.disconnect();observador=undefined}
  }
}

function Celda<T>({inicial,completa,altura,children,dato,indice}:{
  inicial:boolean; completa:boolean; altura:number
  dato:T; indice:number; children:(dato:T,indice:number)=>ReactNode
}){
  const nodo=useRef<HTMLDivElement>(null)
  const [visible,mostrar]=useState(inicial)
  const [alto,medir]=useState(altura)
  useEffect(()=>{
    const elemento=nodo.current
    if(!elemento||completa)return
    let cerca=inicial
    const actualizar=(valor:boolean)=>{
      cerca=valor
      if(!valor && elemento.firstChild){
        if(elemento.matches(':focus-within')||elemento.querySelector('[data-conservar="true"],[aria-expanded="true"]'))return
        const altoActual=elemento.offsetHeight
        if(altoActual)medir(altoActual)
      }
      mostrar(valor)
    }
    const salir=()=>{if(!cerca)queueMicrotask(()=>{if(!cerca&&elemento.isConnected)actualizar(false)})}
    elemento.addEventListener('focusout',salir)
    const quitar=observar(elemento,actualizar)
    return ()=>{quitar?.();elemento.removeEventListener('focusout',salir)}
  },[inicial,completa])
  const montada=completa||visible
  return <div ref={nodo} className="min-w-0 grid" tabIndex={montada?undefined:0} onFocus={()=>mostrar(true)} style={montada?undefined:{height:alto}}>
    {montada?children(dato,indice):null}
  </div>
}

const CeldaMemo = memo(Celda) as typeof Celda

export default function ListaPorVentana<T extends {id:string}>({datos,altura,children}:{
  datos:readonly T[]
  altura:number
  children:(dato:T,indice:number)=>ReactNode
}){
  const [completa,cambiar]=useState(false)
  useEffect(()=>{
    if(datos.length<=32)return
    const antes=()=>cambiar(true)
    const despues=()=>cambiar(false)
    window.addEventListener('beforeprint',antes)
    window.addEventListener('afterprint',despues)
    return ()=>{
      window.removeEventListener('beforeprint',antes)
      window.removeEventListener('afterprint',despues)
    }
  },[datos.length])
  return <>{datos.map((dato,i)=>
    <CeldaMemo key={dato.id} completa={completa||datos.length<=32} inicial={i<12}
      altura={altura} dato={dato} indice={i}>{children}</CeldaMemo>
  )}</>
}
