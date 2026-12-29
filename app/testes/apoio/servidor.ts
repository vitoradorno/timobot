import assert from "node:assert/strict";
import http from "node:http";
import { WebSocket } from "ws";
import type { EventoServidor } from "../../compartilhado/tipos.ts";
import type { EspacoLigado } from "../../servidor/espaco.ts";
import type { InicioDaTela } from "../../servidor/central/central.ts";
import { COOKIE } from "../../servidor/central/portaria.ts";
import { type InstanciaServidor, iniciarServidor, type OpcoesServidor } from "../../servidor/index.ts";
import { noWindows } from "./programa.ts";

export const DONA = {
  nome: "Maria Aparecida dos Santos Albuquerque",
  email: "maria.aparecida+timobot@padaria-sao-jorge.com.br",
  senha: "o forno abre às cinco",
};

/** Uma pessoa com o navegador dela: guarda o cookie entre um pedido e outro. */
export class Navegador {
  cookie: string | null = null;

  constructor(readonly raiz: string) {}

  /** `endereco` completo, ou só o caminho a partir da raiz do servidor */
  fetch = async (endereco: string, opcoes: RequestInit = {}): Promise<Response> => {
    const cabecalhos = new Headers(opcoes.headers);
    if (this.cookie) cabecalhos.set("Cookie", this.cookie);
    const resposta = await fetch(new URL(endereco, this.raiz), { ...opcoes, headers: cabecalhos });
    for (const novo of resposta.headers.getSetCookie()) {
      const par = novo.split(";")[0];
      if (par.startsWith(`${COOKIE}=`)) this.cookie = par.length > COOKIE.length + 1 ? par : null;
    }
    return resposta;
  };

