import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (error) {
      if (error?.code === 'ERR_MODULE_NOT_FOUND' && specifier.startsWith('.')) {
        return nextResolve(specifier + '.ts', context)
      }
      throw error
    }
  },
})

const { compararMotoresLaboratorio } = await import('../lib/laboratorio-gps.ts')

const args = new Map(process.argv.slice(2).map(arg => {
  const [k, v] = arg.replace(/^--/, '').split('=')
  return [k, v ?? 'true']
}))
const duracionMs = Number(args.get('duracion') ?? 90_000)
const mostrarTodo = args.has('full')

const intervalos = [2500, 5000, 8000, 15000]
const jitters = [0, 1000, 3000, 5000]
const perdidas = [0, 10, 30, 60]
const cadetes = [1, 20]

const claves = [
  'mayorSaltoVisualM',
  'mayorSaltoNoResyncM',
  'resincronizaciones',
  'resincronizacionesPorCadete',
  'tiempoDetenidoIncorrectoMs',
  'tiempoDetenidoIncorrectoFlotaMs',
  'porcentajeTiempoDetenidoIncorrecto',
  'tiempoDetenidoEsperandoDatosMs',
  'tiempoDetenidoEsperandoDatosFlotaMs',
  'porcentajeTiempoDetenidoEsperandoDatos',
  'movimientoFicticioMs',
  'movimientoFicticioFlotaMs',
  'porcentajeMovimientoFicticio',
  'vibracionDetencionMs',
  'vibracionDetencionFlotaMs',
  'porcentajeVibracionDetencion',
  'latenciaVisualMs',
  'latenciaColaMs',
  'latenciaEsperaDatosMs',
  'desviacionTrayectoriaM',
  'desviacionVelocidadKmh',
  'variacionVelocidadKmh',
  'correccionesImportantes',
  'correccionesAplicadas',
  'correccionesRetenidas',
  'correccionesImportantesPorCadete',
  'bufferPromedioMs',
  'procesamientoMotorPromedioMs',
  'muestrasDescartadas',
]

const acumular = () => Object.fromEntries(claves.map(k => [k, 0]))
const filas = []
const porIntervalo = new Map(intervalos.map(v => [v, { n: 0, nuevo: acumular(), legado: acumular() }]))
const porJitter = new Map(jitters.map(v => [v, { n: 0, nuevo: acumular(), legado: acumular() }]))
const porPerdida = new Map(perdidas.map(v => [v, { n: 0, nuevo: acumular(), legado: acumular() }]))
const porCadetes = new Map(cadetes.map(v => [v, { n: 0, nuevo: acumular(), legado: acumular() }]))
const total = { n: 0, nuevo: acumular(), legado: acumular() }
let mismasMuestras = true
let calendarioIgual = true
let eventosCalendario = 0

const sumar = (destino, metricas) => {
  for (const k of claves) destino[k] += Number(metricas[k] ?? 0)
}

for (const intervaloGpsMs of intervalos) {
  for (const jitterRedMs of jitters) {
    for (const perdidaPaquetesPct of perdidas) {
      for (const nCadetes of cadetes) {
        const comp = compararMotoresLaboratorio({
          intervaloGpsMs, jitterRedMs, perdidaPaquetesPct, cadetes: nCadetes,
          velocidadKmh: 40, semaforos: true, semilla: 20261220,
          detencionProlongada: true, recuperacionSenal: true, correccionBrusca: true,
          desvio: true, fueraDeOrden: true, cambioCadete: true,
        }, duracionMs)
        if (!comp.mismasMuestras) mismasMuestras = false
        if (!comp.calendarioIgual) calendarioIgual = false
        eventosCalendario += comp.eventosCalendario
        const fila = {
          intervaloGpsMs, jitterRedMs, perdidaPaquetesPct, cadetes: nCadetes,
          nuevo: comp.nuevo, legado: comp.legado,
        }
        filas.push(fila)
        for (const grupo of [
          porIntervalo.get(intervaloGpsMs), porJitter.get(jitterRedMs),
          porPerdida.get(perdidaPaquetesPct), porCadetes.get(nCadetes), total,
        ]) {
          grupo.n++
          sumar(grupo.nuevo, comp.nuevo)
          sumar(grupo.legado, comp.legado)
        }
      }
    }
  }
}

