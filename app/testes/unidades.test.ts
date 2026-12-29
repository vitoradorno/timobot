import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import type { RegraPermissao } from "../compartilhado/tipos.ts";
import {
  avaliarRegraPermissao,
  ehEnderecoInterno,
  revisarAutomaticamente,
} from "../servidor/cerebro/aprovacoes.ts";
import { explicarErroDoMotor, nomeDoServidorMcp, trazerAnexosParaPasta } from "../servidor/cerebro/rodadas.ts";
import { dividirEmBaloes } from "../servidor/cerebro/baloes.ts";
import { mexeNaTela, soNarra } from "../servidor/cerebro/narracao.ts";
import { nomeDaTecla } from "../servidor/computador/mesa-acoes.ts";
import { envolverComContexto } from "../servidor/cerebro/instrucoes.ts";
import { explicarTrava } from "../servidor/cerebro/trava.ts";
import { mesmoSite, siteDoTexto, sitesCitados } from "../servidor/computador/sites.ts";
import { RepoBots } from "../servidor/dados/bots.ts";
import { RepoConhecimento } from "../servidor/dados/conhecimento.ts";
import { MIGRACOES, rodarMigracoes } from "../servidor/dados/migracoes.ts";
import { parsearJsonComReparo, validarModelo } from "../servidor/modelos.ts";
import { ambienteLimpoClaude } from "../servidor/motores/claude.ts";
import { ambienteLimpoCodex } from "../servidor/motores/codex.ts";
import { calcularProximaExecucao, rotinaPerdida, validarCron } from "../servidor/rotinas.ts";

describe("legenda da tela ao vivo", () => {
  it("só frase curta de quem está clicando vira legenda", () => {
    for (const t of ["Menu aberto, agora escolho Negrito.", "Foco no botão ODF. Mais um Tab para o Excel.", "Salvei. Confiro o `nome` do arquivo."]) {
      assert.equal(soNarra(t), true, t);
    }
    for (const t of [
      "Qual data você prefere?", "Achei por R$ 24,90. Vou comparar.", "O arquivo tem 5.690 linhas.", "Caiu 12% no mês.",
      "Veja https://exemplo.com", "- primeiro\n- segundo", "Um.\n\nDois.", "x".repeat(241), "| a | b |",
    ]) {
      assert.equal(soNarra(t), false, t);
    }
    assert.equal(mexeNaTela("mcp__timobot__computador_clicar"), true);
    assert.equal(mexeNaTela("computador_tela"), true);
    assert.equal(mexeNaTela("mcp__timobot__computador_terminal"), false);
    assert.equal(mexeNaTela("mcp__timobot__computador_ajuda"), false);
    assert.equal(mexeNaTela("WebSearch"), false);
  });
});

describe("nome das teclas", () => {
  it("fala a tecla do jeito que a pessoa conhece", () => {
    assert.equal(nomeDaTecla("Down"), "seta para baixo");
    assert.equal(nomeDaTecla("ctrl+shift+s"), "Ctrl+Shift+S");
    assert.equal(nomeDaTecla("Return"), "Enter");
    assert.equal(nomeDaTecla("alt+Tab"), "Alt+Tab");
  });
});

