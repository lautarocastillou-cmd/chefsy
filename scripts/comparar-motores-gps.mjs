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
  'tiempoDetenidoIncorrectoMs',
  'movimientoFicticioMs',
  'latenciaVisualMs',
  'desviacionTrayectoriaM',
  'desviacionVelocidadKmh',
  'variacionVelocidadKmh',
  'vibracionDetencionMs',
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
        const fila = {
          intervaloGpsMs, jitterRedMs, perdidaPaquetesPct, cadetes: nCadetes,
          nuevo: comp.nuevo, legado: comp.legado,
        }
        filas.push(fila)
        for (const grupo of [porIntervalo.get(intervaloGpsMs), porJitter.get(jitterRedMs), porPerdida.get(perdidaPaquetesPct), porCadetes.get(nCadetes), total]) {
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

console.log('Comparación A/B laboratorio GPS — duración simulada:', duracionMs, 'ms — combinaciones:', filas.length, '— mismas muestras:', mismasMuestras)

const imprimirGrupo = (titulo, mapa) => {
  console.log('\n### ' + titulo)
  console.log('| Valor | Motor | Salto máx. (m) | Salto sin resync (m) | Resync | Detenido incorrecto (ms) | Movimiento ficticio (ms) | Latencia (ms) | Desv. tray. (m) | Desv. vel. (km/h) | Variación vel. (km/h·s) | Vibración detenido (ms) | Buffer prom. (ms) | Proc. (ms/paso) | Descartadas |')
  console.log('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
  for (const [valor, grupo] of mapa) {
    for (const motor of ['nuevo', 'legado']) {
      const g = { nuevo: grupo.nuevo, legado: grupo.legado }
      console.log('| ' + valor + ' | ' + motor + ' | ' +
        fmt(promedio(grupo, motor, 'mayorSaltoVisualM')) + ' | ' +
        fmt(promedio(grupo, motor, 'mayorSaltoNoResyncM')) + ' | ' +
        fmt(promedio(grupo, motor, 'resincronizaciones'), 1) + ' | ' +
        fmt(promedio(grupo, motor, 'tiempoDetenidoIncorrectoMs'), 0) + ' | ' +
        fmt(promedio(grupo, motor, 'movimientoFicticioMs'), 0) + ' | ' +
        fmt(promedio(grupo, motor, 'latenciaVisualMs'), 0) + ' | ' +
        fmt(promedio(grupo, motor, 'desviacionTrayectoriaM')) + ' | ' +
        fmt(promedio(grupo, motor, 'desviacionVelocidadKmh')) + ' | ' +
        fmt(promedio(grupo, motor, 'variacionVelocidadKmh'), 1) + ' | ' +
        fmt(promedio(grupo, motor, 'vibracionDetencionMs'), 0) + ' | ' +
        fmt(promedio(grupo, motor, 'bufferPromedioMs'), 0) + ' | ' +
        fmt(promedio(grupo, motor, 'procesamientoMotorPromedioMs'), 4) + ' | ' +
        fmt(promedio(grupo, motor, 'muestrasDescartadas'), 1) + ' |')
    }
  }
}

imprimirGrupo('Por intervalo GPS (ms)', new Map([...porIntervalo.entries()].map(([v, g]) => [v + ' ms', g])))
imprimirGrupo('Por jitter de red (ms)', new Map([...porJitter.entries()].map(([v, g]) => [v + ' ms', g])))
imprimirGrupo('Por pérdida de paquetes (%)', new Map([...porPerdida.entries()].map(([v, g]) => [v + ' %', g])))
imprimirGrupo('Por cadetes', new Map([...porCadetes.entries()].map(([v, g]) => [String(v), g])))
imprimirGrupo('Global', new Map([['Todos', total]]))

if (mostrarTodo) {
  console.log('\n### Detalle por combinación')
  console.log('| Intervalo | Jitter | Pérdida | Cadetes | Motor | Salto máx. | Sin resync | Resync | Det. incorrecto | Ficticio | Latencia | Desv. tray. | Desv. vel. | Var. vel. | Vibración det. | Buffer | Proc. |')
  console.log('|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
  for (const f of filas) {
    for (const motor of ['nuevo', 'legado']) {
      const m = f[motor]
      console.log('| ' + [f.intervaloGpsMs, f.jitterRedMs, f.perdidaPaquetesPct, f.cadetes, motor].join(' | ') + ' | ' +
        [m.mayorSaltoVisualM, m.mayorSaltoNoResyncM, m.resincronizaciones, m.tiempoDetenidoIncorrectoMs,
          m.movimientoFicticioMs, m.latenciaVisualMs, m.desviacionTrayectoriaM, m.desviacionVelocidadKmh,
          m.variacionVelocidadKmh, m.vibracionDetencionMs, m.bufferPromedioMs, m.procesamientoMotorPromedioMs]
          .map(v => typeof v === 'number' ? v.toFixed(2) : String(v)).join(' | ') + ' |')
    }
  }
}
