import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { Espaco } from "../compartilhado/contas.ts";
import type { ChaveIa } from "../compartilhado/ia.ts";
import { Cofre } from "../servidor/cofre.ts";
import { carregarConfig } from "../servidor/config.ts";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { RepoChaves } from "../servidor/dados/chaves.ts";
import { acessoPara, estadoDoEspaco } from "../servidor/ia/acesso.ts";
import { ambienteDaChave } from "../servidor/ia/ambiente.ts";
import { Chaves, enderecoCompativel } from "../servidor/ia/chaves.ts";
import { MotorApi } from "../servidor/motores/api/motor.ts";
import { subirServidor } from "./apoio/servidor.ts";

const segredo = "chave-ficticia-34Az91";
const modelo = { id: "outra/linha", nome: "Lua", contexto: 2000, imagem: false, recomendado: true, preco: { entrada: 1, saida: 3 } };

test("guarda cifrada, troca o valor só se aceito e preserva preços e recomendação", async (t) => {
  const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "ia-chave-"));
  const config = carregarConfig({ pastaDados });
  const db = abrirBanco(config.caminhoBanco);
  t.after(() => { db.close(); fs.rmSync(pastaDados, { recursive: true }); });
  new Cofre(db, config);
  const repo = new RepoChaves(db, config.caminhoChaveCofre);
  const chaves = new Chaves(repo, async ({ chave }) => ({
    estado: chave === "invalida-492" ? "recusada" : chave === "offline" ? "fora_do_ar" : "ok",
    aviso: chave === "invalida-492" ? `Chave recusada: ${chave}` : null, modelos: [modelo], sugerido: modelo.id,
  }));
  const c = await chaves.guardar({ provedor: "anthropic", valor: segredo }, false);
  assert.equal(c.fim, "…Az91");
  assert.equal(c.modeloPadrao, modelo.id);
  assert.deepEqual(c.modelos[0], modelo);
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM chaves_ia").all()).includes(segredo));
  assert.ok(!JSON.stringify(chaves.listar(true)).includes(segredo));
  assert.ok(!("fim" in chaves.listar(false)[0]));
  assert.ok(!("endereco" in chaves.listar(false)[0]));
  await assert.rejects(chaves.guardar({ valor: "invalida-492" }, true, c.id), (e: Error) => e.message.includes("recusada") && !e.message.includes("invalida-492"));
  await assert.rejects(chaves.guardar({ provedor: "openai", valor: "invalida-492" }, true), /recusada/);
  assert.equal(repo.listar().length, 1);
  assert.equal(repo.valorInterno(c.id), segredo);
  const fora = await chaves.guardar({ provedor: "openai", valor: "offline" }, true);
  assert.equal(fora.estado, "fora_do_ar");
  await chaves.guardar({ nome: "Outra equipe", valor: "chave-alterada" }, true, fora.id);
  assert.equal(repo.valorInterno(fora.id), "chave-alterada");
  repo.usada(c.id);
  const estado = estadoDoEspaco(await new MotorApi().detectar(), false, repo.listar());
  assert.equal(estado.modelos[0].id, c.id + "/" + modelo.id);
  assert.equal(estado.conectado, true);
  const api = acessoPara("api", null, config, repo);
  assert.ok("credencial" in api && api.credencial.tipo === "chave");
  assert.equal(api.credencial.id, c.id);
  assert.equal(api.modelo, modelo.id);
  assert.ok("falta" in acessoPara("api", "inexistente/modelo", config, repo));
  const logado = { ...estado, id: "claude" as const, fonte: "conta" as const };
  assert.deepEqual(acessoPara("claude", null, config, repo, logado), { credencial: { tipo: "conta" }, fonte: "conta", modelo: null });
  config.contaDaMaquina = false;
  assert.ok("falta" in acessoPara("antigravity", null, config, repo, logado));
  for (const motor of ["claude", "codex"] as const) {
    const a = acessoPara(motor, null, config, repo, logado);
    assert.ok("credencial" in a && a.credencial.tipo === "chave");
    for (const nome of ["CLAUDE_X", "OPENAI_X", "ANTHROPIC_X", "CODEX_X", "CHAVE_SECRETA"]) process.env[nome] = "da máquina";
    const env = ambienteDaChave(motor, a.credencial);
    for (const nome of ["CLAUDE_X", "OPENAI_X", "ANTHROPIC_X", "CODEX_X", "CHAVE_SECRETA"]) delete process.env[nome];
    assert.ok(!Object.values(env).includes("da máquina"));
    assert.equal(env.HOME, path.join(pastaDados, "ia", motor + "-" + a.credencial.id));
    assert.equal(env[motor === "codex" ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR"], env.HOME);
    assert.equal(env[motor === "codex" ? "CODEX_API_KEY" : "ANTHROPIC_API_KEY"], a.credencial.chave);
  }
});

