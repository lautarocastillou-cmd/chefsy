// Simulador offline de consumo de Supabase (Bloque 13A).
//
// No consulta red ni Supabase: estima operaciones logicas desde constantes
// relevadas en el codigo productivo (documentadas en
// docs/operaciones/auditoria-13-consumo.md). Cada componente declara sus
// supuestos en el informe; las cifras de egress por respuesta son tamanos
// sinteticos configurables, no mediciones.
//
// Uso:
//   node scripts/simular-consumo-13a.mjs
//   node scripts/simular-consumo-13a.mjs --json

import { pathToFileURL } from 'node:url'
const SEGUNDOS_DIA = 86400

export const PARAMETROS_BASE = {
  pedidosPorViaje:1,
  instanciasVercel:1,
  reciclarInstanciasDiario:false,
  canalVivoConfigurado:true,
  escuchaHabilitada:true,
  perdidaGps:0,
  torresVisibles:1,
  pestanasVisiblesPorOperador:1,
  tasaUnionPanel:0,
  fraccionAvisosConRefetch:1,
  tasaAciertoCacheTorre:0,
  fraccionPanelConCadetes:1,
  tasaAciertoCacheCadetes:0,
  tasaReintentoCompra:0,
  fraccionConAdicionales:0,
  eventosSeguidosPorCliente:1,
  tasaReintentoGps:0,
  fraccionMissViajes:0,
  bytesLecturaGps:200,
  carritosVisibles:0,
  tasaAciertoCacheTurno:0.8,
  fraccionSeguimientoSinSenal:0,
  intervaloRespaldoSeg:10,
  lecturasPorSeguimiento:1,
  duracionTurnoSeg: 5 * 3600,
  pedidos: 100,
  cadetes: 3,
  operadores: 2,
  pestanasPorOperador: 2,
  clientesCartaConcurrentes: 25,
  cargasCatalogoPorClienteHora: 1,
  clientesSiguiendo: 15,
  duracionViajePromedioSeg: 600,
  intervaloGpsSeg: 4,
  intervaloEscrituraGpsSeg: 8,
  pedidosDeliveryFraccion: 0.5,
  eventosEstadoPorPedido: 4,
  cambiosPagoFraccion: 0.2,
  intervaloPanelConPedidosSeg: 45,
  intervaloPanelVacioSeg: 90,
  intervaloTorreSeg: 30,
  intervaloCadetesRespaldoSeg: 180,
  intervaloSeguimientoSeg: 30,
  limiteFilasPanel: 100,
  bytesFilaPedidoPanel: 450,
  bytesCatalogo: 60000,
  bytesLecturaCompra: 1500,
  bytesRespuestaSeguimiento: 800,
  bytesRespuestaTorre: 2000,
  bytesPorPuntoRuta: 90,
  maxPuntosRutaPorPedido: 500,
  bytesPedidoLogico: 1200,
  laminasPorVisita: 3,
  bytesLamina: 400000,
  tasaAciertoCacheCatalogo: 0.7,
  fraccionPedidosConExtra: 0.02,
  mensajesPorTemaPresupuesto: 3,
  oyentesOperaciones: null,
  diasActividadMes: 26,
  presupuestoGpsMes: 800000,
  presupuestoOperacionesMes: 400000,
}

export const ESCENARIOS = {
  cerrado24h: {
    descripcion: 'Local cerrado durante 24 horas',
    overrides: {
      duracionTurnoSeg: SEGUNDOS_DIA, pedidos: 0, cadetes: 0, operadores: 0,
      pestanasPorOperador: 1, clientesCartaConcurrentes: 3, clientesSiguiendo: 0, torresVisibles: 0, fraccionPanelConCadetes: 0,
    },
  },
  panelAbierto8hSinPedidos: {
    descripcion: 'Panel administrativo abierto 8 horas sin pedidos',
    overrides: {
      duracionTurnoSeg: 8 * 3600, pedidos: 0, cadetes: 0, operadores: 1,
      pestanasPorOperador: 1, clientesCartaConcurrentes: 0, clientesSiguiendo: 0, torresVisibles: 0, fraccionPanelConCadetes: 0,
    },
  },
  turnoTranquilo30: {
    descripcion: 'Turno tranquilo de 30 pedidos',
    overrides: { duracionTurnoSeg: 4 * 3600, pedidos: 30, cadetes: 2, clientesCartaConcurrentes: 10, clientesSiguiendo: 5 },
  },
  turnoNormal100: { descripcion: 'Turno normal de 100 pedidos', overrides: {} },
  turnoAlto200: {
    descripcion: 'Turno alto de 200 pedidos',
    overrides: { duracionTurnoSeg: 6 * 3600, pedidos: 200, cadetes: 4, clientesCartaConcurrentes: 50, clientesSiguiendo: 30 },
  },
  turnoExtremo400: {
    descripcion: 'Turno extremo de 400 pedidos',
    overrides: { duracionTurnoSeg: 7 * 3600, pedidos: 400, cadetes: 6, clientesCartaConcurrentes: 100, clientesSiguiendo: 60 },
  },
}

