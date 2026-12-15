'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { Coordenadas } from '@/tipos'
import {
  CENTRO_POR_DEFECTO,
  buscarDireccionPorCoordenadas,
  buscarCoordenadasPorDireccion,
  crearEnlaceGoogleMaps,
  formatearCoordenadas,
  obtenerUbicacionActual,
} from '@/lib/ubicacion'
import { useEscapeKey } from '@/hooks/useEscapeKey'
import { Navigation, X } from 'lucide-react'

const MapaSelector = dynamic(() => import('./MapaSelector'), {
  ssr: false,
  loading: () => (
    <div className="h-64 w-full rounded-md border border-gray-300 bg-gray-50 flex items-center justify-center text-sm text-gray-500">
      Cargando mapa…
    </div>
  ),
})

interface PropsModalSelectorUbicacion {
  abierto: boolean
  direccion: string
  coordenadasIniciales: Coordenadas | null
  onConfirmar: (coordenadas: Coordenadas, direccionInversa?: string) => void
  onCerrar: () => void
}

export default function ModalSelectorUbicacion({
  abierto,
  direccion,
  coordenadasIniciales,
  onConfirmar,
  onCerrar,
}: PropsModalSelectorUbicacion) {
  const [centroMapa, setCentroMapa] = useState<Coordenadas>(
    coordenadasIniciales ?? CENTRO_POR_DEFECTO
  )
  const [coordenadasSeleccionadas, setCoordenadasSeleccionadas] = useState<Coordenadas | null>(
    coordenadasIniciales
  )
  const version = useRef(0)
  const busqueda = useRef<AbortController | null>(null)
  const [cargando, setCargando] = useState(false)
  const [mensaje, setMensaje] = useState('')

  useEscapeKey(onCerrar, abierto)

  useEffect(() => {
    if (!abierto) return

    const actual = ++version.current
    const controller = new AbortController()
    busqueda.current = controller
    setCargando(false)
    setMensaje('')
    setCoordenadasSeleccionadas(coordenadasIniciales)

    const centrarMapa = async () => {
      if (coordenadasIniciales) {
        setCentroMapa(coordenadasIniciales)
        return
      }

      if (direccion.trim()) {
        setCargando(true)
        const encontradas = await buscarCoordenadasPorDireccion(direccion, controller.signal)
        if (actual !== version.current) return
        setCargando(false)

        if (encontradas) {
          setCentroMapa(encontradas)
          setCoordenadasSeleccionadas(encontradas)
          setMensaje('Ubicación aproximada según la dirección. Ajustá el pin si hace falta.')
          return
        }

        setMensaje('No se encontró la dirección. Marcá el punto en el mapa.')
      }

      setCentroMapa(CENTRO_POR_DEFECTO)
    }

    void centrarMapa()
    return () => {
      version.current++
      busqueda.current?.abort()
    }
  }, [abierto, direccion, coordenadasIniciales])

  const manejarGps = async () => {
    busqueda.current?.abort()
    const actual = ++version.current
    setMensaje('')
    setCargando(true)

    try {
      const ubicacion = await obtenerUbicacionActual()
      if (actual !== version.current) return
      setCentroMapa(ubicacion)
      setCoordenadasSeleccionadas(ubicacion)
      setMensaje('Ubicación GPS obtenida. ¡VERIFICA QUE LA UBICACIÓN SEA CORRECTA!')
    } catch (error) {
      if (actual !== version.current) return
      setMensaje(error instanceof Error ? error.message : 'Error al usar GPS.')
    } finally {
      if (actual === version.current) setCargando(false)
    }
  }

  const manejarConfirmar = async () => {
    if (!coordenadasSeleccionadas) {
      setMensaje('Marcá un punto en el mapa antes de confirmar.')
      return
    }
    
    setCargando(true)
    const actual = ++version.current
    setMensaje('Obteniendo dirección...')
    busqueda.current?.abort()
    const controller = new AbortController()
    busqueda.current = controller
    const direccionInversa = await buscarDireccionPorCoordenadas(coordenadasSeleccionadas, controller.signal)
    if (actual !== version.current) return
    setCargando(false)
    
    onConfirmar(coordenadasSeleccionadas, direccionInversa || undefined)
  }

  const manejarCoordenadasChange = useCallback((nuevas: Coordenadas) => {
    version.current++
    busqueda.current?.abort()
    setCargando(false)
    setMensaje('')
    setCoordenadasSeleccionadas(nuevas)
  }, [])

  if (!abierto) return null

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg rounded-t-lg sm:rounded-lg shadow-lg flex flex-col max-h-[95vh] overflow-hidden">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-gray-900">Señalar ubicación</h2>
          <button
            type="button"
            onClick={onCerrar}
            className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors"
            aria-label="Cerrar"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto px-4 py-3 space-y-3">
          <p className="text-xs text-gray-500">
            Tocá el mapa para mover el pin. Usá GPS si estás en el domicilio del cliente.
          </p>

          <button
            type="button"
            onClick={manejarGps}
            disabled={cargando}
            className="w-full bg-gradient-to-r from-emerald-500 to-chefsy-600 hover:from-emerald-600 hover:to-chefsy-700 text-white font-extrabold px-4 py-3 rounded-xl shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer animate-[pulse_3s_ease-in-out_infinite]"
          >
            {cargando ? (
              <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Obteniendo ubicación GPS…</>
            ) : (
              <><Navigation size={18} className="animate-bounce shrink-0 text-white" /> Usar mi ubicación actual (GPS Automático)</>
            )}
          </button>

          <MapaSelector
            centro={centroMapa}
            seleccionarCentroInicial={!direccion.trim()}
            coordenadas={coordenadasSeleccionadas}
            onCoordenadasChange={manejarCoordenadasChange}
          />

          {coordenadasSeleccionadas && (
            <div className="text-xs text-gray-600 bg-gray-50 border border-gray-200 rounded-md px-3 py-2 space-y-1">
              <p>
                <span className="font-medium">Coordenadas:</span>{' '}
                {formatearCoordenadas(coordenadasSeleccionadas)}
              </p>
              <a
                href={crearEnlaceGoogleMaps(coordenadasSeleccionadas)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-chefsy-700 underline"
              >
                Abrir en Google Maps para verificar
              </a>
            </div>
          )}

          {mensaje && <p className="text-xs text-gray-600">{mensaje}</p>}
        </div>

        <div className="border-t border-gray-200 px-4 py-3 flex gap-2">
          <button
            type="button"
            onClick={manejarConfirmar}
            disabled={cargando}
            className="flex-1 bg-chefsy text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-chefsy-700"
          >
            Confirmar ubicación
          </button>
          <button
            type="button"
            onClick={onCerrar}
            className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md text-sm hover:bg-gray-50"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  )
}
