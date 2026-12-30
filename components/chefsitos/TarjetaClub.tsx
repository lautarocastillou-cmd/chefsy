'use client'

import Image from 'next/image'
import { useState, type PointerEvent } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { ChevronRight, QrCode, X } from 'lucide-react'
import { metales, retos, type PerfilClub } from '@/lib/club-chefsitos'
import css from './TarjetaClub.module.css'

type Datos = Pick<PerfilClub,'numero'|'desde'|'nivel'|'compras'|'codigo'|'niveles'|'opciones'>
function inclinar(e:PointerEvent<HTMLDivElement>) {
  if (!e.isPrimary || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const bloque = e.currentTarget
  const r = bloque.getBoundingClientRect()
  const x = Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))
  const y = Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))
  bloque.style.setProperty('--reflejo', x*100+'%')
  bloque.style.setProperty('--giro', (x-.5)*12+'deg')
  bloque.style.setProperty('--cabeceo', (.5-y)*9+'deg')
}
function centrar(e:PointerEvent<HTMLDivElement>) {
  for (const k of ['--reflejo','--giro','--cabeceo']) e.currentTarget.style.removeProperty(k)
}

export function TarjetaClub({perfil,nombre,saldo}:{perfil:Datos;nombre:string;saldo:number}) {
  const [qr,mostrar] = useState(false)
  const nivel = perfil.opciones.niveles ? perfil.nivel : 0
  const siguiente = perfil.opciones.niveles && perfil.niveles[nivel+1]
  const numero = perfil.numero.match(/.{1,4}/g)?.join(' ')
  return <div className={css.marco} onPointerMove={inclinar} onPointerDown={inclinar}
    onPointerCancel={centrar} onPointerLeave={centrar} onPointerUp={centrar}>
    <section className={css.tarjeta} data-pase-club data-metal={perfil.opciones.niveles ? nivel : 2} aria-label="Tarjeta de socio">
      <div className={css.fila}>
        <b>Chefsy Club</b><span>{perfil.opciones.niveles ? metales[nivel] : 'Socio'}</span>
      </div>
      <Image unoptimized src="/burger-loca.webp" className={css.sello} width={220} height={220} alt="" />
      <div className={css.cuerpo}>
        <span>Tus Chefsitos</span>
        <strong key={saldo} style={{fontSize:Math.min(18,106/saldo.toLocaleString('es-AR').length)+'cqi'}}>{saldo.toLocaleString('es-AR')}</strong>
        <code>{numero}</code>
      </div>
      <div className={css.base}>
        <div className="min-w-0"><b className="block truncate">{nombre}</b>
          <small>Desde {new Date(perfil.desde).toLocaleDateString('es-AR',{month:'short',year:'numeric',timeZone:'America/Argentina/Buenos_Aires'})}</small>
        </div>
        {perfil.codigo && <button type="button" aria-expanded={qr} onClick={()=>mostrar(!qr)} className={css.qr}>
          {qr ? <X size={19}/> : <QrCode size={19}/>} {qr ? 'Cerrar' : 'Mi QR'}
        </button>}
      </div>
    </section>
    {qr && perfil.codigo && <div className={css.codigo}>
      <QRCodeSVG value={'chefsy:'+perfil.codigo} size={180} marginSize={4} title="Identificador de socio Chefsy"/>
      <strong>Mostralo en el local</strong><small>Para canjear seguís necesitando tu PIN.</small>
    </div>}
    {siguiente && <div className={css.avance}>
      <div className="flex justify-between gap-2"><span>{perfil.compras} de {siguiente.desde} compras</span>
        <b className="inline-flex items-center">{metales[nivel+1]} <ChevronRight size={14}/></b></div>
      <progress aria-label="Compras para subir de nivel" value={perfil.compras} max={siguiente.desde}/>
    </div>}
  </div>
}

export function VidaClub({perfil}: {perfil: PerfilClub}) {
  const proximo = perfil.niveles[perfil.nivel+1]
  const extra = perfil.niveles[perfil.nivel]?.extra
  return <div className={css.vida}>
    {perfil.opciones.niveles && <p><b>{metales[perfil.nivel]}</b> · {extra ? extra+'% extra en tu próxima compra entregada' : 'Acumulación base'}
      {proximo && !perfil.opciones.tarjeta && ' · Faltan '+(proximo.desde-perfil.compras)+' compras para subir'}</p>}
    {perfil.opciones.referido && <p>Tu código de invitación <strong>{perfil.numero}</strong></p>}
    {!!perfil.insignias?.length && <section><h2 className="cf-titulo text-xl">Mi colección</h2><div className="mt-3 flex flex-wrap gap-2">{perfil.insignias.map(i=><b key={i} className="rounded-full border border-amber-400/40 bg-amber-400/10 px-4 py-2 text-amber-200">{i}</b>)}</div></section>}
    {Array.from(new Set(perfil.desafios?.map(r=>r.temporada))).map(t=><section key={t}>
      <h2 className="cf-titulo text-xl">{t||'Desafíos del club'}</h2>
      {perfil.desafios?.filter(r=>r.temporada===t).map((r,i)=><div key={i} className={css.mision}>
        <div className="flex justify-between gap-2"><b>{r.nombre}</b><strong>{r.hecha?'Completada':r.beneficio}</strong></div>
        <p>{r.detalle} · {r.avance} de {r.meta}{r.hasta && ' · Hasta el '+r.hasta.split('-').reverse().join('/')}</p>
        <progress aria-label={r.nombre} value={Math.min(r.meta,r.avance)} max={r.meta}/>
      </div>)}
    </section>)}
    {perfil.misiones.length>0 && <section>
      <h2 className="cf-titulo text-xl">Misiones</h2>
      {perfil.misiones.map(m=><div key={m.tipo} className={css.mision}>
        <div className="flex justify-between gap-2"><b>{retos[m.tipo]}</b>
          <strong>{m.hecha ? 'Completada' : m.tipo==='martes' ? '×2 base' : '+'+m.puntos+' pts'}</strong></div>
        <p>{m.tipo==='mes' ? m.progreso+' de '+m.meta+' compras entregadas' :
          m.tipo==='producto' ? m.producto : m.tipo==='referido' ? 'Cuando tu invitado verificado recibe su primera compra.' :
          m.tipo==='cumple' ? 'En tu compra del día de tu cumpleaños registrado.' :
          m.tipo==='martes' ? 'Un extra igual a tus puntos base los martes.' :
          m.tipo==='retiro' ? 'Por cada compra que retires en el local.' : 'Recibí tu primer pedido.'}
          {m.hasta && ' · Hasta el '+m.hasta.split('-').reverse().join('/')}</p>
        {m.meta>1 && <progress aria-label={retos[m.tipo]} max={m.meta} value={m.progreso}/>}
      </div>)}
    </section>}
    {perfil.opciones.avisos && <details><summary>Avisos de tu cuenta</summary>
      {perfil.avisos.length===0 && <p>Todavía no hay novedades.</p>}
      {perfil.avisos.map((texto,i)=><p key={i}>{texto}</p>)}
    </details>}
  </div>
}
