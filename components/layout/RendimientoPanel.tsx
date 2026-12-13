'use client'
import { Profiler, useEffect, useRef, useState, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import {usePathname} from 'next/navigation'
import {detectarDispositivoModesto} from '@/hooks/useAnimacionesSuaves'
import {perfilGrafico,type Calidad} from '@/lib/fluidez'

const Monitor=dynamic(()=>import('@/components/dev/MonitorFluidez'),{ssr:false})

export default function RendimientoPanel({children,admin}:{children:ReactNode;admin:boolean}){
  const [calidad,aplicar]=useState<Calidad>('normal')
  const [activo,activar]=useState(false)
  const renders=useRef<number[]>([])
  const pagina=usePathname()
  useEffect(()=>{
    const params=new URLSearchParams(location.search)
    const movimiento=matchMedia('(prefers-reduced-motion: reduce)')
    const conexion=(navigator as Navigator&{connection?:EventTarget}).connection
    function configurar(){
      const valor=perfilGrafico(params.get('rendimiento'),detectarDispositivoModesto(),movimiento.matches)
      document.documentElement.dataset.calidadPanel=valor
      aplicar(valor)
      window.dispatchEvent(new Event('chefsy-calidad'))
    }
    configurar()
    movimiento.addEventListener('change',configurar)
    conexion?.addEventListener('change',configurar)
    return ()=>{
      delete document.documentElement.dataset.calidadPanel
      movimiento.removeEventListener('change',configurar)
      conexion?.removeEventListener('change',configurar)
    }
  },[pagina])
  useEffect(()=>{
    if(!admin){activar(false);return}
    activar(new URLSearchParams(location.search).get('fps')==='1')
    const tecla=(e:KeyboardEvent)=>{
      if(e.altKey&&e.shiftKey&&e.code==='KeyF'&&!e.repeat){
        e.preventDefault()
        activar(v=>!v)
      }
    }
    window.addEventListener('keydown',tecla)
    return ()=>window.removeEventListener('keydown',tecla)
  },[admin])
  return <>
    <Profiler id="panel" onRender={(_,__,ms)=>{
      if(admin&&activo&&!document.hidden&&renders.current.length<1000)renders.current.push(ms)
    }}>{children}</Profiler>
    {admin&&activo&&<Monitor calidad={calidad} renders={renders} cerrar={()=>activar(false)}/>}
  </>
}
