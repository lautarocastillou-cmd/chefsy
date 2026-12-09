'use client'

import React from 'react'
import ErrorBoundary from '@/components/ui/ErrorBoundary'
import { ProveedorCarrito } from '@/contexto/CarritoContexto'
import TiendaV2Shell from './TiendaV2Shell'

export default function TiendaV2App() {
  return (
    <ErrorBoundary contexto="Tienda V2">
      <ProveedorCarrito>
        <TiendaV2Shell />
      </ProveedorCarrito>
    </ErrorBoundary>
  )
}
