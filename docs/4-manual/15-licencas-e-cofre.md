---
titulo: Licenças, trava de dados e cofre
resumo: O que o bot pode fazer sozinho, o que pergunta antes e onde ficam as senhas.
grupo: Segurança
ordem: 1
personagem: cinza caixa
procura: permissão aprovar negar segurança senha cofre trava regra confirmar compra segunda ia revisora
---

O bot lê e pesquisa sozinho. O que sai da máquina ou muda algo fora dela pede a sua licença.

## Os pedidos

Quando o bot quer fazer algo sensível, aparece um cartão com o que vai acontecer, o comando inteiro (no terminal) e, no navegador, uma foto da página. Você escolhe **Permitir**, **Por mais tempo** ou **Negar**.

- Só o botão vale como sim. Escrever "pode" não permite: o bot para, lê a sua mensagem e pede de novo.
- Membro permite só "desta vez". Permitir "sempre", guardar conta no cofre pelo cartão de login e liberar segredo são de quem administra o espaço.
- No terminal com segredo, **Sempre, só para ...** só aparece quando o comando diz o endereço de destino por extenso, não leu outro dado seu, só consulta (se já leu coisa de fora) e quem pediu não é membro.
- O pedido espera 30 minutos. Se o prazo acabar ou o app reiniciar, um clique antigo nunca executa a ação e o cartão avisa que venceu.
- Compra e pagamento nunca ficam liberados para sempre: é um sim de cada vez.

## A segunda IA

Uma segunda IA confere as ações de risco antes de elas acontecerem. É um modelo leve de uma IA que você já ligou no Timobot, de outro fabricante quando houver mais de um. Ela recebe só o seu pedido e os dados da ação, com senhas e chaves escondidas. Não vê o resto da conversa, não abre o cofre e não usa ferramenta nenhuma.

Você escolhe o modo em **Configurações**, aba **Permissões**, em **Segunda IA**:

- **Desligada**: só as regras fixas e você decidem cada pedido.
- **Avisar** (padrão): o cartão aparece na hora e a opinião da segunda IA entra nele em poucos segundos. Quando ela vê perigo, o botão **Negar** fica vermelho, mas quem decide é sempre você.
- **Decidir o que é seguro**: ações leves que ela considera seguras e claramente pedidas por você passam sem perguntar. Tudo o que passa fica registrado na conversa com a opção **Perguntar da próxima vez**.

O que pode passar sozinho no modo Decidir é uma lista curta: criar ou mudar arquivo na pasta do bot, abrir página pública, botões de filtrar, pesquisar e salvar rascunho no site em que ele já está, e criar ou ajustar rascunho, tarefa, evento, página, pasta e etiqueta num aplicativo, desde que não envolva outra pessoa. Todo o resto continua perguntando: compra, pagamento, senha, segredo, apagar, publicar, mandar mensagem, compartilhar, mudar permissão, instalar programa e tudo que a trava de dados segura.

A segunda IA nunca passa por cima das regras fixas. Uma regra **Sempre permitir** sua continua valendo, com uma exceção: se o bot leu coisa de fora naquela tarefa e a segunda IA estranhou a ação, ela volta a perguntar.

Se a segunda IA falhar, o Timobot tenta outra das suas. No modo Decidir ele espera até 10 segundos antes de mostrar o cartão; com o cartão aberto, a opinião ainda pode chegar em até 30 segundos. Sem opinião, você decide como sempre decidiu. Cada tarefa faz no máximo 6 consultas, e o gasto aparece no **Uso** como **Segunda IA**.

Os dados da ação vão para a empresa da IA que confere. Se não quiser isso, escolha **Desligada**.

## O que passa sem perguntar

No modo **Revisão automática**, passam sozinhos: ler e pesquisar, abrir página pública, criar e mudar arquivo na pasta do próprio bot, consultar um aplicativo e rodar comando dentro do computador dele. Perguntam: enviar, publicar, apagar, clicar num botão de site que parece confirmar algo, e usar a rede para mandar dados.

