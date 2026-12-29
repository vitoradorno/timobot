# O que veio de cada projeto e por quê

Decisões tomadas em 2026-12-23 e 2026-12-24, na construção das versões 0.1.0 e 0.2.0. As decisões de aparência ficam em [DESIGN.md](../../DESIGN.md).

## Em uma frase

A aparência e o jeito de usar vêm do Grok Bot mostrado em vídeo. O funcionamento por dentro é uma mistura do que cada projeto aberto faz melhor, reescrito do zero e enxugado para uma pessoa só, numa máquina só.

## Comparação

| | Grok Bot (vídeo) | agentes.chat e DougBot | DuskBot | OpenBot (openbot-hub) | OpenBot (CopilotKit) | Timobot V1 |
|---|---|---|---|---|---|---|
| De onde vem a IA | assinatura da xAI | assinaturas já pagas (Claude, ChatGPT, Gemini) | idem, 25 motores | idem | chave paga por uso | assinaturas já pagas: Claude e Codex |
| Onde roda | nuvem da xAI | servidor com Docker e Postgres | PC ou servidor | PC ou servidor | Kubernetes | um processo na própria máquina, SQLite |
| Personagens | 13 formas, cabeça 3D | personagens animados | mascotes em pixel art | simples | esferas animadas | 13 formas próprias, cabeça 3D por fórmula |
| Computador do bot | máquina na nuvem | navegador e área de trabalho no servidor | contêiner ou navegador | navegador | nuvem | navegador na própria máquina |
| Licença | fechado | AGPL-3.0 | uso não comercial | uso não comercial | MIT | nossa |

O mais parecido com o Grok Bot em tela e em função é o **DuskBot**, e foi a comparação dele que serviu de lista de conferência. Só que a licença dele proíbe uso comercial, então nada do código entrou.

## O que aproveitamos, como ideia

| Ideia | De onde | Como ficou |
|---|---|---|
| Conversar com os programas de IA já logados, com o processo do Claude vivo entre mensagens | agentes.chat, DuskBot | `servidor/motores/` |
| Dar as ferramentas ao bot por um servidor MCP próprio, com endereço que morre no fim de cada rodada | agentes.chat | `servidor/mcp.ts` |
| Separar instrução fixa (guardada em cache) do que muda a cada mensagem | agentes.chat, DuskBot | `servidor/cerebro/instrucoes.ts` |
| Rotina que fica quieta quando não tem novidade | agentes.chat, Hermes | ferramenta `ficar_quieto` |
| Ler é livre, agir pede permissão, com "sempre permitir" estreito | agentes.chat, DuskBot | `servidor/cerebro/aprovacoes.ts` |
| Senha nunca volta para a tela nem para a IA | agentes.chat, DuskBot | `servidor/cofre.ts` |
| Navegador ao vivo dentro da conversa, que muda de cara conforme o momento | Muse | `servidor/computador/navegacao.ts` |
| O cofre preenche a página sozinho, com o bot parado | Muse, Grok Bot | `computador_entrar` |
| Quem leu dado da pessoa perde o passe livre para fora | Muse | `servidor/cerebro/trava.ts` |
| Permitir uma vez, nesta tarefa ou sempre, e compra só uma vez | Muse | `servidor/cerebro/aprovacoes.ts` |
| Página do bot em quadro isolado | agentes.chat, CopilotKit | `/arquivos`, com política que não deixa sair nada |
| Habilidade em passo a passo, lida só quando precisa | Hermes, agentes.chat | aba Conhecimento |
| Bot principal que cria e aciona os outros | Grok Bot, OpenMausBot | `criar_bot`, `falar_com_bot`, no máximo 2 níveis |
| Importar o que o Grok Bot exporta | DuskBot | Modelos, "Importar arquivo" |
| Personagem com física de mola, um relógio só para todos e parado quando ninguém olha | DuskBot, agentes.chat | `web/src/avatar/` |

## O que deixamos de fora

| O quê | Por quê |
|---|---|
| Postgres, Docker, filas e serviços separados | a máquina tem 2 processadores e já roda outras coisas; para uma pessoa, SQLite sobra |
| Várias pessoas, times e papéis | é de um dono só |
| Dezenas de motores e quase 200 ferramentas | mais coisa para quebrar e mais texto para a IA carregar a cada mensagem |
| Área de trabalho completa por bot | come memória demais; o navegador resolve a maior parte |
| Terminal para o bot | é o maior risco dos projetos parecidos; fica para quando houver isolamento de verdade |
| Cartão de pagamento e compra sozinho, como no Muse | risco alto para pouco uso: toda compra passa pela pessoa |

