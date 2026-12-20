# Despliegue y medición de la carta y el reparto

## Orden para el primer turno

1. Desplegar primero la web. Las APK actuales conservan el formato de respuesta. Este cambio no requiere SQL, cambios de RLS ni credenciales nuevas. No borrar los originales de Storage.
2. Abrir una ventana privada en la carta. En Red, revisar la primera imagen y luego desplazarse a otra. Las láminas públicas con nombre versionado deben usar el dominio de Chefsy y la ruta `/carta/hojas/`. Las imágenes externas o no versionadas mantienen su URL original. Al cambiar una lámina en el administrador se debe generar un nombre nuevo.
3. Copiar la URL exacta de una lámina y pedirla dos veces desde el mismo equipo. Verificar HTTP 200, tipo de imagen correcto y `x-vercel-cache: HIT` en la segunda respuesta. Usar GET sin cookies ni parámetros nuevos. Evitar la recarga forzada y el navegador con caché local para esta medición. Si sigue en MISS, revisar el despliegue y las cabeceras de la CDN antes de atribuir ahorros.

   ```powershell
   $hoja = Read-Host 'URL pública de la lámina de Chefsy'
   1..2 | ForEach-Object {
     $res = Invoke-WebRequest -UseBasicParsing -Uri $hoja
     $res.StatusCode
     $res.Headers['Content-Type']
     $res.Headers['x-vercel-cache']
   }
   ```

4. Probar una asignación, un cambio de estado y una entrega. Los pedidos comparten únicamente consultas simultáneas. Los pagos extras duran hasta 60 segundos por fecha y cadete. Un alta o una baja invalida la caché de la instancia que procesa la escritura. Otras instancias pueden mostrar el valor anterior hasta que expire. Comprobar también que se conserve el monto base.
5. En Configuración → Consumo, cargar los valores actuales de cada cuota desde Usage. La calculadora reserva el 20 % del saldo. El contador inferior cubre hasta 15 minutos de una instancia. Una nueva instancia empieza en cero. Los bytes publicados se basan en Content-Length y no permiten calcular el egreso facturado. Las respuestas de la CDN, otras instancias, el navegador y los WebSockets no pasan por ese contador.

## Actualización opcional de Flutter

El parche de esta entrega se preparó sobre la copia local de Flutter con sus cambios en curso. Revisar el estado de Git antes de aplicarlo. Si el chequeo falla, integrar los cambios sobre la versión nueva sin forzar el parche. Desde la raíz web en PowerShell se puede aplicar y validar así.

```powershell
$parche = (Resolve-Path './docs/parches/ahorro-cadetes.patch').Path
Push-Location '../flutter-chefsy-app'
try {
  git status --short
  git apply --check $parche
  if ($LASTEXITCODE -ne 0) { throw 'El parche requiere revisión.' }
  git apply $parche
  if ($LASTEXITCODE -ne 0) { throw 'No se aplicó el parche.' }
  dart analyze lib/screens/portal_screen.dart lib/services/api_service.dart lib/background_service.dart
  if ($LASTEXITCODE -ne 0) { throw 'Revisar el análisis antes de compilar.' }
  flutter build apk --release
} finally {
  Pop-Location
}
```

Probar primero en un teléfono. Con pedidos activos, el temporizador vuelve a consultar 3 segundos después de la respuesta. Sin pedidos activos espera 7 segundos con turno abierto y 20 con turno cerrado. Las señales de cambio pueden adelantar la consulta. En segundo plano se pausa el temporizador de pantalla y se conserva el servicio de avisos y GPS. Al volver hay una actualización inmediata. Verificar en particular la primera asignación después de estar sin pedidos, los avisos con pantalla bloqueada, la recuperación de conexión y el apagado remoto.

La vista de avisos pide solo los campos necesarios y excluye entregados. El portal usa ETag para evitar volver a enviar el cuerpo al teléfono si nada cambió. La validación sigue leyendo los pedidos en Supabase. No atribuir a los 304 una reducción equivalente del egreso de la base.

## Comparación

El 19 de diciembre de 2026 una muestra de una hora registró 332 respuestas HIT de láminas y 80,72 MB según sus cabeceras. Otra ventana cercana registró 2.507 lecturas de pagos extras con dos variantes. Son muestras de hora pico.

Después de una hora comparable, contrastar en Supabase los HIT de láminas por visita y las lecturas de extras por cadete activo. En Vercel medir transferencia, invocaciones y tiempo de respuesta de las láminas. Registrar por separado ambos egresos de Supabase antes y después de cada turno. Si el saldo proyectado no alcanza hasta el cierre, revisar Usage y las restricciones de la organización ese mismo día. Los cambios no descuentan los consumos anteriores.

Para revertir, restaurar el despliegue web anterior y comprobar que Storage conserva las láminas originales. La APK modificada acepta la respuesta completa anterior. Si falla la prueba de avisos, mantener la versión móvil actual hasta corregirla.
