import { servirHoja } from '@/lib/hojas-publicas'
import { fetchMedido } from '@/lib/monitor-consumo'

export async function GET(_request: Request, { params }: { params: Promise<{ nombre: string }> }) {
  return servirHoja((await params).nombre, process.env.NEXT_PUBLIC_SUPABASE_URL, fetchMedido)
}
