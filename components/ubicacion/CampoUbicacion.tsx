'use client'

import { memo, useState, useEffect, useMemo, useRef } from 'react'
import { Coordenadas } from '@/tipos'
import {
  formatearCoordenadas,
  buscarSugerenciasDireccion,
  SugerenciaDireccion,
  buscarDireccionPorCoordenadas,
  esEnlaceOCoordenadas,
  extraerCoordenadasDeTexto,
  extraerUrlDeGoogleMaps
} from '@/lib/ubicacion'
import { buscarSugerenciasLocales } from '@/lib/geo/matcher'
import ModalSelectorUbicacion from './ModalSelectorUbicacion'
import ModalVistaUbicacion from './ModalVistaUbicacion'
import { MapPin, Pencil, Check } from 'lucide-react'

interface PropsCampoUbicacion {
  direccion: string
  onDireccionChange: (valor: string) => void
  coordenadas: Coordenadas | null
  onCoordenadasChange: (coordenadas: Coordenadas | null) => void
  claseInput?: string
  obligatorio?: boolean
  distanciaKm?: number
}

function CampoUbicacion({
  direccion,
  onDireccionChange,
  coordenadas,
  onCoordenadasChange,
  claseInput = 'w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-chefsy focus:border-transparent',
  obligatorio = false,
  distanciaKm,
}: PropsCampoUbicacion) {
  const [modalAbierto, setModalAbierto] = useState(false)
  const [vistaMapaAbierta, setVistaMapaAbierta] = useState(false)

  // Autocomplete
  const [remotas, setRemotas] = useState<{ texto: string; lista: SugerenciaDireccion[] } | null>(null)
  const [buscando, setBuscando] = useState(false)
  const [mostrarSugerencias, setMostrarSugerencias] = useState(false)
  
  // Coordenadas manuales
  const [ingresoManual, setIngresoManual] = useState(false)
  const latManual = useRef<HTMLInputElement>(null)
  const lonManual = useRef<HTMLInputElement>(null)

  const wrapperRef = useRef<HTMLDivElement>(null)

  // Referencias para evitar llamadas de geolocalización repetidas o innecesarias
  const coordenadasProcesadasRef = useRef<string | null>(null)
  const forzarGeocodificacionRef = useRef<boolean>(false)
  const enlaceRef = useRef<{ texto: string; controller: AbortController } | null>(null)
  const [textoManual, setTextoManual] = useState('')
  useEffect(() => () => enlaceRef.current?.controller.abort(), [])
  useEffect(() => {
    const enlace = enlaceRef.current
    if (enlace && (enlace.texto !== direccion || coordenadas)) {
      enlace.controller.abort()
      enlaceRef.current = null
      setBuscando(false)
    }
  }, [direccion, coordenadas])

  // Autocompletar la dirección si cambian las coordenadas
  useEffect(() => {
    if (!coordenadas) {
      coordenadasProcesadasRef.current = null
      return
    }

    const key = `${coordenadas.latitud},${coordenadas.longitud}`
    
    // Si las coordenadas ya fueron procesadas, no hacer nada (a menos que forcemos resolución)
    if (coordenadasProcesadasRef.current === key && !forzarGeocodificacionRef.current) {
      return
    }

    // El CRM, las sugerencias y los pedidos editados ya traen una dirección.
    if (direccion.trim() && !esEnlaceOCoordenadas(direccion) && !forzarGeocodificacionRef.current) return

    forzarGeocodificacionRef.current = false
    const controller = new AbortController()
    const reverseGeocode = async () => {
      setBuscando(true)
      try {
        const dir = await buscarDireccionPorCoordenadas(coordenadas, controller.signal)
        if (controller.signal.aborted) return
        coordenadasProcesadasRef.current = key
        if (dir) onDireccionChange(dir)
      } catch (e) {
        console.error('Error al resolver dirección por coordenadas:', e)
      } finally {
        if (!controller.signal.aborted) setBuscando(false)
      }
    }
    reverseGeocode()

    return () => {
      controller.abort()
      setBuscando(false)
    }
  }, [coordenadas, onDireccionChange, direccion])

  useEffect(() => {
    if (!mostrarSugerencias) return
    const handleClickFuera = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setMostrarSugerencias(false)
      }
    }
    document.addEventListener('mousedown', handleClickFuera)
    return () => document.removeEventListener('mousedown', handleClickFuera)
  }, [mostrarSugerencias])

  const textoLimpio = mostrarSugerencias && textoManual === direccion ? direccion.trim() : ''
  const inmediatas = useMemo(
    () => textoLimpio.length >= 2 ? buscarSugerenciasLocales(textoLimpio, 5) : [],
    [textoLimpio]
  )
  const sugerencias = remotas?.texto === textoLimpio ? remotas.lista : inmediatas

  useEffect(() => {
    if (textoLimpio.length < 2 || (inmediatas.length && !/\d/.test(textoLimpio))) return
    const controller = new AbortController()

    const timer = setTimeout(async () => {
      setBuscando(true)
      try {
        const resultados = await buscarSugerenciasDireccion(textoLimpio, controller.signal, inmediatas)
        if (!controller.signal.aborted && resultados.length > 0) {
          setRemotas({ texto: textoLimpio, lista: resultados })
        }
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          console.error('Error buscando sugerencias:', err)
        }
      } finally {
        if (!controller.signal.aborted) {
          setBuscando(false)
        }
      }
    }, 180) // Debounce ultrarrápido (180ms)

    return () => {
      clearTimeout(timer)
      controller.abort()
      setBuscando(false)
    }
  }, [textoLimpio, inmediatas])

  const manejarSeleccionSugerencia = (sug: SugerenciaDireccion) => {
    const key = `${sug.coordenadas.latitud},${sug.coordenadas.longitud}`
    coordenadasProcesadasRef.current = key
    onDireccionChange(sug.nombre)
    onCoordenadasChange(sug.coordenadas)
    setMostrarSugerencias(false)
    setRemotas(null)
  }

  const manejarConfirmarModal = (nuevasCoordenadas: Coordenadas, direccionInversa?: string) => {
    const key = `${nuevasCoordenadas.latitud},${nuevasCoordenadas.longitud}`
    coordenadasProcesadasRef.current = key
    onCoordenadasChange(nuevasCoordenadas)
    if (direccionInversa) {
      onDireccionChange(direccionInversa)
    }
    setModalAbierto(false)
  }

  const aplicarManual = () => {
    const lat = parseFloat(latManual.current?.value ?? '')
    const lon = parseFloat(lonManual.current?.value ?? '')
    if (!isNaN(lat) && !isNaN(lon)) {
      forzarGeocodificacionRef.current = true
      onCoordenadasChange({ latitud: lat, longitud: lon })
      setIngresoManual(false)
    }
  }

  return (
    <div className="space-y-2">
      <div ref={wrapperRef} className="relative">
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Dirección {obligatorio && <span className="text-red-400">*</span>}
        </label>
        <div className="relative">
          <input
            type="text"
            value={direccion}
            onChange={async (e) => {
              const valor = e.target.value
              enlaceRef.current?.controller.abort()
              enlaceRef.current = null
              setBuscando(false)
              setTextoManual(valor)
              onDireccionChange(valor)
              setMostrarSugerencias(true)

              if (valor.trim() === '') {
                onCoordenadasChange(null)
                coordenadasProcesadasRef.current = null
                forzarGeocodificacionRef.current = false
                return
              }

              // Extraer link de Google Maps si está embebido en el texto
              let urlExtraida = extraerUrlDeGoogleMaps(valor)
              if (urlExtraida && !urlExtraida.startsWith('http://') && !urlExtraida.startsWith('https://')) {
                urlExtraida = 'https://' + urlExtraida
              }

              const esCoordenadasSueltas = /(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/.test(valor)
              const esCoordenadasDms = /(\d+)\s*°\s*(\d+)\s*'\s*(\d+(?:\.\d+)?)\s*"\s*([NSns])/.test(valor)

              if (urlExtraida || esCoordenadasSueltas || esCoordenadasDms) {
                setMostrarSugerencias(false)
                
                // Intentar extraer de inmediato si es un link largo o si contiene coordenadas
                const coordsLocales = extraerCoordenadasDeTexto(urlExtraida || valor)
                if (coordsLocales) {
                  forzarGeocodificacionRef.current = true
                  // No sobreescribir con "Resolviendo..." para no perder el texto ingresado
                  onCoordenadasChange(coordsLocales)
                } else if (urlExtraida && (urlExtraida.includes('maps.app.goo.gl') || urlExtraida.includes('goo.gl/maps'))) {
                  // Descartar el destino anterior mientras se resuelve el enlace.
                  onCoordenadasChange(null)
                  const controller = new AbortController()
                  enlaceRef.current = { texto: valor, controller }
                  setBuscando(true)
                  const timeout = setTimeout(() => controller.abort(), 5000)
                  try {
                    const res = await fetch(`/api/resolve-maps?url=${encodeURIComponent(urlExtraida)}`, { signal: controller.signal })
                    if (!res.ok) return
                    const data = await res.json()
                    if (controller.signal.aborted || !data.latitud || !data.longitud) return
                    forzarGeocodificacionRef.current = !data.direccion
                    onCoordenadasChange({ latitud: data.latitud, longitud: data.longitud })
                    if (data.direccion) onDireccionChange(data.direccion)
                  } catch (err) {
                    if (!controller.signal.aborted) console.error('Error al resolver link acortado:', err)
                  } finally {
                    clearTimeout(timeout)
                    if (enlaceRef.current?.controller === controller) {
                      enlaceRef.current = null
                      setBuscando(false)
                    }
                  }
                }
              }
            }}
            onFocus={() => {
              if (!esEnlaceOCoordenadas(direccion)) {
                setTextoManual(direccion)
                setMostrarSugerencias(true)
              }
            }}
            placeholder="Calle 123, Barrio Centro"
            className={claseInput}
            autoComplete="off"
          />
          {buscando && (
            <div className="absolute right-3 top-1/2 -translate-y-1/2">
              <div className="w-4 h-4 border-2 border-chefsy-300 border-t-chefsy rounded-full animate-spin" />
            </div>
          )}
        </div>

        {/* Dropdown de sugerencias */}
        {mostrarSugerencias && sugerencias.length > 0 && (
          <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-md shadow-lg max-h-60 overflow-y-auto animate-[slideIn_0.15s_ease-out]">
            {sugerencias.map((sug, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => manejarSeleccionSugerencia(sug)}
                className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-chefsy-50 hover:text-chefsy-900 border-b border-gray-100 last:border-0"
              >
                <p className="truncate font-medium">{sug.nombre.split(',')[0]}</p>
                <p className="truncate text-xs text-gray-400">{sug.nombre}</p>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setModalAbierto(true)}
          className="text-sm border border-chefsy-300 text-chefsy-700 px-3 py-2 rounded-md hover:bg-chefsy-50 shadow-sm inline-flex items-center gap-1.5"
        >
          <MapPin className="w-4 h-4" />
          <span>Señalar ubicación en el mapa</span>
        </button>

        <button
          type="button"
          onClick={() => setIngresoManual(!ingresoManual)}
          className="text-sm border border-gray-300 text-gray-600 px-3 py-2 rounded-md hover:bg-gray-50 shadow-sm inline-flex items-center gap-1.5"
        >
          <Pencil className="w-4 h-4" />
          <span>Ingresar coordenadas manualmente</span>
        </button>

        {coordenadas && (
          <button
            type="button"
            onClick={() => onCoordenadasChange(null)}
            className="text-sm text-red-600 px-3 py-2 hover:bg-red-50 rounded-md transition-colors"
          >
            Quitar pin
          </button>
        )}
      </div>

      {ingresoManual && (
        <div key={`${coordenadas?.latitud},${coordenadas?.longitud}`} className="bg-slate-50 border border-slate-200 p-3 rounded-lg flex flex-col sm:flex-row gap-2 items-end animate-[slideIn_0.15s_ease-out]">
          <div className="flex-1 w-full">
            <label className="block text-xs font-medium text-slate-500 mb-1">Latitud</label>
            <input 
              type="number" 
              step="any"
              ref={latManual}
              defaultValue={coordenadas?.latitud}
              placeholder="-28.4682"
              className="w-full border border-slate-300 rounded text-sm px-2 py-1.5 focus:border-chefsy outline-none"
            />
          </div>
          <div className="flex-1 w-full">
            <label className="block text-xs font-medium text-slate-500 mb-1">Longitud</label>
            <input 
              type="number" 
              step="any"
              ref={lonManual}
              defaultValue={coordenadas?.longitud}
              placeholder="-65.7821"
              className="w-full border border-slate-300 rounded text-sm px-2 py-1.5 focus:border-chefsy outline-none"
            />
          </div>
          <button
            type="button"
            onClick={aplicarManual}
            className="bg-slate-800 text-white text-sm px-4 py-1.5 rounded hover:bg-slate-700 font-medium whitespace-nowrap w-full sm:w-auto mt-2 sm:mt-0"
          >
            Aplicar
          </button>
        </div>
      )}

      {coordenadas && (
        <div className="text-xs text-gray-600 bg-green-50 border border-green-200 rounded-md px-3 py-2 flex items-center justify-between shadow-sm">
          <div>
            <p className="flex items-center gap-1.5 font-medium text-emerald-800">
              <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="font-semibold">Ubicación señalada:</span> {formatearCoordenadas(coordenadas)}
            </p>
            {distanciaKm !== undefined && distanciaKm > 0 && (
              <p className="mt-0.5 text-chefsy-700 font-medium text-[11px] uppercase tracking-wide">Distancia al local: <span className="font-bold text-chefsy-900">{distanciaKm} km</span></p>
            )}
            <button
              type="button"
              onClick={() => setVistaMapaAbierta(true)}
              className="text-chefsy-700 underline mt-0.5 inline-block cursor-pointer"
            >
              Ver en mapa
            </button>
            {vistaMapaAbierta && (
              <ModalVistaUbicacion
                coordenadas={coordenadas}
                direccion={direccion}
                distanciaKm={distanciaKm}
                onClose={() => setVistaMapaAbierta(false)}
              />
            )}
          </div>
        </div>
      )}

      {modalAbierto && <ModalSelectorUbicacion
        abierto
        direccion={direccion}
        coordenadasIniciales={coordenadas}
        onConfirmar={manejarConfirmarModal}
        onCerrar={() => setModalAbierto(false)}
      />}
    </div>
  )
}

export default memo(CampoUbicacion)
