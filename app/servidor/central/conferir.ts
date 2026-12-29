// O diagnóstico em frases: `timobot conferir` e a tela de Instalação mostram as mesmas linhas. Sem segredo e sem
// conteúdo de conversa. Roda também no Windows: nada de systemd, `df` ou `/proc` sem perguntar antes.
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import type { LinhaDaConferencia, ModoDeAtualizar } from "../../compartilhado/instalacao.ts";
import { Docker } from "../computador/caixa/docker.ts";
import { programa } from "../motores/programa.ts";
import { listarCopias } from "./copias.ts";
import { esperarSaude, lerConfiguracao, lugaresDaqui, servicoDaqui } from "./servico.ts";

export interface PedidoDeConferencia {
  versao: string;
  pastaDados: string;
  porta: number;
  /** o da instalação, que dá nome à imagem do computador; null antes da primeira conta */
  codigo: string | null;
  endereco: string | null;
  modo: ModoDeAtualizar;
  /** `~/.timobot-app`, quando há instalação */
  pastaApp: string | null;
  novaVersao?: string | null;
  env?: NodeJS.ProcessEnv;
}

type Situacao = LinhaDaConferencia["situacao"];
const linha = (id: string, titulo: string, situacao: Situacao, texto: string, fazer: string | null = null): LinhaDaConferencia => ({
  id, titulo, situacao, texto, fazer,
});

const GB = 1024 ** 3;
const emGb = (bytes: number) => `${(bytes / GB).toFixed(1).replace(".", ",")} GB`;

function servico(p: PedidoDeConferencia, env: NodeJS.ProcessEnv): LinhaDaConferencia | null {
  if (p.modo === "docker") return linha("servico", "Serviço", "ok", "O Docker liga de novo se cair.");
  if (p.modo === "aplicativo") return linha("servico", "Serviço", "ok", "Ligado pelo aplicativo de computador.");
  if (!p.pastaApp) return null;
  const s = servicoDaqui(lugaresDaqui({ ...env, TIMOBOT_APP: p.pastaApp }), env);
  if (!s.ligado()) return linha("servico", "Serviço", "erro", "O serviço está desligado.", "Rode: timobot ligar");
  if (s.tipo === "solto") {
    return linha("servico", "Serviço", "atencao", "Não volta sozinho depois de reiniciar a máquina.", "Depois de reiniciar, rode: timobot ligar");
  }
  if (s.tipo === "systemd") {
    try {
      const usuario = os.userInfo().username;
      const linger = execFileSync("loginctl", ["show-user", usuario, "-p", "Linger"], { stdio: ["ignore", "pipe", "ignore"], timeout: 5000, windowsHide: true });
      if (linger.toString().trim() === "Linger=no") {
        return linha("servico", "Serviço", "atencao", "Desliga quando você sai desta conta do sistema.", `Rode uma vez: sudo loginctl enable-linger ${usuario}`);
      }
    } catch {
      // Sem loginctl não há o que conferir.
    }
  }
  return linha("servico", "Serviço", "ok", "Liga junto com o computador.");
}

async function computador(p: PedidoDeConferencia, env: NodeJS.ProcessEnv): Promise<LinhaDaConferencia[]> {
  const { codigo } = p;
  const tipo = env.TIMOBOT_COMPUTADOR?.trim() || "completo";
  // Quem escolheu o navegador não está em falta de nada: é o caso do Timobot dentro do Docker.
  if (tipo !== "completo") {
    return [linha("computador", "Computador dos bots", "ok", tipo === "navegador" ? "Os bots usam só o navegador, como está configurado." : "Desligado na configuração.")];
  }
  const docker = new Docker(codigo ?? "sem-conta");
  const situacao = await docker.verificar().catch(() => "sem_docker" as const);
  if (situacao === "sem_docker") {
    return [linha("docker", "Docker", "atencao", "Não há, ou esta conta não pode usar. Os bots usam só o navegador.",
      "Para o computador completo dos bots, instale o Docker: docs.docker.com/engine/install")];
  }
  const lista = [linha("docker", "Docker", "ok", "Pronto para usar.")];
  if (codigo) {
    lista.push(situacao === "pronta"
      ? linha("computador", "Computador dos bots", "ok", "Preparado.")
      : linha("computador", "Computador dos bots", "atencao", "Falta preparar.", "Na tela de Instalação, clique em Preparar. Ou rode: timobot computador preparar"));
  }
  return lista;
}

