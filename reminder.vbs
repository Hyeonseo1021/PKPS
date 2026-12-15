' Starts reminder.ps1 without a console window flashing (used by the PKPS Review Reminder task).
' "/force" shows the notification even when nothing is due.
Set shell = CreateObject("WScript.Shell")
folder = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
extra = ""
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "/force" Then extra = " -Force"
End If
shell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & folder & "\reminder.ps1""" & extra, 0, False