// El turno describe demanda sin cupos. El libro mensual simula únicamente
// las reservas GPS sanas. Operaciones y otras categorías son independientes.
function validar(opciones) {
  for (const [clave, valor] of Object.entries(opciones)) {
    if (!Object.hasOwn(PARAMETROS_BASE, clave)) throw Error('Parámetro desconocido: ' + clave)
    if (typeof PARAMETROS_BASE[clave] === 'boolean') {
      if (typeof valor !== 'boolean') throw Error(clave)
    } else if (!(valor === null && PARAMETROS_BASE[clave] === null) &&
        (!Number.isFinite(valor) || valor < 0 || valor > 1e9)) throw Error(clave)
  }
  const p = { ...PARAMETROS_BASE, ...opciones }
  for (const [k,v] of Object.entries(p)) {
    if ((k.startsWith('intervalo') || k === 'duracionViajePromedioSeg' || k === 'duracionTurnoSeg') && v < 1) throw Error(k)
    if ((/Fraccion$|^tasa|^fraccion|^perdidaGps/.test(k)) && v > 1) throw Error(k)
  }
  for (const k of ['pedidos','diasActividadMes','pedidosPorViaje','instanciasVercel','cadetes','operadores','pestanasPorOperador','clientesSiguiendo','torresVisibles','presupuestoGpsMes','pestanasVisiblesPorOperador','mensajesPorTemaPresupuesto']) {
    if (!Number.isSafeInteger(p[k])) throw Error(k)
  }
  if (p.mensajesPorTemaPresupuesto < 1 || p.pedidos*Math.ceil(p.duracionViajePromedioSeg/p.intervaloGpsSeg)>200000 || p.pedidos > 5000 || p.instanciasVercel < 1 || p.instanciasVercel > 100 ||
      p.pedidosPorViaje < 1 || p.pedidosPorViaje > 20 || p.diasActividadMes > 31 ||
      p.duracionTurnoSeg > SEGUNDOS_DIA || p.duracionViajePromedioSeg > SEGUNDOS_DIA ||
      p.pedidos * Math.ceil(p.duracionViajePromedioSeg / p.intervaloGpsSeg) * Math.max(1,p.diasActividadMes) > 5000000) {
    throw Error('Fuera de los límites del banco')
  }
  return p
}

