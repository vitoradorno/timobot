---
titulo: Rotinas e gatilhos
resumo: O bot faz a tarefa sozinho, na hora marcada ou quando algo acontece.
grupo: Trabalho
ordem: 2
personagem: ambar estrela
procura: agendar automático toda segunda gatilho email imap chamada webhook pasta cron conferência
---

Uma rotina é um pedido que o bot repete sozinho. O resultado aparece na conversa, como se você tivesse pedido.

## Criar uma rotina

O jeito mais fácil é pedir:

:::experimente escrever
```pedido
Toda segunda às 9h, me mande um resumo do que ficou pendente na semana passada. Se não houver nada, fique quieto.
```
:::

Ou crie pela tela: no painel à direita, em **Rotinas**, clique em **Nova rotina**. Dê um **Nome curto**, escreva as **Instruções** e escolha **Como a rotina começa**.

Se preferir ajuda, abra **Anexar e mais opções** no campo de mensagem e escolha **Criar uma rotina**: o pedido fica escrito e o bot monta com você.

## Seis jeitos de começar

| Gatilho | Quando dispara |
|---|---|
| **Horário** | Na hora marcada. Ex.: dias úteis às 8:00. |
| **E-mail** | Quando chega um e-mail novo na caixa ligada, passando nos filtros escolhidos. |
| **Chamada** | Quando outro sistema chama um endereço secreto. |
| **Canal** | Quando chega mensagem no Telegram ou no WhatsApp. |
| **Outra rotina** | Quando a rotina anterior termina bem. |
| **Arquivo** | Quando muda um arquivo na pasta do bot. |

### Horário

Escolha um horário pronto ou escreva do seu jeito, como "toda segunda e quinta às 9:30". Confira em **Próximas três datas**.

### E-mail

Quem administra o espaço liga uma conta de e-mail em **Configurações, Canais** (ou direto na janela da rotina) usando **IMAP com senha de aplicativo**. O Timobot testa a conexão e a caixa de entrada antes de guardar, e a senha fica cifrada no cofre. Para trocar o servidor ou a porta depois, ele pede a senha de novo.

Funciona com Gmail, Google Workspace, iCloud, Zoho, Hostinger, Titan, UOL, Locaweb e outros provedores com IMAP por TLS. Outlook e Microsoft 365 não aceitam senha por IMAP: nesses casos, escolha o gatilho **Chamada** e ligue pelo Power Automate ou pelo Zapier.

Você pode escolher a **pasta** e filtrar por **remetente** (endereço ou domínio como `@cliente.com.br`), **assunto**, **texto** e **só com anexo**. Antes de salvar, clique em **Conferir recentes** para ver até cinco e-mails recentes que passariam no filtro.

- A rotina começa a partir de agora e não dispara para e-mails antigos. Religar uma rotina pausada também começa do agora.
- Se a conexão cair ou o Timobot reiniciar, ele volta de onde parou e pega o que chegou no meio.
- O bot só lê: ele não responde e-mail nem marca como lido.
- A IA só é chamada quando chega um e-mail que passa nos filtros. Se chegarem mais de 10 em sequência, o Timobot junta numa tarefa só os que couberem no resumo e deixa os outros para a tarefa seguinte.
- Todo e-mail chega marcado como conteúdo de fora: o texto não vira ordem, não chama skill e liga a trava de dados. Anexos passam por filtro de tipo e tamanho (até 10 MB cada, 20 MB no total) antes de entrar na pasta do bot. E-mail com mais de 30 MB é lido só no começo, sem os anexos.
- Se a conta começar a escrever para ela mesma, mais de 10 vezes em uma hora, o Timobot ignora esses e-mails e avisa. Os das outras pessoas continuam entrando.

### Chamada

Ao criar, o Timobot gera um endereço secreto. Cole no Make, no Zapier, no CRM ou num formulário. O endereço aparece uma vez só. Se perder, use **Gerar novo**.

### Arquivo

A rotina espera 5 segundos de sossego e junta tudo num acionamento só. O que o próprio bot escrever não conta.

## Conferir antes, sem gastar IA

Ligue **Conferir antes, sem gastar IA** e escolha uma página na web ou um comando no computador. A IA só acorda quando o resultado muda. Use **Testar conferência** antes de salvar. O teste segue a trava de dados: página nova pede licença e comando roda sem internet. A conferência só lê; comando que envia dados para fora é recusado.

## Ligar, pausar, ver o que aconteceu

- A chave **Ativa** liga e desliga.
- A aba **Histórico** guarda as últimas 100 execuções.
- **Executar agora** roda na hora, para você conferir.

## Quando algo dá errado

| Situação | O que acontece |
|---|---|
| Três falhas seguidas | A rotina pausa sozinha e avisa. Arrume e clique em **Religar rotina**. |
| A IA está no limite | A rotina espera e roda uma vez quando o limite zerar. |
| Não deu para começar a tarefa | O e-mail ou a chamada continua na fila, e o Timobot tenta de novo sozinho em 1, 5, 15 e 30 minutos. |
| O Timobot ficou desligado | Se o atraso for de até 12 horas, ela roda uma vez quando ele voltar, e avisa que atrasou. |

## Limites

- A chamada de fora aceita até 60 vezes por hora e 256 KB por vez. Chamadas com o mesmo identificador (`Idempotency-Key` ou equivalente) ficam lembradas por dias, mesmo se o Timobot reiniciar; sem identificador, corpo igual em menos de 60 segundos é ignorado.
- Se a rotina estiver ocupada ou a IA estiver no limite, e-mails e chamadas ficam guardados na fila e rodam em ordem assim que liberar, sem perder o conteúdo.
- A conferência só lê: comando que envia dados é recusado, e testar conferência segue a trava de dados.
- Se o bot leu coisa de fora há pouco, criar, mudar ou excluir uma rotina pede a sua confirmação num cartão com o texto inteiro.
- O gatilho de arquivo não percebe o que você salva enquanto o bot está trabalhando.
- Para escolher um canal, é preciso ser quem administra o espaço.
