; The portable: one file. The first time it unpacks the program beside itself, in Shelfworn-data\app, and from then on
; it only opens it. electron-builder's own portable unpacks everything to %TEMP% each time it is opened: see docs/building.md.
; Something is on the screen from the start until the window of the program is: on a USB stick that is long. Then it goes,
; so that a newer one can be put in its place.
!include "common.nsh"
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

RequestExecutionLevel user
AutoCloseWindow true
Caption "${PRODUCT_NAME}"

Var data
Var app
Var title
Var why
Var process
Var id
Var seen
Var previous
Var valid
Var expected
Var actual
Var stamp
Var savedStamp
Var checkFile
Var says

!define MUI_PAGE_HEADER_TEXT "$title"
!define MUI_PAGE_HEADER_SUBTEXT "$why"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro addLangs

LangString preparing 1033 "Getting Shelfworn ready"
LangString preparing 3082 "Preparando Shelfworn"
LangString preparing 1041 "Shelfworn を準備しています"
LangString preparingWhy 1033 "Only this once. On a slow USB stick it takes a few minutes."
LangString preparingWhy 3082 "Solo esta vez. En una memoria USB lenta tarda unos minutos."
LangString preparingWhy 1041 "最初の 1 回だけです。遅い USB メモリでは数分かかります。"
LangString opening 1033 "Opening Shelfworn"
LangString opening 3082 "Abriendo Shelfworn"
LangString opening 1041 "Shelfworn を開いています"
LangString openingWhy 1033 "On a slow USB stick it takes a little longer."
LangString openingWhy 3082 "En una memoria USB lenta tarda un poco más."
LangString openingWhy 1041 "遅い USB メモリでは少し時間がかかります。"
LangString closed 1033 "Shelfworn cannot write in this folder:$\r$\n$EXEDIR$\r$\n$\r$\nIt keeps your settings and your library beside itself. Move it to a folder of yours, or to a USB drive that is not write-protected, and open it again."
LangString closed 3082 "Shelfworn no puede escribir en esta carpeta:$\r$\n$EXEDIR$\r$\n$\r$\nGuarda tus ajustes y tu biblioteca a su lado. Muévelo a una carpeta tuya, o a una memoria USB sin protección contra escritura, y ábrelo de nuevo."
LangString closed 1041 "Shelfworn はこのフォルダーに書き込めません:$\r$\n$EXEDIR$\r$\n$\r$\n設定とライブラリは Shelfworn と同じ場所に保存されます。自分のフォルダーか、書き込み保護されていない USB メモリに移動して、もう一度開いてください。"
LangString noRoom 1033 "Shelfworn could not unpack itself here:$\r$\n$EXEDIR$\r$\n$\r$\nIt needs about 500 MB free the first time."
LangString noRoom 3082 "Shelfworn no pudo desempaquetarse aquí:$\r$\n$EXEDIR$\r$\n$\r$\nNecesita unos 500 MB libres la primera vez."
LangString noRoom 1041 "Shelfworn をここに展開できませんでした:$\r$\n$EXEDIR$\r$\n$\r$\n最初は約 500 MB の空き容量が必要です。"
LangString noStart 1033 "Shelfworn was unpacked, but Windows could not start it.$\r$\n$\r$\nAn antivirus or a rule of this PC may be blocking it."
LangString noStart 3082 "Shelfworn se desempaquetó, pero Windows no pudo iniciarlo.$\r$\n$\r$\nPuede que lo bloquee un antivirus o una norma de esta PC."
LangString noStart 1041 "Shelfworn を展開しましたが、Windows で起動できませんでした。$\r$\n$\r$\nウイルス対策ソフト、またはこの PC のセキュリティ設定がブロックしている可能性があります。"
LangString oldOpened 1033 "Shelfworn could not prepare the new version, so the previous version is opening.$\r$\n$\r$\nFree some space and open the portable again to retry."
LangString oldOpened 3082 "Shelfworn no pudo preparar la versión nueva, así que abre la versión anterior.$\r$\n$\r$\nLibera espacio y abre el portable de nuevo para reintentar."
LangString oldOpened 1041 "Shelfworn の新しいバージョンを準備できなかったため、前のバージョンを開きます。$\r$\n$\r$\n空き容量を増やしてから、もう一度開いてください。"

Function Open
  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("SHELFWORN_LAUNCHER", "$EXEPATH").r0'
  ; Any drive but a disk of the PC, which is 3: a USB stick is 2, and a network 4. Said empty too: an update hands down what was said before.
  ${GetRoot} "$EXEDIR" $1
  System::Call 'kernel32::GetDriveType(t "$1\") i .r2'
  StrCpy $3 "1"
  ${If} $2 = 3
    StrCpy $3 ""
  ${EndIf}
  System::Call 'kernel32::SetEnvironmentVariable(t "SHELFWORN_SLOW", t r3)'
  ${StdUtils.GetAllParameters} $R0 0
  SetOutPath $data
  StrCpy $R1 '"$app\${APP_EXECUTABLE_FILENAME}" $R0'
  ; Not Exec, which does not say which process it is.
  System::Call '*(i 68, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0, i 0) p .r1'
  System::Call '*(p 0, p 0, i 0, i 0) p .r2'
  System::Call 'kernel32::CreateProcess(p 0, t R1, p 0, p 0, i 0, i 0, p 0, p 0, p r1, p r2) i .r3'
  StrCpy $process 0
  ${If} $3 <> 0
    System::Call '*$2(p .r3, p .r4, i .r5)'
    System::Call 'kernel32::CloseHandle(p r4)'
    System::Call 'user32::AllowSetForegroundWindow(i r5)'
    StrCpy $process $3
    StrCpy $id $5
  ${EndIf}
  System::Free $1
  System::Free $2