const promedio = (grupo, motor, k) => grupo.n ? grupo[motor][k] / grupo.n : 0
const fmt = (v, dec = 2) => Number(v).toFixed(dec)
const fmtTiempoFlota = (grupo, motor, porCadete, flota, porcentaje, dec = 0) =>
  fmt(promedio(grupo, motor, porCadete), dec) + ' · ' +
  fmt(promedio(grupo, motor, flota), dec) + ' flota · ' +
  fmt(promedio(grupo, motor, porcentaje), 1) + '%'
const fmtLatencia = (grupo, motor) =>
  fmt(promedio(grupo, motor, 'latenciaVisualMs'), 0) + ' · ' +
  fmt(promedio(grupo, motor, 'latenciaColaMs'), 0) + ' cola · ' +
  fmt(promedio(grupo, motor, 'latenciaEsperaDatosMs'), 0) + ' espera'
const fmtCorrecciones = (grupo, motor) =>
  fmt(promedio(grupo, motor, 'correccionesImportantes'), 1) + ' · ' +
  fmt(promedio(grupo, motor, 'correccionesAplicadas'), 1) + ' aplicadas · ' +
  fmt(promedio(grupo, motor, 'correccionesRetenidas'), 1) + ' retenidas'

console.log(
  'Comparación A/B laboratorio GPS — duración simulada:', duracionMs,
  'ms — combinaciones:', filas.length,
  '— mismas muestras:', mismasMuestras,
  '— calendario completo igual:', calendarioIgual,
  '— eventos de calendario:', eventosCalendario,
)
console.log('Métricas de tiempo normalizadas por cadete; también se muestra el acumulado de flota y el porcentaje sobre tiempo-cadete simulado.')

