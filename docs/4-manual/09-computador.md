---
titulo: O computador do bot
resumo: Tela, terminal, arquivos, assumir o controle e ensinar mostrando.
grupo: Trabalho
ordem: 4
personagem: azul favo
procura: navegador docker tela terminal arquivos assumir controle ensinar gravar login senha
---

Cada bot tem um computador isolado. Lá ele navega, roda programas e guarda arquivos, longe dos seus.

![O computador do bot aberto ao lado da conversa, com o navegador na tela e o ponteiro do bot](fotos/computador)

## Abrir

Quando o bot usa o navegador ou a área de trabalho, um cartão aparece na conversa com a tela dele ao vivo. O que ele diz entre um clique e outro vira legenda, embaixo da tela. Quando termina, o cartão se recolhe numa linha.

Para ver maior ou mexer, clique em **Abrir computador**. Em tela grande ele abre ao lado da conversa. No celular, em tela cheia.

No topo há três abas:

- **Tela**: o que o bot vê. O ponteiro com o nome dele mostra onde está clicando. Embaixo da tela aparecem os últimos passos do bot, com a hora de cada um.
- **Terminal**: os comandos, para quem quiser ver.
- **Arquivos**: o que ele baixou ou criou. Você envia e baixa arquivos aqui.

## O que tem nele

Três programas: o **navegador** (Chrome), os **arquivos** e o **terminal**. PDF abre no navegador, imagem e texto abrem com dois cliques.

Planilha, documento e apresentação não têm programa lá dentro, porque o bot não precisa de um: ele cria e altera esses arquivos sozinho, e você vê e baixa pela aba **Arquivos** ou pela conversa.

O navegador se mantém novo por conta própria. A cada duas semanas o Timobot baixa a versão nova, numa hora em que nenhum computador está ligado.

## Assumir o controle

1. Clique em **Assumir controle**.
2. Faça o que precisar: entrar num site, resolver um captcha, clicar onde ele não conseguiu.
3. Clique em **Devolver**. Se o teclado estiver com o computador do bot, aperte {{Alt}} duas vezes para sair.

Quando você entra numa conta com as próprias mãos, aquele site passa a contar como conta sua na trava de dados.

## Quando o bot pede ajuda

Ele mostra **Preciso de você**. Clique em **Abrir computador**, resolva e clique em **Pronto, devolver**. Se não der, clique em **Não consigo agora**: ele segue sem isso.

## Entrar em um site

Quando um site pede senha, aparece um cartão de login. A senha vai direto para a página e o bot não a vê. Quem administra o espaço pode deixar marcado **Guardar no cofre** para não digitar de novo. Veja [o cofre](/ajuda/licencas-e-cofre#o-cofre).

## Ensinar uma tarefa

1. Abra o computador e clique em **Ensinar uma tarefa**.
2. Faça a tarefa do seu jeito. Cada passo é anotado.
3. Clique em **Terminei**, dê um nome e diga o que muda de uma vez para outra. Ex.: "o mês muda, o resto é igual".
4. Use **Testar agora** para ver se faltou algum detalhe.

O que você digita em campo de senha não é gravado.

## Dormir, vagas e arquivos

- O computador dorme depois de 10 minutos parado.
- No máximo três ficam ligados ao mesmo tempo, contando todos os espaços. Se faltar vaga, a tela deixa escolher qual desligar.
- **Arquivos** continuam guardados depois de desligar.

## Se a tela não abrir

Aparece o motivo e o botão **Tentar de novo**. O computador religa a tela sozinho quando ela cai, então quase sempre basta esperar alguns segundos. Se continuar, peça a quem cuida da instalação para olhar em **Instalação**.

## O que ele não faz

- Não entra na rede da sua casa ou empresa, na máquina onde o Timobot roda, em serviços internos de provedores de nuvem nem em endereços IPv6.
- Não compra sozinho: toda compra pede a sua licença, uma de cada vez.
- Não usa o mouse nem o teclado da área de trabalho por cima do navegador ou do terminal (inclusive clique direito e do meio no terminal) sem passar pela ferramenta certa, ou sem pedir licença com foto. Vale a janela que está embaixo do ponto clicado, e no arrastar a foto marca o destino.
- Não usa atalhos do sistema pela tela (`Alt+F2`, `Ctrl+Alt+*`, `Super`/`Meta` e `Alt+Espaço`): esses pedidos são recusados para o bot usar as ferramentas próprias.
- Não executa macros em planilhas.

:::cuidado
Sem o Docker na máquina, os bots usam só um navegador, sem terminal nem programas. A tela explica como ligar o completo.
:::
