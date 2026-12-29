# Aparência do Timobot

A referência é o app do vídeo, medido em pixels. O que está aqui já existe em `app/web/src/estilo/base.css`; se um valor mudar lá, mude aqui.

## Ideia

Calmo e quase sem cor. A cor pertence aos personagens: é o que se move e o que se reconhece de longe. O resto (preto, branco, cinza) sai do caminho.

## Cores

| Uso | Claro | Escuro |
|---|---|---|
| Fundo da conversa | `#fcfcfc` | `#121212` |
| Lateral | `#f5f5f5` | `#171717` |
| Cartões, campo, menus | `#ffffff` | `#1b1b1b` |
| Balão do bot | `#f2f2f2` a `#ededed` | `#252525` a `#1f1f1f` |
| Balão da pessoa | `#2c2c2c` a `#1a1a1a` | `#f2f2f2` a `#e2e2e2` |
| Texto | `#1c1c1c`, secundário `#636363`, apagado `#757575` | `#f2f2f2`, `#a3a3a3`, `#868686` |
| Linhas | `#e6e6e6` | `#2a2a2a` |
| Azul (não lida, chave ligada, foco) | `#016ee4` | `#3b93f7` |
| Laranja (selo do bot principal) | `#fe9301` | igual |

A cor do bot aparece em três lugares: no personagem, no botão de enviar e na linha "Não lida". Verde, vermelho e âmbar só para resultado, erro e atenção.

**Cores dos personagens:** preto, marrom, vermelho, laranja, âmbar, verde, turquesa, azul, roxo, rosa e cinza. No escuro, o preto vira branco.

## Letra

Geist, com peso variável: texto normal 400, rótulos e botões 440, títulos 540. O corpo da conversa tem 15 px. Código em Geist Mono. As duas letras vão junto com o app, não vêm da internet.

## Medidas

| O quê | Valor |
|---|---|
| Lateral aberta / trilho / escondida | 280 / 88 / 0 |
| Coluna da conversa | 768 |
| Painel da direita | 320 (de 280 a 440) |
| Topo flutuante | 60 |
| Campo de mensagem | 44 de altura, canto 22 |
| Balão | canto 20; entre balões seguidos da mesma pessoa, os cantos que se encostam ficam quase retos |
| Cartões e janelas | canto 16 a 24 |
| Botões | pílula, 32 ou 36 de altura |

Espaços em múltiplos de 4. Sombra só no que flutua.

O botão aceita ícone antes do texto (`icone`) e depois dele (`iconeFim`). O de depois é só para a setinha de quem abre um menu.

## Movimento

- Rápido: 150 ms para passar o mouse e abrir menu, 230 ms para o campo crescer, 300 ms para painel.
- Curva que chega depressa e assenta devagar: `cubic-bezier(0.22, 1, 0.36, 1)`.
- Quem tem personalidade é o personagem, com física de mola. Botão e painel não pulam.
- Com "reduzir movimento" ligado no sistema, o app obedece.

## Jeito de escrever

- Português do Brasil, frase curta, sem travessão, sem jargão.
- Botão diz a ação: "Adicionar bot", "Permitir", "Executar agora".
- Erro diz o que houve e o que fazer, sem pedir desculpa.
- Nome técnico só dentro de "Ver detalhes técnicos".

## Regras

1. Uma ação principal por tela, em preto. As outras são cinza ou só contorno.
2. Nada de borda e sombra juntas no mesmo cartão, salvo em menu e janela.
3. Ícone sozinho sempre tem dica e nome para leitor de tela.
4. Tela vazia explica o que vai aparecer ali e oferece o primeiro passo.
5. O que ainda não funciona não aparece como se funcionasse.
6. Texto pequeno passa de 4,5 para 1 de contraste. No vídeo o cinza apagado é um pouco mais claro (`#8a8a8a`); escurecemos de propósito.
7. A mesma coisa tem um nome só. O navegador do bot se chama "computador" em toda a interface.
8. O cartão e o personagem contam a mesma história: a frase do que o bot está fazendo é uma só, e aparece igual na lista, no fim da conversa e no cartão.
9. Quando a pessoa precisa decidir, o que está em jogo aparece no próprio pedido: quem recebe, o que vai, e a foto da página com o botão marcado.

