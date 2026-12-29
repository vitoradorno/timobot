---
titulo: Domínio próprio
resumo: Usar um endereço seu, com https, para o time entrar de qualquer lugar.
grupo: Instalação
ordem: 2
papel: instalacao
personagem: azul gota
procura: dns https certificado porta túnel cloudflare endereço externo celular proxy
---

Sem domínio, o Timobot só abre na própria máquina. Com um domínio, o time entra de outro computador ou do celular, com cadeado.

## Antes de começar

- Docker instalado.
- Um domínio seu, como `bots.minhaempresa.com.br`.
- Acesso ao painel de DNS do domínio.

## Pela tela

1. Abra **Configurações**, aba **Instalação**, no cartão **Endereço**.
2. Clique em **Usar um domínio** e escreva o nome.
3. Crie no seu DNS o registro que a tela mostrar.
4. Espere. A tela mostra cada etapa e pede o certificado sozinha. Pode fechar a janela.

## Pelo terminal

```
timobot dominio bots.minhaempresa.com.br
```

Para desligar: `timobot dominio desligar`.

## Portas fechadas

Se aparecer **Portas fechadas**, libere as portas 80 e 443 em dois lugares:

1. No painel de quem hospeda a máquina (Oracle, AWS, Azure, Google).
2. Na própria máquina. Na maioria dos Linux: `sudo ufw allow 80,443/tcp`.

Em casa, encaminhe as duas portas no roteador.

## Sem abrir portas: túnel

Se não der para abrir portas, use o **túnel** da Cloudflare. A tela pede o código do túnel e diz o que cadastrar no painel da Cloudflare.

## Só para você: Tailscale

Sem domínio, o Tailscale dá um endereço com HTTPS que só os seus aparelhos abrem.

1. Instale e entre no Tailscale na máquina do Timobot e no celular.
2. Na máquina, rode `tailscale serve --bg 8466`.
3. Em `~/.timobot-app/config.env`, ponha `TIMOBOT_ENDERECO="https://NOME.SUA-REDE.ts.net"`. O `timobot conferir` mostra o nome.
4. Rode `timobot reiniciar`.

O Timobot só explica: ele não instala nada nem entra em conta nenhuma.

## Outros avisos

| Aviso | O que significa |
|---|---|
| **O DNS aponta para outro lugar** | O registro está errado ou ainda não espalhou. Confira o valor. Na Cloudflare, deixe a nuvem cinza. |
| **Porta ocupada** | Outro programa usa as portas. Costuma ser Apache ou nginx. |
| **O certificado não saiu** | Espere um pouco e clique em **Tentar de novo**. |

:::cuidado
Com o endereço na internet, qualquer pessoa vê a tela de entrada. Use senhas fortes e convide só quem precisa.
:::

## Limites

O HTTPS com domínio próprio foi testado com um servidor de certificados em ambiente de teste, não com um domínio real na internet. Confira o endereço no celular, fora do Wi-Fi.

Se o Timobot ficar atrás de um proxy próprio sem endereço declarado, a primeira conta não pode ser criada pela internet: a tela pede para definir `TIMOBOT_ENDERECO` e reiniciar antes de continuar.