FunctionEnd

; Until its window is there, or it ended, as it does when another one was open. $R2: the most to wait, in tenths of a second.
Function Wait
  StrCpy $seen 0
  ${If} $process = 0
    StrCpy $seen 1
  ${EndIf}
  ${DoUntil} $seen = 1
    System::Call 'kernel32::WaitForSingleObject(p $process, i 100) i .r1'
    ${If} $1 = 0
      StrCpy $seen 1
    ${EndIf}
    StrCpy $2 0
    ${Do}
      FindWindow $2 "Chrome_WidgetWin_1" "" 0 $2
      ${If} $2 = 0
        ${ExitDo}
      ${EndIf}
      System::Call 'user32::GetWindowThreadProcessId(p r2, *i .r3)'
      System::Call 'user32::IsWindowVisible(p r2) i .r4'
      ${If} $3 = $id
      ${AndIf} $4 <> 0
        StrCpy $seen 1
      ${EndIf}
    ${Loop}
    IntOp $R2 $R2 - 1
    ${If} $R2 <= 0
      ${ExitDo}
    ${EndIf}
  ${Loop}
FunctionEnd

; Size and last-write time are enough to avoid a full read on an ordinary start.
Function FileStamp
  StrCpy $stamp ""
  System::Alloc 36
  Pop $1
  System::Call 'kernel32::GetFileAttributesEx(t "$checkFile", i 0, p r1) i .r2'
  ${If} $2 != 0
    System::Call '*$1(i .r2, i .r3, i .r4, i .r5, i .r6, i .r7, i .r8, i .r9, i .rR0)'
    StrCpy $stamp "$7:$8:$9:$R0"
  ${EndIf}
  System::Free $1
FunctionEnd

; A changed or missing stamp requires the full digest; an unchanged file opens without reading it whole.
Function CheckApp
  StrCpy $valid 0
  StrCpy $checkFile "$app\${APP_EXECUTABLE_FILENAME}"
  Call FileStamp
  ${If} $stamp == ""
    Return
  ${EndIf}
  ClearErrors
  StrCpy $savedStamp ""
  FileOpen $0 "$app\.executable-stat" r
  ${IfNot} ${Errors}
    FileRead $0 $savedStamp
    FileClose $0
    ${If} $stamp == $savedStamp
      StrCpy $valid 1
      Return
    ${EndIf}
  ${EndIf}
  ClearErrors
  FileOpen $0 "$app\.executable-sha256" r
  ${IfNot} ${Errors}
    FileRead $0 $expected
    FileClose $0
    ${StdUtils.HashFile} $actual "SHA2-256" "$app\${APP_EXECUTABLE_FILENAME}"
    StrLen $0 $actual
    ${If} $0 = 64
    ${AndIf} $actual == $expected
      StrCpy $valid 1
      ClearErrors
      FileOpen $0 "$app\.executable-stat" w
      ${IfNot} ${Errors}
        FileWrite $0 $stamp
        FileClose $0
      ${EndIf}
    ${EndIf}
  ${EndIf}
FunctionEnd

Function .onInit
  !insertmacro check64BitAndSetRegView
  StrCpy $data "$EXEDIR\Shelfworn-data"
  StrCpy $0 "${APP_64_HASH}" 12
  StrCpy $app "$data\app\${VERSION}-$0"

  ; Later on, a file that is there is only opened to be written: on a USB stick a new one takes seconds each time.
  StrCpy $2 "$data\drive.json"
  ${IfNot} ${FileExists} $2
    StrCpy $2 "$data\app\writing"
  ${EndIf}
  ClearErrors
  CreateDirectory "$data\app"
  FileOpen $1 $2 a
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

  StrCpy $process ""
  StrCpy $says "$(noRoom)"
  StrCpy $title "$(opening)"
  StrCpy $why "$(openingWhy)"
  Call CheckApp
  ${If} $valid = 1
    Call Open
    ${If} $process = 0
      Goto prepare
    ${EndIf}
    SetErrorLevel 0
    ${If} ${Silent}
      Quit
    ${EndIf}
    ; From a quick disk it is there before this shows anything.
    StrCpy $R2 15
    Call Wait
    ${If} $seen = 1
      Quit
    ${EndIf}
    Return
  ${EndIf}
  prepare:
  StrCpy $title "$(preparing)"
  StrCpy $why "$(preparingWhy)"

  ; Opened twice while it unpacks: the first one goes on.
  System::Call 'kernel32::CreateMutex(p 0, i 0, t "ShelfwornPortable") p .r1 ?e'
  Pop $0
  ${If} $0 = 183
    SetErrorLevel 0
    Quit
  ${EndIf}
  ; The first one may have ended between one look and the other.
  ; A cut between moving the old copy and placing the new one is repaired here.
  ${IfNot} ${FileExists} "$app\*.*"
  ${AndIf} ${FileExists} "$app.bad\*.*"
    Rename "$app.bad" "$app"
  ${EndIf}
  Call CheckApp
  ${If} $valid = 1
    Call Open
    ${If} $process != 0
      SetErrorLevel 0
      Quit
    ${EndIf}
    ; Whole, and Windows would not start it: the section unpacks it again.
    StrCpy $process ""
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

