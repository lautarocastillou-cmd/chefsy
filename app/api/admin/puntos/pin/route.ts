// Los clientes eligen su PIN tras verificar WhatsApp. Retirado en 027.
export function POST() {
  return Response.json({ error: 'Usá Solicitudes para enviar el código al titular.' }, { status: 410 })
}
