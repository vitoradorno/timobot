# Como o Timobot funciona por dentro

Para quem vai mexer no código, pessoa ou IA. Quem só usa encontra tudo no [manual](../4-manual). Os tipos em `app/compartilhado/` mandam sobre qualquer texto daqui.

Conferido com o código em 2026-12-29, versão 1.2.0.

## Em um desenho

```
 pessoa ── navegador ──► Timobot (um processo Node, porta 8466)
                          │  central: contas, convites, espaços, cópias, domínio
                          │  um espaço de cada vez: bots, conversas, rotinas, cofre
                          │
                          ├──► motor de IA: Claude Code, Codex, Antigravity ou API
                          │      a IA pede uma ferramenta ─► o Timobot executa, pergunta ou recusa
                          │
                          └──► computador do bot (um contêiner por bot, sem rede)
                                 soquete ─► corpo.py ─► tela, terminal, Chrome, arquivos
                                 única saída ─► filtro do Timobot ─► internet
```

**Cabeça fora, corpo dentro.** A IA roda na máquina, com a senha dela. O que ela faz acontece no contêiner, que não tem senha nenhuma.

## Pastas do código

```
app/
  bin/                programa `timobot` do terminal (ligar, cópias, atualizar, domínio)
  compartilhado/      tipos usados pelo servidor e pela tela
  servidor/
    index.ts          liga a central, o HTTP e o tempo real
    espaco.ts         monta tudo que um espaço precisa
    config.ts         pastas, porta, endereço e variáveis TIMOBOT_*
    vizinhanca.ts     de que usuário da máquina veio cada conexão
    central/          contas, sessões, convites, espaços, papéis, cópias, atualização, conferência, domínio
    rotas/            API de um espaço, um arquivo por assunto
    dados/            banco do espaço (node:sqlite) e migrações
    cerebro/          fila, instruções, balões, aprovações, segunda-ia/, recados.ts (corrigir no meio da tarefa), trava, grupos, aprendizado, reservas
    habilidades/      Skills: leitura de SKILL.md, conferência de segurança, importação, zip, pasta, biblioteca e chamadas com `/`
    motores/          claude, codex, antigravity (por acp/), api/ e simulado
    ia/               chaves de API e escolha de qual acesso usar
    mcp/              ferramentas que os bots enxergam
    computador/       navegador, terminal, área de trabalho, arquivos, gravação; caixa/ é o contêiner
    aplicativos/      catalogo/ (150 aplicativos), cliente MCP e entrada por OAuth
    documentos/       ler e criar Excel, Word, PowerPoint e PDF
    paginas/          kit das páginas, dados, versões e conferência
    canais/           Telegram e WhatsApp
    gatilhos/         o que acorda uma rotina além do horário: email*.ts, fila.ts, arquivo, canal, chamada, conferência, cota, encadeamento
    avisos/           notificações com o app fechado (Web Push e fluxo de avisos)
    rotinas.ts        agendador (Croner)
    cofre.ts          contas de sites, AES-256-GCM
  web/src/
    estado/           loja (zustand) em fatias, conta e endereço da tela
    telas/            uma pasta por área, incluindo skills/, conversa/ e celular/
    componentes/      peças; um .tsx e um .css para cada, incluindo ia/ e documento/
    avatar/           os personagens
  modelos/            36 bots prontos, um .json por bot
  testes/             testes automáticos, sem gastar IA
desktop/              aplicativo de computador em Electron (Windows, Mac e Linux)
celular/              aplicativo Android em Kotlin e orientações de iPhone
instalar/             instalador, servidor do time em Docker, Caddy
.github/              fluxos de conferência, publicação e montagem de computador e celular
```

## Onde ficam os dados

Em `~/.timobot` (ou `TIMOBOT_DADOS`), com permissão só para o dono.

- `central.db`: contas, sessões, convites, espaços, membros, inscrições de aviso e o histórico de quem mudou o quê. Senha com scrypt. Códigos de sessão, convite e redefinição guardados só como resumo.
- Um `timobot.db` por espaço, com índice de busca (FTS5) dentro. O primeiro espaço pessoal usa a raiz, porque a sessão do Claude depende da pasta. Os outros ficam em `espacos/<id>/`.
- Ao lado de cada banco: `bots/<id>/` (pasta de trabalho, que é o `/trabalho` do computador do bot), `biblioteca/`, `anexos/`, `computadores/` e `cofre.chave`.
- `copias/`: cópias de segurança.

## Quem pode o quê

| Papel | Pode |
|---|---|
| Membro | conversar, criar bots, rotinas e páginas, responder pedidos só "desta vez" |
| Administrador do espaço | também pessoas, chaves, aplicativos, cofre, canais e permissões; permitir "sempre", guardar conta no cofre pelo cartão de login e liberar segredo no terminal |
| Dono | também apagar o espaço e nomear outro dono |
| Administrador da instalação | contas, cópias, domínio, computador dos bots. É a primeira conta criada |

No servidor, `exigirPapel()`. Na tela, o que a pessoa não pode fazer não aparece, ou aparece só para leitura. No espaço do time todos veem os mesmos bots e conversas. Conversa particular mora no espaço pessoal.

## Segurança: as regras duras

**Porta de entrada** (`central/portaria.ts`, `central/roteador.ts`)

- Sem domínio, escuta só em `127.0.0.1` e recusa qualquer `Host` diferente de `localhost`. No Linux ainda confere de que usuário da máquina veio a conexão. Com domínio, aceita também aquele endereço, e só ele.
- Escrita vinda de outro site é recusada pelo `Origin`; leitura, pelo `Sec-Fetch-Site`. Cookie `HttpOnly`, `SameSite=Lax` e `Secure` quando a entrada é por https.
- Primeira conta sem código só quando a própria máquina é a única que alcança. Exposto, o código sai no terminal. Atrás de proxy sem `TIMOBOT_ENDERECO`, `/configurar` recusa com 403 e pede para definir o endereço.
- Erro de senha faz esperar cada vez mais, por conta e por endereço. Sair, trocar a senha, suspender e remover do espaço derrubam a sessão na hora, com a conexão ao vivo junto.
- Atrás de um proxy, o endereço que ele conta só vale se o proxy for da própria máquina ou estiver em `TIMOBOT_PROXY`.

