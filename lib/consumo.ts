/** Milisegundos. Broadcast acelera los cambios de estado, el reloj recupera señales perdidas. */
export function esperaRastreo(estado:string, proxima:boolean, conectado:boolean, fallos=0) {
  if (estado==='entregado'||estado==='cancelado') return 0
  if (fallos) return Math.min(90_000, 5_000 * 2 ** Math.min(fallos,5))
  if (estado==='en_camino') return proxima?5_000:10_000
  if (!conectado) return 20_000
  return estado==='nuevo'?90_000:estado==='en_cocina'?60_000:30_000
}

export type SaludGps = 'sin-datos' | 'reciente' | 'atrasado' | 'perdido'
export type UmbralesSaludGps = { advertenciaMs: number; respaldoMs: number }

/**
 * Umbrales de salud del flujo GPS según la cadencia esperada. Una muestra cada
 * 15 s (emergencia) no puede juzgarse con la regla pensada para muestras cada
 * 2,5 s: cualquier demora menor disparaba el respaldo de 10 s sin necesidad.
 *
 * Con el cadete detenido los umbrales se estiran: el emisor espacía sus
 * envíos cuando no hay movimiento (latido de 45 s), así que el silencio es
 * normal y no debe costar consultas. Si igual supera el respaldo, la señal
 * realmente se perdió.
 */
export function umbralesSaludGps(intervaloEsperadoMs: number, detenido = false): UmbralesSaludGps {
  const intervalo = Number.isFinite(intervaloEsperadoMs) && intervaloEsperadoMs > 0 ? intervaloEsperadoMs : 5000
  let advertenciaMs: number
  let respaldoMs: number
  if (intervalo <= 3500) { advertenciaMs = 7000; respaldoMs = 10000 }
  else if (intervalo <= 6500) { advertenciaMs = 11000; respaldoMs = 15000 }
  else if (intervalo <= 11000) { advertenciaMs = 17000; respaldoMs = 24000 }
  else if (intervalo <= 20000) { advertenciaMs = 30000; respaldoMs = 40000 }
  else { advertenciaMs = Math.max(30000, Math.round(intervalo * 1.5)); respaldoMs = Math.max(40000, intervalo * 2) }
  if (detenido) {
    advertenciaMs = Math.max(Math.round(advertenciaMs * 1.5), 20000)
    respaldoMs = Math.min(90000, Math.max(Math.round(respaldoMs * 1.5), 50000))
  }
  return { advertenciaMs, respaldoMs }
}

/**
 * Milisegundos que faltan para que venza el respaldo del vigía (0 si ya
 * venció). Las dos marcas deben venir del mismo reloj: en la página son
 * monotónicas (performance.now), así un teléfono con la hora adelantada no
 * convierte cada muestra del servidor en una consulta inmediata.
 */
export function vencimientoRespaldo(
  base: number, ahora: number, intervaloEsperadoMs: number, detenido = false,
): number {
  if (!Number.isFinite(base) || !Number.isFinite(ahora)) return 0
  return Math.max(0, umbralesSaludGps(intervaloEsperadoMs, detenido).respaldoMs - (ahora - base))
}

/** Salud del flujo de posiciones: sin datos, reciente, atrasado o perdido. */
export function saludGps(
  ultimoPuntoGpsValido: number, ahora: number, intervaloEsperadoMs = 5000, detenido = false,
): SaludGps {
  if (!Number.isFinite(ultimoPuntoGpsValido) || ultimoPuntoGpsValido <= 0) return 'sin-datos'
  const edad = ahora - ultimoPuntoGpsValido
  const { advertenciaMs, respaldoMs } = umbralesSaludGps(intervaloEsperadoMs, detenido)
  if (edad <= advertenciaMs) return 'reciente'
  if (edad <= respaldoMs) return 'atrasado'
  return 'perdido'
}

/**
 * Cadencia que la pantalla debe esperar del GPS. Manda la que declara el
 * servidor con cada punto (sigue el modo de presupuesto); si el punto no la
 * trae, se infiere de las diferencias entre muestras recientes.
 */
export function intervaloEsperadoGps(declarado: number | null | undefined, diferenciasMs: number[] = []) {
  if (typeof declarado === 'number' && Number.isFinite(declarado) && declarado >= 1000 && declarado <= 120000) {
    return Math.round(declarado)
  }
  const validas = diferenciasMs
    .filter((d) => Number.isFinite(d) && d >= 1000 && d <= 120000)
    .sort((a, b) => a - b)
  if (!validas.length) return 5000
  return Math.round(validas[Math.floor(validas.length / 2)])
}

export type MuestraMovimiento = { latitud: number; longitud: number; velocidad?: number | null }

