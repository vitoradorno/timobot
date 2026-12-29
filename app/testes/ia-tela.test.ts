import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChaveIa, ProvedorIa, ResumoUsoIa, UsoPorFonte } from "../compartilhado/ia.ts";
import type { EstadoMotor, MotorId, Preferencias } from "../compartilhado/tipos.ts";
import {
  avisoDaFonte, buscarModelos, caminhoDaTroca, custoDoModelo, degrausDeEsforco, escolhaDaFonte, filaDoEspaco, fonteDaEscolha, fontesDaConversa,
  iaEmUso, limitesDeAgora, montarFontes, mover, mudancaDoBot, nomeCurto, nomeDaEscolha, novaIaDoBot, preferenciasDaFila, problemaDaIa, quandoVolta,
  segueOEspaco, situacaoDoEspaco, sugerida, temCapricho,
} from "../web/src/componentes/ia/regras.ts";
import { diasComNome, diasDoPeriodo, dinheiro, hojeNoFuso, linhasDeUso, topoDaEscala } from "../web/src/componentes/ia/uso.ts";

const AGORA = new Date(2026, 11, 28, 16, 0).getTime();
const em = (dia: number, h: number, m = 0) => new Date(2026, 11, dia, h, m).toISOString();

const motor = (id: MotorId, muda: Partial<EstadoMotor> = {}): EstadoMotor => ({
  id, nome: id, instalado: true, conectado: true, versao: null, fonte: "conta", ajuda: null, modelos: [], esforcos: ["low", "medium", "high", "max"], limites: [], ...muda,
});
const CLAUDE = motor("claude", { modelos: [{ id: "sonnet", nome: "Claude Sonnet", descricao: "" }, { id: "opus", nome: "Claude Opus", descricao: "" }] });
const CODEX = motor("codex", { esforcos: ["low", "medium", "high", "xhigh"] });
const API = motor("api", { fonte: "chave", esforcos: ["low", "medium", "high"] });
const chave = (id: string, provedor: ProvedorIa, muda: Partial<ChaveIa> = {}): ChaveIa => ({
  id, provedor, nome: "", fim: "…a9f2", endereco: null, modeloPadrao: "bom", estado: "ok", aviso: null, criadaEm: "", usadaEm: null,
  modelos: [
    { id: "outro", nome: "Outro Modelo", contexto: null, imagem: false, preco: { entrada: 1, saida: 4 } },
    { id: "bom", nome: "Bom Médio", contexto: null, imagem: false, preco: { entrada: 3, saida: 15 }, recomendado: true },
  ],
  ...muda,
});
const prefs = (muda: Partial<Preferencias> = {}) =>
  ({ motorPadrao: "claude", modeloPadrao: "sonnet", esforcoPadrao: "medium", reservas: [], ...muda }) as Preferencias;
const cheio = (volta: string | null) => ({ ...CLAUDE, limites: [{ nome: "Janela de 5 horas", usado: 1, zeraEm: volta }] });

