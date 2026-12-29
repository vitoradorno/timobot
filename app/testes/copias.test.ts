import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, describe, it, mock } from "node:test";
import type { CopiaGuardada } from "../compartilhado/instalacao.ts";
import { gravarCopia, lerCopia } from "../servidor/central/arquivo-de-copia.ts";
import { abrirBancoCentral } from "../servidor/central/banco.ts";
import {
  AgendaDeCopias, caminhoDaCopia, criarCopia, escolherQuemFica, estaNaHora, horaMaisQuieta, listarCopias, pastaDasCopias, restaurarCopia,
  retomarRestauracao,
} from "../servidor/central/copias.ts";
import { pastaTemporaria } from "./apoio/instalar.ts";
import { subirServidor } from "./apoio/servidor.ts";
import { conferirPermissao, noWindows } from "./apoio/programa.ts";

/** No Windows, o do sistema: o que vem com o Git lê "C:" como nome de outra máquina. */
const tar = noWindows ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";

const pastas: string[] = [];
const nova = (nome: string) => {
  const p = pastaTemporaria(nome);
  pastas.push(p);
  return p;
};
after(() => pastas.forEach((p) => fs.rmSync(p, { recursive: true, force: true })));

const escrever = (raiz: string, relativo: string, conteudo: string) => {
  fs.mkdirSync(path.dirname(path.join(raiz, relativo)), { recursive: true });
  fs.writeFileSync(path.join(raiz, relativo), conteudo);
};

/** Uma pasta de dados pequena, com um banco de cada tipo e tudo que entra e não entra. */
function dadosDeExemplo(marca = "original"): string {
  const raiz = path.join(nova("dados"), ".timobot");
  fs.mkdirSync(raiz, { recursive: true });
  for (const banco of ["central.db", "timobot.db", "espacos/e_000000000001/timobot.db"]) {
    fs.mkdirSync(path.dirname(path.join(raiz, banco)), { recursive: true });
    const db = new DatabaseSync(path.join(raiz, banco));
    db.exec("PRAGMA journal_mode = WAL; CREATE TABLE notas (texto TEXT)");
    db.prepare("INSERT INTO notas VALUES (?)").run(marca);
    db.close();
  }
  escrever(raiz, "cofre.chave", "k".repeat(32));
  escrever(raiz, "bots/b_1/memória de Ângela & João (rascunho final) v3 " + "x".repeat(90) + ".md", marca);
  escrever(raiz, "biblioteca/i_1/index.html", `<p>${marca}</p>`);
  escrever(raiz, "anexos/a_1.bin", "0".repeat(70_000));
  escrever(raiz, "bots/b_1/computadores/planilha.csv", "pasta do bot com este nome vai");
  escrever(raiz, "computadores/perfil/Cookies", "segredo de navegador");
  escrever(raiz, "espacos/e_000000000001/computadores/perfil/Cookies", "outro");
  escrever(raiz, "previas/abc.json", "{}");
  escrever(raiz, "espacos/.apagados/e_2-2026-01-01/x", "apagado");
  fs.symlinkSync("/etc/hostname", path.join(raiz, "bots/b_1/atalho"));
  return raiz;
}

const notaEm = (banco: string) => {
  const db = new DatabaseSync(banco, { readOnly: true });
  try {
    return (db.prepare("SELECT texto FROM notas LIMIT 1").get() as { texto: string }).texto;
  } finally {
    db.close();
  }
};

