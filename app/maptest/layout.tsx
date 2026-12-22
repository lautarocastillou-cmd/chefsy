import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { obtenerSesion } from '@/lib/auth-server'

export default async function MapTestLayout({ children }: { children: ReactNode }) {
  const sesion = await obtenerSesion()
  if (!sesion || sesion.rol !== 'admin') redirect('/dashboard')
  return children
}