**O que o bot não alcança**

- Nunca recebe terminal na máquina hospedeira. Claude Code roda com `--restricted` e lista fechada de ferramentas; Codex, preso na pasta dele.
- Senha do cofre e chave de API nunca voltam pela API, nem vão para a conversa, o registro ou a IA.
- O endereço das ferramentas (`/e/<espaço>/mcp/<código>`) leva um código que morre com a rodada e só atende processo da própria máquina.
- Variáveis com chave de API são tiradas do ambiente dos programas de IA: o uso sai da conta escolhida, nunca de uma chave esquecida.

**Página criada por bot**

- Abre em quadro isolado (`sandbox`, sem `allow-same-origin`) com política que não deixa carregar nem mandar nada para fora, somada ao cabeçalho `Connection-Allowlist: (response-origin)` (o navegador só fala com o próprio Timobot). Quem abre o endereço da página numa aba própria recebe uma casca sem script com `frame-src 'self'` e a página no quadro (`solta=1` avisa a `ponte.js`). O servidor sabe que o pedido é de um quadro pelo `Sec-Fetch-Dest`; sem ele (HTTP fora do localhost), pelo `quadro=1` que a tela põe em todo iframe, e a página que mesmo assim abrir sozinha volta para a casca antes de rodar qualquer coisa. `baixar=1` devolve a página como arquivo. SVG sai com `sandbox` sem script. A conferência `paginas/saidas.ts` vale na entrada única da `Biblioteca` (criar, atualizar, `guardarArquivo` de HTML/SVG e restaurar versão), e o kit inicial remove `RTCPeerConnection`, `webkitRTCPeerConnection`, `RTCDataChannel` e `WebTransport` sem deixar redefinir. Limite: a parte de chamada de vídeo do navegador (WebRTC) no Firefox e no Safari não obedece à ordem de rede.
- A conferência da página (`paginas/conferir.ts`) mantém a proteção interna do navegador ligada sempre que a página tem programa.
- Ela conversa com o app só por mensagem, para ler e guardar os próprios dados (`paginas/kit/ponte.js`).
- O endereço do item leva um passe assinado, com prazo, que só abre aquele item.

## Aprovações

`cerebro/aprovacoes.ts` decide nesta ordem: regra gravada por quem administra (a mais específica ganha), depois a revisão automática.

- **Passa direto:** ferramentas do próprio Timobot, arquivo na pasta do bot, comando que fica dentro do computador dele, busca (antes de ler dados), página pública e consulta em aplicativo.
- **Pergunta:** enviar, publicar, apagar, clicar em botão de site que confirma algo (quando o link aponta para outro site, o cartão confere e mostra o destino), usar a rede para mandar dados.
- **Alcance do sim:** `vez`, `tarefa` ou `sempre`. O servidor só aceita um que o cartão tenha oferecido. Membro permite só `vez`; `sempre`, guardar conta no cofre pelo cartão de login e liberar segredo são de quem administra. Compra é sempre `vez`: nenhuma regra libera. No terminal com segredo, o cartão mostra o comando inteiro e a regra **Sempre, só para ...** (`cofre_terminal:<nome>@<hosts>`) só aparece e só vale com host por extenso, sem outros dados da pessoa, sem envio após leitura de fora e em tarefa mandada por quem administra (`cerebro/quem-manda.ts`); regras antigas sem `@hosts` não valem.
- **Quem manda na tarefa:** a pessoa que escreveu; na rotina, quem escreveu por último o que ela faz (`rotinas.escrita_por`: nome, instruções, gatilho e conferência; mudar só o horário não conta); no pedido de outro bot, quem mandou nele. Iniciativa em espaço de time e contato de canal que não pode aprovar pedidos ficam sem ninguém, e aí a regra **Sempre** não vale.
- **Canais:** contato sem `podeAprovar` conversa com o bot, mas o que escreve vale como texto de fora (não vira memória nem regra). Pedido acima de 1.500 letras e liberação de segredo só se respondem no aplicativo. Contato de grupo nunca aprova.
- Pedido sem resposta vence em 30 minutos. A foto da página fica só na memória e some com a resposta.
- **O sim só vale no botão.** Escrever na conversa interrompe a vez, vence o cartão e o bot lê, corrige e pede de novo.
- Vários bots esperando ao mesmo tempo aparecem juntos em **Para você**.

**Esperar sem perder a ação.** O Claude Code desiste de uma ferramenta calada por cinco minutos e tenta de novo, o que fazia a mesma ação aparecer em dois cartões. Por isso o servidor de ferramentas vai com limite de duas horas e manda sinal de vida a cada 15 s. Se o motor desistir mesmo assim, o cartão vence na hora e um sim atrasado não executa nada.

**Segunda IA conferindo ações.** Em `cerebro/segunda-ia/{politica,juiz,revisora,indice}.ts`, ligada em `cerebro/aprovacoes.ts`. Tem três modos em `Preferencias.segundaIa` (padrão `"avisar"`): `"desligada"`, `"avisar"` (mostra a opinião no cartão enquanto a pessoa decide) e `"decidir"` (pode liberar sozinha ações da lista curta; o resto continua perguntando).