## Regras que seguimos

1. **Licença.** DuskBot e o OpenBot da openbot-hub são de uso não comercial: deles só entra comportamento, nunca código. agentes.chat e DougBot são AGPL-3.0, como o Timobot desde a 1.2, e pedem um aviso visível no programa que usar o código deles. Até aqui nada veio de lá. O código desta versão é todo original. Se um dia entrar algo de projeto Apache ou MIT (OpenMausBot, Rakazo, Hermes, OpenBot da CopilotKit), entra com o aviso.
2. **Marca.** Nada de nome, logotipo, letra, arte ou texto da xAI ou da Meta. As formas dos personagens são fórmulas nossas. Do Grok Bot e do Muse, que são fechados, só ideias de comportamento.
3. **Botão que não funciona não aparece.** O que ainda não existe fica fora da tela ou é dito com clareza.
4. **Nada sai da máquina sem a pessoa saber.** O app só escuta localmente, os aplicativos nascem desligados e toda ação fora dele pede permissão.

## Decisões que valem revisão

- **Aplicativos pela conta do Claude.** É o caminho mais curto: o que já está ligado em claude.ai aparece no Timobot. O preço é só funcionar com o motor Claude Code. Alternativa: ligar cada aplicativo direto no Timobot, o que daria independência e bem mais trabalho.
- **Um processo na VPS ou no PC.** Na VPS as rotinas rodam com o computador desligado. No PC, o bot poderia mexer nos arquivos do dia a dia. Dá para ter os dois depois.
- **Navegador do bot começa sem conta nenhuma.** Desde a 0.2.0, quando um site pede login, o bot mostra um cartão e o app preenche a página sem ele ver a senha. O site continua logado só no computador daquele bot. Entrar você mesmo, assumindo o controle, continua valendo.

## Como ficou o que veio do Muse (0.2.0)

Escolhas feitas na construção, com o motivo. Todas dão para mudar.

**Navegador na conversa**
- Um cartão por tarefa, e não um por página: a conversa não pode virar uma fila de telas.
- A imagem vai por foto, e não por vídeo: chega bem por túnel e pesa pouco nos 2 processadores da VPS.
- "Parar a tarefa" para só o que o bot está fazendo agora. O que estava na fila continua.
- Fechar a tela cheia devolve o controle ao bot. Assim ele não fica parado esperando quem já foi embora.

**Senhas**
- O cofre guarda contas de sites, e mais nada: site, usuário e senha.
- A senha digitada no cartão só é guardada depois que o login funcionou.
- Preencher pede licença na primeira vez. "Sempre em tal site" dispensa as próximas.
- Senha guardada que parou de funcionar abre o cartão de novo, com o usuário preenchido.

**Trava depois de ler dados**
- A lista do que conta como dado é curta de propósito: aplicativo, anexo, site com conta no cofre e página que a pessoa deixou aberta. Se memória contasse, todo bot perguntaria o tempo todo, e quem pergunta demais ensina a pessoa a dizer sim sem ler.
- Um site que a pessoa escreveu no pedido já vai liberado. Mensagem longa não vale, porque costuma ser texto colado de outro lugar.
- "Qualquer site, nesta tarefa" existe para pesquisas longas, que senão perguntariam a cada site.
- A busca na web continua livre. É o ponto em que a trava é menos rígida: as palavras da busca saem sem perguntar.
- Dá para desligar em Configurações.

**Pedidos**
- O bot vai direto ao clique final e o app pergunta com a foto. Antes ele perguntava por escrito e depois o app perguntava de novo.
- Quem pede é o personagem, pelo nome, e não "o bot".
- Escrever em vez de clicar faz o bot parar, ler, corrigir e pedir de novo. O sim continua só no botão, porque quem lê a frase é a IA.
- Um pedido espera 30 minutos. Pedido de rotina não cai quando a pessoa escreve sobre outra coisa.

---

# Versão 1.0 (2026-12-28)

O objetivo passou a ser um produto parecido com os do mercado, que um time consiga instalar e usar, com computador completo para cada bot e com a melhor tela do grupo. Isso mudou três decisões da 0.2: agora há contas e times, há Docker, e entrou código de projetos com licença livre. O resto desta página continua valendo como registro do caminho.

