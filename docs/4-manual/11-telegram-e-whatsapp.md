---
titulo: Telegram e WhatsApp
resumo: Falar com os bots pelo celular, na mesma conversa que aparece aqui.
grupo: Trabalho
ordem: 6
papel: admin
personagem: verde gota
procura: canal mensagem celular botfather qr code código liberar contato
---

Um canal leva mensagens do Telegram ou do WhatsApp para a conversa de um bot. A resposta volta pelo mesmo caminho.

## Ligar o Telegram

1. Abra **Configurações**, aba **Canais**, e clique em **Ligar Telegram**.
2. No Telegram, abra o **@BotFather** e envie **/newbot**.
3. Escolha um nome e um endereço terminado em **bot**.
4. Cole aqui o código que o BotFather devolver.
5. Escolha o **Bot que vai responder** e ligue.
6. Mande um oi pelo Telegram. Você recebe um código de 6 letras.

## Ligar o WhatsApp

1. Em **Canais**, clique em **Ligar WhatsApp**.
2. Leia o aviso e clique em **Entendi, gerar código QR**.
3. No celular, abra o WhatsApp, **Aparelhos conectados**, **Conectar aparelho**.
4. Aponte a câmera para o código. Ele se renova sozinho.

:::cuidado
A ligação do WhatsApp é um aparelho conectado, como o WhatsApp Web. Não é a API oficial da Meta. A conexão pode cair, e a Meta pode bloquear números por abuso. Use um número dedicado, só para isso, e não faça disparo em massa nem lista de transmissão. O bot só responde a quem escreve primeiro.

Esta ligação ainda não foi testada com um número real.
:::

## Liberar quem pode falar

Ninguém conversa com o bot antes de ser liberado.

1. Quem escreveu recebe um código de 6 letras.
2. Em **Canais**, confira o código no pedido.
3. Clique em **Permitir** ou **Bloquear**.

Pedidos de licença do bot são respondidos no app, e quem está no canal só recebe um aviso. Para alguém do time responder pelo próprio celular, ligue **Pode aprovar pedidos** no contato dessa pessoa. Mesmo assim, pedido longo (acima de 1.500 letras) e liberação de segredo do cofre só se respondem no aplicativo, e contato de grupo nunca aprova.

Sem **Pode aprovar pedidos**, o contato conversa normalmente com o bot, mas o que ele escreve vale como texto de fora: não vira memória nem regra sozinho.

O código vale por uma hora. No máximo três pedidos ficam abertos ao mesmo tempo. Em grupo, o bot só responde quando é chamado.

:::cuidado
Quem você permite fala como se fosse do time: usa tudo que o bot sabe. Só libere pessoas de confiança. Não serve para atender cliente desconhecido.
:::

## Limites

- Arquivo de até 20 MB.
- O que chega por canal aparece na conversa com a marca **Telegram** ou **WhatsApp**.
- Só quem administra o espaço mexe nos canais.
- Desconectar apaga a sessão e os contatos liberados. As conversas salvas continuam.

## Se cair

Aparece **Conexão interrompida**. Clique em **Ligar de novo**. No WhatsApp, talvez seja preciso ler o código outra vez.
