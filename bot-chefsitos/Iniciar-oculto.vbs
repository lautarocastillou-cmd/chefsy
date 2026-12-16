' Arranca el bot de Chefsitos sin ventana. Lo usa el acceso directo de Inicio.
Dim sh, fso, base, script
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
base = fso.GetParentFolderName(WScript.ScriptFullName)
script = base & "\Iniciar-Bot.ps1"
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -File """ & script & """ -Oculto", 0, False
