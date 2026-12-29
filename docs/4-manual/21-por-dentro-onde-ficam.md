---
titulo: Onde ficam os seus dados
resumo: O que o Timobot guarda, em que pasta e como é separado entre os espaços.
grupo: Por dentro
ordem: 1
personagem: cinza casinha
procura: arquitetura banco de dados pasta sqlite privacidade
---

O Timobot é um programa só, rodando no seu computador ou servidor. Ele guarda tudo em arquivos numa pasta.

## A pasta

Por padrão é `.timobot`, dentro da pasta da conta que roda o programa. Lá dentro:

- Um banco com as contas, sessões, convites, espaços e o histórico de quem mudou o quê.
- Um banco para cada espaço: bots, conversas, memórias, rotinas e páginas.
- As pastas de trabalho e os arquivos dos bots.
- As cópias de segurança.

O banco é um arquivo comum (SQLite). Não há servidor de banco separado nem nuvem nossa.

## Separação entre espaços

Cada espaço tem o próprio banco e a própria pasta. Quem não é do espaço não abre nenhum endereço dele. Perder o acesso fecha a tela na hora.

## Senhas e chaves

- Senha de conta vira um resumo embaralhado, que não dá para voltar.
- Chaves de IA, senhas do cofre e chaves de aplicativos ficam cifradas.
- O código de convite e o de sessão são guardados só como assinatura.

A chave que abre os cifrados fica na mesma máquina. A proteção vale contra quem só copia um banco, não contra quem controla o computador inteiro.

## Como uma mensagem vai e volta

1. Você escreve. O Timobot guarda no banco do espaço.
2. Ele monta o pedido: instruções do bot, regras, memórias e a conversa.
3. Manda para a IA daquele bot.
4. A resposta chega em pedaços, aparece na tela e fica guardada.
5. Se a IA pede uma ferramenta, quem executa é o Timobot, com a licença quando precisa.

O número de coisas que o bot sabe cresce com o tempo. O que é antigo pode sair das instruções, mas o bot consegue procurar.
