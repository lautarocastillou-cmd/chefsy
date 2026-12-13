// ─────────────────────────────────────────────────────
// lib/tiempo.ts
// Lógica utilitaria para la gestión de tiempos y contadores
// ─────────────────────────────────────────────────────

/**
 * Devuelve la fecha de negocio actual en formato YYYY-MM-DD local.
 * Si la hora actual es antes de las 05:00 AM, se considera que todavía es el día anterior.
 * Esto evita que la caja se cierre en medio de la noche.
 */
export function obtenerFechaNegocio(fechaReferencia: Date = new Date()): string {
  const arg = obtenerHoraArgentina(fechaReferencia)
  
  if (arg.getHours() < 5) {
    arg.setDate(arg.getDate() - 1)
  }
  
  const anio = arg.getFullYear()
  const mes = String(arg.getMonth() + 1).padStart(2, '0')
  const dia = String(arg.getDate()).padStart(2, '0')
  
  return `${anio}-${mes}-${dia}`
}

/**
 * Devuelve la fecha/hora en la zona horaria de Argentina (UTC-3).
 */
export function obtenerHoraArgentina(fechaReferencia: Date = new Date()): Date {
  const utc = fechaReferencia.getTime() + (fechaReferencia.getTimezoneOffset() * 60000)
  return new Date(utc - (3 * 3600000))
}

// ─────────────────────────────────────────────────────
// EL BUG DE LA MADRUGADA DEL DOMINGO
// ─────────────────────────────────────────────────────
//
// El local atiende de LUN a SAB, de 20:30 a 01:00. El turno de la noche
// CRUZA la medianoche: la noche del sabado sigue siendo la noche del
// sabado a las 00:30 del domingo.
//
// Antes, la regla de domingos miraba el dia de la semana del CALENDARIO.
// A las 00:10 del domingo eso daba domingo y el local se cerraba aunque
// el turno estuviera activo: los pedidos entraban hasta las 23:58 y a las
// 00:00 la tienda se cerraba sola, en medio del turno.
//
// La regla correcta: es domingo si el DIA DE NEGOCIO es domingo. La fecha
// de negocio ya retrocede un dia despues de las 05:00 (por eso el corte es
// a las 5 y no a medianoche). Con el mismo criterio:
//   - sabado 23:50  -> fecha de negocio sabado  -> se atiende
//   - domingo 00:30 -> fecha de negocio sabado  -> se atiende (mismo turno)
//   - domingo 05:01 -> fecha de negocio domingo -> cerrado (dia nuevo)
//   - lunes   00:30 -> fecha de negocio domingo -> cerrado (la madrugada
//                   del domingo no se atiende)
//
// Devuelve el dia de la semana (0 = domingo) de la fecha de negocio.
export function obtenerDiaSemanaNegocio(fechaReferencia: Date = new Date()): number {
  const arg = obtenerHoraArgentina(fechaReferencia)
  if (arg.getHours() < 5) {
    arg.setDate(arg.getDate() - 1)
  }
  return arg.getDay()
}

/**
 * Verifica si es domingo segun la FECHA DE NEGOCIO.
 *
 * Esta es la que usa la regla de cierres del local. Para el dia del
 * calendario (sin el cruce de la madrugada), ver esDomingoArgentina.
 */
export function esDomingoNegocio(fechaReferencia: Date = new Date()): boolean {
  return obtenerDiaSemanaNegocio(fechaReferencia) === 0
}

/**
 * Verifica si es domingo en Argentina (dia 0) segun el CALENDARIO.
 *
 * Ojo: la regla de cierres usa esDomingoNegocio, que tiene en cuenta el
 * cruce de la medianoche. Esta queda para lo que realmente quiera el dia
 * del calendario.
 */
export function esDomingoArgentina(fechaReferencia: Date = new Date()): boolean {
  const horaArg = obtenerHoraArgentina(fechaReferencia)
  return horaArg.getDay() === 0
}

/**
 * Evalúa el estado del local combinando la regla de turnos manuales y días de atención.
 * - Los domingos el local permanece CERRADO.
 * - Ningún turno se activa automáticamente si no se inicia manualmente.
 */
export function obtenerEstadoHorarioLocal(turnoActivo: boolean | null | undefined, fechaReferencia: Date = new Date()) {
  // La regla de cierres sigue la FECHA DE NEGOCIO: la madrugada del
  // domingo pertenece a la noche del sabado y el local esta abierto.
  const esDomingo = esDomingoNegocio(fechaReferencia)

  // 1. REGLA ESTRICTA DE DOMINGOS: El local permanece 100% CERRADO los domingos
  if (esDomingo) {
    return {
      abierto: false,
      esDomingo: true,
      motivo: 'domingo' as const,
      mensaje: 'Los domingos el local permanece cerrado. Te esperamos de lunes a sábados.',
    }
  }

  // 2. Si no hay turno activo iniciado manualmente por el administrador, permanece cerrado
  if (!turnoActivo) {
    return {
      abierto: false,
      esDomingo: false,
      motivo: 'turno_cerrado' as const,
      mensaje: 'El local se encuentra cerrado en este momento. Horarios: Lunes a Sábados de 20:30 a 01:00 hs. Domingos cerrado.',
    }
  }

  return {
    abierto: true,
    esDomingo: false,
    motivo: 'abierto' as const,
    mensaje: 'Local abierto y recibiendo pedidos.',
  }
}

/**
 * Detecta si el turno es Noche (operación comercial única de noche).
 */
export function detectarTipoTurnoActual(_fechaReferencia: Date = new Date()): 'noche' {
  return 'noche'
}

/**
 * Devuelve una etiqueta legible para un tipo de turno.
 */
