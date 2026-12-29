import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import test from "node:test";
import { chromium, type Page } from "playwright-core";
import { papelDeParede } from "../compartilhado/papelDeParede.ts";
import { copiarParaBot } from "../servidor/computador/arquivos.ts";
import { descobrirDocker, Docker } from "../servidor/computador/caixa/docker.ts";
import { criarGerenciadorDeCaixas } from "../servidor/computador/caixa/indice.ts";
import type { CaixaDoBot, PedidoDeCaixa } from "../servidor/computador/caixa/tipos.ts";

function tema(cor: string, escuro: boolean) {
  return { escuro, cor, papelDeParede: papelDeParede(cor, escuro) };
}

async function comando(c: CaixaDoBot, cmd: string) {
  const r = await c.executar({ comando: cmd, limiteMs: 15000 });
  assert.equal(r.codigo, 0, cmd + "\n" + r.saida);
  return r.saida.trim();
}

async function esperarJanela(c: CaixaDoBot, padrao: RegExp, tentativas = 40) {
  for (let i = 0; i < tentativas; i++) {
    const lista = await c.janelas();
    const achou = lista.find((j) => padrao.test(j.programa) || padrao.test(j.titulo));
    if (achou) return achou;
    await esperar(150);
  }
  return undefined;
}

async function testarTela(c: CaixaDoBot, pag: Page) {
  await pag.setContent(`
    <!doctype html>
    <html style="margin:0;height:100%"><body style="margin:0;height:100%;background:#fcfcfc">
    <script>
      window.__cliques = [];
      document.addEventListener("mousedown", (e) => window.__cliques.push([e.clientX, e.clientY]));
    </script></body></html>
  `);
  const jChrome = await esperarJanela(c, /chrome|chromium/i);
  assert.ok(jChrome, "janela do navegador não encontrada");
  await c.focar(jChrome.id);
  await esperar(150);

  const t = await c.abrirTela({ controle: false });
  try {
    const f = t.fluxo;
    const ler = async (n: number) => {
      let b: Buffer | null;
      while ((b = f.read(n)) === null) await once(f, "readable", { signal: AbortSignal.timeout(5000) });
      return b;
    };
    const versao = await ler(12);
    assert.equal(versao.toString(), "RFB 003.008\n");
    f.write(versao);
    await ler((await ler(1))[0]);
    f.write(Buffer.of(1));
    assert.equal((await ler(4)).readUInt32BE(), 0);
    f.write(Buffer.of(1));
    const inicio = await ler(24);
    await ler(inicio.readUInt32BE(20));

    // Clica em (300, 350): com controle=false nada chega à página.
    const clicar = () => f.write(Buffer.from([5, 1, 1, 44, 1, 94, 5, 0, 1, 44, 1, 94]));
    clicar();
    await esperar(180);
    assert.deepEqual(await pag.evaluate(() => (window as unknown as { __cliques: number[][] }).__cliques), []);

    t.definirControle(true);
    clicar();
    await esperar(180);
    const cliques = await pag.evaluate(() => (window as unknown as { __cliques: number[][] }).__cliques);
    assert.ok(cliques.length >= 1, "clique com controle=true não chegou à página");
  } finally { t.fechar(); }
}

