// Adaptado de OpenMausBot (Apache-2.0): server/skill-folder.ts e electron/skill-folder-plan.mjs
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { apagarPasta } from "../apagar.ts";
import { zipSync } from "fflate";
import { gravarNoBot } from "../computador/arquivos.ts";
import { isSkillName, yamlFrontmatterValue, readSkillFrontmatter } from "./leitor.ts";
import { type Arquivos, MB, safeArchivePath } from "./zip.ts";

export function apelidoDe(nome: string) {
  return nome.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .slice(0, 64).replace(/^-|-$/g, "") || "skill";
}

export function validar(arquivos: Arquivos) {
  let total = 0;
  const nomes = new Map<string, string>();
  for (const [nome, dados] of arquivos) {
    const partes = nome.split("/");
    total += dados.length;
    if (!safeArchivePath(nome) || partes.length > 8 || partes.some(p => p.startsWith(".") || p === "__proto__" || Buffer.byteLength(p) > 255) ||
        arquivos.size > 200 || total > 16 * MB || dados.length > 2 * MB || /[\ufffd\u202a-\u202e]/u.test(nome) ||
        /(?:\.tmp|\.parcial|\.restaurando)$/i.test(nome) || /(^|\/)ia\/detectar-/.test(nome))
      throw Error("Confira os caminhos e tamanhos. Use até 200 arquivos, 2 MB por arquivo e 16 MB no total.");
    for (let i = 1; i <= partes.length; i++) {
      const trecho = partes.slice(0, i).join("/");
      const chave = trecho.normalize().toLowerCase();
      if ((nomes.has(chave) && nomes.get(chave) !== trecho) || (i < partes.length && arquivos.has(trecho)))
        throw Error("Há nomes de arquivos repetidos. Renomeie um deles.");
      nomes.set(chave, trecho);
    }
  }
}

export function marca(arquivos: Arquivos) {
  const hash = createHash("sha256");
  for (const nome of [...arquivos.keys()].sort()) {
    const dados = arquivos.get(nome)!;
    hash.update(JSON.stringify([nome, dados.length])).update(dados);
  }
  return hash.digest("hex");
}

export function empacotar(arquivos: Arquivos) {
  return zipSync(Object.fromEntries(arquivos), { level: 0 });
}

type Campos = { apelido: string; descricao: string; conteudo: string; soManual: boolean };
export function documento(h: Campos, anterior?: Buffer) {
  if (!isSkillName(h.apelido)) throw Error("Use até 64 letras minúsculas, números e hífens no apelido.");
  const original = anterior?.toString() ?? "";
  const lido = readSkillFrontmatter(original);
  if (lido && lido.fields.name === h.apelido && lido.fields.description === h.descricao &&
      lido.body.trim() === h.conteudo.trim() && /^(true|yes|1)$/i.test(lido.fields["disable-model-invocation"] ?? "") === h.soManual)
    return anterior!;
  const resto = lido ? original.split(/\r?\n---[ \t]*(?:\r?\n|$)/)[0].split(/\r?\n/).slice(1).join("\n")
    .replace(/^(?:name|description|disable-model-invocation)\s*:[^\n]*(?:\n[ \t][^\n]*)*/gim, "").trim() : "";
  return Buffer.from(["---", "name: " + h.apelido, "description: " + yamlFrontmatterValue(h.descricao || h.apelido),
    h.soManual ? "disable-model-invocation: true" : "", resto, "---", h.conteudo].filter(Boolean).join("\n") + "\n");
}

export class Pastas {
  private memoria = new Map<string, Arquivos>();
  constructor(readonly raiz: string) {}

  ler(id: string, esperada: string) {
    const arquivos: Arquivos = new Map();
    const visitar = (dir: string, prefixo: string) => {
      if (!fs.lstatSync(dir).isDirectory() || prefixo.split("/").length > 9) throw Error("Pasta inválida.");
      for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
        const alvo = path.join(dir, entrada.name);
        if (entrada.isDirectory()) visitar(alvo, prefixo + entrada.name + "/");
        else {
          if (!entrada.isFile() || arquivos.size >= 200) throw Error("Arquivo inválido.");
          const fd = fs.openSync(alvo, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
          try {
            const info = fs.fstatSync(fd);
            if (!info.isFile() || info.size > 2 * MB) throw Error("Arquivo inválido.");
            arquivos.set(prefixo + entrada.name, fs.readFileSync(fd));
          } finally { fs.closeSync(fd); }
        }
      }
    };
    try {
      if (this.raiz) visitar(path.join(this.raiz, "habilidades", id), "");
      else for (const [k,v] of this.memoria.get(id) ?? []) arquivos.set(k,v);
      validar(arquivos);
      if (marca(arquivos) !== esperada) throw Error();
    } catch { throw Error("Os arquivos desta skill mudaram ou sumiram. Restaure uma cópia de segurança."); }
    return arquivos;
  }

  trocar(id: string, arquivos: Arquivos | null, salvar: () => void) {
    if (!/^[\w-]+$/.test(id)) throw Error("Identificador inválido.");
    if (arquivos) validar(arquivos);
    if (!this.raiz) {
      salvar();
      if (arquivos) this.memoria.set(id, arquivos);
      else this.memoria.delete(id);
      return;
    }
    const base = path.join(this.raiz, "habilidades");
    fs.mkdirSync(base, { recursive: true, mode: 0o700 });
    if (!fs.lstatSync(base).isDirectory()) throw Error("Confira a pasta de skills.");
    const pasta = path.join(base, id);
    const nova = path.join(base, randomUUID() + ".tmp");
    const antiga = nova + ".tmp";
    try {
      for (const [nome, bytes] of arquivos ?? []) {
        const alvo = path.join(nova, nome);
        fs.mkdirSync(path.dirname(alvo), { recursive: true, mode: 0o700 });
        fs.writeFileSync(alvo, bytes, { flag: "wx", mode: 0o600 });
      }
      if (fs.existsSync(pasta)) fs.renameSync(pasta, antiga);
      try {
        if (arquivos) fs.renameSync(nova, pasta);
        salvar();
      } catch (e) {
        if (arquivos && fs.existsSync(pasta)) fs.renameSync(pasta, nova);
        if (fs.existsSync(antiga)) fs.renameSync(antiga, pasta);
        throw e;
      }
      apagarPasta(antiga);
    } finally { apagarPasta(nova); }
  }

  copiar(bot: string, apelido: string, arquivos: Arquivos) {
    if (!this.raiz || !isSkillName(apelido) || !/^[\w-]+$/.test(bot)) return;
    const pasta = path.join(this.raiz, "bots", bot);
    fs.mkdirSync(pasta, { recursive: true });
    if (!fs.lstatSync(pasta).isDirectory()) throw Error("Confira a pasta do bot.");
    for (const [nome, bytes] of arquivos) {
      if (nome !== "SKILL.md") gravarNoBot(pasta, ".skills/" + apelido + "/" + nome, bytes);
    }
  }
}