## Comparação, agora

| | agentes.chat e DougBot | DuskBot | OpenMausBot e Rakazo | Hermes Agent | Timobot 1.0 |
|---|---|---|---|---|---|
| Roda em | servidor com Docker e Postgres | PC ou servidor | PC ou servidor | PC ou servidor | um processo Node com SQLite; Docker só para o computador dos bots |
| Entrada e time | sim | uma pessoa | varia | uma pessoa | contas, convites, papéis e espaços |
| IA | assinaturas e chaves | assinaturas e chaves | assinaturas e chaves | chaves e assinaturas | Claude, Codex e Antigravity da máquina, e chaves Anthropic, OpenAI, Gemini, OpenRouter ou endereço próprio |
| Quando uma IA acaba | troca sozinho (DougBot) | troca | varia | troca | troca sozinho, avisa, e pergunta se a tarefa já tinha mexido em algo |
| Computador do bot | área de trabalho no servidor | contêiner ou navegador | contêiner | contêiner e outros | contêiner isolado por bot: navegador, terminal, programas e arquivos |
| Licença | AGPL-3.0 | uso não comercial | Apache-2.0 | MIT | nossa, com avisos do que veio de fora |

## O que mudou de ideia, e por quê

| Antes | Agora | Motivo |
|---|---|---|
| App de uma pessoa, sem login | Contas, convites, papéis, espaço pessoal e do time | precisa servir para outras pessoas |
| Navegador na própria máquina | Um computador isolado por bot, em Docker, com navegador, terminal e arquivos | é o que os concorrentes têm, e o terminal só é seguro com isolamento de verdade |
| Nenhum código de fora | Trechos de projetos MIT e Apache, com crédito | os projetos já resolveram partes difíceis, como o protocolo do Antigravity e a pausa por cota. A lista está em `app/AVISOS-DE-TERCEIROS.md` |
| Aplicativos só pela conta do Claude | Ligação direta por MCP, em qualquer IA, por espaço | o time não divide a conta de uma pessoa |
| Só escuta na máquina | Pode ter domínio próprio com HTTPS | o time precisa entrar de outros lugares |

## Decisões que valem revisão

- **De quem é a IA.** A conta logada na máquina é de uma pessoa, e só vale no espaço pessoal de quem cuida da instalação. O time usa chave de API, que cada espaço liga nos ajustes e que é cobrada por uso. Dividir a assinatura pessoal com o time quebraria as regras das empresas de IA. Por isso também não há botão "Entrar com o Claude".
- **Antigravity é experimental.** A entrada é a do próprio Google. Ele nunca é escolhido sozinho, e fica fora da reserva até a pessoa colocar.
- **Todo mundo do time vê as mesmas conversas do espaço do time.** Conversa particular mora no espaço pessoal. É uma regra só, fácil de explicar.
- **O computador nasce sem rede.** Tudo que sai passa por uma porta que confere o destino e nega a rede interna. O terminal de um bot que leu dado seu perde a internet até você liberar.
- **WhatsApp por aparelho conectado.** É o mesmo caminho do WhatsApp Web, não o oficial para empresas. Serve para testar e para uso interno. Para atender cliente em volume, o certo é a API oficial, que fica para depois.
- **Arquivos do Office feitos sem Office.** Os bots criam e leem Excel, Word e PowerPoint no servidor. Para mexer num arquivo com muita formatação, usam as bibliotecas de Python no computador deles. O LibreOffice entrou na 1.0.0 e saiu na 1.0.1: no uso, os programas de Excel, Word e PDF na barra não fizeram falta, e nenhum concorrente tem.
- **Aprender com conversa pede licença no que muda comportamento.** Fato e preferência entram com histórico e botão de desfazer. Mudança no jeito de trabalhar vira ideia em "Para você".
- **Sem aplicativo de computador por enquanto.** Ele entra depois da aprovação do resultado. Até lá, o navegador instala o app pelo menu.

## Arquitetura do Hermes, o que veio

A arquitetura do Hermes serviu de base em alguns pontos. Vieram dela: o acumulador de chamadas de ferramenta em pedaços e a leitura de erros das chaves de API, a pausa que junta as rotinas perdidas por cota, o código de pareamento dos canais, o filtro do que a tela remota aceita, e o jeito de revisar a conversa depois do silêncio para aprender. O resto da estrutura dele (Python, um agente só, configuração por terminal) não combina com um app de time.

