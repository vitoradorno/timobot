# Briefing do Timobot 1.1

Tudo que ele faz, como cada parte funciona por baixo, de onde veio a ideia e o que ainda não foi provado. Escrito em 2026-12-28 e atualizado em 2026-12-29. Só o que mudou da 1.0 para a 1.1 está nas [novidades](novidades.md).

O passo a passo de uso está no [manual](4-manual) (o mesmo que abre dentro do app, em **Ajuda**). Este arquivo é a visão de cima.

## Em uma frase

Um programa que você instala na sua máquina ou no seu servidor, em que você e o seu time conversam com bots que têm personagem, memória, rotina e computador próprio, usando a IA que vocês já pagam.

## Como ele se compara com os outros

| Pergunta | Resposta |
|---|---|
| Fica na nuvem de alguém? | Não. O programa, as conversas e os arquivos ficam na sua máquina. Só vai para fora o que a IA precisa ler para responder, e o que você ligar (Telegram, aplicativos, avisos). |
| Serve para mais gente? | Sim. Tem conta, login, convite, papéis e um espaço para cada time, com tudo separado. |
| Dá para usar no meu domínio? | Sim, com HTTPS automático. A tela mostra a linha de DNS para criar. |
| Tem aplicativo? | Sim: Windows, Mac, Linux e Android. No iPhone, ele entra na tela de início pelo Safari. |
| Precisa saber programar? | Para usar, não. No computador, é um instalador comum. Num servidor, é uma linha no terminal. |

## No que ele foi feito

| Parte | Feito com | Em português claro |
|---|---|---|
| Programa principal | Node.js e TypeScript | um programa só, sem banco de dados separado para cuidar |
| Telas | React, com desenho, cores e textos próprios | abre no navegador, no computador e no celular |
| Conversas e memórias | SQLite | um arquivo para cada espaço. Copiar a pasta é ter tudo |
| Personagens | desenho nosso, calculado por fórmula | nenhuma imagem copiada: por isso piscam, se mexem e mudam de humor |
| Inteligência | Claude Code, Codex, Antigravity ou chave de API | o Timobot não tem IA própria: usa a sua |
| Computador dos bots | Docker, Linux e Chrome | um computador isolado para cada bot |
| Aplicativo de computador | Electron | o Timobot inteiro numa janela, com um Node próprio dentro |
| Aplicativo Android | Kotlin, sem serviço de outra empresa | a tela é a do seu servidor; os avisos chegam direto dele |
| O que os bots conseguem fazer | 42 ferramentas próprias, por MCP | criar rotina, página, documento, usar o computador, lembrar, perguntar |
| Rotinas | Croner | o despertador que chama o bot na hora |
| Senhas e chaves | AES-256 | ficam cifradas na máquina e nunca vão para a IA |
| HTTPS do domínio | Caddy, ou túnel da Cloudflare | certificado que sai e se renova sozinho |

Em `app/`, são cerca de 139 mil linhas de programa e mais 28 mil de testes automáticos (167.647 linhas em 901 arquivos medidos por `procedencia.mjs` em `servidor/`, `compartilhado/`, `web/src/`, `public/sw.js`, `testes/`, `ferramentas/` e `bin/`), com 838 testes automáticos na suíte (836 passando e 2 que só rodam com o Docker de verdade). À parte, `desktop/` soma 1.337 linhas (58 de teste) e `celular/` soma 2.099 linhas (1.631 em Kotlin, 88 de teste).

## Tudo que dá para fazer

### Entrar e começar
- Conta com e-mail e senha, convite por link, sair de todos os aparelhos, link de senha nova.
- Um começo guiado: criar a conta, ligar a IA, escolher os primeiros bots e um passeio curto pela tela.
- **Espaço pessoal** (só seu) e **espaço do time** (todos veem os mesmos bots e conversas).
- Papéis: membro, administrador e dono. O que a pessoa não pode fazer não aparece, ou aparece só para leitura.

*Como funciona:* uma central cuida das contas, e cada espaço tem banco e pasta próprios. Quem perde o acesso é desligado na hora. *Ideia do:* agentes.chat e OpenMausBot.

### Bots com personagem
- 13 formas, 11 cores, nome, resumo, instruções e voz. Humor conforme o que está fazendo.
- 36 bots prontos (marketing, vendas, atendimento, operações, produto, engenharia, pessoas, geral e vida), com instruções, skills e rotinas pausadas.
- Importar do Timobot ou do Grok Bot, exportar, ocultar, fixar e organizar em seções.
- **Timo**, o principal, cria outros bots e passa tarefa para eles.
- **Trocar de IA com um clique**, ao lado do campo de mensagem, com botão de desfazer.

