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

const { escucharPuntosFlota } = await import('../lib/escucha-flota.ts')
const { compartirSenal } = await import('../lib/senal-compartida.ts')
const { liderarConPrioridadVisible } = await import('../lib/liderazgo-pestanas.ts')

const asentar = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}

function descriptorGlobal(nombre) {
  return Object.getOwnPropertyDescriptor(globalThis, nombre)
}

function restaurarGlobal(nombre, descriptor) {
  if (descriptor) Object.defineProperty(globalThis, nombre, descriptor)
  else delete globalThis[nombre]
}

function instalarNavegador({ conLocks = true, rechazarLock = false, conBroadcast = true, oculto = false } = {}) {
  const oyentes = new Map()
  const documento = {
    hidden: oculto,
    addEventListener(tipo, fn) {
      if (!oyentes.has(tipo)) oyentes.set(tipo, new Set())
      oyentes.get(tipo).add(fn)
    },
    removeEventListener(tipo, fn) {
      oyentes.get(tipo)?.delete(fn)
    },
    cantidadOyentes(tipo) { return oyentes.get(tipo)?.size ?? 0 },
    cambiarVisibilidad(hidden) {
      this.hidden = hidden
      for (const fn of [...(oyentes.get('visibilitychange') ?? [])]) fn()
    },
  }
  let pedidosLock = 0
  const locks = conLocks ? {
    request() {
      pedidosLock++
      if (rechazarLock) return Promise.reject(new Error('NotAllowedError'))
      return new Promise(() => {})
    },
  } : undefined

  const canalesLocales = []
  class BroadcastChannelFalso {
    constructor(nombre) {
      this.nombre = nombre
      this.onmessage = null
      this.cerrado = false
      this.enviados = []
      canalesLocales.push(this)
    }
    postMessage(dato) { this.enviados.push(dato) }
    close() { this.cerrado = true }
  }

  const previos = {
    document: descriptorGlobal('document'),
    navigator: descriptorGlobal('navigator'),
    BroadcastChannel: descriptorGlobal('BroadcastChannel'),
  }
  Object.defineProperty(globalThis, 'document', { value: documento, configurable: true, writable: true })
  Object.defineProperty(globalThis, 'navigator', {
    value: conLocks ? { locks } : {},
    configurable: true,
    writable: true,
  })
  if (conBroadcast) {
    Object.defineProperty(globalThis, 'BroadcastChannel', { value: BroadcastChannelFalso, configurable: true, writable: true })
  } else {
    Object.defineProperty(globalThis, 'BroadcastChannel', { value: undefined, configurable: true, writable: true })
  }
  return {
    documento,
    canalesLocales,
    pedidosLock: () => pedidosLock,
    restaurar() {
      restaurarGlobal('document', previos.document)
      restaurarGlobal('navigator', previos.navigator)
      restaurarGlobal('BroadcastChannel', previos.BroadcastChannel)
    },
  }
}

function crearClienteEscuchaFalso() {
  let aperturas = 0
  let activos = 0
  const registros = new Map()
  const porNombre = new Map()
  const cliente = {
    channel(nombre) {
      aperturas++
      activos++
      const registro = { nombre, eventos: new Map(), suscrito: false, cerrado: false }
      const canal = {
        on(_tipo, filtro, cb) {
          registro.eventos.set(filtro.event, cb)
          return canal
        },
        subscribe(cb) {
          registro.suscrito = true
          cb?.('SUBSCRIBED')
          return canal
        },
      }
      registros.set(canal, registro)
      if (!porNombre.has(nombre)) porNombre.set(nombre, [])
      porNombre.get(nombre).push(registro)
      return canal
    },
    removeChannel(canal) {
      const registro = registros.get(canal)
      if (registro && !registro.cerrado) {
        registro.cerrado = true
        activos--
      }
      return Promise.resolve('ok')
    },
  }
  return {
    cliente,
    aperturas: () => aperturas,
    activos: () => activos,
    activosDe(nombre) { return (porNombre.get(nombre) ?? []).filter(r => !r.cerrado) },
    emitir(nombre, evento, payload) {
      for (const registro of porNombre.get(nombre) ?? []) {
        if (registro.cerrado) continue
        const cb = registro.eventos.get(evento)
        if (cb) cb({ payload })
      }
    },
  }
}

const PUNTO = {
  latitud: -28.46, longitud: -65.79, t: 1_000, rumbo: 0, velocidad: 5,
  precision: 5, cadete_id: 'juan', intervalo: 5000,
}

