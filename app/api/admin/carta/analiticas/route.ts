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
    const sesionesVistas = new Set<string>()
    const sesionesEnvio = new Set<string>()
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

      if (tipo === 'vista_carta') {
        vistas += 1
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