## Estados do computador na conversa

Para ver todos com dados inventados, abra o app com `?exemplo` no endereço: Nina, Lia e Max cobrem quase tudo.

**Cartão do navegador** (`CartaoNavegador.tsx`). Um por tarefa, sempre no fim da conversa.

| Estado | O que aparece |
|---|---|
| Ligando, ainda sem imagem | esqueleto do mesmo tamanho da imagem, para nada pular quando ela chega |
| Trabalhando | personagem, o que está fazendo, imagem da página se atualizando, "Abrir computador" |
| Esperando a pessoa | dobra para uma linha, em âmbar: "Parado, esperando você". O pedido vem logo abaixo |
| Pessoa no controle | "Você está no controle" e o botão principal vira "Devolver ao bot" |
| Computador desligado no meio | aviso no lugar da imagem: ele liga de novo na próxima ação |
| Pronto | uma linha, com sinal verde: "Navegou em 3 sites" e os nomes |
| Parado pela pessoa ou pelo app fechado | uma linha cinza, dizendo qual dos dois |
| Não abriu | uma linha com sinal vermelho e o motivo |

Se o bot voltar a navegar depois de escrever, o cartão reabre embaixo, no fim da conversa. Em grupo, o nome do bot vem em cima e cada um tem o seu.

**Pedido de licença** (`CartaoAprovacao.tsx`): o que vai acontecer; o motivo com cadeado, quando é a trava de dados que está perguntando; a foto, quando é no navegador; e "Permitir", "Por mais tempo", "Negar". Com um jeito só de esticar o sim, o menu vira um botão. Sem nenhum (compra), some. Depois da resposta, encolhe e diz qual foi: Permitida, Permitida nesta tarefa, Sempre permitida ou Negada. Quando ninguém clicou, diz também o que aconteceu: "Você escreveu" (o bot parou para ler, e aquilo não foi feito) ou "Sem resposta" (o pedido não vale mais, e como tentar de novo).

**Entrar numa conta** (`CartaoLogin.tsx`): primeira vez; senha que não funcionou, com o usuário já preenchido; enviando; e o app fora do ar, dito em português e sem perder o que foi digitado. Depois: Enviado, Você assumiu, Agora não, Você escreveu ou Sem resposta.

**Mensagem na fila** (`Conversa.tsx`): se o pedido aberto é de uma rotina ou de outro bot, a mensagem nova espera. A última linha da conversa diz isso com o personagem ao lado: "Lia lê isto assim que você responder ao pedido acima".

**Tela cheia** (`VisorComputador.tsx`): "Parar a tarefa" só existe enquanto há tarefa. Com um pedido em aberto, ela avisa que a resposta é na conversa.

Todos valem no escuro, no celular (390 de largura) e com "reduzir movimento".

## Decisões

| Data | Decisão | Por quê |
|---|---|---|
| 2026-12-24 | O navegador do bot aparece dentro da conversa, e não só no painel ao lado | é onde a pessoa já está olhando; a ideia veio do Muse |
| 2026-12-24 | O cartão acompanha o fim da conversa e dobra quando o bot começa a responder | a resposta não pode ficar embaixo de uma tela que se mexe |
| 2026-12-24 | Na conversa, foto a cada segundo e meio; vídeo só na tela cheia | o app costuma ser usado por túnel, numa máquina de 2 processadores; foto igual à anterior nem viaja |
| 2026-12-24 | Enquanto espera a pessoa, o cartão dobra | nessa hora o que importa é o pedido, e a foto da página já está nele |
| 2026-12-24 | "Por mais tempo" num menu, em vez de três botões | permitir uma vez é o caminho normal, e os outros não podem competir com ele |
| 2026-12-24 | "Guardar no cofre" já vem ligado, com a explicação embaixo | é o que quase todo mundo quer, e só guarda depois que o login funcionou |
| 2026-12-24 | Compra não mostra "Por mais tempo" | dinheiro se confirma uma vez de cada |
| 2026-12-24 | Âmbar para "esperando você" | já era a cor de atenção, e destaca sem parecer erro |
| 2026-12-24 | Escrever em vez de clicar faz o bot parar, ler, corrigir e pedir de novo | é o jeito natural de corrigir um pedido; antes a mensagem ficava na fila até ele vencer |
| 2026-12-24 | O sim só vale no botão, e o cartão volta quando ela responde "pode" por escrito | quem lê a frase é a IA, e não pode ser ela a decidir que foi um sim |
| 2026-12-24 | O pedido espera 30 minutos, e não 10 | a pessoa pode estar longe da tela, e o computador do bot fica na mesma página esse tempo todo |

