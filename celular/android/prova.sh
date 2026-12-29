#!/usr/bin/env bash
# Prova no emulador: abre o app, entra num Timobot de teste ligado na máquina que monta, usa e fotografa.
#   prova.sh <apk> <porta> <pasta das fotos>
set -uo pipefail
apk=$1 porta=$2 fotos=$3
base="http://127.0.0.1:$porta"
email=prova@exemplo.test senha=senha-de-prova-123
campo_de_texto='class="android.widget.EditText"'
mkdir -p "$fotos"

foto() { adb exec-out screencap -p > "$fotos/$1.png"; }
tela() { adb shell uiautomator dump /sdcard/tela.xml >/dev/null 2>&1 && adb exec-out cat /sdcard/tela.xml; }
faltou() {
  echo "$1" >&2
  foto "erro-${etapa:-0}"
  tela | tr '>' '\n' | grep -o '\(text\|content-desc\|hint\)="[^"]\+"' | sort -u | head -60 >&2
  return 1
}
esperar() {
  for _ in $(seq 1 25); do
    if tela | grep -q "$1"; then return 0; fi
    sleep 2
  done
  faltou "Não apareceu na tela: $1"
}
# tocar <o que procurar> [qual deles, a partir de 1]
tocar() {
  local caixa="" x1 y1 x2 y2
  # A leitura da tela falha enquanto a página se arruma (o teclado fechando, por exemplo): tenta de novo.
  for _ in $(seq 1 8); do
    caixa=$(tela | tr '>' '\n' | grep "$1" | sed -n "${2:-1}p" | sed -n 's/.*bounds="\[\([0-9]*\),\([0-9]*\)\]\[\([0-9]*\),\([0-9]*\)\]".*/\1 \2 \3 \4/p')
    [ -n "$caixa" ] && break
    sleep 2
  done
  if [ -z "$caixa" ]; then faltou "Não achei na tela: $1"; return 1; fi
  read -r x1 y1 x2 y2 <<< "$caixa"
  adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2))
  sleep 2
}
escrever() { adb shell input text "$1"; sleep 1; }
tecla() { adb shell input keyevent "$1"; sleep 2; }
abrir() { adb shell am start -W -n app.timobot/.Principal >/dev/null; sleep 3; }

escolher_o_servidor() {
  esperar "Entrar no meu servidor" || return 1
  foto 1-primeira-tela
  tocar "$campo_de_texto" && escrever "http://localhost:$porta" && foto 2-endereco || return 1
  tecla 66
}

entrar_no_servidor() {
  # A tela de entrar é a do próprio Timobot, dentro do app.
  esperar "$campo_de_texto" || return 1
  sleep 3
  foto 3-entrar-no-timobot
  tocar "$campo_de_texto" 1 && escrever "$email" || return 1
  tecla 61
  escrever "$senha"
  tecla 66
  esperar 'text="Timo"' && sleep 3 && foto 4-depois-de-entrar
}

conversar() {
  # O texto de dentro do campo vazio não chega à leitura de tela: o campo é achado pelo tipo.
  tela | grep -q "$campo_de_texto" || tocar 'text="Timo"' || return 1
  tocar "$campo_de_texto" && escrever "Oi" && foto 5-escrevendo || return 1
  tocar '\(text\|content-desc\)="Enviar' || return 1
  esperar "Recebi sua mensagem" && sleep 2 && foto 6-resposta
}

na_lista() {
  local vista
  for _ in 1 2 3 4; do
    vista=$(tela)
    # A conversa escondida atrás da lista não pode aparecer para o leitor de tela.
    if grep -q 'Pessoa de Prova' <<< "$vista" && ! grep -q 'Voltar para a lista' <<< "$vista"; then return 0; fi
    tecla 4
  done
  return 1
}

fora_do_app() {
  for _ in $(seq 1 8); do
    if ! adb shell dumpsys activity activities | grep 'ResumedActivity.*app.timobot' >/dev/null; then return 0; fi
    sleep 1
  done
  return 1
}

# Voltar fecha o teclado, depois leva da conversa para a lista, e da lista sai do app sem derrubá-lo.
voltar() {
  na_lista || { faltou "Voltar não levou da conversa para a lista."; return 1; }
  foto 7-voltar
  tecla 4
  fora_do_app || { faltou "Voltar na lista não saiu do app."; return 1; }
  abrir
  esperar 'Pessoa de Prova'
}