- **Ordem:** a segunda IA só é chamada depois das regras fixas. Regra que nega recusa na hora, e leitura pura (`ehAcaoDeLeitura`) nunca vai para ela. Depois da resposta, as regras e o modo são conferidos de novo, porque podem ter mudado na espera.
- **Arquivo do bot:** a revisora recebe `pasta do bot/notas.md`, nunca o caminho do disco, e caminho de fora chega marcado como tal. Atalho (symlink) no meio do caminho nunca passa sozinho.
- **O que pode passar sozinho no modo `"decidir"` (`podeAutoLiberar`):** só quando não há regra explícita `perguntar` nem proibição fixa: `Write`, `Edit` e `WebFetch` dentro do mesmo limite da revisão automática; cliques com rótulo de filtro, busca ou rascunho, no mesmo site (só o clique: preencher campo ou ir para outro site pede cartão); e ações estreitas de aplicativo conectado (`create draft/folder/task/label/event/page/document`, `update task/event/page/draft`, `rename folder/file`, `add label`, `append`, `copy`, `duplicate`) só com campos conhecidos como locais (`CAMPOS_LOCAIS`: título, texto, datas, prioridade, pasta), em todos os níveis; campo desconhecido, e-mail ou endereço no meio dos dados pede cartão, e ação que o aplicativo marca como destrutiva também. Quando libera, grava um cartão já permitido com a opção "Perguntar da próxima vez" (`POST /permissoes/perguntar-de-novo`).
- **O que nunca passa sozinho (`regraFixaProibeLiberacao`):** compra ou pagamento (`semRegra`), tarefa sob trava de dados (`comDados`), ação com `motivo` explícito, consulta que precisou ocultar dado (`[oculto]`), ações `cofre:`, `cofre_terminal:`, `guardar:`, `saida:`, `terminal:` e `mesa:`, nomes de ação ou botão com palavras de pagamento, segredo, exclusão, publicação, envio, permissão, instalação ou confirmação de compromisso, e texto que tenta mandar ignorar regras ou convencer a revisora (`tentaConvencer` já devolve `"perigosa"` sem chamar IA).
- **Regra "sempre" depois de ler conteúdo de fora:** o que já tinha passe livre continua passando, salvo quando a segunda IA está ligada, a tarefa leu conteúdo de fora e a ação muda algo fora da máquina (`mudaForaDaMaquina`: navegador, saída, terminal, área de trabalho, cofre ou escrita em aplicativo). Nesse caso ela confere antes, e só se achar `"perigosa"` o pedido volta a mostrar cartão para a pessoa (sem oferecer outro `"sempre"`).
- **Prazos e limite:** espera até **10 s** (`ESPERA_SEGUNDA_IA_MS`) antes de abrir o cartão quando vai decidir ou conferir regra `"sempre"` após leitura de fora; no total tem **30 s** (`PRAZO_SEGUNDA_IA_MS`) para responder, inclusive com o cartão já na tela (sem resposta, fica indisponível). Limite de **6 consultas por tarefa** (`LIMITE_CONSULTAS_POR_TAREFA`); a mesma ação na mesma rodada reaproveita a opinião pelo hash, e resposta fora do JSON estrito `{veredito, motivo}` (até 160 caracteres, sem chaves repetidas) tem até 2 tentativas dentro do prazo.
- **Escolha da revisora e uso:** escolhe o modelo mais barato preferindo **outro fabricante** diferente do bot e, dentro do mesmo grupo, chave de API ativa antes de motor CLI (`antigravity` só revisa bots do próprio Antigravity; `simulado` nunca entra). Se a primeira IA falhar, estiver sem cota ou tentar usar ferramenta, tenta uma segunda (`TENTATIVAS = 2`). Cada consulta é gravada em `rodadas` com `origem: "segunda_ia"`, atribuída à pessoa que pediu a tarefa.

## A trava depois de ler dados

`cerebro/trava.ts`. O golpe comum contra um bot é um e-mail ou uma página que manda copiar algo da pessoa e abrir um endereço com aquilo dentro. A tarefa que leu dado da pessoa perde o passe livre.

- **Conta como dado lido:** resposta de aplicativo, anexo, site com conta no cofre, site em que a pessoa entrou com as próprias mãos, arquivo da pasta do bot e segredo do cofre usado no terminal. A pasta do bot lembra: um arquivo que nasceu desses dados conta de novo em outra tarefa.
- **Volta a pedir licença:** site novo (inclusive `web_ler` no motor de API, pela mesma decisão de `WebFetch`), pesquisa na web que não seja comum (`computador_abrir` sem `!bang`/barra inicial nem exceção para duckduckgo.com e `WebSearch` fora de `--allowedTools` do Claude, com alcance "Pesquisas, nesta tarefa"; `pesquisaComum` em `computador/navegacao.ts` deixa passar até 120 letras, sem número longo, e-mail, endereço, `!` nem código), escrever, clicar, escolher ou voltar fora da fonte, agir num aplicativo e testar conferência de rotina. Assim que a tarefa lê um dado da pessoa, ou quando a pasta do bot já começa marcada, a internet do terminal e da área de trabalho fica desligada.
- **Segredos no terminal** (`computador/terminal.ts`): só quem administra o espaço libera, e só pelo aplicativo. Com hosts por extenso no comando, a internet do terminal abre só para eles (`caixa/internet.ts`); sem destino por extenso, o cartão avisa que a internet fica aberta durante o comando. Comando com segredo não roda em paralelo com outro comando do mesmo bot (inclusive entre rodadas). Quando termina, o segredo passa a contar como dado lido, conexões marcam leitura de fora e a internet do terminal desliga. Valores do cofre com 8 letras ou mais são cobertos em toda saída do terminal.
- **Já nasce liberado** o site que a pessoa escreveu num pedido curto. Em rotina, não.
- **Duração e alcance:** dura a tarefa e continua valendo por **24 horas** naquela conversa, gravado no banco, mesmo se o Timobot reiniciar. Num grupo, vale para todos os bots do grupo. Bot chamado por outro herda o que o outro leu, e devolve o que leu.

