// O que a desinstalação nunca pode levar junto, numa casa de mentira e sem serviço do sistema.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, describe, it } from "node:test";
import { APP, ambienteLimpo, pastaTemporaria, portaLivre } from "./apoio/instalar.ts";
import { noWindows } from "./apoio/programa.ts";

const trabalho = pastaTemporaria("desinstalar");
after(() => fs.rmSync(trabalho, { recursive: true, force: true }));

async function casa(nome: string, dadosEm: (casa: string, app: string) => string) {
  const raiz = path.join(trabalho, nome);
  const app = path.join(raiz, "programa");
  const dados = dadosEm(raiz, app);
  const falsos = path.join(raiz, "falsos");
  const chamadas = path.join(raiz, "docker.txt");
  fs.mkdirSync(path.join(app, "1.0.0"), { recursive: true });
  fs.writeFileSync(path.join(app, "1.0.0/package.json"), JSON.stringify({ name: "timobot", version: "1.0.0" }));
  fs.symlinkSync("1.0.0", path.join(app, "atual"));
  fs.mkdirSync(dados, { recursive: true });
  fs.mkdirSync(falsos, { recursive: true });
  // Sem systemd, e um Docker que só anota: o teste não chega ao de verdade.
  fs.writeFileSync(path.join(falsos, "systemctl"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  fs.writeFileSync(path.join(falsos, "docker"), `#!/bin/sh\necho "$*" >> "${chamadas}"\n[ "$1" = version ] && echo 99.0\n[ "$1" = inspect ] && exit 1\nexit 0\n`, { mode: 0o755 });
  for (const nome of ["sg", "sudo"]) fs.writeFileSync(path.join(falsos, nome), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const env = ambienteLimpo(raiz, {
    PATH: [falsos, path.dirname(process.execPath), "/usr/bin", "/bin"].join(":"),
    TIMOBOT_APP: app,
    TIMOBOT_DADOS: dados,
    TIMOBOT_PORTA: String(await portaLivre()),
  });
  const comando = (...args: string[]) =>
    new Promise<{ codigo: number; texto: string }>((ok) => {
      execFile(process.execPath, ["--import", "tsx", path.join(APP, "bin/timobot.mjs"), ...args], { cwd: APP, env }, (erro, saida, erros) =>
        ok({ codigo: erro ? 1 : 0, texto: `${saida}${erros}` }),
      );
    });
  const desinstalar = (...args: string[]) => comando("desinstalar", ...args);
  return { app, dados, chamadas, comando, desinstalar };
}

describe("desinstalar", { skip: noWindows && "o instalar.sh é do Linux e do Mac" }, () => {
  it("dados dentro da pasta do programa: para antes de mexer em qualquer coisa", async () => {
    const c = await casa("dentro", (_, app) => path.join(app, "dados"));
    fs.writeFileSync(path.join(c.dados, "referencia"), "fica");
    const feito = await c.desinstalar("--sim");
    assert.equal(feito.codigo, 1, feito.texto);
    assert.match(feito.texto, /Não mexi em nada/);
    assert.ok(fs.existsSync(path.join(c.dados, "referencia")));
    assert.ok(fs.existsSync(path.join(c.app, "1.0.0/package.json")));
  });

  it("instalar recusa a pasta de dados dentro da pasta do programa", async () => {
    const c = await casa("recusa", (_, app) => path.join(app, "dados"));
    const feito = await c.comando("instalar");
    assert.equal(feito.codigo, 1, feito.texto);
    assert.match(feito.texto, /não pode ficar dentro/);
  });

  it("instalação que só usou túnel: o contêiner é desligado mesmo sem a pasta https", async () => {
    const c = await casa("tunel", (raiz) => path.join(raiz, "dados"));
    const db = new DatabaseSync(path.join(c.dados, "central.db"));
    db.exec("CREATE TABLE instalacao (chave TEXT PRIMARY KEY, valor TEXT); INSERT INTO instalacao VALUES ('codigo', 'abc123')");
    db.close();
    const feito = await c.desinstalar("--sim");
    assert.equal(feito.codigo, 0, feito.texto);
    assert.match(fs.readFileSync(c.chamadas, "utf8"), /rm -f timobot-tunel-abc123/);
    assert.ok(fs.existsSync(path.join(c.dados, "central.db")));
  });
});