describe("dividirEmBaloes", () => {
  it("a lista de fontes que a busca da IA escreve em inglês sai em português", () => {
    const res = dividirEmBaloes("O dia 1 de janeiro cai numa sexta.\n\nSources:\n- [Feriados](https://exemplo.com/feriados)");
    const texto = JSON.stringify(res);
    assert.ok(texto.includes("Fontes:"), texto);
    assert.ok(!texto.includes("Sources:"), texto);
  });

  it("separa parágrafos curtos em balões distintos", () => {
    const res = dividirEmBaloes("Oi! Tudo bem?\n\nJá revisei sua lista de tarefas.\n\nQuer começar por qual?");
    assert.deepEqual(res, [
      "Oi! Tudo bem?",
      "Já revisei sua lista de tarefas.",
      "Quer começar por qual?",
    ]);
  });

  it("mantém lista, tabela e bloco de código juntos do parágrafo que os apresenta", () => {
    const texto = [
      "Aqui estão os próximos passos:",
      "",
      "- Revisar orçamento",
      "- Enviar proposta",
      "",
      "Resumo em tabela:",
      "",
      "| Item | Valor |",
      "| --- | --- |",
      "| Site | R$ 2.500 |",
      "",
      "Exemplo de comando:",
      "",
      "```bash",
      "echo ola",
      "```",
      "",
      "Me avise se quiser mudar algo.",
    ].join("\n");

    const res = dividirEmBaloes(texto);
    assert.equal(res.length, 4);
    assert.ok(res[0].includes("Aqui estão os próximos passos:") && res[0].includes("- Enviar proposta"));
    assert.ok(res[1].includes("Resumo em tabela:") && res[1].includes("| Site | R$ 2.500 |"));
    assert.ok(res[2].includes("Exemplo de comando:") && res[2].includes("echo ola"));
    assert.equal(res[3], "Me avise se quiser mudar algo.");
  });
});

describe("avaliarRegraPermissao", () => {
  const regras: RegraPermissao[] = [
    { id: "1", botId: null, padrao: "Write", descricao: "Global negar Write", acao: "negar" },
    { id: "2", botId: "b_1", padrao: "Write", descricao: "Bot 1 pode Write", acao: "nunca_perguntar" },
    { id: "3", botId: null, padrao: "mcp__gmail__*", descricao: "Prefixo gmail", acao: "perguntar" },
    { id: "4", botId: null, padrao: "mcp__gmail__ler", descricao: "Exata ler gmail", acao: "nunca_perguntar" },
  ];

  it("prioriza regra do bot sobre regra global", () => {
    assert.equal(avaliarRegraPermissao(regras, "b_1", "Write", true), "permitir");
    assert.equal(avaliarRegraPermissao(regras, "b_2", "Write", true), "negar");
  });

  it("prioriza correspondência exata sobre prefixo com *", () => {
    assert.equal(avaliarRegraPermissao(regras, "b_2", "mcp__gmail__ler", true), "permitir");
    assert.equal(avaliarRegraPermissao(regras, "b_2", "mcp__gmail__enviar", true), "perguntar");
  });

  it("respeita autoRevisao quando nenhuma regra casa", () => {
    assert.equal(avaliarRegraPermissao([], "b_1", "Read", true), "permitir");
    assert.equal(avaliarRegraPermissao([], "b_1", "Edit", true), "perguntar");
    assert.equal(avaliarRegraPermissao([], "b_1", "Read", false), "perguntar");
  });
});

describe("revisão automática", () => {
  const pasta = "/dados/bots/b_1";

  it("deixa passar o que é rotineiro dentro da pasta do bot", () => {
    assert.equal(revisarAutomaticamente("Read", {}, pasta), "permitir");
    assert.equal(revisarAutomaticamente("Write", { file_path: `${pasta}/notas/plano.md` }, pasta), "permitir");
    assert.equal(revisarAutomaticamente("Edit", { file_path: "notas.md" }, pasta), "permitir");
  });

  it("nega gravar fora da pasta, inclusive com ../ e pasta de nome parecido", () => {
    assert.equal(revisarAutomaticamente("Write", { file_path: "/etc/hosts" }, pasta), "negar");
    assert.equal(revisarAutomaticamente("Write", { file_path: `${pasta}/../b_2/x.md` }, pasta), "negar");
    assert.equal(revisarAutomaticamente("Write", { file_path: "/dados/bots/b_10/x.md" }, pasta), "negar");
  });

  it("abre página pública sozinho e pergunta para endereço interno", () => {
    assert.equal(revisarAutomaticamente("WebFetch", { url: "https://pt.wikipedia.org/wiki/Bot" }, pasta), "permitir");
    for (const url of [
      "http://localhost:3773/",
      "http://127.0.0.1:8466/api/estado",
      "http://10.0.0.4/",
      "http://192.168.0.1/",
      "http://100.100.2.3/",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]:3000/",
      "http://maquina/",
      "http://vps.tail1234.ts.net/",
      "file:///etc/passwd",
      "isto não é um endereço",
    ]) {
      assert.equal(ehEnderecoInterno(url), true, url);
      assert.equal(revisarAutomaticamente("WebFetch", { url }, pasta), "perguntar", url);
    }
  });

  it("em conector, consulta passa e ação pergunta", () => {
    assert.equal(revisarAutomaticamente("mcp__claude_ai_Gmail__search_threads", {}, pasta), "permitir");
    assert.equal(revisarAutomaticamente("mcp__outro__getProfile", {}, pasta), "permitir");
    assert.equal(revisarAutomaticamente("mcp__claude_ai_Gmail__send_message", {}, pasta), "perguntar");
    assert.equal(revisarAutomaticamente("mcp__x__delete_file", {}, pasta), "perguntar");
    assert.equal(revisarAutomaticamente("mcp__x__getaway_booking", {}, pasta), "perguntar");
  });
});