test('5.1: Web Locks rechazado mantiene la escucha directa, suspende en oculto y no duplica sockets', async () => {
  const nav = instalarNavegador({ conLocks: true, rechazarLock: true, conBroadcast: true })
  try {
    const fake = crearClienteEscuchaFalso()
    const recibidos = []
    const escucha = escucharPuntosFlota(
      (punto) => recibidos.push(punto),
      () => ['chefsy-vivo-flota'],
      () => fake.cliente,
    )
    await asentar()
    assert.equal(fake.aperturas(), 1, 'el rechazo del candado abre una escucha directa')
    assert.equal(fake.activos(), 1)
    assert.ok(nav.pedidosLock() >= 1)
    fake.emitir('chefsy-vivo-flota', 'posicion', PUNTO)
    assert.equal(recibidos.length, 1)

    // Oculta: se cierra la suscripción directa y no queda socket abierto.
    nav.documento.cambiarVisibilidad(true)
    assert.equal(fake.activos(), 0, 'en segundo plano suspende la suscripción directa')
    fake.emitir('chefsy-vivo-flota', 'posicion', { ...PUNTO, t: 2_000 })
    assert.equal(recibidos.length, 1, 'un punto de un canal cerrado no llega')

    // Vuelve visible: se reabre una sola vez, sin duplicar sockets.
    nav.documento.cambiarVisibilidad(false)
    await asentar()
    assert.equal(fake.activos(), 1, 'al reanudar hay exactamente una suscripción')
    assert.equal(fake.aperturas(), 2, 'no se duplicó el socket al reanudar')

    escucha.cerrar()
    assert.equal(fake.activos(), 0)
    assert.equal(nav.documento.cantidadOyentes('visibilitychange'), 0, 'limpia listeners al desmontar')
  } finally {
    nav.restaurar()
  }
})

test('5.1: sin Web Locks la escucha directa se suspende en segundo plano y limpia al desmontar', async () => {
  const nav = instalarNavegador({ conLocks: false, conBroadcast: true })
  try {
    const fake = crearClienteEscuchaFalso()
    const recibidos = []
    const escucha = escucharPuntosFlota(
      (punto) => recibidos.push(punto),
      () => ['chefsy-vivo-flota'],
      () => fake.cliente,
    )
    assert.equal(fake.activos(), 1)
    assert.equal(nav.pedidosLock(), 0)
    fake.emitir('chefsy-vivo-flota', 'posicion', PUNTO)
    assert.equal(recibidos.length, 1)
    nav.documento.cambiarVisibilidad(true)
    assert.equal(fake.activos(), 0)
    nav.documento.cambiarVisibilidad(false)
    await asentar()
    assert.equal(fake.activos(), 1)
    assert.equal(fake.aperturas(), 2)
    escucha.cerrar()
    assert.equal(fake.activos(), 0)
    assert.equal(nav.documento.cantidadOyentes('visibilitychange'), 0)
  } finally {
    nav.restaurar()
  }
})

test('5.1: sin BroadcastChannel no se crea un coordinador local y la escucha directa sigue funcionando', async () => {
  const nav = instalarNavegador({ conLocks: true, conBroadcast: false })
  try {
    const fake = crearClienteEscuchaFalso()
    const escucha = escucharPuntosFlota(
      () => {},
      () => ['chefsy-vivo-flota'],
      () => fake.cliente,
    )
    assert.equal(fake.activos(), 1)
    assert.equal(nav.pedidosLock(), 0, 'sin BroadcastChannel no se pide un candado que no podrá compartirse')
    nav.documento.cambiarVisibilidad(true)
    assert.equal(fake.activos(), 0)
    nav.documento.cambiarVisibilidad(false)
    await asentar()
    assert.equal(fake.activos(), 1)
    escucha.cerrar()
    assert.equal(fake.activos(), 0)
  } finally {
    nav.restaurar()
  }
})

test('5.1: escucha directa sin candado de liderazgo se suelta al ocultarse y vuelve al mostrarse', async () => {
  const nav = instalarNavegador({ conLocks: false })
  try {
    let abiertas = 0
    let cerradas = 0
    const sesion = liderarConPrioridadVisible('prueba-sin-locks', () => {
      abiertas++
      return () => { cerradas++ }
    })
    assert.equal(abiertas, 1)
    assert.equal(sesion.esLider(), true)
    nav.documento.cambiarVisibilidad(true)
    assert.equal(cerradas, 1, 'oculta suelta la suscripción directa')
    assert.equal(sesion.esLider(), false)
    nav.documento.cambiarVisibilidad(false)
    assert.equal(abiertas, 2)
    sesion.cerrar()
    assert.equal(cerradas, 2)
    assert.equal(nav.documento.cantidadOyentes('visibilitychange'), 0)
  } finally {
    nav.restaurar()
  }
})

test('5.1: compartirSenal sin Web Locks o con rechazo suspende en oculto y limpia listeners', async () => {
  for (const opciones of [{ conLocks: false }, { conLocks: true, rechazarLock: true }]) {
    const nav = instalarNavegador({ ...opciones, conBroadcast: true })
    try {
      let suscripciones = 0
      let activas = 0
      let actualizaciones = 0
      let avisarGuardado
      const cerrar = compartirSenal('prueba-senal', (avisar) => {
        suscripciones++
        activas++
        avisarGuardado = avisar
        return () => { activas-- }
      }, () => { actualizaciones++ })
      await asentar()
      assert.equal(activas, 1)
      avisarGuardado()
      assert.equal(actualizaciones, 1)
      nav.documento.cambiarVisibilidad(true)
      assert.equal(activas, 0, 'oculta suspende la suscripción directa')
      nav.documento.cambiarVisibilidad(false)
      await asentar()
      assert.equal(activas, 1, 'visible la reabre sin duplicar')
      assert.equal(suscripciones, 2)
      cerrar()
      assert.equal(activas, 0)
      assert.equal(nav.documento.cantidadOyentes('visibilitychange'), 0)
      assert.ok(nav.canalesLocales.every(c => c.cerrado), 'cierra BroadcastChannel al desmontar')
    } finally {
      nav.restaurar()
    }
  }
})