describe("cópia de segurança", () => {
  it("leva os dados, deixa perfis e prévias, e o arquivo é secreto", async () => {
    const raiz = dadosDeExemplo();
    const copia = await criarCopia(raiz, { motivo: "manual", versao: "1.0.0" });
    const caminho = caminhoDaCopia(raiz, copia.arquivo)!;
    conferirPermissao(caminho, 0o600);
    conferirPermissao(pastaDasCopias(raiz), 0o700);
    const { arquivos } = await lerCopia(caminho);
    const nomes = Object.keys(arquivos);
    for (const esperado of ["central.db", "timobot.db", "espacos/e_000000000001/timobot.db", "cofre.chave", "biblioteca/i_1/index.html", "anexos/a_1.bin", "bots/b_1/computadores/planilha.csv"]) {
      assert.ok(nomes.includes(esperado), esperado);
    }
    assert.ok(nomes.some((n) => n.includes("Ângela & João")), "nome longo com acento");
    assert.deepEqual(nomes.filter((n) => /Cookies|previas|apagados|atalho|-wal|-shm|^computadores/.test(n)), []);
  });

  it("o .tar.gz abre com o tar da máquina", async () => {
    const raiz = dadosDeExemplo();
    const copia = await criarCopia(raiz, { motivo: "manual", versao: "1.0.0" });
    const fora = nova("tar");
    const { execFileSync } = await import("node:child_process");
    execFileSync(tar, ["-xzf", caminhoDaCopia(raiz, copia.arquivo)!, "-C", fora]);
    assert.equal(notaEm(path.join(fora, "timobot.db")), "original");
  });

  it("restaura, guarda o que havia ao lado e mantém os perfis de navegador", async () => {
    const raiz = dadosDeExemplo();
    const copia = await criarCopia(raiz, { motivo: "manual", versao: "1.0.0" });
    escrever(raiz, "biblioteca/i_1/index.html", "<p>mudou depois</p>");
    escrever(raiz, "biblioteca/i_2/index.html", "criado depois");
    const { guardadoEm } = await restaurarCopia(raiz, caminhoDaCopia(raiz, copia.arquivo)!);
    pastas.push(guardadoEm);
    assert.equal(fs.readFileSync(path.join(raiz, "biblioteca/i_1/index.html"), "utf8"), "<p>original</p>");
    assert.equal(fs.existsSync(path.join(raiz, "biblioteca/i_2")), false);
    assert.equal(fs.readFileSync(path.join(guardadoEm, "biblioteca/i_2/index.html"), "utf8"), "criado depois");
    assert.equal(fs.readFileSync(path.join(raiz, "computadores/perfil/Cookies"), "utf8"), "segredo de navegador");
    assert.equal(fs.readFileSync(path.join(raiz, "espacos/e_000000000001/computadores/perfil/Cookies"), "utf8"), "outro");
    assert.equal(listarCopias(raiz).length, 1, "a lista de cópias continua lá");
  });

  it("cópia cortada no meio ou alterada não toca em nada", async () => {
    const raiz = dadosDeExemplo();
    const copia = await criarCopia(raiz, { motivo: "manual", versao: "1.0.0" });
    const inteira = fs.readFileSync(caminhoDaCopia(raiz, copia.arquivo)!);
    escrever(raiz, "biblioteca/i_1/index.html", "de agora");
    const antes = fs.readdirSync(raiz).sort();
    const ruins = { cortada: inteira.subarray(0, Math.floor(inteira.length / 2)), semFim: inteira.subarray(0, inteira.length - 5), alterada: Buffer.from(inteira) };
    ruins.alterada[Math.floor(inteira.length / 2)] ^= 0xff;
    for (const [nome, bytes] of Object.entries(ruins)) {
      const arquivo = path.join(nova("ruim"), `${nome}.tar.gz`);
      fs.writeFileSync(arquivo, bytes);
      await assert.rejects(restaurarCopia(raiz, arquivo), /cortada|estragada|incompleta/, nome);
      assert.deepEqual(fs.readdirSync(raiz).sort(), antes, nome);
      assert.equal(fs.readFileSync(path.join(raiz, "biblioteca/i_1/index.html"), "utf8"), "de agora");
    }
  });

  it("caminho que sai da pasta é recusado", async () => {
    const origem = path.join(nova("mau"), "x");
    fs.writeFileSync(origem, "x");
    const arquivo = path.join(path.dirname(origem), "mau.tar.gz");
    await gravarCopia(arquivo, [{ nome: "../fora.txt", origem }], { versao: "1", criadaEm: new Date().toISOString(), motivo: "manual", bancos: {} });
    await assert.rejects(lerCopia(arquivo, { destino: nova("destino") }), /não é aceito/);
  });

  it("com senha: sem ela ou com outra não abre, e nada fica legível", async () => {
    const raiz = dadosDeExemplo("frase que só existe nos dados");
    const copia = await criarCopia(raiz, { motivo: "manual", versao: "1.0.0", senha: "pão de queijo às cinco" });
    assert.equal(copia.comSenha, true);
    const caminho = caminhoDaCopia(raiz, copia.arquivo)!;
    assert.equal(fs.readFileSync(caminho).includes("frase que só existe"), false);
    await assert.rejects(restaurarCopia(raiz, caminho), /tem senha/);
    await assert.rejects(restaurarCopia(raiz, caminho, { senha: "errada" }), /senha não confere/);
    const { guardadoEm } = await restaurarCopia(raiz, caminho, { senha: "pão de queijo às cinco" });
    pastas.push(guardadoEm);
    assert.equal(notaEm(path.join(raiz, "central.db")), "frase que só existe nos dados");
  });

  it("se a conferência depois de restaurar falha, os dados de antes voltam sozinhos", async () => {
    const raiz = dadosDeExemplo("da cópia");
    const copia = await criarCopia(raiz, { motivo: "manual", versao: "1.0.0" });
    escrever(raiz, "biblioteca/i_1/index.html", "o de agora");
    const db = new DatabaseSync(path.join(raiz, "central.db"));
    db.exec("UPDATE notas SET texto = 'o de agora'");
    db.close();
    const antes = fs.readdirSync(raiz).sort();
    await assert.rejects(
      restaurarCopia(raiz, caminhoDaCopia(raiz, copia.arquivo)!, {
        conferirDepois: async () => {
          // O app chega a ligar e escrever antes de a conferência reprovar.
          escrever(raiz, "bots/b_novo/nota", "escrito durante a conferência");
          throw new Error("não ligou");
        },
      }),
      /não ligou/,
    );
    // Lido antes de abrir o banco: abrir cria os arquivos de apoio do SQLite.
    assert.deepEqual(fs.readdirSync(raiz).sort(), antes);
    assert.equal(notaEm(path.join(raiz, "central.db")), "o de agora");
    assert.equal(fs.readFileSync(path.join(raiz, "biblioteca/i_1/index.html"), "utf8"), "o de agora");
    assert.equal(fs.existsSync(path.join(raiz, "bots/b_novo")), false);
    assert.deepEqual(fs.readdirSync(path.dirname(raiz)).filter((n) => n.includes("antes-de-restaurar")), []);
  });

  it("sai inteira com o app escrevendo ao mesmo tempo", async () => {
    const raiz = path.join(nova("vivo"), ".timobot");
    const srv = await subirServidor({ pastaDados: raiz });
    let arquivo: string;
    let enviadas = 0;
    // Só o que o servidor já confirmou tem obrigação de estar na cópia.
    let gravadas = 0;
    let parar = false;
    try {
      const estado = (await (await srv.fetch(`${srv.url}/api/estado`)).json()) as { bots: Array<{ id: string }> };
      const conversa = `${srv.url}/api/conversas/${estado.bots[0].id}/mensagens`;
      const escrevendo = (async () => {
        while (!parar) {
          await srv.fetch(conversa, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texto: `mensagem ${++enviadas} ${"ç".repeat(2000)}` }) });
          gravadas++;
        }
      })();
      while (gravadas < 5) await new Promise((r) => setTimeout(r, 20));
      const antes = gravadas;
      const copia = await criarCopia(raiz, { motivo: "manual", versao: "1.0.0" });
      arquivo = caminhoDaCopia(raiz, copia.arquivo)!;
      parar = true;
      await escrevendo;
      const destino = nova("aberta");
      await lerCopia(arquivo, { destino });
      const db = new DatabaseSync(path.join(destino, "timobot.db"), { readOnly: true });
      assert.equal((db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check, "ok");
      const { n } = db.prepare("SELECT COUNT(*) AS n FROM mensagens WHERE texto LIKE 'mensagem %'").get() as { n: number };
      db.close();
      assert.ok(n >= antes, `${n} mensagens na cópia, ${antes} gravadas antes dela`);
    } finally {
      parar = true;
      await srv.fechar();
    }
  });
});

