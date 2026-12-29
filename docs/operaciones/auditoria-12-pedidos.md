# Bloque 12 · Pedidos y ventas

**29/12/2026 · 12.1 en main con ef7d2ee y a03bd07.** 12.2 en main con b4b0ad8. 12.3 en main con 810ba3e. 12.4 en main con a0fd97b. 12.5 en main con 350c5be. 12.6 revisado localmente. Pendientes verificación final de Muse y prueba en dispositivo. [Metodología y próximos bloques](../hoja-de-ruta-refuerzo.md).

La revisión sigue el código de Carta, Tienda, alta del pedido, recepción por el personal y cambio de pago. Los hallazgos describen ramas del código. Falta reproducirlos en integración y conciliar el cierre. Tampoco se comprobó la configuración de disparadores de la base desplegada.

## 12.1 · Primero, que el cliente confirme el importe que se guarda

**Riesgo alto.** Una promo que vence durante la compra puede pasar a precio regular sin nueva aceptación. La confirmación y WhatsApp pueden conservar el importe anterior.

- En `app/api/tienda/pedido/route.ts` (380–396, 490–505, 529–535, 595–600) se cambia el precio del ítem y se omite la comparación del total si se convirtió una promo. El alta devuelve el total recalculado. Un reintento reconocido en 189–200 sólo recupera el ID del pedido.
- En `servicios/supabase/pedidos.ts` (77–98) se comprueban éxito e ID pero se devuelve `void`. En `contexto/CarritoContexto.tsx` (608–646) se usa el objeto local para la pantalla final. En `components/tienda-v2/TiendaV2Shell.tsx` (413–423) el mensaje usa esos importes.
- En `components/carta/ModalPedidoCarta.tsx` (398–436) se usa el total devuelto si está presente. Revisar también el detalle de productos y envío. `app/api/puntos/pedido/route.ts` delega en el mismo controlador de compra.

### Encargo para Muse

Implementar sólo 12.1. Primero crear una prueba que falle con una promo de $5.000 que pasa a $6.000 y envío de $1.500. El cliente vio $6.500. El servidor calculó $7.500. Usar catálogo, sesión, persistencia y mensajería simulados.

1. Si el importe cambia, devolver una respuesta de recotización identificable antes de insertar o canjear. Conservar carrito, dirección y notas. Mostrar el cambio y requerir aceptación explícita del precio actualizado. Volver a validar al confirmar y evitar reenvíos automáticos. Revisar también el margen actual de $10 y fijar una única regla de redondeo.
2. Devolver y consumir un comprobante mínimo consistente para alta y repetición válida. Verificar ID, total, envío y coherencia del detalle. Para una repetición recuperar los importes persistidos en la consulta existente. No revelar datos de un pedido por conocer sólo su ID. Si no se puede validar la correspondencia, informar conflicto y preservar el intento.
3. En Tienda y Carta, comprobar que pantalla, texto copiable y WhatsApp coincidan con lo guardado. Mantener la apertura manual, el invitado y las protecciones frente a respuesta HTML, sesión vencida y almacenamiento bloqueado.
4. Cubrir aceptación, rechazo, segundo cambio de precio, retiro, delivery, extra de Chefsitos y respuesta perdida tras insertar. Al rechazar deben quedar cero altas y cero débitos. Al aceptar debe quedar un solo pedido por $7.500. Un fallo posterior de WhatsApp debe permitir recuperar el mensaje sin repetir la venta.
5. Entregar diff, pruebas antes/después e impacto en consultas. Conservar el flujo habitual sin lecturas adicionales por compra normal. Detenerse para revisión de Astra antes de commit o push. Dejar 11C.1 y los siguientes puntos intactos.

### Resultado de la revisión de Astra del 28/12

La implementación inicial pasó sus 13 pruebas. Cinco regresiones adicionales fallaron antes de la corrección y pasaron después.

- Al aceptar sólo un cambio de envío, el cliente ya enviaba las cifras nuevas. Ahora el servidor comprueba el token aunque los importes coincidan. El token identifica el presupuesto recalculado y no autentica a una persona.
- Otro pin o total bajo el mismo ID devuelve conflicto sin importes. Si hay coordenadas coincidentes se admite que cambie el texto resuelto. Sin pin se compara la dirección normalizada.
- Se rechazan recotizaciones que romperían el diálogo y comprobantes con importes nulos o detalle distinto aun con igual ID de catálogo.
- La promoción activa preserva los adicionales incluidos en el precio. La comprobación de su composición contra catálogo sigue en 12.5.
- Tienda compara con el total visible al hacer clic aunque se recalcule el envío durante la geocodificación. Carta y Tienda invalidan la aceptación al cambiar la firma del pedido.

