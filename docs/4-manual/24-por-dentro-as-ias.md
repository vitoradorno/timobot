---
titulo: Como cada IA é usada, e de onde vem o projeto
resumo: Os motores, a permissão, o limite de uso e o que aproveitamos de projetos abertos.
grupo: Por dentro
ordem: 4
personagem: roxo palheta
procura: motor claude code codex antigravity api projetos abertos licença créditos
---

"Motor" é o jeito de falar com uma IA. O Timobot tem quatro.

| Motor | Como funciona |
|---|---|
| Claude | Usa o programa oficial Claude Code, com a conta da máquina ou uma chave da Anthropic. |
| Codex | Usa o programa oficial Codex, com o ChatGPT da máquina ou uma chave da OpenAI. |
| Antigravity | Usa o programa do Google, experimental, só no espaço pessoal. |
| Chave de API | O próprio Timobot fala com o provedor. Não precisa instalar nada. |

## Como a permissão funciona

As IAs não mexem no mundo direto. Elas pedem uma ferramenta: ler um arquivo, abrir um site, enviar. O Timobot decide: roda, pergunta a você ou recusa. O sim vem sempre de um botão seu, nunca de um texto da conversa.

## Quando o limite acaba

Se a IA responde que acabou o limite antes de escrever, o Timobot passa para a próxima da [fila de reserva](/ajuda/inteligencia#quando-a-ia-acaba) e conta à nova IA o que aconteceu antes. Quando o limite zera, ele volta à de sempre.

## Trocar de IA no meio

Cada IA sabe até que mensagem viu. O que foi dito depois, por colegas, outros bots, rotinas ou outra IA, entra no começo da próxima mensagem.

## O que veio de fora

O Timobot é um programa próprio. Aproveita trechos de projetos abertos, com crédito:

- **OpenMausBot** e **Rakazo** (licença Apache 2.0): ligação com o Antigravity, leitor de PDF, parte dos gráficos das páginas e do teclado do celular.
- **Hermes Agent** (licença MIT): código de liberação dos canais, pausa por limite, leitura de erros das chaves e parte do filtro da tela remota.

Outros projetos foram só estudados, sem código, por terem licenças que não permitem levar. A lista completa, arquivo por arquivo, está no arquivo `AVISOS-DE-TERCEIROS.md`, que acompanha o programa.