  /** Pedido com corpo JSON. Sem `metodo`, é leitura quando não há corpo e envio quando há. */
  async pedir<T = Record<string, unknown>>(caminho: string, corpo?: unknown, metodo = corpo === undefined ? "GET" : "POST"): Promise<{ status: number; corpo: T }> {
    const resposta = await this.fetch(caminho, {
      method: metodo,
      headers: corpo === undefined ? {} : { "Content-Type": "application/json" },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    return { status: resposta.status, corpo: (await resposta.json()) as T };
  }

  /** WebSocket já com o cookie. `caminho` começa em `/e/...`. */
  aoVivo(caminho: string, cabecalhos: Record<string, string> = {}): WebSocket {
    return new WebSocket(new URL(caminho, this.raiz).href.replace(/^http/, "ws"), {
      headers: { ...(this.cookie ? { Cookie: this.cookie } : {}), ...cabecalhos },
    });
  }
}

/** O servidor com a primeira conta criada e o espaço pessoal dela ligado: as peças de dentro são desse espaço. */
export interface ServidorDeTeste extends Omit<EspacoLigado, "fechar" | "app" | "ws" | "comecar"> {
  servidor: InstanciaServidor;
  porta: number;
  /** endereço da central */
  raiz: string;
  /** endereço do espaço: `${url}/api/estado` */
  url: string;
  /** endereço do tempo real do espaço */
  aoVivo: string;
  dona: Navegador;
  /** `fetch` já com o cookie da dona */
  fetch: Navegador["fetch"];
  fechar: () => Promise<void>;
}

export const SEM_ENFEITE: OpcoesServidor = {
  porta: 0,
  dev: false,
  endereco: null,
  simuladoHabilitado: true,
  detectarMotoresNaPartida: false,
  servirFrontend: false,
};

export async function subirServidor(opcoes: OpcoesServidor & { pastaDados: string }): Promise<ServidorDeTeste> {
  const servidor = await iniciarServidor({ ...SEM_ENFEITE, ...opcoes });
  const dona = new Navegador(servidor.url);
  // Na segunda vez que a mesma pasta sobe, a conta já existe.
  const { status, corpo } = servidor.central.configurado
    ? await dona.pedir<InicioDaTela>("/api/entrar", { email: DONA.email, senha: DONA.senha })
    : await dona.pedir<InicioDaTela>("/api/configurar", DONA);
  assert.equal(status, 200, JSON.stringify(corpo));
  // Quem abre a tela quer cair no aplicativo, e não nas boas-vindas.
  servidor.central.contas.mudarComeco(corpo.conta!.id, { etapa: "pronto" });
  const espaco = await servidor.espaco(corpo.espacos[0].id);
  const { fechar: _doEspaco, app: _app, ws: _ws, comecar: _comecar, ...pecas } = espaco;
  return {
    ...pecas,
    servidor,
    porta: servidor.porta,
    raiz: servidor.url,
    url: `${servidor.url}${espaco.config.base}`,
    aoVivo: `ws://127.0.0.1:${servidor.porta}${espaco.config.base}/ws`,
    dona,
    fetch: dona.fetch,
    fechar: servidor.fechar,
  };
}

/** Pedido com `Host`, `Origin` e afins escritos à mão, que o `fetch` não deixa mudar. */
export function pedidoCru(
  porta: number,
  caminho: string,
  opcoes: { metodo?: string; cabecalhos?: Record<string, string>; corpo?: unknown } = {},
): Promise<{ status: number; texto: string; cabecalhos: http.IncomingHttpHeaders }> {
  return new Promise((ok, falha) => {
    const { metodo = "GET", cabecalhos = {} } = opcoes;
    const corpo = opcoes.corpo === undefined ? "" : JSON.stringify(opcoes.corpo);
    // Em DELETE o Node não conta o tamanho sozinho, e o corpo viraria lixo no pedido seguinte.
    const tamanho = corpo ? { "Content-Length": String(Buffer.byteLength(corpo)) } : {};
    const req = http.request(
      { host: "127.0.0.1", port: porta, method: metodo, path: caminho, headers: { Host: `127.0.0.1:${porta}`, ...tamanho, ...cabecalhos } },
      (res) => {
        const pedacos: Buffer[] = [];
        res.on("data", (c: Buffer) => pedacos.push(c));
        res.on("end", () => ok({ status: res.statusCode ?? 0, texto: Buffer.concat(pedacos).toString("utf8"), cabecalhos: res.headers }));
      },
    );
    req.on("error", falha);
    req.end(corpo);
  });
}

/** Tudo que chegou pelo tempo real, e como ele terminou. */
export function ouvir(ws: WebSocket): {
  eventos: EventoServidor[];
  esperar: <T extends EventoServidor["tipo"]>(tipo: T, serve?: (e: Extract<EventoServidor, { tipo: T }>) => boolean) => Promise<Extract<EventoServidor, { tipo: T }>>;
  /** código com que a conexão fechou, ou o estado HTTP quando nem abriu */
  fim: Promise<number>;
} {
  const eventos: EventoServidor[] = [];
  const avisar = new Set<() => void>();
  ws.on("message", (dados) => {
    eventos.push(JSON.parse(String(dados)) as EventoServidor);
    for (const fn of avisar) fn();
  });
  const fim = new Promise<number>((ok) => {
    ws.on("close", (codigo) => ok(codigo));
    ws.on("unexpected-response", (_req, res) => {
      ok(res.statusCode ?? 0);
      ws.terminate();
    });
    ws.on("error", () => {});
  });
  return {
    eventos,
    fim,
    esperar: (tipo, serve = () => true) =>
      new Promise((ok, falha) => {
        const ver = () => {
          const achado = eventos.find((e): e is Extract<EventoServidor, { tipo: typeof tipo }> => e.tipo === tipo && serve(e as never));
          if (!achado) return;
          clearTimeout(prazo);
          avisar.delete(ver);
          ok(achado);
        };
        const prazo = setTimeout(() => {
          avisar.delete(ver);
          falha(new Error(`Não chegou "${tipo}". Chegaram: ${eventos.map((e) => e.tipo).join(", ")}`));
        }, noWindows ? 25_000 : 5_000);
        avisar.add(ver);
        ver();
      }),
  };
}
