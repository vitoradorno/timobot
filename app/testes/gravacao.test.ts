import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it, test } from "node:test";
import type { Gravacao } from "../compartilhado/computador.ts";
import type { Espaco } from "../compartilhado/contas.ts";
import { fotoDaPaginaMascarada } from "../servidor/computador/pagina.ts";
import { campoEhSensivel, GerenciadorGravacoes, type DependenciasGravacao } from "../servidor/computador/gravacao.ts";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { RepoBots } from "../servidor/dados/bots.ts";
import { RepoConhecimento } from "../servidor/dados/conhecimento.ts";
import { RepoGravacoes } from "../servidor/dados/gravacoes.ts";
import { Navegador, type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";

async function esperarAte<T>(ver: () => Promise<T | null | undefined | false> | T | null | undefined | false, oQue: string, prazoMs = 10_000): Promise<T> {
  const fim = Date.now() + prazoMs;
  while (Date.now() < fim) {
    const achado = await ver();
    if (achado) return achado;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Tempo esgotado esperando: ${oQue}`);
}

describe("ensinar uma tarefa (gravações e bloqueio de campos sensíveis)", () => {
  let pasta: string;
  let site: http.Server;
  let portaSite = 0;
  let srv: ServidorDeTeste;

  before(async () => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-grav-"));
    site = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!doctype html>
        <html lang="pt-BR">
          <head><title>Portal da Padaria</title></head>
          <body>
            <h1>Portal da Padaria</h1>
            <label for="relatorio">Nome do relatório</label>
            <input id="relatorio" name="relatorio" type="text" />

            <label for="senha">Senha de acesso</label>
            <input id="senha" name="password" type="password" />

            <label for="codigo">Código de verificação</label>
            <input id="codigo" name="otp" type="text" autocomplete="one-time-code" />

            <label for="cartao">Número do cartão</label>
            <input id="cartao" name="card" type="text" autocomplete="cc-number" />

            <label for="cvv">CVV</label>
            <input id="cvv" name="seg" type="text" aria-label="Código CVV" />

            <label for="mes">Mês</label>
            <select id="mes" name="mes">
              <option value="01">Janeiro</option>
              <option value="03">Março</option>
            </select>

            <button id="gerar" type="button">Gerar relatório</button>
          </body>
        </html>`);
    });
    await new Promise<void>((ok) => site.listen(0, "127.0.0.1", () => ok()));
    const addr = site.address();
    portaSite = addr && typeof addr === "object" ? addr.port : 0;

    srv = await subirServidor({
      pastaDados: pasta,
      computadorLiberados: [`127.0.0.1:${portaSite}`],
    });
  });

  after(async () => {
    await srv.fechar();
    await new Promise<void>((ok) => site.close(() => ok()));
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  it("classificador reconhece campos de senha, código e cartão mesmo com acento", () => {
    for (const pista of ["Senha", "password", "Código de verificação", "Número do cartão", "CVV", "OTP"]) {
      assert.equal(campoEhSensivel(pista), true, `Devia marcar como sensível: ${pista}`);
    }
    for (const pista of ["Nome do cliente", "Observações", "Mês de referência"]) {
      assert.equal(campoEhSensivel(pista), false, `Não devia marcar como sensível: ${pista}`);
    }
  });

  it("grava passos com fotos, nunca lê senha/cartão/código, bloqueia colega com 409 e gera habilidade", async () => {
    const time = (await srv.dona.pedir<Espaco>("/api/espacos", { nome: "Padaria Gravação", cor: "verde" })).corpo;
    const convite = (await srv.dona.pedir<{ endereco: string }>(`/api/espacos/${time.id}/convites`, { papel: "membro" })).corpo;
    const colega = new Navegador(srv.raiz);
    await colega.pedir(`/api/convites/${convite.endereco.split("/convite/")[1]}/aceitar`, {
      nome: "Patrícia Nogueira",
      email: "patricia.nogueira@padaria-teste.com.br",
      senha: "pão quente toda manhã",
    });

    const espacoTime = await srv.servidor.espaco(time.id);
    const bot = espacoTime.repoBots.criar({ nome: "Bot Aprendiz" });
    const base = espacoTime.config.base;

    // Liga o navegador e abre a página do teste.
    await espacoTime.computadores.abrir(bot.id, `http://127.0.0.1:${portaSite}/`);

    // 1) Dona começa a gravar; repetir devolve a mesma; colega recebe 409.
    const rIni1 = await srv.dona.pedir<Gravacao>(`${base}/api/bots/${bot.id}/computador/gravacao`, {});
    assert.equal(rIni1.status, 201);
    assert.equal(rIni1.corpo.estado, "gravando");
    assert.equal(espacoTime.computadores.resumo(bot.id).gravando, true);

    const rIniMesma = await srv.dona.pedir<Gravacao>(`${base}/api/bots/${bot.id}/computador/gravacao`, {});
    assert.equal(rIniMesma.corpo.id, rIni1.corpo.id);

    const rColega = await colega.pedir(`${base}/api/bots/${bot.id}/computador/gravacao`, {});
    assert.equal(rColega.status, 409);

    // 2) Pessoa interage com a página: digita campo normal + campos sensíveis + seleciona + clica.
    const sessao = (espacoTime.computadores as unknown as { sessoes: Map<string, { paginaAtiva: import("playwright-core").Page }> }).sessoes.get(bot.id)!;
    const pagina = sessao.paginaAtiva;
    const segredos = {
      senha: "MinhaSenhaUltraSecreta2026!",
      otp: "948271",
      cartao: "4532 0151 1283 0366",
      cvv: "849",
    };

    await pagina.fill("#relatorio", "Fechamento mensal");
    await pagina.dispatchEvent("#relatorio", "change");
    await pagina.fill("#senha", segredos.senha);
    await pagina.dispatchEvent("#senha", "change");
    await pagina.fill("#codigo", segredos.otp);
    await pagina.dispatchEvent("#codigo", "change");
    await pagina.fill("#cartao", segredos.cartao);
    await pagina.dispatchEvent("#cartao", "change");
    await pagina.fill("#cvv", segredos.cvv);
    await pagina.dispatchEvent("#cvv", "change");
    await pagina.selectOption("#mes", "03");
    await pagina.click("#gerar");

    const gravComPassos = await esperarAte(async () => {
      const r = await srv.dona.pedir<Gravacao>(`${base}/api/gravacoes/${rIni1.corpo.id}`);
      return r.corpo.passos.length >= 7 ? r.corpo : null;
    }, "passos gravados");

    // Todos os timestamps `em` precisam ser únicos (React key no painel).
    const tempos = gravComPassos.passos.map((p) => p.em);
    assert.equal(new Set(tempos).size, tempos.length, "passos[].em deve ser estritamente único");

    // Passo normal aparece; nenhum segredo aparece em lugar nenhum!
    // Códigos, horas e a porta sorteada saem antes: um CVV de três dígitos bate neles por acaso.
    const semRuido = (valor: unknown) =>
      JSON.stringify(valor, (chave, v: unknown) =>
        ["id", "botId", "habilidadeId", "em", "criadaEm", "duracaoMs"].includes(chave) ? undefined : v,
      ).replaceAll(`127.0.0.1:${portaSite}`, "site");
    const tudoSerializado = semRuido(gravComPassos);
    assert.match(tudoSerializado, /Fechamento mensal/);
    assert.match(tudoSerializado, /Março/);
    assert.match(tudoSerializado, /Gerar relatório/);
    assert.match(tudoSerializado, /não gravado/i);

    for (const segredo of Object.values(segredos)) {
      assert.ok(!tudoSerializado.includes(segredo), `VAZOU segredo na gravação: ${segredo}`);
    }

    // A foto também não mostra: trocar o que está nos campos protegidos não muda um byte dela.
    const semFoco = () => pagina.evaluate("document.activeElement?.blur()");
    await semFoco();
    const fotoAntes = await fotoDaPaginaMascarada(pagina);
    for (const [seletor, outro] of [["#senha", "x"], ["#codigo", "111111"], ["#cartao", "5555 5555 5555 4444"], ["#cvv", "123"]]) {
      await pagina.fill(seletor, outro);
    }
    await semFoco();
    assert.ok(fotoAntes.equals(await fotoDaPaginaMascarada(pagina)), "a foto mostra o conteúdo de um campo protegido");

    // Foto de um passo existe como JPEG válido.
    const passoComFoto = gravComPassos.passos.find((p) => p.foto !== null);
    assert.ok(passoComFoto?.foto);
    const rFoto = await srv.dona.fetch(`${base}/api/gravacoes/${rIni1.corpo.id}/fotos/${passoComFoto.foto}`);
    assert.equal(rFoto.status, 200);
    const bytesFoto = Buffer.from(await rFoto.arrayBuffer());
    assert.equal(bytesFoto[0], 0xff);
    assert.equal(bytesFoto[1], 0xd8);

    // 3) Parar devolve "escrevendo" na hora e termina em "pronta" com habilidade salva.
    const rParar = await srv.dona.pedir<Gravacao>(`${base}/api/gravacoes/${rIni1.corpo.id}/parar`, {
      nome: "Baixar fechamento mensal",
      explicacao: "O mês muda toda vez.",
    });
    assert.equal(rParar.status, 200);
    assert.equal(rParar.corpo.estado, "escrevendo");
    assert.equal(espacoTime.computadores.resumo(bot.id).gravando, false);

    const pronta = await esperarAte(async () => {
      const r = await srv.dona.pedir<Gravacao>(`${base}/api/gravacoes/${rIni1.corpo.id}`);
      return r.corpo.estado === "pronta" ? r.corpo : null;
    }, "gravação ficar pronta");
    assert.ok(pronta.habilidadeId);

    const hab = espacoTime.repoConhecimento.buscarHabilidade(pronta.habilidadeId);
    assert.ok(hab);
    assert.equal(hab.nome, "Baixar fechamento mensal");
    assert.match(hab.conteudo, /O mês muda toda vez/);
    for (const segredo of Object.values(segredos)) {
      assert.ok(!semRuido(hab.conteudo).includes(segredo), `VAZOU segredo na habilidade: ${segredo}`);
    }

    // 4) Descartar apaga a gravação e as fotos do disco.
    const rDel = await srv.dona.pedir(`${base}/api/gravacoes/${rIni1.corpo.id}`, undefined, "DELETE");
    assert.equal(rDel.status, 200);
    assert.equal((await srv.dona.pedir(`${base}/api/gravacoes/${rIni1.corpo.id}`)).status, 404);
    assert.equal((await srv.dona.fetch(`${base}/api/gravacoes/${rIni1.corpo.id}/fotos/${passoComFoto.foto}`)).status, 404);
  });
});

