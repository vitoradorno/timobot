---
titulo: Instalar em outra máquina
resumo: Um comando no Linux ou no Mac, com o que precisa ter e o que fazer se falhar.
grupo: Instalação
ordem: 1
papel: instalacao
personagem: verde casinha
procura: instalar servidor vps linux mac windows wsl docker pacote desinstalar
---

O Timobot roda num computador ou num servidor seu. Os arquivos ficam nele, não numa nuvem nossa.

## O que precisa

- Linux ou Mac, em processador de 64 bits. No Windows, use o WSL.
- Uma conta comum, sem sudo e sem root.
- Internet, ou o pacote do Timobot na mão (um arquivo `timobot-<versão>.tgz`).
- Pelo menos 700 MB livres. O computador dos bots pede bem mais: a imagem ocupa cerca de 4 GB.
- Docker, se quiser o computador completo. Sem ele o Timobot funciona, com um navegador simples.

## Instalar

Uma linha basta:

```
curl -fsSL https://github.com/vitoradorno/timobot/releases/latest/download/instalar.sh | sh
```

Com o arquivo na mão, sem internet: ponha `instalar.sh`, o pacote e o `.sha256` na mesma pasta e rode `sh instalar.sh`.

O instalador confere o pacote, baixa o Node só para o Timobot, se preciso, e liga o programa. Ele nunca instala o Docker sozinho e não mexe no Node do sistema.

Para outra porta, baixe o `instalar.sh` e rode `sh instalar.sh --porta 8500`.

## Com Docker

Ponha o `compose.yml` da versão numa pasta e rode `docker compose up -d`. O comando `docker compose logs timobot` mostra o endereço com o código da primeira conta.

## Depois de instalar

| Comando | O que faz |
|---|---|
| `timobot abrir` | Abre no navegador |
| `timobot estado` | Diz se está tudo bem |
| `timobot conferir` | Confere cada parte e diz o que fazer |
| `timobot reiniciar` | Reinicia |
| `timobot registro` | Mostra o que o programa anotou |
| `timobot computador preparar` | Monta o computador dos bots |
| `timobot diagnostico` | Junta o que mandar a quem ajuda, sem segredos |

## Ligado o tempo todo

Num servidor Linux, o programa pode parar quando você sai da conta. Se o instalador avisar, rode uma vez:

```
sudo loginctl enable-linger seu-usuario
```

## Se falhar

| Mensagem | O que fazer |
|---|---|
| "Não rode como root" | Entre com a sua conta normal. |
| "O SHA-256 do pacote não confere" | Baixe o pacote e o `.sha256` de novo. |
| "Falta espaço no disco" | Libere espaço. |
| "Falta o curl ou o wget" | No Debian e no Ubuntu: `sudo apt install curl`. |
| "Não consegui ver as versões" | Repositório particular: entre com `gh auth login` ou informe uma chave só de leitura. |
| "O Docker está instalado, mas a sua conta não pode usar" | Rode o comando que aparece e reinicie a máquina. |

## Tirar

`timobot desinstalar` tira o programa. Os dados ficam.

## Aplicativo de computador

No Windows e no Mac há um aplicativo que instala e atualiza sozinho. Os instaladores ficam na página de versões.