---

# Telas da 1.0

Escrito em 2026-12-27. Vale para tudo que é novo: entrada, boas-vindas, equipe, "Para você", computador completo e os cartões novos.

## O que faz parecer melhor que os outros

Olhamos a tela dos concorrentes. Eles erram de dois jeitos: ou viram painel de controle (trilho com doze ícones, contador em tudo, abas dentro de abas), ou são tão genéricos que qualquer nome caberia. O Timobot ganha com quatro coisas, nesta ordem:

1. **Alguém em casa.** Em todo momento importante há um personagem reagindo ao que está acontecendo de verdade. Ele acompanha o campo onde a pessoa escreve, fecha os olhos na senha, dorme quando não há IA ligada. Nunca é enfeite: sempre conta algo.
2. **Nada some, tudo se transforma.** O personagem das boas-vindas é o mesmo que depois está na lateral. O cartão do computador cresce até virar o computador ao lado da conversa. Quem olha nunca se perde.
3. **Uma coisa por tela.** Uma pergunta, um botão preto. O resto espera a vez.
4. **Frase de gente.** "Somando as vendas por região", e não `python3 soma.py`. O técnico fica a um clique, para quem quer.

Continua valendo tudo de cima: quase sem cor, a cor é dos personagens, sem borda e sombra juntas.

## Palco

Lugar onde os personagens aparecem em pé, com a base cortada pela borda de baixo, em tamanhos diferentes, uns na frente dos outros. Peça pronta: `web/src/telas/entrada/Palco.tsx`. Usada em entrar, convite, nova senha, boas-vindas e nas telas vazias grandes. Regras:

- Sobem de trás da borda um por um, com mola, ao abrir. Quem sai desce pelo mesmo caminho.
- Todos olham para o ponto onde a pessoa está: o cursor do texto no campo com foco, ou o mouse.
- Campo de senha com foco: fecham os olhos. Um deles espia de vez em quando e fecha correndo quando a pessoa volta a digitar. Senha à mostra: olham para o outro lado.
- Erro: balançam a cabeça, uma vez. Deu certo: pulam.
- "Reduzir movimento": ficam parados, só trocam de expressão.
- Leitor de tela não ouve nada disso.

## Medidas das telas de entrada

| O quê | Valor |
|---|---|
| Título | `--titulo-grande`, aperto `--aperto-titulo`, até 3 linhas |
| Texto de apoio | 15 px, cor secundária, até 420 px de largura |
| Rótulo do campo | 13 px, peso médio, em cima, a 6 px |
| Campo e botão principal | 44 de altura, canto 12 no campo, pílula no botão, largura total |
| Entre campos | 14 |
| Linha de erro | 13 px, em vermelho, embaixo do campo; o espaço dela já existe, nada pula |
| Coluna | 380 no login, 440 nas boas-vindas |

## Entrar

Uma coluna centralizada no terço de cima: o rosto do Timo (56), "Entrar no Timobot da Acme", e-mail, senha com olho para mostrar, "Manter conectado" já ligado, botão "Entrar", e embaixo, discreto, "Esqueci a senha" (abre a explicação: quem administra manda um link; não há e-mail automático). A turma inteira espia pela borda de baixo da janela, de ponta a ponta. No celular a turma some quando o teclado abre.

