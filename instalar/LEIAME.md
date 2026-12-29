# Instalar o Timobot

Escolha a sua situação:

| O que você quer | Vá para |
|---|---|
| Usar no meu computador | [No meu computador](#no-meu-computador) |
| Um servidor para o time, com domínio | [Num servidor com domínio](#num-servidor-com-domínio) |
| Já uso Docker | [Com Docker](#com-docker) |
| Abrir no celular | [No celular](#no-celular) |
| Trocar de máquina | [Mudar de máquina](#mudar-de-máquina) |
| Instalar a versão nova | [Atualizar](#atualizar) |
| Desinstalar | [Tirar](#tirar) |

## No meu computador

No Windows e no Mac, o caminho mais fácil é o **aplicativo de computador**: baixe o instalador na página de versões do repositório e abra.

Pelo terminal (Linux, Mac ou WSL, processador de 64 bits, 700 MB livres). Use a sua conta, sem `sudo`:

```
curl -fsSL https://github.com/vitoradorno/timobot/releases/latest/download/instalar.sh | sh
```

Se você publica a sua versão num repositório particular: baixe o `instalar.sh` na página de versões, pelo navegador, e rode `sh instalar.sh`. Ele pede uma **chave só de leitura** (github.com/settings/personal-access-tokens, permissão *Contents: read*, só neste repositório). A chave não é gravada.

**Sem internet, ou com o arquivo na mão:** ponha `instalar.sh`, o `timobot-X.Y.Z.tgz` e o `.sha256` na mesma pasta e rode `sh instalar.sh`. Sem internet, a máquina precisa já ter o Node 22.13 ou mais novo.

O instalador não precisa de Node na máquina (baixa um só para o Timobot, e confere), mas precisa do `curl` ou do `wget` para isso. Ele nunca instala nada com `sudo`.

Depois: abra o endereço que aparece no fim (normalmente `http://localhost:8466`) e crie a sua conta. Para cada bot ter um computador completo, instale o [Docker](https://docs.docker.com/engine/install/) e rode `timobot computador preparar` (pede 4 GB a mais).

**Confira:** `timobot conferir` mostra cada parte com ✓, ! ou ✗ e o que fazer. Num servidor Linux, se ele pedir, rode uma vez `sudo loginctl enable-linger $USER`.

## Num servidor com domínio

1. Instale como em [No meu computador](#no-meu-computador).
2. Num servidor sem tela, abra um túnel do seu computador: `ssh -L 8466:localhost:8466 usuario@ip-do-servidor`, depois `http://localhost:8466`. Crie a sua conta.
3. Siga [Entrar por um domínio](#entrar-por-um-domínio).

## Com Docker

A imagem já vem pronta: basta o arquivo `compose.yml` (vai junto de cada versão publicada).

1. Ponha o `compose.yml` numa pasta.
2. Só se a imagem for particular: entre uma vez: `docker login ghcr.io -u SEU_USUARIO` com uma chave que tenha *read:packages*.
3. `docker compose up -d`
4. `docker compose logs timobot` mostra o endereço com o código da primeira conta. Abra e crie a conta.

Outra porta: `TIMOBOT_PORTA=8500` num arquivo `.env` ao lado.

**Com domínio e HTTPS:** aponte o DNS para o servidor, abra as portas 80 e 443 e ponha no `.env`:

```
TIMOBOT_ENDERECO=https://bots.minhaempresa.com.br
COMPOSE_PROFILES=dominio
```

Depois `docker compose up -d`.

**Confira:** `docker compose ps` mostra `healthy`, e `docker compose exec timobot timobot conferir`.

**Inteligência:** dentro do contêiner não há Claude, Codex nem Gemini. Ligue por chave de API, em Configurações, Inteligência. Os bots usam o navegador da imagem.

**Cópias:** `docker compose exec timobot timobot copia criar`. Para levar para fora: `docker compose cp timobot:/dados/timobot/copias ./copias`. Para voltar uma: `docker compose stop timobot`, `docker compose run --rm --no-deps timobot timobot copia restaurar 1`, `docker compose start timobot`.

**Sem imagem publicada**, a partir do pacote na mão: copie a pasta `instalar/servidor`, ponha o `.tgz` dentro, `cp .env.exemplo .env`, preencha e rode `docker compose up -d --build`.

**Computador completo dentro do Docker** fica desligado de propósito: o Timobot precisaria do socket do Docker, e quem tem o socket manda na máquina inteira. Se aceitar o risco, leia o alto de `instalar/servidor/docker-compose.computador.yml`.

## No celular

O celular precisa de um endereço com HTTPS. Três jeitos:

1. **Domínio próprio:** veja abaixo.
2. **Túnel da Cloudflare** (sem abrir porta no roteador; precisa de um domínio na Cloudflare): no cartão **Endereço**, escolha **Usar o túnel da Cloudflare**.
3. **Tailscale** (só os seus aparelhos entram, sem domínio): instale e entre no Tailscale na máquina e no celular. Na máquina, rode `tailscale serve --bg 8466`. Ponha em `~/.timobot-app/config.env` a linha `TIMOBOT_ENDERECO="https://NOME.SUA-REDE.ts.net"` (o nome aparece em `timobot conferir`) e rode `timobot reiniciar`. O Timobot só explica: quem instala e entra no Tailscale é você.

Abriu no celular? No Android, instale o aplicativo (`Timobot-X.Y.Z.apk`, na página de versões) e escreva o seu endereço. No iPhone, use **Adicionar à Tela de Início** no menu do Safari.

## Entrar por um domínio

Vale para quem instalou com o `instalar.sh`. Crie a primeira conta antes.

1. Em Configurações, Instalação, cartão **Endereço**, clique em **Usar um domínio** (ou rode `timobot dominio bots.minhaempresa.com.br`).
2. Escreva o endereço, confira a lista de segurança e continue.
3. Crie no DNS a linha que a tela mostra (cada campo tem botão de copiar). Na Cloudflare, deixe a nuvem **cinza**.
4. Abra as portas 80 e 443 no painel da hospedagem e na máquina.
5. Espere. A tela confere sozinha, liga o HTTPS e troca o endereço quando estiver tudo certo.

Sem porta aberta (internet de casa, rede da empresa)? Escolha **Usar o túnel da Cloudflare**: crie o túnel em one.dash.cloudflare.com, cole o comando que aparece lá e aponte o nome para `localhost:8466`.

**Confira:** o cartão mostra "No ar". Abra o endereço no celular, com o Wi-Fi desligado. O HTTPS com domínio próprio foi testado com um servidor de certificados em ambiente de teste, não com um domínio real na internet.

**Proxy próprio:** se você colocar o Timobot atrás de um proxy sem declarar o endereço, a primeira conta não é criada pela internet; a tela pede para definir `TIMOBOT_ENDERECO` e reiniciar.

**Desligar:** botão **Desligar** no cartão, ou `timobot dominio desligar`. O Timobot volta a abrir só na máquina.

## Mudar de máquina

1. Na antiga: `timobot copia criar --senha` e copie o arquivo que ele mostrar (termina em `.cifrado`).
2. Na nova: instale o Timobot.
3. Na nova: `timobot copia restaurar /caminho/do/arquivo.tar.gz.cifrado`, com a mesma senha.

Entre com o mesmo e-mail e senha de antes. Os programas de IA (Claude, Codex, Gemini) precisam ser instalados e entrados de novo na máquina nova.

## Atualizar

- **Pela tela:** Configurações, Instalação, **Versão**. Quando sai versão nova, aparece o que mudou e o botão **Atualizar agora**. Ele faz uma cópia, ensaia a versão nova e, se ela não ligar, volta sozinho. Repositório particular: cole ali uma chave só de leitura (fica cifrada).
- **Pelo terminal, com o arquivo:** `timobot atualizar timobot-NOVA.tgz`. Rodar o `instalar.sh` de novo faz o mesmo.
- **Com Docker:** `docker compose pull && docker compose up -d`. Faça uma cópia antes: aqui a volta não é automática.
- **Aplicativo de computador:** o cartão **Versão** avisa e tem o botão **Baixar**. Saia do Timobot e abra o instalador novo.

Para voltar à versão anterior: `timobot voltar`.

## Tirar

`timobot desinstalar` tira o programa. Os dados ficam em `~/.timobot`, e instalar de novo traz tudo de volta. Com Docker: `docker compose down` (os dados ficam no volume; `down -v` apaga tudo).

## Os 8 problemas mais prováveis

| O que aparece | O que fazer |
|---|---|
| "A porta 8466 já está em uso" | Outro programa usa a porta. Rode o instalador com `--porta 8467`. |
| `timobot: command not found` | Abra um terminal novo, ou use `~/.local/bin/timobot`. |
| Não abre depois de instalar | `timobot estado`, depois `timobot registro`. Se pedir ajuda, mande a saída de `timobot diagnostico`: ela não leva senha nem conversa. |
| "O DNS aponta para outro lugar" | O valor da linha A está errado, ou há uma linha antiga (inclusive AAAA). Deixe só a que a tela mostra. A troca pode levar até meia hora. |
| "Portas fechadas" | Oracle, AWS, Azure e Google têm duas travas: a do painel e a da máquina. Abra 80 e 443 nas duas. Na Oracle: `sudo iptables -I INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT && sudo netfilter-persistent save`. |
| "Porta ocupada" (80 ou 443) | Há um Apache, nginx ou outro Caddy. Veja com `sudo ss -ltnp '( sport = :80 or sport = :443 )'` e desligue, ou use o túnel. |
| "Falta o Docker" | Instale o Docker e ponha o seu usuário no grupo `docker`. Saia, entre de novo e clique em "Tentar de novo". |
| Esqueci a senha | `timobot link-de-senha voce@empresa.com.br`. O link vale uma vez, por um dia. |

## Cópias de segurança

Saem sozinhas todo dia, em `~/.timobot/copias`. Ficam guardadas 7 diárias, 4 semanais, 3 de antes de atualizar ou restaurar e as 5 últimas feitas por você. Para criar ou listar no terminal: `timobot copia criar` e `timobot copia listar`. Para restaurar: `timobot copia restaurar 1` (depois de restaurar, todo mundo entra de novo, os convites em aberto deixam de valer e é bom conferir quem está em cada espaço; se a restauração for interrompida no meio, ela continua sozinha ao abrir o Timobot). As cópias abrem o cofre de senhas: guarde como se fosse uma senha, ou use `timobot copia criar --senha`. Leve uma para fora da máquina de vez em quando.
