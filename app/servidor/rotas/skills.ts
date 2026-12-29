import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { type AmbienteDoEspaco, pessoaDe, temPapel } from "./ambiente.ts";
import type { DependenciasRotas } from "./comum.ts";
import { catalogo, enviado, github, type Candidata } from "../habilidades/importar.ts";
import { empacotar } from "../habilidades/pasta.ts";
import { MB } from "../habilidades/zip.ts";
import { objeto } from "../habilidades/importar.ts";
import { conferir } from "../habilidades/seguranca.ts";

function texto(v: unknown, limite: number) {
  if (typeof v !== "string" || !v.trim() || v.length > limite || v.includes("\0"))
    throw Error(`Preencha os campos. Use até ${limite} caracteres neste campo.`);
  return v.trim();
}

function opcoes(d: Record<string,unknown>) {
  if ([d.todos,d.soManual].some(v => v !== undefined && typeof v !== "boolean")) throw Error("Confira as opções da skill.");
  return { ...(typeof d.todos === "boolean" && { todos: d.todos }), ...(typeof d.soManual === "boolean" && { soManual: d.soManual }) };
}

function prontas() {
  const pasta = new URL("../habilidades/prontas/",import.meta.url);
  return fs.readdirSync(pasta).filter(p => /^[a-z0-9-]+$/.test(p)).map(p =>
    enviado(p + ".md",fs.readFileSync(new URL(p + "/SKILL.md",pasta)))[0]);
}

interface Previa {
  lista: Candidata[];
  pessoa?: string;
  id?: string;
  antes?: string | null;
  bytes: number;
}

