export const LAT = -28.4628
export const LNG = -65.7785
export const T0 = Date.UTC(2026, 11, 23, 12, 0, 0)

export const puntoNorte = (norte, este = 0) => ({
  lat: LAT + norte / 111_320,
  lng: LNG + este / (111_320 * Math.cos(LAT * Math.PI / 180)),
})

export const muestra = (tRel, norte, extra = {}) => ({ t: T0 + tRel, ...puntoNorte(norte), ...extra })

export function recorridoRecto({
  id, destinoM, duracionMs, intervaloMs = 5000, velocidad = 6, inicioM = 0,
  etiquetas = ['mediano', 'individual'], precision, extra = {}, oficial = {},
}) {
  const muestras = []
  for (let t = 0; t <= duracionMs; t += intervaloMs) {
    const norte = inicioM + Math.min(destinoM - inicioM, (velocidad * t) / 1000)
    muestras.push(muestra(t, norte, precision !== undefined ? { precision } : {}))
  }
  return {
    id,
    observado: true,
    reconstruido: false,
    etiquetas,
    muestras,
    destino: puntoNorte(destinoM),
    enCaminoMs: T0,
    entregadoMs: T0 + duracionMs + 240_000,
    ordenEntrega: 1,
    grupoTrayectoria: 'grupo-' + id.replace(/[^A-Za-z0-9]/g, ''),
    ...extra,
    ...oficial,
  }
}

export const escenarioNormal = () => recorridoRecto({
  id: 'local-0001', destinoM: 600, duracionMs: 170_000, intervaloMs: 5000, velocidad: 6,
})

export const escenarioAnticipada = () => {
  const muestras = []
  const norteEn = (t) => {
    if (t <= 85_000) return (6 * t) / 1000
    if (t <= 95_000) return 510 + (7.5 * (t - 85_000)) / 1000
    if (t <= 100_000) return 585 + (3 * (t - 100_000)) / 1000
    return 600
  }
  for (let t = 0; t <= 170_000; t += 5000) muestras.push(muestra(t, norteEn(t)))
  return {
    id: 'local-anticipada', observado: true, reconstruido: false, etiquetas: ['mediano', 'individual'],
    muestras, destino: puntoNorte(600), enCaminoMs: T0, entregadoMs: T0 + 300_000,
    ordenEntrega: 1, grupoTrayectoria: 'grupo-anticipada',
  }
}

export const escenarioFalsoPositivo = () => ({
  id: 'local-fp', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
  muestras: [
    muestra(0, 65), muestra(5000, 60), muestra(10_000, 55), muestra(15_000, 50), muestra(20_000, 45),
    muestra(25_000, 150), muestra(30_000, 250), muestra(35_000, 350), muestra(40_000, 450),
  ],
  destino: puntoNorte(0),
  enCaminoMs: T0, entregadoMs: T0 + 300_000, ordenEntrega: 1, grupoTrayectoria: 'grupo-fp',
})

export const escenarioSemaforo = () => {
  const muestras = []
  for (let t = 0; t <= 310_000; t += 5000) {
    let norte
    if (t <= 185_000) norte = (6 * t) / 1000
    else if (t <= 215_000) norte = 1110
    else norte = 1110 + (6 * (t - 215_000)) / 1000
    muestras.push(muestra(t, norte))
  }
  return {
    id: 'local-semaforo', observado: true, reconstruido: false, etiquetas: ['mediano', 'individual'],
    muestras, destino: puntoNorte(1200), enCaminoMs: T0, entregadoMs: T0 + 500_000,
    ordenEntrega: 1, grupoTrayectoria: 'grupo-semaforo',
  }
}

export const escenarioPerdida = () => recorridoRecto({
  id: 'local-perdida', destinoM: 600, duracionMs: 170_000, intervaloMs: 5000, velocidad: 6,
  precision: 90, extra: { grupoTrayectoria: 'grupo-perdida' },
})

export function datasetSintetico() {
  const normal = escenarioNormal()
  normal.etiquetas = ['mediano', 'simultaneo']
  const normal2 = escenarioNormal()
  normal2.id = 'local-0002'
  normal2.etiquetas = ['mediano', 'simultaneo']
  normal2.grupoTrayectoria = normal.grupoTrayectoria
  const sinDestino = {
    id: 'local-0003', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
    muestras: [muestra(0, 0), muestra(5000, 20), muestra(10_000, 40)],
  }
  const cadenciaRapida = recorridoRecto({
    id: 'local-0004', destinoM: 600, duracionMs: 170_000, intervaloMs: 2500, velocidad: 6,
    extra: { grupoTrayectoria: 'grupo-rapida' },
  })
  const cadenciaLenta = recorridoRecto({
    id: 'local-0005', destinoM: 600, duracionMs: 170_000, intervaloMs: 15_000, velocidad: 6,
    extra: { grupoTrayectoria: 'grupo-lenta' },
  })
  const senalCorta = {
    id: 'local-0006', observado: true, reconstruido: false, etiquetas: ['corto', 'individual'],
    muestras: [muestra(0, 590), muestra(5000, 600)],
    destino: puntoNorte(600), grupoTrayectoria: 'grupo-corta',
  }
  return {
    formato: 'chefsy.historial-recorridos',
    version: 2,
    generadoEn: '2026-12-23T12:00:00.000Z',
    origen: 'fixture-sintetico',
    advertencias: ['Las coordenadas son privadas.'],
    recorridos: [
      normal, normal2, sinDestino, cadenciaRapida, cadenciaLenta,
      escenarioAnticipada(), escenarioFalsoPositivo(), escenarioSemaforo(), escenarioPerdida(), senalCorta,
    ],
  }
}