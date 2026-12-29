---
titulo: Cópia de segurança e atualização
resumo: Guardar os dados, voltar no tempo e trocar de versão sem perder nada.
grupo: Instalação
ordem: 3
papel: instalacao
personagem: ambar favo
procura: backup restaurar voltar versão atualizar
---

O Timobot faz uma cópia sozinho todo dia, na hora mais quieta.

## Ver e fazer cópias

Em **Configurações**, aba **Instalação**, no cartão **Cópias de segurança**, clique em **Copiar agora**. No terminal:

```
timobot copia criar
timobot copia listar
```

Para proteger a cópia com senha: `timobot copia criar --senha`.

## Onde ficam

Na pasta `copias` dentro dos dados, na mesma máquina. **Leve uma para fora de vez em quando.** Se o disco quebrar, a cópia que está nele vai junto.

:::cuidado
A cópia leva a chave do cofre. Guarde como se fosse uma senha.
:::

São guardadas as cópias recentes: 7 diárias, 4 semanais, 3 de antes de atualizar ou restaurar e as 5 últimas feitas por você.

## O que a cópia não leva

Perfis de navegador dos computadores dos bots, prévias, certificados e o que o próprio computador do bot instalou. Os arquivos da pasta de trabalho dos bots entram.

## Restaurar

1. Rode `timobot copia listar` e veja o número. O 1 é a mais nova.
2. Rode `timobot copia restaurar 1` e confirme.

Tudo que foi feito depois daquela cópia sai do Timobot. O que há agora é guardado numa pasta ao lado, caso precise. Depois de restaurar, todo mundo entra de novo, os convites em aberto deixam de valer e é bom conferir quem está em cada espaço. Se a restauração for interrompida no meio, ela continua sozinha ao abrir o Timobot.

## Mudar de máquina

1. Na antiga, rode `timobot copia criar --senha` e leve o arquivo.
2. Na nova, instale o Timobot.
3. Rode `timobot copia restaurar /caminho/do/arquivo` e digite a mesma senha.

## Atualizar

Em **Configurações**, aba **Instalação**, o cartão **Versão** avisa quando sai versão nova, mostra o que mudou e tem o botão **Atualizar agora**. Se um bot estiver trabalhando, ele pergunta antes.

Pelo terminal, com o arquivo: `timobot atualizar timobot-<versão>.tgz`.

Antes de trocar, o Timobot faz uma cópia, ensaia a versão nova e prepara o computador dos bots, se ele mudou. Se a versão nova não ligar, volta sozinho para a anterior. Para voltar depois: `timobot voltar`.

Com Docker: `docker compose pull && docker compose up -d`. No aplicativo de computador, ele mesmo atualiza.

O Timobot pergunta ao GitHub uma vez por dia se há versão nova, quando alguém abre essa aba, e não manda nada sobre você. Dá para desligar no mesmo cartão. Com repositório particular, cole ali uma chave só de leitura: ela fica cifrada na máquina.

## Está tudo bem?

Na mesma aba, ou com `timobot conferir`, cada parte aparece como certa, com atenção ou com erro, e diz o que fazer.
