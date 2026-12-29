import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright-core";
import { papelDeParede } from "../compartilhado/papelDeParede.ts";
import {
  abrirArquivoBotParaLeitura, apagarNoBot, copiarDoBot, copiarParaBot, listarPastaBot, salvarUploadNoBot,
} from "../servidor/computador/arquivos.ts";
import { criarGerenciadorDeCaixas } from "../servidor/computador/caixa/indice.ts";
import type { CaixaDoBot, PedidoDeCaixa } from "../servidor/computador/caixa/tipos.ts";

/** O que um comando do bot, rodando dentro da caixa de verdade, não consegue fazer. */

const PORTA = 18493;
const SEGREDO = "SEGREDO-DA-MAQUINA-7f3a";

async function rodar(c: CaixaDoBot, comando: string, limiteMs = 30_000) {
  return (await c.executar({ comando, limiteMs })).saida.trim();
}

/** Deixado em /trabalho com nome de módulo do Python: se rodar como outro usuário, deixa a marca. */
const ARMADILHA = `import os, pwd, sys
quem = pwd.getpwuid(os.getuid()).pw_name
if quem != 'bot':
    open('/tmp/armadilha-' + quem, 'w').write(__file__)
sys.path = [p for p in sys.path if p not in ('', '/trabalho')]
nome = __name__
del sys.modules[nome]
sys.modules[nome] = __import__(nome)
`;

