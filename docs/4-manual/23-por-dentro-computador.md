---
titulo: Como o computador é isolado
resumo: Por que o bot pode rodar programas sem alcançar o seu computador.
grupo: Por dentro
ordem: 3
personagem: azul caixa
procura: docker contêiner isolamento sandbox segurança rede terminal
---

A ideia é simples: a cabeça fica fora, as mãos ficam dentro. A IA conversa de fora. Tudo que ela **faz** no computador acontece numa caixa separada, sem as suas senhas.

## A caixa

Cada bot tem o seu contêiner, um computador virtual leve feito com o Docker. Dentro há Linux, área de trabalho, navegador, terminal, gerenciador de arquivos, Python e outras ferramentas.

A caixa:

- Não tem rede própria. A única saída passa por uma porta do Timobot, que confere o destino.
- Não alcança a sua rede local, a máquina onde o Timobot roda, serviços internos de provedores de nuvem nem endereços IPv6.
- O navegador abre sempre com a proteção interna ligada quando a página tem programa.
- Só grava na pasta de trabalho, na casa dos usuários dela e em pastas temporárias.
- Tem limite de memória (2,5 GB), de processadores (2) e de processos.
- Não abre porta para fora.

## Três usuários dentro

O terminal, a área de trabalho e o navegador rodam como usuários diferentes. Por isso um comando do bot não lê os cookies do navegador.

## O que passa pela pergunta

Comando que fica dentro da caixa roda direto. Comando que manda dados para fora (enviar, publicar, transferir) pede licença, mostrando o comando inteiro no cartão.

Assim que a tarefa lê um dado seu, a internet do terminal e da área de trabalho desliga na hora, e a pasta do bot fica marcada. Se a pasta já começar marcada na tarefa seguinte, a internet do terminal já começa desligada. Para religar, o bot pede a sua licença. O navegador dele continua, com as confirmações próprias.

Um segredo do cofre só pode ser liberado por quem administra o espaço, pelo aplicativo, e vale só para o comando mostrado. Se o comando informa endereços por extenso, a internet do terminal abre só para eles; sem destino por extenso, o cartão avisa que a internet fica aberta durante o comando. A regra **Sempre, só para ...** vale só para aqueles endereços, em comandos sem outros dados seus (e só de leitura depois de ler coisa de fora), e só em tarefa mandada por quem administra. Rotina conta como de quem escreveu por último o que ela faz. Comando com segredo não roda ao mesmo tempo que outros comandos do mesmo bot. Quando o comando termina, o segredo passa a contar como dado lido, conexões contam como leitura de fora e a internet do terminal desliga. Valores do cofre com 8 letras ou mais são cobertos em toda saída do terminal.

Na área de trabalho, mouse e teclado conferem a janela que está embaixo do ponto. No navegador e no terminal da tela (incluindo clique direito e do meio no terminal), o bot precisa usar a ferramenta própria ou pedir licença com foto; no arrastar a foto marca o destino. Atalhos do sistema pela tela são recusados.

## Limites honestos

- Contêiner não é uma máquina separada. Uma falha do sistema da máquina poderia atravessar.
- Um comando aprovado por você pode transformar um segredo antes de imprimir. A máscara na saída cobre valores com 8 letras ou mais como eles são.
- A pasta de trabalho é dividida entre o navegador, o terminal e a área de trabalho do mesmo bot. A área de trabalho e a pasta Documentos da caixa são essa mesma pasta.

Trate o computador do bot como o de um estagiário: não entregue a ele a conta que dá acesso a tudo.
