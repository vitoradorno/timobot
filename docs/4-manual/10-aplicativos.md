---
titulo: Aplicativos conectados
resumo: Ligar Gmail, Agenda, Notion e outros para o bot consultar e agir.
grupo: Trabalho
ordem: 5
personagem: laranja faisca
procura: conector integração mcp gmail google agenda drive notion composio zapier make oauth
---

Um aplicativo conectado deixa o bot ler e agir onde o seu trabalho já está. Você escolhe quais bots usam cada um.

## Ligar um aplicativo

Só quem administra o espaço liga. Os outros podem ver.

1. No campo de mensagem, abra as opções e escolha **Conectar aplicativos**.
2. Procure pelo nome, por uma ação como “anúncio” ou por categoria. **Só um clique** mostra os aplicativos que dispensam chave e cadastro próprio.
3. Abra o cartão, confira os exemplos e siga os passos de entrada. O **Guia oficial** abre a ajuda do serviço.
4. Em **Quais bots usam**, marque os bots.

:::experimente conectores
Abre a tela de aplicativos.
:::

## Como entrar

- **Um clique** abre a autorização no aplicativo. Alguns serviços de consulta dispensam a conta. Mesmo quando o aplicativo anuncia entrada automática, ele pode recusar o cadastro.
- **Precisa de chave** indica onde gerar a chave. Dê só as permissões necessárias e cole no campo de acesso, nunca na conversa.
- **Precisa de um cadastro seu** pede um aplicativo registrado no serviço. Copie o endereço de retorno inteiro, salve no painel do serviço e traga o ID e o segredo, se houver. É o caso de Gmail, Agenda e Drive.
- **Por uma ponte** usa uma conta no Composio, Zapier ou Make. Confira se a ponte oferece a ação desejada no seu plano. Autorize a conta lá e conecte a ponte aqui.

Alguns aplicativos, como o Canva, só aceitam voltar para `localhost`. Se o Timobot usa o domínio da empresa, a tela avisa e sugere uma ponte.

## Quando o aplicativo não aparece

Em **Procurar em mais lugares**, o Timobot envia só o termo digitado ao registro oficial de MCP. A resposta fica na memória por cinco minutos. Os resultados externos mostram o domínio. Confira quem opera o servidor antes de compartilhar uma chave ou autorizar o acesso.

Se já tem o endereço, abra **Gerenciar** ou a contagem de conectados e escolha **Adicionar pelo endereço**. Cole o endereço com https ou a configuração de um único servidor remoto. A configuração pode trazer nome, endereço e um cabeçalho de acesso. Trechos que iniciam um programa local não funcionam aqui. Confira os campos e clique em **Verificar**.

Ao clicar num exemplo, o pedido fica no campo da conversa para você revisar. Se já havia um rascunho, o Timobot copia o exemplo e preserva o texto.

## O que passa sem perguntar

A tela separa as ações em duas listas:

- **Ver**: consultar. Acontece sem perguntar.
- **Mexer**: criar, enviar, mudar ou apagar. Pede a sua confirmação na conversa.

Depois que o bot leu dados seus, até consultas em outro aplicativo podem pedir licença. Veja a [trava de dados](/ajuda/licencas-e-cofre#a-trava-de-dados).

## Um pedido para testar

```pedido
Veja na minha agenda o que tenho amanhã e prepare três pontos para a primeira reunião.
```

## Qual IA consegue usar

Aplicativos ligados aqui no Timobot funcionam com qualquer IA. Os que você ligou na sua conta Claude só funcionam com bots que usam o Claude, no seu espaço pessoal.

## Se der errado

| Aviso | O que fazer |
|---|---|
| Janela fechada ou entrada cancelada | Abra o aplicativo e escolha **Entrar de novo**. Se o navegador bloqueou a janela, libere as janelas do Timobot. |
| **Precisa entrar** | Abra o aplicativo e clique em **Entrar de novo**. |
| **Com erro** | Clique em **Tentar de novo**. Se continuar, **Desligar** e ligar outra vez. |
| O bot diz que não tem o aplicativo | Confira se o bot está marcado em **Quais bots usam**. |

## Limites

- Não testamos a entrada de cada aplicativo do catálogo com uma conta real. Se um falhar, avise quem cuida da instalação.
- A ação é feita na conta de quem conectou. No espaço do time, todo o time age por ela.