**Guardar também é uma porta.** Memória, regra, guia, rotina (criar, mudar ou excluir), criar bot e apagar memória ou regra passam por `mcp/ferramentas/guardar.ts`: parece senha ou chave, recusa e aponta o cofre; o que a pessoa ditou passa direto, mas endereços e números são comparados inteiros (sem `includes`) e se o bot acrescentou palavra, número ou endereço ou tirou um "não", ele pergunta; apagar rotina, memória ou regra depois de ler coisa de fora sempre mostra cartão; acima de 6.000 caracteres divide em partes. Em rotina, sem ninguém para responder, recusa e o bot conta na resposta.

## Computador do bot

`servidor/computador/`. Um contêiner por bot (`caixa/`), que dorme depois de 10 minutos parado. No máximo três ligados, contando todos os espaços.

- **Dentro:** Debian 13, área de trabalho com três programas na barra (Chrome ou Chromium, arquivos e terminal), Python com as bibliotecas de planilha, documento e gráfico, Node, ffmpeg e fontes. PDF abre no Chrome. Planilha, documento e apresentação são feitos por código, e `para-pdf` transforma .docx, .md, .csv e .html em PDF. Página (.html) e desenho (.svg) da pasta nunca abrem no Chrome: rodariam script com a internet dele.
- **Montagem** (`caixa/docker.ts`): na própria máquina, em duas partes. A base tem tudo que quase não muda; por cima vêm o Chrome e o nosso código. A imagem nova só entra no lugar da antiga depois de uma prova: uma caixa descartável liga, abre tudo que está na barra e confere que a tela tem desenho. Depois de atualizar o Timobot ela se prepara sozinha, e a cada 14 dias o Chrome é renovado quando nenhum computador está ligado.
- **Queda:** a tela, o gerenciador de janelas e a barra voltam sozinhos (`imagem/escritorio.py`). Se a tela não abre, quem assiste vê o motivo e **Tentar de novo**, e um Chrome que parou de responder é aberto outra vez.
- **`corpo.py`:** programa pequeno, sem dependência, que liga tudo e atende por um soquete: comando, terminal, tela, mouse, teclado, janelas e o controle do Chrome.
- **Sem rede** (`--network none`). A única saída é outro soquete, que dá no filtro do app: internet sim (ou restrita aos hosts liberados de um comando com segredo); rede local, máquina hospedeira, metadados de nuvem e IPv6, não.
- **Mouse e teclado na área de trabalho** (`mesa-acoes.ts`): vale a janela que está embaixo do ponto. No navegador e no terminal da tela (incluindo clique direito e do meio no terminal), o bot usa a ferramenta própria ou pede licença com foto; no arrastar a foto marca o destino. Atalhos do sistema (`alt+F2`, `ctrl+alt+*`, `super`/`meta`, `alt+space`) são sempre recusados.
- **De quem é o ponto:** `imagem/ponto.py` pergunta direto ao X qual janela está embaixo do ponteiro (o `xdotool` devolve zero com um menu aberto). O gerenciador de janelas põe cada uma numa moldura, então vale a janela que é filha dela; menu solto é de quem tem o mesmo prefixo de número. Sem dono conhecido e com o navegador aberto, conta como navegador.
- **Cartão vivo na conversa** (`NavegacaoDaTarefa`): um por tarefa, para navegador e área de trabalho. Frase curta entre duas ações na tela vira legenda dele (`cerebro/narracao.ts`); pergunta, valor, link, lista e texto comprido continuam sendo mensagem.
- **Proteção do navegador:** sempre ligada quando a página tem programa.
- **Limites:** 2,5 GB de memória, 2 processadores, 512 processos, sem privilégio, sistema só leitura fora de `/trabalho`, `/home` e temporários.
- **Três usuários:** o navegador, o terminal e a área de trabalho não leem os arquivos particulares um do outro.
- **Tela ao vivo** por noVNC, com o servidor filtrando o que quem assiste pode mandar. Só quem assumiu o controle mexe.
- **Sem Docker:** volta para um navegador na máquina (`playwright-core`), com o mesmo filtro, sem terminal nem programas.

**Entrar numa conta.** O bot abre a tela de login e chama `computador_entrar`. Ele nunca digita senha: `computador_digitar` recusa campo de senha, de código e de cartão. O servidor preenche a página com o bot parado, só em https e só no site da conta, e responde apenas se entrou ou não. A conferência se repete dentro da página, no instante de preencher.

**Ensinar uma tarefa** (`gravacao.ts`). Observa cliques, digitação e páginas enquanto a pessoa faz, com uma foto por passo. Campo de senha não é gravado. No fim, vira um guia.

## Motores

Interface em `motores/tipos.ts`. Todos recebem o mesmo pedido e devolvem os mesmos eventos: texto, passo, uso, limite, erro.

| Motor | Como conversa | Acesso |
|---|---|---|
| `claude` | processo do Claude Code vivo entre mensagens, por linhas de JSON | conta da máquina ou chave da Anthropic |
| `codex` | `codex exec --json`, um processo por vez, retomando a conversa | conta da máquina ou chave da OpenAI |
| `antigravity` | protocolo ACP com o programa do Google; experimental | só conta da máquina |
| `api` | laço próprio, direto no provedor | chave da Anthropic, OpenAI, Gemini, OpenRouter ou endereço compatível |
| `simulado` | de mentira, para testes (`TIMOBOT_SIMULADO=1`) | nenhum |

**De quem é a IA.** A conta logada na máquina só vale no espaço pessoal de quem administra a instalação. O resto usa chave. Não há botão de entrar com a conta do Claude em lugar nenhum, porque as regras da Anthropic não deixam.

**Correções durante a tarefa.** O método `orientar(rodadaId, recado)` devolve verdadeiro quando aceita a entrega. Só o evento `recado` confirma a leitura daquele identificador. Se a rodada termina sem confirmação, o servidor devolve a mensagem à fila, salvo cancelamento explícito da pessoa. Claude confirma pelo eco e espera até 1,5 s quando o resultado chega antes dele. A API inclui as correções após os resultados das ferramentas. O Antigravity nativo a partir de 1.5.0 aguarda também os prompts adicionais. Codex exec e versões incompatíveis do ACP recusam e o servidor retoma. No simulado, use `/demorar`.