Prueba adicional para reintento de Carta con teléfono local y dirección resuelta. Se verificó el texto de WhatsApp de la compra recotizada. Resultado local de 19/19 en 12.1 y 569/569 en el árbol compartido, tipos, lint sin errores y build correctos. El flujo normal simulado conserva cinco lecturas y una escritura. La selección de comprobante se ejecuta en cada intento y sólo trae datos de un pedido cuando hay coincidencia. No se midió tráfico real.

Antes de cerrar, probar el diálogo en Carta y Tienda desde teléfono, incluyendo rechazo, cambio de dirección, corte tras guardar y apertura manual de WhatsApp. Para revertir, restaurar en conjunto la versión anterior del cliente y de la API. No hay migración. Mantener los archivos de 11C.1 fuera del commit.

## 12.2 · Reintentos y doble alta

**Riesgo alto.** En el alta pública sin extra, dos lecturas previas pueden encontrar el ID libre. Si una inserción gana, la otra puede devolver 500 por unicidad (route de tienda, 189–200 y 576–580). La lectura previa ignora su error y sólo compara ID. El alta administrativa (route de admin/pedidos, 389–395 y 428–434) trata cualquier 23505 como éxito. El canje usa la RPC separada `club_pedido_carta`.

Probar en paralelo el mismo intento, el mismo ID con contenido distinto, un conflicto de otra restricción y una lectura fallida. Comparar datos estables, excluyendo hora, token e IDs efímeros de renglones. Verificar que sólo la repetición equivalente reciba el mismo comprobante. Comprobar recarga tras corte porque las claves de intento de Carta y Tienda viven en referencias de React. Verificar el caso de carta deshabilitada entre alta y reintento. Exigir una venta, un débito como máximo y una sola comanda.

### Resultado de la revisión 12.2 del 28/12

Muse incorporó relectura tras 23505, comparación del pedido, bloqueo inmediato de doble clic y conservación del intento por pestaña. Astra añadió siete pruebas. En la primera ronda tres casos fallaron antes de corregirlos. Dos POST concurrentes de caja seguidos de una repetición generaban tres avisos. El POS admitía datos distintos bajo el mismo ID. La RPC de extras podía marcar una repetición como exitosa sin verificar el detalle de la fila ganadora.

- Las pruebas lanzan dos POST con una barrera que asegura ambas lecturas antes del primer insert. La base y los débitos son simulados. Se verifican una alta efectiva, un débito por canje y un aviso de caja. La migración 037 permite devolver `repetido: true` sin error SQL. En ese caso también se recupera y contrasta el comprobante guardado.
- POS compara notas, destino, desglose de pago, tipo de turno y precios por renglón. Admite el teléfono predeterminado «Sin especificar». Reutiliza el ID al reintentar el mismo formulario abierto. Si ya se registró, sincroniza el listado sin volver a despachar el alta ni tocar la campana.
- Tienda y Carta conservan la aceptación tras varias recargas con la misma firma. El intento se guarda en sessionStorage sin PIN ni datos personales en claro. La huella sirve para identificar un intento, nunca para autenticar. Carta ofrece recuperar un intento con el local cerrado. Si el local reabre durante esa solicitud, el modo de sólo recuperación sigue sin insertar.
- Una compra normal conserva las cinco lecturas y una escritura del caso simulado. Caja solicita más columnas en la consulta previa. Una colisión o una RPC repetida requieren relectura y el POS revalida su listado tras recuperar un alta. No se añadió polling ni SQL.

Verificación local de 17/17 pruebas en 12.2, 19/19 en 12.1 y 586/586 en el árbol compartido. Tipos, ESLint sin errores y build correctos. El CI incluye la nueva suite.

**Pendiente en campo.** Cortar la conexión tras guardar, reintentar dos veces con la misma compra y verificar pantalla, panel, saldo y una única impresión física. Probar Carta cerrada y cambio de turno. La recuperación depende de conservar la misma firma, pestaña y almacenamiento. POS conserva el ID mientras sigue abierto el formulario. Un canje requiere sesión vigente. No se probaron PostgreSQL real, navegador ni impresora. Para revertir, desplegar juntos cliente y API del cierre 12.1. Mantener separado el trabajo de OSRM.

## 12.3 · Recepción en el local

