// O programa: uma janela, a barra de título nossa e, embaixo dela, a tela do próprio servidor escolhido.
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, Notification, screen, session, shell, systemPreferences, Tray, WebContentsView, clipboard, net } from "electron";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { conferir, conversa, diagnostico, endereco, limites, navegar, escolherPorta } from "./regras.mjs";
import { ligarEmbutido, portaLivre, portaQualquer } from "./servidor.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PROVA = process.env.TIMOBOT_PROVA ? path.resolve(process.env.TIMOBOT_PROVA) : null;
const RECURSOS = app.isPackaged ? process.resourcesPath : path.join(AQUI, "recursos");
const EMBUTIDO = {
  node: path.join(RECURSOS, "node", process.platform === "win32" ? "node.exe" : "bin/node"),
  pasta: path.join(RECURSOS, "servidor"),
  lancador: path.join(app.isPackaged ? process.resourcesPath : AQUI, "lancador.mjs"),
};
const TELA = pathToFileURL(path.join(AQUI, "recursos/tela/index.html")).href;
const icone = (nome) => path.join(AQUI, "recursos/icones", nome);
const BARRA = 36;
const NO_MAC = process.platform === "darwin";
const ATALHO = "CommandOrControl+Shift+Space";
/** A montagem recebeu um endereço de atualização. Sem ele, a tela de Instalação avisa e a pessoa baixa o instalador novo. */
const SE_ATUALIZA = app.isPackaged && fs.existsSync(path.join(process.resourcesPath, "app-update.yml"));

app.setName("Timobot");
if (process.platform === "win32") app.setAppUserModelId("br.timobot.desktop");
if (PROVA) app.setPath("userData", path.join(PROVA, "perfil"));
const DADOS = process.env.TIMOBOT_DADOS?.trim() || (PROVA ? path.join(PROVA, "dados") : path.join(os.homedir(), ".timobot"));

let janela, tela, bandeja, config, embutido = null, ligando = null;
/** O servidor na tela: { chave, origem, visao }. */
let aberto = null;
let estado = { fase: "escolha" };
let cores; // da tela do servidor aberto
let vez = 0;
let saindo = false;
let atualizacao = null;
const avisos = new Set();
// Pela rede do Chrome: vale o certificado e o proxy que o sistema já usa.
const servidorDe = (origem) => conferir(origem, (url, opcoes) => net.fetch(url, opcoes));
const religadas = [];
const registro = () => path.join(app.getPath("userData"), "registros", "servidor.log");

function lerConfig() {
  try {
    const salvo = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "config.json"), "utf8"));
    if (Array.isArray(salvo.servidores)) return salvo;
  } catch {
    // Primeira vez, ou arquivo estragado: começa do zero.
  }
  return { servidores: [] };
}

function gravar() {
  const arquivo = path.join(app.getPath("userData"), "config.json");
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(`${arquivo}.novo`, JSON.stringify(config, null, 2), { mode: 0o600 });
  fs.renameSync(`${arquivo}.novo`, arquivo);
}

const nomeDe = (chave) => (chave === "local" ? "Este computador" : new URL(chave).host);

function mudar(novo) {
  estado = { ...novo, cores, anterior: novo.fase === "escolha" && config.atual ? nomeDe(config.atual) : undefined };
  aberto?.visao.setVisible(estado.fase === "aberto");
  tela?.send("estado", estado);
  montarMenus();
}

// ---------- servidor deste computador ----------