ligar_avisos() {
  adb shell pm grant app.timobot android.permission.POST_NOTIFICATIONS
  na_lista
  tocar '\(text\|content-desc\)="[^"]*Pessoa de Prova' && tocar 'text="Configurações' && tocar 'text="Avisos' && foto 8-avisos || return 1
  tocar 'text="Ligar ou desligar neste aparelho' && foto 9-ligar-avisos && tocar 'text="\(Ligar\|LIGAR\)"' || return 1
  sleep 4
}

mandar_por_fora() {
  local galeta espaco bot
  galeta=$(mktemp)
  curl -sf -c "$galeta" -X POST "$base/api/entrar" -H 'Content-Type: application/json' -d "{\"email\":\"$email\",\"senha\":\"$senha\"}" > /dev/null || return 1
  espaco=$(curl -sf -b "$galeta" "$base/api/espacos" | python3 -c 'import json,sys; print(json.load(sys.stdin)[0]["id"])') || return 1
  bot=$(curl -sf -b "$galeta" "$base/e/$espaco/api/estado" | python3 -c 'import json,sys; print(json.load(sys.stdin)["bots"][0]["id"])') || return 1
  curl -sf -b "$galeta" -X POST "$base/e/$espaco/api/bots/$bot/conversas" -H 'Content-Type: application/json' -d "{\"texto\":\"$1\"}" > /dev/null || return 1
  rm -f "$galeta"
}

receber_aviso() {
  local chegou="" avisos=""
  tecla 3
  mandar_por_fora "Resumo da semana" || { echo "A mensagem por fora não foi aceita." >&2; return 1; }
  # Com "Mostrar o texto" desligado, que é o padrão, o aviso traz só o nome de quem falou.
  for _ in $(seq 1 30); do
    avisos=$(adb shell dumpsys notification --noredact)
    grep -q "android.title=String (Timo)" <<< "$avisos" && chegou=1 && break
    sleep 2
  done
  adb shell cmd statusbar expand-notifications
  sleep 2
  foto 10-aviso
  [ -n "$chegou" ] || { faltou "O aviso não chegou ao aparelho."; return 1; }
  if grep -q "Recebi sua mensagem" <<< "$avisos"; then faltou "O aviso mostrou o texto com a opção desligada."; return 1; fi
  tocar 'text="Timo"' && sleep 4 && foto 11-aviso-aberto && esperar "Resumo da semana"
}

abrir_convite() {
  adb shell am start -W -a android.intent.action.VIEW -d "'timobot://entrar?servidor=https%3A%2F%2Fbots.empresa.com.br'" >/dev/null
  esperar "Confira se este é o endereço" && foto 12-link-de-convite && tecla 4
}

no_escuro() {
  adb shell cmd uimode night yes
  sleep 3
  abrir
  foto 13-escuro
}

adb reverse "tcp:$porta" "tcp:$porta" >/dev/null
adb install -r "$apk" || exit 1
# Aparelho recém-ligado ainda está na configuração inicial, sem tela de início: "voltar" não teria para onde sair.
adb shell settings put global device_provisioned 1
adb shell settings put secure user_setup_complete 1
for _ in $(seq 1 30); do
  tecla 3
  if adb shell dumpsys activity activities | grep 'ResumedActivity' | grep -i 'launcher' >/dev/null; then break; fi
done
adb logcat -c
abrir

# Uma etapa que falha não esconde as outras: o app é aberto de novo e a prova segue.
erradas=()
for etapa in escolher_o_servidor entrar_no_servidor conversar voltar ligar_avisos receber_aviso abrir_convite no_escuro; do
  echo "== $etapa"
  if "$etapa"; then echo "certo"; else erradas+=("$etapa"); adb shell cmd statusbar collapse; abrir; fi
done

if adb logcat -d -s AndroidRuntime:E | grep -q "app.timobot"; then
  adb logcat -d -s AndroidRuntime:E >&2
  echo "O app caiu durante a prova." >&2
  exit 1
fi
if [ ${#erradas[@]} -gt 0 ]; then
  adb logcat -d | grep -i "timobot\|chromium\|webview" | tail -80 >&2
  echo "Não passou: ${erradas[*]}" >&2
  exit 1
fi
