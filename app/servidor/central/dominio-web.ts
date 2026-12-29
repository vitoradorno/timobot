// O servidor da frente: Caddy para o HTTPS, ou cloudflared para o túnel. São as imagens oficiais, no Docker que a
// máquina já tem, sem `sudo` além do que o Docker pedir. Nada roda como root dentro do contêiner.
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import type { FaseDoEndereco } from "../../compartilhado/instalacao.ts";
import { descobrirDocker } from "../computador/caixa/docker.ts";

export const IMAGEM_DO_CADDY = "caddy:2";
export const IMAGEM_DO_TUNEL = "cloudflare/cloudflared:2026.12.0";

export class ErroDaWeb extends Error {
  constructor(
    readonly fase: FaseDoEndereco,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

export interface ServidorWeb {
  /** há Docker para rodar o servidor da frente? */
  disponivel(): Promise<boolean>;
  ligarHttps(dominio: string): Promise<void>;
  ligarTunel(codigo: string): Promise<void>;
  /** está no ar? */
  ligado(): Promise<boolean>;
  registro(): Promise<string>;
  desligar(): Promise<void>;
}

export interface OpcoesDaWeb {
  pastaDados: string;
  /** separa os contêineres desta instalação dos de outra na mesma máquina */
  codigo: string;
  portaDoApp: () => number;
  docker?: string | null;
  portas?: { http: number; https: number };
  /** nos ensaios: certificado da própria máquina e portas que só esta máquina alcança. `rede` pode ser `host` */
  ensaio?: { nome: string; rede: string; alvo?: string };
  plataforma?: NodeJS.Platform;
}

export function caddyfile(
  dominio: string,
  alvo: string,
  portas: { http: number; https: number },
  /** `interno`: certificado da própria máquina. `soLocal`: só escuta em 127.0.0.1. Os dois são dos ensaios. */
  { interno = false, soLocal = false } = {},
): string {
  const site = portas.https === 443 ? dominio : `${dominio}:${portas.https}`;
  return `{
	admin off
	persist_config off
	http_port ${portas.http}
	https_port ${portas.https}${soLocal ? "\n\tdefault_bind 127.0.0.1" : ""}
}

${site} {
${interno ? "\ttls internal\n" : ""}	reverse_proxy ${alvo}
}
`;
}

export function argumentosDoCaddy(o: OpcoesDaWeb & { nome: string; pasta: string; usuario: string | null }): string[] {
  const portas = o.portas ?? { http: 80, https: 443 };
  // No Mac o Docker roda numa máquina virtual: a rede "da máquina" não é a do Mac.
  const rede = o.ensaio
    ? ["--network", o.ensaio.rede, ...(o.ensaio.rede === "host" ? [] : ["-p", `127.0.0.1:${portas.https}:${portas.https}`])]
    : (o.plataforma ?? process.platform) === "linux"
      ? ["--network", "host"]
      : ["-p", `${portas.http}:${portas.http}`, "-p", `${portas.https}:${portas.https}`];
  return [
    "run", "-d", "--name", o.nome, "--restart", "unless-stopped", ...rede,
    ...(o.usuario ? ["--user", o.usuario] : []),
    "--read-only", "--tmpfs", "/tmp:size=16m", "--cap-drop", "ALL", "--cap-add", "NET_BIND_SERVICE",
    "--memory", "256m", "--pids-limit", "200",
    "--log-opt", "max-size=1m", "--log-opt", "max-file=2",
    "-v", `${path.join(o.pasta, "Caddyfile")}:/etc/caddy/Caddyfile:ro`,
    "-v", `${path.join(o.pasta, "data")}:/data`,
    "-v", `${path.join(o.pasta, "config")}:/config`,
    IMAGEM_DO_CADDY,
  ];
}

function rodar(comando: string, args: string[], env?: NodeJS.ProcessEnv, limiteMs = 300_000): Promise<string> {
  const [programa, ...antes] = comando.split(/\s+/);
  return new Promise((ok, falha) => {
    const processo = spawn(programa, [...antes, ...args], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let texto = "";
    for (const fluxo of [processo.stdout, processo.stderr]) fluxo.on("data", (d: Buffer) => (texto = (texto + d.toString()).slice(-20_000)));
    const prazo = setTimeout(() => processo.kill(), limiteMs);
    processo.once("error", falha);
    processo.once("close", (codigo) => {
      clearTimeout(prazo);
      if (codigo === 0) ok(texto.trim());
      else falha(new Error(texto.trim() || "O Docker não respondeu."));
    });
  });
}

const ocupada = (porta: number) =>
  new Promise<boolean>((ok) => {
    const s = net.connect({ host: "127.0.0.1", port: porta, timeout: 1500 });
    s.once("connect", () => (s.destroy(), ok(true)));
    s.once("error", () => ok(false));
    s.once("timeout", () => (s.destroy(), ok(false)));
  });

export function webDeVerdade(o: OpcoesDaWeb): ServidorWeb {
  const prefixo = o.ensaio?.nome ?? "timobot";
  const caddy = `${prefixo}-https-${o.codigo}`;
  const tunel = `${prefixo}-tunel-${o.codigo}`;
  const pasta = path.join(o.pastaDados, "https");
  const portas = o.portas ?? { http: 80, https: 443 };
  let comando: string | null | undefined;

  const docker = async (args: string[], env?: NodeJS.ProcessEnv) => {
    comando ||= await descobrirDocker(o.docker ?? undefined);
    if (!comando) throw new ErroDaWeb("sem_docker", "Falta o Docker.");
    // `sudo` limpa o ambiente; o código do túnel precisa atravessar.
    const cmd = env && comando.startsWith("sudo ") ? comando.replace("sudo ", `sudo --preserve-env=${Object.keys(env).join(",")} `) : comando;
    return rodar(cmd, args, env);
  };
  const existe = async (nome: string) => {
    try {
      return (await docker(["inspect", "-f", "{{.State.Running}}", nome])) === "true";
    } catch {
      return false;
    }
  };
  const remover = async (nome: string) => {
    await docker(["rm", "-f", nome]).catch(() => {});
  };

  const garantirImagem = async (imagem: string) => {
    try {
      await docker(["image", "inspect", "-f", "{{.Id}}", imagem]);
    } catch {
      try {
        await docker(["pull", imagem]);
      } catch {
        throw new ErroDaWeb("falhou", `Não consegui baixar ${imagem}. Confira a internet desta máquina.`);
      }
    }
  };

  const usuario = () => (process.getuid ? `${process.getuid()}:${process.getgid?.() ?? process.getuid()}` : null);

  return {
    async disponivel() {
      comando ||= await descobrirDocker(o.docker ?? undefined);
      return Boolean(comando);
    },

    async ligarHttps(dominio) {
      const jaEraNosso = await existe(caddy);
      await remover(tunel);
      await remover(caddy);
      if (!jaEraNosso && !o.ensaio) {
        for (const porta of [portas.http, portas.https]) {
          if (await ocupada(porta)) throw new ErroDaWeb("porta_ocupada", `A porta ${porta} já é usada por outro programa.`);
        }
      }
      await garantirImagem(IMAGEM_DO_CADDY);
      for (const nome of ["data", "config"]) fs.mkdirSync(path.join(pasta, nome), { recursive: true, mode: 0o700 });
      const mac = (o.plataforma ?? process.platform) !== "linux";
      const alvo = o.ensaio?.alvo || `${mac ? "host.docker.internal" : "127.0.0.1"}:${o.portaDoApp()}`;
      const doEnsaio = { interno: Boolean(o.ensaio), soLocal: o.ensaio?.rede === "host" };
      fs.writeFileSync(path.join(pasta, "Caddyfile"), caddyfile(dominio, alvo, portas, doEnsaio));
      try {
        await docker(argumentosDoCaddy({ ...o, nome: caddy, pasta, usuario: usuario() }));
      } catch (erro) {
        await remover(caddy);
        const texto = (erro as Error).message;
        if (/address already in use|port is already allocated/i.test(texto)) throw new ErroDaWeb("porta_ocupada", "A porta 80 ou 443 já é usada por outro programa.");
        throw erro instanceof ErroDaWeb ? erro : new ErroDaWeb("falhou", `O HTTPS não ligou: ${texto.split("\n").at(-1)?.slice(0, 200)}`);
      }
    },

    async ligarTunel(codigo) {
      await remover(caddy);
      await remover(tunel);
      await garantirImagem(IMAGEM_DO_TUNEL);
      const quem = usuario();
      try {
        // O código vai pelo ambiente: na linha de comando, qualquer pessoa da máquina o veria.
        await docker(
          [
            "run", "-d", "--name", tunel, "--restart", "unless-stopped", "--network", "host",
            ...(quem ? ["--user", quem] : []), "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
            "--memory", "256m", "--pids-limit", "100", "--log-opt", "max-size=1m", "--log-opt", "max-file=2",
            "-e", "TUNNEL_TOKEN", IMAGEM_DO_TUNEL, "tunnel", "--no-autoupdate", "run",
          ],
          { TUNNEL_TOKEN: codigo },
        );
      } catch (erro) {
        await remover(tunel);
        throw erro instanceof ErroDaWeb ? erro : new ErroDaWeb("falhou", "O túnel não ligou. Confira o código e tente de novo.");
      }
    },

    ligado: async () => (await existe(caddy)) || (await existe(tunel)),

    async registro() {
      for (const nome of [caddy, tunel]) {
        try {
          return await docker(["logs", "--tail", "200", nome]);
        } catch {
          // Não é este que está no ar.
        }
      }
      return "";
    },

    async desligar() {
      if (!(comando ||= await descobrirDocker(o.docker ?? undefined))) return;
      await remover(caddy);
      await remover(tunel);
    },
  };
}

/** O que o registro do Caddy ou do cloudflared diz que deu errado. Null: ainda não dá para saber. */
export function classificarRegistro(texto: string): { fase: FaseDoEndereco; texto: string } | null {
  if (/address already in use/i.test(texto)) {
    return { fase: "porta_ocupada", texto: "A porta 80 ou 443 já é usada por outro programa nesta máquina." };
  }
  if (/rateLimited|too many (failed authorizations|certificates)/i.test(texto)) {
    return { fase: "certificado_recusado", texto: "Foram muitas tentativas. Quem emite o certificado pede para esperar uma hora." };
  }
  if (/Timeout during connect|likely firewall problem|urn:ietf:params:acme:error:connection|Connection refused/i.test(texto) && /acme|challenge|authorization/i.test(texto)) {
    return { fase: "portas_fechadas", texto: "De fora, as portas 80 e 443 desta máquina não respondem." };
  }
  if (/urn:ietf:params:acme:error:dns|NXDOMAIN looking up|no valid A records|no valid IP addresses/i.test(texto)) {
    return { fase: "dns_errado", texto: "Quem emite o certificado ainda não enxerga o seu domínio. Espere alguns minutos." };
  }
  if (/urn:ietf:params:acme:error:(unauthorized|caa|rejectedIdentifier|malformed|incorrectResponse)|CAA record/i.test(texto)) {
    const caa = /caa/i.test(texto);
    return {
      fase: "certificado_recusado",
      texto: caa
        ? "O seu domínio só deixa outra empresa emitir certificado. Apague a linha CAA, ou inclua letsencrypt.org."
        : "O certificado foi recusado. Confira se o domínio aponta só para esta máquina.",
    };
  }
  if (/Provided Tunnel token is not valid|Unauthorized: Failed to get tunnel|invalid tunnel secret|Unauthorized: Invalid tunnel/i.test(texto)) {
    return { fase: "falhou", texto: "A Cloudflare não aceitou o código do túnel. Copie o código de novo no painel." };
  }
  return null;
}