/** Liga o Timobot daqui, ou aproveita o que já está na porta. Devolve o endereço a abrir. */
async function garantirLocal() {
  if (embutido?.vivo()) return { origem: embutido.origem, inicio: "/" };
  return (ligando ??= (async () => {
    const esperada = JSON.parse(fs.readFileSync(path.join(EMBUTIDO.pasta, "package.json"), "utf8")).version;
    // A prova nunca aproveita um Timobot já ligado: ela tem de ligar o de dentro do pacote.
    const escolha = PROVA
      ? { porta: Number(process.env.TIMOBOT_PORTA) || (await portaQualquer()), existente: false }
      : await escolherPorta(8466, portaLivre, (p) => servidorDe(`http://127.0.0.1:${p}`).then(() => true, () => false));
    if (escolha.existente) return { origem: `http://127.0.0.1:${escolha.porta}`, inicio: "/" };
    let porta = escolha.porta;
    // A mesma porta de antes mantém a mesma origem, e com ela o que a tela guardou.
    if (!porta) porta = config.porta && (await portaLivre(config.porta)) ? config.porta : await portaQualquer();
    const servidor = await ligarEmbutido({ ...EMBUTIDO, dados: DADOS, porta, registro: registro(), aoMorrer, seAtualiza: SE_ATUALIZA });
    const origem = `http://127.0.0.1:${servidor.porta}`;
    const versao = await servidorDe(origem);
    if (versao !== esperada) {
      await servidor.parar();
      throw Error(`O servidor respondeu com a versão ${versao}, e a esperada era ${esperada}.`);
    }
    embutido = { ...servidor, origem, versao };
    if (!PROVA) { config.porta = servidor.porta; gravar(); }
    return { origem, inicio: servidor.codigo ? `/#codigo=${encodeURIComponent(servidor.codigo)}` : "/" };
  })().finally(() => { ligando = null; }));
}

function aoMorrer() {
  embutido = null;
  const agora = Date.now();
  while (religadas.length && agora - religadas[0] > 600_000) religadas.shift();
  if (saindo || religadas.length >= 3) {
    if (!saindo && config.atual === "local") mudar({ fase: "falha", nome: nomeDe("local"), motivo: `O Timobot parou várias vezes. O motivo está em ${registro()}` });
    return;
  }
  religadas.push(agora);
  setTimeout(() => {
    if (config.atual === "local") void abrir("local");
    else void garantirLocal().catch(() => {});
  }, 1500);
}

// ---------- abrir um servidor ----------

function fecharVisao() {
  if (!aberto) return;
  cores = undefined;
  pintar();
  janela?.contentView.removeChildView(aberto.visao);
  aberto.visao.webContents.close();
  aberto = null;
}

const particao = (chave) => `persist:srv-${createHash("sha256").update(chave).digest("hex").slice(0, 16)}`;

function preparSessao(sessao, origem) {
  const pode = (permissao, de, detalhes) => {
    if (URL.parse(de ?? "")?.origin !== origem) return false;
    if (permissao === "media") return !detalhes?.mediaTypes?.includes("video") && detalhes?.mediaType !== "video";
    return ["notifications", "fullscreen", "clipboard-sanitized-write"].includes(permissao);
  };
  sessao.setPermissionCheckHandler((_, permissao, de, detalhes) => pode(permissao, de, detalhes));
  sessao.setPermissionRequestHandler((_, permissao, responder, detalhes) => {
    const ok = pode(permissao, detalhes.requestingUrl, detalhes);
    if (ok && permissao === "media" && NO_MAC) void systemPreferences.askForMediaAccess("microphone").then(responder);
    else responder(ok);
  });
  if (!NO_MAC) sessao.setSpellCheckerLanguages(["pt-BR", "en-US"]);
  if (!sessao.listenerCount("will-download")) {
    sessao.on("will-download", (_, item, contents) => {
      item.setSaveDialogOptions({ defaultPath: path.join(app.getPath("downloads"), item.getFilename()) });
      // Janela aberta só para baixar ficaria em branco.
      const dona = BrowserWindow.fromWebContents(contents);
      if (dona && dona !== janela && !contents.getURL()) dona.close();
    });
  }
}

const seguro = (particaoDe, preload) => ({ partition: particaoDe, preload, contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: true, backgroundThrottling: false });

