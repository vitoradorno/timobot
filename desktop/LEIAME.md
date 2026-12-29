# Timobot no computador

O programa para Windows, Mac e Linux. Abre a tela do próprio servidor (o daqui de dentro ou o seu) numa janela própria.

## Montar

Precisa do Node 22.24 e das dependências das duas pastas (`npm ci` em `app/` e em `desktop/`).

```sh
cd desktop
npm test            # regras de endereço, navegação, janela e porta
npm run montar      # prepara e monta para o sistema em que você está
npm run provar      # abre o programa montado, fotografa e confere
```

Os instaladores saem em `dist/`. Cada sistema monta o seu: o `.exe` no Windows, o `.dmg` no Mac, `.deb` e AppImage no Linux. No GitHub, rode "Aplicativo de computador" em Actions, ou crie uma etiqueta `v*`.

`provar` usa uma pasta de dados temporária e não encosta no seu Timobot. As fotos e o `prova.json` ficam em `dist/prova/` (ou em `--fotos <pasta>`).

## Assinar

Sem certificado, o programa funciona, mas o sistema avisa na primeira vez (veja o manual). Quando houver certificado, basta criar os segredos no GitHub:

| Sistema | Segredos |
|---|---|
| Windows | `WIN_CSC_LINK` (o `.pfx` em base64), `WIN_CSC_KEY_PASSWORD` |
| Mac | `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` |

## Atualização automática

Vem desligada. Para ligar, crie a variável `TIMOBOT_ATUALIZACAO` no repositório com o endereço de uma pasta pública que sirva os instaladores e os arquivos `latest*.yml`. Nenhuma chave vai dentro do programa, por isso um repositório particular não serve de endereço.

## Onde ficam as coisas

- Dados do Timobot usado "neste computador": `~/.timobot` (no Windows, `C:\Users\você\.timobot`).
- Preferências e registro do programa: `%APPDATA%\Timobot` no Windows, `~/Library/Application Support/Timobot` no Mac, `~/.config/Timobot` no Linux.
- Atalho global: desligado. Para trocar a combinação, grave `"atalho": "CommandOrControl+Alt+T"` no `config.json` das preferências.

## Versão do Node que vai junto

`22.24.0`, baixado de nodejs.org na montagem e conferido com `node.sha256`. Para trocar, mude os dois.

Partes adaptadas do OpenMausBot (Apache-2.0): veja `LICENSE-OpenMausBot` e `NOTICE-OpenMausBot`. Electron e electron-builder são MIT; electron-updater também.
