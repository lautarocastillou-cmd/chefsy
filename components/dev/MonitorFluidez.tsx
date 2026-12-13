'use client'
import { useEffect, useState, type MutableRefObject } from 'react'
import { resumirCuadros, type Calidad } from '@/lib/fluidez'

type Props={
  calidad:Calidad
  cerrar:()=>void
  renders:MutableRefObject<number[]>
}

export default function MonitorFluidez({calidad,cerrar,renders}:Props){
  const [muestra,actualizar]=useState<ReturnType<typeof resumirCuadros>>(null)
  const [react,tiempoReact]=useState<number|null>(null)
  const [derecha,mover]=useState(true)
  useEffect(()=>{
    const muestrasReact=renders.current
    let solicitud=0,ultimo=0,inicio=0
    const intervalos:number[]=[]
    function cuadro(t:number){
      if(!inicio)inicio=t
      if(ultimo)intervalos.push(t-ultimo)
      ultimo=t
      if(t-inicio>=2000){
        actualizar(resumirCuadros(intervalos))
        const tiempos=muestrasReact.splice(0)
        tiempoReact(tiempos.length?Math.max(...tiempos):null)
        inicio=t
        intervalos.length=0
      }
      solicitud=requestAnimationFrame(cuadro)
    }
    function reiniciar(){
      cancelAnimationFrame(solicitud)
      intervaloReset()
      if(!document.hidden)solicitud=requestAnimationFrame(cuadro)
    }
    function intervaloReset(){
      inicio=ultimo=0
      intervalos.length=0
      muestrasReact.length=0
    }
    reiniciar()
    document.addEventListener('visibilitychange',reiniciar)
    return ()=>{
      cancelAnimationFrame(solicitud)
      document.removeEventListener('visibilitychange',reiniciar)
      intervaloReset()
    }
  },[renders])
  return <aside aria-label="Monitor de rendimiento" className={'fixed z-[99999] bottom-20 md:bottom-3 rounded-xl bg-slate-950 text-white border border-slate-700 text-xs p-3 tabular-nums print:hidden '+(derecha?'right-3':'left-3')}>
    <div className="flex gap-4 items-center justify-between">
      <b className="text-emerald-300">{muestra?.fps??'…'} FPS · {calidad}</b>
      <button aria-label="Cambiar de lado" onClick={()=>mover(!derecha)}>↔</button>
      <button aria-label="Cerrar monitor" onClick={cerrar}>✕</button>
    </div>
    {muestra&&<div className="mt-2 space-y-1">
      <p>Cuadro medio {muestra.media} ms · P95 {muestra.p95} ms</p>
      <p>Cuadros de más de 50 ms · {muestra.lentos} en 2 s</p>
      {react!==null&&<p>Render React máx. · {react.toFixed(1)} ms</p>}
    </div>}
  </aside>
}
