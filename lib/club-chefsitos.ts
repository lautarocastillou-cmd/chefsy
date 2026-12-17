export const funciones = {
  whatsapp: 'Avisar por WhatsApp cuando se suman Chefsitos',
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
export type ReglaPremio = { compraMinima?:number; etiqueta?:string; descripcion?:string; limite?:number; espera?:number; desde?:string; orden?:number; minimo: number; hasta: string; costo: number }
export type Campania = { activa: boolean; puntos: number; tope: number; desde: string; hasta: string; meta: number; producto: string; nombreProducto?: string }
export const condiciones = { compras:'Pedidos entregados', monto:'Gasto acumulado en pesos', producto:'Pedidos con un producto', retiro:'Retiros en el local', variedad:'Productos diferentes',categoria:'Pedidos de una categoría',racha:'Semanas consecutivas' }
export const publicos = { todos:'Todos', nuevos:'Primera compra', frecuentes:'4 compras previas o más', regreso:'Sin comprar hace 30 días', vip:'15 compras previas o más' }
export type Reto = {
  id:string; nombre:string; activa:boolean; temporada:string; categoria?:string; ids?:string[]; insignia?:string; condicion:keyof typeof condiciones; publico:keyof typeof publicos
  meta:number; producto:string; productoNombre:string; desde:string; hasta:string; dia:number; inicio:string; fin:string
  repeticion:'unica'|'dia'|'semana'|'mes'; puntos:number; multiplicador:number; presupuesto:number; cupo:number; minimo:number
}
export function nuevoReto(id:string):Reto {
  return {id,nombre:'El de siempre',activa:false,temporada:'',condicion:'compras',publico:'todos',meta:3,producto:'',productoNombre:'',desde:'',hasta:'',dia:0,inicio:'00:00',fin:'23:59',repeticion:'mes',puntos:300,multiplicador:1,presupuesto:10000,cupo:0,minimo:0}
}
export function validarRetos(lista:Reto[]) {
  if (!Array.isArray(lista)||lista.length>100) return 'Se admiten hasta 100 misiones.'
  const ids=new Set()
  for(const r of lista){
    if(!r || typeof r.id!=='string'|| !/^[a-f0-9-]{36}$/.test(r.id)||ids.has(r.id)) return 'Identificador de misión inválido.'
    ids.add(r.id)
    if((r.condicion==='categoria' && (!r.categoria||!Array.isArray(r.ids)||!r.ids.length||r.ids.length>500||r.ids.some((v:unknown)=>typeof v!=='string'||v.length>160)))||
      (r.condicion==='racha' && r.repeticion!=='unica')||
      [r.nombre,r.insignia??'',r.temporada,r.producto,r.productoNombre].some(t=>typeof t!=='string'||t.length>150)||!r.nombre.trim()||typeof r.activa!=='boolean'||
      !Object.hasOwn(condiciones,r.condicion)||!Object.hasOwn(publicos,r.publico)||!['unica','dia','semana','mes'].includes(r.repeticion)||
      !entero(r.meta,1,100000000)||!entero(r.puntos,1,100000)||!entero(r.multiplicador,1,5)||!entero(r.presupuesto,r.multiplicador===1?r.puntos:1,100000000)||
      !entero(r.cupo,0,100000)||!entero(r.minimo,0,100000000)||!entero(r.dia,0,7)||
      !fechaValida(r.desde)||!fechaValida(r.hasta)||(r.desde&&r.hasta&&r.desde>r.hasta)||
      (r.activa&&!r.desde)||(r.temporada&&(!r.temporada.trim()||!r.desde||!r.hasta))||(r.condicion==='producto'&&!r.producto)||
      [r.inicio,r.fin].some(h=>typeof h!=='string'||!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(h))||r.fin<r.inicio)
      return 'Revisá el nombre, las fechas, el horario, la meta y el presupuesto de '+(r.nombre||'la misión')+'.'
  }
  return ''
}
export type Club = {
  retos:Reto[]
  avanzados:boolean
  temporadas:boolean
  adjuntar:boolean
  reglasPremios:boolean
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
    retos:[], adjuntar:false, avanzados:false, temporadas:false, reglasPremios:false, activo: false, margen: 0, valor: 0,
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
const etiquetas: Record<keyof Club,string> = {
  activo:'Estado del club', opciones:'Funciones', retos:'Campañas', misiones:'Misiones', niveles:'Niveles',
  premios:'Premios', valor:'Costo por punto', margen:'Margen', temporadas:'Temporadas', avanzados:'Misiones personalizadas',
  reglasPremios:'Condiciones de canje', adjuntar:'Premios en pedidos'
}
export function cambiosClub(antes:Club,despues:Club) {
  return (Object.keys(etiquetas) as (keyof Club)[]).filter(k=>
    JSON.stringify(antes[k])!==JSON.stringify(despues[k])).map(k=>etiquetas[k])
}

export function simularClub(c:Club, total:number, cada:number, nivel:number, extras:string[], gastos:PanelClub['gastos']) {
  const base=Math.floor(Math.max(0,total)/Math.max(1,Math.floor(cada)))
  const bono=Math.floor(base*c.niveles[nivel].extra/100)
  const usados=new Map(gastos.map(g=>[g.tipo,g]))
  const opciones=[
    ...tipos.map(id=>({id,nombre:retos[id],puntos:id==='martes'?base:c.misiones[id].puntos,tope:c.misiones[id].tope,cupo:0,minimo:0})),
    ...c.retos.map(r=>({id:'reto_'+r.id,nombre:r.nombre,puntos:r.multiplicador>1?base*(r.multiplicador-1):r.puntos,tope:r.presupuesto,cupo:r.cupo,minimo:r.minimo}))
  ].map(o=>{
    const g=usados.get(o.id)
    const motivo=!base?'Sin puntos base':total<o.minimo?'No llega al mínimo':o.cupo && (g?.cantidad??0)>=o.cupo?'Sin cupo':
      (g?.puntos??0)+o.puntos>o.tope?'Supera el presupuesto':''
    return {...o,motivo}
  })
  const validas=opciones.filter(o=>!o.motivo && extras.includes(o.id))
  const suma=base+bono+validas.reduce((s,o)=>s+o.puntos,0)
  return {base,bono,opciones,suma,acumuladas:validas.length}
}

export function completarClub(datos: Partial<Club> | null): Club {
  const base = inicial()
  if (!datos) return base
  for (const k of tipos) {
    base.misiones[k] = {...base.misiones[k], ...datos.misiones?.[k]}
  }
  return {
    ...base, ...datos,
    retos: Array.isArray(datos.retos)?datos.retos.filter(r=>r && typeof r.id==='string').map(r=>({...nuevoReto(r.id),...r})):[],
    opciones: {...base.opciones, ...datos.opciones},
    misiones: base.misiones,
    niveles: base.niveles.map((n,i)=>({...n,...datos.niveles?.[i]})),
    premios: Object.fromEntries(Object.entries(datos.premios ?? {}).map(([id,r])=>[id,{...reglaBase,...r}])),
  }
}
export function validarClub(c: Club): string {
  if (!c || typeof c.activo !== 'boolean' || !entero(c.margen,0,100) || !entero(c.valor,0,100000) ||
    claves.some(k => typeof c.opciones?.[k] !== 'boolean')) return 'Revisá las opciones y el valor de cada punto.'
  if ([c.adjuntar,c.avanzados,c.temporadas,c.reglasPremios].some(x=>typeof x!=='boolean')) return 'Revisá los módulos.'
  const problema=validarRetos(c.retos)
  if(problema) return problema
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
    Object.entries(c.premios).some(([id,p]) => !id || id.length > 160 || !p || !entero(p.compraMinima??0,0,100000000)||!entero(p.limite??0,0,10000)||!entero(p.espera??0,0,365)||!entero(p.orden??0,0,9999)||
    !fechaValida(p.desde??'')||(p.desde&&p.hasta&&p.desde>p.hasta)||[p.etiqueta??'',p.descripcion??''].some(t=>typeof t!=='string'||t.length>200)||!entero(p.minimo,0,4) ||
      !fechaValida(p.hasta) || !entero(p.costo,0,100000000))) return 'Revisá nivel, vigencia y costo de los premios.'
  return ''
}

export type PerfilClub = {
  numero: string; codigo: string | null; desde: string; compras: number; nivel: number
  objetivo: string | null; opciones: Club['opciones']; niveles: Club['niveles']; hoy: string
  premios: Record<string, Omit<ReglaPremio,'costo'> & {agotado?:boolean}>
  misiones: { tipo: Tipo; puntos: number; progreso: number; meta: number; hasta: string; hecha: boolean; producto: string }[]
  pedidos?:{id:string;total:number;hora:string}[]
  insignias?:string[]
  desafios?: {nombre:string;temporada:string;detalle:string;avance:number;meta:number;beneficio:string;hecha:boolean;hasta:string}[]
  reglasPremios?:boolean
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

export type Socio = { ganados?:number; canjeados?:number; logros?:number; consumo?:number; ticket?:number; favorito?:string; invitados?:number; numero:string; nombre:string|null; telefono:string; compras:number; saldo:number; nivel:number; ultima:string|null; cumple:string|null; invitadoPor:string|null; verificado:boolean }
export type Fila = { fecha:string; nombre:string; concepto:string; puntos:number; actor:string; nota:string }
export type PanelClub = {
  puntosActivos?:boolean
  liviano?:boolean; stockBajo?:number; publicos?:Record<string,number>; motor?:boolean; cadaPesos?:number; versiones?:{fecha:string;actor:string;nota:string;detalle:Club}[]
  config:Club; version:number; socios:Socio[]; total:number
  premios:{id:string;nombre:string;producto:string;canjes:number;objetivos:number}[]
  movimientos:Fila[]; eventos:Fila[]
  resumen:{saldo:number;emitidos:number;canjeados:number;recurrentes:number;inactivos:number;costo:number;sinCosto:number;alertas:number;duplicados:number}
  tickets:{nivel:number;promedio:number;ventas:number}[]
  gastos:{tipo:string; puntos:number; ventas:number; cantidad:number}[]
  conciliaciones:{dia:string; incidencias:number; saldo:number}[]
}

export function conceptoClub(concepto:string) {
  const revertido = concepto.startsWith('reversa_club_')
  if (!revertido && !concepto.startsWith('club_')) return concepto
  const tipo = concepto.replace(/^(reversa_)?club_/,'')
  const nombre = tipo==='nivel' ? 'Beneficio de nivel' : retos[tipo as Tipo] || 'Beneficio del club'
  return revertido ? 'Reversión · '+nombre : nombre
}