test("http só para rede local e só para quem administra a instalação", () => {
  for (const host of ["127.0.0.1", "localhost", "[::1]", "192.168.2.4", "172.16.0.1", "10.1.1.5"]) {
    const endereco = "http://" + host + "/v1";
    assert.throws(() => enderecoCompativel(endereco, false));
    assert.equal(enderecoCompativel(endereco, true), endereco);
  }
  for (const host of ["localhost.exemplo", "10.exemplo", "169.254.169.254", "172.32.0.1", "127.0.0.1@exemplo.org"]) {
    assert.throws(() => enderecoCompativel("http://" + host, true));
  }
});

test("rotas de chave e Google respeitam o espaço e o papel", async (t) => {
  const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "ia-rotas-"));
  const s = await subirServidor({ pastaDados });
  t.after(async () => { await s.fechar(); fs.rmSync(pastaDados, { recursive: true }); });
  const time = (await s.dona.pedir<Espaco>("/api/espacos", { nome: "Oficina das Laranjas & Tangerinas", cor: "azul" })).corpo;
  const e = await s.servidor.espaco(time.id);
  const pessoa = s.servidor.central.contas.listar()[0];
  const comoMembro = (metodo: string, caminho = "") => e.app.fetch(new Request(s.raiz + "/api/chaves" + caminho, {
    method: metodo, headers: { Host: "127.0.0.1:" + s.porta },
  }), { pessoa: { conta: pessoa, papel: "membro", sessaoId: "teste" } });
  const base = e.config.base + "/api";
  const buscar = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (url: string | URL | Request, op?: RequestInit) =>
    String(url).startsWith("https://api.openai.com/") ? Response.json({ data: [{ id: "gpt-5.4" }] }) : buscar(url, op));
  for (const motor of [e.motores.claude, e.motores.codex]) {
    t.mock.method(motor, "detectar", async () => ({ ...await new MotorApi().detectar(), id: motor.id, conectado: true, fonte: "conta" }));
  }
  const { status, corpo } = await s.dona.pedir<ChaveIa>(base + "/chaves", { provedor: "openai", valor: segredo });
  assert.equal(status, 201, JSON.stringify(corpo));
  assert.equal(corpo.estado, "ok");
  assert.ok(!JSON.stringify(corpo).includes(segredo));
  assert.equal(e.motores.estadosAtuais().find((m) => m.id === "codex")?.fonte, "chave");
  assert.ok(!e.motores.estadosAtuais().some((m) => m.id === "antigravity"));
  assert.equal(s.motores.chaves.repo.listar().length, 0);
  const lista = await (await comoMembro("GET")).json() as ChaveIa[];
  assert.equal(lista[0].fim, undefined);
  assert.equal(lista[0].endereco, undefined);
  for (const [metodo, sufixo] of [["POST", ""], ["PATCH", "/" + corpo.id], ["DELETE", "/" + corpo.id], ["POST", "/" + corpo.id + "/testar"]]) {
    assert.equal((await comoMembro(metodo, sufixo)).status, 403);
  }
  for (const acao of ["entrar", "concluir", "cancelar"]) {
    assert.equal((await s.dona.pedir(base + "/motores/antigravity/" + acao, {})).status, 403);
  }
  const rota = base + "/chaves/" + corpo.id;
  assert.equal((await s.dona.pedir(rota, { nome: "Bancada", modeloPadrao: "gpt-5.4" }, "PATCH")).corpo.nome, "Bancada");
  assert.equal((await s.dona.pedir(rota + "/testar", {})).corpo.estado, "ok");
  assert.equal((await s.dona.pedir(rota, {}, "DELETE")).status, 200);
  assert.ok("falta" in e.motores.acessoPara("codex", null));
});