**Conversas e troca de IA.** Claude e Antigravity separam processos por bot, conversa e credencial. A sessão pertence também ao motor. Trocar a IA na conversa muda motor, modelo ou esforço do bot (`PATCH /bots/:id`) a partir da próxima resposta; ao voltar para uma IA, a sessão recebe só o que ainda não viu. O esforço (`low`, `medium`, `high`, `xhigh`, `max`, em `motores/esforco.ts`) acompanha a troca e a reserva, descendo ao nível compatível mais próximo sem subir.

## Conversas

Cada bot tem a conversa principal (que usa o próprio id do bot e recebe canais, rotinas, iniciativa e pedido de outro bot) e pode ter várias conversas extras (`dados/conversas.ts` e `rotas/conversas.ts`), gravadas na tabela `conversas` com id `c_` seguido de 16 caracteres hexadecimais.

- A conversa extra nasce junto com a primeira mensagem (`POST /bots/:id/conversas`). Pode ser renomeada, fixada, arquivada ou apagada (`PATCH` e `DELETE /conversas/:id`); arquivar e apagar são recusados enquanto há tarefa rodando nela.
- O título nasce provisório pelo começo do texto (ou "Nova conversa" se parecer segredo) e, após a primeira resposta concluída, pode ser melhorado pela IA (`cerebro/titulo-conversa.ts`) quando a pessoa não o editou à mão.
- Duas conversas do mesmo bot podem trabalhar ao mesmo tempo, cada uma com sua fila, leitura, rascunho e sessão de motor; o computador continua sendo um só por bot.

**Reserva** (`cerebro/reservas.ts`). O motor respondeu "limite" ou "sem login" antes de escrever: passa para o próximo da fila, com um cartão. Se já tinha escrito ou mexido em algo, mostra onde parou e pergunta. Volta sozinho quando o limite zera.

**Retomada** (`cerebro/retomada.ts`). Cada sessão sabe até que mensagem viu. O que veio depois, dito por colegas, outros bots, rotinas ou outra IA, entra no começo da próxima mensagem. É o que faz os bots do grupo se ouvirem e o que permite trocar de IA no meio.

### Detalhes do Claude Code que custaram a descobrir

- A pasta de trabalho precisa ser sempre a mesma, senão a conversa anterior não é achada.
- Tirar do ambiente todas as variáveis que começam com `CLAUDE`.
- Interromper é um pedido de controle; se não parar em 3 s, encerra o processo. A vez interrompida ainda solta um resto e só então termina: a próxima mensagem espera esse fim, senão recebe a resposta errada.
- Aplicativos da conta só com a busca de ferramentas ligada: carregar todos de uma vez custou 850 mil tokens para responder "ok".
- Opções exatas em `motores/claude.ts`; as do Codex, em `motores/codex.ts`.

## O que o bot recebe

Instruções, nesta ordem: quem é o Timobot e o jeito de falar; nome, resumo e instruções do bot; regras; memórias; skills ligadas ao bot (só nome, apelido, descrição e se é importada, até 100 skills ou 32 KB, fora as marcadas como só manuais); referências; colegas; como usar cada ferramenta e aplicativos ligados. O que muda a cada vez (data, hora, origem, rotinas, citação, anexos, pedidos deixados sem resposta e o que aconteceu enquanto isso) vai no começo da mensagem, para não estragar o cache.

Quando a pessoa escreve `/apelido` na mensagem, `habilidades/chamada.ts` abre até 3 skills ligadas para aquela rodada como referência, sem alterar regras, permissões nem a trava de dados; skill importada marca leitura de fora. Texto vindo de fora ou rotina nunca abre skill.

Enquanto o bot trabalha numa conversa, uma nova mensagem da mesma pessoa vira recado no meio da tarefa (`cerebro/recados.ts`), passando pelos estados `pendente`, `entregue` e `lida`. Se o motor não aceitar ou cair antes de confirmar, a mensagem volta para a fila (e recados pendentes são retomados ao religar o servidor).

Balões: cada parágrafo curto vira um balão. Lista, tabela e código ficam junto do parágrafo que os apresenta.

## As 42 ferramentas do bot

Em `mcp/ferramentas/`, servidas por MCP. O motor `api` usa as mesmas, sem passar pela rede.

| Assunto | Ferramentas |
|---|---|
| Perguntar e avisar | `perguntar`, `notificar`, `ficar_quieto`, `pedir_permissao` (interna) |
| Rotinas | `criar_rotina`, `editar_rotina`, `excluir_rotina`, `listar_rotinas`, `listar_contas_email`, `testar_conferencia` |
| Memória e regras | `lembrar`, `esquecer`, `procurar_memoria`, `listar_memorias`, `adicionar_regra`, `remover_regra` |
| Skills | `criar_habilidade`, `ler_habilidade` |
| Páginas e documentos | `criar_pagina`, `atualizar_pagina`, `pagina_dados`, `guardar_arquivo`, `documento_ler`, `documento_criar` |
| Outros bots | `listar_bots`, `criar_bot`, `falar_com_bot`, `passar_a_vez` |
| Navegador | `computador_abrir`, `_ler`, `_clicar`, `_digitar`, `_entrar`, `_escolher`, `_rolar`, `_voltar`, `_foto` |
| Área de trabalho e terminal | `computador_terminal`, `_tela`, `_mouse`, `_teclado`, `_ajuda` |

Somam-se as ferramentas dos aplicativos que a pessoa ligou para aquele bot.

## Aprender com a conversa

