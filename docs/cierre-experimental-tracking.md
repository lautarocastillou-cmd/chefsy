# Cierre de la etapa experimental de tracking (Bloques 10A–10D)

Documento de cierre experimental. Ninguna de las piezas del Bloque 10 está activada en producción: el presentador de ETA y la tarjeta de seguimiento viven únicamente en el laboratorio `/maptest`. El perfil GPS `0.80`, la ETA pública, la entrega automática y los cambios de persistencia siguen desactivados.

## 10A — Presentador de ETA experimental

Módulo puro y determinista: `lib/presentador-eta.ts`. Pruebas: `tests/presentador-eta.test.mjs`.

Estados de cliente:

- `sin-informacion`
- `en-camino-confiable`
- `en-camino-sin-confianza`
- `proximo-al-destino`
- `llegando`
- `senal-atrasada`
- `senal-perdida`
- `cercania-confirmada`
- `entregado-administrativamente`

Reglas implementadas:

- Rangos de minutos enteros; nunca se muestran segundos.
- Histéresis de rango: 15 s para cambios normales y 30 s para saltos mayores a 2 minutos; histéresis de estado de 8 s para estados no urgentes.
- La ETA vencida deja de mostrarse de inmediato y no se conserva como vigente.
- Señal atrasada: «Actualizando ubicación…»; señal perdida: sin señal reciente, sin ETA.
- El aviso de llegada requiere al menos dos muestras en zona que sostengan 15 s dentro de 60 m. La cercanía confirmada por el detector se muestra con señal vigente y se retira al alejarse más de 150 m. El GPS nunca confirma la entrega.
- `entregado-administrativamente` sólo existe si la entrega administrativa fue informada explícitamente; el mensaje es «¡Pedido entregado!».
- El presentador no consulta servicios, no escribe, no hace polling ni conoce otros clientes, pedidos o coordenadas.

## 10B — Integración exclusiva en laboratorio

Componente compartido: `components/maptest/TarjetasSeguimientoCliente.tsx`.
Secuencia histórica: `lib/presentador-secuencia.ts`.
Pruebas: `tests/presentador-secuencia.test.mjs`.

Integrado en:

- `/maptest?modo=llegada` (`components/maptest/EscenarioLlegadaEta.tsx`): tarjeta cliente actualizada por DOM sin renders React por cuadro, comparando:
  - estimador actual;
  - política combinada causal (mala señal, detención prolongada u otro pedido activo del mismo cadete);
  - presentación conservadora, que exige confianza alta.
- `/maptest?modo=historial` (`components/maptest/ReproductorHistorial.tsx`): vista previa al cliente sobre el recorrido seleccionado y el dataset v2 privado importado localmente. Sin destino verificable mantiene ETA N/D.

Las métricas técnicas del laboratorio siguen separadas de la presentación al cliente. No se agregó ninguna extracción, dependencia ni llamada de red.

## 10C — Estabilidad y experiencia

Módulo: `lib/estabilidad-presentador.ts`.
CLI offline: `node scripts/evaluar-presentador-eta.mjs "--archivo=<dataset-v2-privado.json>" [--json]`.
Pruebas: `tests/estabilidad-presentador.test.mjs` y `tests/evaluar-presentador-eta.test.mjs`.

Se miden: cambios de ETA/minuto, cambios de estado/minuto, incrementos bruscos mayores a 2 minutos, tiempo con ETA visible, tiempo con ETA vencida, transiciones incorrectas de llegada, falsas confirmaciones de entrega y recuperación tras pérdida de señal. Se probaron cadencias de 2,5/5/8/15/45 s, pérdida de señal, detención prolongada, cambio de destino, pedidos simultáneos y salto por pestaña oculta.

Resultados sobre el dataset real local (18 recorridos evaluables, 165,1 min de línea de tiempo):

| Variante | Cambios ETA/min | Cambios estado/min | Bruscos >2 min | ETA visible | Vencida visible | Llegada sin respaldo | Falsa entrega | Pérdidas / recup. | Recup. mediana |
|---|---|---|---|---|---|---|---|---|---|
| Actual | 0,56 | 0,88 | 1 | 64,5 % | 0 s | 1 | 0 | 15 / 15 | 9,3 s |
| Combinada | 0,35 | 0,85 | 0 | 37,3 % | 0 s | 0 | 0 | 15 / 15 | 9,3 s |
| Conservadora | 0,00 | 0,69 | 0 | 0,0 % | 0 s | 0 | 0 | 15 / 15 | 9,3 s |

