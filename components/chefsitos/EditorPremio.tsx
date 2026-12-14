import { useState } from 'react'
import { impactoPremio } from '@/lib/impacto-premio'
import css from './Premios.module.css'

const formato = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 })
export const n = (valor: number) => formato.format(valor)
export const pesos = (valor: number) => (valor < 0 ? '−$' : '$') + n(Math.abs(valor))
const porcentaje = (valor: number) => n(valor) + '%'

interface Props {
  precio: number
  puntos: number
  costo: number
  margen: number
  cada: number
  pausado: boolean
  bloqueado: boolean
  guardar: (puntos: number, costo: number) => void
}

export default function EditorPremio(props: Props) {
  const [pts, cambiarPts] = useState(String(props.puntos || ''))
  const [costo, cambiarCosto] = useState(String(props.costo || ''))
  const [margen, cambiarMargen] = useState(String(props.margen || ''))
  const [cantidad, cambiarCantidad] = useState('10')
  const puntosOk = Number.isInteger(+pts) && +pts > 0 && +pts <= 1_000_000
  const costoOk = Number.isInteger(+costo) && +costo > 0 && +costo <= 100_000_000
  const margenOk = margen !== '' && +margen >= 0 && +margen <= 100
  const r = impactoPremio(props.precio, +costo, +pts, props.cada, margenOk ? +margen : null)
  const completo = puntosOk && costoOk
  const sugerencia = r.equilibrio
  return <div className={css.editor}>
    <div className={css.inputs}>
      <label>Chefsitos para canjear
        <input type="number" inputMode="numeric" min={1} max={1000000} placeholder="Ej. 500" value={pts} onChange={e=>cambiarPts(e.target.value)}/>
      </label>
      <label>Costo por unidad ($)
        <input type="number" inputMode="numeric" min={1} max={100000000} placeholder="Ej. 2500" value={costo} onChange={e=>cambiarCosto(e.target.value)}/>
      </label>
    </div>
    <p>Sumá ingredientes, envase y todo lo que pagás por entregar una unidad. El costo es privado.</p>
    {pts && !puntosOk && <strong>Ingresá entre 1 y 1.000.000 de puntos enteros.</strong>}
    {costo && !costoOk && <strong>Ingresá el costo en pesos enteros entre 1 y 100.000.000.</strong>}
    <div className={css.resultados} aria-live="polite">
      <div>Compras desde cero<b>{puntosOk ? pesos(r.ventas) : '—'}</b>Sin puntos extra</div>
      <div>Costo de un canje<b>{costoOk ? pesos(+costo) : '—'}</b>
        {completo && r.porcentajeCosto !== null ? porcentaje(r.porcentajeCosto)+' de las compras' : 'Lo que pone el local'}</div>
      <div>Margen en venta normal<b>{costoOk && props.precio>0 ? pesos(r.ventaNormal) : '—'}</b>
        {costoOk && r.margenProducto !== null ? porcentaje(r.margenProducto)+' del precio' : 'Precio menos costo'}</div>
    </div>
    {costoOk && props.precio>0 && <p>Al canjearlo gratis dejás de cobrar {pesos(props.precio)} si el cliente lo iba a comprar. El costo ya está incluido en esa comparación.</p>}
    <h4>¿Las compras cubren el premio?</h4>
    <div className={css.inputs}>
      <label>Margen promedio de las compras (%)
        <input type="number" min={0} max={100} step="any" placeholder="Ej. 30" value={margen} onChange={e=>cambiarMargen(e.target.value)}/>
      </label>
      <label>Canjes para simular
        <input type="number" min={1} max={100000} inputMode="numeric" value={cantidad} onChange={e=>cambiarCantidad(e.target.value)}/>
      </label>
    </div>
    <p>Si de cada $100 vendidos te quedan $30 después de pagar los productos, poné 30. Estos dos campos solo sirven para probar.</p>
    {margen && !margenOk && <strong>Usá un margen entre 0 y 100.</strong>}
    {completo && r.despues !== null && r.antes !== null ?
      <div className={css.balance} data-perdida={r.despues < 0} aria-live="polite">
        <b>{r.despues < 0 ? 'Faltan ' + pesos(-r.despues) : r.despues === 0 ? 'Quedás a mano' : 'Te quedan ' + pesos(r.despues)} por canje</b>
        <div>De las compras quedan {pesos(r.antes)} antes de descontar {pesos(+costo)} del premio. El margen pasa de {porcentaje(+margen)} a {porcentaje(r.despues * 100 / r.ventas)}.</div>
        {sugerencia !== null && <div>Para cubrir justo el costo necesitás al menos {n(sugerencia)} puntos sin bonos.
          {sugerencia > +pts && sugerencia <= 1000000 && <button type="button" onClick={()=>cambiarPts(String(sugerencia))}>Usar {n(sugerencia)} pts</button>}
        </div>}
      </div> : <p>Completá puntos, costo y margen para ver cuánto te queda por canje.</p>}
    {costoOk && (+cantidad>0 && +cantidad<=100000 && Number.isInteger(+cantidad) ?
      <strong>Entregar {n(+cantidad)} {+cantidad===1?'premio cuesta':'premios cuesta'} {pesos(+cantidad * +costo)} en total.</strong> :
      <p>Probá con una cantidad entera de 1 a 100.000 canjes.</p>)}
    <p>Estimación antes de gastos fijos. Los bonos pueden reducir las compras necesarias y el redondeo por pedido puede aumentarlas.</p>
    {props.bloqueado && <p>Esperá a que termine la carga o guardá los cambios pendientes del club antes de confirmar.</p>}
    <button className={css.guardar} type="button" disabled={!completo || props.bloqueado} onClick={()=>props.guardar(+pts,+costo)}>
      {!props.puntos ? 'Publicar premio' : props.pausado ? 'Guardar y mantener pausado' : 'Guardar cambios'}
    </button>
  </div>
}
