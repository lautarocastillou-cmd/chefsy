import type { PuntoLaboratorio, SimuladorLaboratorio } from './laboratorio-gps'

// Saltar solo la espera inicial. El motor recibe los mismos tiempos y distancias que en A/B.
export function prepararInicioDemo(sim: SimuladorLaboratorio) {
  if (sim.estado().metricas.tiempoSimuladoMs !== 0) return
  const primera = sim.calendario().reduce((t, e) => Math.min(t, e.llegadaMs), 30_000)
  avanzarPorPasos(sim, primera)
}

// Recuperar cuadros lentos con un límite de trabajo tras un bloqueo prolongado.
export function avanzarCuadroDemo(sim: SimuladorLaboratorio, deltaRealMs: number, multiplicador: number) {
  avanzarPorPasos(sim, Math.min(1250, deltaRealMs) * multiplicador)
}

function avanzarPorPasos(sim: SimuladorLaboratorio, duracionMs: number) {
  for (let restante = duracionMs; restante > 0; restante -= 250) {
    sim.avanzarSimulacion(Math.min(250, restante))
  }
}

// Circuito público de demostración en Catamarca, calculado una vez con OSRM local.
// Geometría © OpenStreetMap contributors, ODbL. Sin información de pedidos.
const circuito: PuntoLaboratorio[] = [
  [-28.463994, -65.779897],
  [-28.463096, -65.779921],
  [-28.463065, -65.779356],
  [-28.463032, -65.77851],
  [-28.462959, -65.777008],
  [-28.462451, -65.777019],
  [-28.462006, -65.777029],
  [-28.461764, -65.777035],
  [-28.461265, -65.777047],
  [-28.461131, -65.777049],
  [-28.460995, -65.777051],
  [-28.460911, -65.777053],
  [-28.460441, -65.777064],
  [-28.460432, -65.776623],
  [-28.460406, -65.775643],
  [-28.460398, -65.775375],
  [-28.460389, -65.775107],
  [-28.46064, -65.775095],
  [-28.461697, -65.775044],
  [-28.462445, -65.775011],
  [-28.462595, -65.774996],
  [-28.462751, -65.774965],
  [-28.462841, -65.774941],
  [-28.462972, -65.774851],
  [-28.463093, -65.774768],
  [-28.46327, -65.774617],
  [-28.463444, -65.774453],
  [-28.463582, -65.774295],
  [-28.463654, -65.774205],
  [-28.463729, -65.774119],
  [-28.463868, -65.77391],
  [-28.463957, -65.773733],
  [-28.464031, -65.773561],
  [-28.464044, -65.773749],
  [-28.464069, -65.774122],
  [-28.464116, -65.774789],
  [-28.464117, -65.774798],
  [-28.46417, -65.775539],
  [-28.464257, -65.776972],
  [-28.464292, -65.777536],
  [-28.464351, -65.778465],
  [-28.465633, -65.778417],
  [-28.466009, -65.778406],
  [-28.466942, -65.77838],
  [-28.466977, -65.77886],
  [-28.467046, -65.779832],
  [-28.466986, -65.77985],
  [-28.465798, -65.779878],
  [-28.465726, -65.779865],
  [-28.464923, -65.779889],
  [-28.464466, -65.779885],
]

export function rutaDemoGps(indice: number, completo = false): PuntoLaboratorio[] {
  // Distintos puntos de partida, mismo sentido de circulación. Dejar el final separado.
  const inicio = (indice * 19) % circuito.length
  return Array.from({length: circuito.length + (completo ? 1 : -5)}, (_, i) => circuito[(inicio + i) % circuito.length])
}
