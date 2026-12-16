@echo off
rem Arranca el bot con la ventana visible. Misma ruta que el acceso directo del escritorio.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Iniciar-Bot.ps1"
if errorlevel 1 pause
