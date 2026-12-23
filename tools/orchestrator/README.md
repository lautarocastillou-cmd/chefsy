# Chefsy · OpenCode y Codex

Desde PowerShell en la raíz de Chefsy, con Node 24 y las dependencias instaladas:

```powershell
npm run agents -- doctor
npm run agents -- probe
npm run agents
```

`doctor` revisa la versión de OpenCode, el catálogo y la sesión de Codex. No prueba inferencia. `probe` pide una respuesta mínima a OpenCode y, si responde, a Codex en un directorio temporal vacío. Puede consumir cuota. El tercer comando imprime el enlace del panel local. Abrilo completo y mantené la terminal abierta. El token cambia cada vez que arranca. No compartas la URL.

La alternativa por terminal es:

```powershell
npm run agents -- start "Agregá una prueba de regresión de la detección de movimiento sin GPS de velocidad"
npm run agents -- status
npm run agents -- status ID
npm run agents -- pause ID
npm run agents -- resume ID
npm run agents -- cancel ID
```

Usá otra terminal para controlar una ejecución. La pausa espera al final de la etapa en curso y necesita el proceso original vivo. Cancelar detiene el proceso activo y conserva el trabajo. Una tarea finalizada o interrumpida requiere inspección antes de iniciar otra. No hay reintentos automáticos después de cerrar la terminal.

## Cómo trabaja

- Parte de HEAD en un Git worktree de la carpeta temporal, rama agents/ID. El trabajo sin confirmar de main queda fuera. Si otro agente está implementando lo mismo, esperá su commit. El alias `tracking-5.1` utiliza tracking-5.1.md y no se inicia solo.
- Copia las dependencias locales por tarea, sin compartir una carpeta modificable. Reservá espacio libre. Las ramas y carpetas se conservan para revisión. Git worktrees no son una máquina virtual.
- El desarrollador usa OpenCode en modo pure, configuración XDG separada y permisos para leer, buscar y editar. El modelo predeterminado es opencode/deepseek-v4.1-flash-free. Cambialo en el panel o mediante CHEFSY_MODEL. La disponibilidad y las condiciones del proveedor pueden cambiar. Este perfil no hereda la autenticación del escritorio.
- El orquestador ejecuta TypeScript, ESLint sobre los cambios, tests de Node, verificación de esquema y Next build. No copia .env.local. Si una verificación requiere credenciales reales, prepará fixtures locales antes de usarlo. Los scripts y tests de proyecto ejecutan código con tu usuario. Usá solo repositorios y tareas de confianza, en un entorno aislado si el cambio es sensible.
- Las solicitudes reales envían contexto a los proveedores. No uses información personal ni secretos. Hay filtros preventivos, no una garantía de redacción. Codex usa su autenticación local en modo read-only y una sesión efímera. No hereda el chat de Astra. El contexto persistente está en context.md. Los informes, el diff y los logs locales quedan en .orchestrator/ID. No versionar esa carpeta.
- Económico admite dos llamadas de auditoría. Equilibrado y crítico agregan una planificación inicial. Para seleccionarlos usá `npm run agents -- start --mode=equilibrado "Tarea"` o elegí el modo en el panel. El crítico requiere aprobación manual. Se admiten hasta cinco turnos del desarrollador incluyendo reparaciones, y un máximo de 45 minutos activos con límites adicionales por proceso. No son topes de tokens ni de facturación. Un error idéntico repetido, una respuesta inválida o superar los límites detiene la tarea.
- Los P0 y P1 vuelven a OpenCode. P2 y P3 quedan en el informe. Se guarda un commit local del cambio validado y revisado. No se integra en main, no se ejecuta SQL productivo ni se despliega desde el coordinador.

## Revisar y publicar una rama

Reemplazá ID y HASH por los valores de status. Revisá la rama y sus posibles efectos en CI o despliegues de vista previa antes de publicarla.

```powershell
git show HASH
npm run agents -- approve ID HASH
npm run agents -- publish ID HASH
```

Solo el modo crítico usa approve. Publish es opcional y sube exclusivamente el commit aprobado a agents/ID en origin, sin force push. Tras integrar y verificar los cambios podés retirar el worktree limpio mediante `git worktree remove "RUTA_DEL_WORKTREE"`. No retires un worktree con correcciones pendientes. Los historiales locales no incluyen el contenido completo del repositorio.

## Prueba local sin proveedores

```powershell
node --test tools/orchestrator/flow.test.mjs
```

Usa Git real en un proyecto descartable y simula las respuestas de ambos modelos. También valida controles, corte por tiempo y autorización del panel.