*Ideia do:* Grok Bot.

### Conversa
- Texto chegando ao vivo, com tabela, código para copiar, listas, imagens e links.
- **Várias conversas com o mesmo bot**, uma para cada assunto, trabalhando ao mesmo tempo. O título sai sozinho.
- **Corrigir no meio da tarefa:** escreva enquanto ele trabalha e ele ajusta o rumo. Aparece quando a mensagem foi entregue e quando foi lida.
- Citar, reagir, refazer, copiar, ouvir em voz alta, mandar para outro bot.
- `@` chama um bot, `/` mostra os comandos. Anexar arrastando, colando ou escolhendo, até 25 MB por arquivo.
- O trabalho do bot vira uma linha só ("Trabalhou 19 s · 4 passos"), que abre para quem quer ver.
- Busca em todas as conversas, sem ligar para acento, que abre na mensagem certa.
- No time, aparece quem escreveu, quem está digitando e a quem o bot responde.

*Como funciona:* conexão ao vivo com o servidor e um índice de busca dentro do próprio banco. Cada conversa tem a própria sessão na IA, e a mensagem do meio só conta como lida quando a IA confirma. *Ideia do:* OpenMausBot e Rakazo.

### Grupos
- Dois ou mais bots na mesma conversa, e cada um ouve o que o outro disse.
- Três jeitos: todos respondem, um decide quem fala, ou só quem você chamar.
- Param sozinhos depois de seis falas e perguntam se é para continuar.

*Ideia do:* DuskBot (fila de quem fala) e Grok Bot.

### Skills
- Um passo a passo guardado que o bot segue: "como montar o relatório de sexta", "como responder reclamação".
- Uma lista só, no menu da lateral, com liga e desliga por bot. Na conversa, `/` chama pelo nome.
- Crie escrevendo, mande um arquivo ou cole um endereço do GitHub. O formato é o aberto (`SKILL.md`): entra o que já existe pronto e sai o que você fez.

*Como funciona:* o bot vê só o nome e o resumo, e abre o texto inteiro quando precisa. O que vem de fora passa por uma conferência de segurança antes de entrar. *Ideia do:* Hermes, OpenMausBot e agentes.chat.

### Memória e aprendizado
- Memórias, regras, referências e skills.
- O bot guarda o que você pede e também aprende sozinho depois da conversa. Você vê de onde veio cada coisa, desfaz ou apaga.
- Uma vez por semana ele arruma a casa: junta repetidas e arquiva o que não usa.

*Como funciona:* uma revisão curta quando a conversa sossega. Só entra o que a própria pessoa escreveu, nunca texto de site, e-mail ou canal, para ninguém plantar uma instrução. *Ideia do:* Hermes.

### Rotinas
- Começam por horário, quando outra rotina termina, quando chega um arquivo, por mensagem em um canal, **quando chega um e-mail** ou por um endereço chamado de fora.
- Uma conferência simples pode rodar antes, sem gastar IA: se nada mudou, o bot nem acorda.
- Histórico das execuções, rodar agora, pausa automática depois de três falhas, e espera quando a IA está no limite.

*Ideia do:* Grok Bot, agentes.chat e Hermes.

### Computador do bot
- Um computador Linux só dele: Chrome, Arquivos e Terminal, com Python pronto para usar.
- Enquanto ele trabalha, a tela aparece ao vivo dentro da conversa, com legenda do que ele está fazendo. Um clique abre grande, ao lado, com o ponteiro do bot e três abas: Tela, Terminal e Arquivos.
- **Assumir controle**, devolver, e o bot pede ajuda quando trava.
- **Ensinar uma tarefa**: você faz uma vez, ele anota os passos e vira uma skill que ele repete.
- Quando um site pede login, a senha vai direto para a página. A IA não vê.

*Como funciona:* um contêiner por bot, sem rede própria: a única saída passa por uma porta do Timobot, que barra a sua rede e a sua máquina. Terminal, área de trabalho e navegador rodam como usuários separados. Dorme depois de 10 minutos parado, e no máximo três ficam ligados. *Ideia do:* agentes.chat, DougBot, Muse e Grok Bot.

### Documentos e páginas
- Lê e cria Word, Excel, PowerPoint e PDF, com prévia dentro do app.
- Cria **páginas**: painéis, calculadoras e formulários que guardam o que você preenche, com 20 versões e link para compartilhar.
- Tudo fica na Biblioteca.

*Como funciona:* a página do bot abre numa caixa isolada, sem internet e sem ver o resto do app. *Ideia do:* Grok Bot; o isolamento, de agentes.chat, OpenBot e Rakazo.

