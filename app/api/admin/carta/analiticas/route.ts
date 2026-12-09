// ─────────────────────────────────────────────────────
// app/api/admin/carta/analiticas/route.ts
// Devuelve métricas agregadas, ranking de platos y datos
// de mapa de calor por zona para /carta (solo admin).
// ─────────────────────────────────────────────────────

import { NextResponse } from 'next/server'
import { obtenerSesion } from '@/lib/auth-server'
import { responderError } from '@/lib/api-error'
import { obtenerSupabaseAdmin } from '@/lib/supabase-admin'

export const dynamic = 'force-dynamic'

export interface MetricaZonaCarta {
  clave: string
  hojaId: string
  zonaId: string
  nombre: string
  clics: number
  envios: number
  variantes: Record<string, number>
}

export interface ResumenAnaliticasCarta {
  dias: number
  resumen: {
    vistas: number
    sesionesUnicas: number
    clicsZonas: number
    clicsVariantes: number
    enviosWhatsapp: number
    tasaConversionPct: number
    guiasVistas: number
    primerosAgregados: number
    tasaPrimerAgregadoPct: number
    tiempoMedianoPrimerAgregadoSeg: number | null
    tiempoPromedioPrimerAgregadoSeg: number | null
    aperturasBandeja: number
    tasaAperturaBandejaPct: number
    deshacerAgregados: number
    busquedasAbiertas: number
    clicsResultadosBusqueda: number
    whatsappDirectos: number
  }
  maxClicsZona: number
  porZona: Record<string, MetricaZonaCarta>
  topPlatos: MetricaZonaCarta[]
  porHora: Array<{ hora: number; interacciones: number }>
}

function obtenerHoraArgentina(iso: string): number {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone: 'America/Argentina/Buenos_Aires',
    })
    const h = Number(fmt.format(new Date(iso)))
    return Number.isFinite(h) ? h % 24 : 0
  } catch {
    return 0
  }
}

