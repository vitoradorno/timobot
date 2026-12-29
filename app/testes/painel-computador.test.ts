import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { ArquivoDoComputador, EstadoDaCaixa } from "../compartilhado/computador.ts";
import type { Bot, Mensagem, ResumoComputador } from "../compartilhado/tipos.ts";

const guardado = new Map<string, string>();
Object.assign(globalThis, {
  window: Object.assign(globalThis, { addEventListener: () => {}, removeEventListener: () => {} }),
  localStorage: { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v) },
  location: { search: "", pathname: "/e/esp_1/c/bot_teo", hash: "", host: "exemplo.local", protocol: "https:" },
  matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
});

const pedidos: Array<{ metodo: string; endereco: string; corpo: unknown }> = [];
let resposta: { status: number; corpo: unknown } = { status: 200, corpo: {} };
globalThis.fetch = (async (endereco: string, init?: RequestInit) => {
  pedidos.push({ metodo: init?.method ?? "GET", endereco, corpo: typeof init?.body === "string" ? JSON.parse(init.body) : null });
  return new Response(JSON.stringify(resposta.corpo), { status: resposta.status, headers: { "Content-Type": "application/json" } });
}) as typeof fetch;

const nomes = await import("../web/src/telas/computador/nomes.ts");
const medidas = await import("../web/src/telas/computador/medidas.ts");
const { faseDoComputador, quemControla, ajudaAberta } = await import("../web/src/telas/computador/fases.ts");
const { fraseDoComputador } = await import("../web/src/telas/computador/frases.ts");
const { corDoPonteiro, contraste } = await import("../web/src/telas/computador/corDoPonteiro.ts");
const teclas = await import("../web/src/telas/computador/teclas.ts");
const { noPassado } = await import("../web/src/telas/computador/passado.ts");
const regras = await import("../web/src/telas/computador/arquivos/regras.ts");
const { apiComputador } = await import("../web/src/telas/computador/api.ts");
const { definirBase } = await import("../web/src/estado/rota.ts");
const { useComputador, resumoPadraoComputador } = await import("../web/src/estado/computador.ts");

const resumo = (dados: Partial<ResumoComputador> = {}): ResumoComputador => ({ ...resumoPadraoComputador("bot_teo"), tipo: "completo", ...dados });
const caixa = (dados: Partial<EstadoDaCaixa> = {}): EstadoDaCaixa => ({
  situacao: "pronta",
  texto: "",
  andamento: null,
  passo: null,
  versaoDaImagem: "1",
  vagas: { usadas: 0, total: 3 },
  ...dados,
});

describe("nomes e tempos", () => {
  it("só arrisca o artigo quando o nome ajuda", () => {
    assert.equal(nomes.doBot("Nina"), "da Nina");
    assert.equal(nomes.doBot("Bento"), "do Bento");
    assert.equal(nomes.doBot("Téo"), "do Téo");
    assert.equal(nomes.doBot("Max"), "de Max");
    assert.equal(nomes.doBot("Luca"), "do Luca");
    assert.equal(nomes.doBot("Beatriz Albuquerque"), "de Beatriz Albuquerque");
  });

  it("escreve quanto durou como gente fala", () => {
    assert.equal(nomes.duracao(300), "1 s");
    assert.equal(nomes.duracao(125_000), "2 min 05 s");
    assert.equal(nomes.duracao(72 * 60_000), "1 h 12 min");
    assert.equal(nomes.relogio(64_000), "1:04");
  });

  it("passa a frase do gerúndio para o passado", () => {
    assert.equal(noPassado("Somando as vendas por região"), "Somou as vendas por região");
    assert.equal(noPassado("Lendo o arquivo"), "Leu o arquivo");
    assert.equal(noPassado("Escrevendo o resumo"), "Escreveu o resumo");
    assert.equal(noPassado("Abrindo a planilha"), "Abriu a planilha");
    assert.equal(noPassado("Fazendo a conta"), "Fez a conta");
    assert.equal(noPassado("Comando de teste"), "Comando de teste");
    assert.equal(noPassado("Resumo pronto"), "Resumo pronto");
    assert.equal(noPassado(""), "");
  });
});

