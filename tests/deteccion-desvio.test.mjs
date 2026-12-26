import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

if (!globalThis.__chefsyResolverPruebas) {
  globalThis.__chefsyResolverPruebas = true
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
}

const {
  crearDetectorDesvio,
  diferenciaAngularGrados,
  distanciaMetrosRuta,
  rumboEntrePuntos,
  recortarGeometriaDesdeProgreso,
} = await import('../lib/deteccion-desvio.ts')

const LAT = -28.4628
const LNG = -65.7785
const punto = (norte, este = 0) => [
  LAT + norte / 111_320,
  LNG + este / (111_320 * Math.cos(LAT * Math.PI / 180)),
]
const rutaRecta = [punto(0), punto(100), punto(200), punto(300), punto(500)]
const rutaDoblaDerecha = [punto(0), punto(100), punto(100, 120), punto(100, 260)]
const T0 = 1_700_000_000_000

const leer = (detector, datos) => detector.evaluar({
  identidad: 'viaje-1',
  timestamp: T0,
  recibidoEn: 1000,
  precisionM: 5,
  ...datos,
})

const avanzar = (detector, { desdeT = 0, hastaT, pasoMs = 2500, posicion, precisionM = 5, rumbo, velocidad, intervalo = pasoMs, geometria }) => {
  const salida = []
  for (let t = desdeT; t <= hastaT; t += pasoMs) {
    salida.push(leer(detector, {
      posicion: posicion(t),
      timestamp: T0 + t,
      recibidoEn: 1000 + t,
      precisionM,
      rumboGrados: typeof rumbo === 'function' ? rumbo(t) : rumbo,
      velocidadMps: typeof velocidad === 'function' ? velocidad(t) : velocidad,
      intervaloEsperadoMs: intervalo,
      geometria,
    }))
  }
  return salida
}

test('11B.9 1-2: movimiento recto y giro correcto de 90 grados no generan desvío', () => {
  const detector = crearDetectorDesvio()
  const recta = avanzar(detector, {
    hastaT: 10_000,
    posicion: t => punto(t * 0.008),
    rumbo: 0,
    velocidad: 8,
    geometria: rutaRecta,
  })
  assert.ok(recta.every(s => s.estado === 'sobre-ruta'))
  assert.ok(recta.every(s => !s.debeRecalcular))
  assert.equal(recta[recta.length - 1].evidencias, 0)
  assert.ok(recta[recta.length - 1].progresoM > 60)

  const giroConRuta = crearDetectorDesvio()
  const salidasGiro = []
  for (let i = 0; i <= 14; i++) {
    const t = i * 2500
    const metros = t * 0.008
    const pos = metros <= 100 ? punto(metros) : punto(100, metros - 100)
    salidasGiro.push(leer(giroConRuta, {
      posicion: pos,
      timestamp: T0 + t,
      recibidoEn: 1000 + t,
      precisionM: 5,
      rumboGrados: metros <= 100 ? 0 : 90,
      velocidadMps: 8,
      intervaloEsperadoMs: 2500,
      geometria: rutaDoblaDerecha,
    }))
  }
  assert.ok(salidasGiro.every(s => s.estado === 'sobre-ruta'), JSON.stringify(salidasGiro.map(s => s.estado)))
  assert.ok(salidasGiro.every(s => !s.debeRecalcular))
})