## Escolhas da reta final (2026-12-28)

Antes de fechar a 1.0, quatro rodadas independentes de revisão passaram pelo código e por testes locais (duas de confiabilidade, três frentes de segurança e a rodada final de interface). Elas acharam **35 defeitos de confiabilidade** (18 na frente de entrada, dados, canais e cópias; 17 na frente de motores, computador, gravação e páginas), **27 achados de segurança** nas duas primeiras frentes (9 em contas, papéis, canais e cópias; 18 em trava de dados, terminal, segredos, páginas e rede) e **12 pontos na revisão C** (saídas por `web_ler`, pesquisa, páginas em aba própria, segredos no terminal, comparação de texto em `veioDaPessoa`, rede de pasta marcada, cliques em links externos, concorrência com segredo, área de trabalho e edição de rotina; 11 foram corrigidos com testes de regressão e 1 ficou como está por ser só um cartão extra). As escolhas principais que nasceram dessas revisões:

- **Trava de dados de 24 horas, gravada no banco, cobrindo busca e `web_ler`.** Antes durava uma hora e ficava só na memória, enquanto a sessão da IA continuava com o e-mail ou a página maliciosa na conversa. Com 24 horas no banco, a proteção sobrevive ao reinício do Timobot, acompanha o grupo inteiro e passa entre bots que se chamam. Depois de ler dados, pesquisa na web (no navegador e no `WebSearch` do Claude) e `web_ler` no motor de API também passam por cartão; pastas já marcadas mantêm a internet do terminal desligada desde o início da tarefa.
- **Páginas barradas pelo navegador em vez de pedir licença a cada painel.** Pedir permissão toda vez que um bot monta um painel atrapalharia o uso normal. Em vez disso, a página sai com `Connection-Allowlist: (response-origin)` (além do `sandbox` e da CSP), abre dentro de uma casca isolada com `frame-src 'self'` mesmo em aba própria, passa por `motivoRecusaPagina` na porta única da `Biblioteca` (criar, atualizar, guardar HTML/SVG e restaurar versão) e remove WebRTC e WebTransport no kit inicial. Assim ela fala só com o próprio Timobot, sem encher a conversa de cartões.
- **Perguntar antes de guardar ou apagar qualquer coisa permanente.** Memória, regra, guia, rotina, novo bot e exclusão de memória ou regra mudam o comportamento do bot nas próximas conversas. Depois de ler coisa de fora, uma ordem escondida poderia plantar uma rotina ou trocar um endereço numa regra. Por isso tudo isso mostra um cartão com o texto inteiro; texto ditado pela pessoa compara endereços e números inteiros (sem subcadeia), e apagar rotina, memória ou regra nunca passa por ditado.
- **Segredo do cofre vale por comando e por destino.** Antes, uma licença ampla no terminal permitia que um comando seguinte usasse o segredo com internet sem nova pergunta, e o cartão escondia o comando atrás de um título. Agora só quem administra libera segredo, só pelo aplicativo, vendo o comando inteiro. Com hosts escritos por extenso, a internet do terminal abre só para eles e a regra "Sempre, só para ..." (`cofre_terminal:<nome>@<hosts>`) vale só para aqueles destinos (sem outros dados da pessoa, sem envio após leitura de fora e só em tarefa mandada por quem administra; rotina responde por quem escreveu o que ela faz, para um membro não usar o segredo trocando o texto de uma rotina). Sem destino por extenso, o cartão avisa que a internet fica aberta e pergunta todas as vezes. Nenhum outro comando roda ao mesmo tempo que um comando com segredo. Ao terminar, o segredo conta como dado lido, conexões contam como leitura de fora e a internet do terminal desliga.
- **Pesquisa comum passa mesmo depois de ler dados.** Na primeira conversa com a IA de verdade, pedir "leia esta planilha e depois veja os feriados de 2027" abriu um cartão para uma busca que a própria pessoa tinha pedido. Quem pergunta demais ensina a pessoa a dizer sim sem ler. As palavras de uma busca vão só para o buscador, e quem escondeu uma ordem numa página não consegue lê-las. Por isso a busca curta, sem número longo, e-mail, endereço, código nem `!`, segue direto; o resto mostra os termos e pergunta. Abrir um dos resultados continua contando como site novo.
- **Sem as travas do systemd quando o Docker só abre por `sudo`.** O serviço do Timobot roda com `NoNewPrivileges` e `ProtectSystem`, que também impedem o `sudo`. Em máquinas onde o usuário não está no grupo do Docker, isso deixava o computador completo indisponível mesmo com o Docker instalado. Agora a instalação confere: se o Docker responde direto, o serviço leva as travas; se só responde por `sudo` sem senha, vai sem elas, e o computador de cada bot continua isolado no contêiner dele.
- **Legenda na tela ao vivo, em vez de um balão por clique.** Usando programas da área de trabalho, a IA de verdade contava cada passo ("abri o menu", "agora salvo") e enchia a conversa. Frase curta entre dois cliques agora aparece como legenda em cima da tela do computador e some sozinha. Resposta, número, preço, pergunta e endereço continuam virando mensagem.

