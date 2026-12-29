#!/bin/sh
# Instala o Timobot na sua conta do Linux ou do Mac. Não usa sudo e não mexe no Node do sistema.
#
#   sh instalar.sh                                   baixa a última versão publicada
#   sh instalar.sh --pacote timobot-1.1.0.tgz        usa o arquivo na mão, sem internet
#
# Rodar de novo não estraga nada: com um pacote mais novo, atualiza (e volta sozinho se não der certo).
set -eu
umask 077

# De onde baixar, como dono/repositorio no GitHub. Quem publica a versão preenche esta linha; dá para trocar pela
# variável TIMOBOT_REPOSITORIO.
REPOSITORIO_PADRAO=""
REPOSITORIO="${TIMOBOT_REPOSITORIO:-$REPOSITORIO_PADRAO}"
# Ou uma pasta de um servidor seu, com timobot.tgz e timobot.tgz.sha256.
TIMOBOT_DOWNLOAD="${TIMOBOT_DOWNLOAD:-}"
CHAVE="${TIMOBOT_CHAVE:-}"

# Node oficial, baixado para dentro da pasta do Timobot quando o da máquina é antigo ou não existe.
NODE_VERSAO=22.24.0
NODE_LINUX_X64=041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463
NODE_LINUX_ARM64=c43161714546e5d65752727747aa2cec49248b03429bc26d406a8c1b097cee85
NODE_DARWIN_X64=c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741
NODE_DARWIN_ARM64=3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b

APP="${TIMOBOT_APP:-$HOME/.timobot-app}"

certo() { printf '  \342\234\223 %s\n' "$*"; }
passo() { printf '  \302\267 %s\n' "$*"; }
aviso() { printf '  ! %s\n' "$*"; }
nota() { printf '    %s\n' "$*"; }
parar() {
  printf '  \342\234\227 %s\n' "$1" >&2
  shift
  for linha in "$@"; do printf '    %s\n' "$linha" >&2; done
  exit 1
}

# O GitHub de um repositório particular só responde com chave. Vale a do gh, se a pessoa já entrou; senão, ela cola uma.
# A chave fica só na memória: não vai para arquivo nenhum nem aparece na tela.
pegar_da_publicacao() {
  TIMOBOT_REPO="$REPOSITORIO" TIMOBOT_CHAVE="$CHAVE" TIMOBOT_SAIDA="$TRABALHO" "$NODE" --input-type=module - <<'FIM'
import { writeFileSync } from "node:fs";
const { TIMOBOT_REPO: repo, TIMOBOT_CHAVE: chave, TIMOBOT_SAIDA: saida } = process.env;
const api = (process.env.TIMOBOT_GITHUB_API || "https://api.github.com").replace(/\/+$/, "");
async function pedir(url, aceita) {
  const cabecalho = { "User-Agent": "timobot", Accept: aceita };
  if (chave && url.startsWith(`${api}/`)) cabecalho.Authorization = `Bearer ${chave}`;
  const resposta = await fetch(url, { headers: cabecalho, signal: AbortSignal.timeout(600_000) });
  if ([401, 403, 404].includes(resposta.status)) process.exit(3);
  if (!resposta.ok) process.exit(1);
  return resposta;
}
try {
  const versao = await (await pedir(`${api}/repos/${repo}/releases/latest`, "application/vnd.github+json")).json();
  const pacote = versao.assets.find((a) => /^timobot-[\w.-]+\.tgz$/.test(a.name));
  const soma = pacote && versao.assets.find((a) => a.name === `${pacote.name}.sha256`);
  if (!soma) process.exit(4);
  for (const [item, nome] of [[pacote, "timobot.tgz"], [soma, "timobot.tgz.sha256"]]) {
    writeFileSync(`${saida}/${nome}`, Buffer.from(await (await pedir(item.url, "application/octet-stream")).arrayBuffer()));
  }
} catch {
  process.exit(1);
}
FIM
}

perguntar_chave() {
  [ "${TIMOBOT_SEM_PERGUNTAS:-}" != 1 ] && (: </dev/tty) 2>/dev/null || return 1
  printf '    Cole uma chave só de leitura do GitHub (não aparece na tela): ' >/dev/tty
  trap 'stty echo </dev/tty 2>/dev/null; exit 130' INT TERM
  stty -echo </dev/tty
  IFS= read -r CHAVE </dev/tty || CHAVE=""
  stty echo </dev/tty
  trap 'exit 130' INT TERM
  printf '\n' >/dev/tty
  [ -n "$CHAVE" ]
}

como_dar_a_chave() {
  parar "Não consegui ver as versões de $REPOSITORIO." \
    "Se o repositório é particular, falta a chave. Escolha um jeito:" \
    "1. Entre com o GitHub nesta máquina (gh auth login) e rode de novo." \
    "2. Crie em github.com/settings/personal-access-tokens uma chave só de leitura" \
    "   (Contents: read, só neste repositório) e rode: TIMOBOT_CHAVE=a-chave sh instalar.sh" \
    "Ou baixe o pacote pelo navegador e rode: sh instalar.sh --pacote timobot-<versão>.tgz"
}

