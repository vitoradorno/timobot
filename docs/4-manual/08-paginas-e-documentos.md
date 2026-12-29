---
titulo: Páginas e documentos
resumo: Painéis, listas e relatórios na tela, e arquivos Excel, Word, PowerPoint e PDF.
grupo: Trabalho
ordem: 3
personagem: turquesa casinha
procura: planilha excel word powerpoint pdf relatório painel dashboard biblioteca gráfico
---

O bot entrega de dois jeitos. **Página**: algo para olhar e usar aqui dentro, como um painel. **Documento**: um arquivo para baixar e enviar.

## Pedir uma página

:::experimente escrever
```pedido
Monte uma página para eu acompanhar o que entra e o que sai no mês, com o saldo no fim. Me pergunte as categorias antes.
```
:::

Na página aberta você pode trocar a largura (**Computador**, tablet ou celular), ver **Versões** e **Voltar para esta**, abrir numa aba e, em **Compartilhar e mais opções**, **Copiar link temporário (12 h)** ou **Baixar**.

Quando a página tem um botão que pede algo ao bot, ele só escreve no campo. Você decide se envia.

### O que a página guarda

Uma página pode lembrar o que você marcou ou digitou. Há limite: 100 itens, 256 KB cada, 5 MB no total.

A página roda isolada, sem internet: o navegador recebe a ordem de só falar com o próprio Timobot, e todo arquivo HTML ou SVG é conferido antes de entrar na biblioteca. Mesmo quando você abre a página numa aba própria, ela roda dentro de um quadro isolado e sem acesso a WebRTC ou WebTransport no script inicial. Ela não busca imagens nem dados de fora. Quando precisar atualizar números, peça ao bot.

## Pedir um documento

```pedido
Faça uma planilha com os pedidos de dezembro: cliente, valor e data. Coloque o total no fim.
```

| Tipo | Exemplo de uso |
|---|---|
| Planilha (.xlsx) | Pedidos, orçamento, controle de estoque. |
| Texto (.docx) | Proposta, ata, roteiro. |
| Apresentação (.pptx) | Resultado do mês para o cliente. |
| PDF | Orçamento pronto para mandar. |

A prévia mostra o arquivo sem precisar de Office. Para mudar um arquivo com muita formatação, o bot trabalha nele no [computador dele](/ajuda/computador) e devolve o arquivo pronto.

## Onde achar depois

Tudo que um bot cria fica na **Biblioteca**: abra o menu do seu nome, no pé da barra lateral. Lá há **Páginas**, **Arquivos** e **Imagens**, busca e **Fixar no topo**.

:::experimente biblioteca
Abre a Biblioteca.
:::

## Limites

- A prévia mostra até 5 mil linhas e 200 colunas por aba. Baixe o arquivo para ver tudo.
- Arquivo com senha e formatos antigos (.xls, .doc, .ppt) não abrem na prévia.
- Planilha criada pelo bot não leva gráfico nativo do Excel.
- Link temporário vale 12 horas. Quem tiver o link abre a página.
- A parte de chamada de vídeo do navegador (WebRTC) no Firefox e no Safari não obedece à ordem que bloqueia conexões para fora.

## Se a página der erro

Aparece **Esta página teve um erro ao rodar.** Clique em **Pedir para consertar**: o pedido já vai escrito para o bot.
