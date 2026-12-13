/** Comparte únicamente el aviso de invalidación. Cada pantalla obtiene los datos con su sesión. */
export function compartirSenal(nombre:string,suscribir:(avisar:()=>void)=>()=>void,actualizar:()=>void) {
  if(!navigator.locks || typeof BroadcastChannel==='undefined') return suscribir(actualizar)
  let canal:BroadcastChannel
  try {canal=new BroadcastChannel(nombre)} catch {return suscribir(actualizar)}
  const ctrl=new AbortController()
  let cerrar:(()=>void)|undefined
  let liberar:(()=>void)|undefined
  canal.onmessage=()=>actualizar()
  void navigator.locks.request(nombre,{signal:ctrl.signal},async()=>{
    if(ctrl.signal.aborted)return
    cerrar=suscribir(()=>{
      if(ctrl.signal.aborted)return
      canal.postMessage('actualizar')
      actualizar()
    })
    await new Promise<void>(resolver=>{liberar=resolver})
  }).catch(()=>{if(!ctrl.signal.aborted)cerrar=suscribir(actualizar)})
  return ()=>{
    ctrl.abort()
    cerrar?.()
    liberar?.()
    canal.close()
  }
}