`cerebro/aprendizado.ts` e `curadoria.ts`. Quando a conversa sossega, uma chamada curta e sem ferramentas lê o que a pessoa escreveu e propõe o que guardar. Fato e preferência entram com histórico e botão de desfazer. Mudança no jeito de trabalhar vira ideia em **Para você**. Texto de site, anexo, aplicativo e canal não conta. Uma vez por semana, outra passada junta repetidas e arquiva o que não é usado.

## Rotinas

`rotinas.ts` e `gatilhos/`. Gatilhos disponíveis:

- **Horário** (`horario.ts`), com cron de 5 campos e fuso IANA. Horário perdido com o app desligado roda uma vez na volta, se o atraso for menor que 12 horas.
- **Fim de outra rotina** (`encadeamento.ts`), quando a rotina anterior termina bem.
- **Arquivo novo** na pasta do bot (`arquivo.ts`), ignorando o que o próprio bot escreveu.
- **Mensagem em canal** (`canal.ts`), para contatos permitidos no Telegram ou WhatsApp.
- **E-mail recebido** (`email.ts`, `email-conexao.ts`, `email-imap.ts`, `email-conteudo.ts`): mantém uma conexão IMAP por conta em uso (IDLE com consulta periódica de 2 minutos), filtra por pasta, remetente, assunto, trecho do corpo e presença de anexo, bloqueia loop acima de 10 e-mails da própria conta por hora e limita o download integral a 30 MB.
- **Endereço chamado de fora** (`chamada.ts`): código secreto de 32 letras conferido por hash, corpo até 256 KB e limite de 60 chamadas por hora.

**Fila em disco e deduplicação (`gatilhos/fila.ts`).** Entregas de e-mail e chamada externa são gravadas no SQLite (`gatilhos_fila` e `gatilhos_vistos`) na mesma transação, para nada se perder em caso de rotina ocupada, falta de cota ou reinício. Se a execução falhar antes de virar conversa, o consumidor tenta de novo com espera crescente de **1, 5, 15 e 30 minutos**. Em rajada de e-mails (mais de 10 na fila ou dentro de 1 minuto), agrupa numa única tarefa as que cabem no resumo, e as outras ficam na fila para a próxima. Entrega nova não fura a espera de quem falhou. Uma chamada repetida com chave de idempotência é lembrada por **7 dias** (`TTL_CHAMADA_DIAS = 7`; sem chave, corpo igual em 60 s conta uma vez); para e-mail e demais marcas da fila, o prazo é de **14 dias** (`TTL_VISTOS_DIAS = 14`).

Uma conferência sem IA pode rodar antes: página pública ou comando no computador do bot. A conferência só lê (comando que envia é recusado), e testar a conferência segue a trava de dados (página nova pergunta, comando roda sem internet). Três falhas seguidas pausam a rotina.

## Versão nova e atualização

Em `servidor/central/` (`publicacao.ts`, `atualizacao-da-tela.ts`, `atualizacao.ts`, `conferir.ts`) e `rotas/instalacao.ts`. É o que alimenta a tela de Instalação e os comandos `timobot atualizar` e `timobot conferir`.

- **Consulta de versão:** olha a última publicação no GitHub (por `TIMOBOT_REPOSITORIO` ou pelo campo `repositorio` no `package.json`), no máximo uma vez por dia quando a procura automática está ligada. Repositório particular aceita chave do GitHub colada na tela (cifrada com AES-256-GCM e chave derivada do cofre), `TIMOBOT_CHAVE_DE_ATUALIZACAO` ou `gh auth token`.
- **Modos de atualização:** `clique` (instalação padrão em `~/.timobot-app`), `aplicativo` (app Electron; com `TIMOBOT_APLICATIVO_SE_ATUALIZA=1` o próprio app cuida das versões), `docker` e `arquivo`.
- **Troca segura:** ao atualizar pela tela, avisa se há bots trabalhando, baixa o `.tgz` conferindo o `.sha256` e lança `timobot atualizar` fora do serviço (`systemd-run --user` no Linux ou processo destacado). O comando faz cópia dos dados, ensaia a versão nova numa porta livre com `TIMOBOT_ENSAIO=1`, adianta a imagem do computador, troca os atalhos `atual` e `anterior` e volta sozinho para a versão e os dados anteriores se a nova não responder em `/api/saude`. O andamento fica gravado em `atualizacao/andamento.json`. Uma trava em disco (`atualizacao/troca.db`) impede duas trocas ao mesmo tempo, e `timobot voltar` confere a pasta da versão antiga antes de trocar.
- **Conferência (`GET /instalacao/conferir`):** verifica versão, serviço, resposta na porta, Docker e computador dos bots, espaço em disco, memória, programas de IA na máquina, endereço/HTTPS/validade do certificado (além de sugestão com Tailscale quando presente) e idade da última cópia de segurança.

## Endereços

| O quê | Endereço |
|---|---|
| Central | `/api/...` |
| Espaço | `/e/<espaço>/api/...` |
| Tempo real | `/e/<espaço>/ws` |
| Tela e terminal do computador | `/e/<espaço>/ws/computador/<bot>/tela` e `/terminal` |
| Ferramentas da rodada (MCP) | `GET/POST /e/<espaço>/mcp/:codigo` |
| Arquivo ou página | `GET /e/<espaço>/arquivos/:itemId`, `/arquivos/:itemId/`, `/arquivos/:itemId/*` |
| Rotina chamada de fora | `POST /e/<espaço>/gatilhos/:codigo` |
| Telas | `/entrar`, `/comecar`, `/convite/<código>`, `/redefinir/<código>`, `/e/<espaço>`, `/e/<espaço>/c/<conversa>`, `/e/<espaço>/paravoce`, `/e/<espaço>/skills` |
| Exemplo com dados inventados | `/?exemplo` |
| Todos os personagens | `/laboratorio.html` |

Erro sempre vem como `{ "erro": "frase clara em português" }`.

### Rotas da central (`/api/...`)

