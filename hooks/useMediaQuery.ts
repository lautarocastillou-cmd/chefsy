'use client'

import { useMemo, useSyncExternalStore } from 'react'

export function useMediaQuery(query: string, serverFallback = false): boolean {
  const store = useMemo(() => {
    const media = typeof window !== 'undefined' ? window.matchMedia(query) : null
    return {
      subscribe(listener: () => void) {
        media?.addEventListener('change', listener)
        return () => media?.removeEventListener('change', listener)
      },
      current: () => media?.matches ?? serverFallback,
      server: () => serverFallback,
    }
  }, [query, serverFallback])
  return useSyncExternalStore(store.subscribe, store.current, store.server)
}