function simularGps(p, entregas, oyentesCadetes) {
  const turnos = p.diasActividadMes
  const viajes = p.cadetes ? Math.ceil(entregas / p.pedidosPorViaje) : 0
  const duracion = p.duracionViajePromedioSeg
  const carga = viajes * duracion / Math.max(1,p.cadetes) / p.duracionTurnoSeg
  const audiencia = entregas ? p.clientesSiguiendo / entregas : 0
  const factor = p.mensajesPorTemaPresupuesto
  const mes = { reservado:0, usado:0, evitadas:0, bloques:0, saldoPerdido:0, muestras:0,
    muestrasSinModos:0, publicados:0, recibidos:0, diasConCorte:0,
    porModo:{normal:0,preventivo:0,ahorro:0,emergencia:0,limite:0} }
  const saldos = Array(p.instanciasVercel).fill(0)
  const modo = () => {
    const r = p.presupuestoGpsMes ? mes.reservado / p.presupuestoGpsMes : 1
    return r >= 1 ? 'limite' : r >= .9 ? 'emergencia' : r >= .75 ? 'ahorro' : r >= .6 ? 'preventivo' : 'normal'
  }
  function emitir(i, temas, receptores) {
    const costo = temas * factor
    if (saldos[i] < costo && mes.reservado < p.presupuestoGpsMes) {
      const bloque = Math.min(Math.max(1000,costo), p.presupuestoGpsMes - mes.reservado)
      saldos[i] += bloque
      mes.reservado += bloque
      mes.bloques++
    }
    if (saldos[i] < costo) { mes.evitadas++; return }
    saldos[i] -= costo
    mes.usado += costo
    mes.publicados += temas
    mes.recibidos += receptores
  }
  // Calendario uniforme de salidas. Los viajes solapados comparten el reloj
  // del aviso general de flota de cada instancia, no el de posición.
  function dia(conCupo) {
    const d = { viajes, carga, muestras:0, posiciones:0, recepciones:0, guardados:0,
      puntos:0, avisos:0, lecturasViaje:0 }
    const agenda = []
    const paso = Math.max(1,(p.duracionTurnoSeg-duracion)/Math.max(1,viajes-1))
    for (let v=0; v<viajes; v++) {
      const pedidos = Math.min(p.pedidosPorViaje, entregas-v*p.pedidosPorViaje)
      // Aproximación por viaje: la instancia adopta el modo conocido al salir.
      const nivel = conCupo ? modo() : 'normal'
      const intervalo = Math.max(p.intervaloGpsSeg, nivel==='ahorro' ? 8 :
        nivel==='emergencia' || nivel==='limite' ? 15 : 0)
      const cantidad = Math.ceil(duracion / intervalo)
      let guardado = -Infinity, puntos = 0
      const plan=saldos.map(()=>-Infinity)
      for (let n=0; n<cantidad; n++) {
        if (Math.floor((n+1)*p.perdidaGps) > Math.floor(n*p.perdidaGps)) continue
        const t = v*paso+n*intervalo
        const i = d.muestras++ % saldos.length
        if (t-plan[i]+1e-8 >= 15) { plan[i]=t; d.lecturasViaje++ }
        const guardar = t-guardado+1e-8 >= p.intervaloEscrituraGpsSeg
        if (guardar) { guardado=t; d.guardados++; puntos++ }
        const vivo = p.canalVivoConfigurado && p.escuchaHabilitada
        if (vivo) { d.posiciones+=pedidos+1; d.recepciones+=p.torresVisibles+pedidos*audiencia }
        if (conCupo) {
          mes.porModo[nivel]++
          if (vivo) emitir(i,pedidos+1,p.torresVisibles+pedidos*audiencia)
        }
        if (guardar) agenda.push([t,i])
      }
      d.puntos += Math.min(p.maxPuntosRutaPorPedido,puntos)*pedidos
    }
    const ultimo = saldos.map(()=>-Infinity)
    for (const [t,i] of agenda.sort((a,b)=>a[0]-b[0])) {
      if (t-ultimo[i]+1e-8<15) continue
      ultimo[i]=t
      d.avisos++
      if (conCupo) emitir(i,1,oyentesCadetes)
    }
    return d
  }
  const base=dia(false)
  for (let diaMes=0;diaMes<turnos;diaMes++) {
    if (diaMes && p.reciclarInstanciasDiario) {
      mes.saldoPerdido+=saldos.reduce((a,b)=>a+b,0)
      saldos.fill(0)
    }
    const antes=mes.evitadas
    mes.muestras+=dia(true).muestras
    if (mes.evitadas>antes) mes.diasConCorte++
  }
  mes.muestrasSinModos=base.muestras*turnos
  mes.recibidos=Math.round(mes.recibidos)
  mes.saldoDisponible=saldos.reduce((a,b)=>a+b,0)
  return { base, mes }
}