| Família | Caminhos |
|---|---|
| Entrada e convites | `GET /saude`, `GET /inicio`, `POST /configurar`, `POST /entrar`, `POST /sair`, `GET/POST /convites/:codigo`, `POST /convites/:codigo/aceitar`, `GET/POST /redefinir/:codigo` |
| Conta e sessões | `PATCH /conta`, `POST /conta/senha`, `PATCH /conta/comeco`, `PUT/DELETE /conta/foto`, `GET /contas/:id/foto`, `GET/DELETE /conta/sessoes`, `DELETE /conta/sessoes/:id` |
| Espaços e pessoas | `GET/POST /espacos`, `PATCH/DELETE /espacos/:id`, `GET /espacos/:id/pessoas`, `PATCH/DELETE /espacos/:id/pessoas/:contaId`, `GET/POST /espacos/:id/convites`, `DELETE /espacos/:id/convites/:conviteId` |
| Instalação | `GET/PATCH /instalacao`, `GET /instalacao/contas`, `PATCH /instalacao/contas/:id`, `POST /instalacao/contas/:id/link-de-senha`, `GET /instalacao/auditoria`, `GET /instalacao/computador`, `POST /instalacao/computador/preparar`, `GET/PUT/DELETE /instalacao/endereco`, `POST /instalacao/endereco/conferir`, `POST /instalacao/endereco/desistir`, `GET/POST /instalacao/copias`, `GET/PATCH /instalacao/versao`, `POST /instalacao/versao/procurar`, `POST /instalacao/versao/atualizar`, `GET /instalacao/conferir` |

### Rotas do espaço (`/e/<espaço>/api/...`)

| Família | Caminhos |
|---|---|
| Estado, busca, uso e Para você | `GET /estado`, `PATCH /preferencias`, `GET /busca`, `GET /busca/mensagens`, `GET /uso`, `GET /paravoce`, `GET /paravoce/resumo`, `POST /paravoce/:id/util` |
| Bots e modelos | `PUT /bots/ordem`, `POST /bots`, `PATCH/DELETE /bots/:id`, `POST /bots/:id/parar`, `POST /bots/:id/principal`, `GET /bots/:id/atividade`, `GET /bots/:id/exportar`, `GET /modelos`, `GET /modelos/:id`, `POST /modelos/:id/importar`, `POST /importar` |
| Conversas, mensagens e grupos | `GET/POST /bots/:id/conversas`, `GET/PATCH/DELETE /conversas/:id`, `GET/POST /conversas/:id/mensagens`, `POST /conversas/:id/digitando`, `POST /conversas/:id/refazer`, `POST /conversas/:id/parar`, `POST /conversas/:id/lida`, `POST /conversas/:id/nao-lida`, `PUT /conversas/:id/rascunho`, `POST /mensagens/:id/reacao`, `POST /mensagens/:id/resposta`, `POST /mensagens/:id/decisao`, `POST /mensagens/:id/login`, `GET /mensagens/:id/foto`, `POST /mensagens/:id/ajuda`, `POST /grupos`, `PATCH/DELETE /grupos/:id`, `POST /secoes`, `PATCH/DELETE /secoes/:id` |
| Skills | `GET/POST /skills`, `GET/PATCH/DELETE /skills/:id`, `PUT /skills/:id/bots/:botId`, `GET /bots/:id/skills`, `GET /skills/prontas`, `POST /skills/prontas/:apelido`, `GET /skills/catalogo`, `POST /skills/importar`, `POST /skills/importar/confirmar`, `GET /skills/:id/versoes`, `GET/POST /skills/:id/versoes/:n`, `GET /skills/:id/arquivo.zip`, `GET /skills/:id/apoio` |
| Conhecimento do bot | `GET /bots/:id/conhecimento`, `PATCH /bots/:id/perfil`, `GET /bots/:id/revisoes`, `POST /revisoes/:id/:acao`, `POST /bots/:id/memorias`, `PATCH/DELETE /memorias/:id`, `POST /bots/:id/habilidades`, `PATCH/DELETE /habilidades/:id`, `POST /bots/:id/referencias`, `PATCH/DELETE /referencias/:id` |
| Rotinas e e-mail | `GET/POST /bots/:id/rotinas`, `PATCH/DELETE /rotinas/:id`, `GET /rotinas/:id/execucoes`, `POST /rotinas/:id/rodar`, `POST /rotinas/:id/testar-conferencia`, `POST /rotinas/testar-conferencia`, `POST /rotinas/:id/regenerar-chamada`, `POST /rotinas/interpretar-horario`, `GET/POST /contas-de-email`, `PATCH/DELETE /contas-de-email/:id`, `POST /contas-de-email/:id/testar`, `GET /contas-de-email/:id/pastas`, `POST /contas-de-email/:id/previa` |
| Computador, arquivos e gravações | `GET /bots/:id/computador`, `POST /bots/:id/computador/ligar`, `POST /bots/:id/computador/desligar`, `POST /bots/:id/computador/controle`, `GET/PUT /bots/:id/computador/transferencia`, `POST /bots/:id/computador/entrada`, `GET /bots/:id/computador/foto`, `GET /bots/:id/computador/video`, `GET/DELETE /bots/:id/computador/dados`, `GET/POST/PATCH/DELETE /bots/:id/arquivos`, `GET /bots/:id/arquivos/baixar`, `POST /bots/:id/arquivos/pasta`, `GET /bots/:id/arquivos/previa`, `POST /bots/:id/computador/gravacao`, `GET/DELETE /gravacoes/:id`, `POST /gravacoes/:id/parar`, `GET /gravacoes/:id/fotos/:n` |
| Biblioteca, documentos e anexos | `GET /biblioteca`, `PATCH/DELETE /itens/:id`, `GET /itens/:id/dados`, `GET/PUT/DELETE /itens/:id/dados/:chave`, `GET /itens/:id/versoes`, `POST /itens/:id/versoes/:numero/restaurar`, `GET /itens/:id/previa`, `POST /anexos`, `GET /anexos/:id`, `GET /anexos/:id/previa` |
| Motores e chaves | `GET /motores`, `POST /motores/atualizar`, `POST /motores/antigravity/entrar`, `POST /motores/antigravity/concluir`, `POST /motores/antigravity/cancelar`, `GET/POST /chaves`, `PATCH/DELETE /chaves/:id`, `POST /chaves/:id/testar` |
| Aplicativos e canais | `GET/POST /conectores`, `GET /conectores/registro`, `POST /conectores/descobrir`, `GET /conectores/retorno`, `POST /conectores/:id/cancelar`, `POST /conectores/:id/entrar`, `POST /conectores/:id/atualizar`, `POST /conectores/:id/desconectar`, `DELETE /conectores/:id`, `GET/POST /canais`, `PATCH/DELETE /canais/:id`, `GET /canais/:id/contatos`, `PATCH /contatos/:id` |
| Permissões, cofre e avisos | `GET/POST /permissoes`, `POST /permissoes/perguntar-de-novo`, `DELETE /permissoes/:id`, `GET/POST /cofre`, `PUT/DELETE /cofre/:id`, `GET /avisos/fluxo`, `GET /avisos/chave`, `GET /avisos/aparelhos`, `POST /avisos/inscricao`, `DELETE /avisos/inscricao/:id`, `PATCH /avisos/preferencias`, `POST /avisos/presenca`, `POST /avisos/teste` |

