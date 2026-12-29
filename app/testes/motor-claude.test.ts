import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";
import { programaDeMentira } from "./apoio/programa.ts";

describe("Claude Code interrompido no meio da vez", () => {
  const caminhoAntes = process.env.PATH;
  let pasta: string;
  let registro: string;
  let srv: ServidorDeTeste;

  before(async () => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-claude-"));
    registro = path.join(pasta, "processos.txt");
    programaDeMentira(pasta, "claude", path.join(import.meta.dirname, "apoio", "claude-falso.mjs"));
    process.env.PATH = `${pasta}${path.delimiter}${caminhoAntes}`;
    process.env.REGISTRO_DO_FALSO = registro;
    srv = await subirServidor({
      pastaDados: path.join(pasta, "dados"),
      simuladoHabilitado: false,
    });
  });

  after(async () => {
    await srv.fechar();
    process.env.PATH = caminhoAntes;
    delete process.env.REGISTRO_DO_FALSO;
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  /** Manda parar com outra mensagem na fila. Devolve o que o bot disse depois dela e os processos que ele abriu. */
  async function pararComOutraNaFila(primeira: string) {
    fs.writeFileSync(registro, "");
    const bot = srv.repoBots.criar({ nome: `Bot ${primeira}`, motor: "claude" });
    const enviar = (caminho: string, corpo: unknown) =>
      srv.fetch(`${srv.url}/api${caminho}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
    const lista = () => srv.repoMensagens.listar(bot.id).mensagens;
    const esperar = async (pronto: () => boolean) => {
      const fim = Date.now() + 10_000;
      while (!pronto()) {
        assert.ok(Date.now() < fim, `parou em: ${JSON.stringify(lista().map((m) => [m.autor, m.tipo, m.texto.slice(0, 40)]))}`);
        await new Promise((r) => setTimeout(r, 20));
      }
    };

    await enviar(`/conversas/${bot.id}/mensagens`, { texto: primeira });
    await esperar(() => lista().some((m) => m.autor === "bot"));
    // Na 1.1 uma mensagem normal vira correção. Aqui testamos uma já devolvida à fila.
    const proxima = srv.repoMensagens.criar({ conversaId: bot.id, autor: "voce", texto: "e agora?" });
    srv.rodadas.enfileirar({ botId: bot.id, conversaId: bot.id, origem: "conversa", mensagem: proxima.texto,
      mensagemId: proxima.id, devolvida: true });
    await enviar(`/bots/${bot.id}/parar`, {});
    // O aviso de onde o bot parou também entra na conversa; aqui interessa o que ele disse.
    const depois = () =>
      lista().slice(lista().findIndex((m) => m.texto === "e agora?") + 1).filter((m) => m.autor === "bot");
    await esperar(() => depois().length > 0 && srv.repoBots.buscar(bot.id)?.estado !== "trabalhando");
    assert.ok(lista().some((m) => m.evento?.texto.endsWith("parou aqui.")), "a conversa mostra onde a resposta foi cortada");
    return {
      disse: depois().map((m) => [m.autor, m.tipo, m.texto]),
      processos: fs.readFileSync(registro, "utf8").trim().split("\n"),
    };
  }

  for (const texto of ["use azul", "sem eco"]) {
    it("encaminha uma única vez a correção " + texto, async () => {
      const bot = srv.repoBots.criar({ nome: "Caderno das Cores e dos Recortes", motor: "claude" });
      const enviar = (texto: string) => srv.dona.pedir(srv.url + "/api/conversas/" + bot.id + "/mensagens", { texto });
      const lista = () => srv.repoMensagens.listar(bot.id).mensagens;
      const esperar = async (pronto: () => boolean) => {
        const fim = Date.now() + 8000;
        while (!pronto()) {
          assert.ok(Date.now() < fim, JSON.stringify(lista().map(m => m.texto.slice(0, 60))));
          await new Promise(resolve => setTimeout(resolve, 20));
        }
      };
      await enviar("falar sem parar");
      await esperar(() => lista().some(m => m.autor === "bot"));
      await enviar(texto);
      await esperar(() => !srv.rodadas.ocupada(bot.id));
      const respostas = lista().filter(m => m.autor === "bot").map(m => m.texto).join("");
      assert.equal(respostas.split(texto).length, 2);
      assert.equal(srv.repoRodadas.listarPorBot(bot.id).length, texto === "sem eco" ? 2 : 1);
      assert.equal(lista().find(m => m.texto === texto)?.noMeio ?? null, texto === "sem eco" ? null : "lida");
    });
  }

  it("a mensagem que estava na fila recebe a resposta dela, e não o resto da anterior", async () => {
    const { disse, processos } = await pararComOutraNaFila("falar sem parar");
    assert.deepEqual(disse, [["bot", "texto", "Li: e agora?"]]);
    assert.equal(processos.length, 1, "o processo continua aberto");
  });

  it("se ele não obedece, o processo é fechado e a conversa segue da mesma sessão", async () => {
    const { disse, processos } = await pararComOutraNaFila("não obedecer");
    assert.deepEqual(disse, [["bot", "texto", "Li: e agora?"]]);
    const [primeiro, segundo] = processos.map((l) => l.split(" "));
    assert.deepEqual([primeiro[0], segundo[0], segundo[1]], ["abriu", "retomou", primeiro[1]]);
  });
});
