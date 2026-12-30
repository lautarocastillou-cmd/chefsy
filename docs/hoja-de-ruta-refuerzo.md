# Chefsy · Refuerzo del sistema

Inicio el 26/12/2026 sobre `main@6788b9f`. **En curso, bloque 13.** 12.1 ya está en main (`ef7d2ee`, `a03bd07`). 12.2 quedó en main (b4b0ad8). 12.3 quedó en main (810ba3e). 12.4 quedó en main (a0fd97b). 12.5 quedó en main (350c5be). 12.6 quedó en main (cf258c9). 13A quedó en main (c2f9b32). El 29/12 Muse implementó 13B.1, medición y optimización conservadora de la recepción GPS, en el working tree sin commit. Ver [diagnóstico 13A](operaciones/auditoria-13-consumo.md) y [recepción GPS 13B.1](operaciones/auditoria-13b-gps.md). Astra revisó 13B.1 el 30/12 y retiró la caché de intervalo de 120 s por riesgo de demorar asignaciones. Sigue 13B.2 con medición de invalidaciones de viajes.

El respaldo OSRM propio (11C.1) sigue en pausa por decisión del propietario. Conservar sus cambios locales separados hasta que pida retomarlo. Ver [estado de OSRM](../infra/osrm/README.md). Mantener también apagados ETA experimental, perfil 0.80 y entrega automática.

## Cómo trabajamos

1. Astra revisa el flujo existente, documenta evidencia, riesgos y pruebas de aceptación.
2. Muse reproduce cada fallo con datos sintéticos e implementa una corrección acotada al punto asignado. Deja el diff para revisión.
3. Astra revisa ese diff de forma independiente, prueba casos límite y corrige regresiones.
4. Muse verifica tipos, lint, pruebas, build y diff. Selecciona archivos explícitos y, con autorización de publicación, registra commit y push. Preserva los cambios concurrentes.
5. Cerramos cada punto con evidencia, impacto en consumo, pasos de reversión, pendientes y siguiente punto. Distinguir pruebas locales, despliegue y verificación en turno.

Antes de cada tanda revisar rama, HEAD y cambios locales. Evitar tráfico productivo, datos privados en Git y envíos reales en pruebas. Medir lecturas, escrituras y mensajes por operación frente a la base. Documentar aparte cualquier necesidad de SQL, infraestructura o gasto antes de aplicarla.

## Orden y condición de cierre

| Bloque | Trabajo | Evidencia para cerrar |
| --- | --- | --- |
| [12 · Pedidos y ventas](operaciones/auditoria-12-pedidos.md) | Compra, cobro, recepción en el local y conciliación | Un intento registra una sola venta. Importes y estados coinciden hasta el cierre, incluso ante reintentos. |
| 13 · Consumo Supabase | Revisar consultas frecuentes, volumen de respuestas, escrituras y Realtime por flujo | Comparación con Usage del ciclo real, proyección y prueba de degradación sin tormenta de reintentos. |
| 14 · Copias y recuperación | Inventario de datos, esquema, funciones y archivos necesarios | Restauración en entorno aislado, comprobación de pedidos y saldos, tiempos y pérdida máxima documentados. |
| 15 · Permisos | Revisar matriz de acciones por rol, cadete y dispositivo | Pruebas de permisos y revocación con cuentas de prueba y datos ficticios. |
| 16 · Rendimiento | Simular turnos largos, pestañas ocultas y reconexiones | Comparar memoria, tiempos de interacción, listeners y solicitudes antes y después. |
| 17 · WhatsApp | Seguir avisos, bot apagado, recuperación, reenvío y deduplicación | Reproducir caída y vuelta con transporte simulado, distinguir enviado, pendiente y fallido. |
| 18 · Operación sin conexión | Revisar cola, persistencia local y conciliación de cambios simultáneos | Cortar red, recargar y volver con dos terminales. Verificar integridad y conflictos visibles. |

Quedan pendientes 13B–13E y los bloques 14 a 18. Actualizar esta página al cambiar de bloque y mantener el detalle en la auditoría correspondiente.