function vigiar(contents, origem, particaoDe) {
  const fora = (url) => { if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url); };
  const prender = (evento, url) => {
    const destino = navegar(url, origem);
    if (destino === "aqui") return;
    evento.preventDefault();
    if (destino === "fora" || url.startsWith("mailto:")) fora(url);
  };
  contents.on("will-navigate", prender);
  contents.on("will-redirect", (evento, url, _, principal) => { if (principal !== false) prender(evento, url); });
  contents.on("context-menu", (_, dados) => menuDeContexto(contents, dados));
  contents.on("will-attach-webview", (evento) => evento.preventDefault());
  contents.setWindowOpenHandler(({ url, frameName }) => {
    // Entrar num aplicativo (OAuth) precisa de uma janela que a tela consiga acompanhar.
    const entrada = frameName === "timobot-oauth" && /^https?:/i.test(url);
    if (!entrada && navegar(url, origem) !== "aqui") {
      fora(url);
      return { action: "deny" };
    }
    return { action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, parent: undefined, webPreferences: seguro(particaoDe) } };
  });
  contents.on("did-create-window", (filha, { frameName }) => {
    filha.removeMenu();
    if (frameName === "timobot-oauth") {
      // A janela de entrada passeia pelo site do aplicativo, sem abrir outras.
      filha.webContents.setWindowOpenHandler(({ url }) => { fora(url); return { action: "deny" }; });
    } else vigiar(filha.webContents, origem, particaoDe);
  });
}

function criarVisao(chave, origem) {
  const parte = particao(chave);
  const visao = new WebContentsView({ webPreferences: seguro(parte, path.join(AQUI, "aviso.cjs")) });
  preparSessao(visao.webContents.session, origem);
  vigiar(visao.webContents, origem, parte);
  visao.setVisible(false);
  visao.webContents.on("did-fail-load", (_, codigo, descricao, url, principal) => {
    if (principal && codigo !== -3 && aberto?.visao === visao && estado.fase === "aberto") mudar({ fase: "falha", nome: nomeDe(chave), motivo: "A conexão caiu. Confira a rede e tente de novo." });
  });
  visao.webContents.on("render-process-gone", () => { if (!saindo) visao.webContents.reload(); });
  janela.contentView.addChildView(visao);
  ajustarVisao(visao);
  return visao;
}

function ajustarVisao(visao = aberto?.visao) {
  if (!visao || !janela) return;
  const { width, height } = janela.getContentBounds();
  visao.setBounds({ x: 0, y: BARRA, width, height: Math.max(0, height - BARRA) });
}

/** `chave` é "local" ou a origem de um servidor. Devolve o motivo quando não abre. */
async function abrir(chave, { naEscolha = false } = {}) {
  const minha = ++vez;
  const nome = nomeDe(chave);
  if (!naEscolha) mudar({ fase: "abrindo", nome });
  try {
    let origem = chave, inicio = "/";
    if (chave === "local") ({ origem, inicio } = await garantirLocal());
    else await servidorDe(chave);
    if (minha !== vez) return "";
    fecharVisao();
    aberto = { chave, origem, visao: criarVisao(chave, origem) };
    await aberto.visao.webContents.loadURL(origem + inicio);
    if (minha !== vez) return "";
    if (!config.servidores.includes(chave)) config.servidores.push(chave);
    config.atual = chave;
    gravar();
    mudar({ fase: "aberto", nome });
    aberto.visao.webContents.focus();
    return "";
  } catch (erro) {
    if (minha !== vez) return "";
    fecharVisao();
    const frase = /ERR_/.test(erro.message) ? diagnostico(erro) : erro.message;
    const motivo = chave === "local" ? `${frase} Detalhes em ${registro()}` : frase;
    if (!naEscolha) mudar({ fase: "falha", nome, motivo });
    return motivo;
  }
}

function escolherOutro() {
  vez++;
  fecharVisao();
  mudar({ fase: "escolha" });
  mostrar();
}

function esquecer() {
  config.servidores = config.servidores.filter((s) => s !== config.atual);
  if (aberto) void aberto.visao.webContents.session.clearStorageData();
  config.atual = undefined;
  gravar();
  escolherOutro();
}

// ---------- avisos e contador ----------