/** Gravações sobre páginas de mentira, sem navegador. `falhaNaFoto` põe um arquivo onde iria a pasta das fotos. */
function gravadorDeMentira(falhaNaFoto = false) {
  const pastaComputadores = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-grav-falsa-"));
  if (falhaNaFoto) fs.writeFileSync(path.join(pastaComputadores, "gravacoes"), "arquivo");
  const db = abrirBanco(":memory:");
  const repoBots = new RepoBots(db);
  const bot = repoBots.criar({ nome: "Nina", motor: "simulado" });
  const pagina = Object.assign(new EventEmitter(), {
    avisar: null as null | ((p: object) => void),
    url: () => "https://teste.invalid/",
    isClosed: () => false,
    frames: () => [],
    mainFrame: () => null,
    evaluate: async () => {},
    screenshot: async () => { await new Promise((r) => setTimeout(r, 30)); return Buffer.from("foto"); },
    async exposeFunction(_nome: string, fn: (p: object) => void) {
      if (this.avisar) throw new Error("já registrado");
      this.avisar = fn;
    },
  });
  const gravacoes = new GerenciadorGravacoes({
    repoBots,
    repoConhecimento: new RepoConhecimento(db),
    repoGravacoes: new RepoGravacoes(db, { pastaComputadores } as DependenciasGravacao["config"]),
    computadores: { definirGravando() {}, observarPaginas(_id: string, fn: (p: unknown) => void) { fn(pagina); return () => {}; } },
    barramento: { emitir() {} },
  } as unknown as DependenciasGravacao);
  const gravarUmClique = async (nome: string) => {
    const g = gravacoes.comecar(bot.id, null);
    await new Promise((r) => setImmediate(r));
    pagina.avisar!({ tipo: "clique", rotulo: nome });
    gravacoes.parar(g.id, { nome }); // na hora, com a foto ainda saindo
    await esperarAte(() => gravacoes.buscar(g.id)?.estado === "pronta", `a tarefa ${nome}`);
    return gravacoes.buscar(g.id)!;
  };
  const fechar = () => { db.close(); fs.rmSync(pastaComputadores, { recursive: true, force: true }); };
  return { gravarUmClique, pagina, fechar };
}

test("parar logo depois do clique não perde o passo, e a mesma aba grava de novo", async (t) => {
  const { gravarUmClique, pagina, fechar } = gravadorDeMentira();
  t.after(fechar);
  assert.deepEqual((await gravarUmClique("Primeiro")).passos.map((p) => p.texto), ['Clicou em "Primeiro"']);
  const segunda = await gravarUmClique("Segundo");
  assert.deepEqual(segunda.passos.map((p) => [p.texto, p.foto]), [['Clicou em "Segundo"', 1]]);
  assert.equal(pagina.listenerCount("framenavigated"), 1);
});

test("foto que não dá para salvar deixa o passo sem foto e não derruba o servidor", async (t) => {
  const { gravarUmClique, fechar } = gravadorDeMentira(true);
  t.after(fechar);
  assert.deepEqual((await gravarUmClique("Enviar")).passos.map((p) => [p.texto, p.foto]), [['Clicou em "Enviar"', null]]);
});