### Como a 1.0 foi publicada, e como voltar

A 1.0.0 entrou no lugar da 0.2.0 em 2026-12-28, pelo próprio instalador, em http://localhost:8466. A 0.2.0 não sabe ser chamada pelo `timobot voltar` (ele tenta, não consegue e continua na 1.0.0). Se um dia for preciso, a volta é à mão:

1. `timobot desligar`.
2. Guardar a pasta `~/.timobot` de hoje e abrir no lugar dela `~/.timobot-copias/timobot-dados-2026-12-28-antes-da-1.0.tgz`.
3. `ln -sfn 0.2.0 ~/.timobot-app/atual`.
4. Copiar `~/.timobot-copias/timobot.service-0.2.0` para `~/.config/systemd/user/timobot.service`, rodar `systemctl --user daemon-reload` e `systemctl --user start timobot`.

O link de teste (porta 8467) foi desligado. Os dados dele estão em `~/.timobot-previa`, e o arquivo do serviço em `~/.timobot-copias/timobot-previa.service`.

### Limites que ficaram

- **Palavras de uma pesquisa curta** podem sair para o buscador sem cartão, inclusive um nome lido num documento.
- **Janela de 24 horas:** não existe botão de "limpar conversa" para zerar a trava antes do prazo, e depois das 24 horas uma sessão muito longa da IA volta ao modo normal se não ler novos dados.
- **WebRTC no Firefox e no Safari:** a parte de chamada de vídeo do navegador nesses dois navegadores não obedece à `Connection-Allowlist`. No Chrome o bloqueio foi provado em teste.
- **Segredo em comando aprovado:** a máscara cobre valores com 8 letras ou mais como eles são, mas um comando que a própria pessoa aprovou ainda pode transformar o valor antes de imprimir.
- **Restauração de cópia:** restaurar derruba sessões, links de senha e convites em aberto, mas uma conta suspensa ou uma senha trocada depois da cópia voltam ao estado em que estavam nela. É preciso conferir quem está em cada espaço depois de restaurar.

# Versão 1.1 (2026-12-29)

Com o visual da 1.0 aprovado, faltava: aplicativo de computador e de celular, GitHub, versão para instalar em qualquer lugar, skills à vista, troca de IA fácil, catálogo mais forte e os quatro pontos em que os outros estavam na frente (corrigir no meio da tarefa, várias conversas, rotina por e-mail e uma segunda IA conferindo ações de risco). Antes de escrever, quatro leituras compararam o Timobot com o código dos projetos de referência.

## Como ficou cada pedido

| Pedido | Escolha | Motivo |
|---|---|---|
| Várias conversas com o mesmo bot | Só o assunto muda. Memória, skills, permissões, IA e computador são do bot | é o que a pessoa espera: a Marina é uma só, com dois assuntos abertos |
| Duas conversas trabalhando juntas | Podem. O computador é um só: quem pega primeiro fica com ele até acabar | dois assuntos clicando na mesma tela estragariam os dois |
| Corrigir no meio da tarefa | Escrever já corrige. Se a IA não confirma que leu, a mensagem volta para a fila | nada do que a pessoa escreveu pode sumir |
| Skills | Uma lista por espaço, com liga e desliga por bot, no formato aberto `SKILL.md` | dá para trazer skill pronta do GitHub e levar as suas embora |
| Skill de fora | Passa por uma conferência antes de entrar e vale como referência, nunca como ordem | é texto de desconhecido |
| Trocar de IA | Um clique ao lado do campo, vale para o bot inteiro a partir da próxima resposta | é onde a pessoa está quando percebe que quer outra |
| Catálogo | 150 aplicativos, cada um dizendo como se entra: um clique, chave, cadastro seu ou por uma ponte | melhor dizer antes do que falhar depois |
| Rotina por e-mail | Caixa ligada por IMAP, com senha de aplicativo, só para leitura. Dispara o que passar nos filtros da rotina, e o texto do e-mail é dado, nunca ordem | e-mail é a porta mais fácil para plantar uma instrução |
| Segunda IA | Vem ligada em "Avisar": opina no cartão, não decide. No modo "Decidir", só passa sozinha uma lista curta de ações leves, escrita no código. Sem resposta clara, a decisão é da pessoa | ela diminui cartão, não tira a trava |
| Botões do cartão | Não trocam de lugar quando a opinião chega; "Negar" só fica vermelho | quem ia clicar em "Negar" podia acertar "Sempre permitir" |
| Celular, lista aberta | A conversa que ficou atrás sai do leitor de tela e do teclado | o leitor de tela lia botões que não estavam à vista |

