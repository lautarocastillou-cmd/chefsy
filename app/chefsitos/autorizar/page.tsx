import type { Metadata } from 'next'
import Link from 'next/link'
import { MessageCircle, ShieldCheck } from 'lucide-react'
import { obtenerSesion } from '@/lib/auth-server'
import { autorizacionValida, nombresDeClientes } from '@/lib/chefsitos-acceso'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'
import { esCodigoValido, telefonoSocio } from '@/lib/puntos-pin'
import AutorizarSolicitud from '@/components/chefsitos/AutorizarSolicitud'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Autorizar solicitud · Chefsitos',
  robots: { index: false, follow: false },
}

const fecha = (valor: string) => new Date(valor).toLocaleString('es-AR', {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  timeZone: 'America/Argentina/Buenos_Aires',
})

function Tarjeta({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return <main className="grid min-h-screen place-items-center bg-stone-950 p-4 text-stone-100">
    <section className="w-full max-w-md space-y-4 rounded-2xl border border-stone-800 bg-stone-900 p-6">
      <h1 className="flex items-center gap-2 text-lg font-bold"><ShieldCheck size={20} /> {titulo}</h1>
      {children}
    </section>
  </main>
}

export default async function AutorizarChefsitos({
  searchParams,
}: {
  searchParams: Promise<{ r?: string | string[]; tel?: string | string[]; t?: string | string[] }>
}) {
  const sp = await searchParams
  const uno = (valor: string | string[] | undefined) => Array.isArray(valor) ? valor[0] : valor
  const referencia = uno(sp.r) ?? ''
  const telefono = telefonoSocio(uno(sp.tel) ?? '')
  const token = uno(sp.t) ?? ''

  if (!telefono || !esCodigoValido(referencia) || !autorizacionValida(referencia, telefono, token)) {
    return <Tarjeta titulo="Enlace no válido">
      <p className="text-sm text-stone-300">
        Este enlace de autorización no coincide con ninguna solicitud. Pedile al cliente que vuelva a
        enviar el mensaje preparado desde Chefsitos → Crear cuenta, sin modificarlo.
      </p>
    </Tarjeta>
  }

  const sesion = await obtenerSesion()
  if (sesion?.rol !== 'admin') {
    return <Tarjeta titulo="Necesitás iniciar sesión">
      <p className="text-sm text-stone-300">
        Solo se autoriza con la sesión de administrador iniciada en este navegador. Iniciá sesión y
        volvé a tocar el enlace del mensaje de WhatsApp.
      </p>
      <Link href="/dashboard" className="inline-flex items-center gap-2 rounded-lg bg-stone-100 px-4 py-2 text-sm font-bold text-stone-950">
        Ir a iniciar sesión
      </Link>
    </Tarjeta>
  }

  const { data: fila, error } = await obtenerSupabaseAdmin()
    .from('puntos_solicitudes_pin')
    .select('telefono, codigo, recuperacion, creado_en, estado, verificado_en, pedido_id')
    .eq('codigo', referencia)
    .eq('telefono', telefono)
    .maybeSingle()
  if (error) {
    console.error('[Chefsitos] No se pudo cargar la solicitud a autorizar')
    return <Tarjeta titulo="No pudimos cargar la solicitud">
      <p className="text-sm text-stone-300">Reintentá en unos segundos tocando de nuevo el enlace del mensaje.</p>
    </Tarjeta>
  }
  if (!fila || fila.estado !== 'pendiente') {
    return <Tarjeta titulo="Solicitud no disponible">
      <p className="text-sm text-stone-300">
        Esta solicitud ya se cerró o venció. Si el cliente todavía necesita registrarse, que vuelva a
        enviar el mensaje preparado desde Chefsitos → Crear cuenta.
      </p>
    </Tarjeta>
  }
  if (fila.verificado_en) {
    return <Tarjeta titulo="Ya está autorizada">
      <p className="text-sm text-stone-300">
        El WhatsApp <b className="text-white">{fila.telefono}</b> ya fue autorizado. El cliente puede
        completar su registro en su navegador.
      </p>
    </Tarjeta>
  }

  const tipo = fila.pedido_id ? 'Registro con compra' : fila.recuperacion ? 'Recuperación de PIN' : 'Registro'
  const cliente = (await nombresDeClientes([fila.telefono])).get(fila.telefono)
  return <Tarjeta titulo="Autorizar solicitud de Chefsitos">
    <dl className="space-y-1 text-sm">
      <div className="flex justify-between gap-4"><dt className="text-stone-400">WhatsApp</dt><dd className="font-mono font-bold">{fila.telefono}</dd></div>
      <div className="flex justify-between gap-4"><dt className="text-stone-400">Referencia</dt><dd className="font-mono">{fila.codigo}</dd></div>
      <div className="flex justify-between gap-4"><dt className="text-stone-400">Tipo</dt><dd>{tipo}</dd></div>
      {cliente && <div className="flex justify-between gap-4"><dt className="text-stone-400">Cliente</dt><dd>{cliente}</dd></div>}
      <div className="flex justify-between gap-4"><dt className="text-stone-400">Creada</dt><dd>{fecha(fila.creado_en)}</dd></div>
    </dl>
    <p className="flex gap-2 rounded-lg border border-amber-800 bg-amber-950/50 p-3 text-sm text-amber-200">
      <MessageCircle size={18} className="mt-0.5 shrink-0" />
      <span>
        Antes de autorizar, verificá en el chat que el mensaje haya llegado <b>desde el número {fila.telefono}</b>.
        Si el remitente es otro número, no autorices: el enlace solo prueba la referencia, no quién escribió.
      </span>
    </p>
    <AutorizarSolicitud telefono={telefono} codigo={referencia} token={token} />
  </Tarjeta>
}
