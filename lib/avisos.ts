export type Aviso = {
  id: string
  titulo: string
  detalle: string
  fecha: string | null
  grupo: 'Altas' | 'Movimientos' | 'Stock'
  destino: 'Solicitudes' | 'Socios' | 'Movimientos' | 'Premios'
  importante: boolean
  puntos?: number
}
type Solicitud = {
  id: string
  estado: string
  telefono: string
  nombre: string | null
  recuperacion: boolean
  creado_en: string
  activado_en: string | null
}
type Movimiento = {
  id: string
  telefono: string
  concepto: string
  puntos: number
  saldo_resultante: number | null
  creado_en: string
}
type Premio = { id: string; producto_nombre: string; stock: number }
const nombres: Record<string, string> = {
  pedido: 'Pedido entregado',
  cancelacion: 'Puntos revertidos por cancelación',
  canje: 'Premio canjeado',
  canje_revertido: 'Canje revertido',
  ajuste_admin: 'Ajuste manual',
}
const socio = (tel: string) => 'WhatsApp ··· ' + tel.slice(-4)
export function crearAvisos(
  solicitudes: Solicitud[],
  movimientos: Movimiento[],
  premios: Premio[],
  ahora: number,
) {
  const lista: Aviso[] = []
  for (const s of solicitudes) {
    const pendiente = s.estado === 'pendiente'
    const vencida = pendiente && ahora - Date.parse(s.creado_en) >= 86400000
    const tema = s.recuperacion ? 'Recuperación de PIN' : 'Registro'
    lista.push({
      id: s.id + '-' + (vencida ? 'vencida' : s.estado),
      fecha: s.activado_en || s.creado_en,
      grupo: 'Altas',
      importante: pendiente && !vencida,
      titulo:
        tema +
        ' · ' +
        (vencida
          ? 'plazo vencido'
          : pendiente
            ? 'por confirmar'
            : s.estado === 'aprobada'
              ? 'solicitud aprobada'
              : 'solicitud cerrada'),
      detalle: [s.nombre, socio(s.telefono)].filter(Boolean).join(' · '),
      destino: s.estado === 'aprobada' ? 'Socios' : 'Solicitudes',
    })
  }
  for (const m of movimientos) {
    const negativo = m.saldo_resultante != null && m.saldo_resultante < 0
    lista.push({
      id: m.id,
      fecha: m.creado_en,
      grupo: 'Movimientos',
      destino: 'Movimientos',
      importante:
        negativo ||
        m.concepto === 'ajuste_admin' ||
        m.concepto === 'canje_revertido',
      titulo: nombres[m.concepto] ?? m.concepto.replaceAll('_', ' '),
      detalle:
        socio(m.telefono) +
        (m.saldo_resultante == null
          ? ''
          : ' · Saldo tras el movimiento ' +
            m.saldo_resultante.toLocaleString('es-AR')),
      puntos: m.puntos,
    })
  }
  lista.sort((a, b) => Date.parse(b.fecha!) - Date.parse(a.fecha!))
  for (const p of premios)
    lista.push({
      id: 'stock-' + p.id + '-' + p.stock,
      grupo: 'Stock',
      destino: 'Premios',
      fecha: null,
      importante: true,
      titulo:
        p.stock === 0
          ? 'Premio agotado'
          : p.stock === 1
            ? 'Queda 1 unidad'
            : 'Quedan ' + p.stock + ' unidades',
      detalle: p.producto_nombre,
    })
  return lista
}