test("entrada do Google só no pessoal autorizado, e mudar de IA limpa o modelo antigo", async (t) => {
  const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "ia-google-"));
  const s = await subirServidor({ pastaDados });
  t.after(async () => { await s.fechar(); fs.rmSync(pastaDados, { recursive: true }); });
  const agy = s.motores.antigravity;
  let conectado = false;
  let cancelou = false;
  for (const motor of [s.motores.claude, s.motores.codex, agy]) {
    t.mock.method(motor, "detectar", async () => ({
      ...await new MotorApi().detectar(), id: motor.id, conectado: motor === agy && conectado,
    }));
  }
  t.mock.method(agy, "entrar", async () => conectado ? { feito: true } : { endereco: "https://exemplo.invalid/" });
  t.mock.method(agy, "cancelarEntrada", () => { cancelou = true; });
  t.mock.method(agy, "concluirEntrada", async (codigo: string) => { conectado = codigo === "ficticio"; });
  const rota = s.url + "/api/motores/antigravity/";
  const estado = () => s.motores.estadosAtuais().find((m) => m.id === "antigravity")!;
  await s.motores.detectarTodos();
  assert.equal(estado().entrar, "google");
  assert.equal(estado().experimental, true);
  assert.doesNotMatch(estado().ajuda!, /terminal/);
  assert.equal((await s.dona.pedir(rota + "entrar", {})).corpo.endereco, "https://exemplo.invalid/");
  assert.equal((await s.dona.pedir(rota + "cancelar", {})).status, 200);
  assert.ok(cancelou);
  assert.equal((await s.dona.pedir(rota + "concluir", {})).status, 400);
  await s.dona.pedir(rota + "entrar", {});
  s.rodadas.pausas.parar("antigravity/conta", { tipo: "erro", codigo: "login", texto: "Entre" }, null);
  assert.equal((await s.dona.pedir(rota + "concluir", { codigo: " ficticio " })).corpo.feito, true);
  assert.equal(estado().fonte, "conta");
  assert.equal(estado().entrar, null);
  assert.equal(s.rodadas.pausas.atual("antigravity/conta"), undefined);
  assert.notEqual(s.repoBots.obterPreferencias().motorPadrao, "antigravity");
  s.repoBots.atualizarPreferencias({ motorPadrao: "claude", modeloPadrao: "sonnet", esforcoPadrao: "high" });
  const { corpo } = await s.dona.pedir(s.url + "/api/preferencias", { motorPadrao: "api" }, "PATCH");
  assert.equal(corpo.modeloPadrao, null);
  assert.equal(corpo.esforcoPadrao, null);
});

test("chave do cofre estragada ou sumida nunca é trocada por outra em cima das senhas guardadas", (t) => {
  const pastaDados = fs.mkdtempSync(path.join(os.tmpdir(), "ia-cofre-"));
  const config = carregarConfig({ pastaDados });
  const db = abrirBanco(config.caminhoBanco);
  t.after(() => { db.close(); fs.rmSync(pastaDados, { recursive: true }); });
  const item = new Cofre(db, config).criar({ nome: "exemplo", valor: "senha fictícia" });
  const original = fs.readFileSync(config.caminhoChaveCofre);

  fs.appendFileSync(config.caminhoChaveCofre, "\n");
  assert.throws(() => new Cofre(db, config), /Não reconheci a chave do cofre/);
  assert.equal(fs.statSync(config.caminhoChaveCofre).size, 33);

  fs.rmSync(config.caminhoChaveCofre);
  assert.throws(() => new Cofre(db, config), /sumiu/);
  assert.ok(!fs.existsSync(config.caminhoChaveCofre));

  fs.writeFileSync(config.caminhoChaveCofre, original);
  assert.equal(new Cofre(db, config).lerValorInterno(item.id), "senha fictícia");
});