function maquina(pastaDados: string): LinhaDaConferencia[] {
  const lista: LinhaDaConferencia[] = [];
  try {
    const disco = fs.statfsSync(fs.existsSync(pastaDados) ? pastaDados : os.homedir());
    const livre = disco.bavail * disco.bsize;
    const situacao = livre < GB ? "erro" : livre < 6 * GB ? "atencao" : "ok";
    lista.push(linha("disco", "Espaço em disco", situacao, `${emGb(livre)} livres.`,
      situacao === "ok" ? null : "Apague o que não usa. Atualizar e preparar o computador pedem até 6 GB."));
  } catch {
    // Há sistemas de arquivos que não contam o espaço.
  }
  const total = os.totalmem();
  lista.push(total < 3 * GB
    ? linha("memoria", "Memória", "atencao", `${emGb(total)} no total.`, "Com menos de 4 GB, deixe o computador completo dos bots de lado.")
    : linha("memoria", "Memória", "ok", `${emGb(total)} no total.`));
  return lista;
}

const IAS = [["claude", "Claude Code"], ["codex", "Codex"], ["gemini", "Gemini"], ["agy", "Antigravity"]] as const;

/** Só olha se o programa existe: rodar um deles pode gastar cota. */
function inteligencias(env: NodeJS.ProcessEnv): LinhaDaConferencia {
  const pastas = [...(env.PATH ?? env.Path ?? "").split(path.delimiter), path.join(env.HOME || os.homedir(), ".local/bin")];
  const nomes = process.platform === "win32" ? [".exe", ".cmd", ".bat"] : [""];
  const achadas = IAS.filter(([nome]) => pastas.some((pasta) => pasta && nomes.some((e) => fs.existsSync(path.join(pasta, nome + e))))).map(([, rotulo]) => rotulo);
  return achadas.length
    ? linha("ias", "IAs nesta máquina", "ok", `${achadas.join(", ")}.`)
    : linha("ias", "IAs nesta máquina", "atencao", "Nenhum programa de IA encontrado.", "Ligue uma por chave de API em Configurações, Inteligência.");
}

/** Dias até o certificado vencer, ou null quando não deu para ver. */
function diasDoCertificado(url: URL): Promise<number | null> {
  return new Promise((ok) => {
    const fim = (dias: number | null) => (conexao.destroy(), ok(dias));
    const conexao = tls.connect({ host: url.hostname, port: Number(url.port) || 443, servername: url.hostname, rejectUnauthorized: false, timeout: 5000 }, () => {
      const validade = Date.parse(conexao.getPeerCertificate().valid_to ?? "");
      fim(Number.isFinite(validade) ? Math.floor((validade - Date.now()) / 86_400_000) : null);
    });
    conexao.once("error", () => fim(null));
    conexao.once("timeout", () => fim(null));
  });
}

