// La cookie privada del club viaja solo a /api/puntos. Compartimos todas
// las validaciones de compra con /tienda y mantenemos el mismo límite.
import { POST as crearPedido } from '@/app/api/tienda/pedido/route'

export async function POST(request: Request) {
  return crearPedido(request)
}