export async function GET(request: Request) {
  try {
    const sesion = await obtenerSesion()
    if (!sesion || sesion.rol !== 'admin') {
      return NextResponse.json(
        { error: 'Acceso denegado. Operación reservada para administradores.' },
        { status: 403 }
      )
    }

    const { searchParams } = new URL(request.url)
    const diasParam = Number(searchParams.get('dias') || 7)
    const dias = [1, 7, 30].includes(diasParam) ? diasParam : 7
    const desdeIso = new Date(Date.now() - dias * 24 * 60 * 60 * 1000).toISOString()

    const supabase = obtenerSupabaseAdmin()
    const { data, error } = await supabase
      .from('carta_eventos')
      .select('tipo, session_id, hoja_id, zona_id, nombre_zona, variante, cantidad, creado_en')
      .gte('creado_en', desdeIso)
      .order('creado_en', { ascending: false })
      .limit(20000)

    if (error) {
      throw error
    }

    const eventos = data || []
    let vistas = 0
    let clicsZonas = 0
    let clicsVariantes = 0
    let aperturasBandeja = 0
    let deshacerAgregados = 0
    let busquedasAbiertas = 0
    let clicsResultadosBusqueda = 0
    let whatsappDirectos = 0
    const sesionesVistas = new Set<string>()
    const sesionesEnvio = new Set<string>()
    const sesionesGuia = new Set<string>()
    const sesionesBandeja = new Set<string>()
    const primeraVistaPorSesion = new Map<string, number>()
    const primerAgregadoPorSesion = new Map<string, number>()
    const porZona: Record<string, MetricaZonaCarta> = {}
    const conteoHoras = new Array<number>(24).fill(0)

    const obtenerOCrearZona = (hojaId: string, zonaId: string, nombre: string) => {
      const clave = `${hojaId}:${zonaId}`
      if (!porZona[clave]) {
        porZona[clave] = {
          clave,
          hojaId,
          zonaId,
          nombre: nombre || 'Plato sin nombre',
          clics: 0,
          envios: 0,
          variantes: {},
        }
      } else if (nombre && porZona[clave].nombre === 'Plato sin nombre') {
        porZona[clave].nombre = nombre
      }
      return porZona[clave]
    }

    for (const ev of eventos) {
      const tipo = ev.tipo
      const sessionId = String(ev.session_id || '')
      if (sessionId) sesionesVistas.add(sessionId)

      if (ev.creado_en) {
        const hora = obtenerHoraArgentina(String(ev.creado_en))
        if (tipo === 'clic_zona' || tipo === 'clic_variante' || tipo === 'vista_carta') {
          conteoHoras[hora] += 1
        }
      }

      const tsEvento = ev.creado_en ? Date.parse(String(ev.creado_en)) : NaN
      if (Number.isFinite(tsEvento) && sessionId) {
        if (tipo === 'vista_carta') {
          const previo = primeraVistaPorSesion.get(sessionId)
          if (previo === undefined || tsEvento < previo) {
            primeraVistaPorSesion.set(sessionId, tsEvento)
          }
        } else if (tipo === 'primer_agregado') {
          const previo = primerAgregadoPorSesion.get(sessionId)
          if (previo === undefined || tsEvento < previo) {
            primerAgregadoPorSesion.set(sessionId, tsEvento)
          }
        }
      }

      if (tipo === 'vista_carta') {
        vistas += 1
      } else if (tipo === 'guia_vista') {
        if (sessionId) sesionesGuia.add(sessionId)
      } else if (tipo === 'abrir_bandeja') {
        aperturasBandeja += 1
        if (sessionId) sesionesBandeja.add(sessionId)
      } else if (tipo === 'deshacer_agregado') {
        deshacerAgregados += 1
      } else if (tipo === 'abrir_busqueda') {
        busquedasAbiertas += 1
      } else if (tipo === 'clic_resultado_busqueda') {
        clicsResultadosBusqueda += 1
      } else if (tipo === 'clic_whatsapp_directo') {
        whatsappDirectos += 1
      } else if (tipo === 'clic_zona') {
        clicsZonas += 1
        if (ev.hoja_id && ev.zona_id) {
          const z = obtenerOCrearZona(String(ev.hoja_id), String(ev.zona_id), String(ev.nombre_zona || ''))
          z.clics += 1
        }
      } else if (tipo === 'clic_variante') {
        clicsVariantes += 1
        if (ev.hoja_id && ev.zona_id) {
          const z = obtenerOCrearZona(String(ev.hoja_id), String(ev.zona_id), String(ev.nombre_zona || ''))
          z.clics += 1
          if (ev.variante) {
            const v = String(ev.variante)
            z.variantes[v] = (z.variantes[v] || 0) + 1
          }
        }
      } else if (tipo === 'enviar_whatsapp') {
        if (sessionId) sesionesEnvio.add(sessionId)
        if (ev.hoja_id && ev.zona_id) {
          const z = obtenerOCrearZona(String(ev.hoja_id), String(ev.zona_id), String(ev.nombre_zona || ''))
          z.envios += Number(ev.cantidad) || 1
        }
      }
    }

    const enviosWhatsapp = sesionesEnvio.size
    const sesionesUnicas = sesionesVistas.size
    const tasaConversionPct =
      sesionesUnicas > 0 ? Math.round((enviosWhatsapp / sesionesUnicas) * 1000) / 10 : 0

    // Tiempo hasta el primer agregado: vista mas temprana vs primer agregado por sesion
    const deltasPrimerAgregado: number[] = []
    primerAgregadoPorSesion.forEach((tsPrimer, sessionId) => {
      const tsVista = primeraVistaPorSesion.get(sessionId)
      if (tsVista !== undefined && tsPrimer >= tsVista) {
        deltasPrimerAgregado.push((tsPrimer - tsVista) / 1000)
      }
    })
    deltasPrimerAgregado.sort((a, b) => a - b)
    const tiempoPromedioPrimerAgregadoSeg =
      deltasPrimerAgregado.length > 0
        ? Math.round((deltasPrimerAgregado.reduce((acc, v) => acc + v, 0) / deltasPrimerAgregado.length) * 10) / 10
        : null
    const tiempoMedianoPrimerAgregadoSeg =
      deltasPrimerAgregado.length > 0
        ? deltasPrimerAgregado[Math.floor(deltasPrimerAgregado.length / 2)]
        : null
    const primerosAgregados = primerAgregadoPorSesion.size
    const tasaPrimerAgregadoPct =
      sesionesUnicas > 0 ? Math.round((primerosAgregados / sesionesUnicas) * 1000) / 10 : 0
    const tasaAperturaBandejaPct =
      sesionesUnicas > 0 ? Math.round((sesionesBandeja.size / sesionesUnicas) * 1000) / 10 : 0

    const listaZonas = Object.values(porZona)
    const maxClicsZona = listaZonas.reduce((max, z) => Math.max(max, z.clics), 0)
    const topPlatos = [...listaZonas]
      .sort((a, b) => b.clics - a.clics || b.envios - a.envios)
      .slice(0, 12)

    const respuesta: ResumenAnaliticasCarta = {
      dias,
      resumen: {
        vistas,
        sesionesUnicas,
        clicsZonas,
        clicsVariantes,
        enviosWhatsapp,
        tasaConversionPct,
        guiasVistas: sesionesGuia.size,
        primerosAgregados,
        tasaPrimerAgregadoPct,
        tiempoMedianoPrimerAgregadoSeg,
        tiempoPromedioPrimerAgregadoSeg,
        aperturasBandeja,
        tasaAperturaBandejaPct,
        deshacerAgregados,
        busquedasAbiertas,
        clicsResultadosBusqueda,
        whatsappDirectos,
      },
      maxClicsZona,
      porZona,
      topPlatos,
      porHora: conteoHoras.map((interacciones, hora) => ({ hora, interacciones })),
    }

    return NextResponse.json(respuesta, {
      headers: { 'Cache-Control': 'no-store' },
    })
  } catch (err) {
    return responderError(err, {
      contexto: '[API Carta Analíticas GET]',
      mensaje: 'No se pudieron cargar las analíticas de la carta.',
    })
  }
}
