import assert from "node:assert/strict";
import fs from "node:fs";
import { test, type TestContext } from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { abrirPacote } from "../servidor/central/atualizacao.ts";
import { arquivosDe, conferenciaDe, conferirConteudo } from "../ferramentas/pacote.mjs";
import { fileURLToPath } from "node:url";

test("o pacote aceita os modelos de skill usados pela rota e recusa outros textos", () => {
  const pasta = "servidor/habilidades/prontas";
  const modelos = arquivosDe(fileURLToPath(new URL("../" + pasta, import.meta.url)));
  assert.ok(modelos.length);
  conferirConteudo(modelos.map(nome => pasta + "/" + nome));
  assert.throws(() => conferirConteudo([pasta + "/qualquer/anotacao.md"]));
});

test("publicar a etiqueta aguarda os dois aplicativos e só um fluxo abre o rascunho", () => {
  const ler = (nome:string) => fs.readFileSync(new URL("../../.github/workflows/" + nome + ".yml", import.meta.url), "utf8");
  const publicar = ler("publicar");
  const dependencias = publicar.split("\n  versao:")[1].match(/needs: \[(.+)\]/)?.[1].split(/, */);
  for (const nome of ["desktop","celular"]) {
    assert.ok(dependencias?.includes(nome), "publicação não espera " + nome);
    assert.ok(publicar.includes("uses: ./.github/workflows/" + nome + ".yml"));
    assert.match(ler(nome), /^  workflow_call:/m);
    assert.doesNotMatch(ler(nome), /^  push:|gh release create/m);
  }
  assert.ok(publicar.indexOf("gh release upload") < publicar.indexOf("--draft=false"));
});

const unix = { skip: process.platform === "win32" };

function ambiente(t: TestContext) {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), "instalação local "));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const arquivo = path.join(casa, "timobot-1.1.0.tgz");
  for (const nome of ["dirname","id","uname","tar","gzip","mkdir","chmod","mktemp","rm","df","awk","cut","grep","cp","shasum","sha256sum"]) {
    const programa = ["/usr/bin/", "/bin/"].map(p => p + nome).find(p => fs.existsSync(p));
    if (programa) fs.symlinkSync(programa, path.join(casa,nome));
  }
  const script = fileURLToPath(new URL("../../instalar/instalar.sh", import.meta.url));
  const instalar = () => spawnSync("/bin/sh",[script,"--pacote",arquivo], {
    encoding:"utf8", env:{HOME:casa,PATH:casa,TIMOBOT_NODE:process.execPath,TIMOBOT_PERMITIR_ROOT:"1"},
  });
  return { casa, arquivo, instalar };
}

test("o instalador recusa uma soma vazia antes de abrir o pacote", unix, t => {
  const { arquivo, instalar } = ambiente(t);
  fs.writeFileSync(arquivo, "incompleto");
  fs.writeFileSync(arquivo + ".sha256", "");
  const r = instalar();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /SHA-256/);
});

