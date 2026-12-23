'use client'

import { forwardRef } from 'react'
import type { SalidaPresentadorEta } from '@/lib/presentador-eta'
import type { VariantePresentador } from '@/lib/presentador-secuencia'

const VARIANTES: { id: VariantePresentador; nombre: string; nota: string }[] = [
  { id: 'actual', nombre: 'Estimador actual', nota: 'ETA 9A.1 sin filtros' },
  { id: 'combinada', nombre: 'Política combinada', nota: 'Oculta con mala señal, detención u otro pedido activo' },
  { id: 'conservadora', nombre: 'Conservadora', nota: 'Sólo muestra ETA con confianza alta' },
]

export function actualizarTarjetaSeguimiento(
  contenedor: HTMLElement | null,
  variante: VariantePresentador,
  salida: SalidaPresentadorEta | null,
) {
  const tarjeta = contenedor?.querySelector('[data-tarjeta="' + variante + '"]') as HTMLElement | null
  if (!tarjeta) return
  const estado = tarjeta.querySelector('[data-campo="estado"]')
  const mensaje = tarjeta.querySelector('[data-campo="mensaje"]')
  const rango = tarjeta.querySelector('[data-campo="rango"]')
  const textoEstado = salida ? salida.estado : 'sin-informacion'
  const textoMensaje = salida ? salida.mensaje : 'Sin datos suficientes para estimar.'
  const textoRango = salida?.rangoMinutos
    ? 'Llega en ' + salida.rangoMinutos.min + '–' + salida.rangoMinutos.max + ' min'
    : 'Sin ETA visible'
  if (tarjeta.dataset.estado !== textoEstado) tarjeta.dataset.estado = textoEstado
  if (estado && estado.textContent !== textoEstado) estado.textContent = textoEstado
  if (mensaje && mensaje.textContent !== textoMensaje) mensaje.textContent = textoMensaje
  if (rango && rango.textContent !== textoRango) rango.textContent = textoRango
}

const TarjetasSeguimientoCliente = forwardRef<HTMLDivElement, {
  titulo?: string
  descripcion?: string
}>(function TarjetasSeguimientoCliente({ titulo, descripcion }, ref) {
  return (
    <section ref={ref} className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.04] p-2.5">
      <div className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
        Seguimiento al cliente · experimental
      </div>
      {titulo && <p className="mb-1 text-[10px] text-slate-400">{titulo}</p>}
      {descripcion && <p className="mb-2 text-[10px] leading-relaxed text-slate-500">{descripcion}</p>}
      <div className="space-y-1.5">
        {VARIANTES.map(v => (
          <div
            key={v.id}
            data-tarjeta={v.id}
            data-estado="sin-informacion"
            className="rounded-lg border border-white/10 bg-slate-950/60 p-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold text-slate-200">{v.nombre}</span>
              <span data-campo="estado" className="font-mono text-[9px] uppercase tracking-wide text-slate-400">
                sin-informacion
              </span>
            </div>
            <p data-campo="mensaje" className="mt-1 min-h-[16px] text-[11px] font-semibold leading-tight text-white">
              Sin datos suficientes para estimar.
            </p>
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <span className="text-[9px] text-slate-500">{v.nota}</span>
              <span data-campo="rango" className="text-right text-[9px] font-mono text-slate-400">
                Sin ETA visible
              </span>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
        Mensajes de minutos enteros, sin segundos ni ETA vencida. Nunca confirma entrega por GPS; la entrega
        administrativa sigue siendo responsabilidad del cadete.
      </p>
    </section>
  )
})

export default TarjetasSeguimientoCliente