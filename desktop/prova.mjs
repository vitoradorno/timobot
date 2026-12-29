// Prova automática: o próprio programa liga o servidor de dentro, abre as telas e fotografa.
import { app, ipcMain, Menu, nativeImage, nativeTheme, shell } from "electron";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { portaQualquer } from "./servidor.mjs";

const BANCO = `const { DatabaseSync } = require("node:sqlite"); const db = new DatabaseSync(":memory:");
db.exec("CREATE VIRTUAL TABLE t USING fts5(x, tokenize='unicode61 remove_diacritics 2')");
db.prepare("INSERT INTO t VALUES (?)").run("reunião de orçamento");
process.stdout.write(JSON.stringify({ node: process.versions.node, sqlite: process.versions.sqlite, fts5: db.prepare("SELECT count(*) n FROM t WHERE t MATCH 'orcamento'").get().n === 1 }));`;

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

async function esperar(conteudo, expressao, oque, prazo = 150_000) {
  const fim = Date.now() + prazo;
  while (Date.now() < fim) {
    if (await conteudo()?.executeJavaScript(expressao).catch(() => false)) return;
    await pausa(250);
  }
  throw Error(`Não apareceu: ${oque}`);
}

export async function provar({ pasta, janela, embutido, visao, node, barra, registro }) {
  fs.mkdirSync(pasta, { recursive: true });
  const relato = { ok: false, plataforma: process.platform, arquitetura: process.arch, empacotado: app.isPackaged, electron: process.versions.electron, programa: app.getVersion(), fotos: [] };
  const gravar = () => fs.writeFileSync(path.join(pasta, "prova.json"), `${JSON.stringify(relato, null, 2)}\n`);
  const relogio = setTimeout(() => { relato.erro = "A prova passou de 5 minutos."; gravar(); app.exit(1); }, 300_000);
  const tela = () => janela.webContents;

  /** A janela inteira: a barra vem da tela do programa e, com servidor aberto, o resto vem da tela dele. */
  async function foto(nome) {
    await pausa(1200);
    const { width, height } = janela.getContentBounds();
    let imagem = (await tela().capturePage()).resize({ width, height });
    const v = visao();
    if (v?.getVisible()) {
      const corpo = (await v.webContents.capturePage()).resize({ width, height: height - barra });
      imagem = nativeImage.createFromBitmap(Buffer.concat([imagem.crop({ x: 0, y: 0, width, height: barra }).toBitmap(), corpo.toBitmap()]), { width, height });
    }
    if (imagem.isEmpty()) throw Error(`A foto ${nome} saiu vazia.`);
    fs.writeFileSync(path.join(pasta, `${nome}.png`), imagem.toPNG());
    relato.fotos.push(`${nome}.png`);
  }

  const botao = (texto) => `(() => { const b = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(texto)}); b?.click(); return !!b; })()`;

  try {
    relato.banco = JSON.parse(execFileSync(node, ["--disable-warning=ExperimentalWarning", "-e", BANCO], { encoding: "utf8" }));
    if (!relato.banco.fts5) throw Error("O banco do Node de dentro não achou a palavra pela busca.");
    janela.setContentSize(1200, 800);
    await esperar(tela, `document.body.textContent.includes("Onde usar o Timobot?")`, "a primeira tela");
    await foto("01-primeira-tela");

    await tela().executeJavaScript(botao("Entrar no meu servidor"));
    await esperar(tela, `!!document.querySelector("input")`, "o campo do endereço");
    await tela().executeJavaScript(`(() => { const c = document.querySelector("input");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(c, "http://127.0.0.1:${await portaQualquer()}");
      c.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await pausa(200);
    await tela().executeJavaScript(`document.querySelector("form").requestSubmit()`);
    await esperar(tela, `!!document.querySelector("[role=alert]")?.textContent`, "o aviso de servidor errado", 30_000);
    relato.servidorErrado = await tela().executeJavaScript(`document.querySelector("[role=alert]").textContent`);
    await foto("02-servidor-errado");

    await tela().executeJavaScript(botao("Voltar"));
    await esperar(tela, botao("Usar neste computador"), "o botão de usar neste computador");
    await esperar(() => (visao()?.getVisible() ? visao().webContents : null), `!!document.querySelector("input")`, "a tela de criar conta");
    relato.porta = embutido()?.porta;
    relato.timobot = (await (await fetch(`${embutido().origem}/api/saude`)).json()).versao;
    relato.titulo = await visao().webContents.executeJavaScript(`document.querySelector("h1")?.textContent`);
    relato.semNode = await visao().webContents.executeJavaScript(`typeof require === "undefined" && typeof process === "undefined"`);
    if (!relato.semNode) throw Error("A tela do servidor enxerga o sistema.");
    await foto("03-criar-conta");

    const origem = embutido().origem;
    const naPagina = (codigo) => visao().webContents.executeJavaScript(codigo);
    const fora = [];
    shell.openExternal = async (url) => { fora.push(url); };
    await naPagina(`window.open("https://exemplo.invalid/janela"); location.href = "https://exemplo.invalid/navegar"; true`);
    await pausa(800);
    relato.linkDeFora = fora.length === 2 && visao().webContents.getURL().startsWith(origem);
    if (!relato.linkDeFora) throw Error("Um link de fora não foi para o navegador.");

    // Um aviso como o que o servidor manda, para conferir que ele chega ao programa.
    const chegou = new Promise((ok) => { ipcMain.on("evento", (_, d) => { if (d?.tipo === "aviso") ok(true); }); });
    await naPagina(`new WebSocket(location.origin.replace("http", "ws") + "/ws").dispatchEvent(new MessageEvent("message",
      { data: JSON.stringify({ tipo: "notificacao", titulo: "Prova", texto: "Aviso de prova", conversaId: "b_prova" }) })); true`);
    relato.aviso = await Promise.race([chegou, pausa(5000).then(() => false)]);
    if (!relato.aviso) throw Error("O aviso da tela não chegou ao programa.");

    Menu.getApplicationMenu().items.find((i) => i.label === "Servidor").submenu.items.find((i) => i.label === "Adicionar outro…").click();
    await esperar(tela, botao("Entrar no meu servidor"), "a troca de servidor pelo menu");
    await esperar(tela, `!!document.querySelector("input")`, "o campo do endereço");
    await tela().executeJavaScript(`(() => { const c = document.querySelector("input");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(c, ${JSON.stringify(origem)});
      c.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await pausa(200);
    await tela().executeJavaScript(`document.querySelector("form").requestSubmit()`);
    await esperar(() => (visao()?.getVisible() ? visao().webContents : null), `!!document.querySelector("input")`, "o servidor aberto pelo endereço");
    relato.trocaDeServidor = true;
    await foto("04-pelo-endereco");

    nativeTheme.themeSource = "dark";
    Menu.getApplicationMenu().items.find((i) => i.label === "Servidor").submenu.items.find((i) => i.label === "Adicionar outro…").click();
    await esperar(tela, `document.documentElement.dataset.tema === "escuro" && document.body.textContent.includes("Onde usar o Timobot?")`, "a primeira tela no escuro");
    await foto("05-escuro");
    relato.ok = true;
  } catch (erro) {
    relato.erro = erro.message;
    await foto("99-falha").catch(() => {});
    if (fs.existsSync(registro)) fs.copyFileSync(registro, path.join(pasta, "servidor.log"));
  }
  clearTimeout(relogio);
  gravar();
  console.log(JSON.stringify(relato));
  return relato.ok ? 0 : 1;
}
