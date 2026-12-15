import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { fechaValida, completarClub, validarClub } from '@/lib/club-chefsitos'
import { normalizarTelefono, obtenerConfigPuntos } from '@/lib/puntos-servidor'

let compatibilidadHasta=0
async function consultarClub(buscar:string,pagina:number,seccion:string) {
  const db=obtenerSupabaseAdmin()
  if(Date.now()>=compatibilidadHasta){
    const resultado=await db.rpc('club_consulta',{buscar,pagina,seccion})
    if(!['PGRST202','42883'].includes(resultado.error?.code??'')) return resultado
    compatibilidadHasta=Date.now()+600_000
  }
  return db.rpc('club_panel',{buscar,pagina})
}

const responder = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
const fallo = (error:string, status = 400) => responder({error},status)

export async function POST(request: Request) {
  const sesion = await obtenerSesion()
  if (sesion?.rol !== 'admin') return fallo('Acceso reservado.',403)
  try {
    const b = await request.json().catch(() => null)
    if (!b || typeof b.accion !== 'string') return fallo('Solicitud incompleta.')
    const db = obtenerSupabaseAdmin()
    const actor = sesion.usuario
    if (b.accion === 'altaSocio' || b.accion === 'buscarSocios' || b.accion === 'detalleSocio') {
      const faltaMigracion = () => fallo('Falta aplicar la migración 026 de Socios en Supabase.',503)
      if (b.accion === 'altaSocio') {
        const tel = typeof b.telefono==='string' && /^[+0-9 ().-]{10,30}$/.test(b.telefono) ? normalizarTelefono(b.telefono) : null
        const cliente = typeof b.nombre==='string' ? b.nombre.trim().replace(/\s+/g,' ') : ''
        if (!tel || cliente.length<2 || cliente.length>60) return fallo('Revisá el nombre y el WhatsApp con código de área.')
        const {data,error} = await db.rpc('club_alta_manual',{tel,cliente,actor})
        if (error?.message==='SOCIO_EXISTENTE') return responder({existente:true,telefono:tel},409)
        if (error?.code==='PGRST202') return faltaMigracion()
        if (error) throw error
        return responder({numero:data},201)
      }
      const detalle = b.accion==='detalleSocio'
      const buscar = String(b.buscar??'').trim().slice(0,80)
      const pagina = b.pagina??0
      const filtro = b.filtro??'todos'
      if (detalle && !/^[A-F0-9]{12}$/.test(b.numero)) return fallo('Número de socio inválido.')
      if (!Number.isInteger(pagina) || pagina<0 || pagina>100000 ||
        !['todos','manual','pendiente','sinPin'].includes(filtro)) return fallo('Revisá los filtros.')
      const {data,error} = await (detalle
        ? db.rpc('club_detalle_socio',{num:b.numero})
        : db.rpc('club_buscar_socios',{buscar,pagina,filtro})).abortSignal(request.signal)
      if (error?.code==='PGRST202') {
        // Durante el despliegue se puede seguir consultando la ficha anterior.
        const previo=await consultarClub(detalle?b.numero:buscar,pagina,'socios')
        if (previo.error) return faltaMigracion()
        if (!detalle) return responder({socios:previo.data.socios,total:previo.data.total,anterior:true})
        const socio=previo.data.socios.find((s:{numero:string})=>s.numero===b.numero)
        return socio ? responder(socio) : fallo('No encontramos ese socio.',404)
      }
      if (error) throw error
      return data ? responder(data) : fallo('No encontramos ese socio.',404)
    }
    if (b.accion === 'objetivo') {
      const tel = normalizarTelefono(b.telefono)
      if (!tel || (b.premio !== null && (typeof b.premio !== 'string' || !b.premio || b.premio.length>160)))
        return fallo('Revisá los datos del objetivo.')
      const {data,error} = await db.rpc('club_perfil',{tel,elegir:true,premio:b.premio})
      if (error || !data) return fallo('El objetivo ya no está disponible.',409)
      return responder({...data,cadaPesos:(await obtenerConfigPuntos()).cadaPesos})
    }
    if (b.accion === 'guardar') {
      const mensaje = validarClub(b.config)
      if (mensaje || !Number.isSafeInteger(b.version)) return fallo(mensaje || 'Revisión inválida.')
      if (b.config.adjuntar || b.config.avanzados || b.config.temporadas || b.config.reglasPremios) {
        const estado=await db.rpc('club_motor_disponible')
        const motor=['PGRST202','42883'].includes(estado.error?.code??'')
          ? await db.rpc('club_panel',{buscar:'',pagina:0})
          : estado
        if (motor.error) return fallo('No se pudo verificar la versión del club. Reintentá sin descartar los cambios.',503)
        if (motor.data!==true && !motor.data?.motor) return fallo('Instalá la migración 019 antes de activar las reglas nuevas.',409)
      }
      const {error} = await db.rpc('club_guardar',{datos:b.config,revision:b.version,actor})
      if (error?.message === 'REVISION') return fallo('Otro administrador guardó cambios. Actualizá el panel antes de editar.',409)
      if (error) throw error
      return responder({ok:true})
    }
    if (b.accion === 'ficha') {
      const {numero,cumple,invita,verificado,motivo} = b
      if (typeof numero !== 'string' || !/^[A-F0-9]{12}$/.test(numero) ||
        typeof cumple !== 'string' || (cumple && !fechaValida('2000-'+cumple)) ||
        typeof invita !== 'string' || (invita && !/^[A-F0-9]{12}$/.test(invita)) ||
        typeof verificado !== 'boolean' || typeof motivo !== 'string' ||
        motivo.trim().length<3 || motivo.length>180) return fallo('Revisá la ficha y el motivo.')
      const {error} = await db.rpc('club_ficha',{num:numero,cumpleanos:cumple||null,invita:invita||null,
        confirmado:verificado,actor,motivo:motivo.trim()})
      if (error?.message==='INVITACION') return fallo('Usá un socio con WhatsApp verificado, antes de la primera compra. La invitación se registra una sola vez.')
      if (error) throw error
      return responder({ok:true})
    }
    if (b.accion !== 'panel') return fallo('Operación desconocida.')
    const buscar = String(b.buscar ?? '').trim().slice(0,80)
    const pagina = Number(b.pagina ?? 0)
    if (!Number.isInteger(pagina) || pagina<0 || pagina>100000) return fallo('Página inválida.')
    const seccion=b.seccion==='socios'||b.seccion==='versiones'?b.seccion:'panel'
    const {data,error}=await consultarClub(buscar,pagina,seccion)
    if (error) {
      const codigo = error.code || 'CONEXION'
      console.error('[club_panel]', codigo)
      if (codigo==='PGRST202') return fallo('Supabase no encuentra la función club_panel. Revisá la instalación del club y la caché del esquema.',503)
      if (codigo==='57014') return fallo('La consulta del club superó el tiempo de espera. Reintentá en unos segundos.',504)
      return fallo('No se pudo consultar el club ('+codigo+').',503)
    }
    if (seccion==='socios' && data) return responder({socios:data.socios,total:data.total})
    if (seccion==='versiones' && data) return responder({versiones:data.versiones??[]})
    const puntos=await obtenerConfigPuntos()
    if (!data || !Number.isSafeInteger(data.version)) return fallo('La base no devolvió una versión de las reglas del club.',503)
    return responder({...data,cadaPesos:puntos.cadaPesos,puntosActivos:puntos.activo,config:completarClub(data.config)})
  } catch {
    return fallo('No pudimos completar la operación del club. Volvé a intentar.',500)
  }
}
