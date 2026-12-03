; Incluído pelo electron-builder no instalador do Windows ("nsis.include").
;
; A Sintonia instala SEMPRE só para a pessoa (nunca "para todos os usuários").
; O modo "todos" precisa de administrador, e a atualização automática roda em
; silêncio: o Windows pedia permissão no meio do caminho e, se algo falhava
; depois do "Sim", ninguém via nada.
;
; Quem já tinha instalado para todos recebe a versão nova na própria conta, sem
; pedir administrador; o app então oferece remover a cópia antiga
; (electron/updater.cjs).

; Roda no .onInit, depois que o instalador procura instalações anteriores:
; esquece a "para todos", senão a atualização silenciosa pediria administrador.
!macro customInit
  StrCpy $hasPerMachineInstallation "0"
  !insertmacro setInstallModePerUser
!macroend

; Pula a tela "instalar para quem?".
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend
