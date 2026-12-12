'use client'

// ---------------------------------------------------------------------------

// Una sola petición para todos los componentes que usan la promo (SWR dedupe
// por URL): antes cada componente tenía su propio intervalo de 30 s y la tienda
// llegaba a pedir el mismo estado tres veces por ciclo.

import { useCallback, useEffect } from 'react'
import useSWR from 'swr'
import type { EstadoPromoFlash } from '@/lib/promo-flash'

const URL_PROMO_FLASH = '/api/tienda/promo-flash'

const fetcher = async (url: string): Promise<EstadoPromoFlash | null> => {
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error('Error HTTP ' + res.status)
  const data = await res.json()
  return data?.ok && data?.estado ? (data.estado as EstadoPromoFlash) : null
}

export function usePromoFlash() {
  const { data, isLoading, mutate } = useSWR(URL_PROMO_FLASH, fetcher, {
    // Pausa con la pestaña oculta. El servidor responde desde caché de borde,
    // así que la frecuencia no cambia pero la función casi no se ejecuta.
    refreshInterval: () =>
      typeof document !== 'undefined' && document.hidden ? 0 : 30_000,
    // Ventana mayor que la mitad del intervalo: los componentes que montan en
    // momentos distintos terminan compartiendo una sola petición.
    dedupingInterval: 25_000,
    revalidateOnFocus: true,
    revalidateOnReconnect: true,
    shouldRetryOnError: false,
  })

  useEffect(() => {
    const onRefreshEvento = () => {
      void mutate()
    }
    window.addEventListener('chefsy:promo-flash-actualizada', onRefreshEvento)
    return () => {
      window.removeEventListener('chefsy:promo-flash-actualizada', onRefreshEvento)
    }
  }, [mutate])

  const refrescar = useCallback(() => { void mutate() }, [mutate])

  return { estado: data ?? null, cargando: isLoading && !data, refrescar }
}