describe("textos de estado e de erro", () => {
  it("mostra o nome do aplicativo por trás da ferramenta", () => {
    assert.equal(nomeDoServidorMcp("mcp__claude_ai_Google_Drive__search_files"), "Google Drive");
    assert.equal(nomeDoServidorMcp("WebSearch"), null);
  });

  it("explica limite e login em português, sem jargão", () => {
    const limite = explicarErroDoMotor("claude", "rate limit", "limite", "2026-12-24T05:00:00.000Z", "America/Sao_Paulo");
    assert.match(limite, /acabou por agora/);
    assert.match(limite, /02:00/);
    assert.match(explicarErroDoMotor("codex", "x", "login", null, "UTC"), /codex login/);
  });
});

describe("rotinas: próxima execução e rotina perdida", () => {
  it("valida cron de 5 campos e calcula próxima execução", () => {
    assert.throws(() => validarCron("* * *", "UTC"));
    const prox = calcularProximaExecucao("30 8 * * 1-5", "America/Sao_Paulo", new Date("2026-12-23T10:00:00Z"));
    assert.ok(prox);
    // 2026-12-23 é quarta-feira; 08:30 em America/Sao_Paulo (-03:00) = 11:30 UTC
    assert.equal(prox, "2026-12-23T11:30:00.000Z");
  });

  it("detecta rotina perdida quando atraso é menor que 2 horas", () => {
    const agora = new Date("2026-12-23T09:30:00.000Z");
    const perdida = rotinaPerdida(
      {
        ativa: true,
        cron: "0 8 * * *",
        fuso: "UTC",
        ultimaEm: "2026-12-22T08:00:05.000Z",
        criadaEm: "2026-12-20T00:00:00.000Z",
      },
      agora,
    );
    assert.equal(perdida, true);
  });

  it("ignora rotina perdida quando atraso é maior ou igual a 2 horas ou já rodou", () => {
    const atrasadaDemais = rotinaPerdida(
      {
        ativa: true,
        cron: "0 8 * * *",
        fuso: "UTC",
        ultimaEm: "2026-12-22T08:00:05.000Z",
        criadaEm: "2026-12-20T00:00:00.000Z",
      },
      new Date("2026-12-23T10:30:00.000Z"),
    );
    assert.equal(atrasadaDemais, false);

    const jaRodou = rotinaPerdida(
      {
        ativa: true,
        cron: "0 8 * * *",
        fuso: "UTC",
        ultimaEm: "2026-12-23T08:00:10.000Z",
        criadaEm: "2026-12-20T00:00:00.000Z",
      },
      new Date("2026-12-23T09:00:00.000Z"),
    );
    assert.equal(jaRodou, false);

    const pausada = rotinaPerdida(
      {
        ativa: false,
        cron: "0 8 * * *",
        fuso: "UTC",
        ultimaEm: "2026-12-22T08:00:05.000Z",
        criadaEm: "2026-12-20T00:00:00.000Z",
      },
      new Date("2026-12-23T08:30:00.000Z"),
    );
    assert.equal(pausada, false);
  });
});

