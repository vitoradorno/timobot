# Aplicativo de computador

Feito em 2026-12-29, na 1.1, depois da aprovação do visual. Fica em `timobot/desktop/`; como montar e o que falta provar está no [LEIAME](../../desktop/LEIAME.md) da pasta, e o guia de uso é o artigo [Aplicativo de computador](../4-manual/25-aplicativo-de-computador.md).

- **O que é:** um programa para Windows, Mac e Linux, em Electron, com o mesmo pacote do instalador e um Node próprio dentro.
- **Primeira tela, com duas escolhas:** "Usar neste computador" (liga o Timobot ali mesmo, com os dados em `~/.timobot`, e aproveita um que já esteja ligado) ou "Entrar no meu servidor" (o endereço é conferido antes de abrir).
- **Jeito de programa de verdade:** barra de título que acompanha o tema, ícone perto do relógio que mantém as rotinas trabalhando com a janela fechada, avisos com contador, ligar com o sistema, atalho global, uma janela só, tamanho e lugar lembrados, link de fora no navegador, corretor em português.
- **Segurança:** a tela não enxerga o sistema, a navegação fica presa ao endereço escolhido e a ponte entre os dois é pequena.
- **Montagem:** no GitHub, uma máquina de cada sistema. O programa montado liga, cria conta, conversa e fotografa antes de virar instalador.
- **Certificado:** sem um certificado pago, o Windows mostra o aviso azul de "editor desconhecido" e o Mac pede para liberar nas configurações.
- **Versão nova:** a tela de Instalação avisa e a pessoa baixa o instalador novo. Para o programa se atualizar sozinho, ele precisa de um endereço público (variável `TIMOBOT_ATUALIZACAO`).
- **O que veio de fora:** perto de 45 linhas do OpenMausBot (Apache-2.0), com crédito em `regras.mjs` e `lancador.mjs`.
