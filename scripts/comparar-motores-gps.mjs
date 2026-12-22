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
const soloBaseline = args.has('baseline')
const escenarioPedido = args.get('escenario') ?? 'ambos'
const escenarios = escenarioPedido === 'ambos'
  ? ['limpio', 'estres']
  : [escenarioPedido === 'limpio' ? 'limpio' : 'estres']

const intervalos = [2500, 5000, 8000, 15000]
const jitters = [0, 1000, 3000, 5000]
const perdidas = [0, 10, 30, 60]
const cadetes = [1, 20]
const SEMILLA = 20261220

const FLAGS_LIMPIO = {
  semaforos: false,
  detencionProlongada: false,
  recuperacionSenal: false,
  correccionBrusca: false,
  desvio: false,
  fueraDeOrden: false,
  cambioCadete: false,
}
const FLAGS_ESTRES = {
  semaforos: true,
  detencionProlongada: true,
  recuperacionSenal: true,
  correccionBrusca: true,
  desvio: true,
  fueraDeOrden: true,
  cambioCadete: true,
}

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
const fmt = (v, dec = 2) => Number(v).toFixed(dec)
const promedio = (grupo, motor, k) => grupo.n ? grupo[motor][k] / grupo.n : 0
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

const tablaEncabezado = () => {
  console.log('| Valor | Motor | Salto máx. (m) | Salto sin resync (m) | Resync lógico (flota · /cad) | Detenido con cola (ms/cad · flota ms · %) | Esperando datos (ms/cad · flota ms · %) | Mov. ficticio (ms/cad · flota ms · %) | Latencia (ms total · cola · espera) | Desv. tray. (m) | Desv. vel. (km/h) | Var. vel. (km/h·s) | Vibración (ms/cad · flota ms · %) | Correcciones (flota · aplicadas · retenidas) | Buffer prom. (ms) | Proc. (ms/paso) | Descartadas |')
  console.log('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
}

const filaGrupo = (valor, motor, grupo) =>
  '| ' + valor + ' | ' + motor + ' | ' +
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
  fmt(promedio(grupo, motor, 'muestrasDescartadas'), 1) + ' |'

const imprimirGrupo = (titulo, mapa) => {
  console.log('\n### ' + titulo)
  tablaEncabezado()
  for (const [valor, grupo] of mapa) {
    for (const motor of ['nuevo', 'legado']) console.log(filaGrupo(valor, motor, grupo))
  }
}

const ejecutarBaseline = () => {
  console.log('## Baseline Astra — 1 cadete, 40 km/h, ' + (duracionMs / 1000) +
    ' s, sin semáforos, jitter ni pérdidas, semilla ' + SEMILLA)
  console.log('| Intervalo (ms) | Motor | Salto máx. (m) | Salto sin resync (m) | Resync lógico | Latencia (s) | Latencia cola (s) | Latencia espera (s) | Det. esperando datos (ms/cad) | Det. con cola (ms/cad) | Desv. tray. (m) | Desv. vel. (km/h) | Var. vel. (km/h·s) | Calendario igual |')
  console.log('|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|')
  for (const intervaloGpsMs of intervalos) {
    const comp = compararMotoresLaboratorio({
      ...FLAGS_LIMPIO, cadetes: 1, velocidadKmh: 40, intervaloGpsMs,
      jitterRedMs: 0, perdidaPaquetesPct: 0, semilla: SEMILLA,
    }, duracionMs)
    for (const motor of ['nuevo', 'legado']) {
      const m = comp[motor]
      console.log('| ' + intervaloGpsMs + ' | ' + motor + ' | ' +
        fmt(m.mayorSaltoVisualM) + ' | ' + fmt(m.mayorSaltoNoResyncM) + ' | ' +
        fmt(m.resincronizaciones, 0) + ' | ' +
        fmt(m.latenciaVisualMs / 1000) + ' | ' +
        fmt(m.latenciaColaMs / 1000) + ' | ' +
        fmt(m.latenciaEsperaDatosMs / 1000) + ' | ' +
        fmt(m.tiempoDetenidoEsperandoDatosMs, 0) + ' | ' +
        fmt(m.tiempoDetenidoIncorrectoMs, 0) + ' | ' +
        fmt(m.desviacionTrayectoriaM) + ' | ' +
        fmt(m.desviacionVelocidadKmh) + ' | ' +
        fmt(m.variacionVelocidadKmh, 1) + ' | ' +
        (comp.calendarioIgual && comp.mismasMuestras ? 'sí' : 'no') + ' |')
    }
  }

  console.log('\n## Recuperación de señal 45–65 s — 1 cadete, 40 km/h, ' + (duracionMs / 1000) +
    ' s, semáforos, jitter y pérdidas en cero salvo el corte de 45 a 65 s')
  console.log('| Intervalo (ms) | Motor | Resync lógico | Salto máx. (m) | Salto sin resync (m) | Latencia (s) | Det. esperando datos (ms/cad) | Correcciones (total · apl. · ret.) | Var. vel. (km/h·s) | Presentación controlada | Calendario igual |')
  console.log('|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---|')
  for (const intervaloGpsMs of intervalos) {
    const comp = compararMotoresLaboratorio({
      ...FLAGS_LIMPIO, recuperacionSenal: true, cadetes: 1, velocidadKmh: 40,
      intervaloGpsMs, jitterRedMs: 0, perdidaPaquetesPct: 0, semilla: SEMILLA,
    }, duracionMs)
    const n = comp.nuevo
    const controlada = comp.calendarioIgual && comp.mismasMuestras &&
      n.resincronizaciones >= 1 &&
      n.mayorSaltoNoResyncM < 5 &&
      n.correccionesImportantes >= 1 &&
      n.correccionesAplicadas >= 1 &&
      comp.legado.resincronizaciones === 0
    for (const motor of ['nuevo', 'legado']) {
      const m = comp[motor]
      console.log('| ' + intervaloGpsMs + ' | ' + motor + ' | ' +
        fmt(m.resincronizaciones, 0) + ' | ' +
        fmt(m.mayorSaltoVisualM) + ' | ' +
        fmt(m.mayorSaltoNoResyncM) + ' | ' +
        fmt(m.latenciaVisualMs / 1000) + ' | ' +
        fmt(m.tiempoDetenidoEsperandoDatosMs, 0) + ' | ' +
        fmtCorrecciones({ n: 1, nuevo: motor === 'nuevo' ? n : comp.legado, legado: comp.legado }, motor) + ' | ' +
        fmt(m.variacionVelocidadKmh, 1) + ' | ' +
        (motor === 'nuevo' ? (controlada ? 'sí' : 'no') : 'no aplica') + ' | ' +
        (comp.calendarioIgual && comp.mismasMuestras ? 'sí' : 'no') + ' |')
    }
  }
}

if (soloBaseline) {
  ejecutarBaseline()
  process.exit(0)
}

const filas = []
const escenariosResumen = []
let mismasMuestras = true
let calendarioIgual = true
let eventosCalendario = 0

for (const escenario of escenarios) {
  const flags = escenario === 'limpio' ? FLAGS_LIMPIO : FLAGS_ESTRES
  const porIntervalo = new Map(intervalos.map(v => [v, { n: 0, nuevo: acumular(), legado: acumular() }]))
  const porJitter = new Map(jitters.map(v => [v, { n: 0, nuevo: acumular(), legado: acumular() }]))
  const porPerdida = new Map(perdidas.map(v => [v, { n: 0, nuevo: acumular(), legado: acumular() }]))
  const porCadetes = new Map(cadetes.map(v => [v, { n: 0, nuevo: acumular(), legado: acumular() }]))
  const total = { n: 0, nuevo: acumular(), legado: acumular() }

  const sumar = (destino, metricas) => {
    for (const k of claves) destino[k] += Number(metricas[k] ?? 0)
  }

  for (const intervaloGpsMs of intervalos) {
    for (const jitterRedMs of jitters) {
      for (const perdidaPaquetesPct of perdidas) {
        for (const nCadetes of cadetes) {
          const comp = compararMotoresLaboratorio({
            ...flags, intervaloGpsMs, jitterRedMs, perdidaPaquetesPct,
            cadetes: nCadetes, velocidadKmh: 40, semilla: SEMILLA,
          }, duracionMs)
          if (!comp.mismasMuestras) mismasMuestras = false
          if (!comp.calendarioIgual) calendarioIgual = false
          eventosCalendario += comp.eventosCalendario
          filas.push({
            escenario, intervaloGpsMs, jitterRedMs, perdidaPaquetesPct,
            cadetes: nCadetes, nuevo: comp.nuevo, legado: comp.legado,
          })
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
  escenariosResumen.push({
    escenario, total,
    grupos: [
      ['Global', new Map([['Todos', total]])],
      ['Por intervalo GPS (ms)', new Map([...porIntervalo.entries()].map(([v, g]) => [v + ' ms', g]))],
      ['Por jitter de red (ms)', new Map([...porJitter.entries()].map(([v, g]) => [v + ' ms', g]))],
      ['Por pérdida de paquetes (%)', new Map([...porPerdida.entries()].map(([v, g]) => [v + ' %', g]))],
      ['Por cadetes', new Map([...porCadetes.entries()].map(([v, g]) => [String(v), g]))],
    ],
  })
}

console.log(
  'Comparación A/B laboratorio GPS — duración simulada:', duracionMs,
  'ms — escenarios:', escenarios.join(', '),
  '— combinaciones por escenario:', filas.length / escenarios.length,
  '— combinaciones totales:', filas.length,
  '— mismas muestras:', mismasMuestras,
  '— calendario completo igual:', calendarioIgual,
  '— eventos de calendario:', eventosCalendario,
)
console.log('Métricas de tiempo normalizadas por cadete; también se muestra el acumulado de flota y el porcentaje sobre tiempo-cadete simulado.')
console.log('Resync lógico: conteo de control del motor. La transición visual efectiva se valida aparte con resincronizarMarcador (DOM y CircleMarker).')

for (const resumen of escenariosResumen) {
  console.log('\n# Escenario: ' + resumen.escenario)
  for (const [titulo, mapa] of resumen.grupos) imprimirGrupo(titulo, mapa)
}

if (mostrarTodo) {
  console.log('\n### Detalle por combinación')
  console.log('| Escenario | Intervalo | Jitter | Pérdida | Cadetes | Motor | Salto máx. | Sin resync | Resync lógico (flota · /cad) | Detenido con cola (cad · flota · %) | Esperando datos (cad · flota · %) | Ficticio (cad · flota · %) | Latencia (total · cola · espera) | Desv. tray. | Desv. vel. | Var. vel. | Vibración (cad · flota · %) | Correcciones (flota · apl. · ret.) | Buffer | Proc. |')
  console.log('|---|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
  for (const f of filas) {
    for (const motor of ['nuevo', 'legado']) {
      const m = f[motor]
      const grupo = motor === 'nuevo'
        ? { n: 1, nuevo: m, legado: { ...m } }
        : { n: 1, nuevo: { ...m }, legado: m }
      console.log('| ' + [f.escenario, f.intervaloGpsMs, f.jitterRedMs, f.perdidaPaquetesPct, f.cadetes, motor].join(' | ') + ' | ' +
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
