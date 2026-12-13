import { notFound } from 'next/navigation'
import { chefsitosHabilitadoParaSesion } from '@/lib/chefsitos-acceso'
import PanelClub from '@/components/chefsitos/PanelClub'

export default async function AdministrarChefsitos() {
  if (!(await chefsitosHabilitadoParaSesion())) notFound()
  return <PanelClub />
}