test('11B.9 3-4: giro incorrecto y seguir derecho cuando debía doblar confirman antes de 55 m', () => {
  const detector = crearDetectorDesvio()
  const salidas = []
  for (let i = 0; i <= 9; i++) {
    const t = i * 2500
    const metros = t * 0.008
    salidas.push(leer(detector, {
      posicion: punto(Math.min(metros, 100) + Math.max(0, metros - 100), 0),
      timestamp: T0 + t,
      recibidoEn: 1000 + t,
      precisionM: 5,
      // Sigue derecho por la calle norte cuando la ruta dobla al este.
      rumboGrados: 0,
      velocidadMps: 8,
      intervaloEsperadoMs: 2500,
      geometria: rutaDoblaDerecha,
    }))
  }
  const confirmada = salidas.find(s => s.estado === 'desvio-confirmado')
  assert.ok(confirmada, JSON.stringify(salidas.map(s => [s.estado, s.distanciaLateralM])))
  assert.equal(confirmada.debeRecalcular, true)
  assert.ok(confirmada.distanciaLateralM < 55, 'detecta antes del umbral fijo de 55 m: ' + confirmada.distanciaLateralM)
  assert.ok(confirmada.confianza >= 0.75)

  const giroMalo = crearDetectorDesvio()
  const salidasMalo = []
  for (let i = 0; i <= 9; i++) {
    const t = i * 2500
    const metros = t * 0.008
    const pos = metros <= 100
      ? punto(metros)
      : punto(100, -(metros - 100))
    salidasMalo.push(leer(giroMalo, {
      posicion: pos,
      timestamp: T0 + t,
      recibidoEn: 1000 + t,
      precisionM: 5,
      rumboGrados: metros <= 100 ? 0 : 270,
      velocidadMps: 8,
      intervaloEsperadoMs: 2500,
      geometria: rutaDoblaDerecha,
    }))
  }
  assert.ok(salidasMalo.some(s => s.estado === 'desvio-confirmado' && s.debeRecalcular))
})

test('11B.9 5-6: calle paralela y calle paralela con GPS impreciso', () => {
  const paralela = crearDetectorDesvio()
  const salidas = []
  for (let i = 0; i <= 4; i++) {
    const t = i * 2500
    salidas.push(leer(paralela, {
      posicion: punto(t * 0.008, 38),
      timestamp: T0 + t,
      recibidoEn: 1000 + t,
      precisionM: 5,
      rumboGrados: 0,
      velocidadMps: 8,
      intervaloEsperadoMs: 2500,
      geometria: rutaRecta,
    }))
  }
  assert.ok(salidas.some(s => s.estado === 'desvio-confirmado'))
  assert.ok(salidas.filter(s => s.debeRecalcular).length > 0)

  const imprecisa = crearDetectorDesvio()
  const salidasImprecisa = []
  for (let i = 0; i <= 4; i++) {
    const t = i * 2500
    salidasImprecisa.push(leer(imprecisa, {
      posicion: punto(t * 0.008, 38),
      timestamp: T0 + t,
      recibidoEn: 1000 + t,
      precisionM: 45,
      rumboGrados: 0,
      velocidadMps: 8,
      intervaloEsperadoMs: 2500,
      geometria: rutaRecta,
    }))
  }
  assert.ok(salidasImprecisa.every(s => s.estado !== 'desvio-confirmado'))
  assert.ok(salidasImprecisa.every(s => !s.debeRecalcular))
})

test('11B.9 7: movimiento en sentido contrario se reconoce con evidencia sostenida', () => {
  const detector = crearDetectorDesvio()
  const salidas = []
  for (let i = 0; i <= 4; i++) {
    const t = i * 2500
    salidas.push(leer(detector, {
      posicion: punto(200 - t * 0.008),
      timestamp: T0 + t,
      recibidoEn: 1000 + t,
      precisionM: 5,
      rumboGrados: 180,
      velocidadMps: 8,
      intervaloEsperadoMs: 2500,
      geometria: rutaRecta,
    }))
  }
  assert.ok(salidas.some(s => s.estado === 'desvio-confirmado' || s.estado === 'posible-desvio'))
  assert.ok(salidas.some(s => s.debeRecalcular), JSON.stringify(salidas.map(s => [s.estado, s.diferenciaRumboGrados, s.evidencias])))
})