export function simularEscenario(overrides = {}) {
  const p=validar(overrides)
  const visibles=Math.min(p.pestanasPorOperador,p.pestanasVisiblesPorOperador ?? p.pestanasPorOperador)
  const panel=p.operadores*visibles
  const oyentes=p.oyentesOperaciones ?? (visibles ? p.operadores : 0)
  const entregas=Math.round(p.pedidos*p.pedidosDeliveryFraccion)
  const {base:g,mes:mesGps}=simularGps(p,entregas,oyentes)
  const componentes=[]
  const campos=['solicitudesBackend','lecturas','escrituras','rpc','mensajesPublicados','mensajesRecibidos',
    'egressSupabaseVercelBytes','egressStorageBytes','crecimientoLogicoBytes']
  function agregar(componente,datos) {
    const fila={componente}
    for (const k of campos) fila[k]=Math.round(datos[k] ?? 0)
    componentes.push(fila)
  }
  const horas=p.duracionTurnoSeg/3600
  const eventos=Math.round(p.pedidos*(1+p.eventosEstadoPorPedido+p.cambiosPagoFraccion))
  const filas=Math.min(p.limiteFilasPanel,p.pedidos)
  const reloj=panel*Math.ceil(p.duracionTurnoSeg/(p.pedidos?p.intervaloPanelConPedidosSeg:p.intervaloPanelVacioSeg))
  function leerPanel(nombre,solicitudes) {
    const lecturas=solicitudes*(1-p.tasaUnionPanel)
    agregar(nombre,{solicitudesBackend:solicitudes,lecturas,egressSupabaseVercelBytes:lecturas*filas*p.bytesFilaPedidoPanel})
  }
  leerPanel('Panel de pedidos (poll SWR)',reloj)
  leerPanel('Panel por avisos',eventos*p.operadores*p.pestanasPorOperador*p.fraccionAvisosConRefetch)
  const torre=p.torresVisibles*Math.ceil(p.duracionTurnoSeg/(g.viajes?p.intervaloTorreSeg:60))
  agregar('Torre de control',{solicitudesBackend:torre,lecturas:3*torre*(1-p.tasaAciertoCacheTorre),
    egressSupabaseVercelBytes:torre*(1-p.tasaAciertoCacheTorre)*p.bytesRespuestaTorre})
  const lista=panel*p.fraccionPanelConCadetes*(Math.ceil(p.duracionTurnoSeg/p.intervaloCadetesRespaldoSeg)+
    Math.min(g.avisos,Math.ceil(p.duracionTurnoSeg/20)))
  agregar('Selector de cadetes',{solicitudesBackend:lista,lecturas:2*lista*(1-p.tasaAciertoCacheCadetes),
    egressSupabaseVercelBytes:lista*(1-p.tasaAciertoCacheCadetes)*600})
  agregar('Compra publica',{solicitudesBackend:p.pedidos*(1+p.tasaReintentoCompra),
    lecturas:p.pedidos*(5+p.fraccionConAdicionales+p.tasaReintentoCompra),escrituras:p.pedidos,
    rpc:p.pedidos*p.fraccionPedidosConExtra,egressSupabaseVercelBytes:p.pedidos*p.bytesLecturaCompra,
    crecimientoLogicoBytes:p.pedidos*p.bytesPedidoLogico})
  const cambios=eventos-p.pedidos
  agregar('Cambios de estado y pago',{solicitudesBackend:cambios,lecturas:cambios,escrituras:cambios})
  const seg=entregas?p.clientesSiguiendo:0
  agregar('Realtime operaciones (pedidos)',{mensajesPublicados:2*eventos,
    mensajesRecibidos:eventos*oyentes+seg*p.eventosSeguidosPorCliente})
  agregar('Realtime GPS (posiciones en vivo)',{mensajesPublicados:g.posiciones,mensajesRecibidos:g.recepciones})
  agregar('Realtime avisos de cadetes',{mensajesPublicados:g.avisos,mensajesRecibidos:g.avisos*oyentes})
  const entradas=g.muestras*(1+p.tasaReintentoGps)
  const lecturasGps=entradas+g.lecturasViaje+(g.muestras-g.lecturasViaje)*p.fraccionMissViajes
  agregar('Entrada GPS y consulta de viajes',{solicitudesBackend:entradas,lecturas:lecturasGps,
    egressSupabaseVercelBytes:lecturasGps*p.bytesLecturaGps})
  agregar('Escritura GPS y ruta_historial',{escrituras:g.guardados,rpc:g.guardados,
    crecimientoLogicoBytes:g.puntos*p.bytesPorPuntoRuta})
  const cargas=p.clientesCartaConcurrentes*p.cargasCatalogoPorClienteHora*horas
  const lecturasCatalogo=cargas*(1-p.tasaAciertoCacheCatalogo)
  agregar('Carta publica (catalogo)',{solicitudesBackend:cargas,lecturas:lecturasCatalogo,escrituras:cargas,
    egressSupabaseVercelBytes:lecturasCatalogo*p.bytesCatalogo,egressStorageBytes:cargas*p.laminasPorVisita*p.bytesLamina,
    crecimientoLogicoBytes:cargas*120})
  const turno=p.carritosVisibles*Math.ceil(p.duracionTurnoSeg/20)
  agregar('Turno de tienda',{solicitudesBackend:turno,lecturas:turno*(1-p.tasaAciertoCacheTurno)})
  const perdida=p.canalVivoConfigurado&&p.escuchaHabilitada&&g.muestras?p.fraccionSeguimientoSinSenal:1
  const polls=seg*((1-perdida)*Math.ceil(p.duracionViajePromedioSeg/p.intervaloSeguimientoSeg)+
    perdida*Math.ceil(p.duracionViajePromedioSeg/p.intervaloRespaldoSeg))
  const presencia=p.canalVivoConfigurado?seg*Math.ceil(p.duracionViajePromedioSeg/60):0
  agregar('Seguimiento publico (respaldo y presencia)',{solicitudesBackend:polls+presencia,
    lecturas:polls*p.lecturasPorSeguimiento,egressSupabaseVercelBytes:polls*p.bytesRespuestaSeguimiento})
  const totales=Object.fromEntries(campos.map(k=>[k,componentes.reduce((n,c)=>n+c[k],0)]))
  totales.mensajesBroadcastEstimados=totales.mensajesPublicados+totales.mensajesRecibidos
  const gps=(g.posiciones+g.avisos)*p.mensajesPorTemaPresupuesto
  const ops=eventos*2*p.mensajesPorTemaPresupuesto
  const presupuesto={
    gpsEstimadoInterno:gps,gpsConFactorTema:gps,operacionesEstimadoInterno:ops,
    proyeccionMensualGps:gps*p.diasActividadMes,proyeccionMensualOperaciones:ops*p.diasActividadMes,
    gpsSuperaPresupuesto:gps*p.diasActividadMes>p.presupuestoGpsMes,
    operacionesSuperaPresupuesto:ops*p.diasActividadMes>p.presupuestoOperacionesMes,
    nota:'Demanda sin freno. mesGps simula la reserva limitada, no la factura.',
  }
  const top5=Object.fromEntries(campos.map(k=>[k,componentes.filter(c=>c[k]>0)
    .sort((a,b)=>b[k]-a[k]).slice(0,5).map(c=>({componente:c.componente,[k]:c[k]}))]))
  const alertas=[]
  if(g.carga>1) alertas.push('Los viajes exceden la capacidad de los cadetes. Ajustar duración o pedidosPorViaje.')
  if(entregas&&!p.cadetes) alertas.push('Entregas sin cadetes: GPS no modelado.')
  return {parametros:p,componentes,totales,presupuesto,mesGps,top5,alertas}
}