describe("modelos e exportação do Grok Bot", () => {
  it("converte exportação do Grok Bot com vírgulas finais para ModeloBot", () => {
    const bruto = `{
      "name": "Clara",
      "summary": "Assistente de agenda",
      "instructions": "Ajude a organizar compromissos.",
      "memories": ["Prefere reuniões de manhã",],
      "skills": [{ "name": "ata", "description": "Gera ata", "content": "1. Liste decisões" }],
      "routines": [{ "name": "Check matinal", "instructions": "Veja o dia", "cron": "0 8 * * 1-5", "when": "Dias úteis às 8h" }],
    }`;
    const modelo = validarModelo(parsearJsonComReparo(bruto));
    assert.equal(modelo.versao, 1);
    assert.equal(modelo.nome, "Clara");
    assert.equal(modelo.memorias.length, 1);
    assert.equal(modelo.habilidades.length, 1);
    assert.equal(modelo.rotinas.length, 1);
  });

  it("recusa importação com campo ou valor parecido com senha ou token", () => {
    assert.throws(
      () =>
        validarModelo({
          versao: 1,
          id: "vazou",
          nome: "Bot inseguro",
          forma: "bolinha",
          cor: "preto",
          memorias: ["Minha chave é sk-ant-api03-abcdef1234567890abcdef"],
        }),
      /Importação recusada/i,
    );

    assert.throws(
      () =>
        validarModelo({
          name: "Grok inseguro",
          instructions: "Ok",
          api_key: "valor-secreto-qualquer",
        }),
      /Importação recusada/i,
    );
  });
});

