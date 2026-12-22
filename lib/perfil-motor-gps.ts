import type { OpcionesReproductorGps } from './trayecto-gps'

/**
 * Perfiles experimentales del motor GPS. `actual`/`estable` conservan los
 * defaults productivos anteriores; `calibrado` es el perfil elegido por el
 * cierre del bloque 7D y sólo se activa de forma reversible cuando la
 * auditoría final lo apruebe.
 */
export type PerfilMotorGps = 'actual' | 'estable' | 'calibrado'

const OPCIONES_ESTABLE: OpcionesReproductorGps = Object.freeze({})
const OPCIONES_CALIBRADO: OpcionesReproductorGps = Object.freeze({
  transicionMaxMs: 30_000,
  velocidadTransicionMaximaMs: 3,
  toleranciaReanudacionMs: 1000,
  factorVelocidadMin: 0.8,
})

export const PERFILES_MOTOR_GPS: Readonly<Record<PerfilMotorGps, OpcionesReproductorGps>> = Object.freeze({
  actual: OPCIONES_ESTABLE,
  estable: OPCIONES_ESTABLE,
  calibrado: OPCIONES_CALIBRADO,
})

export const PERFIL_MOTOR_GPS_PRODUCCION: PerfilMotorGps = 'actual'

export const PERFILES_MOTOR_GPS_PRUEBA: readonly { id: PerfilMotorGps; etiqueta: string }[] = Object.freeze([
  { id: 'actual', etiqueta: 'Actual / estable' },
  { id: 'calibrado', etiqueta: 'Calibrado' },
])

export function esPerfilMotorGps(valor: unknown): valor is PerfilMotorGps {
  return valor === 'actual' || valor === 'estable' || valor === 'calibrado'
}

export function normalizarPerfilMotorGps(
  valor: unknown,
  porDefecto: PerfilMotorGps = PERFIL_MOTOR_GPS_PRODUCCION,
): PerfilMotorGps {
  return esPerfilMotorGps(valor) ? valor : porDefecto
}

export function etiquetaPerfilMotorGps(perfil: PerfilMotorGps): string {
  return perfil === 'calibrado' ? 'Calibrado' : 'Actual / estable'
}

// Selector reversible: por defecto producción queda en `actual`; un entorno
// puede fijar NEXT_PUBLIC_CHEFSY_PERFIL_GPS=calibrado (o volver a actual) sin
// consultas, tablas, dependencias ni variables obligatorias.
const PERFIL_ENTORNO = typeof process !== 'undefined'
  ? process.env.NEXT_PUBLIC_CHEFSY_PERFIL_GPS
  : undefined

export function perfilMotorGpsActivo(): PerfilMotorGps {
  if (PERFIL_ENTORNO === 'calibrado' || PERFIL_ENTORNO === 'actual' || PERFIL_ENTORNO === 'estable') {
    return PERFIL_ENTORNO
  }
  return PERFIL_MOTOR_GPS_PRODUCCION
}

export function opcionesPerfilMotorGps(
  perfil: PerfilMotorGps = perfilMotorGpsActivo(),
): OpcionesReproductorGps {
  return { ...PERFILES_MOTOR_GPS[perfil] }
}

/** Mezcla el perfil con opciones específicas de muestra o cadencia sin pisarlas. */
export function opcionesMotorGps(
  perfil?: PerfilMotorGps,
  opcionesEspecificas: OpcionesReproductorGps = {},
): OpcionesReproductorGps {
  const elegido = perfil ?? perfilMotorGpsActivo()
  return { ...PERFILES_MOTOR_GPS[elegido], ...opcionesEspecificas }
}

export function opcionesMotorGpsActivo(
  opcionesEspecificas: OpcionesReproductorGps = {},
): OpcionesReproductorGps {
  return opcionesMotorGps(undefined, opcionesEspecificas)
}