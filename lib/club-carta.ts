import type { PerfilClub } from './club-chefsitos'

export type ReglaCompra = { activo: boolean; cadaPesos: number }
export type SocioCompra = { telefono:string; nombre:string | null; saldo:number; club:PerfilClub | null }
export type ExtraCarta = { id:string; nombre:string; precioPuntos:number; disponible:boolean; compatibles?:string[] }
export type PlatoCarta = { clave:string; productoId?:string; nombre:string; precio?:number }
export type SeleccionExtra = { id:string; clave:string; puntos:number; telefono:string }

export function estimarCompra(total:number, regla:ReglaCompra, club?:PerfilClub | null) {
  if (!regla.activo || !Number.isFinite(total) || total <= 0 || !(regla.cadaPesos >= 1)) return 0
  const base = Math.floor(total / regla.cadaPesos)
  const porcentaje = club?.opciones.niveles ? club.niveles[club.nivel]?.extra ?? 0 : 0
  return base + Math.floor(base * porcentaje / 100)
}

export function extrasParaPedido(socio:SocioCompra | null, premios:ExtraCarta[], platos:PlatoCarta[], total:number) {
  const club = socio?.club
  if (!socio || !club || !Array.isArray(club.pedidos)) return []
  return premios.flatMap(p=>{
    if (!p.id.startsWith('extra:') || !p.disponible || !p.compatibles?.length) return []
    const r = club.premios[p.id]
    if ((club.opciones.exclusivos && (r?.minimo ?? 0) > club.nivel) ||
        (club.opciones.limitados && r?.hasta && r.hasta < club.hoy) || (club.reglasPremios && r?.agotado)) return []
    const compatibles = platos.filter(plato=>plato.productoId && (plato.precio ?? 0)>0 && p.compatibles?.includes(plato.productoId))
    const minimo = club.reglasPremios ? r?.compraMinima ?? 0 : 0
    const faltan = Math.max(0,p.precioPuntos-socio.saldo)
    return compatibles.length ? [{...p, platos:compatibles, faltan, minimo, habilitado:!faltan && total>=minimo}] : []
  }).sort((a,b)=>Number(b.habilitado)-Number(a.habilitado) || a.precioPuntos-b.precioPuntos)
}

export const borradorCarta = 'chefsy:carta:pedido-v1'
export const elegirEnCarta = 'chefsy:carta:extra'
export function tienePedidoCarta() {
  try {
    const datos = JSON.parse(sessionStorage.getItem(borradorCarta) || 'null')
    return datos?.vence > Date.now() && !!datos.items?.length
  } catch { return false }
}