describe("quando copiar e o que guardar", () => {
  const copia = (diasAtras: number, motivo: CopiaGuardada["motivo"] = "automatica", tamanho = 10): CopiaGuardada => {
    const data = new Date(2026, 11, 28, 3, 0, 0);
    data.setDate(data.getDate() - diasAtras);
    return { arquivo: `${motivo}-${diasAtras}`, criadaEm: data.toISOString(), tamanho, motivo, comSenha: false };
  };

  it("guarda 7 diárias e 4 semanais", () => {
    const todas = Array.from({ length: 80 }, (_, i) => copia(i));
    const ficam = escolherQuemFica(todas);
    assert.equal(ficam.size, 11);
    for (let i = 0; i < 7; i++) assert.ok(ficam.has(`automatica-${i}`), `dia ${i}`);
  });

  it("a feita à mão não disputa lugar com a do dia, e as de segurança têm lugar próprio", () => {
    const ficam = escolherQuemFica([
      { ...copia(0, "manual"), arquivo: "a" }, { ...copia(0), arquivo: "b" },
      copia(1, "antes-de-atualizar"), copia(2, "antes-de-atualizar"), copia(3, "antes-de-restaurar"), copia(4, "antes-de-atualizar"),
    ]);
    assert.deepEqual([...ficam].sort(), ["a", "antes-de-atualizar-1", "antes-de-atualizar-2", "antes-de-restaurar-3", "b"]);
  });

  it("respeita o limite de espaço, mas nunca apaga a mais nova", () => {
    const todas = [copia(0, "automatica", 100), copia(1, "automatica", 100), copia(2, "automatica", 100)];
    assert.deepEqual([...escolherQuemFica(todas, 250)], ["automatica-0", "automatica-1"]);
    assert.deepEqual([...escolherQuemFica(todas, 1)], ["automatica-0"]);
  });

  it("espera a hora quieta, sem deixar passar um dia e meio", () => {
    const hora = (h: number) => new Date(2026, 11, 28, h, 0, 0);
    const ha = (horas: number, de: Date) => new Date(de.getTime() - horas * 3_600_000).toISOString();
    assert.equal(estaNaHora(null, hora(14), 3), true);
    assert.equal(estaNaHora(ha(5, hora(3)), hora(3), 3), false);
    assert.equal(estaNaHora(ha(24, hora(3)), hora(3), 3), true);
    assert.equal(estaNaHora(ha(24, hora(14)), hora(14), 3), false);
    assert.equal(estaNaHora(ha(37, hora(14)), hora(14), 3), true);
  });

  it("descobre a hora quieta pelas mensagens", () => {
    const raiz = path.join(nova("quieta"), ".timobot");
    fs.mkdirSync(raiz, { recursive: true });
    const db = new DatabaseSync(path.join(raiz, "timobot.db"));
    db.exec("CREATE TABLE mensagens (criada_em TEXT)");
    const agora = new Date(2026, 11, 28, 12);
    for (let h = 0; h < 24; h++) {
      if (h !== 15) db.prepare("INSERT INTO mensagens VALUES (?)").run(new Date(2026, 11, 26, h).toISOString());
    }
    db.close();
    assert.equal(horaMaisQuieta(raiz, agora), 15);
    assert.equal(horaMaisQuieta(path.join(nova("vazia"), "nada"), agora), 3);
  });
});