**Revisión local del 28/12 sobre b4b0ad8.** Muse incorporó un aviso por alta pública efectiva, sin repetirlo en recuperaciones. Astra separó la espera del emisor de la respuesta al comprador. El envío comienza al guardar. Next.js mantiene la tarea con `after`. Si falla el registro de la tarea se espera el mismo intento. Si falla el envío, se conserva la venta.

El panel ya distingue la primera carga de una lista confirmada vacía. Al abrir no anuncia pedidos anteriores. El primer alta posterior a una respuesta vacía ya entra en las notificaciones. La campana usa Web Locks sobre el registro completo de localStorage. Sin candado o almacenamiento disponible pueden producirse duplicados. El registro conserva hasta 250 IDs por navegador.

Cada aviso público usa dos temas en una llamada HTTP. El contador de operaciones estima tres unidades por tema, seis por aviso. El consumo real depende de los receptores. La reserva puede requerir una RPC al renovar el bloque. El panel agrupa durante 250 ms y conserva el respaldo de 45 s con pedidos y 90 s vacío. Compartir la suscripción no implica compartir las consultas SWR entre pestañas.

12/12 pruebas específicas y 598/598 en el árbol compartido. Tipos, lint y build correctos. Las pruebas usan simulaciones y verifican la configuración del receptor. Falta medir desde la confirmación hasta la recepción, sonido e impresión en un navegador real, con dos pestañas, reconexión y primera compra del turno. Verificar disparadores desplegados y permisos de audio. Para revertir, desplegar la versión de b4b0ad8. No hay migración.

## 12.4 · Cobros y cierre

**29/12/2026 · revisión local sobre 810ba3e.** Muse reprodujo faltantes y sobrantes en mixtos, confirmaciones inválidas y éxitos sobre pedidos inexistentes. Astra reprodujo carreras con cambios del total y errores de cierre que se informaban como éxito. De 24 pruebas iniciales de la revisión, 14 fallaban antes de corregir.

- Al crear, editar o cambiar medios, los mixtos deben sumar exactamente el total en pesos enteros. Para $10.000 se aceptan $4.000 + $6.000. Se rechazan faltantes, excedentes, negativos y fracciones. El POS envía cero al vaciar una parte del mixto. Los medios únicos limpian el desglose.
- Al editar o cambiar el medio, la escritura verifica la versión leída del estado, total, confirmación, método y desglose. Si otro operador cambió esos datos, refrescar antes de reintentar. La confirmación administrativa directa exige un booleano y una fila activa sin cancelar. Un fallo del aviso posterior no revierte el cobro.
- El cierre comprueba lecturas y guarda el resumen antes de archivar. Verifica el archivo de los IDs solicitados y la desactivación del turno. Con inicio conocido y pedidos, protege la desactivación contra un turno posterior. Las pruebas se archivan por fecha y marca de prueba sin facturar. Se evita el segundo POST de turno con pedidos y la cola offline del cierre. Ante un error de arqueo o cierre, conservar el formulario y revisar el estado antes de reintentar.
- Conciliación de la prueba con $14.000 en efectivo, $6.000 en transferencia y $1.500 de envío. El neto de $26.500 incluye un canje de $8.000 que suma un pedido y cero cobros. Los $5.000 cancelados se registran aparte. Sigue pendiente definir si el valor de canjes debe figurar en la facturación neta.
- Consumo sin nuevas rondas de lectura en los caminos de cobro revisados. Las consultas devuelven columnas e IDs adicionales. Egreso sin medir.
- Verificación local con 27/27 casos de cobros y cierre, 625/625 en la suite, tipos, ESLint sin errores y build. Las carreras y caídas se simularon. Pendiente comprobar el flujo en navegador y PostgreSQL de pruebas con dos operadores, especialmente la recuperación tras un cierre parcial.
- Límite operativo. Guardar resumen, archivar y desactivar siguen siendo operaciones separadas. Si falla el último paso, pueden existir pedidos archivados con turno abierto. Comprobar resumen, ventas activas y archivadas y turno antes de reintentar. Una venta nueva durante el cierre o ausente del listado puede quedar fuera de los IDs archivados. El punto 12.6 unificó el cierre vacío y añadió controles de ventas pendientes. Una garantía atómica requiere tratar estos casos en base de datos. No se reparan mixtos históricos.
- Reversión de código al comportamiento de 810ba3e mediante reversión exclusiva del commit 12.4. Sin migraciones. Los cobros y cierres persistidos requieren conciliación independiente.

## 12.5 · Catálogo y envío