Estados: vazio; preenchendo; enviando (o botão mantém a largura e troca o texto por pontinhos); e-mail ou senha errados (uma frase só para os dois casos, embaixo da senha, campo continua preenchido); muitas tentativas (diz a hora de voltar e conta para trás); conta suspensa; sem conexão com o servidor; sessão que acabou ("Sua sessão terminou. Entre de novo para continuar de onde parou", e volta para o mesmo lugar); já logado (vai direto).

## Boas-vindas

Tela cheia, dividida: à esquerda a pergunta, à direita o palco num painel com canto 24 e fundo `--fundo-palco`, a 12 px das bordas. O palco **não troca** entre as etapas: a turma vai crescendo, e é isso que conta a história. Em cima à esquerda, a marca pequena. Embaixo à esquerda, "Voltar" e a posição ("2 de 5") em texto pequeno. No celular o palco vira uma faixa de 220 em cima.

| Etapa | À esquerda | No palco |
|---|---|---|
| Conta | "Vamos começar por você." Nome, e-mail, senha (e o código, quando pedir) | Timo sozinho, grande. Conforme a pessoa escreve o nome, um balão dele diz "Oi, Marina!" |
| IA | "De onde vem a inteligência?" O que já está nesta máquina aparece pronto, com selo; embaixo, "Usar uma chave de API" | Timo dorme. Quando uma IA fica pronta, ele acorda e pula |
| Bots | "O que você faz?" Etiquetas de área, e logo abaixo os bots sugeridos, cada um com a chave de ligar | Cada bot ligado sobe e fica do lado do Timo, com o nome embaixo; desligou, desce |
| Computador | "Cada bot tem o próprio computador." O que dá para fazer, e o andamento da preparação | Uma janelinha de computador aparece no meio e vai se acendendo com o andamento; a turma olha para ela |
| Time | "Chame o seu time." Nome do espaço, link para copiar, papel | Círculos tracejados vazios entre os bots; cada pessoa que aceita aparece num deles, ao vivo |
| Pronto | Não tem tela: a turma pula e a conversa com o Timo abre, com a primeira tarefa sugerida | |

Tudo pode ser pulado menos a conta, e o que foi pulado fica num cartão "Falta pouco" na lateral, que some sozinho quando termina ou quando a pessoa fecha. Convidado passa só por conta e, se quiser, "O que você faz?".

## Espaços e pessoas

- **Trocar de espaço** é no bloco da pessoa, no pé da lateral: nome em cima, espaço embaixo, setinhas. O menu lista os espaços (cor, nome, não lidas), "Criar espaço do time", "Configurações" e "Sair".
- **Pessoa é redonda com iniciais; bot é personagem.** Nunca se confundem. Foto de pessoa também é redonda.
- **Conversa no espaço do time:** o que eu escrevo fica à direita, escuro. O que outra pessoa escreve fica à esquerda, em balão branco com contorno, com as iniciais ao lado e o nome em cima. Bot continua no balão cinza com o personagem.
- **Gente digitando** aparece na última linha, no mesmo lugar e jeito do bot trabalhando.
- **Equipe** (nos ajustes): uma lista só, com nome, e-mail, papel e "visto há 2 h". Convidar é um botão que abre uma linha com o link já copiado. Convites abertos ficam embaixo, com quanto falta para vencer.

## Para você

Uma linha fixa no topo da lista da lateral, com contador só quando há algo esperando. Abre uma página de uma coluna (720): primeiro "Esperando você", com o **mesmo cartão da conversa**, respondível ali; depois "Novidades", uma linha por item, com o personagem, a frase e a hora. Vazia: o Timo descansando e "Nada esperando por você."

## Computador completo

