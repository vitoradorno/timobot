# Timobot no celular

Aplicativo Android próprio, em Kotlin, sem Expo, sem Firebase e sem conta em serviço nenhum. A tela é o Timobot do servidor de cada pessoa; o aplicativo faz em volta o que um site não faz. No iPhone, o Timobot entra na tela de início pelo Safari (manual "No celular").

## Montar

Quem monta é o GitHub: em **Actions**, rode "Aplicativo Android", ou crie uma etiqueta `v*`. O fluxo testa as regras, monta o `.apk`, abre no emulador contra um Timobot de teste e guarda as fotos (`android-fotos`).

Numa máquina com JDK 21 e o Android SDK (x86_64 ou Mac):

```sh
cd celular/android
./gradlew testDebugUnitTest assembleDebug
```

O `.apk` sai em `app/build/outputs/apk/debug/`. A versão vem de `app/package.json`.

Mudou uma dependência: `./gradlew :app:dependencies --write-locks` atualiza `app/gradle.lockfile`.

## Chave de publicação

A deste repositório foi criada em 2026-12-29 e está nos segredos abaixo. Num repositório novo, sem chave, sai a versão de teste (`-teste.apk`), assinada com uma chave que muda a cada montagem: para atualizar, é preciso desinstalar antes. Para distribuir ao time, crie a chave **uma vez** e guarde bem. Quem perde a chave não consegue mais atualizar o app instalado.

```sh
keytool -genkeypair -v -keystore timobot.jks -alias timobot -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 timobot.jks > timobot.jks.base64     # no Mac: base64 -i timobot.jks
```

No GitHub, em **Settings**, **Secrets and variables**, **Actions**, crie:

| Segredo | Valor |
|---|---|
| `ANDROID_CHAVE_BASE64` | o conteúdo de `timobot.jks.base64` |
| `ANDROID_CHAVE_SENHA` | a senha do arquivo |
| `ANDROID_CHAVE_APELIDO` | `timobot` |
| `ANDROID_CHAVE_SENHA_CHAVE` | a senha da chave (a mesma, se não criou outra) |

Guarde `timobot.jks` e a senha num cofre, fora do repositório, e apague o `.base64`.

## Como é por dentro

| Arquivo | O que faz |
|---|---|
| `Regras.kt` | endereço, navegação, `/api/saude`, leitura do fluxo de avisos. Sem Android, testado em `RegrasTest.kt` |
| `Principal.kt` | a WebView, voltar, atalhos, link `timobot://`, compartilhar |
| `Telas.kt` | entrar no servidor e tela de erro |
| `Arquivos.kt` | câmera, galeria, anexos e downloads |
| `Voz.kt` | ouvir e falar com o que o aparelho tem |
| `ServicoDeAvisos.kt`, `Avisos.kt` | uma conexão por espaço em `/e/<id>/api/avisos/fluxo` e as notificações |

A página fala com o aplicativo por `window.TimobotAndroid`, que só existe para a origem do servidor escolhido (`app/web/src/telas/celular/aparelho.ts`).

Segurança: navegação presa ao servidor, certificado inválido recusado, `http://` só em rede particular, sem acesso a arquivo local, sem cópia automática do Android, tela protegida na aba Cofre. A sessão são os cookies da WebView; senha nunca é guardada.

## O que só um aparelho de verdade prova

- Câmera, galeria e escolha de arquivo em cada fabricante.
- Avisos com a tela apagada e economia de bateria (Xiaomi, Samsung e outros encerram serviços).
- Voltar a ouvir depois de reiniciar o aparelho e depois de trocar de rede.
- Conversa por voz (depende do reconhecimento e da voz instalados).
- Teclado sobre o campo, barras do sistema, girar e tema escuro.
- Atalhos do ícone, compartilhar de outros apps e link `timobot://` lido pela câmera.

A letra é a Geist (`OFL-Geist.txt`).
