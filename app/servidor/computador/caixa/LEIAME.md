# Computador de cada bot

Crie uma única instância por instalação em `servidor/index.ts` com um identificador estável e exclusivo. Guarde esse identificador junto dos dados da instalação. Todos os espaços compartilham o mesmo gerente.

```ts
import { criarGerenciadorDeCaixas } from "./computador/caixa/indice.ts";

const caixas = criarGerenciadorDeCaixas(codigoDaInstalacao);
await caixas.aoLigar();
```

`aoLigar()` procura a imagem, prepara sozinho quando a instalação já tinha uma de outra versão e apaga a que sobrou. No ensaio de uma atualização chame só `verificar()`, que não monta nem apaga nada.

Use `estado()` e `aoMudar()` para a tela. O administrador chama `preparar()`. Ao abrir uma sessão, chame `ligar(pedido)`, depois `segurar(espacoId, botId)`. Chame a função devolvida em um `finally` ao fechar a sessão. Sem retenção uma caixa pode ceder a vaga ou dormir após dez minutos. Use `esquecer` ao apagar um bot e `desligarTodas` ao sair do app. O volume guarda os dois diretórios pessoais. A pasta de trabalho pertence ao espaço e continua no disco.

## Como funciona

A montagem usa o Docker local, as fontes Geist do app e o conteúdo de `imagem/`. Uma pasta temporária limita o que vai ao Docker. O nome da imagem contém o código da instalação e um resumo dos arquivos e do UID. São duas receitas: `Dockerfile` é a base, com o que quase não muda, e `Navegador.Dockerfile` põe por cima o Chrome e o nosso código. Uma alteração no Python reaproveita a base. As permissões dos arquivos são acertadas na cópia, porque quem instala com `umask 077` deixaria todos ilegíveis para os usuários de dentro.

A imagem nova nasce com um nome de prova. Uma caixa descartável liga com ela, abre o navegador, os arquivos, o terminal e o bloco de notas e confere que a foto da tela tem contraste. Só então ela recebe o nome definitivo. Se algo falhar, a imagem que estava em uso continua. `renovarNavegador()` faz o mesmo caminho quando o Chrome tem mais de 14 dias, sem mudar o estado que a tela mostra. A checagem dos 6 GiB considera o disco temporário do app. Um volume de dados do Docker em outro disco pode ter menos espaço.

O contêiner tem rede desativada, raiz somente leitura, dois processadores, 2,5 GiB de memória e 512 processos no máximo. Os privilégios de início são os necessários para criar pastas com o dono correto, trocar usuário e grupo e encerrar subprocessos. O corpo em Python usa o canal binário de `canal.ts` e `imagem/canal.py`. Cada fluxo recebe 256 KiB de crédito por sentido. O fim da entrada do Docker encerra o corpo e o contêiner é descartado.

O proxy em 127.0.0.1 dentro do contêiner identifica o usuário pelo par de portas em `/proc/net/tcp`. O lado do app recebe os fluxos sem abrir uma porta de proxy. Ele rejeita destinos internos, endereços da máquina e IPv6. Todos os IPv4 resolvidos precisam passar pelo filtro e a conexão usa o IP já conferido. Cortar uma origem fecha seus fluxos e impede novas conexões. A autorização de cada comando e a decisão de cortar a internet são do chamador.

O Xvnc aceita RFB 3.8 em um soquete Unix privado. O app verifica o protocolo antes de repassar cada mensagem. Quem assiste pode solicitar quadros e ajustar o tamanho, mas não envia teclas, cliques ou texto. O Chrome roda como `navegador`, com perfil privado e depuração por cano. O Playwright entra pelo único WebSocket local da caixa, em caminho aleatório e com verificação do usuário no Linux. Há um cliente CDP por vez.

## A área de trabalho

`imagem/escritorio.py` liga nesta ordem: Xvnc, D-Bus, openbox e a barra (`mesa.py`). Ela está pronta quando a barra avisa que desenhou e o gerenciador de janelas se apresentou. Um vigia religa o que cair. Sem o Xvnc nada vive, então a queda dele derruba o resto, e o próximo pedido liga tudo de novo. Seis quedas em um minuto encerram a insistência, e quem pediu recebe a frase do erro.

A barra tem navegador, arquivos e terminal. O bloco de notas (`mousepad`) e o visualizador de imagens (`ristretto`) abrem com o arquivo. PDF vai para uma aba do Chrome que já está aberto. Páginas e SVG da pasta nunca abrem no Chrome, porque rodariam script com a internet dele e furariam a trava de dados. Planilha, documento e apresentação não têm programa: o pedido volta com uma frase que manda usar o terminal, e o clique duplo mostra um aviso.