; What was there before stays until the replacement is whole and has started.
Function UnpackFailed
  RMDir /r "$app.new"
  StrCpy $previous ""
  FindFirst $1 $2 "$data\app\*"
  ${DoWhile} $2 != ""
    StrCpy $3 $2 "" -4
    ${If} $2 != "."
    ${AndIf} $2 != ".."
    ${AndIf} $3 != ".new"
    ${AndIf} $3 != ".old"
    ${AndIf} $3 != ".bad"
    ${AndIf} "$data\app\$2" != $app
    ${AndIf} ${FileExists} "$data\app\$2\${APP_EXECUTABLE_FILENAME}"
      StrCpy $previous "$data\app\$2"
    ${EndIf}
    FindNext $1 $2
  ${Loop}
  FindClose $1
  ${If} $previous != ""
    StrCpy $app $previous
    Call Open
    ${If} $process != 0
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(oldOpened)" /SD IDOK
      SetErrorLevel 0
      Call Show
      Quit
    ${EndIf}
  ${EndIf}
  MessageBox MB_OK|MB_ICONEXCLAMATION "$says" /SD IDOK
  SetErrorLevel 4
  Quit
FunctionEnd

; The bar goes round, because how long it takes is not known, until the program is on the screen.
Function Show
  ${IfNot} ${Silent}
    FindWindow $1 "#32770" "" $HWNDPARENT
    GetDlgItem $1 $1 1004
    System::Call 'user32::GetWindowLong(p r1, i -16) i .r2'
    IntOp $2 $2 | 8
    System::Call 'user32::SetWindowLong(p r1, i -16, i r2)'
    SendMessage $1 0x40A 1 30
    StrCpy $R2 3000
    Call Wait
  ${EndIf}
FunctionEnd

Section
  SetDetailsPrint none
  ${If} $process != ""
    Call Show
    Return
  ${EndIf}
  ; A cut while unpacking leaves a partial folder. Never mix it with this attempt.
  ${If} ${FileExists} "$app.new\*.*"
    ClearErrors
    RMDir /r "$app.new"
    ${If} ${Errors}
      Call UnpackFailed
    ${EndIf}
  ${EndIf}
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
  ${OrIfNot} ${FileExists} "$app.new\${APP_EXECUTABLE_FILENAME}"
    Call UnpackFailed
  ${EndIf}
  ${StdUtils.HashFile} $actual "SHA2-256" "$app.new\${APP_EXECUTABLE_FILENAME}"
  StrLen $1 $actual
  ${If} $1 != 64
    Call UnpackFailed
  ${EndIf}
  ClearErrors
  FileOpen $1 "$app.new\.executable-sha256" w
  ${If} ${Errors}
    Call UnpackFailed
  ${EndIf}
  FileWrite $1 $actual
  FileClose $1
  ${If} ${Errors}
    Call UnpackFailed
  ${EndIf}
  StrCpy $checkFile "$app.new\${APP_EXECUTABLE_FILENAME}"
  Call FileStamp
  ${If} $stamp == ""
    Call UnpackFailed
  ${EndIf}
  ClearErrors
  FileOpen $1 "$app.new\.executable-stat" w
  ${If} ${Errors}
    Call UnpackFailed
  ${EndIf}
  FileWrite $1 $stamp
  FileClose $1
  ${If} ${Errors}
    Call UnpackFailed
  ${EndIf}
  ; Keep the previous copy until the replacement is ready to be placed.
  ${If} ${FileExists} "$app\*.*"
    ${If} ${FileExists} "$app.bad\*.*"
      ClearErrors
      RMDir /r "$app.bad"
      ${If} ${Errors}
        Call UnpackFailed
      ${EndIf}
    ${EndIf}
    ClearErrors
    Rename "$app" "$app.bad"
    ${If} ${Errors}
      Call UnpackFailed
    ${EndIf}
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
    Call UnpackFailed
  ${EndIf}
  Call Open
  ${If} $process = 0
    StrCpy $says "$(noStart)"
    Call UnpackFailed
  ${EndIf}
  Call Show
  ; After an update the one before was still closing when this began.
  Call Clear
SectionEnd
