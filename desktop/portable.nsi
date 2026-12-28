; The portable: one file. The first time it unpacks the program beside itself, in Shelfworn-data\app, and from then on
; it only opens it. electron-builder's own portable unpacks everything to %TEMP% each time it is opened: see docs/portable.md.
; It waits for nothing and is not there while the program runs, so that a newer one can be put in its place.
!include "common.nsh"
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

RequestExecutionLevel user
AutoCloseWindow true
Caption "${PRODUCT_NAME}"

!define MUI_PAGE_HEADER_TEXT "$(preparing)"
!define MUI_PAGE_HEADER_SUBTEXT "$(preparingWhy)"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro addLangs

LangString preparing 1033 "Getting Shelfworn ready"
LangString preparing 3082 "Preparando Shelfworn"
LangString preparingWhy 1033 "Only this once: next time it opens at once."
LangString preparingWhy 3082 "Solo esta vez: la próxima se abre enseguida."
LangString closed 1033 "Shelfworn cannot write in this folder:$\r$\n$EXEDIR$\r$\n$\r$\nIt keeps your settings and your library beside itself. Move it to a folder of yours, or to a USB drive that is not write-protected, and open it again."
LangString closed 3082 "Shelfworn no puede escribir en esta carpeta:$\r$\n$EXEDIR$\r$\n$\r$\nGuarda tus ajustes y tu biblioteca a su lado. Movelo a una carpeta tuya, o a una memoria USB sin protección contra escritura, y abrilo de nuevo."
LangString noRoom 1033 "Shelfworn could not unpack itself here:$\r$\n$EXEDIR$\r$\n$\r$\nIt needs about 500 MB free the first time."
LangString noRoom 3082 "Shelfworn no pudo desempaquetarse acá:$\r$\n$EXEDIR$\r$\n$\r$\nNecesita unos 500 MB libres la primera vez."

Var data
Var app

Function Open
  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("SHELFWORN_LAUNCHER", "$EXEPATH").r0'
  ${StdUtils.GetAllParameters} $R0 0
  SetOutPath $data
  Exec '"$app\${APP_EXECUTABLE_FILENAME}" $R0'
FunctionEnd

Function .onInit
  !insertmacro check64BitAndSetRegView
  StrCpy $data "$EXEDIR\Shelfworn-data"
  StrCpy $0 "${APP_64_HASH}" 12
  StrCpy $app "$data\app\${VERSION}-$0"

  ClearErrors
  CreateDirectory "$data\app"
  FileOpen $1 "$data\app\writing" w
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(closed)" /SD IDOK
    ; Only what is empty goes: whoever may make folders here and no files gets none left.
    RMDir "$data\app"
    RMDir "$data"
    SetErrorLevel 3
    Quit
  ${EndIf}
  FileClose $1
  Delete "$data\app\writing"

  ${If} ${FileExists} "$app\${APP_EXECUTABLE_FILENAME}"
    Call Open
    SetErrorLevel 0
    Quit
  ${EndIf}

  ; Opened twice while it unpacks: the first one goes on.
  System::Call 'kernel32::CreateMutex(p 0, i 0, t "ShelfwornPortable") p .r1 ?e'
  Pop $0
  ${If} $0 = 183
    SetErrorLevel 0
    Quit
  ${EndIf}
  ; The first one may have ended between one look and the other.
  ${If} ${FileExists} "$app\${APP_EXECUTABLE_FILENAME}"
    Call Open
    SetErrorLevel 0
    Quit
  ${EndIf}
FunctionEnd

Function Clear
  ; What was left half done, and the versions before this one. One that is open cannot be renamed, and stays.
  FindFirst $1 $2 "$data\app\*"
  ${DoWhile} $2 != ""
    ${If} $2 != "."
    ${AndIf} $2 != ".."
    ${AndIf} "$data\app\$2" != $app
      StrCpy $3 $2 "" -4
      ${If} $3 != ".old"
        ClearErrors
        Rename "$data\app\$2" "$data\app\$2.old"
        ${IfNot} ${Errors}
          RMDir /r "$data\app\$2.old"
        ${EndIf}
      ${Else}
        RMDir /r "$data\app\$2"
      ${EndIf}
    ${EndIf}
    FindNext $1 $2
  ${Loop}
  FindClose $1
FunctionEnd

Section
  Call Clear
  InitPluginsDir
  SetCompress off
  ; Always the same name: one that was closed by force leaves it there, and the next one writes over it and takes it away.
  File "/oname=$TEMP\Shelfworn-Portable.7z" "${APP_64}"
  SetCompress auto
  SetOutPath "$app.new"
  Nsis7z::Extract "$TEMP\Shelfworn-Portable.7z"
  Delete "$TEMP\Shelfworn-Portable.7z"
  ; Out of the folder that is to be renamed. Not to $EXEDIR: at the root of a drive that is "E:", which is wherever one already is on it.
  SetOutPath $PLUGINSDIR

  ; Whole or not at all: a full drive leaves less than there is to be.
  ${GetSize} "$app.new" "/S=0K" $1 $2 $3
  IntOp $1 $1 + 2
  ${If} $1 < ${APP_64_UNPACKED_SIZE}
    RMDir /r "$app.new"
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(noRoom)" /SD IDOK
    SetErrorLevel 4
    Quit
  ${EndIf}
  ; An antivirus can hold a new file for a moment.
  StrCpy $4 0
  ${Do}
    ClearErrors
    Rename "$app.new" "$app"
    ${IfNot} ${Errors}
      ${ExitDo}
    ${EndIf}
    IntOp $4 $4 + 1
    Sleep 500
  ${LoopUntil} $4 > 20
  ${IfNot} ${FileExists} "$app\${APP_EXECUTABLE_FILENAME}"
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(noRoom)" /SD IDOK
    SetErrorLevel 4
    Quit
  ${EndIf}
  Call Open
  ; After an update the one before was still closing when this began.
  Call Clear
SectionEnd
