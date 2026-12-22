// Un estado por cadete y geometría. Recrearlo al cambiar ruta o asignación.
// Procesar una vez por muestra aceptada, nunca por cuadro de animación.
type Punto = readonly [number, number]
type Lectura = { lat: number; lng: number; t: number; precision?: number | null }
type Motivo = 'ajustado' | 'sin-ruta' | 'impreciso' | 'ambiguo' | 'fuera' | 'retroceso' | 'salto'
export type AjusteCalle = {
  punto: Punto
  motivo: Motivo
  distanciaRutaM: number | null
  avanceM: number | null
  sugerirRecalculo: boolean
}

function valido([lat, lng]: Punto) {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180
}

export function crearAjusteCalles(ruta: readonly Punto[]) {
  const escala = 111320
  const este = escala * Math.cos((ruta[0]?.[0] ?? 0) * Math.PI / 180)
  const segmentos: { lat: number; lng: number; x: number; y: number; metros: number; inicio: number }[] = []
  let longitud = 0
  if (ruta.every(valido)) {
    for (let i = 1; i < ruta.length; i++) {
      const [lat, lng] = ruta[i - 1]
      const x = (ruta[i][1] - lng) * este
      const y = (ruta[i][0] - lat) * escala
      const metros = Math.hypot(x, y)
      if (metros < 0.01) continue
      segmentos.push({ lat, lng, x, y, metros, inicio: longitud })
      longitud += metros
    }
  }
  type Candidato = { error: number; avance: number; punto: Punto }
  let anterior = -Infinity
  let avance: number | null = null
  let ultimoAjuste = -Infinity
  let ultimoAviso = -Infinity
  let fuera = 0
  let avisado = false
  return function ajustar(m: Lectura): AjusteCalle | null {
    const origen: Punto = [m.lat, m.lng]
    if (!valido(origen) || !Number.isFinite(m.t) || m.t <= anterior) return null
    const intervalo = m.t - anterior
    anterior = m.t
    const resultado = (motivo: Motivo, distanciaRutaM: number | null = null,
      punto = origen, sugerirRecalculo = false): AjusteCalle =>
      ({ punto, motivo, distanciaRutaM, avanceM: avance, sugerirRecalculo })
    if (!segmentos.length) return resultado('sin-ruta')
    if (m.precision != null && (!Number.isFinite(m.precision) || m.precision < 0 || m.precision > 25)) {
      fuera = 0
      return resultado('impreciso')
    }
    function proyectar(s: typeof segmentos[number]): Candidato {
      const dx = (m.lng - s.lng) * este
      const dy = (m.lat - s.lat) * escala
      const f = Math.max(0, Math.min(1, (dx * s.x + dy * s.y) / (s.metros ** 2)))
      return {
        error: Math.hypot(dx - s.x * f, dy - s.y * f),
        avance: s.inicio + f * s.metros,
        punto: [s.lat + s.y * f / escala, s.lng + s.x * f / este],
      }
    }
    let mejor = proyectar(segmentos[0])
    for (let i = 1; i < segmentos.length; i++) {
      const c = proyectar(segmentos[i])
      if (c.error < mejor.error) mejor = c
    }
    // La sugerencia no dispara red. Una por episodio, con histéresis y enfriamiento.
    fuera = mejor.error > 55 ? (intervalo > 30000 ? 1 : fuera + 1) : 0
    if (mejor.error <= 15) avisado = false
    if (mejor.error > 15) {
      const sugerir = fuera >= 2 && !avisado && m.t - ultimoAviso >= 10000
      if (sugerir) {
        avisado = true
        ultimoAviso = m.t
      }
      return resultado('fuera', mejor.error, origen, sugerir)
    }
    // Cruces y calles paralelas: conservar GPS si otra rama distante compite.
    for (const s of segmentos) {
      if (s.inicio >= mejor.avance - 35 && s.inicio + s.metros <= mejor.avance + 35) continue
      const c = proyectar(s)
      if (Math.abs(c.avance - mejor.avance) > 35 && c.error <= mejor.error + 5) {
        return resultado('ambiguo', mejor.error)
      }
    }
    if (avance !== null && mejor.avance < avance) return resultado('retroceso', mejor.error)
    if (avance !== null && mejor.avance - avance > 30 + 0.025 * (m.t - ultimoAjuste)) {
      return resultado('salto', mejor.error)
    }
    avance = mejor.avance
    ultimoAjuste = m.t
    return resultado('ajustado', mejor.error, mejor.punto)
  }
}