describe("medidas do painel", () => {
  it("a conversa fica com 420 e o computador com o resto", () => {
    assert.equal(medidas.larguraDaConversa(1160, 420), 420);
  });
  it("respeita o mínimo dos dois lados, e desiste quando não cabem", () => {
    assert.equal(medidas.larguraDaConversa(1160, 100), 320);
    assert.equal(medidas.larguraDaConversa(1160, 5000), 640);
    assert.equal(medidas.larguraDaConversa(839, 420), null);
    assert.equal(medidas.larguraDaConversa(840, 420), 320);
  });
  it("encaixa sem cortar e nunca amplia", () => {
    assert.deepEqual(medidas.encaixar({ largura: 640, altura: 2000 }), { largura: 640, altura: 400 });
    assert.deepEqual(medidas.encaixar({ largura: 3000, altura: 400 }), { largura: 640, altura: 400 });
    assert.deepEqual(medidas.encaixar({ largura: 3000, altura: 2000 }), { largura: 1280, altura: 800 });
  });
});

describe("em que pé está o computador", () => {
  it("escolha da pessoa e computador ligado valem mais que a instalação", () => {
    assert.equal(faseDoComputador(resumo({ tipo: "desligado", estado: "ativo" }), caixa()), "desligado");
    assert.equal(faseDoComputador(resumo({ estado: "ativo" }), caixa({ situacao: "preparando" })), "ligado");
  });
  it("conta a primeira preparação antes de dizer que dorme", () => {
    assert.equal(faseDoComputador(resumo(), caixa({ situacao: "falta_preparar" })), "falta_preparar");
    assert.equal(faseDoComputador(resumo(), caixa({ situacao: "preparando" })), "preparando");
    assert.equal(faseDoComputador(resumo(), caixa({ situacao: "erro" })), "erro_ao_preparar");
    assert.equal(faseDoComputador(resumo(), caixa()), "dormindo");
    assert.equal(faseDoComputador(resumo({ tipo: "navegador" }), caixa({ situacao: "falta_preparar" })), "dormindo");
  });
  it("separa falta de vaga de erro de verdade", () => {
    assert.equal(faseDoComputador(resumo({ estado: "erro", erro: "Três computadores já estão ligados." }), null), "vagas");
    assert.equal(faseDoComputador(resumo({ estado: "erro", erro: "Caiu" }), caixa({ vagas: { usadas: 3, total: 3 } })), "vagas");
    assert.equal(faseDoComputador(resumo({ estado: "erro", erro: "Caiu" }), caixa({ vagas: { usadas: 1, total: 3 } })), "erro");
  });
  it("sabe se quem está no controle sou eu ou um colega", () => {
    assert.equal(quemControla(resumo(), "c1"), "bot");
    assert.equal(quemControla(resumo({ controle: "voce", noControle: "c1" }), "c1"), "eu");
    assert.equal(quemControla(resumo({ controle: "voce", noControle: "c2" }), "c1"), "colega");
    assert.equal(quemControla(resumo({ controle: "voce" }), "c1"), "eu");
  });
  it("a frase conta quem está mexendo", () => {
    const bot = { estado: "trabalhando", atividade: "Somando" } as Bot;
    assert.equal(fraseDoComputador(bot, resumo({ estado: "ativo" }), "ligado", "bot", null), "Somando");
    assert.equal(fraseDoComputador(bot, resumo({ estado: "ativo" }), "ligado", "colega", "Rafael"), "Rafael está no controle");
    assert.equal(fraseDoComputador(bot, resumo(), "dormindo", "bot", null), "Dormindo");
  });
  it("acha só o pedido de ajuda que ainda espera, e só do bot certo", () => {
    const pedido = (id: string, botId: string, estado: "esperando" | "feito") =>
      ({ id, botId, cartao: { tipo: "ajuda", pedido: `p${id}`, estado, recado: null } }) as unknown as Mensagem;
    const mensagens = [pedido("1", "bot_teo", "feito"), pedido("2", "bot_teo", "esperando"), pedido("3", "bot_lia", "esperando")];
    assert.deepEqual(ajudaAberta(mensagens, "bot_teo"), { mensagemId: "2", pedido: "p2" });
    assert.equal(ajudaAberta(mensagens.slice(0, 1), "bot_teo"), null);
    assert.equal(ajudaAberta(undefined, "bot_teo"), null);
  });
});

describe("ponteiro com nome", () => {
  it("dá para ler o nome em qualquer cor de personagem", () => {
    for (const cor of ["preto", "marrom", "vermelho", "laranja", "ambar", "verde", "turquesa", "azul", "roxo", "rosa", "cinza"]) {
      const { etiqueta, letra } = corDoPonteiro(cor);
      assert.ok(contraste(etiqueta, letra) >= 4.5, `${cor}: ${contraste(etiqueta, letra).toFixed(2)}`);
    }
  });
  it("o personagem preto vira grafite", () => assert.notEqual(corDoPonteiro("preto").seta, "#0a0a0a"));
});

