import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { limites,validarLimites,liquidacion } from '@/lib/despacho'
import { notificarCambioPedido } from '@/lib/pedidos-broadcast'
import { invalidarCache } from '@/lib/cache-servidor'
import { enviarNotificacionCadete } from '@/lib/webpush'
import type { Pedido } from '@/tipos'
import {createHash,randomUUID} from 'node:crypto'
const fallo=(error:string,status=400)=>Response.json({error},{status})
const falta=()=>fallo('Falta instalar la migración 023 de despacho.',503)
type Db=ReturnType<typeof obtenerSupabaseAdmin>
async function resumen(db:Db,fecha:string,turno:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(fecha)||!['noche','mediodia'].includes(turno)) throw Error()
  const [p,e,c,r]=await Promise.all([
    db.from('pedidos').select('id,cadete_id,cadete_nombre,total,costoEnvio,metodoPago,pago_confirmado,montoTransferencia,montoEfectivo,montoTarjeta,estado,es_prueba')
      .eq('fecha',fecha).eq('turno_tipo',turno).eq('tipoEntrega','delivery').neq('estado','cancelado').order('id'),
    db.from('cadetes_pagos_extras').select('cadete_id,cadete_nombre,monto').eq('fecha',fecha).eq('turno_tipo',turno),
    db.from('configuracion_operativa').select('prioridades').eq('id',1).maybeSingle(),
    db.from('despacho_cierres').select('*').eq('fecha',fecha).eq('turno',turno)
  ])
  if(p.error||e.error||c.error||p.data.length>=1000||e.data.length>=1000)throw Error()
  if(r.error)return null
  const pedidos=p.data.filter(x=>!x.es_prueba) as Pedido[]
  const ids=new Set([...pedidos,...e.data].map(x=>x.cadete_id?.toLowerCase()).filter(Boolean) as string[])
  for(const cierre of r.data)ids.add(cierre.cadete)
  return Array.from(ids).map(id=>{
    const filas=pedidos.filter(x=>x.cadete_id?.toLowerCase()===id)
    const entregados=filas.filter(x=>x.estado==='entregado')
    const extras=e.data.filter(x=>x.cadete_id?.toLowerCase()===id)
    const actual=liquidacion(entregados,Number(c.data?.prioridades?.montoBaseCadete??4000),extras.reduce((s,x)=>s+Number(x.monto),0),0)
    const version=createHash('sha256').update(JSON.stringify([filas,actual])).digest('hex')
    return {id,nombre:filas[0]?.cadete_nombre||extras[0]?.cadete_nombre||id,actual,version,
      pendientes:filas.length-entregados.length,cierre:r.data.find(x=>x.cadete===id)??null}
  })
}
export async function GET(req:Request){
  const sesion=await obtenerSesion()
  if(sesion?.rol!=='admin')return fallo('Solo administración',403)
  const q=new URL(req.url).searchParams
  const db=obtenerSupabaseAdmin()
  try{
    if(q.has('fecha')){
      const filas=await resumen(db,q.get('fecha')!,q.get('turno')||'')
      return filas?Response.json(filas):falta()
    }
    if(q.has('historial')){
      const {data,error}=await db.from('despacho_eventos').select('*').order('id',{ascending:false}).limit(50)
      return error?falta():Response.json(data)
    }
    const {data,error}=await db.from('despacho_ajustes').select('limites').eq('id',1).maybeSingle()
    return error?falta():Response.json(validarLimites(data?.limites)?data?.limites:limites)
  }catch{return fallo('No se pudo calcular el turno completo.',503)}
}
export async function POST(req:Request){
  const sesion=await obtenerSesion()
  if(sesion?.rol!=='admin')return fallo('Solo administración',403)
  const db=obtenerSupabaseAdmin()
  try{
    const b=await req.json()
    const {accion,fecha,turno}=b
    const cadete=String(b.cadete||'').trim().toLowerCase()
    let datos:Record<string,unknown>
    let ids:string[]=[]
    const operacion=randomUUID()
    if(accion==='ajustes'){
      if(!validarLimites(b.limites))return fallo('Revisá los umbrales.')
      datos=Object.fromEntries(Object.keys(limites).map(k=>[k,b.limites[k]]))
    }else if(accion==='cerrar'){
      const fila=(await resumen(db,fecha,turno))?.find(f=>f.id===cadete)
      if(!fila||fila.cierre||fila.version!==b.version||fila.pendientes||fila.actual.verificar)
        return fallo('Hay cambios o pedidos pendientes. Actualizá el turno.',409)
      if(!Number.isSafeInteger(b.adelanto)||b.adelanto<0||b.adelanto>fila.actual.total)return fallo('Adelanto inválido.')
      datos={fecha,turno,cadete,resumen:{...fila.actual,version:fila.version,adelanto:b.adelanto,pendiente:fila.actual.total-b.adelanto}}
    }else if(accion==='reabrir'){
      if(typeof b.motivo!=='string'||!b.motivo.trim()||b.motivo.length>250)return fallo('Indicá el motivo.')
      datos={fecha,turno,cadete,motivo:b.motivo}
    }else if(accion==='deshacer'){
      const {data}=await db.from('despacho_eventos').select('detalle').eq('operador',sesion.usuario).eq('accion','asignar')
        .eq('detalle->>operacion',String(b.operacion)).maybeSingle()
      if(!data)return fallo('Asignación no disponible.',409)
      datos=data.detalle
      ids=data.detalle.pedidos.map((x:{id:string})=>x.id)
    }else if(accion==='asignar'||accion==='salir'){
      if(!cadete||!Array.isArray(b.pedidos)||!b.pedidos.length||b.pedidos.length>12)return fallo('Seleccioná hasta 12 pedidos.')
      ids=b.pedidos.map((x:{id:string})=>x.id)
      if(new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||id.length>120))return fallo('Selección inválida.')
      const {data}=await db.from('pedidos').select('id,cadete_id,cadete_nombre,orden_entrega').in('id',ids)
      if(!data||ids.some((id,i)=>!data.some(x=>x.id===id&&x.cadete_id===b.pedidos[i].anterior)))
        return fallo('Cambió una asignación. Actualizá los pedidos.',409)
      datos={operacion,cadete,pedidos:ids.map(id=>{
        const x=data.find(p=>p.id===id)!
        return {id,anterior:x.cadete_id,nombre:x.cadete_nombre,orden:x.orden_entrega}
      })}
    }else return fallo('Acción inválida.')
    const {error}=await db.rpc('operar_despacho',{operador_id:sesion.usuario,accion_id:accion,datos})
    if(error)return ['PGRST202','42883'].includes(error.code)?falta():fallo('No se aplicó la operación. Actualizá y revisá el estado del turno.',409)
    if(ids.length){
      invalidarCache('torre_control')
      invalidarCache('pedidos:')
      // Al deshacer, el destino original está en el evento persistido, no en el body.
      const pedidos = datos.pedidos as { anterior?: string | null }[]
      const cadetesGps = typeof datos.cadete === 'string' && pedidos.length === ids.length
        ? [datos.cadete, ...pedidos.map(p => p.anterior)] : undefined
      await Promise.allSettled(ids.map(id=>notificarCambioPedido(id,'update',{ cadetesGps })))
      if(accion!=='deshacer')await enviarNotificacionCadete(cadete,'Despacho actualizado',ids.length+' pedido(s) en tu recorrido.').catch(()=>{})
    }
    return Response.json({ok:true,operacion})
  }catch{return fallo('No se pudo confirmar. Revisá el historial antes de repetir.',503)}
}