**29/12/2026 · revisión local sobre a0fd97b.** Muse reprodujo 12 fallos en 20 pruebas contra la versión anterior. Astra reprodujo otros 10 fallos en 10 casos adicionales sobre la implementación de Muse. Se amplió la suite del punto a 36 casos. Pendiente verificación final de Muse.

- **Catálogo.** Se valida el importe, el estado y la cantidad acumulada por producto en el pedido, incluidos renglones separados. Si hay stock numérico se compara con el total solicitado. No se reserva ni descuenta stock. Las compras concurrentes aún pueden agotar las mismas unidades.
- **Carta.** El visor envía la clave de hoja, zona y opción. El servidor compara producto, nombre y recargo con la configuración activa. Se mantiene el subtotal parcial sólo para zonas sin vínculo publicadas, a precio pendiente ($0), sin tomar el precio OCR como tarifa. La prueba anterior que aceptaba $3.000 sólo por declarar origen Carta se sustituyó por rechazo y prueba de la zona válida. Clientes antiguos sin clave con variantes o platos sin vínculo deben recargar la página. Publicar cliente y servidor juntos.
- **Tienda.** Se comprueban IDs de adicionales, compatibilidad y nombres de comanda. La bebida sin cargo exige producto elegible y una selección válida. Se reconoce la Promo Flash virtual desde su configuración y se valida la elegibilidad del producto de catálogo. Permanece la regla 12.1 para el precio de promo con personalización antigua sin IDs. Los regalos y las notas de cocina no sustituyen a los adicionales cobrados.
- **Envío.** Se conserva la tarifa existente. En delivery se exige pin geográficamente válido y se guarda la distancia usada para cobrar, el máximo entre declarada y recta local–pin. Sin declarada se utiliza la recta por 1,25. Retiro cuesta cero. Cambiar el pin en la misma banda, la modalidad, clave de Carta o IDs de adicionales invalida la aceptación anterior. El token identifica el detalle recotizado y el servidor recalcula el precio en cada intento.
- **Límites.** El pin y la distancia vial siguen viniendo del navegador. El piso geométrico no verifica la ruta real, el domicilio ni la cobertura comercial. Una fila ausente puede seguir en el respaldo histórico de catálogo. Se debe revisar su vigencia antes de retirar esa compatibilidad. El servidor ignora las marcas públicas de prueba, pago confirmado y asignación de cadete. La recuperación idempotente de ventas existentes sigue antes de la cotización.
- **Consumo simulado.** Tienda con 1, 5 y 20 productos usa 5 lecturas sin adicionales y 6 con adicionales, más una escritura. Si faltan productos o adicionales se consulta el respaldo una sola vez para ambos. Carta reutiliza su configuración con caché de 60 s y puede requerir una lectura adicional en frío. Las pruebas sustituyen sesión, configuración de Carta, cálculo de puntos, geocodificación y avisos. No son mediciones de egreso ni del total de operaciones en producción.
- **Verificación.** 36/36 específicas y 661/661 en la suite local, tipos y ESLint sin errores, build correcto con 31 tablas y 87 páginas. Pruebas sintéticas sin pedidos reales ni nuevas consultas a producción. Falta el recorrido integrado desde carrito a cierre. Probar en navegador una variante, una zona parcial, una bebida, un extra y un cambio de pin.
- **Reversión.** Revertir únicamente el futuro commit de 12.5 sobre a0fd97b. No requiere migración. Preservar los pedidos registrados y los cambios separados de OSRM 11C.1.

## 12.6 · Validación integral de compra a cierre

**29/12/2026 · revisión local sobre 350c5be.** Muse integró el banco y Astra amplió los casos de cierre. La primera corrida ampliada falló en 6 de 20 pruebas. Se corrigió el flujo y se añadieron dos controles más.

### Alcance de las garantías

