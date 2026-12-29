import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { ajustarContexto } from "../servidor/motores/api/contexto.ts";
import { criarFerramentasLocais, lerPaginaWeb, resolverCaminhoSeguro } from "../servidor/motores/api/locais.ts";
import type { MensagemConversa } from "../servidor/motores/api/tipos.ts";

describe("MotorApi: corte de contexto, cerca de pasta e web_ler", () => {
  let baseTemp: string;
  let pastaBot: string;
  let pastaFora: string;
  let arquivoSecretoFora: string;

  before(() => {
    baseTemp = fs.mkdtempSync(path.join(os.tmpdir(), "timobot-api-seg-"));
    pastaBot = path.join(baseTemp, "bot");
    pastaFora = path.join(baseTemp, "fora");
    fs.mkdirSync(pastaBot, { recursive: true });
    fs.mkdirSync(pastaFora, { recursive: true });
    arquivoSecretoFora = path.join(pastaFora, "cofre.chave");
    fs.writeFileSync(arquivoSecretoFora, "SEGREDO_FORA_DA_CERCA", "utf8");
  });

  after(() => {
    fs.rmSync(baseTemp, { recursive: true, force: true });
  });

  it("corte de contexto encurta resultados velhos antes de remover falas e nunca separa chamada de resposta", () => {
    const mensagens: MensagemConversa[] = [
      { papel: "usuario", conteudo: [{ tipo: "texto", texto: "Fala muito antiga ".repeat(40) }] },
      { papel: "assistente", texto: "Vou ler um arquivo grande.", chamadas: [{ id: "c1", nome: "arquivo_ler", argumentos: { caminho: "a.txt" } }] },
      { papel: "ferramenta", chamadaId: "c1", nome: "arquivo_ler", conteudo: [{ tipo: "texto", texto: "CONTEUDO_ANTIGO ".repeat(220) }], erro: false },
      { papel: "assistente", texto: "Li o arquivo antigo.", chamadas: [] },
      { papel: "usuario", conteudo: [{ tipo: "texto", texto: "Agora leia o arquivo atual." }] },
      { papel: "assistente", texto: "Lendo agora.", chamadas: [{ id: "c2", nome: "arquivo_ler", argumentos: { caminho: "b.txt" } }] },
      { papel: "ferramenta", chamadaId: "c2", nome: "arquivo_ler", conteudo: [{ tipo: "texto", texto: "CONTEUDO_RECENTE_OK" }], erro: false },
    ];

    // Fase 1: limite moderado deve encurtar o resultado antigo `c1` preservando toda a conversa.
    const fase1 = ajustarContexto({
      sistema: "Instruções do bot.",
      mensagens,
      ferramentas: [],
      limiteTokens: 1_200,
    });
    assert.equal(fase1.cortado, true);
    assert.match(fase1.sistema, /Aviso de contexto/i);
    const resC1 = fase1.mensagens.find((m) => m.papel === "ferramenta" && m.chamadaId === "c1");
    assert.ok(resC1 && resC1.papel === "ferramenta");
    assert.match(resC1.conteudo[0].tipo === "texto" ? resC1.conteudo[0].texto : "", /encurtado/i);
    const resC2 = fase1.mensagens.find((m) => m.papel === "ferramenta" && m.chamadaId === "c2");
    assert.ok(resC2 && resC2.papel === "ferramenta");
    assert.equal(resC2.conteudo[0].tipo === "texto" ? resC2.conteudo[0].texto : "", "CONTEUDO_RECENTE_OK");

    // Fase 2: limite apertado remove falas mais antigas mantendo pares chamada+resposta íntegros.
    const fase2 = ajustarContexto({
      sistema: "Instruções do bot.",
      mensagens,
      ferramentas: [],
      limiteTokens: 600,
    });
    assert.equal(fase2.cortado, true);

    // Verifica integridade: toda resposta de ferramenta tem sua chamada correspondente imediatamente antes.
    const idsDeclarados = new Set<string>();
    for (const msg of fase2.mensagens) {
      if (msg.papel === "assistente") {
        for (const ch of msg.chamadas) idsDeclarados.add(ch.id);
      } else if (msg.papel === "ferramenta") {
        assert.ok(idsDeclarados.has(msg.chamadaId), `resposta ${msg.chamadaId} não pode ficar sem chamada`);
      }
    }
    assert.ok(fase2.mensagens.some((m) => m.papel === "ferramenta" && m.chamadaId === "c2"));
  });

  it("ferramentas locais operam dentro da pasta e bloqueiam .., caminho absoluto e atalhos", async () => {
    const locais = criarFerramentasLocais(pastaBot);
    const sinal = new AbortController().signal;

    // Operações legítimas dentro da pasta.
    const esc = await locais.chamar("arquivo_escrever", { caminho: "notas/diario.txt", conteudo: "linha 1\nlinha 2\nlinha 3" }, sinal);
    assert.equal(esc.erro, false);

    const ler = await locais.chamar("arquivo_ler", { caminho: "notas/diario.txt" }, sinal);
    assert.equal(ler.erro, false);
    assert.match(ler.conteudo[0].type === "text" ? ler.conteudo[0].text : "", /2: linha 2/);

    const trocar = await locais.chamar("arquivo_trocar_trecho", { caminho: "notas/diario.txt", antigo: "linha 2", novo: "linha dois" }, sinal);
    assert.equal(trocar.erro, false);
    assert.match(fs.readFileSync(path.join(pastaBot, "notas/diario.txt"), "utf8"), /linha dois/);

    const listar = await locais.chamar("arquivo_listar", { recursivo: true }, sinal);
    assert.equal(listar.erro, false);
    assert.match(listar.conteudo[0].type === "text" ? listar.conteudo[0].text : "", /notas\/diario\.txt/);

    // Atalhos maliciosos apontando para fora da pasta do bot.
    const linkArquivo = path.join(pastaBot, "atalho-cofre.txt");
    const linkPasta = path.join(pastaBot, "atalho-fora");
    const linkQuebrado = path.join(pastaBot, "atalho-quebrado.txt");
    fs.symlinkSync(arquivoSecretoFora, linkArquivo);
    fs.symlinkSync(pastaFora, linkPasta);
    fs.symlinkSync(path.join(pastaFora, "nao-existe-ainda.txt"), linkQuebrado);

    // 1. Tentativa por `..`
    const resPontoPonto = await locais.chamar("arquivo_ler", { caminho: "../fora/cofre.chave" }, sinal);
    assert.equal(resPontoPonto.erro, true);
    assert.throws(() => resolverCaminhoSeguro(pastaBot, "../fora/novo.txt"));

    // 2. Tentativa por caminho absoluto fora da pasta
    const resAbsoluto = await locais.chamar("arquivo_ler", { caminho: arquivoSecretoFora }, sinal);
    assert.equal(resAbsoluto.erro, true);
    const escAbsoluto = await locais.chamar("arquivo_escrever", { caminho: path.join(pastaFora, "invadir.txt"), conteudo: "x" }, sinal);
    assert.equal(escAbsoluto.erro, true);
    assert.equal(fs.existsSync(path.join(pastaFora, "invadir.txt")), false);

    // 3. Tentativa por symlink para arquivo fora da pasta
    const resLinkArq = await locais.chamar("arquivo_ler", { caminho: "atalho-cofre.txt" }, sinal);
    assert.equal(resLinkArq.erro, true);
    const escLinkArq = await locais.chamar("arquivo_escrever", { caminho: "atalho-cofre.txt", conteudo: "sobrescrito" }, sinal);
    assert.equal(escLinkArq.erro, true);
    assert.equal(fs.readFileSync(arquivoSecretoFora, "utf8"), "SEGREDO_FORA_DA_CERCA");

    // 4. Tentativa por symlink para diretório fora da pasta
    const resLinkDir = await locais.chamar("arquivo_ler", { caminho: "atalho-fora/cofre.chave" }, sinal);
    assert.equal(resLinkDir.erro, true);
    const escLinkDir = await locais.chamar("arquivo_escrever", { caminho: "atalho-fora/pwn.txt", conteudo: "x" }, sinal);
    assert.equal(escLinkDir.erro, true);
    assert.equal(fs.existsSync(path.join(pastaFora, "pwn.txt")), false);

    // 5. Tentativa de escrever em symlink quebrado apontando para fora da pasta
    const escLinkQuebrado = await locais.chamar("arquivo_escrever", { caminho: "atalho-quebrado.txt", conteudo: "x" }, sinal);
    assert.equal(escLinkQuebrado.erro, true);
    assert.equal(fs.existsSync(path.join(pastaFora, "nao-existe-ainda.txt")), false);

    // 6. Listagem não expõe symlinks apontando para fora
    const listaComLinks = await locais.chamar("arquivo_listar", { recursivo: true }, sinal);
    const textoLista = listaComLinks.conteudo[0].type === "text" ? listaComLinks.conteudo[0].text : "";
    assert.equal(textoLista.includes("atalho-cofre.txt"), false);
    assert.equal(textoLista.includes("atalho-fora"), false);
  });

  it("web_ler recusa endereço interno direto, por DNS privado e por redirecionamento, e limpa HTML público", async () => {
    let internoAtingido = false;
    const srvInterno = http.createServer((_req, res) => {
      internoAtingido = true;
      res.writeHead(200, { "content-type": "text/plain" }).end("DADOS_INTERNOS");
    });
    await new Promise<void>((resolve) => srvInterno.listen(0, "127.0.0.1", () => resolve()));
    const portaInterna = (srvInterno.address() as { port: number }).port;

    const srvPublicoSimulado = http.createServer((req, res) => {
      if (req.url === "/redir-interno") {
        res.writeHead(302, { location: `http://127.0.0.1:${portaInterna}/segredo` }).end();
        return;
      }
      if (req.url === "/redir-metadata") {
        res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" }).end();
        return;
      }
      if (req.url === "/pagina") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(
          `<!doctype html><html><head><title>Notícia &amp; Teste</title><style>body{color:red}</style></head>` +
            `<body><script>alert("nao")</script><h1>Manchete</h1><p>Texto limpo em português.</p></body></html>`,
        );
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => srvPublicoSimulado.listen(0, "127.0.0.1", () => resolve()));
    const portaPublica = (srvPublicoSimulado.address() as { port: number }).port;

    const sinal = new AbortController().signal;

    try {
      // 1. Endereços internos diretos bloqueados.
      for (const proibido of [
        `http://127.0.0.1:${portaInterna}/`,
        `http://localhost:${portaInterna}/`,
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/painel",
        "http://[::1]/",
        "file:///etc/passwd",
      ]) {
        await assert.rejects(() => lerPaginaWeb(proibido, sinal), /bloqueado/i, `deveria bloquear ${proibido}`);
      }

      // 2. Domínio cujo DNS resolve para IP privado bloqueado.
      await assert.rejects(
        () =>
          lerPaginaWeb("http://interno.exemplo.com/segredo", sinal, {
            resolverDns: async () => ["192.168.1.50"],
          }),
        /bloqueado/i,
      );

      // 3. Redirecionamento de destino liberado para endereço interno bloqueado.
      const opcoesTeste = { webLiberados: [`127.0.0.1:${portaPublica}`] };
      await assert.rejects(
        () => lerPaginaWeb(`http://127.0.0.1:${portaPublica}/redir-interno`, sinal, opcoesTeste),
        /bloqueado/i,
      );
      await assert.rejects(
        () => lerPaginaWeb(`http://127.0.0.1:${portaPublica}/redir-metadata`, sinal, opcoesTeste),
        /bloqueado/i,
      );
      assert.equal(internoAtingido, false, "o servidor interno nunca pode ser tocado");

      // 4. Página HTML legítima é limpa de scripts/styles/tags.
      const texto = await lerPaginaWeb(`http://127.0.0.1:${portaPublica}/pagina`, sinal, opcoesTeste);
      assert.match(texto, /Notícia & Teste/);
      assert.match(texto, /Manchete/);
      assert.match(texto, /Texto limpo em português\./);
      assert.equal(texto.includes("alert"), false);
      assert.equal(texto.includes("color:red"), false);
    } finally {
      await new Promise<void>((resolve) => srvInterno.close(() => resolve()));
      await new Promise<void>((resolve) => srvPublicoSimulado.close(() => resolve()));
    }
  });
});