async function testarIsolamentoBot(c: CaixaDoBot) {
  const verificacao = await c.executar({
    comando: `python3 - <<'PY'
import os, socket, subprocess, sys

assert os.environ.get('DISPLAY') is None, 'DISPLAY não pode existir para bot'
assert os.environ.get('XAUTHORITY') is None, 'XAUTHORITY não pode existir para bot'
assert os.environ.get('DBUS_SESSION_BUS_ADDRESS') is None, 'DBUS da mesa não pode existir para bot'

# 1. Xauthority ilegível
for caminho in ['/run/Xauthority', '/home/navegador/perfil/Default/Preferences', '/home/mesa', '/run/mesa/bus', '/run/timobot/tela', '/run/abrir']:
    try:
        if os.path.isdir(caminho):
            os.listdir(caminho)
        else:
            with open(caminho, 'rb') as f:
                f.read(1)
        raise AssertionError(f'bot conseguiu acessar {caminho}')
    except PermissionError:
        pass

# 2. xdotool, xclip e import falham mesmo forçando DISPLAY=:1
env = os.environ | {'DISPLAY': ':1', 'XAUTHORITY': '/run/Xauthority'}
for cmd in [
    ['xdotool', 'getmouselocation'],
    ['xclip', '-selection', 'clipboard', '-out'],
    ['import', '-window', 'root', 'jpeg:-'],
]:
    r = subprocess.run(cmd, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    assert r.returncode != 0, f'bot conseguiu rodar {cmd}'

# 3. Conectar no soquete do X11 (arquivo e abstrato sem autorização) falha
try:
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.settimeout(2)
    s.connect('/tmp/.X11-unix/X1')
    s.close()
    raise AssertionError('bot conectou no soquete /tmp/.X11-unix/X1')
except PermissionError:
    pass

# Se soquete abstrato existir, X11 deve recusar a conexão sem cookie
try:
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.settimeout(2)
    s.connect('\\0/tmp/.X11-unix/X1')
    # Envia handshake X11 sem autorização (little-endian, 11.0, 0 auth)
    s.sendall(b'l\\x00\\x0b\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00\\x00')
    resp = s.recv(64)
    s.close()
    assert not resp or resp[0] == 0, f'X11 aceitou conexão abstrata sem auth: {resp!r}'
except OSError:
    pass

# 4. Conectar no D-Bus da mesa falha
try:
    s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    s.settimeout(2)
    s.connect('/run/mesa/bus')
    s.close()
    raise AssertionError('bot conectou no D-Bus da mesa')
except PermissionError:
    pass

# 5. Enviar sinal para processos de outros usuários (root, mesa, navegador) falha
meu_uid = os.getuid()
alvos = 0
for pid in os.listdir('/proc'):
    if not pid.isdigit():
        continue
    try:
        st = os.stat(f'/proc/{pid}')
    except OSError:
        continue
    if st.st_uid != meu_uid:
        alvos += 1
        try:
            os.kill(int(pid), 0)
            raise AssertionError(f'bot pôde sinalizar pid {pid} de uid {st.st_uid}')
        except PermissionError:
            pass
assert alvos >= 3, f'poucos processos de outros usuários encontrados: {alvos}'
print('isolamento ok', alvos)
PY`,
    limiteMs: 15000,
  });
  assert.equal(verificacao.codigo, 0, verificacao.saida);
  assert.match(verificacao.saida, /isolamento ok/);
}

