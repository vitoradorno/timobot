import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import type { ContaDeEmail, ResumoEmail } from "../compartilhado/email.ts";
import type { ExecucaoDaRotina } from "../compartilhado/rotina.ts";
import type { Rotina } from "../compartilhado/tipos.ts";
import { Hono } from "hono";
import { Barramento } from "../servidor/barramento.ts";
import { carregarConfig } from "../servidor/config.ts";
import { abrirBanco } from "../servidor/dados/banco.ts";
import { RepoBots } from "../servidor/dados/bots.ts";
import { RepoConhecimento } from "../servidor/dados/conhecimento.ts";
import { RepoContasEmail } from "../servidor/dados/contas-email.ts";
import { GerenteDeEmail } from "../servidor/gatilhos/email.ts";
import { testarContaImap } from "../servidor/gatilhos/email-imap.ts";
import type { AmbienteDoEspaco, PessoaNoEspaco } from "../servidor/rotas/ambiente.ts";
import { registrarContasEmail } from "../servidor/rotas/contas-email.ts";
import { AgendadorRotinas } from "../servidor/rotinas.ts";
import { ServidorImapFalso } from "./apoio/imap-falso.ts";
import { subirServidor } from "./apoio/servidor.ts";

async function esperarAte<T>(ler: () => T | Promise<T>, oQue: string, limiteMs = 12_000): Promise<NonNullable<T>> {
  const fim = Date.now() + limiteMs;
  for (;;) {
    const achado = await ler();
    if (achado) return achado;
    if (Date.now() > fim) throw new Error(`Não aconteceu a tempo: ${oQue}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe("leitor IMAP com servidor falso (login, IDLE, queda, UIDVALIDITY, rajada, 1 conexão por conta)", () => {
  it("testa login certo, senha errada e IMAP desligado com erros em português", async () => {
    const imap = new ServidorImapFalso({ usuario: "comercial@teste.com", senha: "app-password-correta" });
    const porta = await imap.iniciar();
    const rede = { liberados: [`127.0.0.1:${porta}`] };
    try {
      const ok = await testarContaImap(
        { servidor: "127.0.0.1", porta, usuario: "comercial@teste.com", senha: "app-password-correta" },
        rede,
      );
      assert.equal(ok.ok, true);

      const errSenha = await testarContaImap(
        { servidor: "127.0.0.1", porta, usuario: "comercial@teste.com", senha: "senha-comum-errada" },
        rede,
      );
      assert.equal(errSenha.ok, false);
      if (!errSenha.ok) {
        assert.equal(errSenha.tipo, "senha");
        assert.match(errSenha.erro, /senha de aplicativo/i);
        assert.doesNotMatch(errSenha.erro, /senha-comum-errada/);
      }

      imap.definirEstado({ imapDesligado: true });
      const errDesl = await testarContaImap(
        { servidor: "127.0.0.1", porta, usuario: "comercial@teste.com", senha: "app-password-correta" },
        rede,
      );
      assert.equal(errDesl.ok, false);
      if (!errDesl.ok) {
        assert.equal(errDesl.tipo, "erro");
        assert.match(errDesl.erro, /IMAP está desligado/i);
      }
    } finally {
      await imap.fechar();
    }
  });

  it("começa do agora, dispara por IDLE, usa 1 conexão para 2 rotinas, nunca marca como lido e fecha sem rotinas", async () => {
    const imap = new ServidorImapFalso({ usuario: "bot@teste.com", senha: "app-pass-idle" });
    const porta = await imap.iniciar();
    // E-mail antigo já existente antes da rotina nascer.
    imap.entregar({ de: "antigo@cliente.com.br", assunto: "Proposta antiga", texto: "Não deve disparar." });

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-imap-idle-"));
    const config = carregarConfig({ pastaDados: dir });
    const db = abrirBanco(config.caminhoBanco);
    const barramento = new Barramento();
    const repoBots = new RepoBots(db);
    const bot = repoBots.criar({ nome: "Lia", forma: "bolinha", cor: "verde", motor: "simulado" });
    const repoConh = new RepoConhecimento(db);
    const agendador = new AgendadorRotinas(repoConh, barramento);
    const repoEmail = new RepoContasEmail(db, config);
    const gerente = new GerenteDeEmail(repoEmail, agendador, barramento, {
      intervaloPollMs: 30_000,
      backoffInicialMs: 50,
      rede: { liberados: [`127.0.0.1:${porta}`] },
    });

    try {
      const conta = repoEmail.criar({
        endereco: "bot@teste.com",
        servidor: "127.0.0.1",
        porta,
        usuario: "bot@teste.com",
        senha: "app-pass-idle",
      });

      const disparadas: Array<{ rotina: string; msg: string }> = [];
      agendador.iniciar({
        acionarRotina: async ({ rotina, mensagem }) => {
          disparadas.push({ rotina: rotina.nome, msg: mensagem });
          return { rodadaId: `rd_${disparadas.length}`, resultado: "concluida", texto: "ok", mensagemId: null };
        },
      });

      const r1 = repoConh.rotinas.criar({
        botId: bot.id,
        nome: "Propostas",
        instrucoes: "Resuma propostas.",
        cron: "0 9 * * *",
        fuso: "America/Sao_Paulo",
        quando: "Quando chegar e-mail de @cliente.com.br",
        gatilho: { tipo: "email", contaId: conta.id, pasta: "INBOX", de: ["@cliente.com.br"], assunto: "proposta" },
      });
      const r2 = repoConh.rotinas.criar({
        botId: bot.id,
        nome: "Notas",
        instrucoes: "Anote NF.",
        cron: "0 9 * * *",
        fuso: "America/Sao_Paulo",
        quando: 'Quando chegar e-mail com "nota fiscal" no assunto',
        gatilho: { tipo: "email", contaId: conta.id, pasta: "INBOX", assunto: "nota fiscal" },
      });
      agendador.agendar(r1);
      agendador.agendar(r2);

      // Espera ambas marcarem o ponto inicial (UID 1 = e-mail antigo).
      await esperarAte(
        () => repoConh.rotinas.obterMarcaEmail(r1.id)?.ultimoUid === 1 && repoConh.rotinas.obterMarcaEmail(r2.id)?.ultimoUid === 1,
        "marca inicial das rotinas",
      );
      assert.equal(disparadas.length, 0, "e-mail antigo não pode disparar");
      assert.equal(imap.conexoesAbertas(), 1, "duas rotinas na mesma conta compartilham 1 conexão");

      // Entrega via IDLE um e-mail que bate só em r1 e outro que não bate em nenhuma.
      imap.entregar({ de: "alguem@outro.com", assunto: "Spam", texto: "Ignorar." });
      imap.entregar({ de: "ana@cliente.com.br", assunto: "Nova proposta de janeiro", texto: "Valor: R$ 8.500." });

      await esperarAte(() => disparadas.length === 1, "disparo ao vivo por IDLE");
      assert.equal(disparadas[0].rotina, "Propostas");
      assert.match(disparadas[0].msg, /Valor: R\$ 8\.500/);
      assert.match(disparadas[0].msg, /<dados_externos origem="email"/);

      // Nunca mandou STORE para marcar como lido.
      assert.equal(
        imap.comandosRecebidos().some((c) => c.startsWith("STORE") || c.startsWith("UID STORE")),
        false,
        "bot nunca marca e-mail como lido",
      );

      // Pausar as duas rotinas fecha a conexão imediatamente.
      repoConh.rotinas.atualizar(r1.id, { ativa: false });
      repoConh.rotinas.atualizar(r2.id, { ativa: false });
      agendador.desagendar(r1.id);
      agendador.desagendar(r2.id);

      await esperarAte(() => imap.conexoesAbertas() === 0, "fechar conexão ociosa");
    } finally {
      gerente.pararTudo();
      agendador.pararTudo();
      barramento.fecharTodos();
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
      await imap.fechar();
    }
  });

  it("reconecta após queda, trata mudança de UIDVALIDITY avisando na rotina e para em erro de senha avisando uma vez", async () => {
    const imap = new ServidorImapFalso({ usuario: "ops@teste.com", senha: "app-pass-ops", suportaIdle: false });
    const porta = await imap.iniciar();

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-imap-queda-"));
    const config = carregarConfig({ pastaDados: dir });
    const db = abrirBanco(config.caminhoBanco);
    const barramento = new Barramento();
    const repoBots = new RepoBots(db);
    const bot = repoBots.criar({ nome: "Max", forma: "bolinha", cor: "azul", motor: "simulado" });
    const repoConh = new RepoConhecimento(db);
    const agendador = new AgendadorRotinas(repoConh, barramento);
    const repoEmail = new RepoContasEmail(db, config);
    const gerente = new GerenteDeEmail(repoEmail, agendador, barramento, {
      intervaloPollMs: 80,
      backoffInicialMs: 60,
      backoffMaxMs: 200,
      rede: { liberados: [`127.0.0.1:${porta}`] },
    });

    try {
      const conta = repoEmail.criar({
        endereco: "ops@teste.com",
        servidor: "127.0.0.1",
        porta,
        usuario: "ops@teste.com",
        senha: "app-pass-ops",
      });

      const recebidos: string[] = [];
      const avisos: Array<{ titulo: string; texto: string }> = [];
      agendador.iniciar({
        acionarRotina: async ({ mensagem }) => {
          recebidos.push(mensagem);
          return { rodadaId: `rd_${recebidos.length}`, resultado: "concluida", texto: "ok", mensagemId: null };
        },
        avisarParaVoce: (av) => avisos.push({ titulo: av.titulo, texto: av.texto }),
      });

      const r = repoConh.rotinas.criar({
        botId: bot.id,
        nome: "Alertas",
        instrucoes: "Avise.",
        cron: "0 9 * * *",
        fuso: "America/Sao_Paulo",
        quando: "Quando chegar e-mail",
        gatilho: { tipo: "email", contaId: conta.id, pasta: "INBOX" },
      });
      agendador.agendar(r);

      await esperarAte(() => repoConh.rotinas.obterMarcaEmail(r.id) !== null, "marca inicial no polling sem IDLE");

      // Queda abrupta + e-mail chegando enquanto desconectado.
      imap.derrubarConexoes();
      imap.entregar({ de: "alerta@sistema.com", assunto: "Voltou", texto: "Chegou durante a queda." });

      await esperarAte(() => recebidos.length === 1, "reconexão e entrega do e-mail");
      assert.match(recebidos[0], /Chegou durante a queda/);

      // Mudança de UIDVALIDITY: remarca do agora e avisa na rotina.
      imap.mudarUidValidity("INBOX", 2002, true);
      imap.entregar({ de: "antigo-novo@sistema.com", assunto: "Depois da troca", texto: "Na caixa reorganizada." });
      imap.derrubarConexoes(); // força re-SELECT na próxima reconexão

      await esperarAte(() => repoConh.rotinas.obterMarcaEmail(r.id)?.uidValidity === "2002", "nova UIDVALIDITY marcada");
      assert.ok(avisos.some((a) => /reorganizada/i.test(a.titulo) || /reorganizada/i.test(a.texto)));

      // Erro de senha: para de tentar e avisa uma única vez.
      imap.definirEstado({ recusarSenha: true });
      imap.derrubarConexoes();

      await esperarAte(() => repoEmail.buscar(conta.id)?.estado === "senha", "estado senha recusada");
      const avisosSenha = avisos.filter((a) => /senha/i.test(a.titulo));
      assert.equal(avisosSenha.length, 1);
      const conexoesAntes = imap.totalConexoes();
      await new Promise((res) => setTimeout(res, 250));
      assert.equal(imap.totalConexoes(), conexoesAntes, "não pode ficar tentando reconectar com senha recusada");
    } finally {
      gerente.pararTudo();
      agendador.pararTudo();
      barramento.fecharTodos();
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
      await imap.fechar();
    }
  });
});

describe("rotas, MCP, permissões e prova de que a senha não vaza", () => {
  it("liga conta, lista pastas, vê prévia de até 5, cria rotina, pausa ao desligar e prova que senha não vaza em lugar nenhum", async () => {
    const SENHA_SECRETA = "S3nha-De-App-Ultra-Secreta-987654";
    const imap = new ServidorImapFalso({
      usuario: "vendas@empresa.com.br",
      senha: SENHA_SECRETA,
      pastasIniciais: ["Propostas", "Financeiro", "Arquivo"],
    });
    const portaImap = await imap.iniciar();

    for (let i = 1; i <= 7; i++) {
      imap.entregar({
        de: `lead${i}@cliente.com.br`,
        assunto: `Proposta ${i}`,
        texto: `Conteúdo da proposta ${i}`,
      });
    }

    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-email-e2e-"));
    const s = await subirServidor({ pastaDados: pasta });
    const logsCapturados: string[] = [];
    const origLog = console.log;
    const origErr = console.error;
    const origWarn = console.warn;
    console.log = (...a) => logsCapturados.push(a.map(String).join(" "));
    console.error = (...a) => logsCapturados.push(a.map(String).join(" "));
    console.warn = (...a) => logsCapturados.push(a.map(String).join(" "));

    try {
      // Libera só o servidor IMAP falso local no filtro de rede.
      s.agendador.definirServicos({ ...s.agendador.servicosAtuais()!, filtroLiberados: [`127.0.0.1:${portaImap}`] });
      const bot = s.repoBots.listar()[0];
      const api = <T>(caminho: string, corpo?: unknown, metodo?: string) =>
        s.dona.pedir<T>(`${s.url}/api${caminho}`, corpo, metodo);

      // Ligar conta com senha certa: testa antes de guardar e devolve sem senha.
      const ligada = await api<ContaDeEmail>("/contas-de-email", {
        endereco: "vendas@empresa.com.br",
        servidor: "127.0.0.1",
        porta: portaImap,
        usuario: "vendas@empresa.com.br",
        senha: SENHA_SECRETA,
      });
      assert.equal(ligada.status, 201, JSON.stringify(ligada.corpo));
      assert.equal(JSON.stringify(ligada.corpo).includes(SENHA_SECRETA), false);
      const contaId = ligada.corpo.id;

      // GET /contas-de-email nunca devolve senha nem campos cifrados.
      const listagem = await api<ContaDeEmail[]>("/contas-de-email");
      assert.equal(listagem.status, 200);
      assert.equal(listagem.corpo.length, 1);
      assert.equal(JSON.stringify(listagem.corpo).includes(SENHA_SECRETA), false);
      assert.equal("cifrado" in (listagem.corpo[0] as unknown as Record<string, unknown>), false);

      // Listar pastas.
      const pastasRes = await api<{ pastas: string[] }>(`/contas-de-email/${contaId}/pastas`);
      assert.equal(pastasRes.status, 200);
      assert.equal(pastasRes.corpo.pastas[0], "INBOX");
      assert.ok(pastasRes.corpo.pastas.includes("Propostas"));

      // Prévia: no máximo 5 e-mails recentes, só remetente, assunto e data (sem corpo).
      const previaRes = await api<{ emails: ResumoEmail[]; totalAnalisado: number }>(`/contas-de-email/${contaId}/previa`, {
        pasta: "INBOX",
        de: ["@cliente.com.br"],
        assunto: "Proposta",
      });
      assert.equal(previaRes.status, 200);
      assert.equal(previaRes.corpo.emails.length, 5);
      assert.deepEqual(Object.keys(previaRes.corpo.emails[0]).sort(), ["assunto", "data", "de"]);

      // Criar rotina com gatilho de e-mail.
      const rotRes = await api<Rotina>(`/bots/${bot.id}/rotinas`, {
        nome: "Resumo de propostas",
        instrucoes: "Resuma a proposta recebida.",
        gatilho: { tipo: "email", contaId, pasta: "INBOX", de: ["@cliente.com.br"], assunto: "Proposta" },
      });
      assert.equal(rotRes.status, 201, JSON.stringify(rotRes.corpo));
      assert.match(rotRes.corpo.quando, /Quando chegar e-mail de @cliente\.com\.br/);

      // Aguarda marca inicial (UID 7) e envia novo e-mail via IDLE para rodar de ponta a ponta no bot simulado.
      await esperarAte(() => s.repoConhecimento.rotinas.obterMarcaEmail(rotRes.corpo.id)?.ultimoUid === 7, "marca inicial e2e");
      imap.entregar({ de: "marina@cliente.com.br", assunto: "Proposta final 2027", texto: "Fechamos por R$ 19.000." });

      const exec = await esperarAte(async () => {
        const l = (await api<ExecucaoDaRotina[]>(`/rotinas/${rotRes.corpo.id}/execucoes`)).corpo;
        return l.find((e) => e.resultado === "concluida") ?? null;
      }, "execução completa da rotina de e-mail");
      assert.ok(exec.rodadaId);

      // MCP: listar_contas_email vê endereço, nunca senha.
      const contasMcp = s.agendador.email()!.listarContas();
      assert.equal(JSON.stringify(contasMcp).includes(SENHA_SECRETA), false);

      // Prova de que a senha NÃO vaza em:
      // 1) Banco SQLite no disco (usado na cópia de segurança)
      const bytesBanco = fs.readFileSync(s.config.caminhoBanco);
      assert.equal(bytesBanco.includes(Buffer.from(SENHA_SECRETA, "utf8")), false, "senha em claro no SQLite!");
      // 2) Exportação de bot
      const exportado = await api<Record<string, unknown>>(`/bots/${bot.id}/exportar`);
      assert.equal(JSON.stringify(exportado.corpo).includes(SENHA_SECRETA), false, "senha na exportação!");
      // 3) Conversa / mensagens enviadas à IA
      const msgs = await api<{ mensagens: unknown[] }>(`/conversas/${bot.id}/mensagens?limite=100`);
      assert.equal(JSON.stringify(msgs.corpo).includes(SENHA_SECRETA), false, "senha na conversa!");
      // 4) Logs do console
      assert.equal(logsCapturados.join("\n").includes(SENHA_SECRETA), false, "senha nos logs!");

      // Desligar conta pausa a rotina que a usa.
      const del = await api<{ ok: boolean; rotinasPausadas: string[] }>(`/contas-de-email/${contaId}`, undefined, "DELETE");
      assert.equal(del.status, 200);
      assert.deepEqual(del.corpo.rotinasPausadas, ["Resumo de propostas"]);
      const rotDepois = s.repoConhecimento.rotinas.buscar(rotRes.corpo.id)!;
      assert.equal(rotDepois.ativa, false);
      assert.match(rotDepois.pausadaPor ?? "", /foi desligada/i);
    } finally {
      console.log = origLog;
      console.error = origErr;
      console.warn = origWarn;
      await s.fechar();
      fs.rmSync(pasta, { recursive: true, force: true });
      await imap.fechar();
    }
  });

  it("trocar o servidor ou a porta exige informar a senha de novo antes do teste", async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-email-troca-"));
    const s = await subirServidor({ pastaDados: dir });
    try {
      const gerente = s.agendador.email() as GerenteDeEmail;
      const conta = gerente.repo.criar({
        endereco: "equipe@papelaria.example", servidor: "imap.papelaria.example", porta: 993,
        usuario: "equipe@papelaria.example", senha: "teste-sem-rede",
      });
      const testar = t.mock.method(gerente, "testarCredenciais", async () => ({ ok: true as const }));
      const rota = s.url + "/api/contas-de-email/" + conta.id;
      for (const dados of [{ servidor: "novo.example" }, { porta: 999, senha: " " }]) {
        assert.equal((await s.dona.pedir(rota, dados, "PATCH")).status, 400);
      }
      assert.equal(testar.mock.callCount(), 0);
      assert.equal((await s.dona.pedir(rota, { servidor: "novo.example", senha: "nova-de-teste" }, "PATCH")).status, 200);
      assert.equal(testar.mock.callCount(), 1);
    } finally {
      await s.fechar();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("MCP recusa filtros desconhecidos em vez de criar rotina para todos os e-mails", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-email-filtros-"));
    const s = await subirServidor({ pastaDados: dir });
    const bot = s.repoBots.listar()[0];
    const ctx = s.mcp.registrar({
      rodadaId: "rd_filtros", botId: bot.id, conversaId: bot.id, principal: true, profundidade: 0,
      pastaBot: dir, sinal: new AbortController().signal, pedido: "Crie a rotina", falarComBot: async () => "",
    });
    try {
      const conta = (s.agendador.email() as GerenteDeEmail).repo.criar({
        endereco: "equipe@papelaria.example", servidor: "imap.papelaria.example", porta: 993,
        usuario: "equipe@papelaria.example", senha: "teste-sem-rede",
      });
      for (const filtro of [{ remetente: "alguem@example.com" }, { de: [{ email: "cliente@example.com" }] }, { comAnexo: "sim" }]) {
        const res = await s.mcp.chamar(ctx, "criar_rotina", {
          nome: "Notas", instrucoes: "Resuma", ativa: false, gatilho: { tipo: "email", contaId: conta.id, ...filtro },
        }, new AbortController().signal);
        assert.equal(res.erro, true);
      }
      assert.equal(s.agendador.repo.listar(bot.id).length, 0);
    } finally {
      s.mcp.revogar(ctx.codigo);
      await s.fechar();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exige papel admin para ligar, testar, trocar senha e desligar conta de e-mail", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-email-perm-"));
    const config = carregarConfig({ pastaDados: dir });
    const db = abrirBanco(config.caminhoBanco);
    const barramento = new Barramento();
    const repoConh = new RepoConhecimento(db);
    const agendador = new AgendadorRotinas(repoConh, barramento);
    const repoEmail = new RepoContasEmail(db, config);
    const gerente = new GerenteDeEmail(repoEmail, agendador, barramento);
    const app = new Hono<AmbienteDoEspaco>();
    registrarContasEmail(app, { gerenteEmail: gerente, barramento } as never);

    const membro: PessoaNoEspaco = {
      papel: "membro",
      sessaoId: "s_membro",
      conta: {
        id: "c_membro", nome: "Membro", email: "membro@teste.com", cor: "azul",
        foto: null, administraInstalacao: false, suspensa: false, criadaEm: "2026-12-29T00:00:00.000Z", vistaEm: null,
      },
    };

    try {
      const conta = repoEmail.criar({
        endereco: "suporte@teste.com", servidor: "imap.gmail.com", porta: 993, usuario: "suporte@teste.com", senha: "segredo-membro",
      });
      const rGet = await app.fetch(new Request("http://127.0.0.1/contas-de-email"), { pessoa: membro });
      assert.equal(rGet.status, 200);
      assert.equal((await rGet.text()).includes("segredo-membro"), false);

      const rPost = await app.fetch(
        new Request("http://127.0.0.1/contas-de-email", { method: "POST", body: JSON.stringify({ endereco: "a@b.com", senha: "x" }) }),
        { pessoa: membro },
      );
      assert.equal(rPost.status, 403);

      const rTest = await app.fetch(
        new Request(`http://127.0.0.1/contas-de-email/${conta.id}/testar`, { method: "POST" }),
        { pessoa: membro },
      );
      assert.equal(rTest.status, 403);

      const rDel = await app.fetch(
        new Request(`http://127.0.0.1/contas-de-email/${conta.id}`, { method: "DELETE" }),
        { pessoa: membro },
      );
      assert.equal(rDel.status, 403);
    } finally {
      gerente.pararTudo();
      agendador.pararTudo();
      barramento.fecharTodos();
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