describe("de onde vem a IA", () => {
  it("programa que usa a chave do espaço não aparece como outra fonte", () => {
    const fontes = montarFontes([motor("claude", { fonte: "chave" }), API], [chave("k1", "anthropic")], AGORA);
    assert.deepEqual(fontes.map((f) => f.id), ["k1"]);
    assert.equal(fonteDaEscolha({ motor: "claude", modelo: "sonnet" }, fontes)?.id, "k1");
    assert.equal(nomeDaEscolha({ motor: "claude", modelo: "sonnet" }, fontes, [CLAUDE]), "Claude Sonnet");
  });

  it("uma chave com id parecido não responde pela outra", () => {
    const fontes = montarFontes([API], [chave("k1", "openai"), chave("k10", "openrouter")], AGORA);
    assert.equal(fonteDaEscolha({ motor: "api", modelo: "k10/bom" }, fontes)?.id, "k10");
    assert.equal(fonteDaEscolha({ motor: "api", modelo: "k2/bom" }, fontes), null);
    assert.equal(nomeDaEscolha({ motor: "api", modelo: "k2/bom" }, fontes, []), "IA que saiu daqui");
  });

  it("limite cheio conta até a hora de zerar, e o de várias janelas espera a última", () => {
    const [f] = montarFontes([{ ...CLAUDE, limites: [{ nome: "a", usado: 1, zeraEm: em(28, 18, 40) }, { nome: "b", usado: 1, zeraEm: em(30, 9) }] }], [], AGORA);
    assert.equal(f.estado, "acabou");
    assert.equal(f.voltaEm, em(30, 9));
    assert.equal(montarFontes([cheio(em(28, 15))], [], AGORA)[0].estado, "pronta");
    assert.equal(limitesDeAgora([{ nome: "a", usado: 1, zeraEm: null }], AGORA)[0].usado, 1);
  });

  it("o Antigravity nunca é sugerido sozinho", () => {
    const fontes = montarFontes([motor("antigravity", { experimental: true })], [], AGORA);
    assert.equal(fontes[0].estado, "pronta");
    assert.equal(sugerida(fontes), null);
  });

  it("chave do membro vem sem o fim, e a origem não fica com espaço sobrando", () => {
    const { fim: _fim, endereco: _endereco, ...doMembro } = chave("k1", "openai");
    assert.equal(montarFontes([], [doMembro as ChaveIa], AGORA)[0].origem, "Chave de API");
  });
});

describe("modelos", () => {
  it("recomendados primeiro e busca sem acento, por qualquer parte", () => {
    const fontes = montarFontes([CLAUDE], [chave("k1", "openrouter")], AGORA);
    assert.deepEqual(fontes[1].modelos.map((m) => m.modelo), ["k1/bom", "k1/outro"]);
    assert.deepEqual(buscarModelos(fontes, "medio bom").flatMap((g) => g.modelos.map((m) => m.nome)), ["Bom Médio"]);
    assert.equal(buscarModelos(fontes, "openrouter")[0].modelos.length, 2);
    assert.equal(buscarModelos(fontes, "nada disso").length, 0);
  });

  it("três degraus de custo, de graça à parte, e sem preço não inventa", () => {
    assert.deepEqual([[0, 0], [1, 5], [3, 15], [5, 25]].map(([entrada, saida]) => custoDoModelo({ entrada, saida })?.nivel), [0, 1, 2, 3]);
    assert.equal(custoDoModelo(null), null);
    assert.match(custoDoModelo({ entrada: 0.25, saida: 1.5 })!.dica, /US\$ 0,25 .* US\$ 1,5/);
  });

  it("quatro degraus de esforço no máximo, e o escolhido nunca some", () => {
    assert.deepEqual(degrausDeEsforco(["low", "medium", "high", "xhigh", "max"], "high"), ["low", "medium", "high", "max"]);
    assert.deepEqual(degrausDeEsforco(["low", "medium", "high", "xhigh", "max"], "xhigh"), ["low", "medium", "high", "xhigh"]);
    assert.deepEqual(degrausDeEsforco(["low", "medium", "high"], null), ["low", "medium", "high"]);
  });
});

describe("automático", () => {
  it("bot com a cópia do padrão segue o espaço; com outra escolha, não", () => {
    assert.ok(segueOEspaco({ motor: "claude", modelo: null }, prefs()));
    assert.ok(segueOEspaco({ motor: "claude", modelo: "sonnet" }, prefs()));
    assert.ok(!segueOEspaco({ motor: "claude", modelo: "opus" }, prefs()));
    assert.ok(!segueOEspaco({ motor: "codex", modelo: null }, prefs()));
  });

  it("quem segue é levado, mas o esforço que a pessoa escolheu no bot fica", () => {
    assert.deepEqual(mudancaDoBot({ motor: "claude", modelo: "sonnet", esforco: "medium" }, prefs()), { motor: "claude", modelo: null, esforco: null });
    assert.equal(mudancaDoBot({ motor: "claude", modelo: null, esforco: "max" }, prefs())?.esforco, "max");
    assert.equal(mudancaDoBot({ motor: "claude", modelo: "opus", esforco: null }, prefs()), null);
  });
});