- **Código real ejecutado con datos sintéticos.** El banco arma solicitudes equivalentes al carrito, ejecuta rutas de venta, puntos, administración y cadete sobre estado compartido, verifica el comprobante y genera texto para WhatsApp. Comprueba la lectura del panel por GET, cocina, asignación, entrega, cobro, cancelación y cierre. El turno de cien ventas se carga secuencialmente. El flujo operativo completo se prueba en un caso separado. No se ejecuta la interfaz React ni se envían mensajes.
- **Fallos simulados.** Reintentos de compra, respuesta perdida, HTML, catálogo y pin modificados, almacenamiento bloqueado, caída del aviso, dos operadores, cancelación y entrega repetida. El cierre interrumpe ante fallos al leer turno, ventas o consumos y al guardar resumen, archivar o desactivar. Las comprobaciones de recarga usan almacenamiento simulado.
- **Requiere PostgreSQL.** El simulador modela el débito único por ID. No demuestra el comportamiento de la RPC, reintegros, trigger de puntos, aislamiento entre transacciones o stock concurrente. Una transacción debe verificar turno, ventas y cobros, guardar resumen, archivar y cerrar. También hay que coordinar las compras en curso que ya vieron el turno abierto.
- **Requiere navegador y dispositivos.** Probar evento y recuperación real de Realtime, campana y comanda en dos pestañas, audio, impresión y el circuito visual de compra, cobro y cierre.

### Cierre verificado

El cliente siempre solicita finalizar_turno, incluso si su panel está vacío. El servidor comprueba turno activo, tipo, instante de inicio y fecha comercial antes de escribir. Usa la caja inicial registrada. Un turno vacío sin consumos se desactiva sin resumen nuevo. Con consumos pagados se concilia incluso sin pedidos. Se consulta la ventana comercial de 05:00 a 05:00 de Argentina, con el fin excluido. El turno de prueba sólo archiva pruebas.

Un panel desactualizado recibe 409. El listado habitual muestra los 100 más recientes. Se permiten omisiones por debajo de esa ventana únicamente para pedidos entregados o cancelados, que también se archivan. Si una venta entra entre el resumen y el archivo, la comprobación final de pendientes deja el turno abierto. Refrescar el panel, revisar el resumen parcial y repetir el cierre con los pedidos pendientes. La prueba verifica que la nueva venta quede incluida una sola vez. Ante fallo de desactivación comprobar también el estado del turno y los archivados.

Persiste una ventana entre la última lectura y la desactivación, además de las ediciones de cobro durante el resumen. No hay atomicidad SQL. La consulta de consumos cubre la tabla dedicada, no recupera consumos históricos guardados únicamente en el respaldo de configuración. No se modificó la regla comercial de los canjes completos.

### Conciliación de la corrida

100 pedidos reales simulados más una prueba de POS excluida. 97 válidos, 49 envíos y 48 retiros. Tres cancelaciones por $19.500, incluido uno de los diez mixtos. Los dos pedidos con extras suman $13.500 cobrados por sus medios habituales y gastan 300 puntos en el modelo. Ese importe incluye un envío y no mide el valor de los premios. El canje completo por puntos se trata aparte.

| Concepto | Resultado verificado |
|---|---:|
| Efectivo con consumo pagado de $2.000 | $228.500 |
| Transferencias | $240.000 |
| Tarjeta | $189.000 |
| Envíos | $73.500 |
| Facturación neta | $584.000 |
| Caja inicial | $10.000 |
| Efectivo a rendir | $238.500 |

Se contrastan los importes del servidor con valores fijos derivados del guion y con la suma de las filas. Antes del cierre se contaron 519 lecturas lógicas, 112 escrituras, 2 RPC, 114 avisos y 5 recuperaciones. La simulación cuenta las RPC por separado de sus efectos internos. El cierre normal añade una lectura del turno y otra de hasta un ID pendiente frente a 12.4, una vez por cierre. Sin cambios al polling ni medición de egreso real.

Verificación local de Astra el 29/12/2026. Pasaron 22/22 pruebas de integración y 683/683 de la suite completa. TypeScript, ESLint de los archivos tocados y git diff --check sin errores. Build correcto, 31 tablas y 87 páginas.

Reversión mediante el futuro commit exclusivo de 12.6 sobre 350c5be. Sin migraciones. Revisar manualmente los cierres parciales antes de revertir. Mantener fuera los cambios de OSRM 11C.1.

## Evidencia y cierre

Línea de base local de la revisión inicial, 26 de 26 pruebas aprobadas.

```powershell
node --test tests/confirmacion-compra.test.mjs tests/aviso-pedidos.test.mjs tests/pedidos-reconciliacion.test.mjs tests/borrador-pedido.test.mjs tests/rendimiento-mapas-pedidos.test.mjs
```

Estas pruebas cubren componentes del flujo. La prueba integrada de extremo a extremo quedó en 12.6, sobre base simulada compartida y sin infraestructura real. Registrar por punto el caso reproducido, la corrección, la verificación independiente, los efectos en consumo, la reversión y el commit. Cerrar el bloque tras comprobar una compra completa desde el carrito hasta el cierre con fallos simulados.