Antes de cada uso, `chrome.py` pergunta a versão ao Chrome pelo cano. Sem resposta em 20 segundos, ele é aberto de novo.

## Três usuários dentro da caixa

`bot` roda os comandos e o terminal do app, `mesa` roda a área de trabalho e `navegador` roda o Chrome. Só `mesa` e `navegador` estão no grupo `tela`, o único que alcança o X11 e a área de transferência. Os três dividem `/trabalho` pelo grupo `trabalho`. Em cada casa, `Desktop`, `Área de Trabalho` e `Documentos` são atalhos para `/trabalho`, então o que é salvo ali aparece na aba Arquivos do app.

`abrirNaMesa` aceita um programa da lista fixa ou um caminho dentro de `/trabalho`. O caminho é resolvido já como o usuário `mesa`, e o que aponta para fora é recusado.

O que `testes/caixa-seguranca-docker.test.ts` confere dentro da caixa de verdade: o bot não vira root; não lê a casa de outro bot nem a pasta do servidor; não alcança a máquina, a rede local, `169.254.169.254` nem o `127.0.0.1` do servidor; com a internet cortada nada sai; não abre o X11 nem o perfil do Chrome; um arquivo Python plantado em `/trabalho` não roda como `mesa` ou `navegador`; atalho e `..` não levam o app para fora.

## Limites

* O Chrome tenta abrir com a proteção interna. Quando o ambiente bloqueia essa partida, o corpo tenta novamente com `--no-sandbox`. Nessa condição uma falha no navegador pode atingir o perfil e os arquivos acessíveis a ele. A configuração do Docker e a do sistema hospedeiro ficam intactas.
* Cortar a internet do terminal não impede o bot de agir pelo navegador com as ferramentas dele, que passam por confirmação própria. Para fechar toda saída da caixa, corte as duas origens.
* `/trabalho` é compartilhada: o que o Chrome baixa e o que a mesa salva o bot lê e altera. O app do lado de fora não segue atalhos criados lá dentro.
* Variáveis do comando são entregues no ambiente do processo. A máscara na saída cobre os valores literais. Não protege contra um programa que transforme ou copie um valor, nem contra outro processo do mesmo usuário com acesso ao ambiente. Não envie segredos a comandos sem autorização.
* A pasta montada precisa aceitar permissões e ACLs do Linux. Os dados das contas do navegador e os programas instalados não entram no diretório de trabalho. Ao fazer backup, inclua também os volumes se quiser conservar esses dados.

## Testes

Em `app/`, execute `node --import tsx --test testes/caixa.test.ts`. Para a integração, defina `TIMOBOT_TESTE_DOCKER=1` e rode `node --import tsx --test testes/caixa-docker.test.ts`. Esse segundo teste usa o Docker local, o PyPI e example.com. A variável opcional `TIMOBOT_FOTOS` indica onde gravar as fotos.

## Medição em 2026-12-29

Linux ARM64 com 2 processadores, Docker 29.1.3, Chrome oficial 159. Carga média perto de 2. CPU em `docker stats`, em percentual de um processador.

| O quê | Medido |
|---|---|
| Ligar até o primeiro comando responder, com a imagem pronta (3 vezes) | 1,2 s, 0,8 s, 0,8 s |
| Ligar até haver uma aba do Chrome acessível (3 vezes) | 2,7 s, 2,2 s, 2,2 s |
| Memória parada, com o Chrome numa aba nova | 331 a 337 MiB |
| CPU parada | 0,4% a 1,8% |
| Conteúdo da imagem | 3,61 GB em disco, 896.769.856 bytes de conteúdo |
| Montar a imagem do zero | perto de 9 minutos, quase tudo gravando as camadas |
| Renovar só o Chrome, com a base pronta | perto de 2 minutos |

Nesta máquina, a criação do espaço de nomes pelo usuário do navegador falhou e o Chrome precisou de `--no-sandbox`. Nenhum privilégio extra foi dado ao contêiner para contornar o bloqueio.

## Referência

A função que calcula os tamanhos das mensagens em `rfb.ts` adapta as regras de `bots/desktop/rfb_filter.py` do Hermes Agent (MIT). O filtro daqui exige RFB 3.8 e permite redimensionar a tela durante a observação.
