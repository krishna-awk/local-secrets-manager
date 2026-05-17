Option Explicit

Dim shell, fso, scriptsDir, repoRoot, cmd
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

scriptsDir = fso.GetParentFolderName(WScript.ScriptFullName)
repoRoot = fso.GetParentFolderName(scriptsDir)

cmd = "cmd.exe /c cd /d """ & repoRoot & """ && if not exist logs mkdir logs && node server.js >> ""logs\server.log"" 2>&1"
shell.Run cmd, 0, False
