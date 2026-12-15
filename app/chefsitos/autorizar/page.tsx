import { redirect } from 'next/navigation'

// Los enlaces antiguos del chat ya no autorizan solicitudes.
export default function AutorizacionRetirada() {
  redirect('/chefsitos')
}
