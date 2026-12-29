import assert from "node:assert/strict";
import { once } from "node:events";
import { Duplex, PassThrough } from "node:stream";
import { buffer, text } from "node:stream/consumers";
import { setTimeout as esperar } from "node:timers/promises";
import test from "node:test";
import { Canal } from "../servidor/computador/caixa/canal.ts";
import { executar } from "../servidor/computador/caixa/comando.ts";
import { descobrirDocker, progresso } from "../servidor/computador/caixa/docker.ts";
import { criarGerenciadorDeCaixas } from "../servidor/computador/caixa/indice.ts";
import { internet } from "../servidor/computador/caixa/internet.ts";
import { filtrarTela } from "../servidor/computador/caixa/rfb.ts";
import type { CaixaDoBot, PedidoDeCaixa } from "../servidor/computador/caixa/tipos.ts";
import { motivoParaATela } from "../servidor/computador/tempo-real.ts";

function par(atender: ConstructorParameters<typeof Canal>[2]) {
  const ida = new PassThrough(), volta = new PassThrough();
  const app = new Canal(volta, ida, (f) => f.pipe(f));
  const corpo = new Canal(ida, volta, atender, true);
  return { app, corpo };
}

test("crédito, meio fechamento, tráfego nos dois sentidos e cancelamento", async () => {
  let soltar = () => {};
  const { app, corpo } = par((f, a) => {
    if (a.tipo === "lento") soltar = () => f.pipe(f);
    else if (a.tipo === "falha") f.destroy(new Error("interrompido"));
    else f.pipe(f);
  });
  const lento = app.abrir({ tipo: "lento" });
  const dados = Buffer.alloc(3 << 20, 97);
  assert.equal(lento.write(dados), false);
  lento.end();
  for (const lado of [app, corpo]) {
    const rapido = lado.abrir({ tipo: "ping" });
    rapido.end("olá 🙂");
    assert.equal(await text(rapido), "olá 🙂");
  }
  assert.equal(lento.writableFinished, false);
  soltar();
  assert.deepEqual(await buffer(lento), dados);
  await assert.rejects(text(app.abrir({ tipo: "falha" })), /interrompido/);
  const pendente = text(app.abrir({ tipo: "aguarda" }));
  corpo.fechar();
  await assert.rejects(pendente, /desligou/);
});

const inicio = Buffer.from("RFB 003.008\n\x01\x01");
function tela() {
  const recebidos: Buffer[] = [];
  const destino = new Duplex({
    read() {},
    write(b, _, cb) { recebidos.push(b); cb(); },
  });
  const t = filtrarTela(destino, false);
  return { ...t, recebido: () => Buffer.concat(recebidos) };
}
test("RFB fragmentado, tipos fixos e variáveis, controle revogado ou concedido no meio", async () => {
  const t = tela();
  const ver = [Buffer.alloc(20), Buffer.from([2,0,0,1,0,0,0,1]), Buffer.alloc(10), Buffer.alloc(10),
    Buffer.alloc(12), Buffer.alloc(24)];
  ver[2][0] = 3;
  ver[3][0] = 150;
  ver[4][0] = 248;
  ver[4][8] = 3;
  ver[5][0] = 251;
  ver[5][6] = 1;
  const agir = [Buffer.alloc(8), Buffer.alloc(6), Buffer.alloc(12), Buffer.alloc(12), Buffer.alloc(12)];
  [4, 5, 6, 6, 255].forEach((v, i) => agir[i][0] = v);
  agir[2].writeInt32BE(-4, 4);
  agir[3].writeInt32BE(4, 4);
  const ambos = Buffer.concat([...ver, ...agir]);
  for (const b of Buffer.concat([inicio, ambos])) t.fluxo.write(Buffer.of(b));
  await esperar(5);
  assert.deepEqual(t.recebido(), Buffer.concat([inicio, ...ver]));
  t.fluxo.write(agir[0].subarray(0, 2));
  t.definirControle(true);
  t.fluxo.write(agir[0].subarray(2));
  t.fluxo.write(ambos);
  t.fluxo.write(agir[0].subarray(0, 2));
  t.definirControle(false);
  t.fluxo.write(agir[0].subarray(2));
  await esperar(5);
  assert.deepEqual(t.recebido(), Buffer.concat([inicio, ...ver, ambos]));
  t.fechar();
});

test("RFB aceita o ponteiro de 7 bytes (voltar e avançar do mouse) sem perder o passo", async () => {
  // Formato do noVNC: tipo 5, máscara com o bit 7, x, y e o byte dos botões extras.
  const voltar = Buffer.of(5, 0x80, 0, 10, 0, 20, 1);
  const solto = Buffer.of(5, 0, 0, 10, 0, 20);
  const pedido = Buffer.alloc(10);
  pedido[0] = 3;

  const olhando = tela();
  olhando.fluxo.write(Buffer.concat([inicio, voltar, solto, pedido]));
  await esperar(5);
  assert.deepEqual(olhando.recebido(), Buffer.concat([inicio, pedido]));
  olhando.fechar();

  const comControle = tela();
  comControle.definirControle(true);
  for (const b of Buffer.concat([inicio, voltar, solto, pedido])) comControle.fluxo.write(Buffer.of(b));
  await esperar(5);
  assert.deepEqual(comControle.recebido(), Buffer.concat([inicio, voltar, solto, pedido]));
  comControle.fechar();
});

