export const funciones = {
  tarjeta: 'Tarjeta de socio', qr: 'Identificación por QR', niveles: 'Niveles y bonificaciones',
  objetivos: 'Objetivo personal', secciones: 'Colecciones de premios',
  exclusivos: 'Premios exclusivos', limitados: 'Ediciones limitadas',
  misiones: 'Misiones de compra', cumple: 'Cumpleaños', referido: 'Invitaciones',
  avisos: 'Avisos dentro de la cuenta', analitica: 'Analítica comercial',
}
export const retos = {
  primera: 'Primera compra', mes: 'Compras este mes', producto: 'Probá algo nuevo',
  martes: 'Martes doble', retiro: 'Retiro en el local', cumple: 'Cumpleaños', referido: 'Invitá a un amigo',
}
export type Tipo = keyof typeof retos
export const tipos = Object.keys(retos) as Tipo[]
export const claves = Object.keys(funciones) as (keyof typeof funciones)[]
export const metales = ['Bronce','Plata','Oro','Black','Leyenda']
export type ReglaPremio = { minimo: number; hasta: string; costo: number }
export type Campania = { activa: boolean; puntos: number; tope: number; desde: string; hasta: string; meta: number; producto: string; nombreProducto?: string }
export type Club = {
  activo: boolean
  opciones: Record<keyof typeof funciones, boolean>
  niveles: { desde: number; extra: number }[]
  misiones: Record<Tipo, Campania>
  premios: Record<string, ReglaPremio>
  margen: number
  valor: number
}
export const reglaBase: ReglaPremio = { minimo: 0, hasta: '', costo: 0 }
export function inicial(): Club {
  return {
    activo: false, margen: 0, valor: 0,
    opciones: Object.fromEntries(claves.map(k => [k,false])) as Club['opciones'],
    niveles: [0,5,15,30,50].map((desde,i) => ({desde,extra:[0,10,20,30,40][i]})),
    misiones: Object.fromEntries(tipos.map((k,i) => [k, {
      activa:false, puntos:[100,300,150,0,50,200,250][i], tope:10000,
      desde:'',hasta:'',meta:3,producto:'',
    }])) as Club['misiones'],
    premios:{},
  }
}
const entero = (v: number, min: number, max: number) => Number.isSafeInteger(v) && v >= min && v <= max
export function fechaValida(v: string) {
  return typeof v === 'string' && (v === '' || (/^20\d\d-\d\d-\d\d$/.test(v) &&
    Number.isFinite(Date.parse(v)) && new Date(v).toISOString().startsWith(v)))
}
export function completarClub(datos: Partial<Club> | null): Club {
  const base = inicial()
  if (!datos) return base
  for (const k of tipos) {
    base.misiones[k] = {...base.misiones[k], ...datos.misiones?.[k]}
  }
  return {
    ...base, ...datos,
    opciones: {...base.opciones, ...datos.opciones},
    misiones: base.misiones,
    niveles: base.niveles.map((n,i)=>({...n,...datos.niveles?.[i]})),
    premios: Object.fromEntries(Object.entries(datos.premios ?? {}).map(([id,r])=>[id,{...reglaBase,...r}])),
  }
}
export function validarClub(c: Club): string {
  if (!c || typeof c.activo !== 'boolean' || !entero(c.margen,0,100) || !entero(c.valor,0,100000) ||
    claves.some(k => typeof c.opciones?.[k] !== 'boolean')) return 'Revisá las opciones y el valor de cada punto.'
  if (c.opciones.qr && !c.opciones.tarjeta) return 'El QR requiere una tarjeta habilitada.'
  if (c.opciones.exclusivos && !c.opciones.niveles) return 'Los premios exclusivos requieren niveles.'
  if (!c.misiones || Object.keys(c.misiones).length !== tipos.length) return 'Las campañas están incompletas.'
  if (!Array.isArray(c.niveles) || c.niveles.length !== 5 || c.niveles[0]?.desde !== 0 ||
    c.niveles.some((n,i) => !n || !entero(n.desde,0,100000) || !entero(n.extra,0,100) ||
      (i && n.desde <= c.niveles[i-1].desde))) return 'Los niveles deben subir en cantidad de compras y sumar entre 0 y 100% extra.'
  for (const tipo of tipos) {
    const m = c.misiones?.[tipo]
    if (!m || typeof m.activa !== 'boolean' || !entero(m.puntos,tipo === 'martes' ? 0 : 1,100000) ||
        !entero(m.tope,Math.max(1,m.puntos),100000000) || !entero(m.meta,1,100) ||
        !fechaValida(m.desde) || !fechaValida(m.hasta) || (m.hasta && m.hasta < m.desde) ||
        (m.nombreProducto !== undefined && (typeof m.nombreProducto !== 'string' || m.nombreProducto.length>180)) || typeof m.producto !== 'string' || m.producto.length > 128 ||
        (m.activa && tipo === 'producto' && !m.producto.trim())) return 'Revisá la campaña «' + retos[tipo] + '», sus fechas y su presupuesto.'
  }
  if (!c.premios || typeof c.premios !== 'object' || Array.isArray(c.premios) ||
    Object.entries(c.premios).some(([id,p]) => !id || id.length > 160 || !p || !entero(p.minimo,0,4) ||
      !fechaValida(p.hasta) || !entero(p.costo,0,100000000))) return 'Revisá nivel, vigencia y costo de los premios.'
  return ''
}

