---
titulo: O que sai da máquina, e para quem
resumo: Que empresas recebem alguma coisa, em que momento e o que vai junto.
grupo: Por dentro
ordem: 2
personagem: vermelho nuvem
procura: privacidade internet envio anthropic openai google telemetria lgpd
---

Nada é enviado para quem faz o Timobot. Ele não tem servidor próprio recebendo seus dados. Mas várias funções falam com outras empresas. Aqui está a lista.

| Quando | Para onde | O que vai |
|---|---|---|
| Você conversa com um bot | A empresa da IA dele (Anthropic, OpenAI, Google, OpenRouter ou o endereço que você colocou) | Instruções, regras, memórias, a conversa e o que o bot leu para a tarefa |
| O bot pesquisa ou abre um site | O buscador e o site | As palavras da busca e o endereço (depois de ler dados seus, site novo pede licença antes, e pesquisa com número longo, e-mail, endereço ou texto comprido também) |
| Você usa a voz | O serviço de fala do seu navegador | O áudio do microfone |
| Você ligou um aplicativo | O aplicativo | Só o que a ação pede |
| Você ligou Telegram ou WhatsApp | O Telegram ou a Meta | As mensagens e os arquivos |
| Você ligou avisos | O serviço de avisos do navegador (Google, Apple, Mozilla) | Um aviso cifrado |
| Você liga um domínio | A Cloudflare e servidores de DNS públicos | Uma pergunta para descobrir o seu endereço na internet e conferir o DNS |
| Você usa domínio próprio | O serviço de certificado, ou a Cloudflare no caso do túnel | O nome do domínio; no túnel, o tráfego passa por eles |
| Você instala ou prepara o computador | Sites oficiais de download | O pedido de download |

Os termos de cada empresa valem para o que chega lá. Antes de colocar dado de cliente numa conversa, confira se a política da sua IA permite.

## O que não sai

- As senhas do cofre nunca vão para a IA. No terminal, valores do cofre com 8 letras ou mais são cobertos na saída (mas um comando aprovado por você ainda pode transformar o valor antes de imprimir).
- A chave de API só vai para o provedor dela.
- Páginas criadas pelos bots não conseguem mandar dados para fora: o navegador recebe a ordem de só falar com o próprio Timobot, a página roda num quadro isolado mesmo em aba própria, todo HTML/SVG é conferido antes de entrar na biblioteca e o kit inicial remove WebRTC e WebTransport da página. Limite: a parte de chamada de vídeo do navegador (WebRTC) no Firefox e no Safari não obedece à ordem de rede.
- O Timobot não tem telemetria própria.

## O programa da IA

Quando você usa a conta da máquina, quem fala com a empresa é o programa oficial dela (Claude, Codex ou Antigravity). As regras de privacidade e coleta de cada programa são as dele.