## Aplicativos

- **Computador: Electron, com o servidor inteiro dentro.** O programa leva o mesmo pacote que o instalador usa e um Node próprio. Também entra num servidor que já existe. Tauri ficaria menor, mas usaria o navegador de cada sistema, e as páginas dos bots dependem de proteções que só o Chrome tem.
- **Android: um aplicativo pequeno nosso, em Kotlin.** A tela é a do seu servidor. Em volta ele faz o que um site não faz: avisos sem passar por serviço de outra empresa, compartilhar para um bot, câmera e atalhos. Sem Expo e sem Firebase: menos conta para abrir e menos peça para quebrar.
- **iPhone: pela tela de início do Safari.** Um aplicativo de iPhone só chega ao aparelho dos outros pela Apple, com conta de desenvolvedor de US$ 99 por ano. Dá para fazer quando valer a pena.
- **Sem certificado pago.** O Windows mostra a tela azul de "editor desconhecido" e o Mac pede para liberar nos ajustes. O guia diz onde clicar.
- **A chave que assina o Android** foi criada em 2026-12-29. Está nos segredos do repositório. Quem perde essa chave não consegue mais atualizar o aplicativo já instalado.

## GitHub e versões

- **Repositório aberto, com licença AGPL-3.0, desde a 1.2.** A instalação em uma linha dispensa chave. Quem muda o Timobot e oferece para outras pessoas usarem, mesmo pela internet, precisa mostrar o código da versão dele.
- **A etiqueta publica tudo.** Uma etiqueta `v1.2.0` testa, monta o pacote, a imagem do Docker, os instaladores e o `.apk`, e abre a versão com as notas de `docs/novidades.md`. Se um teste falha, nada sai.
- **Atualizar pela tela** baixa do GitHub, confere a soma, copia os dados, ensaia a versão nova e volta sozinho se ela não ligar. O computador dos bots da versão nova é montado antes da troca, para eles não ficarem sem ele.

### Como a 1.1 foi publicada, e como voltar

A 1.1.0 entrou no lugar da 1.0.1 em 2026-12-29, com `timobot atualizar`. Antes, numa instalação à parte, foram provadas a atualização, a volta para a 1.0.1, a atualização de novo, duas trocas ao mesmo tempo (a segunda é recusada) e a tela do computador do bot. Para voltar, `timobot voltar`.

Para sair uma versão nova: mudar o número em `app/package.json` e `desktop/package.json`, escrever a parte dela em `docs/novidades.md`, enviar a `main` e criar a etiqueta `vX.Y.Z`. O GitHub testa, monta tudo e só publica se cada parte passar. A 1.1.0 levou 20 minutos.

Antes de publicar, duas revisões independentes acharam 37 defeitos, e um teste de uso com 15 caminhos achou mais 6. Um deles só existe no motor simulado (`/aprovacao`); os outros foram consertados.

## Limites que ficaram na 1.1

- O aplicativo de computador só olha a porta 8466: com outra instalação na mesma pasta de dados e em outra porta, ele ligaria uma segunda.
- Entrar em aplicativos por conta (OAuth) não funciona dentro do aplicativo Android: isso se faz pelo navegador.
- No aplicativo de computador, os avisos vêm só do servidor que está na tela.
- O Codex não recebe correção sem parar: o Timobot interrompe o passo em que ele está e retoma já com a mensagem nova. O programa dele só escuta no meio do trabalho num modo que a OpenAI ainda chama de experimental.