describe("limpeza de ambiente dos motores", () => {
  it("remove CLAUDE*, ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN e OPENAI_API_KEY", () => {
    const orig = {
      CLAUDECODE: process.env.CLAUDECODE,
      CLAUDE_TESTE: process.env.CLAUDE_TESTE,
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
      ANTHROPIC_AUTH_TOKEN: process.env.ANTHROPIC_AUTH_TOKEN,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    };
    process.env.CLAUDECODE = "1";
    process.env.CLAUDE_TESTE = "x";
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    process.env.ANTHROPIC_AUTH_TOKEN = "tok-test";
    process.env.OPENAI_API_KEY = "sk-openai-test";

    try {
      const envClaude = ambienteLimpoClaude();
      assert.equal(envClaude.CLAUDECODE, undefined);
      assert.equal(envClaude.CLAUDE_TESTE, undefined);
      assert.equal(envClaude.ANTHROPIC_API_KEY, undefined);
      assert.equal(envClaude.ANTHROPIC_AUTH_TOKEN, undefined);

      const envCodex = ambienteLimpoCodex();
      assert.equal(envCodex.OPENAI_API_KEY, undefined);
    } finally {
      for (const [k, v] of Object.entries(orig)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});

describe("contexto da mensagem", () => {
  it("diz ao bot qual pedido ficou sem resposta quando a pessoa escreveu em vez de clicar", () => {
    const base = { fuso: "America/Sao_Paulo", origem: "conversa" as const, rotinas: [] };
    const sem = envolverComContexto("domingo", { ...base, pedidosSemResposta: [] });
    assert.doesNotMatch(sem, /em vez de clicar/);
    const com = envolverComContexto("domingo", { ...base, pedidosSemResposta: ["Confirmar clique no site"] });
    assert.match(com, /ao pedido "Confirmar clique no site", e ela escreveu esta mensagem em vez de clicar/);
    assert.ok(com.endsWith("</contexto>\n\ndomingo"));
  });
});

describe("sites e trava de dados", () => {
  it("tira o site de um endereço colado e não aceita um final que muita gente divide", () => {
    assert.equal(siteDoTexto(" https://www.Loja.com.br/entrar?volta=1 "), "loja.com.br");
    assert.equal(siteDoTexto("conta.loja.com.br"), "conta.loja.com.br");
    for (const ruim of ["", "com.br", "vercel.app", "uma loja", "ftp://loja.com", "localhost"]) {
      assert.equal(siteDoTexto(ruim), null, ruim);
    }
    assert.ok(mesmoSite("loja.com.br", "conta.loja.com.br"));
    assert.ok(!mesmoSite("loja.com.br", "outraloja.com.br"));
  });

  it("acha os sites que a pessoa citou, mas não os de um texto colado nem os de um e-mail", () => {
    assert.deepEqual(sitesCitados("olha o preço em www.loja.com.br/agenda e em https://papel.com"), ["loja.com.br", "papel.com"]);
    assert.deepEqual(sitesCitados("manda para ana@golpe.net o resumo de hoje"), []);
    assert.deepEqual(sitesCitados(`${"x ".repeat(220)} abra golpe.net`), []);
  });

  it("conta de onde vieram os dados sem virar uma lista comprida", () => {
    const fontes = ["o seu Gmail", "o anexo contrato.pdf", "a sua conta em loja.com", "a sua Google Agenda"].map((nome) => ({ nome }));
    assert.match(explicarTrava(fontes.slice(0, 1)), /já leu o seu Gmail\./);
    assert.match(explicarTrava(fontes.slice(0, 3)), /já leu o seu Gmail, o anexo contrato\.pdf e a sua conta em loja\.com\./);
    assert.match(explicarTrava(fontes), /já leu o seu Gmail, o anexo contrato\.pdf e mais 2\./);
  });
});

describe("anexos na pasta do bot", () => {
  it("chegam com o nome de verdade, e dois iguais não se atropelam", () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-anexos-"));
    try {
      const anexos = ["an_aa11", "an_bb22"].map((id) => {
        const caminho = path.join(pasta, `${id}_relat_rio.pdf`);
        fs.writeFileSync(caminho, `conteúdo de ${id}`);
        return { nome: "relatório.pdf", caminho };
      });
      const trazidos = trazerAnexosParaPasta(anexos, path.join(pasta, "bot"));
      assert.deepEqual(trazidos.map((a) => path.basename(a.caminho)), ["relatório.pdf", "relatório.pdf"]);
      assert.deepEqual(
        trazidos.map((a) => fs.readFileSync(path.join(pasta, "bot", a.caminho), "utf8")),
        ["conteúdo de an_aa11", "conteúdo de an_bb22"],
      );
    } finally {
      fs.rmSync(pasta, { recursive: true, force: true });
    }
  });
});

describe("banco de uma versão anterior", () => {
  it("ganha as colunas novas sem perder o que já estava lá", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE migracoes (versao INTEGER PRIMARY KEY, aplicada_em TEXT NOT NULL)");
    const [primeira] = MIGRACOES;
    db.exec(primeira.sql);
    db.prepare("INSERT INTO migracoes VALUES (?, ?)").run(primeira.versao, "2026-12-24T00:00:00.000Z");
    db.exec(`
      INSERT INTO cofre (id, nome, iv, tag, cifrado, atualizado_em) VALUES ('sec_1', 'Antiga', 'a', 'b', 'c', 'd');
      INSERT INTO permissoes (id, bot_id, padrao, acao) VALUES ('perm_1', NULL, 'WebFetch', 'nunca_perguntar');
      INSERT INTO preferencias (id, dados) VALUES (1, '{"nome":"Ana","autoRevisao":false}');
    `);

    rodarMigracoes(db);
    rodarMigracoes(db);

    assert.deepEqual({ ...db.prepare("SELECT nome, site, usuario FROM cofre").get() }, { nome: "Antiga", site: "", usuario: "" });
    assert.deepEqual(new RepoConhecimento(db).listarPermissoes(), [
      { id: "perm_1", botId: null, padrao: "WebFetch", descricao: "", acao: "nunca_perguntar", comDados: false },
    ]);
    const prefs = new RepoBots(db).obterPreferencias();
    assert.deepEqual([prefs.nome, prefs.autoRevisao, prefs.travaDeDados], ["Ana", false, true]);
    db.close();
  });
});
