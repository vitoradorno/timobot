import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ancora, buscar, dobrar, lerArtigo, lerBlocos, lerSecoes, ordenar, podeLer } from "../web/src/telas/ajuda/manual.ts";
import { enderecoDaAjuda, lerAjuda } from "../web/src/telas/ajuda/rota.ts";
import { lerRota } from "../web/src/estado/rota.ts";

const PASTA = fileURLToPath(new URL("../../docs/4-manual", import.meta.url));
const arquivos = fs.readdirSync(PASTA).filter((n) => n.endsWith(".md")).sort();
const fontes = arquivos.map((nome) => ({ nome, fonte: fs.readFileSync(path.join(PASTA, nome), "utf8") }));
const artigos = ordenar(fontes.map(({ nome, fonte }) => lerArtigo(nome, fonte)));
const porSlug = new Map(artigos.map((a) => [a.slug, a]));

const CABECALHO = (extra = "") => `---\ntitulo: Teste\nresumo: Um resumo.\ngrupo: Bots\nordem: 1\n${extra}---\n`;

test("todo artigo tem cabeçalho válido, endereço próprio e blocos fechados", () => {
  assert.ok(artigos.length >= 20);
  assert.equal(porSlug.size, artigos.length);
  for (const a of artigos) {
    assert.ok(a.titulo && a.resumo, a.slug);
    assert.doesNotThrow(() => lerBlocos(a.corpo), a.slug);
    assert.ok(a.secoes.length > 0, `${a.slug} sem seção`);
  }
});

test("cabeçalho torto reprova", () => {
  assert.throws(() => lerArtigo("x.md", "sem cabeçalho"));
  assert.throws(() => lerArtigo("x.md", CABECALHO().replace("Bots", "Outro")));
  assert.throws(() => lerArtigo("x.md", CABECALHO("papel: chefe\n")));
  assert.throws(() => lerBlocos(":::dica\nsem fim"));
  assert.throws(() => lerBlocos(":::experimente voar\nx\n:::"));
  assert.throws(() => lerBlocos(":::experimente escrever\nsem pedido\n:::"));
});

test("o manual cobre os assuntos pedidos", () => {
  const assuntos = [
    "primeiros-passos", "criar-bot", "timo", "conversar", "memoria", "rotinas", "paginas-e-documentos", "computador",
    "aplicativos", "telegram-e-whatsapp", "grupos", "para-voce-e-avisos", "time-e-papeis", "inteligencia",
    "licencas-e-cofre", "instalar", "dominio", "copia-e-atualizacao", "atalhos", "perguntas-comuns",
    "por-dentro-onde-ficam", "por-dentro-o-que-sai", "por-dentro-computador", "por-dentro-as-ias",
  ];
  for (const slug of assuntos) assert.ok(porSlug.has(slug), `falta ${slug}`);
});

test("os links de dentro do manual levam a um artigo e a uma seção que existem", () => {
  for (const a of artigos) {
    for (const [, alvo] of a.corpo.matchAll(/\]\((\/[^)\s]*)\)/g)) {
      const [caminho, secao] = alvo.split("#");
      const lugar = lerAjuda(caminho, "");
      assert.ok(lugar.aberta, `${a.slug}: ${alvo} não é um endereço da ajuda`);
      if (!lugar.artigo) continue;
      const destino = porSlug.get(lugar.artigo);
      assert.ok(destino, `${a.slug}: link quebrado ${alvo}`);
      if (secao) assert.ok(destino.secoes.some((s) => s.id === secao), `${a.slug}: seção que não existe em ${alvo}`);
    }
  }
});

test("as fotos citadas existem nos dois temas e são leves", () => {
  for (const a of artigos) {
    for (const [, nome] of a.corpo.matchAll(/!\[[^\]]+\]\(fotos\/([a-z0-9-]+)\)/g)) {
      for (const tema of ["claro", "escuro"]) {
        const achada = ["webp", "png"].map((e) => path.join(PASTA, "fotos", `${nome}-${tema}.${e}`)).find((f) => fs.existsSync(f));
        assert.ok(achada, `${a.slug}: falta ${nome}-${tema}`);
        assert.ok(fs.statSync(achada).size <= 150 * 1024, `${achada} passa de 150 KB`);
      }
    }
  }
});

