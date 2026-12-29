import { readFile, writeFile } from "node:fs/promises";
import { register } from "tsx/esm/api";
register();
const raiz = new URL("../servidor/aplicativos/", import.meta.url);
const { Rede, SemAcesso, lerTexto, descobrirOAuth, CATALOGO_OFICIAL } = await import(new URL("../aplicativos.ts", raiz));
const { enderecos } = await import(new URL("catalogo/enderecos.ts", raiz));
const viaPonte = CATALOGO_OFICIAL.map(a => a.marca).filter(m => !Object.hasOwn(enderecos, m));
const arquivo = new URL("catalogo/conferido.json", raiz);
const marcas = process.argv.slice(2);
const fila = [...new Set(marcas.length ? marcas.map(m => viaPonte.includes(m) ? "make" : m) : Object.keys(enderecos))];
for (const marca of fila) if (!Object.hasOwn(enderecos, marca)) throw new Error("Marca desconhecida: " + marca);
const dados = marcas.length ? JSON.parse(await readFile(arquivo, "utf8")) : {};
const corpo = JSON.stringify({
  jsonrpc: "2.0", id: 1, method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Timobot", version: "1.1" } },
});

async function conferir(endereco) {
  const rede = new Rede(endereco);
  const resultado = { data: new Date().toISOString().slice(0, 10), endereco, status: 0, aberto: false, oauth: false, registro: false, pkce: null };
  let desafio = "";
  try {
    const res = await rede.abrir(endereco, {
      corpo, cabecalhos: { Accept: "application/json, text/event-stream", "Content-Type": "application/json" },
      sinal: AbortSignal.timeout(10000),
    });
    resultado.status = res.statusCode;
    desafio = res.headers["www-authenticate"] ?? "";
    if (res.statusCode === 200) {
      const texto = await lerTexto(res, 262144);
      resultado.aberto = /"protocolVersion"\s*:/.test(texto) && /"serverInfo"\s*:/.test(texto);
    } else res.destroy();
  } catch (erro) {
    if (erro instanceof SemAcesso) {
      desafio = erro.desafio;
      resultado.status = erro.status;
    } else if (!resultado.status) return resultado;
  }
  try {
    const meta = await descobrirOAuth(endereco, rede, { desafio, sinal: AbortSignal.timeout(12000) });
    resultado.oauth = true;
    resultado.registro = Boolean(meta.registrationEndpoint);
    resultado.pkce = meta.pkce ?? null;
  } catch (erro) {
    if (erro.message.includes("PKCE")) resultado.pkce = false;
  }
  return resultado;
}

async function trabalhador() {
  while (fila.length) {
    const marca = fila.shift();
    const r = dados[marca] = await conferir(enderecos[marca]);
    console.log(marca, r.status || "sem resposta", r.aberto ? "aberto" : "restrito", r.oauth ? "OAuth" : "-", r.registro ? "automático" : "-", "PKCE", r.pkce ?? "?");
  }
}
await Promise.all(Array.from({ length: 4 }, trabalhador));
for (const marca of viaPonte) {
  dados[marca] = { ...dados.make, ponte: "make" };
  if (!marcas.length || marcas.includes(marca)) console.log(marca, "via Make (só a ponte foi consultada)");
}
const linhas = Object.keys(dados).sort().map(k => "  " + JSON.stringify(k) + ": " + JSON.stringify(dados[k]));
await writeFile(arquivo, "{\n" + linhas.join(",\n") + "\n}\n");
