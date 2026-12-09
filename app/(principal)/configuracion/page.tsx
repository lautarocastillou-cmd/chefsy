// Server Component: precarga la configuración real desde la base de datos
// y se la pasa al cliente como valor inicial. Así los switches de
// Parámetros renderizan desde el primer paint con el dato verdadero,
// sin pasar por defaults locales que después se dan vuelta.
import { obtenerSesion } from '@/lib/auth-server'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { obtenerConfiguracionOperativaServidor } from '@/lib/configuracion-operativa-servidor'
import ConfiguracionCliente from './ConfiguracionCliente'

export const dynamic = 'force-dynamic'

export default async function PaginaConfiguracionServidor() {
  let configuracionOperativaInicial: Awaited<
    ReturnType<typeof obtenerConfiguracionOperativaServidor>
  > | null = null
  let promoTiendaHabilitadaInicial: boolean | null = null

  try {
    const sesion = await obtenerSesion()
    if (sesion) {
      configuracionOperativaInicial = await obtenerConfiguracionOperativaServidor()
      try {
        const supabaseAdmin = obtenerSupabaseAdmin()
        const { data } = await supabaseAdmin
          .from('configuracion_tienda')
          .select('promo_popup')
          .eq('id', 1)
          .maybeSingle()
        promoTiendaHabilitadaInicial = data?.promo_popup
          ? data.promo_popup.activo !== false
          : null
      } catch {
        promoTiendaHabilitadaInicial = null
      }
    }
  } catch {
    configuracionOperativaInicial = null
    promoTiendaHabilitadaInicial = null
  }

  return (
    <ConfiguracionCliente
      configuracionOperativaInicial={configuracionOperativaInicial}
      promoTiendaHabilitadaInicial={promoTiendaHabilitadaInicial}
    />
  )
}