test('11B.9 8-9: reincorporación antes y después de confirmar', () => {
  const antes = crearDetectorDesvio()
  const s0 = leer(antes, { posicion: punto(0), rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const s1 = leer(antes, { posicion: punto(20, 35), timestamp: T0 + 2500, recibidoEn: 3500, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const s2 = leer(antes, { posicion: punto(40, 0), timestamp: T0 + 5000, recibidoEn: 6000, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(s0.estado, 'sobre-ruta')
  assert.equal(s1.estado, 'posible-desvio')
  assert.equal(s2.estado, 'reincorporado')
  assert.equal(s2.debeRecalcular, false)
  assert.equal(s2.puedeReutilizarGeometria, true)
  assert.equal(s2.evidencias, 0)

  const despues = crearDetectorDesvio()
  leer(despues, { posicion: punto(0), rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const d1 = leer(despues, { posicion: punto(20, 40), timestamp: T0 + 2500, recibidoEn: 3500, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const d2 = leer(despues, { posicion: punto(40, 40), timestamp: T0 + 5000, recibidoEn: 6000, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const vuelta = leer(despues, { posicion: punto(60, 0), timestamp: T0 + 7500, recibidoEn: 8500, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(d1.estado, 'posible-desvio')
  assert.equal(d2.estado, 'desvio-confirmado')
  assert.equal(d2.debeRecalcular, true)
  assert.equal(vuelta.estado, 'reincorporado')
  assert.equal(vuelta.debeRecalcular, false)
})

test('11B.9 10-11: detención prolongada y ruido GPS de 5, 15, 30 y 60 metros', () => {
  const detenido = crearDetectorDesvio()
  leer(detenido, { posicion: punto(20), rumboGrados: 0, velocidadMps: 0, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  let ultima = null
  for (let i = 1; i <= 6; i++) {
    ultima = leer(detenido, {
      posicion: punto(20),
      timestamp: T0 + i * 2500,
      recibidoEn: 1000 + i * 2500,
      velocidadMps: 0,
      intervaloEsperadoMs: 2500,
      geometria: rutaRecta,
    })
  }
  assert.equal(ultima.estado, 'detenido')
  assert.equal(ultima.debeRecalcular, false)
  assert.equal(ultima.evidencias, 0)
  assert.equal(ultima.diferenciaRumboGrados, null)

  for (const ruido of [5, 15, 30, 60]) {
    const detector = crearDetectorDesvio()
    let recalc = 0
    let salida = null
    for (let i = 0; i <= 8; i++) {
      const t = i * 2500
      const lateral = i === 4 ? ruido : 0
      salida = leer(detector, {
        posicion: punto(t * 0.008, lateral),
        timestamp: T0 + t,
        recibidoEn: 1000 + t,
        precisionM: 5,
        rumboGrados: 0,
        velocidadMps: 8,
        intervaloEsperadoMs: 2500,
        geometria: rutaRecta,
      })
      if (salida.debeRecalcular) recalc++
    }
    assert.equal(recalc, 0, 'pico aislado de ' + ruido + ' m no debe recalcular')
    assert.notEqual(salida.estado, 'desvio-confirmado')
  }
})

test('11B.9 12-13: lectura aislada de cientos de metros y ausencia de speed', () => {
  const aislada = crearDetectorDesvio()
  leer(aislada, { posicion: punto(0), rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const pico = leer(aislada, { posicion: punto(250, 300), timestamp: T0 + 2500, recibidoEn: 3500, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const normal = leer(aislada, { posicion: punto(40), timestamp: T0 + 5000, recibidoEn: 6000, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(pico.debeRecalcular, false)
  assert.notEqual(pico.estado, 'desvio-confirmado')
  assert.equal(normal.debeRecalcular, false)
  assert.notEqual(normal.estado, 'desvio-confirmado')

  const sinSpeed = crearDetectorDesvio()
  const salidas = []
  for (let i = 0; i <= 4; i++) {
    const t = i * 2500
    salidas.push(leer(sinSpeed, {
      posicion: punto(20 + t * 0.008, 40),
      timestamp: T0 + t,
      recibidoEn: 1000 + t,
      precisionM: 5,
      intervaloEsperadoMs: 2500,
      geometria: rutaRecta,
    }))
  }
  assert.ok(salidas.some(s => s.estado === 'desvio-confirmado'))
})

test('11B.9 14-15: ausencia de precisión conservadora y rumbo 359/1', () => {
  const sinPrecision = crearDetectorDesvio()
  const apenas = []
  for (let i = 0; i <= 3; i++) {
    const t = i * 2500
    apenas.push(leer(sinPrecision, {
      posicion: punto(t * 0.008, 35),
      timestamp: T0 + t,
      recibidoEn: 1000 + t,
      precisionM: null,
      rumboGrados: 0,
      velocidadMps: 8,
      intervaloEsperadoMs: 2500,
      geometria: rutaRecta,
    }))
  }
  assert.ok(apenas.every(s => !s.debeRecalcular))
  assert.equal(apenas[0].calidadPrecision, 'desconocida')
  assert.equal(apenas[0].umbralEfectivoM, 55)

  const fuera = []
  const lejos = crearDetectorDesvio()
  for (let i = 0; i <= 3; i++) {
    const t = i * 2500
    fuera.push(leer(lejos, {
      posicion: punto(t * 0.008, 70),
      timestamp: T0 + t,
      recibidoEn: 1000 + t,
      precisionM: null,
      rumboGrados: 0,
      velocidadMps: 8,
      intervaloEsperadoMs: 2500,
      geometria: rutaRecta,
    }))
  }
  assert.ok(fuera.some(s => s.estado === 'desvio-confirmado' && s.debeRecalcular))

  assert.equal(diferenciaAngularGrados(359, 1), 2)
  assert.ok(Math.abs(diferenciaAngularGrados(1, 359) - 2) < 1e-9)
  const rumbos = crearDetectorDesvio()
  const r1 = leer(rumbos, { posicion: punto(0), rumboGrados: 359, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const r2 = leer(rumbos, { posicion: punto(20), timestamp: T0 + 2500, recibidoEn: 3500, rumboGrados: 1, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.ok(r1.diferenciaRumboGrados !== null && r1.diferenciaRumboGrados < 3)
  assert.ok(r2.diferenciaRumboGrados !== null && r2.diferenciaRumboGrados < 3)
  assert.equal(r2.estado, 'sobre-ruta')
})

test('11B.9 16-20: rumbo ruidoso en reposo, duplicados, fuera de orden, HTTP+Realtime y doble render', () => {
  const reposo = crearDetectorDesvio()
  leer(reposo, { posicion: punto(50), rumboGrados: 0, velocidadMps: 0, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  for (let i = 1; i <= 3; i++) {
    const s = leer(reposo, {
      posicion: punto(50),
      timestamp: T0 + i * 2500,
      recibidoEn: 1000 + i * 2500,
      rumboGrados: (i * 137) % 360,
      velocidadMps: 0,
      intervaloEsperadoMs: 2500,
      geometria: rutaRecta,
    })
    assert.equal(s.estado, 'detenido')
    assert.equal(s.debeRecalcular, false)
  }

  const detector = crearDetectorDesvio()
  const s0 = leer(detector, { posicion: punto(0), rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const s1 = leer(detector, { posicion: punto(20, 40), timestamp: T0 + 2500, recibidoEn: 3500, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const dup = leer(detector, { posicion: punto(20, 40), timestamp: T0 + 2500, recibidoEn: 3700, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(dup.motivo, 'muestra-duplicada')
  assert.equal(dup.evidencias, s1.evidencias)
  assert.equal(dup.debeRecalcular, false)
  const dupHttp = leer(detector, { posicion: punto(20, 40), timestamp: T0 + 2700, recibidoEn: 3800, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(dupHttp.motivo, 'muestra-duplicada')
  assert.equal(dupHttp.evidencias, s1.evidencias)
  const atrasada = leer(detector, { posicion: punto(15, 40), timestamp: T0 + 1000, recibidoEn: 3900, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(atrasada.motivo, 'muestra-atrasada')
  assert.equal(atrasada.evidencias, s1.evidencias)
  const rerender = leer(detector, { posicion: punto(20, 40), timestamp: T0 + 2500, recibidoEn: 3500, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(rerender.motivo, 'muestra-duplicada')
  assert.equal(s0.estado, 'sobre-ruta')
})

test('11B.9 21: pérdida de señal caduca evidencia y exige nuevas muestras', () => {
  const detector = crearDetectorDesvio()
  leer(detector, { posicion: punto(0), rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const s1 = leer(detector, { posicion: punto(20, 50), timestamp: T0 + 2500, recibidoEn: 3500, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(s1.estado, 'posible-desvio')
  const trasGap = leer(detector, { posicion: punto(120, 50), timestamp: T0 + 30_000, recibidoEn: 31_000, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(trasGap.estado, 'posible-desvio')
  assert.equal(trasGap.debeRecalcular, false)
  assert.equal(trasGap.evidencias, 1)
  const siguiente = leer(detector, { posicion: punto(140, 50), timestamp: T0 + 32_500, recibidoEn: 33_500, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(siguiente.estado, 'desvio-confirmado')
  assert.equal(siguiente.debeRecalcular, true)
})

test('11B.9 22-23: cadencias de 2,5/5/8/15 s y latidos quietos cada 45 s', () => {
  for (const cadencia of [2500, 5000, 8000, 15000]) {
    const detector = crearDetectorDesvio()
    const salidas = []
    for (let i = 0; i <= 3; i++) {
      const t = i * cadencia
      salidas.push(leer(detector, {
        posicion: punto(50 + i * 25, 40),
        timestamp: T0 + t,
        recibidoEn: 1000 + t,
        precisionM: 5,
        rumboGrados: 0,
        velocidadMps: 8,
        intervaloEsperadoMs: cadencia,
        geometria: rutaRecta,
      }))
    }
    assert.ok(salidas.some(s => s.estado === 'desvio-confirmado'), 'cadencia ' + cadencia)
    assert.ok(salidas.some(s => s.debeRecalcular), 'cadencia ' + cadencia)
  }

  const latido = crearDetectorDesvio()
  leer(latido, { posicion: punto(60), timestamp: T0, recibidoEn: 1000, velocidadMps: null, intervaloEsperadoMs: 45000, geometria: rutaRecta })
  const q1 = leer(latido, { posicion: punto(60), timestamp: T0 + 45000, recibidoEn: 46000, velocidadMps: null, intervaloEsperadoMs: 45000, geometria: rutaRecta })
  const q2 = leer(latido, { posicion: punto(60), timestamp: T0 + 90000, recibidoEn: 91000, velocidadMps: null, intervaloEsperadoMs: 45000, geometria: rutaRecta })
  assert.equal(q2.estado, 'detenido')
  assert.equal(q1.debeRecalcular, false)
  assert.equal(q2.debeRecalcular, false)
})

test('11B.9 24: rotonda o geometría con múltiples giros no genera falsos positivos', () => {
  const ruta = [punto(0), punto(80), punto(80, 40), punto(110, 70), punto(140, 40), punto(140, 0), punto(220, 0)]
  const detector = crearDetectorDesvio()
  const salidas = []
  for (let i = 0; i <= 26; i++) {
    const progreso = i * 10
    // Proyecta el punto de prueba sobre la ruta real para seguirla.
    const idx = Math.min(ruta.length - 2, Math.floor(progreso / 70))
    const a = ruta[idx]
    const b = ruta[Math.min(idx + 1, ruta.length - 1)]
    const totalTramo = distanciaMetrosRuta(a, b) || 1
    const f = Math.min(1, (progreso - idx * 70) / totalTramo)
    const pos = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
    const rumbo = rumboEntrePuntos(a, b)
    salidas.push(leer(detector, {
      posicion: pos,
      timestamp: T0 + i * 2500,
      recibidoEn: 1000 + i * 2500,
      precisionM: 5,
      rumboGrados: rumbo,
      velocidadMps: 7,
      intervaloEsperadoMs: 2500,
      geometria: ruta,
    }))
  }
  assert.ok(salidas.every(s => s.estado === 'sobre-ruta'), JSON.stringify(salidas.filter(s => s.estado !== 'sobre-ruta').map(s => [s.estado, s.distanciaLateralM, s.diferenciaRumboGrados, s.giroProximo])))
})

test('11B.9 25: ruta que se cruza consigo misma no salta de rama arbitrariamente', () => {
  const ruta = [punto(0, 0), punto(100, 100), punto(200, 0), punto(100, 100), punto(0, 200)]
  const detector = crearDetectorDesvio()
  const salidas = []
  // Primer tramo diagonal hasta el cruce (141 m) y luego continúa por la segunda rama.
  for (let i = 0; i <= 70; i++) {
    const metros = i * 5
    let pos
    if (metros <= 141.4) pos = punto(metros / Math.SQRT2, metros / Math.SQRT2)
    else if (metros <= 282.8) {
      const delta = metros - 141.4
      pos = punto(100 + delta / Math.SQRT2, 100 - delta / Math.SQRT2)
    } else {
      const delta = metros - 282.8
      pos = punto(200 - delta / Math.SQRT2, delta / Math.SQRT2)
    }
    salidas.push(leer(detector, {
      posicion: pos,
      timestamp: T0 + i * 2500,
      recibidoEn: 1000 + i * 2500,
      precisionM: 3,
      velocidadMps: 2,
      intervaloEsperadoMs: 2500,
      geometria: ruta,
      progresoAnteriorM: i === 0 ? 0 : undefined,
    }))
  }
  const enRuta = salidas.filter(s => s.estado === 'sobre-ruta' || s.estado === 'detenido')
  assert.ok(enRuta.length >= salidas.length - 2)
  let maxProgreso = 0
  for (const s of salidas) {
    if (s.progresoM !== null && s.progresoM !== undefined) maxProgreso = Math.max(maxProgreso, s.progresoM)
  }
  assert.ok(maxProgreso > 250, 'avanza por la ruta sin quedarse en la rama inicial: ' + maxProgreso)
})

test('11B.9 26-28: cambio de identidad, pedido, cadete o destino reinicia estado', () => {
  const detector = crearDetectorDesvio()
  leer(detector, { identidad: 'pedido-a:cadete-1:destino-1', posicion: punto(0), rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const ev = leer(detector, { identidad: 'pedido-a:cadete-1:destino-1', posicion: punto(20, 50), timestamp: T0 + 2500, recibidoEn: 3500, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(ev.evidencias, 1)
  const nuevoPedido = leer(detector, { identidad: 'pedido-b:cadete-1:destino-1', posicion: punto(20, 0), timestamp: T0 + 5000, recibidoEn: 6000, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(nuevoPedido.estado, 'sobre-ruta')
  assert.equal(nuevoPedido.evidencias, 0)
  const nuevoCadete = leer(detector, { identidad: 'pedido-b:cadete-2:destino-1', posicion: punto(30, 0), timestamp: T0 + 7500, recibidoEn: 8500, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(nuevoCadete.evidencias, 0)
  const nuevoDestino = leer(detector, { identidad: 'pedido-b:cadete-2:destino-2', posicion: punto(40, 0), timestamp: T0 + 10_000, recibidoEn: 11_000, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaDoblaDerecha })
  assert.equal(nuevoDestino.evidencias, 0)
  assert.equal(nuevoDestino.estado, 'sobre-ruta')
})

test('11B.9 29: dos pedidos/cadetes simultáneos no mezclan evidencia', () => {
  const a = crearDetectorDesvio()
  const b = crearDetectorDesvio()
  leer(a, { identidad: 'a', posicion: punto(0), rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  leer(b, { identidad: 'b', posicion: punto(0), rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const a1 = leer(a, { identidad: 'a', posicion: punto(20, 45), timestamp: T0 + 2500, recibidoEn: 3500, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const b1 = leer(b, { identidad: 'b', posicion: punto(40), timestamp: T0 + 2500, recibidoEn: 3500, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  const a2 = leer(a, { identidad: 'a', posicion: punto(40, 45), timestamp: T0 + 5000, recibidoEn: 6000, rumboGrados: 0, velocidadMps: 8, intervaloEsperadoMs: 2500, geometria: rutaRecta })
  assert.equal(a1.evidencias, 1)
  assert.equal(b1.evidencias, 0)
  assert.equal(b1.estado, 'sobre-ruta')
  assert.equal(a2.estado, 'desvio-confirmado')
})

test('11B: geometría acortada y progreso permiten reincorporación sin perder el resto', () => {
  const detector = crearDetectorDesvio()
  for (let i = 0; i <= 4; i++) {
    const t = i * 2500
    leer(detector, {
      posicion: punto(i * 20),
      timestamp: T0 + t,
      recibidoEn: 1000 + t,
      precisionM: 5,
      rumboGrados: 0,
      velocidadMps: 8,
      intervaloEsperadoMs: 2500,
      geometria: rutaRecta,
    })
  }
  const salida = detector.evaluar({
    identidad: 'viaje-1',
    posicion: punto(80),
    timestamp: T0 + 12_500,
    recibidoEn: 13_500,
    precisionM: 5,
    rumboGrados: 0,
    velocidadMps: 8,
    intervaloEsperadoMs: 2500,
    geometria: rutaRecta,
  })
  const recorte = recortarGeometriaDesdeProgreso(rutaRecta, salida.progresoM)
  assert.ok(recorte.length >= 2)
  assert.ok(distanciaMetrosRuta(recorte[0], punto(80)) < 3)
  assert.ok(detector.geometriaRestante().length >= 2)
})

test('11B: parámetros adaptativos y coherencia de umbrales por precisión', () => {
  const grados = []
  for (const precisionM of [5, 10, 15, 20, 30, 35, 40, 55, 70]) {
    const detector = crearDetectorDesvio()
    const s = leer(detector, {
      posicion: punto(10, 10),
      precisionM,
      velocidadMps: 8,
      intervaloEsperadoMs: 2500,
      geometria: rutaRecta,
    })
    grados.push({ precisionM, umbral: s.umbralEfectivoM, calidad: s.calidadPrecision })
  }
  for (let i = 0; i < grados.length; i++) {
    assert.ok(grados[i].umbral > 0)
    if (i > 0) assert.ok(grados[i].umbral >= grados[i - 1].umbral)
  }
  const malo = crearDetectorDesvio()
  const sinSenal = leer(malo, {
    posicion: punto(10, 10),
    precisionM: 90,
    velocidadMps: 8,
    intervaloEsperadoMs: 2500,
    geometria: rutaRecta,
  })
  assert.equal(sinSenal.estado, 'senal-insuficiente')
  assert.equal(sinSenal.motivo, 'precision-insuficiente')
})

test('11B.9 11/39: ruido persistente incoherente con speed/rumbo y veinte cadetes simultáneos', () => {
  for (const ruido of [30, 60]) {
    const detector = crearDetectorDesvio()
    let semilla = 12345
    const rng = () => {
      semilla = (semilla * 1664525 + 1013904223) >>> 0
      return semilla / 4294967296
    }
    let recalc = 0
    for (let i = 0; i <= 20; i++) {
      const t = i * 2500
      const base = punto(t * 0.008)
      const pos = punto(
        t * 0.008 + (rng() * 2 - 1) * ruido,
        (rng() * 2 - 1) * ruido,
      )
      void base
      const s = leer(detector, {
        posicion: pos,
        timestamp: T0 + t,
        recibidoEn: 1000 + t,
        precisionM: 5,
        rumboGrados: 0,
        velocidadMps: 8,
        intervaloEsperadoMs: 2500,
        geometria: rutaRecta,
      })
      if (s.debeRecalcular) recalc++
    }
    assert.equal(recalc, 0, 'ruido persistente ' + ruido + ' m no debe recalcular')
  }

  const cadetes = Array.from({ length: 20 }, (_, i) => ({
    detector: crearDetectorDesvio(),
    id: 'cadete-' + i,
    ruta: rutaRecta.map(([lat, lng]) => [lat, lng]),
  }))
  for (let n = 0; n <= 8; n++) {
    const t = n * 2500
    for (const c of cadetes) {
      const s = c.detector.evaluar({
        identidad: c.id,
        posicion: punto(t * 0.008),
        timestamp: T0 + t,
        recibidoEn: 1000 + t,
        precisionM: 5,
        rumboGrados: 0,
        velocidadMps: 8,
        intervaloEsperadoMs: 2500,
        geometria: c.ruta,
      })
      assert.equal(s.estado, 'sobre-ruta')
    }
  }
  // Sólo un cadete se desvía; los demás no se contaminan.
  const desviado = cadetes[7].detector
  let confirmado = null
  for (let n = 9; n <= 11; n++) {
    const t = n * 2500
    confirmado = desviado.evaluar({
      identidad: cadetes[7].id,
      posicion: punto(t * 0.008, 45),
      timestamp: T0 + t,
      recibidoEn: 1000 + t,
      precisionM: 5,
      rumboGrados: 0,
      velocidadMps: 8,
      intervaloEsperadoMs: 2500,
      geometria: cadetes[7].ruta,
    })
  }
  assert.equal(confirmado.estado, 'desvio-confirmado')
  for (let i = 0; i < cadetes.length; i++) {
    if (i === 7) continue
    const otro = cadetes[i].detector.evaluar({
      identidad: cadetes[i].id,
      posicion: punto(12 * 2500 * 0.008),
      timestamp: T0 + 12 * 2500,
      recibidoEn: 1000 + 12 * 2500,
      precisionM: 5,
      rumboGrados: 0,
      velocidadMps: 8,
      intervaloEsperadoMs: 2500,
      geometria: cadetes[i].ruta,
    })
    assert.equal(otro.estado, 'sobre-ruta')
  }
})