export function obtenerEtiquetaTurno(tipo?: string | null): string {
  if (tipo === 'mediodia') return 'Mediodía'
  if (tipo === 'noche') return 'Noche'
  return 'General'
}

/**
 * Parsea una fecha en formato "YYYY-MM-DD" y hora en formato 12h o 24h a un objeto Date local.
 * Soporta formatos de hora como "17:35", "17:35:12", "05:35 p. m.", "05:35 PM", etc.
 * Resuelve el bug del NaN al ignorar caracteres no numéricos tras separar horas/minutos/segundos.
 *
 * @param fecha Cadena de texto de la fecha en formato "YYYY-MM-DD"
 * @param hora Cadena de texto de la hora en formato "HH:MM" o "HH:MM:SS" (con o sin meridiano)
 * @returns Objeto Date correspondiente a la zona horaria local
 */
export function parsearFechaHora(fecha: string, hora: string): Date {
  if (!fecha || !hora) return new Date()

  // Separar fecha
  const partsFecha = fecha.split('-')
  const anio = Number(partsFecha[0]) || new Date().getFullYear()
  const mes = (Number(partsFecha[1]) || 1) - 1 // 0-indexed
  const dia = Number(partsFecha[2]) || new Date().getDate()

  // Limpiar y normalizar la hora
  let horaLimpia = hora.trim()
  
  // Detectar AM / PM
  const esPM = /p\.?\s*m\.?|pm/i.test(horaLimpia)
  const esAM = /a\.?\s*m\.?|am/i.test(horaLimpia)

  // Eliminar meridianos para parsear números
  horaLimpia = horaLimpia.replace(/a\.?\s*m\.?|p\.?\s*m\.?|am|pm/i, '').trim()

  // Separar horas, minutos, segundos
  const partsHora = horaLimpia.split(':')
  let horas = Number(partsHora[0]) || 0
  const minutos = Number(partsHora[1]) || 0
  const segundos = Number(partsHora[2]) || 0

  // Ajustar formato 12h a 24h
  if (esPM && horas < 12) {
    horas += 12
  } else if (esAM && horas === 12) {
    horas = 0
  }

  return new Date(anio, mes, dia, horas, minutos, segundos)
}

/**
 * Calcula la diferencia en segundos entre dos fechas, garantizando un mínimo de 1 segundo.
 *
 * @param inicio Objeto Date de inicio
 * @param fin Objeto Date de fin
 * @returns Cantidad de segundos transcurridos
 */
export function calcularDiferenciaSegundos(inicio: Date, fin: Date): number {
  const diff = fin.getTime() - inicio.getTime()
  return Math.max(1, Math.floor(diff / 1000))
}

/** Duraciones visibles. Conserva las dos unidades mayores sin redondear hacia arriba. */
export function formatearSegundos(valor: number | null | undefined): string {
  if (valor == null || !Number.isFinite(valor)) return '—'
  const segundos = Math.max(0, Math.floor(valor))
  if (segundos < 60) return segundos + 's'
  const minutos = Math.floor(segundos / 60)
  const horas = Math.floor(minutos / 60)
  const principal = horas ? horas + 'h' : minutos + 'm'
  const resto = horas ? minutos % 60 : segundos % 60
  return resto ? principal + ' ' + resto + (horas ? 'm' : 's') : principal
}

export function formatearMinutos(valor: number | null | undefined): string {
  return formatearSegundos(valor == null ? null : Math.round(valor * 60))
}

export interface RangoSemanaISO {
  anio: number
  semanaNumero: number
  fechaInicio: string // YYYY-MM-DD (Lunes)
  fechaFin: string // YYYY-MM-DD (Domingo)
  fechasSemana: string[] // Array de 7 días YYYY-MM-DD
}

/**
 * Obtiene el rango de la semana ISO-8601 (Lunes a Domingo) para una fecha dada,
 * considerando la fecha de negocio si no se pasa ninguna fecha específica.
 */
export function obtenerRangoSemanaISO(fechaRef?: Date | string): RangoSemanaISO {
  let baseDate: Date
  if (typeof fechaRef === 'string') {
    const [y, m, d] = fechaRef.split('-').map(Number)
    baseDate = new Date(y, m - 1, d, 12, 0, 0)
  } else if (fechaRef) {
    baseDate = new Date(fechaRef)
  } else {
    const fn = obtenerFechaNegocio()
    const [y, m, d] = fn.split('-').map(Number)
    baseDate = new Date(y, m - 1, d, 12, 0, 0)
  }

  // Encontrar el lunes de esa semana
  const day = baseDate.getDay() // 0 = Dom, 1 = Lun, ..., 6 = Sab
  const diffToMonday = day === 0 ? -6 : 1 - day
  const lunes = new Date(baseDate)
  lunes.setDate(baseDate.getDate() + diffToMonday)

  const fechasSemana: string[] = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(lunes)
    d.setDate(lunes.getDate() + i)
    const yStr = d.getFullYear()
    const mStr = String(d.getMonth() + 1).padStart(2, '0')
    const dStr = String(d.getDate()).padStart(2, '0')
    fechasSemana.push(`${yStr}-${mStr}-${dStr}`)
  }

  // Número de semana ISO
  const target = new Date(lunes.valueOf())
  target.setDate(target.getDate() + 3) // Jueves de esa semana
  const thursdayYear = target.getFullYear()
  const firstThursday = target.valueOf()
  target.setMonth(0, 1)
  if (target.getDay() !== 4) {
    target.setMonth(0, 1 + ((4 - target.getDay()) + 7) % 7)
  }
  const semanaNumero = 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000)

  return {
    anio: thursdayYear,
    semanaNumero,
    fechaInicio: fechasSemana[0],
    fechaFin: fechasSemana[6],
    fechasSemana
  }
}