describe("nada some", () => {
  const limpar = (raiz: string) => {
    for (const nome of fs.readdirSync(path.dirname(raiz))) fs.rmSync(path.join(path.dirname(raiz), nome), { recursive: true, force: true });
  };

  /** Falha (ou "morre") no rename de número `qual`; depois volta ao normal. */
  const falharNoRename = async (qual: number, fazer: () => Promise<unknown>) => {
    const original = fs.renameSync;
    let n = 0;
    fs.renameSync = (de, para) => {
      if (++n === qual) throw new Error("disco falhou");
      return original(de, para);
    };
    try {
      await fazer();
      return false;
    } catch {
      return true;
    } finally {
      fs.renameSync = original;
    }
  };

  it("falha em qualquer passo da troca deixa os dados de agora inteiros", async () => {
    let falhas = 0;
    for (let qual = 1; qual < 40; qual++) {
      const raiz = dadosDeExemplo("da cópia");
      const copia = await criarCopia(raiz, { motivo: "manual", versao: "1" });
      escrever(raiz, "biblioteca/i_1/index.html", "o de agora");
      escrever(raiz, "so-de-agora", "fica");
      const antes = fs.readdirSync(raiz).sort();
      const falhou = await falharNoRename(qual, () => restaurarCopia(raiz, caminhoDaCopia(raiz, copia.arquivo)!));
      if (!falhou) {
        limpar(raiz);
        break;
      }
      falhas++;
      assert.deepEqual(fs.readdirSync(raiz).sort(), antes, `rename ${qual}`);
      assert.equal(fs.readFileSync(path.join(raiz, "biblioteca/i_1/index.html"), "utf8"), "o de agora");
      assert.equal(fs.readFileSync(path.join(raiz, "espacos/e_000000000001/computadores/perfil/Cookies"), "utf8"), "outro");
      limpar(raiz);
    }
    assert.ok(falhas > 10, `${falhas} pontos de falha`);
  });

  it("processo morto no meio da troca: os dados voltam antes de o app abrir o banco", async () => {
    const { execFileSync } = await import("node:child_process");
    const modulo = new URL("../servidor/central/copias.ts", import.meta.url).href;
    for (const qual of [3, 9, 12]) {
      const raiz = dadosDeExemplo("da cópia");
      const copia = await criarCopia(raiz, { motivo: "manual", versao: "1" });
      escrever(raiz, "so-de-agora", "fica");
      const antes = fs.readdirSync(raiz).sort();
      const codigo = `import fs from "node:fs"; const c = await import(${JSON.stringify(modulo)});
        const original = fs.renameSync; let n = 0;
        fs.renameSync = (de, para) => { if (++n === ${qual}) process.exit(7); return original(de, para); };
        await c.restaurarCopia(${JSON.stringify(raiz)}, ${JSON.stringify(caminhoDaCopia(raiz, copia.arquivo))});`;
      assert.throws(() => execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", codigo], { stdio: "pipe" }), (e: { status?: number }) => e.status === 7);
      retomarRestauracao(raiz);
      assert.deepEqual(fs.readdirSync(raiz).sort(), antes, `rename ${qual}`);
      limpar(raiz);
    }
  });

  it("a cópia feita à mão continua depois da conferência automática do mesmo dia", async () => {
    const raiz = dadosDeExemplo();
    const em = (hora: number, motivo: "manual" | "automatica") => criarCopia(raiz, { motivo, versao: "1", agora: new Date(2026, 9, 1, hora) });
    await em(3, "automatica");
    const manual = await em(11, "manual");
    await new AgendaDeCopias(raiz, "1", () => true).conferir(new Date(2026, 9, 1, 11, 10));
    assert.ok(listarCopias(raiz).some((c) => c.arquivo === manual.arquivo));
    assert.equal(listarCopias(raiz).length, 2);
  });

  it("arquivo apagado enquanto a cópia sai continua dentro dela", async () => {
    const raiz = dadosDeExemplo();
    const fazendo = criarCopia(raiz, { motivo: "manual", versao: "1" });
    fs.rmSync(path.join(raiz, "biblioteca/i_1/index.html"));
    const copia = await fazendo;
    assert.ok("biblioteca/i_1/index.html" in (await lerCopia(caminhoDaCopia(raiz, copia.arquivo)!)).arquivos);
  });

  it("arquivo reescrito enquanto a cópia sai faz a cópia recomeçar, sem zeros no lugar", async () => {
    const raiz = dadosDeExemplo();
    const fazendo = criarCopia(raiz, { motivo: "manual", versao: "1" });
    fs.writeFileSync(path.join(raiz, "anexos/a_1.bin"), "curto");
    const copia = await fazendo;
    const destino = nova("aberta");
    await lerCopia(caminhoDaCopia(raiz, copia.arquivo)!, { destino });
    assert.equal(fs.readFileSync(path.join(destino, "anexos/a_1.bin"), "utf8"), "curto");
  });

  it("duas cópias no mesmo segundo ficam as duas", async () => {
    const raiz = dadosDeExemplo();
    const agora = new Date(2026, 9, 1, 3);
    const feitas = await Promise.all([1, 2].map(() => criarCopia(raiz, { motivo: "manual", versao: "1", agora })));
    assert.equal(new Set(feitas.map((c) => c.arquivo)).size, 2);
    for (const c of feitas) await lerCopia(caminhoDaCopia(raiz, c.arquivo)!);
  });
});

describe("restaurar não devolve acessos", () => {
  it("apaga sessões, links de senha e convites pendentes, e guarda o resto", async () => {
    const raiz = nova("acessos");
    let db = abrirBancoCentral(raiz);
    db.exec(`
      INSERT INTO contas (id, nome, email, senha, cor, criada_em) VALUES ('c1', 'Maria', 'maria@exemplo.com.br', 'x', 'preto', '2026-01-01');
      INSERT INTO espacos (id, nome, tipo, cor, pasta, criado_em) VALUES ('e1', 'Padaria', 'time', 'preto', 'espacos/e1', '2026-01-01');
      INSERT INTO sessoes (id, hash, conta_id, lembrar, aparelho, tipo, local, criada_em, vista_em, cookie_em, expira_em)
        VALUES ('s1', 'h1', 'c1', 1, 'x', 'computador', 'x', '2026-01-01', '2026-01-01', '2026-01-01', '2099-01-01');
      INSERT INTO redefinicoes (hash, conta_id, criada_em, expira_em) VALUES ('r1', 'c1', '2026-01-01', '2099-01-01');
      INSERT INTO convites (id, hash, espaco_id, papel, criado_por, criado_em, expira_em) VALUES ('pendente', 'h2', 'e1', 'membro', 'c1', '2026-01-01', '2099-01-01');
      INSERT INTO convites (id, hash, espaco_id, papel, criado_por, criado_em, expira_em, usado_por, usado_em)
        VALUES ('usado', 'h3', 'e1', 'membro', 'c1', '2026-01-01', '2099-01-01', 'c1', '2026-01-02');
    `);
    db.close();
    const copia = await criarCopia(raiz, { motivo: "manual", versao: "1.0.0" });
    await restaurarCopia(raiz, caminhoDaCopia(raiz, copia.arquivo)!);
    db = abrirBancoCentral(raiz);
    try {
      const quantos = (tabela: string) => (db.prepare(`SELECT count(*) AS n FROM ${tabela}`).get() as { n: number }).n;
      assert.deepEqual([quantos("sessoes"), quantos("redefinicoes"), quantos("contas")], [0, 0, 1]);
      assert.deepEqual(db.prepare("SELECT id FROM convites").all().map((l) => l.id), ["usado"]);
    } finally {
      db.close();
    }
  });
});

describe("cópia montada para atacar", () => {
  it("atalho trocado no meio da cópia não traz para dentro o que está fora dos dados", async (t) => {
    const raiz = dadosDeExemplo();
    const fora = path.join(nova("fora"), "segredo-da-maquina");
    fs.writeFileSync(fora, "chave privada");
    escrever(raiz, "espacos/e1/arquivos/nota.txt", "nota do bot");
    const alvo = path.join(raiz, "espacos/e1/arquivos/nota.txt");
    const ligar = fs.linkSync;
    t.mock.method(fs, "linkSync", (fonte: string, destino: string) => {
      if (fonte !== alvo) return ligar(fonte, destino);
      fs.rmSync(alvo);
      fs.symlinkSync(fora, alvo);
      // O sistema recusa o segundo nome para arquivo de outro dono, e a cópia cai no caminho que copia o conteúdo.
      throw Object.assign(new Error("proibido"), { code: "EPERM" });
    });
    const copia = await criarCopia(raiz, { motivo: "manual", versao: "1.0.0" });
    mock.restoreAll();
    const manifesto = await lerCopia(caminhoDaCopia(raiz, copia.arquivo)!);
    assert.equal(Object.keys(manifesto.arquivos).includes("espacos/e1/arquivos/nota.txt"), false);
  });

  it("banco que não é arquivo da cópia é recusado antes de ser aberto", async () => {
    const pasta = nova("banco-fora");
    const origem = path.join(pasta, "a");
    fs.writeFileSync(origem, "x");
    for (const banco of ["../../fora.db", "nao-veio.db"]) {
      const arquivo = path.join(pasta, `${banco.length}.tar.gz`);
      await gravarCopia(arquivo, [{ nome: "a", origem }], { versao: "1.0.0", criadaEm: "2026-01-01", motivo: "manual", bancos: { [banco]: 1 } });
      await assert.rejects(lerCopia(arquivo), /caminho que não é aceito|não veio nela/);
    }
  });

  it("o que não cabe no disco depois de aberto é recusado sem gravar", async (t) => {
    const pasta = nova("bomba");
    const origem = path.join(pasta, "a");
    fs.writeFileSync(origem, Buffer.alloc(1 << 20));
    const arquivo = path.join(pasta, "c.tar.gz");
    await gravarCopia(arquivo, [{ nome: "grande", origem }], { versao: "1.0.0", criadaEm: "2026-01-01", motivo: "manual", bancos: {} });
    const destino = path.join(pasta, "aberta");
    fs.mkdirSync(destino);
    t.mock.method(fs, "statfsSync", () => ({ bavail: 100 * 256 + 1, bsize: 4096 }));
    await assert.rejects(lerCopia(arquivo, { destino }), /não cabe no disco/);
    assert.deepEqual(fs.readdirSync(destino), []);
  });
});
