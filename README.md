# Timobot

Bots com personagem, memória, rotina e computador próprio, que você instala na sua máquina ou no seu servidor e divide com o seu time. A inteligência vem da IA que vocês já pagam. As conversas e os arquivos ficam com você.

![Conversa com um bot, com o computador dele aberto ao lado](docs/4-manual/fotos/computador-claro.webp)

**Versão 1.2.0, de 2026-12-29.** O que mudou está nas [novidades](docs/novidades.md). O que ele faz, como faz e o que ainda não foi provado está no [briefing](docs/briefing.md).

## Instalar

Tudo sai na página de versões: https://github.com/vitoradorno/timobot/releases/latest. Não precisa de conta no GitHub.

| Onde | O que baixar | Depois |
|---|---|---|
| **Windows** | `Timobot-X.Y.Z-win-x64.exe` | abra. Na tela azul, **Mais informações** e **Executar assim mesmo** |
| **Mac** | `Timobot-X.Y.Z-mac-arm64.dmg` | arraste para Aplicativos e libere em Privacidade e Segurança |
| **Linux com tela** | `.deb` ou `.AppImage` | abra |
| **Android** | `Timobot-X.Y.Z.apk` | escreva o endereço do seu Timobot |
| **iPhone** | nada | abra o endereço no Safari e use Adicionar à Tela de Início |
| **Servidor Linux ou Mac, pelo terminal** | `instalar.sh` | uma linha, abaixo |
| **Docker** | `compose.yml` | `docker compose up -d` |

Pelo terminal:

```
curl -fsSL https://github.com/vitoradorno/timobot/releases/latest/download/instalar.sh | sh
```

Ele instala na sua conta, sem `sudo`, e abre em http://localhost:8466. Depois, no terminal: `timobot estado` mostra se está tudo bem e `timobot ajuda` mostra os comandos.

**Um Timobot para todos os aparelhos:** instale num servidor, dê um endereço a ele (domínio ou Tailscale) e, nos aplicativos, escolha **Entrar no meu servidor**.

O passo a passo de cada caso, com domínio próprio, servidor do time, celular e mudança de máquina, está em [instalar/LEIAME.md](instalar/LEIAME.md).

## Publicar uma versão nova

1. Mude o número em `app/package.json` e escreva a parte `## X.Y.Z` em [docs/novidades.md](docs/novidades.md).
2. Envie para a `main` e crie a etiqueta `vX.Y.Z`.

O GitHub testa, monta tudo e abre a versão. Quem já usa vê o aviso em **Configurações, Instalação**. Para montar só o pacote nesta máquina: `npm ci`, `npm run build` e `npm run pacote`, dentro de `app/`.

## De onde vem a inteligência

O Timobot não tem IA própria. Ele usa a de vocês, de dois jeitos:

| | Conta da máquina | Chave de API |
|---|---|---|
| **O que é** | Claude Code, Codex ou Antigravity já logados na máquina | uma chave da Anthropic, OpenAI, Gemini, OpenRouter ou de um endereço seu |
| **Quem usa** | só quem administra a instalação, no espaço pessoal | todo mundo do espaço |
| **Quanto custa** | sai da assinatura | cobrada por uso, na sua conta do provedor |

O time não usa a assinatura de uma pessoa porque as regras da Anthropic e da OpenAI não deixam.

## Mapa dos documentos

| Onde | O que tem |
|---|---|
| [docs/briefing.md](docs/briefing.md) | Tudo que o app faz, como cada parte funciona e o que falta provar |
| [docs/4-manual](docs/4-manual) | O manual de uso, em 27 artigos. É o mesmo que abre dentro do app, em **Ajuda** |
| [docs/novidades.md](docs/novidades.md) | O que mudou em cada versão |
| [instalar/LEIAME.md](instalar/LEIAME.md) | Instalar, atualizar, domínio próprio e servidor do time |
| [desktop/LEIAME.md](desktop/LEIAME.md) e [celular/LEIAME.md](celular/LEIAME.md) | Como os aplicativos são montados e o que falta provar |
| [docs/3-construcao/origem-do-codigo.md](docs/3-construcao/origem-do-codigo.md) | Quanto do código veio de cada projeto de referência, medido |
| [docs/3-construcao/contrato.md](docs/3-construcao/contrato.md) | Como funciona por dentro: pastas, segurança, motores, ferramentas, endereços |
| [docs/3-construcao/decisoes.md](docs/3-construcao/decisoes.md) | O que foi escolhido, o que ficou de fora e por quê |
| [docs/3-construcao/proximos-passos.md](docs/3-construcao/proximos-passos.md) | O que testar, o que falta e em que ordem |
| [docs/4-manual/fotos](docs/4-manual/fotos) | Fotos das telas (claro e escuro) |
| [DESIGN.md](DESIGN.md) | Cores, letras, medidas e regras da aparência |
| [app/AVISOS-DE-TERCEIROS.md](app/AVISOS-DE-TERCEIROS.md) | As licenças de tudo que não é nosso |

## Privacidade, em resumo

- Programa, conversas, arquivos e senhas ficam na máquina onde ele está instalado, em `~/.timobot`. Copiar essa pasta é ter tudo.
- O que você escreve vai para a IA que o bot usa, como quando você abre o Claude ou o ChatGPT.
- Senha fica cifrada, vai direto do cofre para a página e nunca passa pela IA nem pela conversa.
- Cada bot trabalha num computador isolado, que não alcança a sua máquina nem a sua rede.
- **Voz:** quem transforma fala em texto é o serviço do navegador. No Chrome, o áudio passa pelo Google.

O resto está no manual: [onde ficam as suas coisas](docs/4-manual/21-por-dentro-onde-ficam.md), [o que sai da máquina](docs/4-manual/22-por-dentro-o-que-sai.md) e [licenças e cofre](docs/4-manual/15-licencas-e-cofre.md).

## Mudar a cara dele

| O quê | Onde |
|---|---|
| Personagens | `app/web/src/avatar/formas.ts` (formas e cores) e `boneco.ts` (movimentos) |
| Cores, letras e medidas | `app/web/src/estilo/base.css` |
| Bots prontos | um arquivo por bot em `app/modelos/` |
| Jeito de falar dos bots | `app/servidor/cerebro/instrucoes.ts` |

Para mexer no código com a tela atualizando sozinha: `npm run dev`, dentro de `app/`. Para ver as telas cheias com dados inventados: `http://localhost:8466/?exemplo`.

## Licença

[AGPL-3.0](LICENSE). Pode usar, mudar, vender e hospedar para outras pessoas. Quem distribui, ou oferece pela internet uma versão mudada, precisa abrir o código dela com a mesma licença. As partes que vieram de outros projetos estão em [AVISOS-DE-TERCEIROS.md](app/AVISOS-DE-TERCEIROS.md).
