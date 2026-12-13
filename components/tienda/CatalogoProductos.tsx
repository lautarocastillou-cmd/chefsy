'use client'

import React from 'react'
import { ScrollSpyNavBar } from '@/components/tienda/ScrollSpyNavBar'
import ProductCard from '@/components/tienda/ProductCard'
import CartelBlendBurgers from '@/components/tienda/CartelBlendBurgers'
import { usarConfiguracionTienda } from '@/contexto/ConfiguracionTiendaContexto'
import { CategoriaCatalogo, ProductoCatalogo, MetaProducto } from '@/tipos/catalogo'
import { OBTENER_DETALLES_COMPLEMENTARIOS, OBTENER_DETALLES_CATEGORIA, resolverImagen } from '@/lib/tienda-helpers'

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function buildCardProps(
  prodOriginal: ProductoCatalogo,
  metadata:     Record<string, MetaProducto>,
  index:        number,
  onAbrirModal: (prod: ProductoCatalogo) => void,
) {
  const meta     = metadata[prodOriginal.id] ?? null
  const prod     = meta?.nombre_publico ? { ...prodOriginal, nombre: meta.nombre_publico } : prodOriginal
  const agotado  = (prodOriginal.stock !== undefined && prodOriginal.stock !== null) && (prodOriginal.stock ?? 0) <= 0
  const detalles = OBTENER_DETALLES_COMPLEMENTARIOS(prodOriginal.categoriaId, prodOriginal.nombre, prodOriginal.id)
  const imagenFinal = resolverImagen(meta?.imagen_url, detalles.img)
  return { prod, meta, agotado, detalles, imagenFinal, index, onAbrirModal }
}

// ─────────────────────────────────────────────────────────────────────────────
// Props
// ─────────────────────────────────────────────────────────────────────────────

interface CatalogoProductosProps {
  categoriasActivas:     CategoriaCatalogo[]
  productosFiltrados:    ProductoCatalogo[]
  categoriaSeleccionada: string | null
  busqueda:              string
  /** Map indexado por producto_id → MetaProducto */
  metadata:              Record<string, MetaProducto>
  onAbrirModal:          (prod: ProductoCatalogo) => void
}

// ─────────────────────────────────────────────────────────────────────────────
// Componente
// ─────────────────────────────────────────────────────────────────────────────