describe("teclado", () => {
  it("traduz letra com acento, símbolo de fora do latim e tecla com nome", () => {
    assert.equal(teclas.keysymDe("a"), 0x61);
    assert.equal(teclas.keysymDe("ç"), 0xe7);
    assert.equal(teclas.keysymDe("€"), 0x010020ac);
    assert.equal(teclas.keysymDe("\n"), 0xff0d);
    assert.equal(teclas.keysymDe("Escape"), 0xff1b);
    assert.equal(teclas.keysymDe("F12"), 0xffc9);
    assert.equal(teclas.temKeysym("AudioVolumeUp"), false);
  });
  it("Ctrl com letra no terminal", () => {
    assert.equal(teclas.controleNoTerminal("c"), "\x03");
    assert.equal(teclas.controleNoTerminal("1"), "1");
  });
  it("descobre o que o corretor do celular trocou", () => {
    assert.deepEqual(teclas.mudancaNoTexto("___", "___a", 4), { apagar: 0, escrever: "a" });
    assert.deepEqual(teclas.mudancaNoTexto("___", "__", 2), { apagar: 1, escrever: "" });
    const troca = teclas.mudancaNoTexto("___voce", "___você", 7);
    assert.equal("___voce".slice(0, 7 - troca.apagar) + troca.escrever, "___você");
  });
});

describe("arquivos", () => {
  const item = (nome: string, dados: Partial<ArquivoDoComputador> = {}): ArquivoDoComputador => ({
    caminho: nome,
    nome,
    tipo: "arquivo",
    mime: "",
    tamanho: 10,
    alteradoEm: "2026-12-01T10:00:00.000Z",
    ...dados,
  });

  it("pastas primeiro, números em ordem de gente", () => {
    const itens = [item("nota-10.pdf"), item("Ágata.txt"), item("nota-9.pdf"), item("zebra", { tipo: "pasta" })];
    const ordem = (o: Parameters<typeof regras.ordenar>[1]) => regras.ordenar(itens, o).map((i) => i.nome);
    assert.deepEqual(ordem({ por: "nome", crescente: true }), ["zebra", "Ágata.txt", "nota-9.pdf", "nota-10.pdf"]);
    assert.deepEqual(ordem({ por: "nome", crescente: false }), ["zebra", "nota-10.pdf", "nota-9.pdf", "Ágata.txt"]);
  });
  it("ordena por tamanho e por data sem mexer na lista original", () => {
    const itens = [item("a", { tamanho: 5 }), item("b", { tamanho: 50, alteradoEm: "2026-12-02T10:00:00.000Z" })];
    assert.deepEqual(regras.ordenar(itens, { por: "tamanho", crescente: false }).map((i) => i.nome), ["b", "a"]);
    assert.deepEqual(regras.ordenar(itens, { por: "data", crescente: true }).map((i) => i.nome), ["a", "b"]);
    assert.equal(itens[0].nome, "a");
  });
  it("migalhas e caminhos", () => {
    assert.deepEqual(regras.migalhas("a/b c/d").map((m) => m.caminho), ["a", "a/b c", "a/b c/d"]);
    assert.deepEqual(regras.migalhas(""), []);
    assert.equal(regras.pastaDe("a/b/c.txt"), "a/b");
    assert.equal(regras.pastaDe("c.txt"), "");
    assert.equal(regras.juntar("", "c.txt"), "c.txt");
  });
  it("recusa nome que não serve", () => {
    assert.equal(regras.problemaNoNome("vendas.csv", []), null);
    for (const ruim of ["", "  ", "a/b", "a\\b", ".", "..", "x".repeat(201)]) assert.ok(regras.problemaNoNome(ruim, []), ruim);
    assert.match(regras.problemaNoNome("Vendas.CSV", ["vendas.csv"]) ?? "", /Já existe/);
  });
  it("escolhe a prévia pelo tipo e segura o que é grande demais", () => {
    const tipo = (nome: string, dados: Partial<ArquivoDoComputador> = {}) => regras.tipoDePrevia(item(nome, dados));
    assert.equal(tipo("a.PNG", { mime: "image/png" }), "imagem");
    assert.equal(tipo("logo.svg", { mime: "text/plain" }), "imagem");
    assert.equal(tipo("a.pdf"), "pdf");
    assert.equal(tipo("a.csv", { mime: "text/plain" }), "csv");
    assert.equal(tipo("a.html", { mime: "text/html" }), "pagina");
    assert.equal(tipo("a.py"), "texto");
    assert.equal(tipo("a.xlsx"), "documento");
    assert.equal(tipo("a.bin"), "nenhuma");
    assert.equal(tipo("a.log", { tamanho: 9e6 }), "grande");
  });
  it("lê CSV do Excel brasileiro, com aspas e quebra de linha dentro", () => {
    const { linhas } = regras.lerCsv('\uFEFFNome;Valor\r\n"Bloco; ""grande""";1.200,50\r\n"duas\nlinhas";3\r\n\r\n');
    assert.deepEqual(linhas, [["Nome", "Valor"], ['Bloco; "grande"', "1.200,50"], ["duas\nlinhas", "3"]]);
  });
  it("CSV com vírgula, e corte na quantidade pedida", () => {
    assert.deepEqual(regras.lerCsv("a,b\n1,2").linhas, [["a", "b"], ["1", "2"]]);
    const longa = regras.lerCsv("a\n".repeat(50), 10);
    assert.equal(longa.linhas.length, 10);
    assert.equal(longa.cortada, true);
    assert.equal(regras.lerCsv("").linhas.length, 0);
  });
  it("sabe o que é número", () => {
    for (const n of ["1.284,00", "R$ 72,00", "-3", "18%"]) assert.ok(regras.ehNumero(n), n);
    for (const n of ["27/11", "Sul", "", "2027 com elástico"]) assert.equal(regras.ehNumero(n), false, n);
  });
  it("datas curtas", () => {
    const agora = new Date(2026, 11, 27, 15, 0);
    assert.match(regras.quando(new Date(2026, 11, 27, 9, 5).toISOString(), agora), /^hoje, 09:05$/);
    assert.match(regras.quando(new Date(2026, 11, 26, 23, 50).toISOString(), agora), /^ontem, /);
    assert.match(regras.quando(new Date(2025, 2, 3).toISOString(), agora), /2025/);
    assert.equal(regras.quando("isto não é data", agora), "");
  });
});

