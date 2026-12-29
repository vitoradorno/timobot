; Desinstalar pergunta pelos dados, e a resposta já marcada é "Não". Na atualização não pergunta.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Apagar também as conversas, memórias e arquivos do Timobot deste computador?$\r$\n$\r$\nPasta: $PROFILE\.timobot" /SD IDNO IDNO manter
      RMDir /r "$PROFILE\.timobot"
    manter:
  ${endIf}
!macroend
