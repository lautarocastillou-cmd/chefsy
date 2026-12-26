#!/usr/bin/env node
// Comparación offline y reproducible entre:
// A) regla histórica 55 m + dos lecturas + cooldown 10 s
// B) detector causal adaptativo + control de recálculos de 11B
// Sin red, sin Supabase, sin OSRM externo ni archivos privados.
import { registerHooks } from 'node:module'
import { performance } from 'node:perf_hooks'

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

const {
  crearDetectorDesvio,
  distanciaLateralRuta,
  distanciaMetrosRuta,
} = await import('../lib/deteccion-desvio.ts')
const { crearControlDesvio } = await import('../lib/control-desvio.ts')
const { esperaReintentoRuta } = await import('../lib/reintento-rutas.ts')

const args = process.argv.slice(2)
const JSON_OUT = args.includes('--json')
const opcion = (nombre, defecto) => {
  const prefijo = '--' + nombre + '='
  const encontrado = args.find(a => a.startsWith(prefijo))
  return encontrado ? encontrado.slice(prefijo.length) : defecto
}
const SEMILLA = Number(opcion('semilla', '20261225')) >>> 0 || 20261225
const T0 = 1_700_000_000_000
const LAT = -28.4628
const LNG = -65.7785
const RAD = Math.PI / 180

function rngSemilla(semilla) {
  let estado = semilla >>> 0
  return () => {
    estado += 0x6D2B79F5
    let t = estado
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const punto = (norte, este = 0) => [
  LAT + norte / 111_320,
  LNG + este / (111_320 * Math.cos(LAT * RAD)),
]

function redondear(v, d = 6) {
  return Number(v.toFixed(d))
}

function percentil(valores, q) {
  if (!valores.length) return null
  const orden = [...valores].sort((a, b) => a - b)
  const pos = (orden.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return lo === hi ? orden[lo] : orden[lo] + (orden[hi] - orden[lo]) * (pos - lo)
}

function mediana(valores) {
  return percentil(valores, 0.5)
}

function crearColaEventos() {
  const eventos = []
  let secuencia = 0
  return {
    programar(at, fn) {
      const evento = { at, secuencia: secuencia++, fn }
      eventos.push(evento)
      eventos.sort((a, b) => a.at - b.at || a.secuencia - b.secuencia)
      return evento
    },
    avanzarHasta(t) {
      while (eventos.length && eventos[0].at <= t) {
        const evento = eventos.shift()
        evento.fn(evento.at)
      }
    },
    limpiar() { eventos.length = 0 },
    pendientes: () => eventos.length,
  }
}

function crearRecuperadorVirtual({ escenario, cola, reloj, metricas, alAplicarRuta, rng }) {
  let activo = true
  let necesitaRuta = false
  let enVuelo = false
  let programado = false
  let intentosFallidos = 0
  let bloqueadoHasta = 0
  let generacion = 0
  let permanente = false

  const programarReintento = (espera, gen) => {
    programado = true
    cola.programar(reloj.ahora + Math.max(0, espera), (eventAt) => {
      reloj.ahora = eventAt
      if (!activo || gen !== generacion || enVuelo) return
      programado = false
      if (!necesitaRuta) return
      if (bloqueadoHasta > eventAt) {
        programarReintento(bloqueadoHasta - eventAt, gen)
        return
      }
      iniciarIntento()
    })
  }

  function iniciarIntento() {
    if (!activo || permanente || enVuelo || !necesitaRuta) return
    if (bloqueadoHasta > reloj.ahora) {
      programarReintento(bloqueadoHasta - reloj.ahora, generacion)
      return
    }
    programado = false
    const gen = generacion
    const t = reloj.ahora
    enVuelo = true
    metricas.solicitudesRed++
    metricas.tiemposRed.push(t)
    const respuesta = escenario.proveedor(t - escenario.desvioInicioMs, metricas.solicitudesRed)
    if (respuesta.ok) {
      const fin = t + (respuesta.latenciaMs ?? 800)
      cola.programar(fin, (eventAt) => {
        reloj.ahora = eventAt
        if (!activo || gen !== generacion || !enVuelo) return
        enVuelo = false
        necesitaRuta = false
        programado = false
        intentosFallidos = 0
        bloqueadoHasta = 0
        metricas.tiempoGeometriaMs ??= eventAt
        alAplicarRuta(t)
      })
    } else {
      enVuelo = false
      metricas.fallosRed++
      if (respuesta.permanente) {
        permanente = true
        necesitaRuta = false
        programado = false
        return
      }
      intentosFallidos++
      if (respuesta.retryAfterMs) {
        bloqueadoHasta = Math.max(bloqueadoHasta, t + respuesta.retryAfterMs)
      }
      const backoff = esperaReintentoRuta(intentosFallidos - 1, rng)
      const restante = Math.max(0, bloqueadoHasta - t)
      programarReintento(Math.max(backoff, restante), gen)
    }
  }

  return {
    solicitar() {
      if (!activo || permanente || enVuelo || programado) return Promise.resolve()
      necesitaRuta = true
      if (bloqueadoHasta > reloj.ahora) {
        programarReintento(bloqueadoHasta - reloj.ahora, generacion)
        return Promise.resolve()
      }
      iniciarIntento()
      return Promise.resolve()
    },
    revisarOrigen() {},
    invalidar(conservarBloqueo = false) {
      generacion++
      enVuelo = false
      programado = false
      necesitaRuta = false
      intentosFallidos = 0
      if (!conservarBloqueo) bloqueadoHasta = 0
      permanente = false
      metricas.descartes++
    },
    detener() {
      activo = false
      generacion++
      enVuelo = false
      programado = false
      necesitaRuta = false
    },
    diagnostico() {
      return {
        activo,
        necesitaRuta,
        enVuelo,
        programado,
        intentosFallidos,
        bloqueadoHasta,
        generacion,
      }
    },
  }
}

function crearMetricas() {
  return {
    solicitudesLogicas: 0,
    solicitudesRed: 0,
    fallosRed: 0,
    descartes: 0,
    tiemposRed: [],
    tiempoPrimeraSolicitudMs: null,
    tiempoDeteccionMs: null,
    tiempoGeometriaMs: null,
    distanciaFueraM: null,
    detectado: false,
    reincorporado: false,
    falsoPositivo: false,
    recalculado: false,
  }
}

// Proveedor sintetico causal: la ruta de respaldo solo conoce el origen
// recibido al solicitarla y el destino previsto. No ve muestras futuras.
function rutaSimulada(escenario, instante) {
  const origen = escenario.muestras.filter(m => m.rel <= instante && !m.duplicada).at(-1)?.posicion
  return [origen ?? escenario.rutaInicial[0], escenario.destino]
}

function distanciaRecorridaHasta(escenario, hastaRel) {
  if (escenario.desvioInicioMs === null) return null
  const base = escenario.muestras
    .filter(m => !m.duplicada)
    .slice()
    .sort((a, b) => a.rel - b.rel)
  let total = 0
  let anterior = null
  let previoRel = null
  for (const m of base) {
    if (m.rel > hastaRel) break
    if (m.rel < escenario.desvioInicioMs) { anterior = m.posicion; previoRel = m.rel; continue }
    if (anterior && (escenario.posicionEn || !m.duplicada)) {
      // Ignora saltos de muestras repetidas por HTTP/Realtime.
      const salto = distanciaMetrosRuta(anterior, m.posicion)
      if (salto <= 500) total += salto * (previoRel !== null && previoRel < escenario.desvioInicioMs ? (m.rel - escenario.desvioInicioMs) / (m.rel - previoRel) : 1)
    }
    anterior = m.posicion
    previoRel = m.rel
    if (m.rel >= hastaRel) break
  }
  return total
}

function ejecutarPoliticaA(escenario) {
  const metricas = crearMetricas()
  const cola = crearColaEventos()
  const reloj = { ahora: 0 }
  let ruta = escenario.rutaInicial
  let ultimaMarca = null
  let ultimaPos = null
  let fuera = 0
  let ultimoIntentoRel = -Infinity
  let detectadoRel = null
  let reincorporadoPendiente = false
  const rng = rngSemilla(escenario.semilla)

  const recuperador = crearRecuperadorVirtual({
    escenario,
    cola,
    reloj,
    metricas,
    rng,
    alAplicarRuta: (eventRel) => {
      ruta = rutaSimulada(escenario, eventRel)
      metricas.recalculado = true
    },
  })

  for (const muestra of escenario.muestras) {
    cola.avanzarHasta(muestra.rel)
    reloj.ahora = muestra.rel
    if (!Number.isFinite(muestra.rel) || (ultimaMarca !== null && muestra.rel <= ultimaMarca)) continue
    if (muestra.posicion[0] === ultimaPos?.[0] && muestra.posicion[1] === ultimaPos?.[1] && muestra.rel - (ultimaMarca ?? 0) <= 1000) {
      ultimaMarca = Math.max(ultimaMarca ?? 0, muestra.rel)
      continue
    }
    ultimaMarca = muestra.rel
    ultimaPos = muestra.posicion
    const lateral = distanciaLateralRuta(muestra.posicion, ruta)
    if (lateral === null) continue
    if (lateral > 55) fuera++
    else fuera = 0
    if (fuera >= 2 && detectadoRel === null) detectadoRel = muestra.rel
    const {enVuelo, programado} = recuperador.diagnostico()
    if (fuera >= 2 && !enVuelo && !programado && muestra.rel - ultimoIntentoRel >= 10_000) {
      metricas.solicitudesLogicas++
      if (metricas.tiempoPrimeraSolicitudMs === null) metricas.tiempoPrimeraSolicitudMs = muestra.rel
      ultimoIntentoRel = muestra.rel
      fuera = 0
      void recuperador.solicitar()
    }
    if (escenario.reincorporacion && detectadoRel === null && lateral > 25) {
      reincorporadoPendiente = true
    }
    if (escenario.reincorporacion && detectadoRel === null && reincorporadoPendiente && lateral <= 15) {
      metricas.reincorporado = true
    }
  }
  // Avanza algunos reintentos programados dentro del horizonte para contarlos.
  for (let i = 0; i < 12; i++) {
    const objetivo = escenario.horizonteMs + i * 5000
    reloj.ahora = Math.max(reloj.ahora, objetivo)
    cola.avanzarHasta(objetivo)
  }

  metricas.detectado = detectadoRel !== null
  if (detectadoRel !== null) {
    metricas.tiempoDeteccionMs = escenario.desvioInicioMs === null ? 0 : detectadoRel - escenario.desvioInicioMs
    metricas.distanciaFueraM = distanciaRecorridaHasta(escenario, detectadoRel)
  }
  if (metricas.tiempoPrimeraSolicitudMs !== null && escenario.desvioInicioMs !== null) {
    metricas.tiempoPrimeraSolicitudMs -= escenario.desvioInicioMs
  }
  if (metricas.tiempoGeometriaMs !== null && escenario.desvioInicioMs !== null) {
    metricas.tiempoGeometriaMs -= escenario.desvioInicioMs
  }
  metricas.falsoPositivo = Boolean(escenario.limpio && (metricas.solicitudesLogicas > 0 || metricas.solicitudesRed > 0 || metricas.detectado))
  metricas.reincorporacionesSinConsulta = escenario.reincorporacion ? metricas.reincorporado && metricas.solicitudesRed === 0 && !metricas.detectado : null
  recuperador.detener()
  return metricas
}

function ejecutarPoliticaB(escenario) {
  const metricas = crearMetricas()
  const cola = crearColaEventos()
  const reloj = { ahora: 0 }
  let ruta = escenario.rutaInicial
  const rng = rngSemilla(escenario.semilla)
  const recuperador = crearRecuperadorVirtual({
    escenario,
    cola,
    reloj,
    metricas,
    rng,
    alAplicarRuta: (eventRel) => {
      ruta = rutaSimulada(escenario, eventRel)
      metricas.recalculado = true
    },
  })
  const control = crearControlDesvio({
    recuperador,
    identidad: escenario.id,
    ahora: () => reloj.ahora,
  })

  for (const muestra of escenario.muestras) {
    cola.avanzarHasta(muestra.rel)
    reloj.ahora = muestra.rel
    const redAntes = metricas.solicitudesRed
    const resultado = control.procesarMuestra({
      posicion: muestra.posicion,
      timestamp: T0 + muestra.rel,
      recibidoEn: muestra.rel,
      precisionM: muestra.precisionM ?? null,
      velocidadMps: muestra.velocidadMps ?? null,
      rumboGrados: muestra.rumboGrados ?? null,
      intervaloEsperadoMs: muestra.intervaloMs ?? escenario.cadenciaMs,
      geometria: ruta,
    })
    if (resultado.estado === 'reincorporado') metricas.reincorporado = true
    if (resultado.estado === 'desvio-confirmado' && metricas.tiempoDeteccionMs === null) {
      metricas.tiempoDeteccionMs = escenario.desvioInicioMs === null ? 0 : muestra.rel - escenario.desvioInicioMs
      metricas.distanciaFueraM = distanciaRecorridaHasta(escenario, muestra.rel)
    }
    if (resultado.solicitudIniciada || metricas.solicitudesRed > redAntes) {
      metricas.solicitudesLogicas++
      if (metricas.tiempoPrimeraSolicitudMs === null) {
        metricas.tiempoPrimeraSolicitudMs = escenario.desvioInicioMs === null ? 0 : muestra.rel - escenario.desvioInicioMs
      }
    }
  }
  // Deja correr respuestas y reintentos hasta el horizonte extendido.
  for (let i = 0; i < 12; i++) {
    const objetivo = escenario.horizonteMs + i * 5000
    reloj.ahora = objetivo
    cola.avanzarHasta(objetivo)
  }
  metricas.detectado = metricas.tiempoDeteccionMs !== null
  if (metricas.tiempoGeometriaMs !== null && escenario.desvioInicioMs !== null) {
    metricas.tiempoGeometriaMs -= escenario.desvioInicioMs
  }
  metricas.falsoPositivo = Boolean(escenario.limpio && (metricas.solicitudesLogicas > 0 || metricas.solicitudesRed > 0 || metricas.detectado))
  metricas.reincorporacionesSinConsulta = escenario.reincorporacion ? metricas.reincorporado && metricas.solicitudesRed === 0 && !metricas.detectado : null
  control.detener()
  recuperador.detener()
  return metricas
}

function maxSolicitudesPorMinuto(tiempos) {
  let maximo = 0
  for (let i = 0; i < tiempos.length; i++) {
    let n = 0
    for (let j = i; j < tiempos.length && tiempos[j] - tiempos[i] < 60_000; j++) n++
    if (n > maximo) maximo = n
  }
  return maximo
}

function muestrear({ desde = 0, hasta, paso = 2500, posicion, rumbo, velocidad, precision = 5, intervalo = paso, sufijo = [], ruido = null, rng = null, duplicados = [] }) {
  const salida = []
  for (let t = desde; t <= hasta; t += paso) {
    let pos = posicion(t)
    if (ruido && rng) {
      const dx = (rng() * 2 - 1) * ruido
      const dy = (rng() * 2 - 1) * ruido
      pos = punto(
        (pos[0] - LAT) * 111_320 + dy,
        (pos[1] - LNG) * 111_320 * Math.cos(LAT * RAD) + dx,
      )
    }
    const base = {
      rel: t,
      posicion: pos.map(v => redondear(v, 6)),
      timestamp: T0 + t,
      precisionM: typeof precision === 'function' ? precision(t) : precision,
      velocidadMps: typeof velocidad === 'function' ? velocidad(t) : velocidad,
      rumboGrados: typeof rumbo === 'function' ? rumbo(t) : rumbo,
      intervaloMs: intervalo,
      duplicada: false,
    }
    salida.push(base)
    if (duplicados.includes(t)) {
      salida.push({ ...base, rel: t + 1, timestamp: base.timestamp + 1, duplicada: true })
    }
  }
  for (const s of sufijo) salida.push(s)
  salida.sort((a, b) => a.rel - b.rel)
  return salida
}

function crearEscenarios(semillaBase) {
  const escenarios = []
  const rutaRecta = [punto(0), punto(100), punto(200), punto(300), punto(500)]
  const rutaDoblaDerecha = [punto(0), punto(100), punto(100, 120), punto(100, 260)]
  const proveedorNormal = { ok: true, latenciaMs: 800 }
  const agregar = (e) => escenarios.push({
    proveedor: () => proveedorNormal,
    destino: e.rutaInicial[e.rutaInicial.length - 1],
    ...e,
  })

  agregar({
    id: 'recto-limpio',
    descripcion: 'movimiento recto sobre la ruta',
    cadenciaMs: 2500,
    limpio: true,
    desvioInicioMs: null,
    rutaInicial: rutaRecta,
    muestras: muestrear({
      hasta: 30_000,
      posicion: t => punto(t * 0.008),
      rumbo: 0,
      velocidad: 8,
    }),
    horizonteMs: 35_000,
    semilla: semillaBase + 1,
  })

  agregar({
    id: 'giro-correcto',
    descripcion: 'giro de 90 grados siguiendo la ruta',
    cadenciaMs: 2500,
    limpio: true,
    desvioInicioMs: null,
    rutaInicial: rutaDoblaDerecha,
    muestras: muestrear({
      hasta: 30_000,
      posicion: t => {
        const m = t * 0.008
        return m <= 100 ? punto(m) : punto(100, m - 100)
      },
      rumbo: t => t * 0.008 <= 100 ? 0 : 90,
      velocidad: 8,
    }),
    horizonteMs: 35_000,
    semilla: semillaBase + 2,
  })

  for (const cadencia of [2500, 5000, 8000, 15000]) {
    const paso = 8 // m/s
    agregar({
      id: 'giro-incorrecto-' + cadencia,
      descripcion: 'sigue derecho cuando la ruta dobla, cadencia ' + cadencia + ' ms',
      cadenciaMs: cadencia,
      tipo: 'giro-incorrecto',
      limpio: false,
      desvioInicioMs: Math.round(100 / paso * 1000),
      rutaInicial: rutaDoblaDerecha,
      muestras: muestrear({
        paso: cadencia,
        hasta: cadencia * 10,
        posicion: t => {
          const m = Math.min(t * paso / 1000, 100) + Math.max(0, t * paso / 1000 - 100)
          return punto(m)
        },
        rumbo: 0,
        velocidad: paso,
        intervalo: cadencia,
      }),
      horizonteMs: cadencia * 10 + 30_000,
      semilla: semillaBase + 3 + cadencia,
    })
  }

  agregar({
    id: 'calle-paralela',
    descripcion: 'calle paralela a 38 m con GPS confiable',
    cadenciaMs: 2500,
    tipo: 'calle-paralela',
    limpio: false,
    desvioInicioMs: 0,
    rutaInicial: rutaRecta,
    muestras: muestrear({
      hasta: 25_000,
      posicion: t => punto(t * 0.008, 38),
      rumbo: 0,
      velocidad: 8,
    }),
    horizonteMs: 30_000,
    semilla: semillaBase + 10,
  })

  agregar({
    id: 'calle-paralela-imprecisa',
    descripcion: 'calle paralela a 38 m con precisión GPS 45 m',
    cadenciaMs: 2500,
    limpio: false,
    noDetectarPorIncertidumbre: true,
    desvioInicioMs: 0,
    rutaInicial: rutaRecta,
    muestras: muestrear({
      hasta: 25_000,
      posicion: t => punto(t * 0.008, 38),
      rumbo: 0,
      velocidad: 8,
      precision: 45,
    }),
    horizonteMs: 30_000,
    semilla: semillaBase + 11,
  })

  agregar({
    id: 'sentido-contrario',
    descripcion: 'movimiento en sentido contrario sobre la ruta',
    cadenciaMs: 2500,
    tipo: 'sentido-contrario',
    limpio: false,
    desvioInicioMs: 5000,
    rutaInicial: rutaRecta,
    muestras: muestrear({
      hasta: 25_000,
      posicion: t => {
        const m = t * 0.008
        return m <= 40 ? punto(m) : punto(40 - (m - 40))
      },
      rumbo: t => t * 0.008 <= 40 ? 0 : 180,
      velocidad: 8,
    }),
    horizonteMs: 30_000,
    semilla: semillaBase + 12,
  })

  agregar({
    id: 'reincorporacion-antes',
    descripcion: 'se aparta y vuelve antes de confirmar',
    cadenciaMs: 2500,
    limpio: true,
    reincorporacion: true,
    desvioInicioMs: 5000,
    rutaInicial: rutaRecta,
    muestras: [
      ...muestrear({
        desde: 0,
        hasta: 5000,
        posicion: t => punto(t * 0.008),
        rumbo: 0,
        velocidad: 8,
      }),
      { rel: 7500, posicion: punto(60, 35), timestamp: T0 + 7500, precisionM: 5, velocidadMps: 8, rumboGrados: 0, intervaloMs: 2500, duplicada: false },
      ...muestrear({
        desde: 10000,
        hasta: 25_000,
        posicion: t => punto(t * 0.008),
        rumbo: 0,
        velocidad: 8,
      }),
    ],
    horizonteMs: 30_000,
    semilla: semillaBase + 13,
  })

  agregar({
    id: 'detencion-semaforo',
    descripcion: 'detención prolongada con ruido GPS',
    cadenciaMs: 2500,
    limpio: true,
    desvioInicioMs: null,
    rutaInicial: rutaRecta,
    muestras: [
      ...muestrear({
        hasta: 10_000,
        posicion: t => punto(t * 0.008),
        rumbo: 0,
        velocidad: 8,
      }),
      ...muestrear({
        desde: 12_500,
        hasta: 42_500,
        posicion: () => punto(80),
        rumbo: null,
        velocidad: () => 0,
        ruido: 4,
        rng: rngSemilla(semillaBase + 14),
      }),
      ...muestrear({
        desde: 45_000,
        hasta: 55_000,
        posicion: t => punto(80 + (t - 45_000) * 0.008),
        rumbo: 0,
        velocidad: 8,
      }),
    ],
    horizonteMs: 60_000,
    semilla: semillaBase + 14,
  })

  for (const ruido of [5, 15, 30, 60]) {
    agregar({
      id: 'ruido-' + ruido,
      descripcion: 'ruta limpia con ruido GPS de ' + ruido + ' m',
      cadenciaMs: 2500,
      limpio: true,
      desvioInicioMs: null,
      rutaInicial: rutaRecta,
      muestras: muestrear({
        hasta: 30_000,
        posicion: t => punto(t * 0.008),
        rumbo: 0,
        velocidad: 8,
        ruido,
        rng: rngSemilla(semillaBase + 20 + ruido),
      }),
      horizonteMs: 35_000,
      semilla: semillaBase + 20 + ruido,
    })
  }

  agregar({
    id: 'pico-aislado',
    descripcion: 'una lectura aislada a 300 m',
    cadenciaMs: 2500,
    limpio: true,
    desvioInicioMs: null,
    rutaInicial: rutaRecta,
    muestras: muestrear({
      hasta: 25_000,
      posicion: t => t === 10_000 ? punto(80, 300) : punto(t * 0.008),
      rumbo: 0,
      velocidad: 8,
    }),
    horizonteMs: 30_000,
    semilla: semillaBase + 30,
  })

  agregar({
    id: 'duplicado-http-realtime',
    descripcion: 'mismo punto entregado dos veces por HTTP/Realtime',
    cadenciaMs: 2500,
    limpio: true,
    desvioInicioMs: null,
    rutaInicial: rutaRecta,
    muestras: [
      ...muestrear({
        desde: 0,
        hasta: 5000,
        posicion: t => punto(t * 0.008),
        rumbo: 0,
        velocidad: 8,
      }),
      { rel: 7500, posicion: punto(60, 50), timestamp: T0 + 7500, precisionM: 5, velocidadMps: 8, rumboGrados: 0, intervaloMs: 2500, duplicada: false },
      { rel: 7750, posicion: punto(60, 50), timestamp: T0 + 7750, precisionM: 5, velocidadMps: 8, rumboGrados: 0, intervaloMs: 2500, duplicada: true },
      ...muestrear({
        desde: 10000,
        hasta: 25_000,
        posicion: t => punto(t * 0.008),
        rumbo: 0,
        velocidad: 8,
      }),
    ],
    horizonteMs: 30_000,
    semilla: semillaBase + 31,
  })

  agregar({
    id: 'sin-speed-giro',
    descripcion: 'giro incorrecto sin speed declarada',
    cadenciaMs: 2500,
    limpio: false,
    desvioInicioMs: 12_500,
    rutaInicial: rutaDoblaDerecha,
    muestras: muestrear({
      hasta: 25_000,
      posicion: t => punto(Math.min(t * 0.008, 100) + Math.max(0, t * 0.008 - 100)),
      rumbo: 0,
      velocidad: null,
    }),
    horizonteMs: 30_000,
    semilla: semillaBase + 32,
  })

  agregar({
    id: 'sin-precision-giro',
    descripcion: 'giro incorrecto sin precisión declarada',
    cadenciaMs: 2500,
    limpio: false,
    desvioInicioMs: 12_500,
    rutaInicial: rutaDoblaDerecha,
    muestras: muestrear({
      hasta: 30_000,
      posicion: t => punto(Math.min(t * 0.008, 100) + Math.max(0, t * 0.008 - 100)),
      rumbo: 0,
      velocidad: 8,
      precision: null,
    }),
    horizonteMs: 35_000,
    semilla: semillaBase + 33,
  })

  agregar({
    id: 'rumbo-359-1',
    descripcion: 'rumbo 359/1 sobre ruta recta',
    cadenciaMs: 2500,
    limpio: true,
    desvioInicioMs: null,
    rutaInicial: rutaRecta,
    muestras: muestrear({
      hasta: 20_000,
      posicion: t => punto(t * 0.008),
      rumbo: t => Math.round(t / 2500) % 2 === 0 ? 359 : 1,
      velocidad: 8,
    }),
    horizonteMs: 25_000,
    semilla: semillaBase + 34,
  })

  agregar({
    id: 'perdida-senal',
    descripcion: 'giro incorrecto con hueco de señal de 30 s',
    cadenciaMs: 2500,
    limpio: false,
    desvioInicioMs: 12_500,
    rutaInicial: rutaDoblaDerecha,
    muestras: [
      ...muestrear({
        desde: 0,
        hasta: 15_000,
        posicion: t => punto(Math.min(t * 0.008, 100) + Math.max(0, t * 0.008 - 100)),
        rumbo: 0,
        velocidad: 8,
      }),
      ...muestrear({
        desde: 45_000,
        hasta: 55_000,
        posicion: t => punto(120 + (t - 45_000) * 0.008),
        rumbo: 0,
        velocidad: 8,
      }),
    ],
    horizonteMs: 60_000,
    semilla: semillaBase + 35,
  })

  agregar({
    id: 'proveedor-retry-after',
    descripcion: 'giro incorrecto con proveedor que responde 429 una vez',
    cadenciaMs: 2500,
    limpio: false,
    desvioInicioMs: 12_500,
    rutaInicial: rutaDoblaDerecha,
    muestras: muestrear({
      hasta: 40_000,
      posicion: t => punto(Math.min(t * 0.008, 100) + Math.max(0, t * 0.008 - 100)),
      rumbo: 0,
      velocidad: 8,
    }),
    proveedor: (_tRel, n) => n === 1
      ? { ok: false, retryAfterMs: 15000 }
      : { ok: true, latenciaMs: 800 },
    horizonteMs: 95_000,
    semilla: semillaBase + 36,
  })

  agregar({
    id: 'proveedor-caido',
    descripcion: 'giro incorrecto con proveedor caído todo el horizonte',
    cadenciaMs: 2500,
    limpio: false,
    desvioInicioMs: 12_500,
    rutaInicial: rutaDoblaDerecha,
    muestras: muestrear({
      hasta: 40_000,
      posicion: t => punto(Math.min(t * 0.008, 100) + Math.max(0, t * 0.008 - 100)),
      rumbo: 0,
      velocidad: 8,
    }),
    proveedor: () => ({ ok: false }),
    horizonteMs: 60_000,
    semilla: semillaBase + 37,
  })

  return escenarios
}

function medirCpuDetector() {
  const resultados = []
  for (const cadetes of [1, 5, 10, 20]) {
    const ruta = Array.from({ length: 160 }, (_, i) => punto(i * 8))
    const detectores = Array.from({ length: cadetes }, (_, i) => ({
      detector: crearDetectorDesvio(),
      id: 'cpu-' + i,
      offset: i * 1000,
    }))
    const tiempos = []
    const muestrasPorCadete = 120
    for (let n = 0; n < muestrasPorCadete; n++) {
      for (const d of detectores) {
        const t = n * 2500
        const metros = (t + d.offset) * 0.008 % 1000
        const inicio = performance.now()
        d.detector.evaluar({
          identidad: d.id,
          posicion: punto(metros % 1200),
          timestamp: T0 + t,
          recibidoEn: t,
          precisionM: 5,
          velocidadMps: 8,
          rumboGrados: 0,
          intervaloEsperadoMs: 2500,
          geometria: ruta,
        })
        tiempos.push(performance.now() - inicio)
      }
    }
    resultados.push({
      cadetes,
      muestras: tiempos.length,
      mediaMs: redondear(tiempos.reduce((a, b) => a + b, 0) / tiempos.length, 4),
      p95Ms: redondear(percentil(tiempos, 0.95), 4),
    })
  }
  return resultados
}

const escenarios = crearEscenarios(SEMILLA)
const resultados = escenarios.map(escenario => {
  const A = ejecutarPoliticaA(escenario)
  const B = ejecutarPoliticaB(escenario)
  const resumen = m => ({
    detectado: m.detectado,
    tiempoDeteccionMs: m.tiempoDeteccionMs,
    tiempoPrimeraSolicitudMs: m.tiempoPrimeraSolicitudMs,
    tiempoGeometriaValidaMs: m.tiempoGeometriaMs,
    distanciaFueraM: m.distanciaFueraM === null ? null : redondear(m.distanciaFueraM, 1),
    solicitudesLogicas: m.solicitudesLogicas,
    solicitudesRed: m.solicitudesRed,
    fallosRed: m.fallosRed,
    maxSolicitudesPorMinuto: maxSolicitudesPorMinuto(m.tiemposRed),
    falsoPositivo: m.falsoPositivo,
    desvioNoDetectado: Boolean(escenario.desvioFisico !== false && !escenario.limpio && !escenario.noDetectarPorIncertidumbre && !m.detectado),
    recalculado: m.recalculado,
    reincorporacionSinConsulta: m.reincorporacionesSinConsulta,
    reincorporado: m.reincorporado,
  })
  return {
    id: escenario.id,
    descripcion: escenario.descripcion,
    cadenciaMs: escenario.cadenciaMs,
    limpio: Boolean(escenario.limpio),
    desvioFisico: escenario.desvioInicioMs !== null,
    A: resumen(A),
    B: resumen(B),
  }
})

function agregarMetricas(politica) {
  const filas = resultados.map(r => r[politica])
  const detecciones = filas.filter(f => f.tiempoDeteccionMs !== null && f.tiempoDeteccionMs > 0).map(f => f.tiempoDeteccionMs)
  const distancias = filas.filter(f => f.distanciaFueraM !== null && f.distanciaFueraM > 0).map(f => f.distanciaFueraM)
  const latenciasGeom = filas.filter(f => f.tiempoGeometriaValidaMs !== null).map(f => f.tiempoGeometriaValidaMs)
  const reincorporaciones = filas.filter(f => f.reincorporacionSinConsulta !== null)
  return {
    detecciones: detecciones.length,
    tiempoDeteccionMedianoMs: mediana(detecciones),
    tiempoDeteccionP95Ms: percentil(detecciones, 0.95),
    distanciaFueraMedianaM: mediana(distancias),
    tiempoGeometriaMedianoMs: mediana(latenciasGeom),
    falsosPositivos: filas.filter(f => f.falsoPositivo).length,
    desviosNoDetectados: filas.filter(f => f.desvioNoDetectado).length,
    recalculospInnecesarios: filas.filter(f => f.falsoPositivo).reduce((a, f) => a + f.solicitudesRed, 0),
    solicitudesLogicas: filas.reduce((a, f) => a + f.solicitudesLogicas, 0),
    solicitudesRed: filas.reduce((a, f) => a + f.solicitudesRed, 0),
    maxSolicitudesPorMinuto: Math.max(0, ...filas.map(f => f.maxSolicitudesPorMinuto)),
    reincorporacionesSinConsulta: reincorporaciones.filter(f => f.reincorporacionSinConsulta).length,
    reincorporacionesEvaluadas: reincorporaciones.length,
  }
}

const agregadoA = agregarMetricas('A')
const agregadoB = agregarMetricas('B')

const girosA = resultados.filter(r => r.id.startsWith('giro-incorrecto-') && r.id === 'giro-incorrecto-2500')
const mejoraTiempo = girosA.length && girosA[0].A.tiempoDeteccionMs && girosA[0].B.tiempoDeteccionMs
  ? 1 - girosA[0].B.tiempoDeteccionMs / girosA[0].A.tiempoDeteccionMs
  : null
const mejoraDistancia = girosA.length && girosA[0].A.distanciaFueraM && girosA[0].B.distanciaFueraM
  ? 1 - girosA[0].B.distanciaFueraM / girosA[0].A.distanciaFueraM
  : null

const porCadencia = Object.fromEntries([2500, 5000, 8000, 15000].map(c => {
  const filaA = resultados.find(r => r.id === 'giro-incorrecto-' + c)
  return [String(c), filaA ? { A: filaA.A, B: filaA.B } : null]
}))

const salida = {
  formato: 'chefsy-comparacion-deteccion-desvios-v1',
  semilla: SEMILLA,
  redExterna: false,
  politicas: {
    A: '55 m + dos lecturas consecutivas + cooldown 10 s',
    B: 'detector adaptativo 11B + control de recálculo presupuestado',
  },
  escenarios: resultados,
  agregados: {
    A: agregadoA,
    B: agregadoB,
    mejoraGiroConfiable: {
      tiempoPct: mejoraTiempo === null ? null : redondear(mejoraTiempo * 100, 1),
      distanciaPct: mejoraDistancia === null ? null : redondear(mejoraDistancia * 100, 1),
    },
  },
  porCadencia,
  cpuDetector: medirCpuDetector(),
  notas: [
    'Tiempo de detección medido desde el inicio físico del desvío hasta la primera confirmación.',
    'Tiempo hasta geometría válida incluye latencia y fallos simulados del proveedor; se informa separado de la detección.',
    'La solicitud lógica cuenta pedidos de recálculo de la política; la solicitud de red cuenta llamadas simuladas al proveedor, incluyendo reintentos.',
    'La política A no deduplica por proximidad HTTP/Realtime; la política B sí, por eso los escenarios duplicados muestran la diferencia.',
    'Sin consultas externas, sin Supabase y sin datos reales.',
  ],
}

if (JSON_OUT) {
  process.stdout.write(JSON.stringify(salida, null, 2) + '\n')
} else {
  console.log('Comparación A/B de detección de desvíos (semilla ' + SEMILLA + ')')
  console.log('A:', salida.politicas.A)
  console.log('B:', salida.politicas.B)
  console.log('')
  for (const r of resultados) {
    const fmt = (m) => [
      m.detectado ? 'detecta=' + m.tiempoDeteccionMs + 'ms' : 'sin-deteccion',
      'dist=' + (m.distanciaFueraM ?? 'N/D') + 'm',
      'geom=' + (m.tiempoGeometriaValidaMs ?? 'N/D') + 'ms',
      'red=' + m.solicitudesRed,
      m.falsoPositivo ? 'FALSO+' : '',
    ].filter(Boolean).join(' ')
    console.log(r.id.padEnd(30), 'A:', fmt(r.A).padEnd(55), 'B:', fmt(r.B))
  }
  console.log('')
  console.log('Agregado A:', JSON.stringify(agregadoA))
  console.log('Agregado B:', JSON.stringify(agregadoB))
  console.log('Mejora giro confiable:', JSON.stringify(salida.agregados.mejoraGiroConfiable))
  console.log('CPU detector:', JSON.stringify(salida.cpuDetector))
}