Quer ver mais pedidos? Abra **Configurações**, aba **Permissões**, e escolha **Sempre perguntar**. Comandos que ficam dentro do computador do bot continuam passando sozinhos.

## Exceções

Na mesma aba você adiciona regras como **Perguntar antes** ou **Nunca perguntar** para um tipo de ação, ou para tudo em um aplicativo. Só quem administra o espaço mexe aqui.

## A trava de dados

O golpe mais comum contra um bot é um texto escondido num e-mail ou numa página pedindo para mandar os seus dados para fora. A trava existe por isso.

Depois que o bot lê algo seu (anexo, aplicativo, conta num site, arquivo da pasta do bot ou segredo do cofre), ele perde o passe livre: abrir outro site, escrever em página, usar a internet no terminal ou agir num aplicativo volta a pedir licença. Um site em que você entrou com as próprias mãos também conta como conta sua.

Assim que a tarefa lê um dado seu, a internet do terminal e da área de trabalho desliga na hora, e a pasta do bot fica marcada. Em tarefas seguintes desse bot, se a pasta já estiver marcada, a internet do terminal já começa desligada. O que o bot leu continua valendo por 24 horas naquela conversa, mesmo se o Timobot reiniciar. Num grupo, vale para todos os bots do grupo. Bot chamado por outro herda o que o outro leu e devolve o que leu.

Depois de ler coisa de fora, o bot também mostra um cartão com o texto inteiro antes de guardar memória, regra ou habilidade, de criar, mudar ou excluir rotina, de criar bot e de apagar memória ou regra. Apagar rotina, memória ou regra sempre passa pelo cartão nesse caso.

Sites que você mesmo citou no pedido já vão liberados. Pesquisa curta e comum também passa, porque as palavras vão só para o buscador. Se a pesquisa tiver número longo, e-mail, endereço de site ou texto comprido, o bot mostra os termos e pergunta. Dá para escolher "qualquer site" ou liberar pesquisas só para aquela tarefa.

A trava vem ligada. Desligar é em **Configurações**, aba **Permissões**, **Perguntar depois de ler dados seus**.

## O cofre

O cofre guarda contas de sites para o bot entrar por você.

1. Abra **Configurações**, aba **Cofre**, e clique em **Adicionar conta**.
2. Escreva o site, o usuário e a senha.
3. Clique em **Guardar**.

A senha fica cifrada na máquina do Timobot, vai direto para a página e nunca aparece de volta, nem para você nem para o bot. Ela não vai para a IA.

No terminal, só quem administra o espaço pode liberar um segredo do cofre, e só pelo aplicativo. Quando o comando traz o endereço de destino por extenso, a internet do terminal abre só para aquele destino durante o comando (e a opção **Sempre, só para ...** vale só para aqueles endereços). No espaço de time, essa opção vale só para tarefa mandada por quem administra: se um membro pedir, ou mudar o que uma rotina faz, o cartão volta a aparecer. Sem destino por extenso, o cartão avisa que a internet fica aberta enquanto o comando roda e pergunta todas as vezes. Enquanto um comando com segredo roda, nenhum outro comando começa no terminal daquele bot. Quando o comando termina, o segredo passa a contar como dado lido, qualquer conexão conta como leitura de fora e a internet do terminal desliga. Valores do cofre com 8 letras ou mais são cobertos em toda saída do terminal.

:::cuidado
A chave que abre o cofre fica no mesmo computador, e vai junto nas cópias de segurança. Quem tiver a máquina ou a cópia tem as senhas. Guarde as cópias como se fossem uma senha.
:::

## Boas práticas

- Dê ao bot uma conta com poucas permissões, não a sua conta principal.
- Leia a foto e os dados do cartão antes de clicar.
- Se algo parece estranho, **Negar** e pergunte ao bot por que ele quer fazer aquilo.
