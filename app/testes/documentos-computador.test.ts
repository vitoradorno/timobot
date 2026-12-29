import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { Hono } from "hono";
import type { PreviaDeDocumento } from "../compartilhado/documento.ts";
import { inferirMime } from "../servidor/biblioteca.ts";
import { carregarConfig, pastaDoBot } from "../servidor/config.ts";
import type { AmbienteDoEspaco } from "../servidor/rotas/ambiente.ts";
import type { DependenciasRotas } from "../servidor/rotas/comum.ts";
import { registrarDocumentos } from "../servidor/rotas/documentos.ts";

describe("prévia de arquivo do computador do bot", () => {
  let tmp: string;
  let api: Hono<AmbienteDoEspaco>;
  let fora: string;

  before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tb-previa-pc-"));
    const config = carregarConfig({ pastaDados: path.join(tmp, "dados"), porta: 18481 });
    const bots = new Set(["b_um", "b_outro"]);
    const repoBots = { buscar: (id: string) => (bots.has(id) ? { id } : null) };
    api = new Hono<AmbienteDoEspaco>();
    registrarDocumentos(api, { config, repoBots } as unknown as DependenciasRotas);

    const pasta = pastaDoBot(config, "b_um");
    fs.mkdirSync(path.join(pasta, "relatorios"), { recursive: true });
    fs.writeFileSync(path.join(pasta, "relatorios", "vendas.csv"), "Unidade;Receita\nCuritiba Centro;184500\n");

    const doOutro = pastaDoBot(config, "b_outro");
    fs.mkdirSync(doOutro, { recursive: true });
    fs.writeFileSync(path.join(doOutro, "do-outro.txt"), "SEGREDO_DO_OUTRO_BOT");

    fora = path.join(tmp, "segredo.txt");
    fs.writeFileSync(fora, "SEGREDO_FORA");
    fs.symlinkSync(fora, path.join(pasta, "atalho.txt"));
    fs.symlinkSync(tmp, path.join(pasta, "atalho-de-pasta"));

    // Arquivo esparso de 200 MB: não ocupa disco, mas não pode ser lido inteiro só para calcular a chave.
    fs.writeFileSync(path.join(pasta, "enorme.xlsx"), "");
    fs.truncateSync(path.join(pasta, "enorme.xlsx"), 200 * 1024 * 1024);
  });

  after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const pedir = async (caminho: string, bot = "b_um", papel?: "membro") => {
    const env = papel ? { pessoa: { papel, sessaoId: "s", conta: {} } } : {};
    const r = await api.request(`/bots/${bot}/arquivos/previa?caminho=${encodeURIComponent(caminho)}`, {}, env as AmbienteDoEspaco["Bindings"]);
    return { status: r.status, corpo: await r.text() };
  };

  it("o leitor de PDF compilado (.mjs) sai como script, senão o navegador recusa o trabalhador", () => {
    assert.match(inferirMime("pdf.worker.min-abc.mjs"), /^text\/javascript/);
  });

  it("abre o arquivo da pasta do bot", async () => {
    const r = await pedir("relatorios/vendas.csv", "b_um", "membro");
    assert.equal(r.status, 200, r.corpo);
    const previa = JSON.parse(r.corpo) as PreviaDeDocumento;
    assert.equal(previa.tipo, "planilha");
    assert.ok(r.corpo.includes("Curitiba Centro"));
  });

  it("não sai da pasta: `..`, caminho absoluto, atalho e pasta de outro bot", async () => {
    const hostis = ["../segredo.txt", "../b_outro/do-outro.txt", "relatorios/../../b_outro/do-outro.txt", fora, "atalho.txt", "atalho-de-pasta/segredo.txt", "..\\segredo.txt", ""];
    for (const caminho of hostis) {
      const r = await pedir(caminho);
      assert.ok([400, 403, 404].includes(r.status), `${caminho} deu ${r.status}`);
      assert.ok(!r.corpo.includes("SEGREDO"), caminho);
    }
    assert.equal((await pedir("do-outro.txt")).status, 404);
    assert.equal((await pedir("relatorios")).status, 400);
    assert.equal((await pedir("relatorios/vendas.csv", "b_nao_existe")).status, 404);
  });

  it("arquivo grande demais recusa sem ler", async () => {
    const r = await pedir("enorme.xlsx");
    assert.equal(r.status, 200);
    assert.deepEqual(JSON.parse(r.corpo), { tipo: "sem_previa", motivo: "Arquivo maior que 100 MB. Baixe para abrir no seu computador." });
  });
});