/** O nome desta máquina na rede do Tailscale, quando ele está ligado. O app só pergunta; não mexe em nada. */
export function nomeNoTailscale(env: NodeJS.ProcessEnv): Promise<string | null> {
  const [comando, args] = programa("tailscale", ["status", "--json"], env);
  return new Promise((ok) => {
    execFile(comando, args, { env, timeout: 4000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (erro, saida) => {
      if (erro) return ok(null);
      try {
        const dado = JSON.parse(String(saida)) as { BackendState?: string; Self?: { DNSName?: string } };
        const nome = dado.Self?.DNSName?.replace(/\.$/, "");
        ok(dado.BackendState === "Running" && nome && /^[\w.-]+$/.test(nome) ? nome : null);
      } catch {
        ok(null);
      }
    });
  });
}

async function endereco(p: PedidoDeConferencia, env: NodeJS.ProcessEnv): Promise<LinhaDaConferencia> {
  if (!p.endereco || /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(p.endereco)) {
    if (p.modo === "docker") {
      return linha("endereco", "Endereço", "ok", "Só abre nesta máquina.",
        "Para usar o seu domínio, ponha TIMOBOT_ENDERECO e COMPOSE_PROFILES=dominio no .env e rode: docker compose up -d");
    }
    if (p.modo === "aplicativo") {
      return linha("endereco", "Endereço", "ok", "Só abre neste computador.", "Para abrir no celular, veja o guia, na parte “No celular”.");
    }
    const nome = await nomeNoTailscale(env);
    const fazer = nome
      ? `Para o celular pelo Tailscale: rode tailscale serve --bg ${p.porta}, ponha TIMOBOT_ENDERECO="https://${nome}" em ~/.timobot-app/config.env e rode timobot reiniciar.`
      : "Para abrir no celular: use o cartão Endereço (domínio próprio ou túnel da Cloudflare) ou o Tailscale.";
    return linha("endereco", "Endereço", "ok", "Só abre nesta máquina.", fazer);
  }
  const url = new URL(p.endereco);
  let responde = false;
  try {
    responde = (await fetch(new URL("/api/saude", url), { signal: AbortSignal.timeout(6000) })).ok;
  } catch {
    // Também cai aqui o certificado que o navegador recusaria.
  }
  if (url.protocol !== "https:") {
    return linha("endereco", "Endereço", "atencao", `${url.host} está sem HTTPS.`, "Sem HTTPS a senha passa aberta. Use o cartão Endereço.");
  }
  if (!responde) {
    return linha("endereco", "Endereço", "atencao", `Não consegui abrir ${url.host} daqui.`,
      "Abra no celular, fora do Wi-Fi. Se não abrir, confira o DNS e as portas 80 e 443.");
  }
  const dias = await diasDoCertificado(url);
  if (dias !== null && dias < 14) {
    return linha("endereco", "Endereço", dias < 0 ? "erro" : "atencao", `O certificado de ${url.host} ${dias < 0 ? "venceu" : `vence em ${dias} dias`}.`,
      "Ele se renova sozinho com as portas 80 e 443 abertas. Confira se continuam abertas.");
  }
  return linha("endereco", "Endereço", "ok", `${url.host}, com HTTPS${dias === null ? "" : `. Certificado vale por mais ${dias} dias`}.`);
}

function copia(pastaDados: string): LinhaDaConferencia {
  const [ultima] = listarCopias(pastaDados);
  if (!ultima) return linha("copia", "Última cópia", "atencao", "Nenhuma cópia ainda.", "Clique em Copiar agora, ou rode: timobot copia criar");
  const dias = Math.floor((Date.now() - Date.parse(ultima.criadaEm)) / 86_400_000);
  const texto = dias < 1 ? "Feita há menos de um dia." : dias === 1 ? "Feita há 1 dia." : `Feita há ${dias} dias.`;
  return dias > 3 ? linha("copia", "Última cópia", "atencao", texto, "Deixe o Timobot ligado, ou rode: timobot copia criar") : linha("copia", "Última cópia", "ok", texto);
}

export async function conferirInstalacao(p: PedidoDeConferencia): Promise<LinhaDaConferencia[]> {
  const env = { ...(p.pastaApp ? lerConfiguracao(p.pastaApp) : {}), ...(p.env ?? process.env) };
  const [responde, doComputador, doEndereco] = await Promise.all([
    esperarSaude(p.porta, { limiteMs: 3000 }),
    computador(p, env),
    endereco(p, env),
  ]);
  return [
    p.novaVersao
      ? linha("versao", "Versão", "atencao", `${p.versao}. Saiu a ${p.novaVersao}.`, p.modo === "docker" ? "Rode: docker compose pull && docker compose up -d" : "Atualize na tela de Instalação.")
      : linha("versao", "Versão", "ok", `${p.versao}.`),
    servico(p, env),
    responde === null
      ? linha("porta", "Resposta", "erro", `Não responde na porta ${p.porta}.`, "Rode: timobot ligar. Se continuar, timobot registro.")
      : linha("porta", "Resposta", "ok", `Responde na porta ${p.porta}.`),
    ...doComputador,
    ...maquina(p.pastaDados),
    inteligencias(env),
    doEndereco,
    copia(p.pastaDados),
  ].filter((l): l is LinhaDaConferencia => l !== null);
}