function CatalogoProductosComponente({
  categoriasActivas,
  productosFiltrados,
  categoriaSeleccionada,
  busqueda,
  metadata,
  onAbrirModal,
}: CatalogoProductosProps) {
  const { configuracion } = usarConfiguracionTienda()
  const portadaAppActiva = configuracion?.hero_layout === 'portada_app'
  const catDetalles = OBTENER_DETALLES_CATEGORIA(categoriaSeleccionada || 'todos')

  const idPatys   = categoriasActivas.find(c => c.nombre.toLowerCase().trim() === 'patys')?.id
  const idBurgers = categoriasActivas.find(c => c.nombre.toLowerCase().includes('burger'))?.id
  const esCategoriaCombinada = categoriaSeleccionada === idPatys || categoriaSeleccionada === idBurgers

  return (
    <main id="catalogo-productos" className="max-w-6xl mx-auto p-4 space-y-6 pt-3 md:pt-10">
      
      {/* Encabezado del Menú Seleccionado */}
      {categoriaSeleccionada && !busqueda && (
        <div className="text-left border-b border-white/10 pb-4 flex items-center justify-between">
          <div>
            <h3 className="text-4xl md:text-5xl chefsy-titulo tracking-wide text-[var(--chefsy-crema)] flex items-center gap-3.5 leading-none">
              {catDetalles.icono?.toLowerCase().includes('burger') ? (
                <img src="/burger-icon.png" alt="Burger" loading="lazy" decoding="async" width={96} height={96} className="w-20 h-20 md:w-24 md:h-24 object-contain drop-shadow-md -translate-y-[2px]" />
              ) : catDetalles.icono && catDetalles.icono.startsWith('/') ? (
                <img src={catDetalles.icono} alt={catDetalles.nombre} loading="lazy" decoding="async" width={96} height={96} className="w-20 h-20 md:w-24 md:h-24 object-contain drop-shadow-md -translate-y-[2px]" />
              ) : null}
              {catDetalles.nombre === 'Menú Especial'
                ? (categoriasActivas.find(c => c.id === categoriaSeleccionada)?.nombre.toUpperCase() || catDetalles.nombre)
                : (esCategoriaCombinada ? 'Burgers / Patys' : catDetalles.nombre)}
            </h3>
          </div>
        </div>
      )}

      {/* Listado de Productos */}
      {productosFiltrados.length === 0 ? (
        <div className="text-center py-20 text-slate-300 text-sm bg-black/20 rounded-3xl border border-dashed border-white/20 p-6">
          {busqueda
            ? `No encontramos resultados para «${busqueda.trim()}».`
            : 'No encontramos productos activos.'}
        </div>
      ) : (
        <>
          {/* Barra Scrollspy aislada para no causar re-renders de page.tsx */}
          {(!categoriaSeleccionada || categoriaSeleccionada === 'todos') && !portadaAppActiva && !busqueda && (
            <ScrollSpyNavBar 
              categoriasActivas={categoriasActivas} 
              productosFiltrados={productosFiltrados} 
            />
          )}

          <div className="flex flex-col gap-10 pb-20 md:pb-28">
            {(() => {
              let totalCardIndex = 0
              return categoriasActivas.map(cat => {
                const productosDeCat = productosFiltrados.filter(p => p.categoriaId === cat.id)
                if (productosDeCat.length === 0) return null

                const esSeccionBurgers =
                  cat.id === 'patys' ||
                  cat.id === 'hamburguesas' ||
                  cat.nombre.toLowerCase().includes('burger')

                return (
                  <div key={cat.id} id={cat.id} className={`categoria-seccion flex flex-col gap-4 scroll-mt-36 ${portadaAppActiva ? 'md:grid md:grid-cols-2 md:gap-x-5 md:gap-y-4' : ''}`}>
                    {/* Título de Categoría en la lista */}
                    {(!categoriaSeleccionada || categoriaSeleccionada === 'todos' || busqueda || esCategoriaCombinada) && (
                      <h3 className={`chefsy-titulo text-3xl text-[var(--chefsy-cheddar)] tracking-wide border-b border-white/10 pb-2 mb-2 ${portadaAppActiva ? 'md:col-span-2' : ''}`}>
                        {cat.nombre}
                      </h3>
                    )}

                    {/* Cartel informativo del blend propio de carne (Roast Beef + Tapa de Asado) */}
                    {esSeccionBurgers && !busqueda && (
                      <CartelBlendBurgers className={portadaAppActiva ? 'md:col-span-2' : ''} />
                    )}

                    {/* Productos normales (excluye medias pizzas en la categoría pizzas) */}
                    {productosDeCat
                      .filter(p => !p.esCombo && !(cat.id === 'pizzas' && p.nombre.toLowerCase().includes('media')))
                      .map(prodOriginal => {
                        const props = buildCardProps(prodOriginal, metadata, totalCardIndex++, onAbrirModal)
                        return <ProductCard key={props.prod.id} {...props} />
                      })}

                    {/* Medias Pizzas */}
                    {cat.id === 'pizzas' && productosDeCat.some(p => p.nombre.toLowerCase().includes('media') && !p.esCombo) && (
                      <div className={`mt-4 mb-2 ${portadaAppActiva ? 'md:col-span-2' : ''}`}>
                        <h4 className="chefsy-titulo text-3xl text-white tracking-wide border-b border-white/10 pb-2">
                          MEDIAS PIZZAS
                        </h4>
                      </div>
                    )}

                    {cat.id === 'pizzas' && productosDeCat
                      .filter(p => p.nombre.toLowerCase().includes('media') && !p.esCombo)
                      .map(prodOriginal => {
                        const props = buildCardProps(prodOriginal, metadata, totalCardIndex++, onAbrirModal)
                        return <ProductCard key={props.prod.id} {...props} />
                      })}

                    {productosDeCat.some(p => p.esCombo) && (
                      <div className={`mt-4 mb-2 ${portadaAppActiva ? 'md:col-span-2' : ''}`}>
                        <h4 className="chefsy-titulo text-3xl text-white tracking-wide border-b border-white/10 pb-2">
                          PROMOS {cat.nombre.toUpperCase()}
                        </h4>
                      </div>
                    )}

                    {productosDeCat
                      .filter(p => p.esCombo)
                      .map(prodOriginal => {
                        const props = buildCardProps(prodOriginal, metadata, totalCardIndex++, onAbrirModal)
                        return <ProductCard key={props.prod.id} {...props} />
                      })}
                  </div>
                )
              })
            })()}
          </div>
        </>
      )}
    </main>
  )
}

const CatalogoProductos = React.memo(CatalogoProductosComponente)
export default CatalogoProductos