function contador(quantos) {
  if (process.platform === "win32") {
    janela?.setOverlayIcon(quantos ? nativeImage.createFromPath(icone("ponto.png")) : null, quantos ? "Novidade" : "");
  } else app.setBadgeCount(quantos);
}

function abrirConversa(caminho) {
  mostrar();
  void aberto?.visao.webContents.executeJavaScript(`history.pushState(null,"",${JSON.stringify(caminho)});dispatchEvent(new PopStateEvent("popstate"))`);
}

function avisar({ titulo, texto, conversaId, base }) {
  if (janela.isVisible() && janela.isFocused()) return;
  if (!Notification.isSupported()) return;
  const aviso = new Notification({ title: String(titulo).slice(0, 80), body: String(texto).slice(0, 240), icon: NO_MAC ? undefined : icone("icon.png") });
  avisos.add(aviso);
  contador(avisos.size);
  aviso.on("click", () => {
    if (/^(\/e\/[\w-]+)?$/.test(base) && /^[\w-]+$/.test(conversaId ?? "")) abrirConversa(`${base}/c/${conversaId}`);
    else mostrar();
  });
  aviso.show();
}

// ---------- janela, menus e bandeja ----------

function mostrar() {
  if (!janela) return;
  if (janela.isMinimized()) janela.restore();
  janela.show();
  janela.focus();
}

const coresDaBarra = () => (nativeTheme.shouldUseDarkColors ? { fundo: "#171717", texto: "#f2f2f2" } : { fundo: "#f5f5f5", texto: "#1c1c1c" });

function pintar({ fundo, texto } = coresDaBarra()) {
  if (!NO_MAC) janela?.setTitleBarOverlay?.({ color: fundo, symbolColor: texto, height: BARRA });
}

function criarJanela() {
  const principal = screen.getPrimaryDisplay();
  const areas = [principal, ...screen.getAllDisplays().filter((d) => d.id !== principal.id)].map((d) => d.workArea);
  const cores = coresDaBarra();
  janela = new BrowserWindow({
    ...limites(config.janela, areas),
    minWidth: 360, minHeight: 420, title: "Timobot", icon: icone("icon.png"), show: false,
    backgroundColor: cores.fundo,
    titleBarStyle: NO_MAC ? "hiddenInset" : "hidden",
    ...(!NO_MAC && { titleBarOverlay: { color: cores.fundo, symbolColor: cores.texto, height: BARRA } }),
    webPreferences: seguro("persist:entrada", path.join(AQUI, "ponte.cjs")),
  });
  tela = janela.webContents;
  tela.on("will-navigate", (e) => e.preventDefault());
  tela.setWindowOpenHandler(() => ({ action: "deny" }));
  tela.session.setPermissionRequestHandler((_, __, responder) => responder(false));
  janela.once("ready-to-show", () => janela.show());
  if (config.maximizada) janela.maximize();
  let espera;
  const guardar = () => {
    ajustarVisao();
    clearTimeout(espera);
    espera = setTimeout(() => {
      if (!janela || janela.isDestroyed()) return;
      config.maximizada = janela.isMaximized();
      config.janela = janela.getNormalBounds();
      gravar();
    }, 500);
  };
  for (const evento of ["resize", "move", "maximize", "unmaximize", "enter-full-screen", "leave-full-screen"]) janela.on(evento, guardar);
  janela.on("focus", () => { avisos.clear(); contador(0); aberto?.visao.webContents.focus(); });
  janela.on("close", (evento) => {
    if (saindo || PROVA) return;
    evento.preventDefault();
    if (!bandeja) return void sair();
    janela.hide();
    if (!config.avisouBandeja && Notification.isSupported()) {
      new Notification({ title: "O Timobot continua ligado", body: "As rotinas seguem trabalhando. Para fechar de vez, use o ícone perto do relógio e escolha Sair." }).show();
      config.avisouBandeja = true;
      gravar();
    }
  });
  void janela.loadURL(TELA);
}

