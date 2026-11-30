' EveryInk launcher: opens the app with no console window.
' It shows EveryInk's start-up window (launcher\Splash.cs), which checks the app, shows the
' first-start setup progress itself (no console) and closes when EveryInk is on screen.
Option Explicit
Dim WshShell, FSO, AppDir, SrcDir, DataDir, IcoPath, PyExe, PywExe, Check, Ready, SplashExe

Set WshShell = CreateObject("WScript.Shell")
Set FSO = CreateObject("Scripting.FileSystemObject")
AppDir = FSO.GetParentFolderName(WScript.ScriptFullName)
SrcDir = AppDir & "\src"
IcoPath = SrcDir & "\everyink\ui\icon.ico"
WshShell.CurrentDirectory = AppDir

' Always load the app code from THIS folder
WshShell.Environment("Process")("PYTHONPATH") = SrcDir

' Per-user folder for settings and logs (same as the app: %LOCALAPPDATA%\EveryInk)
DataDir = WshShell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\EveryInk"
On Error Resume Next
If Not FSO.FolderExists(DataDir) Then FSO.CreateFolder DataDir
Err.Clear
On Error GoTo 0

SplashExe = PrepareSplash()
If SplashExe <> "" Then
    WshShell.Run """" & SplashExe & """", 1, False
    WScript.Quit 0
End If

' No start-up window (it could not be built): start the old way
PyExe = AppDir & "\.venv\Scripts\python.exe"
PywExe = AppDir & "\.venv\Scripts\pythonw.exe"
Ready = False
If FSO.FileExists(PyExe) And FSO.FileExists(PywExe) Then
    Check = """" & PyExe & """ -c ""import webview, uvicorn, starlette, pypdfium2, pillow_heif, segno, everyink"""
    Ready = (WshShell.Run(Check, 0, True) = 0)
End If

If Ready Then
    WshShell.Run """" & PywExe & """ -m everyink", 0, False
Else
    ' First start without the start-up window: show the setup progress in run.bat
    WshShell.Run "cmd /c """"" & AppDir & "\run.bat""""", 1, False
End If

' Builds launcher\EveryInkLauncher.exe from launcher\Splash.cs with the C# compiler that comes with
' Windows (.NET Framework 4), the first time and whenever Splash.cs changes. Returns "" if there is none.
Function PrepareSplash()
    Dim LDir, Src, Exe, Tmp, BuildLog, Csc, Fw, FwCsc, NeedBuild, Cmd
    PrepareSplash = ""
    On Error Resume Next
    LDir = AppDir & "\launcher"
    Src = LDir & "\Splash.cs"
    Exe = LDir & "\EveryInkLauncher.exe"
    NeedBuild = False
    If FSO.FileExists(Src) Then
        If Not FSO.FileExists(Exe) Then
            NeedBuild = True
        ElseIf FSO.GetFile(Src).DateLastModified > FSO.GetFile(Exe).DateLastModified Then
            NeedBuild = True
        End If
    End If
    If NeedBuild Then
        Csc = ""
        For Each Fw In Array("Framework64", "Framework")
            FwCsc = WshShell.ExpandEnvironmentStrings("%WINDIR%") & "\Microsoft.NET\" & Fw & "\v4.0.30319\csc.exe"
            If Csc = "" And FSO.FileExists(FwCsc) Then Csc = FwCsc
        Next
        If Csc <> "" Then
            Tmp = LDir & "\EveryInkLauncher.new.exe"
            BuildLog = DataDir & "\launcher_build.log"
            If FSO.FileExists(Tmp) Then FSO.DeleteFile Tmp, True
            Cmd = """" & Csc & """ /nologo /target:winexe /optimize+ /platform:anycpu /codepage:65001 /warn:0" & _
                  " ""/out:" & Tmp & """ /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll"
            If FSO.FileExists(IcoPath) Then Cmd = Cmd & " ""/win32icon:" & IcoPath & """"
            Cmd = Cmd & " """ & Src & """"
            ' Built hidden; the compiler's messages go to %LOCALAPPDATA%\EveryInk\launcher_build.log
            WshShell.Run "cmd /c """ & Cmd & " > """ & BuildLog & """ 2>&1""", 0, True
            If FSO.FileExists(Tmp) Then
                If FSO.FileExists(Exe) Then FSO.DeleteFile Exe, True
                If Not FSO.FileExists(Exe) Then FSO.MoveFile Tmp, Exe
                If FSO.FileExists(Tmp) Then FSO.DeleteFile Tmp, True
            End If
        End If
    End If
    If FSO.FileExists(Exe) Then PrepareSplash = Exe
    Err.Clear
End Function
