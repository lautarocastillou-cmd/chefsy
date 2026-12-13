import { NextResponse } from 'next/server'
import { obtenerCatalogoPrincipal, type CatalogoGuardado } from '@/servicios/supabase/catalogo'
import { obtenerDeCache, guardarEnCache } from '@/lib/cache-servidor'
import { unirConsultas } from '@/lib/consumo'

const leer=unirConsultas<CatalogoGuardado|null>()
const clave='tienda:catalogo'

// Solo la proyección anónima del catálogo. El checkout recalcula importes y disponibilidad.
export async function GET(request:Request) {
  const cambio=new URL(request.url).searchParams.get('cambio')==='1'
  const datos=await leer(cambio?'actualizar':'inicio',async()=>{
    const vigente=obtenerDeCache<CatalogoGuardado>(clave)
    if(!cambio && vigente) return vigente
    const catalogo=await obtenerCatalogoPrincipal()
    if(catalogo?.productos.length && catalogo.categorias.length) guardarEnCache(clave,catalogo,30)
    return catalogo
  })
  if(!datos?.productos.length) return NextResponse.json(null,{status:503,headers:{'Cache-Control':'no-store'}})
  return NextResponse.json(datos,{headers:{'Cache-Control':cambio?'no-store':'public, max-age=0, s-maxage=30'}})
}