test("RFB recusa versão incompatível, mensagem desconhecida e transferência enorme", async () => {
  for (const b of [Buffer.from("RFB 003.003\n"), Buffer.concat([inicio, Buffer.of(8)]),
    Buffer.concat([inicio, Buffer.of(6, 0, 0, 0, 1, 0, 0, 0)])]) {
    const t = tela();
    const erro = once(t.fluxo, "error");
    t.fluxo.write(b);
    await erro;
    t.fechar();
  }
});

test("Docker escolhe o primeiro comando disponível e entende os dois formatos de montagem", async () => {
  const lista: string[] = [];
  assert.equal(await descobrirDocker("especial", async (c) => {
    lista.push(c);
    if (c === "sudo -n docker") return "29";
    throw new Error();
  }), "sudo -n docker");
  assert.deepEqual(lista, ["especial", "docker", "sg docker -c", "sudo -n docker"]);
  assert.equal(await descobrirDocker("", async () => ""), null);
  assert.equal(progresso("Step 6/15 : RUN echo ETAPA_FERRAMENTAS")?.passo, "Ferramentas");
  assert.equal(progresso("#5 [3/9] RUN echo ETAPA_CHROME")?.andamento, 0.78);
  assert.equal(progresso("ETAPA_PROVA")?.passo, "Conferindo a tela");
  assert.equal(progresso("baixando..."), undefined);
});

test("uma montagem, três vagas entre espaços, retenção, descarte e descanso", async () => {
  let montagens = 0;
  const encerradas: string[] = [];
  const g = criarGerenciadorDeCaixas("teste", {
    descansoMs: 70,
    docker: {
      verificar: async () => "falta_preparar", versao: "teste",
      preparar: async (avisar) => { montagens++; avisar("ETAPA_MESA"); },
      esquecer: async () => {},
    },
    criar: async ({ espacoId, botId }) => ({
      espacoId, botId, aoCair: () => () => {}, desligar: async () => { encerradas.push(espacoId); },
    } as unknown as CaixaDoBot),
  });
  const ligar = (espacoId: string) => g.ligar({ espacoId, botId: "sol" } as PedidoDeCaixa);
  await Promise.all([g.preparar(), g.preparar()]);
  assert.equal(montagens, 1);
  const [a, b] = await Promise.all(["A", "A", "B", "C"].map(ligar));
  assert.equal(a, b);
  const soltar = ["A", "B", "C"].map((e) => g.segurar(e, "sol"));
  await assert.rejects(ligar("D"), /em uso/);
  soltar[1]();
  soltar[1]();
  await ligar("D");
  assert.deepEqual(encerradas, ["B"]);
  await esperar(115);
  assert.deepEqual(encerradas, ["B", "D"]);
  assert.equal(g.estado().vagas.usadas, 2);
  await g.esquecer("C", "sol");
  await g.desligarTodas();
  assert.equal(g.estado().vagas.usadas, 0);
});

test("ao ligar: prepara sozinho só depois de uma atualização, e só apaga sobra com a imagem pronta", async () => {
  const feito: string[] = [];
  const novo = (situacao: "pronta" | "falta_preparar", temAnterior: boolean) => {
    let agora = situacao;
    return criarGerenciadorDeCaixas("teste", { docker: {
      verificar: async () => agora, versao: "teste", esquecer: async () => {},
      preparar: async () => { feito.push("preparou"); agora = "pronta"; },
      temVersaoAnterior: async () => temAnterior,
      limpar: async () => { feito.push("limpou"); },
    } });
  };
  const primeira = novo("falta_preparar", false);
  await primeira.aoLigar?.();
  assert.equal(primeira.estado().situacao, "falta_preparar", "quem acabou de instalar escolhe quando preparar");
  assert.deepEqual(feito, []);
  const atualizada = novo("falta_preparar", true);
  await atualizada.aoLigar?.();
  assert.equal(atualizada.estado().situacao, "pronta");
  assert.deepEqual(feito.splice(0), ["preparou", "limpou"]);
  await novo("pronta", true).aoLigar?.();
  assert.deepEqual(feito, ["limpou"]);
});