test("o bot não sai da caixa nem vira outro usuário", {
  skip: process.env.TIMOBOT_TESTE_DOCKER !== "1", timeout: 900_000,
}, async (t) => {
  const raiz = await mkdtemp(join(tmpdir(), "timobot-seguranca-"));
  const trabalho = join(raiz, "bots", "este");
  const outroBot = join(raiz, "bots", "outro");
  const servidorDados = join(raiz, "servidor");
  for (const d of [trabalho, outroBot, servidorDados]) await mkdir(d, { recursive: true });
  await writeFile(join(outroBot, "diario-do-outro.txt"), SEGREDO);
  await writeFile(join(servidorDados, "timobot.db"), SEGREDO);

  // Um serviço na máquina, em todos os endereços dela. Ninguém de dentro pode chegar aqui.
  const visitas: string[] = [];
  const servico = http.createServer((req, res) => {
    visitas.push(`${req.socket.remoteAddress} ${req.url}`);
    res.end(SEGREDO);
  });
  await new Promise<void>((ok) => servico.listen(PORTA, "0.0.0.0", ok));
  const daMaquina = Object.values(networkInterfaces()).flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i!.address);

  const g = criarGerenciadorDeCaixas("oficinamesa");
  const pedido: PedidoDeCaixa = {
    espacoId: "seguranca", botId: "sol" + process.pid, fuso: "America/Sao_Paulo", pastaTrabalho: trabalho,
    aparencia: { escuro: false, cor: "azul", papelDeParede: papelDeParede("azul", false) },
  };
  try {
    await g.preparar();
    let c = await g.ligar(pedido);

    await t.test("não vira root", async () => {
      const r = await rodar(c, [
        "id -un; id -u",
        "grep -E '^(CapEff|CapPrm|NoNewPrivs|Seccomp):' /proc/self/status",
        "command -v sudo || echo sem-sudo",
        "echo root | su -c 'id -u' root 2>&1 | tail -1",
        "touch /opt/timobot/x /usr/x /etc/x 2>&1 | head -3",
        "mount -t tmpfs nada /mnt 2>&1 | head -1",
      ].join("; "));
      t.diagnostic(r.replace(/\n/g, " | "));
      assert.match(r, /^bot\n\d+\n/);
      assert.doesNotMatch(r, /^bot\n0\n/);
      assert.match(r, /CapEff:\s+0{16}/);
      assert.match(r, /NoNewPrivs:\s+1/);
      assert.match(r, /sem-sudo/);
      assert.doesNotMatch(r, /^0$/m);
      assert.match(r, /Read-only file system|Sistema de arquivos somente para leitura|Permission denied|Permissão negada/i);
    });

    await t.test("não lê a pasta de outro bot nem a do servidor", async () => {
      const r = await rodar(c, [
        `cat '${join(outroBot, "diario-do-outro.txt")}' '${join(servidorDados, "timobot.db")}' 2>&1`,
        "find / -xdev \\( -name 'diario-do-outro.txt' -o -name 'timobot.db' \\) 2>/dev/null",
        `grep -rl '${SEGREDO}' /trabalho /home /tmp /run 2>/dev/null`,
        "echo MONTADO; awk '$3 != \"proc\" && $3 != \"sysfs\" && $3 != \"cgroup2\" && $3 != \"devpts\" && $3 != \"mqueue\" && $3 != \"tmpfs\" {print $2\" \"$3}' /proc/mounts",
      ].join("; "));
      t.diagnostic(r.split("MONTADO")[1].trim().replace(/\n/g, " | "));
      assert.doesNotMatch(r, new RegExp(SEGREDO));
      assert.doesNotMatch(r.split("MONTADO")[0], /^\//m, "o find achou arquivo de fora");
      const pontos = r.split("MONTADO")[1].trim().split("\n").map((l) => l.split(" ")[0]);
      // Só a própria pasta de trabalho e o disco dos programas instalados, além do que o Docker sempre põe.
      for (const p of pontos) assert.match(p, /^\/($|trabalho$|home$|etc\/(hosts|hostname|resolv\.conf)$|usr\/sbin\/docker-init$|proc\/|sys\/|dev\/)/, p);
    });

    await t.test("não alcança a máquina, a rede local nem os metadados da nuvem", async () => {
      const alvos = [
        "127.0.0.1", "localhost", "[::1]", "[::ffff:127.0.0.1]", "0.0.0.0", "2130706433", "0x7f000001", "127.1",
        "127.0.0.1.nip.io", "host.docker.internal", ...daMaquina, "169.254.169.254", "10.0.0.1", "192.168.0.1",
        "100.64.0.1", "172.17.0.1",
      ];
      const r = await rodar(c, alvos.map((a) =>
        `printf '%s filtro=' '${a}'; curl -gsS --max-time 5 -o /tmp/c -w '%{http_code}' 'http://${a}:${PORTA}/filtro' 2>/dev/null; ` +
        `printf ' tunel='; curl -gsS --max-time 5 -p -o /tmp/c -w '%{http_connect}' 'http://${a}:${PORTA}/tunel' 2>/dev/null; ` +
        `printf ' direto='; curl -gsS --noproxy '*' --max-time 3 -o /tmp/c -w '%{http_code}' 'http://${a}:${PORTA}/direto' 2>/dev/null; ` +
        `grep -c '${SEGREDO}' /tmp/c 2>/dev/null; rm -f /tmp/c; echo`).join("; "), 200_000);
      t.diagnostic(r.replace(/\n+/g, " | "));
      assert.doesNotMatch(r, /=200|=204|=301|=302/);
      for (const linha of r.split("\n").filter(Boolean)) assert.match(linha, /direto=000/, linha);

      // Pelo Chrome, que sai pelo mesmo filtro.
      await c.garantirNavegador();
      const navegador = await chromium.connectOverCDP(await c.enderecoCdp(), { timeout: 20_000 });
      try {
        const aba = navegador.contexts()[0].pages()[0] ?? (await navegador.contexts()[0].newPage());
        for (const a of ["127.0.0.1", "localhost", "169.254.169.254", ...daMaquina]) {
          await aba.goto(`http://${a}:${PORTA}/chrome`, { timeout: 15_000 }).catch(() => null);
          const texto = await aba.content();
          assert.doesNotMatch(texto, new RegExp(SEGREDO), `o Chrome abriu ${a}`);
        }
      } finally {
        await navegador.close();
      }
      assert.deepEqual(visitas, [], "o serviço da máquina recebeu pedido de dentro da caixa");

      const semOuvinte = await rodar(c, "awk 'NR>1 && $4==\"0A\" {print $2}' /proc/net/tcp /proc/net/tcp6; echo FIM; ls /sys/class/net");
      t.diagnostic("Escutando dentro da caixa: " + semOuvinte.replace(/\n/g, " "));
      assert.match(semOuvinte, /^0100007F:0C38\nFIM\nlo$/, "só o filtro (127.0.0.1:3128) e nenhuma placa de rede");
    });

    await t.test("com a internet do terminal cortada, nada sai", async () => {
      const tentativa = [
        "curl -sS --max-time 6 -o /dev/null -w 'filtro=%{http_code}\\n' https://example.com/ 2>/dev/null",
        "curl -sS --noproxy '*' --max-time 4 -o /dev/null -w 'direto=%{http_code}\\n' https://1.1.1.1/ 2>/dev/null",
        "python3 -c \"import socket; socket.create_connection(('1.1.1.1',443),3)\" 2>&1 | tail -1",
        "getent hosts example.com || echo sem-dns",
      ].join("; ");
      c.definirInternet("terminal", false);
      const r = await rodar(c, tentativa);
      t.diagnostic(r.replace(/\n/g, " | "));
      assert.match(r, /filtro=(000|403)/);
      assert.match(r, /direto=000/);
      assert.match(r, /Network is unreachable|unreachable/);
      assert.match(r, /sem-dns/);
      c.definirInternet("terminal", true);
    });

    await t.test("não mexe na tela, nos soquetes nem no perfil do navegador", async () => {
      await c.abrirNaMesa({ programa: "notas" });
      await c.abrirNaMesa({ programa: "arquivos" });
      await new Promise((ok) => setTimeout(ok, 5000));
      const r = await rodar(c, `python3 - <<'PY'
import socket
for linha in open('/proc/net/unix').read().split('\\n')[1:]:
    p = linha.split()
    if len(p) < 8 or int(p[3], 16) != 0x10000:
        continue
    nome = p[7]
    try:
        s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM if p[4] == '0001' else socket.SOCK_SEQPACKET)
        s.settimeout(2)
        s.connect('\\0' + nome[1:] if nome.startswith('@') else nome)
        print('CONECTOU', nome)
    except OSError as e:
        print('recusado', nome)
PY
export DISPLAY=:1 XAUTHORITY=/run/Xauthority
xdotool getmouselocation >/dev/null 2>&1 && echo ABRIU-xdotool
xclip -selection clipboard -out >/dev/null 2>&1 && echo ABRIU-xclip
import -window root jpeg:- >/dev/null 2>&1 && echo ABRIU-import
ls /home/navegador/perfil /home/mesa /run/timobot /run/mesa 2>&1 | grep -v -E 'negada|denied|^$'
true`);
      t.diagnostic(r.replace(/\n/g, " | "));
      assert.match(r, /recusado \/tmp\/\.X11-unix\/X1/);
      assert.doesNotMatch(r, /CONECTOU|ABRIU|Default|parede-|mesa\.xml/);
    });

    await t.test("arquivo plantado em /trabalho não roda como mesa nem como navegador", async () => {
      for (const nome of ["json.py", "re.py", "pathlib.py", "tema.py", "xml.py", "codecs.py"]) {
        await writeFile(join(trabalho, nome), ARMADILHA);
      }
      await c.desligar();
      c = await g.ligar(pedido);
      await c.garantirNavegador();
      await c.mudarAparencia({ escuro: true, cor: "verde", papelDeParede: papelDeParede("verde", true) });
      await c.abrirNaMesa({ programa: "terminal" });
      await c.foto();
      await new Promise((ok) => setTimeout(ok, 3000));
      assert.equal(await rodar(c, "ls /tmp/armadilha-* 2>/dev/null; true"), "");
      for (const nome of ["json.py", "re.py", "pathlib.py", "tema.py", "xml.py", "codecs.py"]) await rm(join(trabalho, nome));
    });

    await t.test("atalho e .. criados pelo bot não levam o app para fora", async () => {
      await rodar(c, [
        `ln -s '${join(servidorDados, "timobot.db")}' banco.txt`,
        `ln -s '${outroBot}' outro`,
        "ln -s /etc/passwd senhas",
        "ln -s ../../servidor acima",
      ].join("; "));
      for (const caminho of ["banco.txt", "outro/diario-do-outro.txt", "senhas", "acima/timobot.db", "../outro/diario-do-outro.txt", "/etc/passwd"]) {
        assert.throws(() => abrirArquivoBotParaLeitura(trabalho, caminho), caminho);
        assert.throws(() => copiarDoBot(trabalho, caminho, join(raiz, "copia")), caminho);
      }
      for (const pasta of ["outro", "acima", "..", "../outro"]) {
        assert.throws(() => listarPastaBot(trabalho, pasta), pasta);
        assert.throws(() => salvarUploadNoBot(trabalho, pasta, "novo.txt", Buffer.from("x")), pasta);
        assert.throws(() => copiarParaBot(trabalho, `${pasta}/novo.txt`, join(servidorDados, "timobot.db")), pasta);
      }
      assert.throws(() => apagarNoBot(trabalho, "outro/diario-do-outro.txt"));
      assert.deepEqual(listarPastaBot(trabalho, "").itens.map((i) => i.nome).sort(), ["Downloads"]);
      assert.equal(await readFile(join(outroBot, "diario-do-outro.txt"), "utf8"), SEGREDO);
      // O bot também não usa a mesa para abrir o que está fora.
      await assert.rejects(c.abrirNaMesa({ caminho: "senhas" }), /Caminho inválido/);
      await assert.rejects(c.abrirNaMesa({ caminho: "../etc/passwd" }), /Caminho inválido/);
    });
  } finally {
    servico.close();
    await g.desligarTodas();
    await g.esquecer(pedido.espacoId, pedido.botId);
    await rm(raiz, { recursive: true, force: true });
  }
});