test("o texto não usa travessão nem as palavras que ficaram de fora", () => {
  for (const { nome, fonte } of fontes) {
    assert.ok(!/[—–]/.test(fonte), `${nome}: travessão`);
    assert.ok(!/simplesmente|por favor|desculp/i.test(fonte), `${nome}: palavra proibida`);
  }
});

test("a ordem segue o grupo e depois o número", () => {
  assert.equal(artigos[0].slug, "primeiros-passos");
  assert.equal(artigos.at(-1)!.grupo, "Por dentro");
  const grupos = artigos.map((a) => a.grupo);
  assert.deepEqual(grupos, [...grupos].sort((a, b) => grupos.indexOf(a) - grupos.indexOf(b)));
});

test("artigo de quem administra não aparece para os outros", () => {
  const ninguem = { logado: false, cuidaDoEspaco: false, cuidaDaInstalacao: false };
  const membro = { ...ninguem, logado: true };
  const admin = { ...membro, cuidaDoEspaco: true };
  const dono = { ...membro, cuidaDaInstalacao: true };
  const lidos = (quem: typeof ninguem) => artigos.filter((a) => podeLer(a, quem)).map((a) => a.slug);
  assert.ok(!lidos(ninguem).includes("instalar"));
  assert.ok(!lidos(membro).includes("instalar"));
  assert.ok(!lidos(membro).includes("telegram-e-whatsapp"));
  assert.ok(lidos(admin).includes("telegram-e-whatsapp"));
  assert.ok(!lidos(admin).includes("instalar"));
  assert.equal(lidos(dono).length, artigos.length);
});

test("a procura ignora acento e maiúscula, marca o trecho e leva à seção", () => {
  assert.equal(dobrar("Instalação É").length, "Instalação É".length);
  const [primeiro] = buscar(artigos, "MEMORIA");
  assert.equal(primeiro.artigo.slug, "memoria");
  for (const achado of buscar(artigos, "memória")) {
    assert.ok(achado.trecho.length <= 160, achado.trecho);
    for (const [de, ate] of achado.marcas) assert.equal(dobrar(achado.trecho.slice(de, ate)), "memoria");
  }
  const ensinar = buscar(artigos, "ensinar tarefa").find((a) => a.artigo.slug === "computador");
  assert.equal(ensinar?.secao?.id, "ensinar-uma-tarefa");
  assert.ok(ensinar.marcas.length > 0);
  assert.deepEqual(buscar(artigos, "xyzzyq"), []);
  assert.deepEqual(buscar(artigos, "  "), []);
});

test("âncoras: sem acento, repetidas ganham número e código não vira seção", () => {
  assert.equal(ancora("O que é, e o que não é?"), "o-que-e-e-o-que-nao-e");
  const secoes = lerSecoes("## Limites\n```\n## não\n```\n### Limites\n");
  assert.deepEqual(
    secoes.map((s) => [s.nivel, s.id]),
    [[2, "limites"], [3, "limites-2"]],
  );
});

test("o endereço da ajuda vai e volta, e não muda a tela de baixo", () => {
  assert.deepEqual(lerAjuda("/ajuda/rotinas", "#limites"), { aberta: true, artigo: "rotinas", secao: "limites" });
  assert.deepEqual(lerAjuda("/e/1", ""), { aberta: false, artigo: null, secao: null });
  assert.equal(enderecoDaAjuda("rotinas", "limites"), "/ajuda/rotinas#limites");
  assert.equal(enderecoDaAjuda(null, "limites"), "/ajuda");
  assert.equal(lerRota("/ajuda/rotinas").tela, "raiz");
});