test("navegador vencido se renova em silêncio, nunca com computador ligado, e a falha não estraga o que funciona", async () => {
  let vencido = true, falhar = false, montagens = 0;
  const g = criarGerenciadorDeCaixas("teste", {
    memoriaLivre: () => 8 * 1024 ** 3,
    docker: {
      verificar: async () => "pronta", versao: "teste", esquecer: async () => {}, limpar: async () => {},
      navegadorVencido: async () => vencido,
      preparar: async (avisar) => { montagens++; avisar("ETAPA_CHROME"); if (falhar) throw new Error("sem internet"); },
    },
    criar: async ({ espacoId, botId }) => ({ espacoId, botId, aoCair: () => () => {}, desligar: async () => {} } as unknown as CaixaDoBot),
  });
  await g.verificar();
  const situacoes: string[] = [];
  g.aoMudar((e) => situacoes.push(e.situacao));
  await Promise.all([g.renovarNavegador?.(), g.renovarNavegador?.()]);
  assert.equal(montagens, 1);
  falhar = true;
  await g.renovarNavegador?.();
  assert.equal(g.estado().situacao, "pronta");
  assert.ok(situacoes.every((s) => s === "pronta"));
  await g.ligar({ espacoId: "A", botId: "sol" } as PedidoDeCaixa);
  await g.renovarNavegador?.();
  await g.desligarTodas();
  vencido = false;
  await g.renovarNavegador?.();
  assert.equal(montagens, 2);
});

test("com pouca memória, desliga o computador parado antes de ligar outro, e explica quando não dá", async () => {
  const ligadas = new Set<string>();
  const g = criarGerenciadorDeCaixas("teste", {
    memoriaLivre: () => (ligadas.size ? 0.5 : 4) * 1024 ** 3,
    docker: { verificar: async () => "pronta", versao: "teste", esquecer: async () => {}, preparar: async () => {} },
    criar: async ({ espacoId, botId }) => {
      ligadas.add(espacoId);
      return { espacoId, botId, aoCair: () => () => {}, desligar: async () => { ligadas.delete(espacoId); } } as unknown as CaixaDoBot;
    },
  });
  const ligar = (espacoId: string) => g.ligar({ espacoId, botId: "sol" } as PedidoDeCaixa);
  await ligar("A");
  await ligar("B");
  assert.deepEqual([...ligadas], ["B"]);
  g.segurar("B", "sol");
  await assert.rejects(ligar("C"), /pouca memória/);
  assert.deepEqual([...ligadas], ["B"]);
  await g.desligarTodas();
});

test("o motivo de a tela não abrir cabe no fechamento e é sempre frase para gente", () => {
  assert.equal(motivoParaATela(new Error("A área de trabalho não abriu. Tente de novo em alguns segundos.")), "A área de trabalho não abriu. Tente de novo em alguns segundos.");
  assert.equal(motivoParaATela(new Error("connect ENOENT /run/timobot/tela")), "");
  assert.equal(motivoParaATela("texto solto"), "");
  assert.equal(motivoParaATela(new Error("Não abriu. " + "É muita coisa para explicar aqui. ".repeat(6).trim())).startsWith("Não abriu."), true);
  assert.ok(Buffer.byteLength(motivoParaATela(new Error("Não abriu. " + "É muita coisa. ".repeat(30).trim()))) <= 123);
});

test("comando mantém as pontas, cobre segredo entre blocos, remove cor, tempo e interrupção", async () => {
  const { app } = par(async (f) => {
    f.resume();
    await once(f, "end");
    f.write("\x1b[32mação\x1b[0m" + ".".repeat(32740) + "seg");
    f.write("redo" + ".".repeat(80000) + "fim");
    const rodape = Buffer.alloc(12);
    rodape.writeInt32BE(1, 4);
    f.end(rodape);
  });
  let recebido = "";
  const p = { comando: "teste", limiteMs: 30, ambiente: { TOKEN: "segredo" }, aoSair: (s: string) => { recebido += s; } };
  const r = await executar(app, p);
  assert.equal(r.motivo, "tempo");
  assert.equal(r.codigo, null);
  assert.equal(r.cortada, true);
  assert.match(r.saida, /^ação.*\n\[…\]\n.*fim$/);
  assert.ok(!recebido.includes("segredo") && recebido.includes("••••"));
  assert.equal((await executar(app, { ...p, sinal: AbortSignal.abort() })).motivo, "interrompido");
  app.fechar();
});

test("rede sem escuta local, nega privados e corta só a origem escolhida", async () => {
  const rede = internet();
  const { app } = par((f) => rede.terminal.aceitar(f));
  for (const url of ["http://127.0.0.1:8000/", "http://169.254.169.254/", "http://10.1.2.3/", "http://[::1]/"]) {
    const f = app.abrir({ tipo: "internet" });
    f.write(`GET ${url} HTTP/1.1\r\nHost: teste\r\nConnection: close\r\n\r\n`);
    assert.match(await text(f), /403 Forbidden/);
    f.end();
  }
  const aberto = app.abrir({ tipo: "internet" });
  const falha = once(aberto, "error");
  rede.terminal.definir(false);
  await falha;
  assert.equal(rede.navegador.ligada, true);
  const f = app.abrir({ tipo: "internet" });
  f.end("GET / HTTP/1.0\r\n\r\n");
  assert.match(await text(f), /proteger seus dados/);
  app.fechar();
});