/**
 * ¿El cadete se mueve? true = movimiento confirmado, false = detenido,
 * null = no alcanza para saberlo. La velocidad llega en m/s (GPS de Android);
 * un desplazamiento claro entre muestras manda sobre una velocidad ruidosa.
 */
export function detectarMovimiento(anterior: MuestraMovimiento | null, actual: MuestraMovimiento): boolean | null {
  if (!Number.isFinite(actual.latitud) || !Number.isFinite(actual.longitud)) return null
  let distancia: number | null = null
  if (anterior && Number.isFinite(anterior.latitud) && Number.isFinite(anterior.longitud)) {
    distancia = 111320 * Math.hypot(
      actual.latitud - anterior.latitud,
      (actual.longitud - anterior.longitud) * Math.cos(actual.latitud * Math.PI / 180),
    )
  }
  if (distancia !== null && distancia >= 25) return true
  const velocidad = typeof actual.velocidad === 'number' && Number.isFinite(actual.velocidad) && actual.velocidad >= 0
    ? actual.velocidad
    : null
  if (velocidad !== null) return velocidad >= 1.2
  if (distancia !== null) return distancia <= 10 ? false : null
  return null
}

/**
 * Espera del reloj de respaldo del seguimiento público. Estar suscripto no
 * alcanza: si las posiciones llegan recientes, el poll baja a 30/45 s y el
 * movimiento lo sigue marcando Realtime; si están atrasadas, vuelve a 10 s.
 *
 * "conectado" es el canal de cambios del pedido; el canal de posiciones es
 * otro y se informa aparte en canalGpsVigenteConectado (sólo el canal de hoy:
 * el de mañana suscrito no garantiza recepción). Mezclarlos hacía esperar
 * 30/45 s con el GPS muerto pero el canal de cambios vivo. La antigüedad
 * saludable también se adapta a la cadencia esperada (ver umbralesSaludGps).
 *
 * El quinto argumento es la recepción de la última posición POR REALTIME, y
 * el sexto el ahora en el mismo reloj que esa marca. Una posición recuperada
 * por HTTP nunca alimenta esta marca: el respaldo puede mantener vivo el
 * mapa, pero el poll económico sólo vuelve cuando Realtime transmite.
 */
export function esperaSeguimiento(
  estado: string, proxima: boolean, conectado: boolean, fallos: number,
  ultimoPuntoEnVivo: number, ahora: number,
  opciones: {
    intervaloEsperadoMs?: number
    canalGpsVigenteConectado?: boolean | null
    /** Alias previo de canalGpsVigenteConectado. */
    canalGpsConectado?: boolean | null
    detenido?: boolean
  } = {},
) {
  if (estado === 'entregado' || estado === 'cancelado') return 0
  if (fallos) return esperaRastreo(estado, proxima, conectado, fallos)
  if (estado !== 'en_camino' || !conectado) return esperaRastreo(estado, proxima, conectado, fallos)
  if ((opciones.canalGpsVigenteConectado ?? opciones.canalGpsConectado) === false) {
    return esperaRastreo(estado, proxima, false, fallos)
  }
  if (saludGps(ultimoPuntoEnVivo, ahora, opciones.intervaloEsperadoMs, opciones.detenido) === 'reciente') {
    return proxima ? 30000 : 45000
  }
  return 10000
}

export function enviarPosicion(prev:{lat:number;lng:number;cuando:number}|null,lat:number,lng:number,ahora:number, intervalo=8000) {
  if (!prev) return true
  const lapso=ahora-prev.cuando
  if (lapso>=45_000) return true
  if (lapso<intervalo) return false
  const distancia=111_320*Math.hypot(lat-prev.lat,(lng-prev.lng)*Math.cos(lat*Math.PI/180))
  return distancia >= (intervalo<=5000 ? 5 : 15)
}

/** Solo comparte trabajo en curso, nunca conserva resultados ni errores. */
export function unirConsultas<T>() {
  const pendientes=new Map<string,Promise<T>>()
  return (clave:string,cargar:()=>Promise<T>)=>{
    const previa=pendientes.get(clave)
    if (previa) return previa
    const tarea=Promise.resolve().then(cargar).finally(()=>pendientes.delete(clave))
    pendientes.set(clave,tarea)
    return tarea
  }
}
export function intervaloViaje(lat:number,lng:number,destinos:Array<{latitud:number;longitud:number}|null>) {
  if (!destinos.length) return 45000
  let metros=Infinity
  for(const destino of destinos) {
    if(!destino || !Number.isFinite(destino.latitud)||!Number.isFinite(destino.longitud)) continue
    metros=Math.min(metros,111320*Math.hypot(lat-destino.latitud,(lng-destino.longitud)*Math.cos(lat*Math.PI/180)))
  }
  return metros<=150?2000:metros<=500?3000:5000
}