baixar_da_publicacao() {
  [ -n "$CHAVE" ] || ! command -v gh >/dev/null 2>&1 || CHAVE=$(gh auth token 2>/dev/null || true)
  passo "Baixando a última versão"
  RESULTADO=0
  pegar_da_publicacao || RESULTADO=$?
  if [ "$RESULTADO" = 3 ] && [ -z "$CHAVE" ] && perguntar_chave; then
    RESULTADO=0
    pegar_da_publicacao || RESULTADO=$?
  fi
  case "$RESULTADO" in
    0) PACOTE="$TRABALHO/timobot.tgz" ;;
    3) como_dar_a_chave ;;
    4) parar "A última versão publicada ainda não tem o pacote." "Espere alguns minutos e rode de novo." ;;
    *) parar "Não consegui baixar o Timobot." "Confira a internet. Sem internet: sh instalar.sh --pacote timobot-<versão>.tgz" ;;
  esac
}

principal() {
PACOTE=""
PORTA=""
SOMA=""
while [ $# -gt 0 ]; do
  case "$1" in
    --pacote) PACOTE="${2:-}"; shift 2 ;;
    --porta) PORTA="${2:-}"; shift 2 ;;
    --sha256) SOMA="${2:-}"; shift 2 ;;
    -h | --help | --ajuda)
      echo "Use: sh instalar.sh [--pacote timobot-<versão>.tgz] [--porta 8466] [--sha256 <soma>]"
      exit 0
      ;;
    *) parar "Não conheço a opção $1." "Use: sh instalar.sh --pacote timobot-<versão>.tgz" ;;
  esac
done

printf '\nInstalar o Timobot\n\n'

[ "$(id -u)" != 0 ] || [ "${TIMOBOT_PERMITIR_ROOT:-}" = 1 ] || parar "Não rode como root." "Entre com a sua conta e rode de novo, sem sudo."

case "$(uname -s)" in
  Linux) SISTEMA=linux ;;
  Darwin) SISTEMA=darwin ;;
  *) parar "Este instalador é para Linux e Mac." "No Windows, instale dentro do WSL." ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) MAQUINA=x64 ;;
  aarch64 | arm64) MAQUINA=arm64 ;;
  *) parar "Processador sem suporte: $(uname -m)." "O Timobot roda em 64 bits (amd64 ou arm64)." ;;
esac

soma_de() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d ' ' -f 1
  else
    shasum -a 256 "$1" | cut -d ' ' -f 1
  fi
}

baixar() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --retry 2 -o "$2" "$1"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$2" "$1"
  else
    parar "Falta o curl ou o wget para baixar." "No Debian e no Ubuntu: sudo apt install curl"
  fi
}

# Sem arquivo apontado, vale o pacote mais novo que estiver na mesma pasta deste roteiro.
if [ -z "$PACOTE" ] && [ -f "$0" ]; then
  PACOTE=$(ls "$(dirname "$0")"/timobot-*.tgz 2>/dev/null | sort -V | tail -n 1)
fi
[ -n "$PACOTE" ] || [ -n "$REPOSITORIO" ] || [ -n "$TIMOBOT_DOWNLOAD" ] ||
  parar "Diga onde está o pacote." "sh instalar.sh --pacote timobot-<versão>.tgz"
for preciso in tar gzip; do
  command -v "$preciso" >/dev/null 2>&1 || parar "Falta o programa $preciso." "No Debian e no Ubuntu: sudo apt install $preciso"
done

mkdir -p "$APP"
chmod 700 "$APP"
TRABALHO=$(mktemp -d "$APP/.instalando-XXXXXX")
trap 'rm -rf "$TRABALHO"' EXIT
trap 'exit 130' INT TERM

# --- Espaço ---
LIVRE=$(df -Pk "$APP" | awk 'NR==2 {print $4}')
MINIMO_KB="${TIMOBOT_ESPACO_MINIMO_KB:-716800}"
[ "${LIVRE:-0}" -ge "$MINIMO_KB" ] || parar "Falta espaço no disco." "Livres: $((LIVRE / 1024)) MB. Preciso de $((MINIMO_KB / 1024)) MB."

# --- Node ---
serve() {
  [ -x "$1" ] && "$1" -e 'const [a, b] = process.versions.node.split(".").map(Number); if (a < 22 || (a === 22 && b < 13)) process.exit(1); require("node:sqlite")' >/dev/null 2>&1
}
NODE=""
for candidato in "${TIMOBOT_NODE:-}" "$(command -v node 2>/dev/null || true)" "$APP/node/bin/node"; do
  if [ -n "$candidato" ] && serve "$candidato"; then
    NODE="$candidato"
    break
  fi