export type PerfilClub = {
  numero: string; codigo: string | null; desde: string; compras: number; nivel: number
  objetivo: string | null; opciones: Club['opciones']; niveles: Club['niveles']; hoy: string
  premios: Record<string, Omit<ReglaPremio,'costo'>>
  misiones: { tipo: Tipo; puntos: number; progreso: number; meta: number; hasta: string; hecha: boolean; producto: string }[]
  avisos: string[]; cadaPesos: number
}
export function detallePremio(perfil: PerfilClub | null, id: string) {
  const regla = perfil?.premios[id]
  const minimo = perfil?.opciones.exclusivos ? regla?.minimo ?? 0 : 0
  const hasta = perfil?.opciones.limitados ? regla?.hasta ?? '' : ''
  return { minimo, hasta, vencido: !!hasta && hasta < (perfil?.hoy ?? ''), bloqueado: minimo > (perfil?.nivel ?? 0) }
}
export function objetivoVisible<T extends {id:string;disponible:boolean;precioPuntos:number}>(
  perfil: PerfilClub | null, premios: T[], saldo: number, activo: boolean
) {
  if (!activo || !perfil?.opciones.objetivos) return null
  const p = premios.find(p => p.id === perfil.objetivo && p.disponible)
  if (!p) return null
  const faltan = Math.max(0,p.precioPuntos - saldo)
  return { premio:p, faltan, pesos:faltan * perfil.cadaPesos, porcentaje: Math.max(0, Math.min(100,Math.floor(100*saldo/p.precioPuntos))) }
}

export type Socio = { numero:string; nombre:string|null; telefono:string; compras:number; saldo:number; nivel:number; ultima:string|null; cumple:string|null; invitadoPor:string|null; verificado:boolean }
export type Fila = { fecha:string; nombre:string; concepto:string; puntos:number; actor:string; nota:string }
export type PanelClub = {
  config:Club; version:number; socios:Socio[]; total:number
  premios:{id:string;nombre:string;producto:string;canjes:number;objetivos:number}[]
  movimientos:Fila[]; eventos:Fila[]
  resumen:{saldo:number;emitidos:number;canjeados:number;recurrentes:number;inactivos:number;costo:number;sinCosto:number;alertas:number;duplicados:number}
  tickets:{nivel:number;promedio:number;ventas:number}[]
  gastos:{tipo:Tipo; puntos:number; ventas:number; cantidad:number}[]
  conciliaciones:{dia:string; incidencias:number; saldo:number}[]
}

export function conceptoClub(concepto:string) {
  const revertido = concepto.startsWith('reversa_club_')
  if (!revertido && !concepto.startsWith('club_')) return concepto
  const tipo = concepto.replace(/^(reversa_)?club_/,'')
  const nombre = tipo==='nivel' ? 'Beneficio de nivel' : retos[tipo as Tipo] || 'Beneficio del club'
  return revertido ? 'Reversión · '+nombre : nombre
}