test("computador completo, isolamento de três usuários, tela, abrirNaMesa e persistência", {
  skip: process.env.TIMOBOT_TESTE_DOCKER !== "1", timeout: 3600000,
}, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "timobot-teste-"));
  await mkdir(join(dir, "Projetos e ideias"));
  // Como o serviço instalado grava (umask 077): uma pasta e um arquivo só dele, de antes de o computador ligar.
  await mkdir(join(dir, "anexos/an_1"), { recursive: true, mode: 0o700 });
  await writeFile(join(dir, "anexos/an_1/antes.pdf"), "%PDF-", { mode: 0o600 });
  await writeFile(join(dir, ".chave"), "x", { mode: 0o600 });
  const instalacao = "oficinamesa";
  const g = criarGerenciadorDeCaixas(instalacao);
  const p: PedidoDeCaixa = {
    espacoId: "ensaio", botId: "sol" + process.pid, fuso: "America/Sao_Paulo",
    pastaTrabalho: dir, aparencia: tema("azul", false),
  };
  const d = new Docker(instalacao);
  const nome = d.nome(p.espacoId, p.botId);
  const linha = await descobrirDocker();
  assert.ok(linha);
  const docker = (...args: string[]) => {
    const [cmd, ...antes] = linha.split(" ");
    return execFileSync(cmd, cmd === "sg" ? ["docker", "-c", "docker " + args.join(" ")] : [...antes, ...args],
      { encoding: "utf8" }).trim();
  };
  const ativo = () => docker("ps", "-q", "--filter", "name=^/" + nome + "$", "--filter", "label=" + d.rotulo);
  try {
    g.aoMudar((e) => { if (e.passo) t.diagnostic(e.passo); });
    await g.preparar();
    t.diagnostic("Imagem em bytes " + docker("image", "inspect", "-f", "{{.Size}}", d.imagem));
    const inicio = Date.now();
    let c = await g.ligar(p);
    assert.equal(await comando(c, "printf 'ação, coração 🙂'"), "ação, coração 🙂");
    t.diagnostic("Comando em ms " + (Date.now() - inicio));
    await c.garantirNavegador();
    let navegador = await chromium.connectOverCDP(await c.enderecoCdp(), { timeout: 15000 });
    const pag = navegador.contexts()[0].pages()[0];
    assert.ok(pag);
    t.diagnostic("Chrome com aba em ms " + (Date.now() - inicio));
    await pag.goto("https://example.com/", { timeout: 15000 });
    assert.equal(await pag.title(), "Example Domain");
    t.diagnostic("Memória " + await comando(c, "cat /sys/fs/cgroup/memory.current"));

    // O navegador e a mesa leem o que o app põe na pasta, antes e depois de ligar. O que é escondido continua do bot.
    const guardado = join(await mkdtemp(join(tmpdir(), "timobot-anexo-")), "an_2_depois.pdf");
    await writeFile(guardado, "%PDF-", { mode: 0o600 });
    copiarParaBot(dir, "anexos/an_2/depois.pdf", guardado);
    const le = (usuario: string, arquivo: string) => docker("exec", "--user", usuario, nome, "sh", "-c", `test -r '/trabalho/${arquivo}' && echo sim || echo nao`);
    for (let i = 0; i < 25 && le("navegador", "anexos/an_1/antes.pdf") === "nao"; i++) await esperar(200);
    for (const usuario of ["navegador", "mesa"]) {
      assert.deepEqual(["anexos/an_1/antes.pdf", "anexos/an_2/depois.pdf"].map((a) => le(usuario, a)), ["sim", "sim"], usuario);
    }
    assert.equal(le("navegador", ".chave"), "nao");

    // Isolamento completo do bot em relação a tela, X11, D-Bus, navegador e processos dos outros
    await testarIsolamentoBot(c);

    // Rede filtrada e corte por origem
    for (const alvo of ["10.0.0.1", "169.254.169.254", "127.0.0.1", "172.17.0.1:5432"]) {
      assert.equal(await comando(c, `curl -sS --max-time 4 -o /dev/null -w '%{http_code}' http://${alvo}/`), "403");
    }
    await comando(c, "curl -fsS --max-time 8 https://example.com/ >/dev/null");
    const conexao = await c.executar({
      comando: `python3 -u - <<'PY'
import socket
s = socket.create_connection(('127.0.0.1', 3128), 6)
s.sendall(b'CONNECT example.com:443 HTTP/1.1\\r\\nHost: example.com:443\\r\\n\\r\\n')
assert b'200' in s.recv(4096)
print('conectado ao site de teste pelo terminal')
assert s.recv(1) == b''
PY`,
      aoSair: (s) => { if (s.includes("conectado")) c.definirInternet("terminal", false); },
      limiteMs: 8000,
    });
    assert.equal(conexao.codigo, 0, conexao.saida);
    assert.notEqual((await c.executar({ comando: "curl -fsS https://example.com/", limiteMs: 5000 })).codigo, 0);
    assert.match(c.ultimaRecusa("terminal") ?? "", /proteger/);
    await pag.reload({ timeout: 15000 });
    assert.equal(await pag.title(), "Example Domain");
    c.definirInternet("terminal", true);

    // Download do navegador compartilhado com /trabalho
    await pag.evaluate(() => {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob(["conteúdo do navegador"], { type: "text/plain" }));
      link.download = "amostra.txt";
      link.click();
    });
    const download = join(dir, "Downloads", "amostra.txt");
    for (let i = 0; i < 60 && !await readFile(download).catch(() => null); i++) await esperar(80);
    assert.equal(await readFile(download, "utf8"), "conteúdo do navegador");
    await writeFile(download, "editado na máquina");
    assert.equal(await comando(c, "cat Downloads/amostra.txt"), "editado na máquina");
    await rm(download);

    // Tela RFB bloqueando controle quando controle=false e permitindo quando controle=true
    await testarTela(c, pag);
    await pag.goto("https://example.com/", { timeout: 15000 });
    await navegador.close();

    // pip --user, /trabalho, limites de tempo e abort
    await comando(c, "pip install --user --disable-pip-version-check --no-deps --retries 1 pyfiglet==1.0.2");
    await comando(c, "echo 'olá' > recado.txt");
    assert.equal(await readFile(join(dir, "recado.txt"), "utf8"), "olá\n");
    assert.equal((await c.executar({ comando: "sleep 4", limiteMs: 100 })).motivo, "tempo");
    assert.equal((await c.executar({ comando: "sleep 4", limiteMs: 5000, sinal: AbortSignal.timeout(120) })).motivo, "interrompido");

    // "Área de trabalho" e "Documentos" são a pasta de trabalho: o que se salva ali aparece em Arquivos
    await comando(c, `echo mesa > ~/Desktop/na-mesa.txt; echo area > "$HOME/Área de Trabalho/na-area.txt"; echo doc > ~/Documents/no-doc.txt`);
    for (const [nomeDoArquivo, texto] of [["na-mesa.txt", "mesa\n"], ["na-area.txt", "area\n"], ["no-doc.txt", "doc\n"]]) {
      assert.equal(await readFile(join(dir, nomeDoArquivo), "utf8"), texto);
      await rm(join(dir, nomeDoArquivo));
    }
    // Um computador de antes, com a pasta de verdade: o que estava nela vai para o trabalho ao religar
    await comando(c, "rm ~/Desktop && mkdir ~/Desktop && echo antigo > ~/Desktop/de-antes.txt");

    // Redimensionar e foto
    await c.redimensionar(1024, 768);
    assert.equal((await c.foto({ lado: 512 })).escala, 2);
    await c.redimensionar(1280, 800);

    // Terminal PTY do app (roda como bot)
    const terminal = await c.abrirTerminal({ colunas: 80, linhas: 20 });
    try {
      let saida = "";
      terminal.fluxo.on("data", (dados: Buffer) => { saida += dados.toString(); });
      terminal.fluxo.write("whoami; stty size\n");
      for (let i = 0; i < 40 && !saida.includes("20 80"); i++) await esperar(50);
      assert.match(saida, /bot/);
      assert.match(saida, /20 80/);
      terminal.redimensionar(100, 32);
      terminal.fluxo.write("sleep 0.2; stty size\n");
      for (let i = 0; i < 40 && !saida.includes("32 100"); i++) await esperar(50);
      assert.match(saida, /32 100/);
    } finally { terminal.fechar(); }

    // abrirNaMesa com arquivo + escrita com preservação da área de transferência. A janela já está lá quando ele responde.
    await c.abrirNaMesa({ caminho: "recado.txt" });
    const editor = (await c.janelas()).find((j) => /mousepad/i.test(j.programa));
    assert.ok(editor, "mousepad não abriu via abrirNaMesa");
    await c.focar(editor.id);
    await esperar(150);
    // Com o navegador aberto atrás, um clique no editor é do editor; na barra de programas, de ninguém que se vigia.
    assert.ok((await c.janelas()).some((j) => /chrom/i.test(j.programa)), "o navegador deveria estar aberto");
    const { x, y } = JSON.parse(docker("exec", "-e", "DISPLAY=:1", "-e", "XAUTHORITY=/run/Xauthority", nome, "python3", "-c",
      `import json,re,subprocess as s; t=s.check_output(['xwininfo','-id','${editor.id}']).decode(); v=lambda n:int(re.search(n+r': +(-?\\d+)',t)[1]); print(json.dumps(dict(x=v('Absolute upper-left X')+v('Width')//2,y=v('Absolute upper-left Y')+v('Height')//2)))`)) as { x: number; y: number };
    assert.deepEqual(await c.janelaNoPonto({ x, y }), { id: editor.id, programa: editor.programa });
    assert.notEqual((await c.janelaNoPonto({ x: 640, y: 765 })).programa, "");
    // Menu aberto não tem moldura: ainda assim é do editor.
    await c.mouse({ tipo: "clicar", x, y, botao: "direito", vezes: 1 });
    await esperar(600);
    assert.equal((await c.janelaNoPonto({ x: x + 20, y: y + 20 })).programa, editor.programa);
    await c.teclado({ tipo: "tecla", combinacao: "Esc" });
    await c.escreverTransferencia("guardado antes");
    await c.teclado({ tipo: "tecla", combinacao: "ctrl+a" });
    await c.teclado({ tipo: "escrever", texto: "ação, coração 🙂" });
    assert.equal(await c.lerTransferencia(), "guardado antes");
    await c.teclado({ tipo: "tecla", combinacao: "ctrl+a" });
    await c.teclado({ tipo: "tecla", combinacao: "ctrl+c" });
    assert.equal(await c.lerTransferencia(), "ação, coração 🙂");
    await rm(join(dir, "recado.txt"));

    // abrirNaMesa com terminal da mesa: Ctrl+Shift+V funciona, área de transferência preservada e quebra de linha não executa sozinha
    await c.abrirNaMesa({ programa: "terminal" });
    const jTerm = await esperarJanela(c, /timobot-terminal|terminal/i);
    assert.ok(jTerm, "terminal da mesa não abriu via abrirNaMesa");
    await c.focar(jTerm.id);
    await esperar(500);
    await c.escreverTransferencia("meu texto");
    await c.teclado({ tipo: "escrever", texto: "touch /trabalho/nao_deve_existir\n" });
    await esperar(350);
    assert.equal(await c.lerTransferencia(), "meu texto");
    assert.equal(await readFile(join(dir, "nao_deve_existir")).catch(() => null), null,
      "colar texto com quebra de linha no terminal não pode executar sozinho");
    // Agora limpa e escreve um comando e aperta Enter explicitamente para provar que Ctrl+Shift+V realmente colou no terminal
    await c.teclado({ tipo: "tecla", combinacao: "ctrl+c" });
    await esperar(100);
    await c.teclado({ tipo: "escrever", texto: "echo 'ação terminal' > /trabalho/colado.txt" });
    await c.teclado({ tipo: "tecla", combinacao: "Enter" });
    for (let i = 0; i < 30 && !await readFile(join(dir, "colado.txt")).catch(() => null); i++) await esperar(100);
    assert.equal((await readFile(join(dir, "colado.txt"), "utf8")).trim(), "ação terminal");
    await rm(join(dir, "colado.txt"));

    // abrirNaMesa rejeita caminho fora de /trabalho
    await assert.rejects(c.abrirNaMesa({ caminho: "/etc/passwd" }), /Caminho inválido/);

    // Documento vira PDF pelo terminal, e o PDF abre no navegador que já está aberto. Planilha não tem programa.
    await comando(c, `printf '# Relatório de novembro\n\n| Loja | Total |\n|---|---|\n| Centro | 10 |\n' > 'relatório final.md' && para-pdf 'relatório final.md' && head -c 5 'relatório final.pdf' | grep -q %PDF-`);
    assert.match(await comando(c, "pdftotext 'relatório final.pdf' -"), /Relatório de novembro[\s\S]*Centro/);
    await c.abrirNaMesa({ caminho: "relatório final.pdf" });
    const comPdf = await chromium.connectOverCDP(await c.enderecoCdp(), { timeout: 15000 });
    assert.ok(comPdf.contexts()[0].pages().some((pagina) => decodeURI(pagina.url()) === "file:///trabalho/relatório final.pdf"));
    await comPdf.close();
    assert.match((await c.janelas()).find((j) => j.ativa)?.programa ?? "", /chrom/i);
    await comando(c, "touch vendas.xlsx pagina.html");
    await assert.rejects(c.abrirNaMesa({ caminho: "vendas.xlsx" }), /não há programa/);
    // Página da pasta abre como texto: no navegador ela rodaria script com a internet dele.
    await c.abrirNaMesa({ caminho: "pagina.html" });
    assert.match((await c.janelas()).find((j) => j.ativa)?.programa ?? "", /mousepad/i);
    // No clique duplo, quem decide é a lista de tipos do sistema.
    const abre = (tipo: string) => docker("exec", "--user", "mesa", "-e", "HOME=/home/mesa", nome, "python3", "-c",
      `from gi.repository import Gio; print(Gio.AppInfo.get_default_for_type('${tipo}', False).get_id())`);
    assert.match(abre("application/pdf"), /timobot-abrir\.desktop/);
    assert.match(abre("text/html"), /mousepad/);
    assert.match(abre("image/svg+xml"), /ristretto/);

    // O que cai volta sozinho: a barra, as janelas e a tela inteira. E um Chrome travado é aberto de novo.
    const pids = (padrao: string) => docker("exec", nome, "sh", "-c", `for p in /proc/[0-9]*; do tr '\\0' ' ' < $p/cmdline 2>/dev/null | grep -qE '${padrao}' && basename $p; done; true`).split(/\s+/).filter(Boolean);
    for (const padrao of ["^python3 -B /opt/timobot/mesa.py $", "^openbox "]) {
      const antes = pids(padrao);
      assert.equal(antes.length, 1, padrao);
      docker("exec", nome, "kill", "-9", antes[0]);
      for (let i = 0; i < 60 && !(pids(padrao)[0] && pids(padrao)[0] !== antes[0]); i++) await esperar(200);
      assert.equal(pids(padrao).length, 1, padrao + " não voltou");
    }
    await esperar(1500);
    assert.equal(pids("^picom ").length, 1, "a barra que caiu deixou outra sombra para trás");
    docker("exec", nome, "kill", "-9", pids("^Xtigervnc ")[0]);
    await esperar(600);
    const deVolta = await c.foto({ lado: 640 });
    assert.ok(deVolta.jpeg.length > 5000, "a tela não voltou com imagem");
    await c.garantirNavegador();
    docker("exec", nome, "kill", "-STOP", pids("google/chrome/chrome .*--remote-debugging-pipe|chromium .*--remote-debugging-pipe").sort((x, y) => Number(x) - Number(y))[0]);
    await c.garantirNavegador();
    const destravado = await chromium.connectOverCDP(await c.enderecoCdp(), { timeout: 15000 });
    await destravado.close();

    // Persistência ao religar (pacotes pip e abas do navegador)
    await c.desligar();
    c = await g.ligar(p);
    await comando(c, "python3 -c 'import pyfiglet'");
    assert.equal(await comando(c, "test -L ~/Desktop && cat /trabalho/de-antes.txt"), "antigo");
    assert.equal(await readFile(join(dir, "de-antes.txt"), "utf8"), "antigo\n");
    navegador = await chromium.connectOverCDP(await c.enderecoCdp(), { timeout: 15000 });
    assert.ok(navegador.contexts()[0].pages().some((pagina) => pagina.url() === "https://example.com/"));
    await navegador.close();
    await c.desligar();

    // Matar o processo do app derruba o contêiner
    const filho = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
      import {criarGerenciadorDeCaixas} from './servidor/computador/caixa/indice.ts';
      await criarGerenciadorDeCaixas('${instalacao}').ligar(${JSON.stringify(p)});
      process.stdout.write('ok');
    `], { stdio: ["ignore", "pipe", "inherit"] });
    try {
      await Promise.race([
        once(filho.stdout, "data", { signal: AbortSignal.timeout(15000) }),
        once(filho, "exit").then(() => { throw new Error("O processo de teste saiu antes de ligar o computador."); }),
      ]);
      assert.ok(ativo());
    } finally { filho.kill("SIGKILL"); }
    for (let i = 0; i < 40 && ativo(); i++) await esperar(250);
    assert.equal(ativo(), "");
  } finally {
    await g.desligarTodas();
    await g.esquecer(p.espacoId, p.botId);
    await rm(dir, { recursive: true, force: true });
  }
});
