; Only Shelfworn's own library files are removed, and no folder link is followed.
!define SHELFWORN_FORGET_SCRIPT "${__FILEDIR__}\forget.ps1"
LangString forgetAll 1033 "Also delete what Shelfworn knows of your discs, comics and books?$\r$\n$\r$\nYour music, comics, books and other files stay as they are."
LangString forgetAll 3082 "¿Borrar también lo que Shelfworn sabe de tus discos, tus cómics y tus libros?$\r$\n$\r$\nTu música, tus cómics, tus libros y tus otros archivos quedan como están."

!macro forgetShelfData Root
  InitPluginsDir
  File /oname=$PLUGINSDIR\shelfworn-forget.ps1 "${SHELFWORN_FORGET_SCRIPT}"
  Push $0
  Push $1
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\shelfworn-forget.ps1" -Root "${Root}"'
  Pop $0
  Pop $1
  Pop $1
  Pop $0
!macroend

!macro customUnInstall
  ClearErrors
  ${GetParameters} $R0
  ${GetOptions} $R0 "/S" $R1
  ${if} ${Errors}
  ${andIfNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$(forgetAll)" IDNO keep
      !insertmacro forgetShelfData "$LOCALAPPDATA\Shelfworn"
    keep:
  ${endIf}
!macroend
