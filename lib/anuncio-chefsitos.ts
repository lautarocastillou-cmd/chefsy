export const CANTIDAD_ANUNCIO = 20

export function textoAnuncio(cadaPesos: number, cantidad: number) {
  const puntos = cantidad.toLocaleString('es-AR')
  const pesos = (cadaPesos * cantidad).toLocaleString('es-AR')
  return `Sumá ${puntos} ${cantidad === 1 ? 'Chefsito' : 'Chefsitos'} por cada $${pesos}`
}