export function registrarSkills(api: Hono<AmbienteDoEspaco>, deps: DependenciasRotas) {
  const repo = deps.repoConhecimento;
  const skills = repo.skills;
  const previas = new Map<string,Previa>();
  const avisar = () => deps.barramento.emitir({ tipo: "skills" });
  const conflito = { erro: "Alguém alterou esta skill. Copie suas mudanças e reabra a versão atual." };
  const app = new Hono<AmbienteDoEspaco>();
  app.onError((e,c) => c.json({ erro: e instanceof SyntaxError || "code" in e ? "Não consegui abrir a skill. Confira os dados e tente de novo." : e.message },400));
  app.use("*",bodyLimit({ maxSize: 17 * MB, onError: c => c.json({ erro: "Envie um pacote de até 16 MB." },413) }));
  const bots = (v: unknown) => {
    if (v === undefined) return undefined;
    if (!Array.isArray(v) || !v.every(b => typeof b === "string" && deps.repoBots.buscar(b))) throw Error("Confira os bots selecionados.");
    return v as string[];
  };
  api.get("/bots/:id/skills",c => deps.repoBots.buscar(c.req.param("id")) ? c.json(skills.doBot(c.req.param("id"))) :
    c.json({ erro: "Bot não encontrado." },404));
  app.get("/", c => c.json(skills.listar()));
  app.get("/prontas", c => c.json(prontas().map(({ nome,apelido,descricao }) => ({ nome,apelido,descricao }))));
  app.post("/prontas/:apelido", c => {
    const h = prontas().find(p => p.apelido === c.req.param("apelido"));
    if (!h) return c.json({ erro: "Escolha outra skill." },404);
    const nova = skills.criar({ nome: h.nome, descricao: h.descricao, conteudo: h.conteudo, apelido: h.apelido, todos: true },h.arquivos);
    avisar();
    return c.json(nova,201);
  });
  app.get("/catalogo", async c => c.json(await catalogo(c.req.query("q") ?? "")));
  app.post("/importar", async c => {
    let lista: Candidata[];
    let id: string | undefined;
    let antes: string | null | undefined;
    if (c.req.header("content-type")?.startsWith("multipart/form-data")) {
      const arquivo = (await c.req.formData()).get("arquivo");
      if (!(arquivo instanceof File)) throw Error("Escolha um arquivo.");
      lista = enviado(arquivo.name,Buffer.from(await arquivo.arrayBuffer()));
    } else if (c.req.query("nome")) {
      lista = enviado(c.req.query("nome")!,Buffer.from(await c.req.arrayBuffer()));
    } else {
      const d: unknown = await c.req.json();
      if (!objeto(d)) throw Error("Confira o endereço.");
      id = typeof d.id === "string" ? d.id : undefined;
      const atual = id ? skills.abrir(id) : undefined;
      antes = atual?.atualizadaEm;
      lista = await github(texto(atual ? atual.fonte : d.endereco,2048));
      if (atual) {
        lista = lista.filter(h => h.fonte === atual.fonte);
        if (!lista.length) throw Error("A pasta mudou. Confira o endereço no GitHub.");
      }
    }
    const bytes = lista.reduce((n,h) => n + [...h.arquivos.values()].reduce((a,b) => a+b.length,0),0);
    while (previas.size >= 10 || [...previas.values()].reduce((n,p) => n+p.bytes,bytes) > 64 * MB) {
      if (!previas.size) throw Error("Escolha uma pasta menor.");
      previas.delete(previas.keys().next().value!);
    }
    const previa = randomUUID();
    previas.set(previa,{ lista,id,antes,bytes,pessoa: pessoaDe(c)?.sessaoId });
    setTimeout(() => previas.delete(previa), 15 * 60_000).unref();
    const antigos = id ? skills.pacote(id) : new Map<string,Buffer>();
    return c.json({ previa, admin: temPapel(c,"admin"), lista: lista.map(({ arquivos,...h },i) => ({
      ...h, id: i, arquivos: [...new Set([...arquivos.keys(),...antigos.keys()])].map(nome => {
        const dados = arquivos.get(nome);
        const antigo = antigos.get(nome);
        return { nome, tamanho: dados?.length, mudanca: !id ? "" : !dados ? "Removido" : !antigo ? "Novo" : antigo.equals(dados) ? "Igual" : "Alterado",
          texto: dados && !dados.includes(0) ? dados.toString() : undefined,
          antes: antigo && !antigo.includes(0) && !dados?.equals(antigo) ? antigo.toString() : undefined };
      }) })) });
  });
  app.post("/importar/confirmar", async c => {
    const d: unknown = await c.req.json();
    if (!objeto(d) || typeof d.previa !== "string") throw Error("Abra a prévia novamente.");
    const p = previas.get(d.previa);
    if (!p || p.pessoa !== pessoaDe(c)?.sessaoId) throw Error("A prévia venceu. Envie a skill de novo.");
    if (!Array.isArray(d.escolhidas) || !d.escolhidas.length) throw Error("Marque uma skill.");
    const lista = [...new Set(d.escolhidas)].map(i => {
      if (typeof i !== "number" || !p.lista[i]) throw Error("Confira as skills marcadas.");
      return p.lista[i];
    });
    if (lista.some(h => h.nivel === "perigosa") && (!temPapel(c,"admin") || d.confirmarRisco !== true))
      return c.json({ erro: "Quem administra o espaço precisa confirmar o risco." },403);
    if (lista.some(h => h.avisos.length) && d.aceitoOsAvisos !== true) return c.json({ erro: "Leia e confirme os avisos." },422);
    const atuais = skills.listar();
    if (p.id && atuais.find(h => h.id === p.id)?.atualizadaEm !== p.antes) return c.json(conflito,409);
    const nomes = new Set(atuais.map(h => h.apelido));
    const gravadas = lista.map(h => {
      const { nome,descricao,conteudo,soManual,versao,fonte,arquivos } = h;
      if (p.id) return skills.editar(p.id,{ nome,descricao,conteudo,versao },arquivos);
      let apelido = h.apelido;
      for (let i=2; nomes.has(apelido); i++) apelido = h.apelido.slice(0,55).replace(/-$/,"") + "-" + i;
      nomes.add(apelido);
      return skills.criar({ nome,descricao,conteudo,soManual,apelido,versao,fonte,origem:"importada",...opcoes(d),bots:bots(d.bots) },arquivos);
    });
    previas.delete(d.previa);
    avisar();
    return c.json(gravadas);
  });
  app.post("/",async c => {
    const d: unknown = await c.req.json();
    if (!objeto(d)) throw Error("Confira os campos da skill.");
    const h = skills.criar({ nome:texto(d.nome,120), descricao:texto(d.descricao,1024), conteudo:texto(d.conteudo,256*1024),
      ...opcoes(d),bots:bots(d.bots) });
    avisar();
    return c.json(h,201);
  });
  app.use("/:id/*",async (c,next) => {
    if (!skills.listar(c.req.param("id")).length) return c.json({ erro:"Skill não encontrada. Atualize a lista." },404);
    await next();
  });
  app.get("/:id",c => c.json(skills.abrir(c.req.param("id"))));
  app.patch("/:id",async c => {
    const id = c.req.param("id");
    const d: unknown = await c.req.json();
    if (!objeto(d)) throw Error("Confira os campos da skill.");
    const atual = skills.abrir(id);
    if ("antes" in d && d.antes !== atual.atualizadaEm) return c.json(conflito,409);
    const mudancas = { ...opcoes(d), ...(d.nome !== undefined && { nome:texto(d.nome,120) }),
      ...(d.apelido !== undefined && { apelido:texto(d.apelido,64) }), ...(d.descricao !== undefined && { descricao:texto(d.descricao,1024) }),
      ...(d.conteudo !== undefined && { conteudo:texto(d.conteudo,256*1024) }) };
    const h = skills.editar(id,mudancas);
    avisar();
    return c.json(h);
  });
  app.put("/:id/bots/:botId",async c => {
    const d: unknown = await c.req.json();
    const bot = c.req.param("botId");
    if (!objeto(d) || typeof d.ligada !== "boolean" || !deps.repoBots.buscar(bot)) throw Error("Confira o bot selecionado.");
    const h = skills.ligar(c.req.param("id"),bot,d.ligada);
    avisar();
    return c.json(h);
  });
  app.get("/:id/versoes",c => c.json(skills.historico(c.req.param("id"))));
  app.get("/:id/versoes/:n",c => c.json(skills.versao(c.req.param("id"),Number(c.req.param("n"))).dados));
  app.post("/:id/versoes/:n",async c => {
    const d: unknown = await c.req.json();
    const id = c.req.param("id");
    if (!objeto(d) || d.antes !== skills.abrir(id).atualizadaEm) return c.json(conflito,409);
    const v = skills.versao(id,Number(c.req.param("n")));
    if (conferir(v.arquivos).nivel === "perigosa" && !temPapel(c,"admin")) return c.json({ erro:"Peça a quem administra para restaurar esta versão." },403);
    const h = skills.editar(id,v.dados,v.arquivos);
    avisar();
    return c.json(h);
  });
  app.get("/:id/arquivo.zip",c => {
    const id = c.req.param("id");
    return new Response(new Uint8Array(empacotar(skills.pacote(id))),{ headers: { "Content-Type":"application/zip",
      "Content-Disposition":"attachment; filename=" + skills.listar(id)[0].apelido + ".zip" } });
  });
  app.get("/:id/apoio",c => {
    const nome = c.req.query("arquivo") ?? "";
    const bytes = skills.pacote(c.req.param("id")).get(nome);
    if (!bytes) throw Error("Arquivo não encontrado. Confira a lista.");
    if (c.req.query("ler")) return c.json({ texto: bytes.includes(0) ? "Baixe para conferir este arquivo." : bytes.toString() });
    return new Response(new Uint8Array(bytes),{ headers:{ "Content-Type":"application/octet-stream", "X-Content-Type-Options":"nosniff",
      "Content-Disposition":"attachment; filename*=UTF-8''" + encodeURIComponent(nome.split("/").at(-1)!) } });
  });
  app.delete("/:id",c => {
    repo.removerHabilidade(c.req.param("id"));
    avisar();
    return c.json({ ok:true });
  });
  api.route("/skills",app);
}
