# Próximos passos

Atualizado em 2026-12-29, na versão 1.2.0.

## 1. Provar com coisa de verdade

Tudo abaixo está pronto e passa nos testes automáticos, mas nunca encontrou o serviço real. Cada linha é um teste curto.

| O quê | Como provar | Cuidado |
|---|---|---|
| Aplicativo no Windows | baixar o `.exe` na página de versões do GitHub e abrir | aparece a tela azul: **Mais informações**, **Executar assim mesmo** |
| Celular Android | instalar o `.apk` e escrever o endereço do Timobot | precisa de um endereço que o celular alcance: domínio ou Tailscale |
| Aviso no celular e voz | permitir notificação e microfone, bloquear a tela e pedir algo ao bot | Xiaomi e Samsung podem encerrar o aplicativo: veja o guia "No celular" |
| Rotina por e-mail | ligar uma caixa em Configurações, Canais, e mandar um e-mail para ela | Gmail pede uma senha de aplicativo |
| Chave de API para o time | Configurações, Inteligência, colar uma chave da Anthropic e pedir algo curto | é cobrada por uso |
| Um aplicativo | ligar o Notion ou a Asana num bot e pedir uma consulta | comece por consulta, sem mudar nada |
| Telegram | criar um bot no BotFather e colar o código | dá para apagar depois |
| WhatsApp | conectar por QR com um número de teste | não é a API oficial: não use o número principal |
| Antigravity | entrar com uma conta Google pela tela | experimental |
| Domínio próprio | apontar `bots.seudominio.com.br` e usar a tela Instalação | só depois de decidir quem vai ter conta |
| Outra máquina | instalar numa máquina do time com a linha do [LEIAME](../../instalar/LEIAME.md) | no Mac, só o aplicativo de computador foi provado |

## 2. Decisões em aberto

1. **Endereço na internet.** O celular e o time só entram com um domínio ou com o Tailscale.
2. **Certificado do Windows** (pago por ano, o preço depende de quem emite) e **conta da Apple** (US$ 99 por ano): tiram os avisos de "desconhecido" e abrem o caminho do aplicativo de iPhone.
3. **Cara definitiva:** nome, cor da marca, símbolo e se os personagens mudam. Tudo mora em poucos arquivos, listados no [README](../../README.md).
4. **Trazer os bots do Grok Bot.** O app importa o arquivo exportado de lá; falta testar com um de verdade.

## 3. Melhorias conhecidas

- **Teto de gasto por mês** nas chaves, com aviso antes de chegar.
- **WhatsApp pela API oficial** da Meta, para atender cliente em volume.
- **Gráfico dentro da planilha.** Hoje o gráfico sai em página, imagem ou PDF.
- **E-mail próprio** para convite e senha nova. Hoje são links que você copia.
- **Conversa de voz com interrupção.** Hoje é por turnos: a pessoa fala, para, e o bot responde.
- **Pausas por limite de IA** ficam na memória: depois de reiniciar, o Timobot descobre de novo.
- **Imagem de outro site numa página de bot** não carrega, de propósito. Se fizer falta, um botão "mostrar imagens de fora", como nos leitores de e-mail.
- **Limpar conversa antes das 24 horas:** a trava de dados fica gravada por 24 horas na conversa. Começar uma conversa nova com o mesmo bot começa sem ela.
- **Codex ouvindo no meio da tarefa**, quando o modo que permite isso deixar de ser experimental.
- **Avisos de vários servidores** no aplicativo de computador. Hoje só avisa o que está na tela.