## Variáveis de ambiente

| Variável | Para quê |
|---|---|
| `TIMOBOT_PORTA` | porta, 8466 |
| `TIMOBOT_DADOS` | pasta dos dados, `~/.timobot` |
| `TIMOBOT_APP` | pasta do programa instalado (`~/.timobot-app`) |
| `TIMOBOT_ENDERECO` | endereço por onde as pessoas entram, como `https://bots.empresa.com.br` |
| `TIMOBOT_ESCUTA` | `127.0.0.1`; `0.0.0.0` só dentro de contêiner, e exige o endereço |
| `TIMOBOT_PROXY` | IPs ou faixas de proxies em outra máquina |
| `TIMOBOT_COMPUTADOR` | `completo`, `navegador` ou `desligado` |
| `TIMOBOT_DOCKER` | comando do Docker; sem ela, o app descobre |
| `TIMOBOT_CHROME` | caminho do Chrome, Chromium ou Edge; sem ela, o app procura na máquina |
| `TIMOBOT_CONTEINER` | `1` quando roda dentro do contêiner Docker oficial |
| `TIMOBOT_APLICATIVO` | `1` quando o servidor foi aberto pelo aplicativo de computador (Electron) |
| `TIMOBOT_APLICATIVO_SE_ATUALIZA` | `1` quando o aplicativo de computador gerencia as próprias atualizações |
| `TIMOBOT_REPOSITORIO` | repositório `dono/nome` no GitHub de onde consultar e baixar versões novas |
| `TIMOBOT_CHAVE_DE_ATUALIZACAO` | token do GitHub para consultar e baixar de repositório privado |
| `TIMOBOT_NOME_DO_SERVICO` | nome do serviço do sistema (`timobot` por padrão) |
| `TIMOBOT_ENSAIO` | `1` liga o servidor em modo de ensaio durante a atualização (sem rotinas, canais, computador nem domínio) |
| `TIMOBOT_SENHA_DA_COPIA` | senha usada pelo CLI ao criar ou restaurar cópia de segurança cifrada |
| `TIMOBOT_DIST` | pasta da tela compilada, para testes |
| `TIMOBOT_SIMULADO` | `1` liga o motor de mentira |

Há também variáveis usadas em testes e empacotamento (`TIMOBOT_GITHUB_API`, `TIMOBOT_TELEGRAM_API`, `TIMOBOT_TESTE_DOCKER`, `TIMOBOT_FOTOS`, `TIMOBOT_NODE` e as chaves de assinatura `TIMOBOT_ANDROID_*` no Android).

## Interface

React 19, Vite, zustand, radix-ui, lucide, react-markdown. CSS puro com variáveis, um arquivo por peça, classes `tb-`. Fonte Geist. Regras da aparência em [DESIGN.md](../../DESIGN.md).

- O endereço manda na tela: voltar funciona, e um link leva à conversa e à mensagem.
- Toda tela tem os estados: carregando, vazia, cheia, texto longo, erro com saída, sem permissão, celular, escuro, menos movimento.
- Humor do personagem segue o estado: parado, preparando, trabalhando, esperando, erro. Ao concluir, feliz por 6 s.

## Testes

Em `app/` (`app/package.json`):

```
npm run tipos     confere os tipos (tsc --noEmit)
npm run teste     roda a suíte em testes/*.test.ts (node --test com tsx)
npm run build     compila a tela (vite build)
npm run pacote    gera o pacote .tgz de distribuição
```

Para rodar um arquivo de teste isolado: `node --disable-warning=ExperimentalWarning --import tsx --import ./testes/apoio/windows.ts --test testes/<arquivo>.test.ts`. No aplicativo de computador (`desktop/`), `npm test` roda os testes de regras; no Android (`celular/android/`), `./gradlew testDebugUnitTest`.

Nenhum gasta IA nem sai da máquina: motor simulado, provedores de mentira e uma loja inventada para o navegador. Os que terminam em `-docker` usam o Docker, se houver, e pulam se não. Mais de um pede Chrome ou Chromium instalado.

`?exemplo` abre a tela cheia de dados inventados, sem gravar nada, e serve para conferir a aparência.

## Pronto quer dizer

Tipos sem erro, testes passando, tela sem mensagem no console, conferida em claro, escuro e celular, e o caminho de ponta a ponta feito com uma IA de verdade.
