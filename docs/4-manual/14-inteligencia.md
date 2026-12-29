---
titulo: As IAs, as chaves e o uso
resumo: De onde vem a inteligência, quanto custa e o que acontece quando acaba.
grupo: Time
ordem: 2
personagem: roxo faisca
procura: claude chatgpt codex gemini openai anthropic openrouter antigravity api chave custo limite cota reserva trocar de ia modelo capricho sonnet opus gpt
---

O Timobot não tem uma IA própria. Ele usa a de outra empresa, de dois jeitos.

## A conta da máquina ou uma chave

| | Conta logada na máquina | Chave de API |
|---|---|---|
| O que é | O Claude, o ChatGPT ou o Google já conectados no computador onde o Timobot roda | Um código que você cria no site da empresa |
| Quem usa | Só a pessoa que cuida da instalação, no **espaço pessoal** dela | Todo mundo do espaço onde ela foi colada |
| Quem paga | O plano que você já assina | Cobrança por uso, na conta da chave |

As regras das empresas de IA não deixam dividir a sua assinatura com outras pessoas. Por isso o time usa chave. O Timobot não tem botão "Entrar com o Claude".

## Ligar uma chave

1. Abra **Configurações**, aba **Inteligência**.
2. Clique em **Ligar outra**.
3. Escolha de quem é a chave: Anthropic, OpenAI, Gemini, OpenRouter ou endereço compatível.
4. Cole a chave e clique em **Testar e guardar**.

A chave fica cifrada no servidor e não aparece de novo.

## Antigravity

O Antigravity, do Google, é **experimental**. A entrada é a do próprio Google. Ele só funciona no espaço pessoal de quem administra, não é escolhido sozinho e não entra na fila de reserva até alguém colocar. Ainda não foi testado com uma conta real neste projeto.

## Trocar a IA de um bot

Ali mesmo, na conversa:

1. Clique no nome da IA, ao lado do campo de mensagem. No celular aparece só o símbolo dela.
2. Escolha outra. A troca vale na hora, sem botão de salvar.
3. Se a IA tem níveis de **Capricho**, ajuste embaixo: quanto mais, mais demora e mais gasta.

Escolheu errado? Clique em **Desfazer** no aviso que aparece em cima do campo. Quem gosta do teclado digita {{/}} e escolhe **Trocar de IA**.

- A troca é **do bot**: vale para todas as conversas e rotinas dele. **Automático** segue a IA do espaço.
- Com o bot trabalhando também dá. A resposta que já começou termina com a IA de antes, e a próxima sai com a nova.
- Num grupo, o mesmo botão mostra a IA de cada bot.
- Um ponto vermelho no símbolo quer dizer que aquela IA não está respondendo. Passe o mouse para ler o motivo.

O mesmo ajuste fica na **Página do bot**, aba **Ajustes**, item **Inteligência**.

## Quando a IA acaba

Toda IA tem limite. Você pode montar uma **fila de reserva** na aba Inteligência:

1. Ligue **Trocar de IA sozinho quando uma acaba**.
2. Clique em **Pôr reserva** e arrume a ordem com as setas.

Se a IA chegar no limite antes de o bot responder, ele continua com a reserva e um cartão avisa: "O Claude chegou no limite. Continuei com o Codex". Se ele já tinha escrito ou mexido em algo, ele mostra onde parou e pergunta antes de continuar. Sem reserva, os bots esperam a IA voltar.

## Quanto foi usado

A aba **Uso** separa o que saiu do plano do que foi cobrado na chave. Os dois nunca são somados. Há o gráfico por dia e as listas **Por bot**, **Por pessoa**, **Por IA** e **Por rotina**. O valor em dólar é aproximado: a fatura certa é a do provedor.

## Se der errado

| Aviso | O que fazer |
|---|---|
| **Recusada** | A chave foi apagada ou trocada. Cole uma nova. |
| **Sem crédito** | Coloque crédito na conta do provedor e teste de novo. |
| **Fora do ar** | Costuma voltar sozinho em minutos. |

## Limites

- Não há teto mensal com aviso. Acompanhe a aba Uso e o painel do provedor.
- As pausas por limite ficam na memória: depois de reiniciar o Timobot, ele descobre de novo.
