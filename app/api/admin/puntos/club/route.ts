import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { fechaValida, inicial, validarClub } from '@/lib/club-chefsitos'
import { normalizarTelefono, obtenerConfigPuntos } from '@/lib/puntos-servidor'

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
      if (error?.message==='INVITACION') return fallo('Usá un socio verificado, antes de la primera compra. La invitación se registra una sola vez.')
      if (error) throw error
      return responder({ok:true})
    }
    if (b.accion !== 'panel') return fallo('Operación desconocida.')
    const buscar = String(b.buscar ?? '').trim().slice(0,80)
    const pagina = Number(b.pagina ?? 0)
    if (!Number.isInteger(pagina) || pagina<0 || pagina>100000) return fallo('Página inválida.')
    const {data,error} = await db.rpc('club_panel',{buscar,pagina})
    if (error?.code==='PGRST202' || error?.code==='42883') return fallo('Club pendiente de instalación. Falta la migración 018. Las herramientas actuales siguen disponibles.',503)
    if (error) throw error
    return responder({...data,config:data.version===0 ? inicial() : data.config})
  } catch {
    return fallo('No pudimos completar la operación del club. Volvé a intentar.',500)
  }
}
