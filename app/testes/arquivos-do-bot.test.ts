import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { Biblioteca } from "../servidor/biblioteca.ts";
import { trazerAnexosParaPasta } from "../servidor/cerebro/executar.ts";
import { caminhoNaPastaDoBot, copiarDoBot, gravarNoBot, lerDoBot } from "../servidor/computador/arquivos.ts";
import { carregarConfig } from "../servidor/config.ts";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { criarFerramentasLocais } from "../servidor/motores/api/locais.ts";
import { conferirPermissao } from "./apoio/programa.ts";

/** O bot manda na pasta dele e pode deixar atalhos nela. Nada do app pode seguir um para fora. */
function montar(t: TestContext) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-arquivos-"));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const bot = path.join(raiz, "bots", "b_1");
  const fora = path.join(raiz, "fora");
  fs.mkdirSync(bot, { recursive: true });
  fs.mkdirSync(fora);
  fs.writeFileSync(path.join(fora, "segredo.txt"), "SEGREDO");
  return { raiz, bot, fora, segredo: path.join(fora, "segredo.txt") };
}

test("o caminho vale do jeito que o bot enxerga, e nunca sai da pasta", (t) => {
  const { bot, segredo } = montar(t);
  for (const jeito of ["a/b.txt", "./a/b.txt", "a/../a/b.txt", "/trabalho/a/b.txt", path.join(bot, "a/b.txt")])
    assert.equal(caminhoNaPastaDoBot(bot, jeito), "a/b.txt", jeito);
  for (const raiz of ["", ".", "/trabalho", "/trabalho/", bot]) assert.equal(caminhoNaPastaDoBot(bot, raiz), "", raiz);
  for (const hostil of ["../x", "/trabalho/../../x", "/trabalhos/x", "/etc/passwd", segredo, "a/../../b_2/x"])
    assert.throws(() => caminhoNaPastaDoBot(bot, hostil), /fora da pasta/, hostil);
});

test("guardar na biblioteca aceita /trabalho e recusa atalho", (t) => {
  const { raiz, bot, fora, segredo } = montar(t);
  const config = carregarConfig({ pastaDados: path.join(raiz, "dados"), porta: 18480 });
  const db = abrirBanco(config.caminhoBanco);
  t.after(() => db.close());
  const biblioteca = new Biblioteca(db, config);
  fs.writeFileSync(path.join(bot, "relatório final.txt"), "oi");
  fs.symlinkSync(segredo, path.join(bot, "atalho.txt"));
  fs.symlinkSync(fora, path.join(bot, "pasta"));
  const guardar = (caminhoRelativo: string) => biblioteca.guardarArquivo({ botId: "b_1", pastaBot: bot, caminhoRelativo });
  const item = guardar("/trabalho/relatório final.txt");
  assert.equal(item.nome, "relatório final.txt");
  assert.equal(item.tamanho, 2);
  for (const hostil of ["atalho.txt", "pasta/segredo.txt", segredo, "../../fora/segredo.txt"]) assert.throws(() => guardar(hostil), hostil);
  assert.throws(() => guardar("nada.txt"), /Arquivo não encontrado/);
  // Nenhuma tentativa recusada deixa pasta vazia para trás.
  assert.deepEqual(fs.readdirSync(config.pastaBiblioteca), [item.id]);
});

test("anexo, documento e arquivo escrito não atravessam atalho do bot", async (t) => {
  const { raiz, bot, fora, segredo } = montar(t);
  const anexo = path.join(raiz, "an_1_foto.jpg");
  // O serviço guarda o anexo só para ele; na pasta do bot, o navegador dele (outro usuário, pelo grupo) precisa ler.
  fs.writeFileSync(anexo, "FOTO", { mode: 0o600 });
  assert.deepEqual(trazerAnexosParaPasta([{ nome: "foto.jpg", caminho: anexo }], bot), [{ nome: "foto.jpg", caminho: "anexos/an_1/foto.jpg" }]);
  assert.equal(fs.readFileSync(path.join(bot, "anexos/an_1/foto.jpg"), "utf8"), "FOTO");
  conferirPermissao(path.join(bot, "anexos/an_1/foto.jpg"), 0o660);

  fs.rmSync(path.join(bot, "anexos"), { recursive: true });
  fs.symlinkSync(fora, path.join(bot, "anexos"));
  assert.deepEqual(trazerAnexosParaPasta([{ nome: "foto.jpg", caminho: anexo }], bot), []);
  assert.deepEqual(fs.readdirSync(fora), ["segredo.txt"]);

  // Atalho com o nome do arquivo de saída: sai o atalho, o alvo dele fica intacto.
  fs.symlinkSync(segredo, path.join(bot, "nota.txt"));
  gravarNoBot(bot, "nota.txt", "minha nota");
  assert.equal(fs.readFileSync(segredo, "utf8"), "SEGREDO");
  assert.equal(lerDoBot(bot, "nota.txt", 100).toString(), "minha nota");
  assert.throws(() => copiarDoBot(bot, "nota.txt", path.join(raiz, "copia"), 3), /grande demais/);

  fs.writeFileSync(path.join(bot, "rodar.sh"), "#!/bin/sh\n", { mode: 0o755 });
  const locais = criarFerramentasLocais(bot);
  const chamar = async (nome: string, args: Record<string, unknown>) => {
    const r = await locais.chamar(nome, args, new AbortController().signal);
    return { erro: r.erro, texto: r.conteudo.map((c) => (c.type === "text" ? c.text : "")).join("") };
  };
  assert.equal((await chamar("arquivo_escrever", { caminho: "/trabalho/rodar.sh", conteudo: "#!/bin/sh\necho 1\n" })).erro, false);
  conferirPermissao(path.join(bot, "rodar.sh"), 0o755, "continua executável");
  assert.match((await chamar("arquivo_ler", { caminho: "/trabalho/rodar.sh" })).texto, /echo 1/);
  assert.equal((await chamar("arquivo_trocar_trecho", { caminho: "rodar.sh", antigo: "echo 1", novo: "echo 2" })).erro, false);
  assert.match(fs.readFileSync(path.join(bot, "rodar.sh"), "utf8"), /echo 2/);
  assert.equal((await chamar("arquivo_escrever", { caminho: "anexos/novo.txt", conteudo: "x" })).erro, true);
  assert.deepEqual(fs.readdirSync(fora), ["segredo.txt"]);
});

test("se a gravação falha no meio, o arquivo que já existia continua inteiro", async (t) => {
  const { bot } = montar(t);
  fs.writeFileSync(path.join(bot, "relatorio.txt"), "texto antigo");
  const escrever = fs.writeFileSync;
  t.mock.method(fs, "writeFileSync", (destino: Parameters<typeof fs.writeFileSync>[0], ...resto: [string]) => {
    if (typeof destino === "number") throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
    return escrever(destino, ...resto);
  });
  assert.throws(() => gravarNoBot(bot, "relatorio.txt", "texto novo"), /ENOSPC/);
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(path.join(bot, "relatorio.txt"), "utf8"), "texto antigo");
  assert.deepEqual(fs.readdirSync(bot), ["relatorio.txt"]);
});