- **Ao lado da conversa** é o jeito normal: a conversa encolhe para 420 e o computador ocupa o resto, num quadro com `--sombra-janela` e canto 14 sobre o fundo da conversa. Abre crescendo de dentro do cartão. Tela cheia é um botão. No celular é sempre tela cheia.
- **Barra de cima (44):** personagem, "Computador da Nina", a frase do que ela está fazendo; no centro `Tela | Terminal | Arquivos`; à direita "Assumir controle", "Ensinar uma tarefa", menu e fechar.
- **Ponteiro com nome.** Quando o bot clica ou digita, um ponteiro na cor dele, com o nome numa etiqueta, desliza até o lugar e dá um toque. A pessoa vê o que ele está fazendo, não só o resultado.
- **Você no controle:** contorno de 2 px na cor do bot em volta da tela, "Você está no controle" e "Devolver". Se o bot pediu ajuda, o pedido fica escrito em cima da tela o tempo todo.
- **Dormindo:** personagem dormindo na frente da última imagem, apagada, e "Ligar". **Preparando pela primeira vez:** andamento com o passo em português.
- **Terminal:** Geist Mono 13, fundo `--fundo-terminal`, cores calmas. **Arquivos:** lista com ícone, nome, tamanho e data; arrastar para dentro envia; clicar abre a prévia ao lado.

## Cartões novos na conversa

| Cartão | Fechado | Aberto ou trabalhando |
|---|---|---|
| Terminal | uma linha: sinal, "Somou as vendas por região" e o tempo | as frases de cada passo em lista; tocar numa abre o comando e o fim da saída |
| Preciso de você | depois: "Você resolveu" e o recado | personagem esperando, o pedido, "Abrir computador" (preto) e "Não consigo agora" |
| Arquivos | | miniatura de verdade da primeira página, nome, tamanho, "Abrir" e "Baixar"; vários viram uma grade |
| Troca de IA | uma linha cinza: "O Claude chegou no limite. Continuei com o Codex. Volta às 18h40." | |

## Decisões da 1.0

| Data | Decisão | Por quê |
|---|---|---|
| 2026-12-27 | A turma de personagens é a cara da entrada, no lugar de foto, degradê ou ilustração | é o que o produto tem de próprio e ninguém mais tem igual |
| 2026-12-27 | O palco das boas-vindas é um só, e vai enchendo | continuidade: a pessoa vê o time dela nascer |
| 2026-12-27 | Computador ao lado da conversa, e não por cima dela | conversar e olhar ao mesmo tempo é o uso real |
| 2026-12-27 | Ponteiro com o nome do bot | é a diferença entre assistir a uma tela mexendo sozinha e ver alguém trabalhando |
| 2026-12-27 | Terminal em frases, comando escondido | quem usa não é programador |
| 2026-12-27 | Espaço do time tem conversa aberta para todos do espaço | uma regra só; o particular fica no espaço pessoal |
| 2026-12-27 | Molas só em personagem e no que nasce com ele | se tudo pula, nada chama atenção |
| 2026-12-28 | Botão "+" da lateral abre menu com "Novo bot" e "Novo grupo" quando já há dois bots | mantém um único ponto de criação sem poluir a lateral; com menos de dois bots, abre direto "Novo bot" |
| 2026-12-28 | Últimos passos do bot embaixo da tela do computador, com lista no centro e personagem embaixo | preenche o vazio abaixo da tela com o que o bot acabou de fazer; a outra composição (lista à esquerda e personagem à direita) cortava as frases no celular |
| 2026-12-28 | Passos sempre em frases de gente, citando o nome do site aberto | quem usa acompanha o trabalho de relance sem decifrar nome técnico de ferramenta |
| 2026-12-28 | Cartão com o texto inteiro antes de guardar memória, regra, habilidade, rotina ou bot novo depois de ler coisa de fora | a pessoa confere exatamente o que vai ficar guardado, sem precisar abrir detalhes técnicos |
| 2026-12-28 | Comando inteiro visível no cartão de permissão do terminal | esconder o comando atrás de um título deixava passar comandos diferentes do prometido |
| 2026-12-28 | Quebra de linha respeitada na resposta do bot | preserva listas curtas, poemas, endereços e mensagens prontas que a pessoa pediu para copiar |
| 2026-12-28 | Aviso "<bot> parou aqui." quando a pessoa interrompe uma resposta | deixa claro no histórico que o corte foi pedido pela pessoa, e não um erro silencioso |