for (const via of ["instalar.sh", "atualizar"]) {
  test(via + " usa o mesmo pacote conferido se o original sair da pasta de downloads", unix, t => {
    const { casa, arquivo, instalar } = ambiente(t);
    const pasta = path.join(casa, "timobot-1.1.0");
    fs.mkdirSync(path.join(pasta, "bin"), { recursive:true });
    fs.writeFileSync(path.join(pasta, "bin/timobot.mjs"), 'console.log("Recebi a versão conferida")');
    fs.writeFileSync(path.join(pasta, "package.json"), JSON.stringify({ name:"timobot", version:"1.1.0" }));
    fs.writeFileSync(path.join(pasta, "conferencia.sha256"), conferenciaDe(pasta));
    execFileSync("tar", ["-czf", arquivo, "-C", casa, path.basename(pasta)], { env:{ ...process.env, COPYFILE_DISABLE:"1" } });
    fs.writeFileSync(arquivo + ".sha256", createHash("sha256").update(fs.readFileSync(arquivo)).digest("hex"));
    // A pasta sincronizada remove o original assim que o tar começa a trabalhar.
    const tar = path.join(casa,"tar");
    const real = fs.realpathSync(tar);
    fs.unlinkSync(tar);
    fs.writeFileSync(tar, `#!/bin/sh
rm -f "$(dirname "$0")/timobot-1.1.0.tgz"
exec "${real}" "$@"
`, { mode:0o755 });
    if (via === "instalar.sh") {
      const r = instalar();
      assert.equal(r.status,0,r.stderr);
      assert.match(r.stdout,/Recebi a versão conferida/);
    } else {
      const antes = process.env.PATH;
      process.env.PATH = casa;
      try { assert.equal(abrirPacote(arquivo, path.join(casa,"app")).versao, "1.1.0"); }
      finally { process.env.PATH = antes; }
    }
    assert.equal(fs.existsSync(arquivo),false);
  });
}

test("as chaves do desktop não são exportadas para a prova do programa", () => {
  const texto = fs.readFileSync(new URL("../../.github/workflows/desktop.yml", import.meta.url), "utf8");
  assert.ok(!texto.includes("$GITHUB_ENV"), "a prova herdou as chaves de assinatura");
  const montagem = texto.split("name: Montar os instaladores")[1].split("name: Provar")[0];
  for (const nome of ["MAC_CSC_LINK", "WIN_CSC_LINK", "APPLE_ID"]) assert.ok(montagem.includes("secrets." + nome));
});

test("falha na assinatura do Android também apaga o arquivo de chave", unix, t => {
  const { casa } = ambiente(t);
  const texto = fs.readFileSync(new URL("../../.github/workflows/celular.yml", import.meta.url), "utf8");
  const assinar = texto.split("name: Montar a versão assinada")[1].split("run: |")[1].split("\n      - ")[0];
  fs.writeFileSync(path.join(casa, "gradlew"), "#!/bin/sh\nexit 19\n", { mode:0o755 });
  const r = spawnSync("/bin/bash", ["-ec", assinar], { cwd:casa,
    env:{ PATH:"/usr/bin:/bin", RUNNER_TEMP:casa, CHAVE_BASE64:Buffer.from("teste").toString("base64") } });
  assert.equal(r.status,19);
  assert.equal(fs.existsSync(path.join(casa, "timobot.jks")),false);
});

test("falha no envio conserva o rascunho e a repetição só publica uma vez", unix, t => {
  const { casa } = ambiente(t);
  const texto = fs.readFileSync(new URL("../../.github/workflows/publicar.yml", import.meta.url), "utf8");
  const publicar = texto.split("name: Publicar com as notas")[1].split("run: |")[1];
  const simular = (estado: string, falha = false) => spawnSync("/bin/bash", ["-ec", `
    gh() {
      echo "$2" >&2
      case "$2" in
        view) [ -n "$ESTADO" ] && echo "$ESTADO" ;;
        create) [[ "$*" == *--draft* ]] ;;
        upload) [[ "$*" == *--clobber* && "$*" == *instaladores/* && "$*" == *apk/*.apk* && "$FALHA" == 0 ]] ;;
        edit) [[ "$*" == *--draft=false* ]] ;;
        *) return 1 ;;
      esac
    }
    ${publicar}
  `], { cwd:casa, encoding:"utf8", env:{ PATH:casa, GITHUB_REF_NAME:"v1.1.0", ESTADO:estado, FALHA:falha ? "1" : "0" } });
  const tentativa = simular("",true);
  assert.notEqual(tentativa.status,0);
  assert.equal(tentativa.stderr,"view\ncreate\nupload\n");
  const repeticao = simular("true");
  assert.equal(repeticao.status,0);
  assert.equal(repeticao.stderr,"view\nupload\nedit\n");
  assert.equal(simular("false").stderr,"view\n");
});
