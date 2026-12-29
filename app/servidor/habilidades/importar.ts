// Adaptado de OpenMausBot (Apache-2.0): server/workspace-skills-archive.ts e server/skill-fetch.ts
export const objeto = (v: unknown): v is Record<string,unknown> => !!v && typeof v === "object" && !Array.isArray(v);
import { abrirZip, MB, type Arquivos } from "./zip.ts";
import { validar, marca, apelidoDe } from "./pasta.ts";
import { isTruthyFrontmatterFlag, readSkillFrontmatter, SKILL_FILE_MAX_BYTES } from "./leitor.ts";
import { conferir } from "./seguranca.ts";

export function separar(arquivos: Arquivos, base?: string, alternativa = "Minha skill") {
  const pastas = [...arquivos.keys()].filter(c => /(^|\/)SKILL\.md$/i.test(c)).map(c => c.slice(0,-8)).sort((a,b) => b.length-a.length);
  if (!pastas.length) throw Error("Não encontrei SKILL.md. Escolha outra pasta ou envie um arquivo .md.");
  if (pastas.length > 200) throw Error("Há muitas skills. Cole o endereço de uma pasta menor.");
  const grupos = new Map<string, Arquivos>();
  for (const [nome,bytes] of arquivos) {
    const pasta = pastas.find(p => nome.startsWith(p));
    if (pasta === undefined) continue;
    const grupo = grupos.get(pasta) ?? new Map<string, Buffer>();
    const caminho = nome.slice(pasta.length);
    grupo.set(caminho.toLowerCase() === "skill.md" ? "SKILL.md" : caminho,bytes);
    grupos.set(pasta, grupo);
  }
  return [...grupos].map(([pasta, arquivos]) => {
    validar(arquivos);
    if ([...arquivos.values()].some(b => b.subarray(0,42).toString().startsWith("version https://git-lfs.github.com/spec/")))
      throw Error("Um arquivo está guardado fora do repositório. Envie a pasta completa em um .zip.");
    const md = arquivos.get("SKILL.md")!;
    if (md.length > SKILL_FILE_MAX_BYTES || md.includes(0)) throw Error("Use um SKILL.md de texto com até 256 KB.");
    const bruto = new TextDecoder("utf8",{ fatal: true }).decode(md);
    const lido = readSkillFrontmatter(bruto);
    if (/^---\r?\n/.test(bruto) && !lido) throw Error("Feche o cabeçalho com uma linha de três hífens.");
    const conteudo = (lido?.body ?? bruto).trim();
    if (!conteudo) throw Error("Faltou o passo a passo. Confira o arquivo.");
    const titulo = /^#\s+(.+)$/m.exec(conteudo)?.[1]?.trim();
    const nome = (titulo || lido?.fields.name || alternativa).slice(0,120);
    const descricao = (lido?.fields.description || conteudo.split("\n").find(l => l.trim() && !l.startsWith("#")) || nome).trim().slice(0,1024);
    const apelido = apelidoDe(lido?.fields.name || nome);
    const soManual = isTruthyFrontmatterFlag(lido?.fields["disable-model-invocation"]);
    const fonte = base ? base + (pasta ? "/" + pasta.slice(0,-1).split("/").map(encodeURIComponent).join("/") : "") : null;
    return { nome, apelido, descricao, conteudo, soManual, fonte, versao: marca(arquivos), arquivos, ...conferir(arquivos) };
  });
}
export type Candidata = ReturnType<typeof separar>[number];

export function enviado(nome: string, dados: Buffer) {
  if (/\.md$/i.test(nome)) return separar(new Map([["SKILL.md",dados]]), undefined, nome.slice(0,-3));
  if (!/\.(zip|skill)$/i.test(nome)) throw Error("Escolha um arquivo .md, .zip ou .skill.");
  return separar(abrirZip(dados));
}

export async function baixar(url: string, limite: number, ms: number) {
  const { Rede } = await import("../aplicativos.ts");
  const res = await new Rede(url).abrir(url, { sinal: AbortSignal.timeout(ms), semRedirecionar: true,
    cabecalhos: { "User-Agent": "Timobot" } }).catch(() => { throw Error("O site não respondeu. Confira a conexão e tente de novo."); });
  try {
    if ([403,429].includes(res.statusCode!)) throw Error("O GitHub limitou as consultas. Tente de novo mais tarde.");
    if ([401,404].includes(res.statusCode!)) throw Error("Não encontrei esse repositório ou ele é privado. Confira o endereço ou envie o arquivo.");
    if (res.statusCode !== 200) throw Error("O site não respondeu como esperado. Tente de novo.");
    let total = 0;
    const partes: Buffer[] = [];
    for await (const parte of res) {
      total += parte.length;
      if (total > limite) throw Error("O pacote é grande demais. Envie só a skill em um arquivo .zip.");
      partes.push(parte);
    }
    return Buffer.concat(partes);
  } finally { res.destroy(); }
}

const repo = /^[\w-]+\/[\w.-]+$/;
export async function github(texto: string, obter = baixar) {
  const erro = Error("Cole um endereço público do GitHub ou escreva dono/repositório.");
  const entrada = texto.trim();
  const url = URL.parse(repo.test(entrada) ? "https://github.com/" + entrada : entrada);
  if (!url || url.origin !== "https://github.com" || url.username || url.password) throw erro;
  const [dono, projeto, modo, ref, ...partes] = url.pathname.slice(1).replace(/\/$/,"").split("/").map(decodeURIComponent);
  if (!dono || !projeto) throw erro;
  const origem = dono + "/" + (projeto ?? "").replace(/\.git$/,"");
  if (!repo.test(origem) || origem.includes("..") || (modo && (!["blob","tree"].includes(modo) || !ref)) ||
      (ref && !/^[\w.-]+$/.test(ref)) || partes.some(p => !p || p === ".." || p.includes("/"))) throw erro;
  if (modo === "blob" && partes.pop()?.toLowerCase() !== "skill.md") throw erro;
  const ramo = ref || "HEAD";
  const zip = await obter("https://codeload.github.com/" + origem + "/zip/" + ramo, 64 * MB, 120_000);
  const arquivos = abrirZip(zip,true,partes.join("/"));
  const candidatas = separar(arquivos,"https://github.com/" + origem + "/tree/" + ramo);
  const exata = candidatas.find(c => c.fonte === "https://github.com/" + origem + "/tree/" + ramo +
    partes.map(p => "/" + encodeURIComponent(p)).join(""));
  return modo && exata ? [exata] : candidatas;
}

// Adaptado de Rakazo (Apache-2.0): apps/api/src/integrations/skill-directory.ts
export async function catalogo(q: string, obter = baixar) {
  if (q.trim().length < 2 || q.length > 100) throw Error("Escreva de 2 a 100 letras para procurar.");
  const dados: unknown = JSON.parse((await obter("https://skills.sh/api/search?q=" + encodeURIComponent(q) + "&limit=30",512 * 1024,5000)).toString());
  if (!objeto(dados) || !Array.isArray(dados.skills)) throw Error("O catálogo está indisponível. Tente de novo.");
  const unicos = new Map<string,string>();
  for (const item of dados.skills) {
    if (objeto(item) && typeof item.source === "string" && repo.test(item.source) && !item.source.includes("..") && typeof item.name === "string")
      unicos.set(item.source.toLowerCase(),item.name.slice(0,120));
  }
  return [...unicos].slice(0,15).map(([endereco,nome]) => ({ endereco,nome }));
}