done
if [ -z "$NODE" ]; then
  if [ "$SISTEMA" = linux ] && ldd --version 2>&1 | grep -qi musl; then
    parar "Esta distribuição precisa do Node 22.13 ou mais novo, instalado por você." "No Alpine: apk add nodejs"
  fi
  case "$SISTEMA-$MAQUINA" in
    linux-x64) ESPERADA=$NODE_LINUX_X64 ;;
    linux-arm64) ESPERADA=$NODE_LINUX_ARM64 ;;
    darwin-x64) ESPERADA=$NODE_DARWIN_X64 ;;
    *) ESPERADA=$NODE_DARWIN_ARM64 ;;
  esac
  NOME="node-v$NODE_VERSAO-$SISTEMA-$MAQUINA"
  passo "Baixando o Node $NODE_VERSAO (só para o Timobot)"
  baixar "${TIMOBOT_NODE_BASE:-https://nodejs.org/dist}/v$NODE_VERSAO/$NOME.tar.gz" "$TRABALHO/node.tar.gz" ||
    parar "Não consegui baixar o Node." "Instale o Node 22.13 ou mais novo (https://nodejs.org) e rode de novo."
  [ "$(soma_de "$TRABALHO/node.tar.gz")" = "$ESPERADA" ] || parar "O Node baixado não confere com o original." "Nada foi instalado. Tente de novo."
  tar -xzf "$TRABALHO/node.tar.gz" -C "$TRABALHO"
  rm -rf "$APP/node"
  mv "$TRABALHO/$NOME" "$APP/node"
  NODE="$APP/node/bin/node"
  serve "$NODE" || parar "O Node baixado não roda nesta máquina." "Sistemas muito antigos não têm suporte."
fi
certo "Node $("$NODE" -p 'process.versions.node')"

# --- O pacote ---
if [ -z "$PACOTE" ]; then
  if [ -n "$TIMOBOT_DOWNLOAD" ]; then
    passo "Baixando o Timobot"
    PACOTE="$TRABALHO/timobot.tgz"
    baixar "$TIMOBOT_DOWNLOAD/timobot.tgz" "$PACOTE" || parar "Não consegui baixar o pacote." "Confira a internet e tente de novo."
    baixar "$TIMOBOT_DOWNLOAD/timobot.tgz.sha256" "$PACOTE.sha256" || parar "Não consegui baixar a conferência do pacote."
  else
    baixar_da_publicacao
  fi
fi
[ -f "$PACOTE" ] || parar "Não achei o arquivo $PACOTE."
if [ -z "$SOMA" ] && [ -f "$PACOTE.sha256" ]; then
  SOMA=$(cut -d ' ' -f 1 <"$PACOTE.sha256")
  [ -n "$SOMA" ] || parar "O SHA-256 do pacote está vazio." "Baixe o arquivo .sha256 de novo."
fi
# Confira e abra a mesma cópia mesmo se a pasta de downloads mudar.
if [ "$PACOTE" != "$TRABALHO/timobot.tgz" ]; then
  cp "$PACOTE" "$TRABALHO/timobot.tgz" || parar "Não consegui copiar o pacote." "Confira o espaço em disco."
  PACOTE="$TRABALHO/timobot.tgz"
fi
if [ -n "$SOMA" ]; then
  [ "$(soma_de "$PACOTE")" = "$SOMA" ] || parar "O SHA-256 do pacote não confere." "Baixe o pacote e o arquivo .sha256 de novo."
  certo "Pacote conferido"
else
  aviso "Sem o arquivo .sha256 ao lado, confiro só o conteúdo do pacote."
fi

# --- Docker ---
if command -v docker >/dev/null 2>&1 &&
  { docker version || sudo -n docker version; } >/dev/null 2>&1; then
  certo "Docker"
else
  if command -v docker >/dev/null 2>&1; then
    aviso "O Docker está instalado, mas a sua conta não pode usar."
    nota "sudo usermod -aG docker $(id -un)   e depois reinicie a máquina."
  else
    aviso "Sem Docker. Ele não é obrigatório: o Timobot funciona sem."
    nota "Com ele, cada bot ganha um computador completo e você pode usar o seu domínio com HTTPS."
    nota "Como instalar: https://docs.docker.com/engine/install/  (o instalador nunca faz isso sozinho)."
  fi
fi

# --- Abrir e instalar ---
if tar -tzf "$PACOTE" 2>/dev/null | grep -Ev '^timobot-[A-Za-z0-9._-]+(/|$)' | grep -q . || tar -tzf "$PACOTE" 2>/dev/null | grep -Eq '(^|/)\.\.(/|$)'; then
  parar "Este arquivo não é um pacote do Timobot."
fi
mkdir "$TRABALHO/pacote"
tar -xzf "$PACOTE" -C "$TRABALHO/pacote" --strip-components 1 2>/dev/null || parar "O pacote está cortado ou estragado." "Baixe de novo."
[ -f "$TRABALHO/pacote/bin/timobot.mjs" ] || parar "Este arquivo não é um pacote do Timobot."

set -- instalar --de "$TRABALHO/pacote"
[ -z "$PORTA" ] || set -- "$@" --porta "$PORTA"
TIMOBOT_APP="$APP" TIMOBOT_NODE="$NODE" TIMOBOT_REPOSITORIO="${TIMOBOT_REPOSITORIO:-}" "$NODE" --disable-warning=ExperimentalWarning "$TRABALHO/pacote/bin/timobot.mjs" "$@"
}

principal "$@"