describe("fila de reserva", () => {
  const fontes = montarFontes([CLAUDE, CODEX, API], [chave("k1", "openrouter")], AGORA);
  const p = prefs({ reservas: [{ motor: "codex", modelo: null }, { motor: "claude", modelo: "opus" }, { motor: "api", modelo: "sumiu/x" }, { motor: "api", modelo: "k1/bom" }] });

  it("cada fonte entra uma vez, e reserva que não existe mais sai", () => {
    assert.deepEqual(filaDoEspaco(p, fontes).map((i) => i.fonte?.id), ["claude", "codex", "k1"]);
  });

  it("a primeira continua na fila mesmo quando a chave dela sumiu", () => {
    assert.deepEqual(filaDoEspaco(prefs({ motorPadrao: "api", modeloPadrao: "sumiu/x" }), fontes).map((i) => i.fonte), [null]);
  });

  it("mover não perde ninguém e não sai da lista", () => {
    assert.deepEqual(mover(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
    assert.deepEqual(mover(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
    assert.deepEqual(mover(["a", "b"], 0, 5), ["a", "b"]);
  });

  it("quem sobe para o primeiro lugar vira a IA dos bots, e a antiga vira reserva com o modelo dela", () => {
    const fila = mover(filaDoEspaco(p, fontes).map((i) => i.escolha), 1, 0);
    assert.deepEqual(preferenciasDaFila(fila, prefs({ esforcoPadrao: "max" }), fontes), {
      motorPadrao: "codex", modeloPadrao: null, esforcoPadrao: null,
      reservas: [{ motor: "claude", modelo: "sonnet" }, { motor: "api", modelo: "k1/bom" }],
    });
    assert.equal(preferenciasDaFila([], p, fontes), null);
  });

  it("a escolha de uma chave leva o modelo de sempre dela", () => {
    assert.deepEqual(escolhaDaFonte(fontes[2]), { motor: "api", modelo: "k1/bom" });
    assert.deepEqual(escolhaDaFonte(montarFontes([], [chave("k9", "compativel", { modelos: [], modeloPadrao: null })])[0]), { motor: "api", modelo: null });
  });
});

describe("frases", () => {
  const frase = (motores: EstadoMotor[], chaves: ChaveIa[], p: Preferencias, troca = true) => {
    const fontes = montarFontes(motores, chaves, AGORA);
    return situacaoDoEspaco(filaDoEspaco(p, fontes), fontes, troca, 0, AGORA);
  };
  const comCodex = prefs({ reservas: [{ motor: "codex", modelo: null }] });

  it("conta o que acontece em cada situação", () => {
    assert.equal(frase([CLAUDE, CODEX], [], comCodex).titulo, "Os bots daqui usam o Claude, e o Codex quando ele acaba.");
    assert.equal(frase([CLAUDE, CODEX], [], comCodex, false).titulo, "Os bots daqui usam o Claude.");
    const troca = frase([cheio(em(28, 18, 40)), CODEX], [], comCodex);
    assert.equal(`${troca.titulo} ${troca.texto}`, "O Codex está no lugar do Claude. O Claude volta às 18h40.");
    assert.match(frase([cheio(em(28, 18, 40))], [], prefs()).titulo, /chegou no limite/);
    assert.equal(frase([], [], prefs()).humor, "dormindo");
    assert.equal(frase([], [chave("k1", "openai", { estado: "recusada" })], prefs()).humor, "triste");
    assert.match(frase([CODEX], [], prefs({ motorPadrao: "api", modeloPadrao: "sumiu/x" })).titulo, /não está mais aqui/);
    assert.equal(
      frase([CODEX], [chave("k1", "openrouter")], prefs({ motorPadrao: "api", modeloPadrao: "k1/bom", reservas: [{ motor: "codex", modelo: null }] })).titulo,
      "Os bots daqui usam a chave OpenRouter, e o Codex quando ela acaba.",
    );
  });

  it("o caminho da troca diz a hora quando sabe", () => {
    const caminho = (m: EstadoMotor) => {
      const fontes = montarFontes([m, CODEX], [], AGORA);
      return caminhoDaTroca(filaDoEspaco(comCodex, fontes), AGORA)?.join(" → ");
    };
    assert.equal(caminho(cheio(em(28, 18, 40))), "Claude acabou → Codex continua → Claude volta às 18h40");
    assert.equal(caminho(CLAUDE), "Claude acaba → Codex continua → Claude volta sozinho");
    assert.equal(caminho({ ...CLAUDE, conectado: false, limites: [] }), "Claude parou → Codex continua → Claude volta quando alguém resolver");
    assert.equal(caminho(cheio(null)), "Claude acabou → Codex continua → Claude volta sozinho");
  });

  it("hora de volta em português", () => {
    assert.deepEqual([em(28, 18, 40), em(29, 9), em(29, 1), em(31, 9), null].map((x) => quandoVolta(x, AGORA)), ["às 18h40", "amanhã às 9h", "amanhã à 1h", "quinta às 9h", ""]);
    assert.equal(quandoVolta(new Date(2027, 0, 14, 9).toISOString(), AGORA), "dia 14");
  });
});

describe("uso", () => {
  const f = (rodadas: number, custoUsd = 0): UsoPorFonte => ({ rodadas, entrada: 0, saida: 0, cache: 0, custoUsd });
  const linha = (nome: string, conta: UsoPorFonte, chaveApi: UsoPorFonte) => ({ chave: nome, nome, ...f(conta.rodadas + chaveApi.rodadas, conta.custoUsd + chaveApi.custoUsd), conta, chaveApi });

  it("dias sem uso entram zerados, até hoje, atravessando o ano", () => {
    const porDia = [{ dia: "2026-12-31", ...linha("", f(3, 9), f(2, 0.5)) }] as ResumoUsoIa["porDia"];
    assert.deepEqual(diasDoPeriodo(porDia, 3, "2027-01-01"), [
      { dia: "2026-12-30", plano: 0, chave: 0, cobrado: 0 },
      { dia: "2026-12-31", plano: 3, chave: 2, cobrado: 0.5 },
      { dia: "2027-01-01", plano: 0, chave: 0, cobrado: 0 },
    ]);
    assert.equal(hojeNoFuso("America/Sao_Paulo", new Date("2027-01-01T01:00:00Z")), "2026-12-31");
  });

  it("o gasto do plano nunca entra no cobrado", () => {
    const [a, b] = linhasDeUso([linha("caro no plano", f(2, 90), f(0)), linha("na chave", f(1, 5), f(4, 0.2))], "bot");
    assert.deepEqual([a.nome, a.cobrado, a.parte], ["na chave", 0.2, 1]);
    assert.deepEqual([b.cobrado, b.parte], [0, 0.4]);
  });

  it("escala inteira, dinheiro e nomes dos dias", () => {
    assert.deepEqual([0, 1, 3, 9, 23, 61, 100].map(topoDaEscala), [2, 2, 4, 10, 40, 80, 100]);
    assert.deepEqual([0, 0.004, 3.5].map(dinheiro), ["US$ 0,00", "menos de US$ 0,01", "US$ 3,50"]);
    assert.ok(diasComNome(90, 7).has(89) && diasComNome(90, 7).size <= 7);
    assert.equal(diasComNome(7, 7).size, 7);
  });
});

describe("trocar de IA na conversa", () => {
  const bot = (muda: Partial<ReturnType<typeof iaEmUso>> = {}) => ({ motor: "claude" as MotorId, modelo: null, esforco: null, ...muda });

  it("a pílula mostra o que responde de verdade, com o nome curto", () => {
    assert.deepEqual(iaEmUso(bot(), prefs()), { motor: "claude", modelo: "sonnet", esforco: "medium" });
    assert.deepEqual(iaEmUso(bot({ motor: "codex" }), prefs()), { motor: "codex", modelo: null, esforco: null });
    assert.equal(nomeCurto("Claude Sonnet 5.5", "medium"), "Sonnet 5.5");
    assert.match(nomeCurto("Claude Sonnet 5.5", "high"), /^Sonnet 5\.5 · .+/);
    assert.equal(nomeCurto("Claude", null), "Claude");
  });

  it("escolher a IA do espaço volta para o automático, e o capricho só vai junto quando a outra aceita", () => {
    const fontes = montarFontes([CLAUDE, CODEX, API], [chave("k1", "openai")], AGORA);
    const caprichado = bot({ esforco: "xhigh", motor: "codex" });
    assert.deepEqual(novaIaDoBot(caprichado, null, prefs(), fontes), { motor: "claude", modelo: null, esforco: null });
    assert.deepEqual(novaIaDoBot(caprichado, { motor: "claude", modelo: "sonnet" }, prefs(), fontes), { motor: "claude", modelo: null, esforco: null });
    assert.equal(novaIaDoBot(bot({ esforco: "high" }), { motor: "claude", modelo: "opus" }, prefs(), fontes).esforco, "high");
    assert.notEqual(novaIaDoBot(caprichado, { motor: "api", modelo: "k1/bom" }, prefs(), fontes).esforco, "xhigh");
  });

  it("quem não responde vai para o fim, com o motivo", () => {
    const fontes = montarFontes([motor("antigravity", { conectado: false }), cheio(em(28, 18, 40)), CODEX, API], [chave("k1", "openai", { estado: "recusada" }), chave("k2", "openai")], AGORA);
    const { ligadas, desligadas } = fontesDaConversa(fontes);
    assert.deepEqual(ligadas.map((f) => f.id), ["claude", "codex", "k2"]);
    assert.deepEqual(desligadas.map((f) => f.id).sort(), ["antigravity", "k1"]);
    assert.match(avisoDaFonte(ligadas[0]), /^Volta /);
    assert.equal(avisoDaFonte(ligadas[1]), "");
    assert.equal(avisoDaFonte(fontes.find((f) => f.id === "k1")!), "Chave recusada");
    assert.equal(avisoDaFonte(montarFontes([{ ...CLAUDE, limites: [{ nome: "a", usado: 0.93, zeraEm: null }] }], [], AGORA)[0]), "Perto do limite");
  });

  it("diz o que há de errado com a IA em uso, e cala quando ela responde", () => {
    const fontes = montarFontes([CLAUDE, API], [chave("k1", "openai")], AGORA);
    assert.equal(problemaDaIa({ motor: "claude", modelo: "sonnet" }, fontes), "");
    assert.equal(problemaDaIa({ motor: "claude", modelo: null }, fontes), "");
    assert.equal(problemaDaIa({ motor: "claude", modelo: "haiku-antigo" }, fontes), "Este modelo saiu da lista");
    assert.equal(problemaDaIa({ motor: "api", modelo: "k9/bom" }, fontes), "Esta IA não está mais aqui");
    assert.equal(problemaDaIa({ motor: "simulado", modelo: null }, fontes), "");
    assert.match(problemaDaIa({ motor: "claude", modelo: null }, montarFontes([cheio(em(28, 18, 40))], [], AGORA)), /chegou no limite e volta /);
  });

  it("o menu só continua aberto quando há capricho para ajustar", () => {
    const fontes = montarFontes([CLAUDE, motor("antigravity", { esforcos: [] })], [], AGORA);
    assert.equal(temCapricho({ motor: "claude", modelo: "sonnet", esforco: null }, fontes), true);
    assert.equal(temCapricho({ motor: "antigravity", modelo: null, esforco: null }, fontes), false);
  });
});