const imprimirGrupo = (titulo, mapa) => {
  console.log('\n### ' + titulo)
  console.log('| Valor | Motor | Salto máx. (m) | Salto sin resync (m) | Resync (flota · /cad) | Detenido con cola (ms/cad · flota ms · %) | Esperando datos (ms/cad · flota ms · %) | Mov. ficticio (ms/cad · flota ms · %) | Latencia (ms total · cola · espera) | Desv. tray. (m) | Desv. vel. (km/h) | Var. vel. (km/h·s) | Vibración (ms/cad · flota ms · %) | Correcciones (flota · aplicadas · retenidas) | Buffer prom. (ms) | Proc. (ms/paso) | Descartadas |')
  console.log('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
  for (const [valor, grupo] of mapa) {
    for (const motor of ['nuevo', 'legado']) {
      console.log('| ' + valor + ' | ' + motor + ' | ' +
        fmt(promedio(grupo, motor, 'mayorSaltoVisualM')) + ' | ' +
        fmt(promedio(grupo, motor, 'mayorSaltoNoResyncM')) + ' | ' +
        fmt(promedio(grupo, motor, 'resincronizaciones'), 1) + ' · ' +
        fmt(promedio(grupo, motor, 'resincronizacionesPorCadete'), 2) + ' | ' +
        fmtTiempoFlota(grupo, motor, 'tiempoDetenidoIncorrectoMs', 'tiempoDetenidoIncorrectoFlotaMs', 'porcentajeTiempoDetenidoIncorrecto') + ' | ' +
        fmtTiempoFlota(grupo, motor, 'tiempoDetenidoEsperandoDatosMs', 'tiempoDetenidoEsperandoDatosFlotaMs', 'porcentajeTiempoDetenidoEsperandoDatos') + ' | ' +
        fmtTiempoFlota(grupo, motor, 'movimientoFicticioMs', 'movimientoFicticioFlotaMs', 'porcentajeMovimientoFicticio') + ' | ' +
        fmtLatencia(grupo, motor) + ' | ' +
        fmt(promedio(grupo, motor, 'desviacionTrayectoriaM')) + ' | ' +
        fmt(promedio(grupo, motor, 'desviacionVelocidadKmh')) + ' | ' +
        fmt(promedio(grupo, motor, 'variacionVelocidadKmh'), 1) + ' | ' +
        fmtTiempoFlota(grupo, motor, 'vibracionDetencionMs', 'vibracionDetencionFlotaMs', 'porcentajeVibracionDetencion') + ' | ' +
        fmtCorrecciones(grupo, motor) + ' | ' +
        fmt(promedio(grupo, motor, 'bufferPromedioMs'), 0) + ' | ' +
        fmt(promedio(grupo, motor, 'procesamientoMotorPromedioMs'), 4) + ' | ' +
        fmt(promedio(grupo, motor, 'muestrasDescartadas'), 1) + ' |')
    }
  }
}

imprimirGrupo('Global', new Map([['Todos', total]]))
imprimirGrupo('Por intervalo GPS (ms)', new Map([...porIntervalo.entries()].map(([v, g]) => [v + ' ms', g])))
imprimirGrupo('Por jitter de red (ms)', new Map([...porJitter.entries()].map(([v, g]) => [v + ' ms', g])))
imprimirGrupo('Por pérdida de paquetes (%)', new Map([...porPerdida.entries()].map(([v, g]) => [v + ' %', g])))
imprimirGrupo('Por cadetes', new Map([...porCadetes.entries()].map(([v, g]) => [String(v), g])))

if (mostrarTodo) {
  console.log('\n### Detalle por combinación')
  console.log('| Intervalo | Jitter | Pérdida | Cadetes | Motor | Salto máx. | Sin resync | Resync (flota · /cad) | Detenido con cola (cad · flota · %) | Esperando datos (cad · flota · %) | Ficticio (cad · flota · %) | Latencia (total · cola · espera) | Desv. tray. | Desv. vel. | Var. vel. | Vibración (cad · flota · %) | Correcciones (flota · apl · ret) | Buffer | Proc. |')
  console.log('|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
  for (const f of filas) {
    for (const motor of ['nuevo', 'legado']) {
      const m = f[motor]
      const grupo = (motor === 'nuevo' ? { n: 1, nuevo: m, legado: { ...m } } : { n: 1, nuevo: { ...m }, legado: m })
      console.log('| ' + [f.intervaloGpsMs, f.jitterRedMs, f.perdidaPaquetesPct, f.cadetes, motor].join(' | ') + ' | ' +
        fmt(m.mayorSaltoVisualM) + ' | ' + fmt(m.mayorSaltoNoResyncM) + ' | ' +
        fmt(m.resincronizaciones, 1) + ' · ' + fmt(m.resincronizacionesPorCadete, 2) + ' | ' +
        fmtTiempoFlota(grupo, motor, 'tiempoDetenidoIncorrectoMs', 'tiempoDetenidoIncorrectoFlotaMs', 'porcentajeTiempoDetenidoIncorrecto') + ' | ' +
        fmtTiempoFlota(grupo, motor, 'tiempoDetenidoEsperandoDatosMs', 'tiempoDetenidoEsperandoDatosFlotaMs', 'porcentajeTiempoDetenidoEsperandoDatos') + ' | ' +
        fmtTiempoFlota(grupo, motor, 'movimientoFicticioMs', 'movimientoFicticioFlotaMs', 'porcentajeMovimientoFicticio') + ' | ' +
        fmtLatencia(grupo, motor) + ' | ' +
        fmt(m.desviacionTrayectoriaM) + ' | ' + fmt(m.desviacionVelocidadKmh) + ' | ' + fmt(m.variacionVelocidadKmh, 1) + ' | ' +
        fmtTiempoFlota(grupo, motor, 'vibracionDetencionMs', 'vibracionDetencionFlotaMs', 'porcentajeVibracionDetencion') + ' | ' +
        fmtCorrecciones(grupo, motor) + ' | ' +
        fmt(m.bufferPromedioMs, 0) + ' | ' + fmt(m.procesamientoMotorPromedioMs, 4) + ' |')
    }
  }
}
