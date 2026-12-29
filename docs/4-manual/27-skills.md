---
titulo: Ensine uma tarefa com Skills
resumo: Guarde um passo a passo e escolha quais bots podem usar.
grupo: Bots
ordem: 4
personagem: azul gota
procura: skills habilidade ensinar passo a passo barra arquivo GitHub
---

Uma skill ensina o bot a fazer algo do seu jeito. Se você sempre pede o mesmo fechamento no fim do mês, escreva os passos uma vez.

![A página Skills, com três passo a passo prontos e os bots que usam cada um](fotos/skills)

## Comece com uma pronta

Abra **Skills** na lateral e procure **Prontas para usar**. Em **Relatório de campanhas**, clique em **Adicionar**. Na conversa, digite `/relatorio-de-campanhas novembro` e anexe os números do mês.

A chave do cartão liga a skill para todos os bots, inclusive os que você criar depois. Para desligar só em alguns, abra o cartão e use as chaves de **Quem usa**. A aba **Skills** na página de cada bot faz o mesmo.

## Escreva a sua

Clique em **Nova skill**. Em **Escrever**, dê um nome, diga quando usar e conte o passo a passo. **Preencher com um exemplo** mostra como fica: troque o que quiser e clique em **Criar skill**.

O bot lê o "Quando usar" para decidir se abre a skill. Para decidir você mesmo, abra a skill e ligue **Só quando eu chamar**. Na conversa, digite {{/}} para ver os apelidos. Dá para chamar até três skills na mesma mensagem.

## Traga de outro lugar

Em **Arquivo**, solte um arquivo .md, .skill ou .zip. Dentro do pacote, cada skill tem um SKILL.md e pode trazer exemplos ou programas. O limite é de 200 arquivos, 2 MB por arquivo e 16 MB no total.

Em **GitHub**, cole o endereço de um projeto público ou procure por um assunto. A procura envia o que você digitou ao catálogo skills.sh. Se vier mais de uma skill, marque as que quiser.

Antes de guardar, o Timobot mostra os arquivos e o que achou de estranho neles. Essa conferência pode deixar passar um risco: se não conhece a origem, clique em **Voltar**. Só quem administra o espaço pode aceitar uma skill marcada como perigosa. Nenhuma skill dá ao bot permissões novas.

## Mude ou volte atrás

Abra a skill e clique em **Editar**. Para recuperar uma versão antiga, clique em **Histórico**, escolha a data e depois **Voltar a esta versão**.

Se ela veio do GitHub, **Procurar versão nova** mostra o que mudou antes de você aceitar. Nada muda sozinho. **Baixar** guarda uma cópia no seu computador. **Apagar** tira a skill e o histórico dela do espaço inteiro.