La estimación interna estuvo vencida durante 13 min 26 s (8,14 %) en las tres variantes. El contador de exposición al cliente midió 0 s en los tres casos. Estas mediciones corresponden al reloj simulado, con paso de 1 s y eventos GPS. Una llegada sin respaldo indica falta de referencia compatible y requiere revisión.

En 49,9 min sintéticos se observaron cero incrementos bruscos, falsas entregas y avisos de llegada sin respaldo. La ETA fue visible el 63,0 % del tiempo en la variante actual, el 60,5 % en la combinada y el 52,7 % en la conservadora. Los cambios de ETA por minuto fueron 0,62, 0,58 y 0,48 respectivamente.

### Interpretación y límites

- La mejora de la política combinada en 9D.5 proviene, en parte, de ocultar predicciones difíciles; el estimador subyacente no cambió.
- Los rangos amplios logran más cobertura a costa de una amplitud P90 muy grande; no se recomiendan para el cliente en esta etapa.
- La variante conservadora no mostró ETA en el dataset real porque, sin ruta geométrica, la confianza del estimador no llega a «alta». Esto refuerza que la activación pública no está aprobada.
- La muestra real es chica (18 recorridos, 14 evaluables para ETA, 1 referencia de permanencia, 2 grupos anónimos y 0 observaciones en validación independiente).
- Falta prueba visual en navegador y teléfono real (iPhone y turno real), y la decisión de activación por funcionalidad.

## 10D — Preparación de cierre y activación reversible

### Decisión

El ETA no se activa en producción con la evidencia actual. El presentador queda disponible en laboratorio y como módulo puro para una futura integración controlada. El movimiento GPS, la torre, `/repartos` y la entrega administrativa permanecen intactos.

### Archivos productivos identificados (no modificados en este bloque)

| Archivo | Rol | Integración futura reversible |
|---|---|---|
| `components/cadeteria/MapaSeguimientoCadetePublico.tsx` | Mapa público del cadete; ya usa `crearReproductorGps` y recibe posiciones | Renderizar una única tarjeta cliente con `actualizarPresentadorEta` a partir de las posiciones ya recibidas, detrás de un flag; si el flag está apagado, conservar el texto actual |
| `app/ubicacion/[id]/page.tsx` | Página pública que monta el mapa | Pasar el flag de activación y el estado administrativo ya disponible; sin nuevas consultas |
| `lib/seguimiento-publico.ts` | Controlador de seguimiento: estado, cadencia, señal y detención | Fuente de estado/edad de señal para el presentador; no requiere nuevas suscripciones ni escrituras |
| `lib/trayecto-gps.ts` y `lib/trayecto-gps-base.ts` | Motor visual de movimiento del marcador | Mantener sin cambios; el presentador sólo consume estado, no reemplaza el marcador |
| `lib/entrada-gps.ts` y `lib/perfil-motor-gps.ts` | Selector centralizado del perfil GPS; `0.80` permanece desactivado | Sólo considerar el perfil calibrado tras validación de campo independiente y como decisión separada del ETA |
| `app/api/public/rastreo/route.ts` | Contrato HTTP de seguimiento público | Sin cambios en esta etapa; no agregar campos personales ni de otros pedidos |
| `app/(principal)/repartos/**`, Flutter y autenticación | Operación del cadete y acceso | Excluidos explícitamente de esta integración |

### Orden de activación reversible propuesto

1. **Estado actual:** laboratorio únicamente (`/maptest?modo=llegada` e historial); ETA público, perfil 0.80 y entrega automática apagados.
2. **Validación visual y de campo:** navegador real, iPhone y turno controlado, usando el dataset local y los escenarios; sin cambios productivos ni nuevas consultas.
3. **Si se aprueba el ETA:** integrar el presentador puro detrás de un flag en `MapaSeguimientoCadetePublico.tsx` / `app/ubicacion/[id]/page.tsx`, reutilizando el estado ya presente de `seguimiento-publico.ts`. El fallback debe ser el texto actual; apagar el flag revierte sin migración ni persistencia.
4. **Entrega:** siempre administrativa y responsabilidad del cadete. El presentador nunca confirma entrega por GPS ni habilita entrega automática.
5. **Perfil 0.80:** decisión posterior e independiente, sólo con validación de campo suficiente; no es requisito para cerrar esta etapa experimental.

### Restricciones del cierre

Sin nuevas consultas Supabase, SQL, migraciones, extracciones, presupuesto Realtime, OSRM, infraestructura ni dependencias. Sin cambios en `/repartos`, Flutter, autenticación ni tracking público. Sin datasets privados en Git. Los bancos 9A–9D permanecen como referencia sin recalibrar.