### Aplicativos
- 150 no catálogo, em dez categorias, com busca pelo que você quer fazer. Cada um diz como se entra: um clique, uma chave, um cadastro seu ou por uma ponte (Composio, Zapier, Make). Mais qualquer servidor MCP que você tiver.
- Funcionam com qualquer IA. Você escolhe quais bots usam cada um.
- Consultar passa direto. Criar, enviar, mudar ou apagar pede o seu ok.

### Telegram e WhatsApp
- A conversa do bot no celular, pelo aplicativo que você já usa. Quem escreve precisa ser liberado com um código.

*Ideia do:* DougBot e Hermes.

### Para você e avisos
- Uma página com o que está esperando a sua resposta e o que há de novo.
- Avisos no computador e no celular, com horário de silêncio.

### Inteligência e uso
- Conta da máquina para quem administra, chave de API para o time.
- **Fila de reserva**: quando uma IA chega no limite, outra continua, e um cartão avisa. Com a IA de volta, o bot volta para ela sabendo o que aconteceu no meio.
- Tela de uso por bot, pessoa, IA e rotina.

### Segurança
- Ler é livre. Agir fora pede licença, com o que vai acontecer e a foto da página. Compra é sempre uma por uma.
- **Trava de dados**: depois que o bot lê algo seu, volta a perguntar antes de levar qualquer coisa para outro lugar ou guardar memória, regra, rotina ou bot novo. Dura 24 horas na conversa, mesmo se o Timobot reiniciar. É a defesa contra texto escondido em e-mail e página.
- **Segunda IA conferindo** (opcional): antes de um pedido chegar a você, outra IA olha se aquilo combina com o que você pediu. O que é de rotina passa; o que não combina ou deixa dúvida continua esperando você.
- **Cofre** para contas de sites.

*Ideia do:* agentes.chat, DuskBot e Muse.

### Instalar, atualizar e proteger
- **Aplicativo** para Windows, Mac, Linux e Android, ou uma linha no terminal, ou Docker.
- **Atualizar com um clique:** a tela avisa quando sai versão nova, mostra o que mudou e troca. Antes copia os dados e ensaia; se a versão nova não ligar, volta sozinha.
- **"Está tudo bem?"** confere serviço, disco, memória, IAs, endereço e cópias, e diz o que fazer em cada caso.
- Cópia de segurança automática todo dia.
- Domínio próprio pela tela, com a linha de DNS pronta para copiar.
- Servidor do time em Docker, para quem prefere.

O passo a passo está em [instalar/LEIAME.md](../instalar/LEIAME.md).

## O que não foi provado de verdade

Tudo abaixo existe e passa nos testes automáticos, mas nunca encontrou o serviço real:

- **WhatsApp:** nunca com um número de verdade. É a ligação de aparelho conectado, não a API oficial da Meta.
- **Telegram:** testado de ponta a ponta com um Telegram de mentira.
- **Aplicativos:** a entrada nunca foi feita com uma conta real de cada um.
- **Antigravity:** falta entrar com uma conta Google. Continua marcado como experimental.
- **Chaves da OpenAI, Gemini e OpenRouter:** testadas com servidores de mentira.
- **Domínio próprio:** o HTTPS foi provado com um servidor de certificados de ensaio, não com um domínio na internet.
- **Avisos no celular:** provados num Android simulado, nunca num aparelho real. A voz com microfone ainda não foi provada em celular nenhum.
- **Rotina por e-mail:** testada com um servidor de e-mail de mentira, nunca com uma caixa do Gmail ou do Outlook.
- **Aplicativo de computador:** montado e ligado em Windows, Mac e Linux nas máquinas do GitHub. Falta uma pessoa instalar, usar e desinstalar.
- **Mac:** o instalador do terminal foi testado só em Linux.

## O que ficou de fora desta versão

- **Aplicativo de iPhone:** só com a conta de desenvolvedor da Apple (US$ 99 por ano). Até lá, o Safari põe o Timobot na tela de início.
- **Certificado pago:** sem ele, o Windows e o Mac avisam que o programa é de um editor desconhecido.
- **Gráfico dentro da planilha do Excel:** o bot cria a planilha, mas o gráfico fica na página ou no PDF.
- **Teto de gasto por mês** com aviso.
- **E-mail:** o app não manda. Convite e senha nova são links que você copia.

## De onde veio o código

O programa é próprio. Os projetos parecidos entraram como estudo de comportamento, e alguns, com licença que permite, emprestaram trechos pequenos, com crédito. A conta exata, projeto por projeto, está em [origem do código](3-construcao/origem-do-codigo.md).