function menuDeContexto(contents, d) {
  const itens = [];
  if (d.misspelledWord) {
    for (const palavra of d.dictionarySuggestions.slice(0, 5)) itens.push({ label: palavra, click: () => contents.replaceMisspelling(palavra) });
    itens.push({ label: "Adicionar ao dicionário", click: () => contents.session.addWordToSpellCheckerDictionary(d.misspelledWord) }, { type: "separator" });
  }
  if (d.linkURL && /^https?:/i.test(d.linkURL)) {
    itens.push({ label: "Abrir no navegador", click: () => void shell.openExternal(d.linkURL) }, { label: "Copiar link", click: () => clipboard.writeText(d.linkURL) }, { type: "separator" });
  }
  if (d.mediaType === "image") {
    itens.push({ label: "Copiar imagem", click: () => contents.copyImageAt(d.x, d.y) }, { label: "Salvar imagem…", click: () => contents.downloadURL(d.srcURL) }, { type: "separator" });
  }
  if (d.isEditable) itens.push({ label: "Recortar", role: "cut", enabled: d.editFlags.canCut });
  if (d.isEditable || d.selectionText) itens.push({ label: "Copiar", role: "copy", enabled: d.editFlags.canCopy });
  if (d.isEditable) itens.push({ label: "Colar", role: "paste", enabled: d.editFlags.canPaste });
  if (d.isEditable || d.selectionText) itens.push({ label: "Selecionar tudo", role: "selectAll" });
  if (itens.length) Menu.buildFromTemplate(itens).popup();
}

function ligarComSistema(ligado) {
  if (process.platform === "linux") {
    const arquivo = path.join(app.getPath("appData"), "autostart", "timobot.desktop");
    if (!ligado) return fs.rmSync(arquivo, { force: true });
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo, `[Desktop Entry]\nType=Application\nName=Timobot\nExec="${process.env.APPIMAGE || process.execPath}" --escondido\n`);
  } else app.setLoginItemSettings({ openAtLogin: ligado, args: ["--escondido"] });
}

const comecaComSistema = () => (process.platform === "linux"
  ? fs.existsSync(path.join(app.getPath("appData"), "autostart", "timobot.desktop"))
  : app.getLoginItemSettings({ args: ["--escondido"] }).openAtLogin);

function atalhoGlobal(ligado) {
  globalShortcut.unregisterAll();
  if (!ligado) return;
  let ok = false;
  try { ok = globalShortcut.register(config.atalho || ATALHO, mostrar); } catch { /* atalho escrito errado */ }
  if (!ok) void dialog.showMessageBox(janela, { message: "Não deu para ligar o atalho.", detail: "Outro programa já usa essa combinação." });
}

function itensDeServidor() {
  return [
    ...config.servidores.map((chave) => ({ label: nomeDe(chave), type: "radio", checked: chave === config.atual && estado.fase !== "escolha", click: () => { mostrar(); void abrir(chave); } })),
    ...(config.servidores.length ? [{ type: "separator" }] : []),
    { label: "Adicionar outro…", click: escolherOutro },
    { label: "Esquecer o atual", enabled: !!config.atual, click: esquecer },
  ];
}

const naTela = (fazer) => () => { const c = aberto?.visao.webContents ?? tela; if (c) fazer(c); };
const zoom = (passo) => naTela((c) => c.setZoomLevel(passo === 0 ? 0 : Math.max(-3, Math.min(4, c.getZoomLevel() + passo))));

