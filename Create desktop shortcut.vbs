' Puts an "EveryInk" shortcut with the EveryInk icon on your Desktop.
' It opens EveryInk's start-up window (launcher\EveryInkLauncher.exe, which EveryInk.vbs builds on its first
' run), so Windows shows EveryInk's icon. Before that exists it falls back to EveryInk.vbs.
Set WshShell = CreateObject("WScript.Shell")
Set FSO = CreateObject("Scripting.FileSystemObject")
AppDir = FSO.GetParentFolderName(WScript.ScriptFullName)
Launcher = AppDir & "\launcher\EveryInkLauncher.exe"
Set Shortcut = WshShell.CreateShortcut(WshShell.SpecialFolders("Desktop") & "\EveryInk.lnk")
If FSO.FileExists(Launcher) Then
    Shortcut.TargetPath = Launcher
    Shortcut.Arguments = ""
Else
    Shortcut.TargetPath = WshShell.ExpandEnvironmentStrings("%WINDIR%") & "\System32\wscript.exe"
    Shortcut.Arguments = """" & AppDir & "\EveryInk.vbs"""
End If
Shortcut.WorkingDirectory = AppDir
Shortcut.IconLocation = AppDir & "\src\everyink\ui\icon.ico,0"
Shortcut.Description = "EveryInk"
Shortcut.Save
MsgBox "EveryInk shortcut added to your Desktop.", 64, "EveryInk"