describe("conversa com o servidor", () => {
  beforeEach(() => {
    pedidos.length = 0;
    definirBase("esp_1");
    resposta = { status: 200, corpo: {} };
    useComputador.setState({ resumos: { bot_teo: resumo({ estado: "ativo" }) }, ponteiros: {} });
  });

  it("os endereços levam o espaço junto", async () => {
    assert.equal(apiComputador().enderecoDaTela("bot_teo"), "wss://exemplo.local/e/esp_1/ws/computador/bot_teo/tela");
    assert.equal(apiComputador().enderecoParaBaixar("bot_teo", "notas fiscais/a&b.pdf"), "/e/esp_1/api/bots/bot_teo/arquivos/baixar?caminho=notas%20fiscais%2Fa%26b.pdf");
    await apiComputador().criarPasta("bot_teo", "nova");
    assert.deepEqual(pedidos, [{ metodo: "POST", endereco: "/e/esp_1/api/bots/bot_teo/arquivos/pasta", corpo: { caminho: "nova" } }]);
  });
  it("assumir manda quem, e fica com o que o servidor respondeu", async () => {
    resposta.corpo = resumo({ estado: "ativo", controle: "voce", noControle: "c1" });
    await useComputador.getState().assumir("bot_teo");
    assert.equal((pedidos[0].corpo as { quem: string }).quem, "voce");
    assert.equal(useComputador.getState().resumos.bot_teo.noControle, "c1");
  });
  it("ligar que falha vira erro com a frase do servidor", async () => {
    resposta = { status: 409, corpo: { erro: "Três computadores já estão ligados." } };
    useComputador.setState({ resumos: { bot_teo: resumo() } });
    await useComputador.getState().ligar("bot_teo");
    const depois = useComputador.getState().resumos.bot_teo;
    assert.equal(depois.estado, "erro");
    assert.equal(faseDoComputador(depois, null), "vagas");
  });
  it("dois cliques no mesmo lugar são dois toques", () => {
    const clique = { tipo: "ponteiro", botId: "bot_teo", x: 0.5, y: 0.5, acao: "clicar" } as const;
    useComputador.getState().receberEvento(clique);
    useComputador.getState().receberEvento(clique);
    assert.equal(useComputador.getState().ponteiros.bot_teo.vez, 2);
  });
  it("lembra a largura só quando a pessoa solta a divisória", () => {
    useComputador.getState().mudarLarguraDaConversa(500, false);
    assert.equal(guardado.has("timobot.computador.conversa"), false);
    useComputador.getState().mudarLarguraDaConversa(500);
    assert.equal(guardado.get("timobot.computador.conversa"), "500");
  });
});