function modeloDoMenu() {
  return [
    ...(NO_MAC ? [{ role: "appMenu" }] : []),
    { label: "Servidor", submenu: itensDeServidor() },
    { label: "Editar", submenu: [
      { label: "Desfazer", role: "undo" }, { label: "Refazer", role: "redo" }, { type: "separator" },
      { label: "Recortar", role: "cut" }, { label: "Copiar", role: "copy" }, { label: "Colar", role: "paste" }, { label: "Selecionar tudo", role: "selectAll" },
    ] },
    { label: "Ver", submenu: [
      { label: "Recarregar", accelerator: "CommandOrControl+R", click: naTela((c) => c.reload()) },
      { label: "Aumentar", accelerator: "CommandOrControl+=", click: zoom(0.5) },
      { label: "Diminuir", accelerator: "CommandOrControl+-", click: zoom(-0.5) },
      { label: "Tamanho normal", accelerator: "CommandOrControl+0", click: zoom(0) },
      { label: "Tela cheia", accelerator: NO_MAC ? "Ctrl+Command+F" : "F11", click: () => janela.setFullScreen(!janela.isFullScreen()) },
    ] },
    { label: "Ajustes", submenu: [
      { label: "Ligar junto com o computador", type: "checkbox", checked: !PROVA && comecaComSistema(), click: (i) => ligarComSistema(i.checked) },
      { label: "Atalho para abrir (Ctrl+Shift+Espaço)", type: "checkbox", checked: !!config.comAtalho, click: (i) => { config.comAtalho = i.checked; gravar(); atalhoGlobal(i.checked); } },
      { label: "Ver o registro do servidor", enabled: fs.existsSync(registro()), click: () => shell.showItemInFolder(registro()) },
      ...(atualizacao ? [{ label: atualizacao.pronta ? "Atualizar agora" : "Procurar atualização", click: () => void atualizacao.agir() }] : []),
    ] },
    { type: "separator" },
    { label: "Sair do Timobot", accelerator: "CommandOrControl+Q", click: () => void sair() },
  ];
}

function montarMenus() {
  Menu.setApplicationMenu(Menu.buildFromTemplate(modeloDoMenu()));
  bandeja?.setContextMenu(Menu.buildFromTemplate([
    { label: "Abrir o Timobot", click: mostrar },
    { label: "Servidor", submenu: itensDeServidor() },
    { type: "separator" },
    { label: "Sair", click: () => void sair() },
  ]));
}

function criarBandeja() {
  try {
    const imagem = nativeImage.createFromPath(icone(NO_MAC ? "bandejaTemplate.png" : "bandeja.png"));
    if (NO_MAC) imagem.setTemplateImage(true);
    bandeja = new Tray(imagem);
    bandeja.setToolTip("Timobot");
    bandeja.on("click", mostrar);
  } catch (erro) {
    // Alguns Linux não têm área de ícones: aí fechar a janela fecha o programa.
    console.error("Sem ícone perto do relógio:", erro.message);
  }
}

// ---------- sair e atualizar ----------

/** Há bot trabalhando no Timobot daqui? */
async function ocupado() {
  if (!embutido?.vivo() || aberto?.chave !== "local") return false;
  const pergunta = `(async () => { const base = location.pathname.match(/^\\/e\\/[\\w-]+/)?.[0] ?? "";
    const r = await fetch(base + "/api/estado", { signal: AbortSignal.timeout(2000) });
    return r.ok && (await r.json()).bots.some((b) => b.estado === "trabalhando"); })()`;
  return aberto.visao.webContents.executeJavaScript(pergunta).catch(() => false);
}

async function podeInterromper(botao) {
  if (!(await ocupado())) return true;
  mostrar();
  const { response } = await dialog.showMessageBox(janela, {
    type: "warning", buttons: ["Continuar ligado", botao], defaultId: 0, cancelId: 0,
    message: "Um bot está trabalhando agora.", detail: "Se sair, a tarefa para no meio.",
  });
  return response === 1;
}

async function sair(depois) {
  if (saindo) return;
  if (!PROVA && !(await podeInterromper("Sair mesmo assim"))) return;
  saindo = true;
  await ligando?.catch(() => {});
  await embutido?.parar();
  if (depois) depois();
  else app.quit();
}

