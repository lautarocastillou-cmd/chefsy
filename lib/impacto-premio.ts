export function impactoPremio(precio: number, costo: number, puntos: number, cada: number, margen: number | null) {
  const ventas = puntos * cada
  const antes = margen === null ? null : ventas * margen / 100
  return {
    ventas,
    ventaNormal: precio - costo,
    margenProducto: precio > 0 ? (precio - costo) * 100 / precio : null,
    porcentajeCosto: ventas > 0 ? costo * 100 / ventas : null,
    antes,
    despues: antes === null ? null : antes - costo,
    equilibrio: margen && cada > 0 ? Math.ceil(costo * 100 / (cada * margen)) : null,
  }
}
