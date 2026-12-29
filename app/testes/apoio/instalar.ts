// Apoio dos testes de instalação: monta o pacote, liga o que foi montado e fala com ele como o navegador falaria.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DONA, Navegador } from "./servidor.ts";

export const APP = fileURLToPath(new URL("../..", import.meta.url));

export function pastaTemporaria(nome: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `timobot-${nome}-`));
}

/** Os testes não precisam da interface de verdade: compilar leva um minuto. */
export function interfaceDeMentira(pasta: string): string {
  const dist = path.join(pasta, "dist-de-mentira");
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, "index.html"), "<!doctype html><title>Timobot</title><div id=raiz></div>");
  return dist;
}

export function portaLivre(): Promise<number> {
  return new Promise((ok) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => ok(port));
    });
  });
}

export async function esperar<T>(tentar: () => Promise<T | null | undefined | false>, oQue: string, limiteMs = 30_000): Promise<T> {
  const fim = Date.now() + limiteMs;
  for (;;) {
    const achado = await tentar().catch(() => null);
    if (achado) return achado;
    if (Date.now() > fim) assert.fail(`Não aconteceu a tempo: ${oQue}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** Ambiente sem nada da máquina de quem testa: nem pasta pessoal, nem serviço, nem variável do Timobot. */
export function ambienteLimpo(casa: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const limpo: NodeJS.ProcessEnv = {};
  for (const [nome, valor] of Object.entries(process.env)) {
    if (/^(TIMOBOT_|XDG_|DBUS_|NODE_OPTIONS|NODE_TEST|npm_)/.test(nome)) continue;
    limpo[nome] = valor;
  }
  return { ...limpo, HOME: casa, ...extra };
}

export interface Ligado {
  processo: ChildProcess;
  raiz: string;
  saida: () => string;
  desligar: () => Promise<void>;
}

export async function ligarMontado(pasta: string, dados: string, extra: Record<string, string> = {}): Promise<Ligado> {
  const porta = await portaLivre();
  let texto = "";
  const processo = spawn(process.execPath, ["servidor/index.js"], {
    cwd: pasta,
    env: ambienteLimpo(dados, {
      TIMOBOT_DADOS: path.join(dados, ".timobot"),
      TIMOBOT_PORTA: String(porta),
      TIMOBOT_SIMULADO: "1",
      TIMOBOT_COMPUTADOR: "desligado",
      ...extra,
    }),
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const fluxo of [processo.stdout, processo.stderr]) fluxo?.on("data", (d) => (texto += d));
  const raiz = `http://127.0.0.1:${porta}`;
  await esperar(async () => (await fetch(`${raiz}/api/saude`)).ok, `o servidor montado responder\n${texto}`);
  return {
    processo,
    raiz,
    saida: () => texto,
    desligar: () =>
      new Promise((ok) => {
        if (processo.exitCode !== null) return ok();
        processo.once("exit", () => ok());
        processo.kill("SIGTERM");
      }),
  };
}

/** Cria a primeira conta e devolve o endereço do espaço dela. */
export async function criarDona(raiz: string): Promise<{ dona: Navegador; espaco: string }> {
  const dona = new Navegador(raiz);
  const { status, corpo } = await dona.pedir<{ espacos: Array<{ id: string }> }>("/api/configurar", DONA);
  assert.equal(status, 200, JSON.stringify(corpo));
  return { dona, espaco: `/e/${corpo.espacos[0].id}` };
}
