import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { ContaDaInstalacao, Convite, ConvitePublico, Espaco, LinhaAuditoria, Membro, SaudeDaInstalacao } from "../compartilhado/contas.ts";
import type { EstadoInicial, Mensagem } from "../compartilhado/tipos.ts";
import type { InicioDaTela } from "../servidor/central/central.ts";
import { Navegador, ouvir, type ServidorDeTeste, subirServidor } from "./apoio/servidor.ts";

const JOAO = { nome: "João Pedro Vasconcelos d'Ávila Neto", email: "jp.vasconcelos@distribuidora-sul.com.br", senha: "caminhão azul na chuva" };
const LIA = { nome: "Lia", email: "lia@exemplo.com.br", senha: "três gatos e um peixe" };

describe("espaços, convites e papéis", () => {
  let pasta: string;
  let srv: ServidorDeTeste;
  let dona: Navegador;
  let time: Espaco;
  let joao: Navegador;
  let lia: Navegador;
  const contas: Record<"joao" | "lia" | "dona", string> = { joao: "", lia: "", dona: "" };

  const convidar = async (corpo: Record<string, unknown> = {}, espacoId = time.id) => {
    const { status, corpo: convite } = await dona.pedir<Convite & { erro?: string }>(`/api/espacos/${espacoId}/convites`, corpo);
    return { status, convite, codigo: convite.endereco?.split("/convite/")[1] ?? "" };
  };
  const chegar = async (codigo: string, pessoa: Record<string, unknown>) => {
    const navegador = new Navegador(srv.raiz);
    return { navegador, ...(await navegador.pedir<InicioDaTela & { erro?: string }>(`/api/convites/${codigo}/aceitar`, pessoa)) };
  };

  before(async () => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-espacos-"));
    srv = await subirServidor({ pastaDados: pasta });
    dona = srv.dona;
    contas.dona = (await dona.pedir<InicioDaTela>("/api/inicio")).corpo.conta!.id;
    time = (await dona.pedir<Espaco>("/api/espacos", { nome: "Padaria São Jorge", cor: "ambar" })).corpo;
    const chegou = await chegar((await convidar({ papel: "membro" })).codigo, JOAO);
    assert.equal(chegou.status, 200, chegou.corpo.erro);
    joao = chegou.navegador;
    contas.joao = chegou.corpo.conta!.id;
  });
  after(async () => {
    await srv.fechar();
    fs.rmSync(pasta, { recursive: true, force: true });
  });

  it("convidado ganha conta, espaço pessoal próprio e entra no do time", async () => {
    const { corpo } = await joao.pedir<InicioDaTela>("/api/inicio");
    assert.equal(corpo.conta?.administraInstalacao, false);
    assert.deepEqual(corpo.espacos.map((e) => [e.tipo, e.papel]), [["pessoal", "dono"], ["time", "membro"]]);
    assert.equal(corpo.espacoAtual, time.id, "abre no espaço do convite");
    const pessoal = await srv.servidor.espaco(corpo.espacos[0].id);
    assert.equal(pessoal.config.pastaDados, path.join(pasta, "espacos", corpo.espacos[0].id));
    assert.equal(pessoal.config.contaDaMaquina, false, "a assinatura de quem instalou não é dele");
    assert.equal(srv.config.contaDaMaquina, true);
    assert.equal((await srv.servidor.espaco(time.id)).config.contaDaMaquina, false);
    assert.equal(pessoal.repoBots.obterPreferencias().nome, JOAO.nome);
  });

  it("convite mostra o espaço sem login, vale uma vez, vence e pode ser cancelado", async () => {
    const { convite, codigo } = await convidar({ papel: "admin", dias: 2 });
    const fora = new Navegador(srv.raiz);
    const { corpo: visto } = await fora.pedir<ConvitePublico>(`/api/convites/${codigo}`);
    assert.deepEqual([visto.estado, visto.espaco.nome, visto.papel, visto.jaTemConta], ["aberto", "Padaria São Jorge", "admin", false]);
    assert.equal((await fora.pedir("/api/convites/codigo-inventado")).status, 404);

    const lista = (await dona.pedir<Convite[]>(`/api/espacos/${time.id}/convites`)).corpo;
    assert.equal(lista.every((c) => c.endereco === undefined), true, "o link só aparece para quem criou, uma vez");
    assert.equal(lista.find((c) => c.usadoPor)?.usadoPor?.id, contas.joao);

    assert.equal((await dona.pedir(`/api/espacos/${time.id}/convites/${convite.id}`, undefined, "DELETE")).status, 200);
    const cancelado = await chegar(codigo, LIA);
    assert.equal(cancelado.status, 410);
    assert.match(cancelado.corpo.erro ?? "", /cancelado/);

    const outro = await convidar();
    srv.servidor.central["db"].prepare("UPDATE convites SET expira_em = '2026-01-01T00:00:00.000Z' WHERE id = ?").run(outro.convite.id);
    assert.match((await chegar(outro.codigo, LIA)).corpo.erro ?? "", /venceu/);
    assert.equal(srv.servidor.central.contas.porEmail(LIA.email), null, "convite ruim não cria conta");

    for (const corpo of [{ dias: 0 }, { dias: 31 }, { papel: "rei" }, { email: "torto" }]) assert.equal((await convidar(corpo)).status, 400);
  });

  it("convite com e-mail só serve para aquela pessoa, e quem já tem conta entra com ela", async () => {
    const paraLia = await convidar({ email: LIA.email.toUpperCase() });
    assert.equal((await chegar(paraLia.codigo, { ...LIA, email: "intruso@exemplo.com.br" })).status, 403);
    assert.equal((await joao.pedir(`/api/convites/${paraLia.codigo}/aceitar`, {})).status, 403);
    const chegou = await chegar(paraLia.codigo, { nome: LIA.nome, senha: LIA.senha });
    assert.equal(chegou.status, 200, "o e-mail já vem do convite");
    lia = chegou.navegador;
    contas.lia = chegou.corpo.conta!.id;
    assert.equal((await chegar(paraLia.codigo, LIA)).status, 410);
    assert.equal((await convidar({ email: LIA.email })).status, 409, "já está no espaço");

    const { corpo: segundo } = await dona.pedir<Espaco>("/api/espacos", { nome: "Contas a pagar" });
    const deNovo = await convidar({ email: LIA.email, papel: "admin" }, segundo.id);
    assert.equal((await dona.pedir<ConvitePublico>(`/api/convites/${deNovo.codigo}`)).corpo.jaTemConta, true);
    assert.equal((await chegar(deNovo.codigo, LIA)).status, 409);
    const { corpo } = await lia.pedir<InicioDaTela>(`/api/convites/${deNovo.codigo}/aceitar`, {});
    assert.deepEqual(corpo.espacos.map((e) => [e.nome, e.papel]), [["Pessoal", "dono"], ["Padaria São Jorge", "membro"], ["Contas a pagar", "admin"]]);
    assert.equal((await dona.pedir(`/api/espacos/${segundo.id}`, { nome: segundo.nome }, "DELETE")).status, 200);
  });

  it("duas pessoas com o mesmo convite: só uma entra, e a outra não fica com conta pela metade", async () => {
    const { codigo } = await convidar();
    const antes = srv.servidor.central.contas.quantas();
    const chegadas = await Promise.all([1, 2].map((n) => chegar(codigo, { ...LIA, email: `corrida${n}@exemplo.com.br` })));
    assert.deepEqual(chegadas.map((c) => c.status).sort(), [200, 410]);
    assert.equal(srv.servidor.central.contas.quantas(), antes + 1);
  });

  it("espaço pessoal não recebe convite, não é apagado e ninguém sai dele", async () => {
    assert.equal((await convidar({}, srv.id)).status, 409);
    assert.equal((await dona.pedir(`/api/espacos/${srv.id}`, { nome: "Pessoal" }, "DELETE")).status, 409);
    assert.equal((await dona.pedir(`/api/espacos/${srv.id}/pessoas/${contas.dona}`, undefined, "DELETE")).status, 409);
  });

  it("cada papel faz só o que é dele, na central e dentro do espaço", async () => {
    const base = `/e/${time.id}/api`;
    assert.equal((await joao.pedir(`/api/espacos/${time.id}/pessoas`)).status, 200);
    assert.equal((await joao.pedir(`/api/espacos/${time.id}/convites`)).status, 403);
    assert.equal((await joao.pedir(`/api/espacos/${time.id}/convites`, {})).status, 403);
    assert.equal((await joao.pedir(`/api/espacos/${time.id}`, { nome: "Do João" }, "PATCH")).status, 403);
    assert.equal((await joao.pedir(`/api/espacos/${time.id}/pessoas/${contas.lia}`, undefined, "DELETE")).status, 403);
    assert.equal((await joao.pedir("/api/instalacao/contas")).status, 403);
    assert.equal((await joao.pedir(`${base}/cofre`)).status, 403);
    assert.equal((await joao.pedir(`${base}/permissoes`, { padrao: "*", acao: "nunca_perguntar" })).status, 403);
    for (const proibido of [
      { travaDeDados: false }, { autoRevisao: false }, { motorPadrao: "codex" }, { modeloPadrao: "opus" }, { esforcoPadrao: "max" },
      { reservas: [] }, { trocaAutomatica: false }, { iniciativaMinutos: 5 }, { tema: "escuro", reservas: [] },
    ]) {
      const { status } = await joao.pedir(`${base}/preferencias`, proibido, "PATCH");
      assert.equal(status, 403, `membro não muda ${Object.keys(proibido)}`);
    }
    assert.equal((await joao.pedir(`${base}/preferencias`, { tema: "escuro" }, "PATCH")).status, 200);
    assert.equal((await joao.pedir(`${base}/bots`, { nome: "Entregas" })).status, 201);

    assert.equal((await dona.pedir(`/api/espacos/${time.id}/pessoas/${contas.joao}`, { papel: "admin" }, "PATCH")).status, 200);
    assert.equal((await joao.pedir(`${base}/cofre`)).status, 200);
    assert.equal((await joao.pedir(`/api/espacos/${time.id}/convites`, { papel: "dono" })).status, 403);
    assert.equal((await joao.pedir(`/api/espacos/${time.id}/pessoas/${contas.joao}`, { papel: "dono" }, "PATCH")).status, 403);
    assert.equal((await joao.pedir(`/api/espacos/${time.id}/pessoas/${contas.dona}`, undefined, "DELETE")).status, 403);
    assert.equal((await joao.pedir(`/api/espacos/${time.id}`, { nome: time.nome }, "DELETE")).status, 403);

    const { corpo: convite } = await joao.pedir<Convite>(`/api/espacos/${time.id}/convites`, {});
    await dona.pedir(`/api/espacos/${time.id}/pessoas/${contas.joao}`, { papel: "membro" }, "PATCH");
    const estado = (await dona.pedir<Convite[]>(`/api/espacos/${time.id}/convites`)).corpo.find((c) => c.id === convite.id)?.estado;
    assert.equal(estado, "cancelado", "quem deixou de administrar não deixa convite aberto");
  });

  it("o último dono não sai nem perde o papel", async () => {
    const eu = `/api/espacos/${time.id}/pessoas/${contas.dona}`;
    assert.equal((await dona.pedir(eu, undefined, "DELETE")).status, 409);
    assert.equal((await dona.pedir(eu, { papel: "membro" }, "PATCH")).status, 409);
    await dona.pedir(`/api/espacos/${time.id}/pessoas/${contas.joao}`, { papel: "dono" }, "PATCH");
    assert.equal((await dona.pedir(eu, { papel: "admin" }, "PATCH")).status, 200);
    await joao.pedir(eu, { papel: "dono" }, "PATCH");
    await dona.pedir(`/api/espacos/${time.id}/pessoas/${contas.joao}`, { papel: "membro" }, "PATCH");
  });

  it("no time, cada um tem as próprias não lidas, rascunho e aparência, e a mensagem leva o nome de quem escreveu", async () => {
    const base = `/e/${time.id}/api`;
    const daDona = ouvir(dona.aoVivo(`/e/${time.id}/ws`));
    const doJoao = ouvir(joao.aoVivo(`/e/${time.id}/ws`));
    await Promise.all([daDona.esperar("ola"), doJoao.esperar("ola")]);
    const verEstado = async (quem: Navegador) => (await quem.pedir<EstadoInicial>(`${base}/estado`)).corpo;
    let { bots } = await verEstado(dona);
    // Um bot criado em outro teste ainda pode estar se apresentando, e contaria aqui.
    for (; bots.some((b) => b.estado !== "parado"); { bots } = await verEstado(dona)) await new Promise((ok) => setTimeout(ok, 50));
    for (const quem of [dona, joao]) for (const bot of bots) await quem.pedir(`${base}/conversas/${bot.id}/lida`, {});
    const timo = bots.find((b) => b.principal)!;
    daDona.eventos.length = 0;
    doJoao.eventos.length = 0;

    await joao.pedir(`${base}/conversas/${timo.id}/rascunho`, { texto: "pedir farinha" }, "PUT");
    const { corpo: enviada } = await dona.pedir<Mensagem>(`${base}/conversas/${timo.id}/mensagens`, { texto: "Bom dia, Timo!" });
    assert.equal(enviada.pessoa?.id, contas.dona);
    await doJoao.esperar("mensagem", (e) => e.mensagem.pessoa?.id === contas.dona);
    await daDona.esperar("bot", (e) => e.bot.id === timo.id && e.bot.naoLidas === 1);
    await doJoao.esperar("bot", (e) => e.bot.id === timo.id && e.bot.naoLidas === 1);
    assert.equal(daDona.eventos.some((e) => e.tipo === "bot" && e.bot.rascunho !== ""), false, "rascunho não vaza para colega");

    await dona.pedir(`${base}/conversas/${timo.id}/lida`, {});
    const [paraDona, paraJoao] = [await verEstado(dona), await verEstado(joao)];
    const doTimo = (estado: EstadoInicial) => estado.bots.find((b) => b.id === timo.id)!;
    assert.deepEqual([doTimo(paraDona).naoLidas, doTimo(paraDona).rascunho], [0, ""]);
    assert.deepEqual([doTimo(paraJoao).naoLidas, doTimo(paraJoao).rascunho], [1, "pedir farinha"]);
    assert.deepEqual([paraDona.preferencias.tema, paraJoao.preferencias.tema], ["sistema", "escuro"]);
    assert.deepEqual([paraDona.espaco.papel, paraJoao.espaco.papel], ["dono", "membro"]);
    assert.ok(paraJoao.pessoas.some((p) => p.id === contas.dona));
    assert.equal(paraJoao.pessoas.some((p) => "email" in p), false);

    const { corpo: inicio } = await joao.pedir<InicioDaTela>("/api/inicio");
    assert.equal(inicio.espacos.find((e) => e.id === time.id)?.naoLidas, 1);
    await doJoao.esperar("espacos", (e) => e.espacos.find((x) => x.id === time.id)?.naoLidas === 1);
  });

  it("avisos no aparelho: cada pessoa com os seus ajustes, e mudar a aparência não apaga", async () => {
    const base = `/e/${time.id}/api`;
    type Avisos = { chave: string; preferencias: { silencio: boolean } };
    const ver = async (quem: Navegador) => (await quem.pedir<Avisos>(`${base}/avisos/chave`)).corpo;
    const antes = await ver(dona);
    assert.ok(antes.chave.length > 80);
    const mudou = await joao.pedir(`${base}/avisos/preferencias`, { silencio: !antes.preferencias.silencio }, "PATCH");
    assert.equal(mudou.status, 200);
    assert.equal((await joao.pedir(`${base}/preferencias`, { tema: "claro" }, "PATCH")).status, 200);
    assert.deepEqual([(await ver(joao)).preferencias.silencio, (await ver(dona)).preferencias.silencio], [!antes.preferencias.silencio, antes.preferencias.silencio]);
    assert.equal((await new Navegador(srv.raiz).pedir(`${base}/avisos/chave`)).status, 401);
  });

  it("tirar alguém fecha a janela dele na hora e avisa quem ficou", async () => {
    const daDona = ouvir(dona.aoVivo(`/e/${time.id}/ws`));
    const daLia = ouvir(lia.aoVivo(`/e/${time.id}/ws`));
    await Promise.all([daDona.esperar("ola"), daLia.esperar("ola")]);
    const { corpo: estado } = await lia.pedir<EstadoInicial>(`/e/${time.id}/api/estado`);
    const criada = await lia.pedir(`/e/${time.id}/api/bots/${estado.bots[0].id}/rotinas`, {
      nome: "Pedido do site", instrucoes: "Anote o pedido.", gatilho: { tipo: "chamada" },
    });
    assert.equal(criada.status, 201, JSON.stringify(criada.corpo));
    assert.equal((await dona.pedir(`/api/espacos/${time.id}/pessoas/${contas.lia}`, undefined, "DELETE")).status, 200);
    assert.match((await daLia.esperar("saiu")).motivo, /não participa mais/);
    assert.equal(await daLia.fim, 4401);
    await daDona.esperar("pessoas", (e) => !e.pessoas.some((p) => p.id === contas.lia));
    assert.equal((await lia.pedir(`/e/${time.id}/api/estado`)).status, 404);
    assert.equal((await lia.pedir("/api/espacos")).status, 200, "a conta continua");
    const { corpo: paraVoce } = await dona.pedir<{ titulo: string; texto: string }[]>(`/e/${time.id}/api/paravoce`);
    const sobreLia = paraVoce.filter((i) => i.titulo.startsWith("Lia saiu"));
    assert.equal(sobreLia.length, 1, JSON.stringify(paraVoce));
    assert.equal(sobreLia[0].titulo, "Lia saiu e conhecia o endereço de 1 rotina");
    assert.match(sobreLia[0].texto, /Pedido do site/);
  });

  it("um vídeo do computador aberto também cai quando a pessoa perde o acesso", async () => {
    const cortar = new AbortController();
    const quem = { contaId: contas.joao, sessaoId: "s_x", espacoId: time.id };
    const largar = srv.servidor.central.conexoes.acompanhar(quem, cortar);
    srv.servidor.central.conexoes.derrubar({ contaId: contas.lia }, "outra pessoa");
    assert.equal(cortar.signal.aborted, false);
    srv.servidor.central.conexoes.derrubar({ contaId: contas.joao, espacoId: time.id }, "saiu");
    assert.equal(cortar.signal.aborted, true);
    largar();
  });

  it("suspender derruba tudo da pessoa, e o único administrador não é suspenso", async () => {
    const janela = ouvir(joao.aoVivo(`/e/${time.id}/ws`));
    await janela.esperar("ola");
    const suspender = (id: string, suspensa: boolean) => dona.pedir(`/api/instalacao/contas/${id}`, { suspensa }, "PATCH");
    assert.equal((await suspender(contas.dona, true)).status, 409);
    assert.equal((await suspender(contas.joao, true)).status, 200);
    assert.match((await janela.esperar("saiu")).motivo, /suspensa/);
    assert.equal((await joao.pedir("/api/espacos")).status, 401);
    const entrar = () => new Navegador(srv.raiz).pedir<{ erro?: string }>("/api/entrar", { email: JOAO.email, senha: JOAO.senha });
    const barrado = await entrar();
    assert.equal(barrado.status, 403);
    assert.match(barrado.corpo.erro ?? "", /suspensa/);
    assert.equal((await dona.pedir(`/api/instalacao/contas/${contas.joao}/link-de-senha`, {})).status, 409);
    await suspender(contas.joao, false);
    assert.equal((await entrar()).status, 200);
  });

  it("instalação: contas, saúde, nome, link de senha e auditoria sem segredo", async () => {
    const { corpo: lista } = await dona.pedir<ContaDaInstalacao[]>("/api/instalacao/contas");
    assert.equal(lista.find((c) => c.id === contas.joao)?.espacos.length, 2);
    const { corpo: saude } = await dona.pedir<SaudeDaInstalacao>("/api/instalacao");
    assert.deepEqual([saude.exposto, saude.endereco], [false, `http://localhost:${srv.porta}`]);
    assert.ok(saude.dados > 0 && saude.disco.livre > 0 && saude.memoria.total > 0);
    await dona.pedir("/api/instalacao", { nome: "Timobot da Padaria" }, "PATCH");
    assert.equal((await new Navegador(srv.raiz).pedir<InicioDaTela>("/api/inicio")).corpo.instalacao, "Timobot da Padaria");
    assert.equal((await dona.pedir("/api/instalacao/computador")).corpo.situacao, "sem_docker");

    const { corpo: link } = await dona.pedir<{ endereco: string }>(`/api/instalacao/contas/${contas.joao}/link-de-senha`, {});
    const codigo = link.endereco.split("/redefinir/")[1];
    const { corpo: linhas } = await dona.pedir<LinhaAuditoria[]>("/api/instalacao/auditoria");
    assert.ok(linhas.some((l) => l.texto === "convidou alguém como membro" && l.espaco?.id === time.id && l.conta?.id === contas.dona));
    const tudo = JSON.stringify(linhas);
    for (const segredo of [codigo, JOAO.email, JOAO.senha]) assert.equal(tudo.includes(segredo), false);
    const { corpo: antes } = await dona.pedir<LinhaAuditoria[]>(`/api/instalacao/auditoria?antes=${linhas[2].id}`);
    assert.equal(antes[0].id, linhas[3].id);
  });

  it("apagar o espaço pede o nome, guarda a pasta e fecha as janelas", async () => {
    const janela = ouvir(dona.aoVivo(`/e/${time.id}/ws`));
    await janela.esperar("ola");
    const apagar = (nome: string) => dona.pedir(`/api/espacos/${time.id}`, { nome }, "DELETE");
    assert.equal((await apagar("padaria")).status, 400);
    assert.equal((await apagar("Padaria São Jorge")).status, 200);
    await janela.esperar("saiu");
    assert.equal((await dona.pedir(`/e/${time.id}/api/estado`)).status, 404);
    assert.equal((await dona.pedir<Espaco[]>("/api/espacos")).corpo.length, 1);
    assert.equal(fs.existsSync(path.join(pasta, "espacos", time.id)), false);
    const [guardada] = fs.readdirSync(path.join(pasta, "espacos", ".apagados")).filter((p) => p.startsWith(time.id));
    assert.ok(fs.existsSync(path.join(pasta, "espacos", ".apagados", guardada, "timobot.db")));
    const pessoas = await dona.pedir<Membro[]>(`/api/espacos/${time.id}/pessoas`);
    assert.equal(pessoas.status, 404);
  });
});