/** Só existe quando a montagem recebeu um endereço de atualização. Nenhuma chave vai dentro do programa. */
async function ligarAtualizacao() {
  if (PROVA || !SE_ATUALIZA) return;
  const { autoUpdater } = (await import("electron-updater")).default;
  autoUpdater.autoInstallOnAppQuit = false;
  const procurar = () => void autoUpdater.checkForUpdates().catch(() => {});
  atualizacao = {
    pronta: false,
    async agir() {
      if (!this.pronta) return procurar();
      if (await podeInterromper("Atualizar mesmo assim")) await sair(() => autoUpdater.quitAndInstall());
    },
  };
  autoUpdater.on("update-downloaded", ({ version }) => {
    atualizacao.pronta = true;
    montarMenus();
    const aviso = new Notification({ title: `Saiu o Timobot ${version}`, body: "Clique para atualizar." });
    aviso.on("click", () => void atualizacao.agir());
    aviso.show();
  });
  montarMenus();
  procurar();
  setInterval(procurar, 6 * 3_600_000).unref();
}

// ---------- partida ----------

function ouvirPontes() {
  const daEntrada = (e) => e.sender === tela && e.senderFrame?.url === TELA;
  const daEntradaOu = (fazer) => (e, valor) => (daEntrada(e) ? fazer(valor) : null);
  ipcMain.handle("estado", daEntradaOu(() => estado));
  ipcMain.handle("ligar", daEntradaOu(() => abrir("local", { naEscolha: true })));
  ipcMain.handle("entrar", daEntradaOu(async (valor) => {
    let origem;
    try { origem = endereco(valor); } catch (erro) { return erro.message; }
    return abrir(origem, { naEscolha: true });
  }));
  ipcMain.handle("voltar", daEntradaOu(() => (config.atual ? abrir(config.atual) : "")));
  ipcMain.on("menu", (e) => { if (daEntrada(e)) Menu.buildFromTemplate(modeloDoMenu()).popup({ window: janela, x: 8, y: BARRA }); });
  ipcMain.on("evento", (e, dado) => {
    if (!aberto || e.sender !== aberto.visao.webContents || URL.parse(e.senderFrame?.url ?? "")?.origin !== aberto.origem) return;
    const cor = (v) => typeof v === "string" && /^(#[\da-f]{3,8}|rgba?\([\d .,%/]+\))$/i.test(v);
    if (dado?.tipo === "aviso") avisar(dado);
    else if (dado?.tipo === "cores" && cor(dado.fundo) && cor(dado.texto)) {
      cores = { fundo: dado.fundo, texto: dado.texto };
      pintar(cores);
      estado = { ...estado, cores };
      tela.send("estado", estado);
    }
  });
}

function abrirLink(link) {
  const caminho = conversa(link ?? "");
  if (caminho && aberto) abrirConversa(caminho);
  else mostrar();
}

async function partir() {
  config = lerConfig();
  ouvirPontes();
  if (!PROVA && config.atual) estado = { fase: "abrindo", nome: nomeDe(config.atual) };
  criarJanela();
  if (!PROVA) criarBandeja();
  montarMenus();
  nativeTheme.on("updated", () => pintar());
  if (PROVA) {
    const { provar } = await import("./prova.mjs");
    const codigo = await provar({ pasta: PROVA, janela, embutido: () => embutido, visao: () => aberto?.visao, node: EMBUTIDO.node, barra: BARRA, registro: registro() });
    saindo = true;
    await embutido?.parar();
    return app.exit(codigo);
  }
  if (process.argv.includes("--escondido") && bandeja) janela.once("ready-to-show", () => janela.hide());
  if (app.isPackaged) app.setAsDefaultProtocolClient("timobot");
  atalhoGlobal(config.comAtalho);
  void ligarAtualizacao();
  if (config.atual) tela.once("did-finish-load", () => void abrir(config.atual).then(() => abrirLink(process.argv.find((a) => a.startsWith("timobot://")))));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", (_, args) => abrirLink(args.find((a) => a.startsWith("timobot://"))));
  app.on("open-url", (evento, url) => { evento.preventDefault(); abrirLink(url); });
  app.on("activate", mostrar);
  app.on("before-quit", (evento) => { if (!saindo) { evento.preventDefault(); void sair(); } });
  app.on("window-all-closed", () => { if (saindo) app.quit(); });
  void app.whenReady().then(partir).catch((erro) => {
    console.error(erro);
    app.exit(1);
  });
}
