'use client'

import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, Gift, Search } from 'lucide-react'
import { usarCatalogo } from '@/contexto/CatalogoContexto'
import { reglaBase, type PanelClub } from '@/lib/club-chefsitos'
import EditorPremio, { pesos, n } from './EditorPremio'
import css from './Premios.module.css'

interface Premio {
  id: string
  producto_id: string
  producto_nombre: string
  precio_puntos: number
  stock: number | null
  canjes: number
  activo: boolean
}

async function api(datos?: object, club = false) {
  const res = await fetch(club ? '/api/admin/puntos/club' : '/api/admin/premios', {
    cache: 'no-store',
    ...(datos && { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(datos) }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error || 'No se pudo completar la operación.')
  return data
}

type Props = { club?: PanelClub; bloqueado?: boolean; onCambio?:()=>void }

export default function PanelPremios({club, bloqueado=false, onCambio}: Props) {
  const { productos, categorias, modificadores } = usarCatalogo()
  const [premios, listar] = useState<Premio[]>([])
  const [local, recibir] = useState<PanelClub>()
  const [cargando, cargar] = useState(true)
  const [error, fallo] = useState('')
  const [mensaje, avisar] = useState('')
  const [busqueda, buscar] = useState('')
  const [filtro, filtrar] = useState('Todos')
  const [abierto, abrir] = useState('')
  const [ocupado, esperar] = useState(false)
  const datos = club ?? local
  const cada = datos?.cadaPesos
  const independiente = !club
  const consultar = useCallback((signal?: AbortSignal) =>
    Promise.all([api(), independiente ? api({accion:'panel'}, true) : undefined])
      .then(([lista, panel]) => {
        if (signal?.aborted) return
        fallo('')
        listar(lista.premios)
        if (panel) recibir(panel)
      })
      .catch(err => {
        if (!signal?.aborted) fallo(err instanceof Error ? err.message : 'No pudimos cargar los premios.')
      })
      .finally(() => { if (!signal?.aborted) cargar(false) }), [independiente])

  useEffect(()=>{
    const ctrl = new AbortController()
    void consultar(ctrl.signal)
    return () => ctrl.abort()
  },[consultar])

  async function ejecutar(accion: object, texto: string, cambio?: {id:string; costo:number}) {
    if (ocupado || !datos) return
    esperar(true)
    fallo('')
    avisar('')
    let costoGuardado = false
    try {
      if (cambio && datos.config.premios[cambio.id]?.costo !== cambio.costo) {
        const config = structuredClone(datos.config)
        config.premios[cambio.id] = {...(config.premios[cambio.id] ?? reglaBase), costo:cambio.costo}
        await api({accion:'guardar',config,version:datos.version},true)
        costoGuardado = true
        if (independiente) recibir({...datos, config, version:datos.version+1})
      }
      const res = await api(accion)
      avisar(res.desactivado ? 'Premio pausado para conservar sus canjes.' : texto)
      abrir('')
      cargar(true)
      await consultar()
      onCambio?.()
    } catch (err) {
      if (costoGuardado) onCambio?.()
      fallo((costoGuardado ? 'El costo se guardó por separado. Revisá los puntos antes de reintentar. ' : '') +
        (err instanceof Error ? err.message : 'No pudimos guardar el premio.'))
    } finally { esperar(false) }
  }

  const porId = new Map(premios.map(p=>[p.producto_id,p]))
  const categoriasPorId = new Map(categorias.map(c=>[c.id,c.nombre]))
  const catalogo = productos.filter(p=>p.activo!==false).map(p=>({
    id:p.id,nombre:p.nombre,precio:Number(p.precio)||0,categoria:categoriasPorId.get(p.categoriaId),premio:porId.get(p.id)
  }))
  for (const m of modificadores) {
    if (m.id.startsWith('promo-regalo-')) continue
    const id = 'extra:' + m.id
    const cantidad = productos.filter(p=>p.activo!==false && p.modificadoresIds?.includes(m.id)).length
    catalogo.push({id, nombre:m.nombre, precio:m.precioExtra, categoria:'Extra · '+(cantidad ? cantidad===1 ? '1 plato compatible' : cantidad+' platos compatibles' : 'Sin platos vinculados'), premio:porId.get(id)})
  }
  const ids = new Set(catalogo.map(p=>p.id))
  for (const p of premios) if (!ids.has(p.producto_id)) {
    catalogo.push({id:p.producto_id,nombre:p.producto_nombre,precio:0,categoria:'Fuera del catálogo activo',premio:p})
  }
  const visibles = catalogo.filter(p=>p.nombre.toLowerCase().includes(busqueda.trim().toLowerCase()) &&
    (filtro==='Todos' || (filtro==='Extras' ? p.id.startsWith('extra:') : filtro==='Premios' ? p.premio : !p.premio)))
    .sort((a,b)=>Number(!!b.premio)-Number(!!a.premio) || a.nombre.localeCompare(b.nombre,'es'))
  const aviso = error && <div role="alert" className={css.error}>{error} <button type="button" onClick={()=>{cargar(true);void consultar();onCambio?.()}}>Actualizar</button></div>

  return <fieldset className={css.panel} disabled={ocupado}>
    <h3><Gift size={20}/> Premios <span>{premios.filter(p=>p.activo).length} activos</span></h3>
    <p>Elegí un producto o un extra y probá distintos puntos y costos antes de guardar. {cada && <b>1 Chefsito por cada {pesos(cada)}.</b>}</p>
    {datos?.puntosActivos===false && <strong>La suma de puntos está pausada. Los cálculos usan la regla configurada.</strong>}
    <div className={css.herramientas}>
      <label><Search size={17}/><input aria-label="Buscar producto o extra" type="search" placeholder="Buscar producto o extra" value={busqueda} onChange={e=>buscar(e.target.value)}/></label>
      <div>{['Todos','Extras','Premios','Sin premio'].map(f=><button type="button" key={f} aria-pressed={filtro===f} onClick={()=>filtrar(f)}>{f}</button>)}</div>
    </div>
    {filtro==='Extras' && <p>Se suma una unidad a un plato compatible al confirmar la compra en la carta. {(!datos?.config.activo || !datos.config.adjuntar) && <b>Para habilitar los canjes activá el club y «Sumar un premio a un pedido nuevo» en Configuración.</b>}</p>}
    {!visibles.some(p=>p.id===abierto) && aviso}
    {mensaje && <strong role="status">{mensaje}</strong>}
    {cargando ? <p>Cargando premios…</p> : !visibles.length ? <p>No hay productos para esta selección.</p> :
      visibles.map(({id,nombre,precio,categoria,premio:p})=>{
        const editando = abierto===id
        const costo = datos?.config.premios[p?.id ?? id]?.costo ?? 0
        return <article key={id} className={css.fila} data-abierto={editando}>
          <button type="button" className={css.titulo} aria-expanded={editando} onClick={()=>{abrir(editando?'':id);avisar('')}}>
            <span><b>{nombre}</b><small>{categoria} {precio>0 && ' · '+pesos(precio)}</small></span>
            <span>{p ? n(p.precio_puntos)+' pts' : 'Simular'}<small>{p && (!p.activo?'Pausado':p.stock===0?'Agotado':'Activo')}</small></span>
            <ChevronDown size={17}/>
          </button>
          {p && <p>{cada && 'Compras desde '+pesos(p.precio_puntos*cada)+' sin bonos · '}{costo ? 'Costo '+pesos(costo) : 'Falta costo'} · {p.canjes} canjes · {p.stock===null?'Sin límite':'Stock '+p.stock}</p>}
          {editando && <>
            {cada && datos && ids.has(id) && <EditorPremio precio={precio} puntos={p?.precio_puntos??0} costo={costo} margen={datos.config.margen} cada={cada} pausado={!!p&&!p.activo} bloqueado={bloqueado}
              guardar={(precioPuntos,costo)=>ejecutar(p ? {accion:'actualizar',id:p.id,precioPuntos,activo:p.activo} :
                {accion:'crear',productoId:id,productoNombre:nombre,precioPuntos,activo:true},
                nombre+' · '+n(precioPuntos)+' pts · Costo '+pesos(costo),{id:p?.id??id,costo})}/>}
            {p && <div className={css.acciones}>
              <button type="button" disabled={!p.activo && (!costo || !ids.has(id))} onClick={()=>ejecutar({accion:'actualizar',id:p.id,precioPuntos:p.precio_puntos,activo:!p.activo},p.activo?'Premio pausado.':'Premio activado.')}>{p.activo?'Pausar':'Activar'}</button>
              <button type="button" onClick={()=>{
                if(window.confirm(p.canjes ? '¿Pausar '+nombre+' para conservar sus canjes?' : '¿Quitar '+nombre+' de los premios?'))
                  void ejecutar({accion:'eliminar',id:p.id},'Premio quitado.')
              }}>Quitar</button>
            </div>}
            {ocupado && <p role="status">Guardando…</p>}
            {aviso}
          </>}
        </article>
      })}
  </fieldset>
}