export function simularTodosLosEscenarios(overrides={}) {
  return Object.fromEntries(Object.entries(ESCENARIOS).map(([k,v])=>
    [k,{descripcion:v.descripcion,...simularEscenario({...v.overrides,...overrides})}]))
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const args=process.argv.slice(2)
  const valores=Object.fromEntries(args.filter(a=>a!=='--json').map(arg=>{
    const m=/^--(\w+)=(.+)$/.exec(arg)
    if(!m) throw Error('Usar --clave=valor')
    const [,k,v]=m
    return [k,k==='escenario'?v:v==='true'?true:v==='false'?false:Number(v)]
  }))
  const {escenario,...opciones}=valores
  if(escenario && !Object.hasOwn(ESCENARIOS,escenario)) throw Error('Escenario desconocido')
  const casos=escenario?{[escenario]:simularEscenario({...ESCENARIOS[escenario].overrides,...opciones})}:simularTodosLosEscenarios(opciones)
  if(args.includes('--json')) console.log(JSON.stringify(casos,null,2))
  else console.table(Object.entries(casos).map(([caso,{totales:t,presupuesto:p,mesGps:m}])=>({
    caso,lecturas:t.lecturas,escrituras:t.escrituras,apiMB:t.egressSupabaseVercelBytes/1e6,storageMB:t.egressStorageBytes/1e6,
    broadcastTurno:t.mensajesBroadcastEstimados,demandaGpsMes:p.proyeccionMensualGps,reservaGpsMes:m.reservado,diasConCorte:m.diasConCorte
  })))
}
